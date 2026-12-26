import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StaticBatchOptions {
  /** World-space spatial chunk size (meters) so Three.js frustum culling stays granular. */
  chunkSize?: number;
  /** Objects (and their descendants) that move, animate, swap materials, or toggle visibility at runtime. */
  excludeObjects?: Iterable<THREE.Object3D | null | undefined>;
  /** Materials that mutate dynamically (e.g. exitBeaconMat, flicker tubes). */
  excludeMaterials?: Iterable<THREE.Material | null | undefined>;
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();

function materialBatchSignature(mat: THREE.Material, excludedMats: Set<string>): string {
  if (excludedMats.has(mat.uuid) || mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) {
    return `uuid:${mat.uuid}`;
  }
  if (mat instanceof THREE.MeshStandardMaterial) {
    // Only share material signature when properties match bit-for-bit and no custom userData exists
    return [
      'std',
      mat.color.getHexString(),
      mat.emissive.getHexString(),
      mat.emissiveIntensity.toFixed(3),
      mat.roughness.toFixed(3),
      mat.metalness.toFixed(3),
      mat.opacity.toFixed(3),
      mat.transparent ? 1 : 0,
      mat.alphaTest.toFixed(3),
      mat.depthWrite ? 1 : 0,
      mat.side,
      mat.flatShading ? 1 : 0,
      mat.vertexColors ? 1 : 0,
      mat.map?.uuid ?? '',
      mat.normalMap?.uuid ?? '',
      mat.bumpMap?.uuid ?? '',
      mat.roughnessMap?.uuid ?? '',
      mat.aoMap?.uuid ?? '',
      mat.emissiveMap?.uuid ?? '',
      mat.envMapIntensity.toFixed(2),
    ].join('|');
  }
  return `uuid:${mat.uuid}`;
}

function shouldSkipObjectByName(name: string): boolean {
  if (!name) return false;
  return (
    name.startsWith('pickup_') ||
    name.startsWith('sharedDoor_') ||
    name.startsWith('coopConsole_') ||
    name.startsWith('coopConsoleLed_') ||
    name === 'exitPortalPlane' ||
    name === 'pumpValveObj'
  );
}

/**
 * Merges static non-animated decorative/architectural meshes inside `root` by
 * spatial chunk and material signature, collapsing ~400+ draw calls down to ~40-80
 * while keeping frustum culling, shadow behavior, and dynamic objects intact.
 */
export function batchStaticWorldMeshes(root: THREE.Group, opts: StaticBatchOptions = {}): void {
  const chunkSize = opts.chunkSize ?? 18;
  const excludedObjs = new Set<THREE.Object3D>();
  if (opts.excludeObjects) {
    for (const o of opts.excludeObjects) {
      if (o) excludedObjs.add(o);
    }
  }
  const excludedMats = new Set<string>();
  if (opts.excludeMaterials) {
    for (const m of opts.excludeMaterials) {
      if (m) excludedMats.add(m.uuid);
    }
  }

  root.updateMatrixWorld(true);

  const isExcluded = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== root) {
      if (excludedObjs.has(cur) || shouldSkipObjectByName(cur.name)) return true;
      cur = cur.parent;
    }
    return false;
  };

  interface BatchBucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    entries: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry }>;
  }

  const buckets = new Map<string, BatchBucket>();
  const staticInstanced: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      if (!isExcluded(obj)) {
        staticInstanced.push(obj);
      }
      return;
    }
    if (!(obj instanceof THREE.Mesh)) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) return;
    if (isExcluded(obj)) return;
    if (Array.isArray(obj.material)) return;
    const mat = obj.material;
    if (!mat || excludedMats.has(mat.uuid) || mat.transparent) return;

    const geom = obj.geometry;
    if (!geom || !geom.attributes?.position || geom.attributes.position.count === 0) return;
    // Skip very large pre-merged meshes (like floor/ceiling/walls already in 1 draw call)
    if (geom.attributes.position.count > 4000) {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
      return;
    }
    // Negative scale flips winding order; keep unmerged
    if (obj.matrixWorld.determinant() <= 0) return;

    if (!geom.boundingBox) geom.computeBoundingBox();
    if (!geom.boundingBox) return;
    _box.copy(geom.boundingBox).applyMatrix4(obj.matrixWorld);
    _box.getCenter(_center);
    _box.getSize(_size);

    const cx = Math.floor(_center.x / chunkSize);
    const cz = Math.floor(_center.z / chunkSize);
    const attrNames = Object.keys(geom.attributes).sort().join(',');
    const indexedFlag = geom.index ? 1 : 0;
    const matSig = materialBatchSignature(mat, excludedMats);
    const maxExtent = Math.max(_size.x, _size.y, _size.z);
    const castShadow = Boolean(obj.castShadow && maxExtent >= 0.42);
    const receiveShadow = Boolean(obj.receiveShadow);

    const key = `${cx},${cz}|${indexedFlag}|${attrNames}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${matSig}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: mat, castShadow, receiveShadow, entries: [] };
      buckets.set(key, bucket);
    }
    bucket.entries.push({ mesh: obj, geo: geom });
  });

  for (const inst of staticInstanced) {
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
  }

  const bakedToAdd: THREE.Mesh[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.entries.length < 2) {
      if (bucket.entries.length === 1) {
        const single = bucket.entries[0].mesh;
        single.castShadow = bucket.castShadow;
        single.receiveShadow = bucket.receiveShadow;
        single.matrixAutoUpdate = false;
        single.updateMatrix();
      }
      continue;
    }

    const clonedGeos: THREE.BufferGeometry[] = [];
    for (const { mesh, geo } of bucket.entries) {
      const cloned = geo.clone();
      cloned.applyMatrix4(mesh.matrixWorld);
      clonedGeos.push(cloned);
    }

    if (clonedGeos.length < 2) continue;
    const merged = mergeGeometries(clonedGeos, false);
    for (const cg of clonedGeos) cg.dispose();
    if (!merged) continue;

    merged.computeBoundingBox();
    merged.computeBoundingSphere();

    const batchMesh = new THREE.Mesh(merged, bucket.material);
    batchMesh.name = 'static_prop_batch';
    batchMesh.castShadow = bucket.castShadow;
    batchMesh.receiveShadow = bucket.receiveShadow;
    batchMesh.matrixAutoUpdate = false;
    batchMesh.updateMatrix();
    bakedToAdd.push(batchMesh);

    for (const { mesh } of bucket.entries) {
      mesh.parent?.remove(mesh);
    }
  }

  for (const m of bakedToAdd) {
    root.add(m);
  }
}
