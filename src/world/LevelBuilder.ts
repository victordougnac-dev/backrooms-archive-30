import * as THREE from 'three';
import type {
  BuiltLevelData,
  CoopSharedDoorState,
  CoopSyncConsoleState,
  EntityKind,
  HidingSpot,
  LevelDefinition,
  PickupEntity,
  PumpValve,
  QualityPreset,
  SecretZone,
  SolidBoxCollider,
  WarpDoor,
} from '../types.ts';
import { generateLevelArchitecture } from './ArchitectureGenerator.ts';
import {
  getBiomeMaterials,
  getContactShadowTexture,
  getWaterBumpTexture,
} from './TextureFactory.ts';
import { applyWorldRealismPass } from './WorldRealismPass.ts';
import { batchStaticWorldMeshes } from './StaticMeshBatcher.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FlickerLight {
  light: THREE.PointLight;
  emissiveMesh?: THREE.Mesh;
  baseIntensity: number;
  flickerChance: number;
  phase: number;
}

export interface AmbientSoundAnchor {
  x: number;
  y: number;
  z: number;
  kind:
    | 'fluorescent_buzz'
    | 'water_drip'
    | 'vent_tick'
    | 'pipe_clink'
    | 'machinery_thrum'
    | 'elevator_chime'
    | 'wind_gust';
}

export interface AnimatedProp {
  mesh: THREE.Object3D;
  kind: 'pickup' | 'exit_ring' | 'water' | 'lore' | 'cable' | 'fan' | 'curtain' | 'drip' | 'beacon';
  baseY: number;
  groundY?: number;
  phase?: number;
  speed?: number;
  pickupId?: string;
}

export interface BuiltSceneResult {
  data: BuiltLevelData;
  root: THREE.Group;
  flickerLights: FlickerLight[];
  animatedProps: AnimatedProp[];
  ambientSoundAnchors?: AmbientSoundAnchor[];
  exitLight: THREE.PointLight;
  exitBeaconMat: THREE.MeshStandardMaterial;
  waterMesh: THREE.Mesh | null;
}

function gridToWorld(gx: number, gz: number, gridSize: number, cellSize: number): { x: number; z: number } {
  const half = (gridSize * cellSize) / 2;
  return {
    x: gx * cellSize + cellSize * 0.5 - half,
    z: gz * cellSize + cellSize * 0.5 - half,
  };
}

function segmentsIntersect2D(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): boolean {
  const ccw = (p1x: number, p1z: number, p2x: number, p2z: number, p3x: number, p3z: number) =>
    (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x);
  return (
    ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz) &&
    ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
  );
}

function pushQuadTri(
  pos: number[],
  norm: number[],
  uv: number[],
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number],
  col?: number[],
  shadeFn?: (v: [number, number, number], nx: number, ny: number, nz: number) => [number, number, number],
): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;

  const verts = [p0, p1, p2, p0, p2, p3];
  const uvs = [uv0, uv1, uv2, uv0, uv2, uv3];
  for (let i = 0; i < 6; i++) {
    pos.push(verts[i][0], verts[i][1], verts[i][2]);
    norm.push(nx, ny, nz);
    uv.push(uvs[i][0], uvs[i][1]);
    if (col && shadeFn) {
      const c = shadeFn(verts[i], nx, ny, nz);
      col.push(c[0], c[1], c[2]);
    }
  }
}

function buildBufferGeo(pos: number[], norm: number[], uv: number[], col?: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col && col.length === pos.length) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  return geo;
}

export function buildLevelScene(def: LevelDefinition, quality: QualityPreset, runSeed = 0): BuiltSceneResult {
  const rng = mulberry32((def.id + 1) * 7919 + runSeed * 131);
  const arch = generateLevelArchitecture(def, rng);
  const { grid, floorH, ceilH, angledWalls, customPillars, stairFlights, spawnCell, exitCell, sampleFloorHeight, sampleCeilHeight } = arch;
  const n = def.gridSize;
  const cs = def.cellSize;
  const wh = def.wallHeight;
  const half = (n * cs) / 2;

  const solidBoxes: SolidBoxCollider[] = [];
  const addSolidBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    solidBoxes.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minY: cy - sy * 0.5,
      maxY: cy + sy * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
    });
  };
  const addSolidRotatedBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number) => {
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    addSolidBox(cx, cy, cz, sx * c + sz * s, sy, sx * s + sz * c);
  };

  const root = new THREE.Group();
  const mats = getBiomeMaterials(
    def.biome,
    def.archetype,
    def.palette.wallColor,
    def.palette.floorColor,
    def.palette.ceilingColor,
    def.id,
    quality,
  );

  // Calibrated natural indoor Hemisphere indirect bounce (paired with per-vertex corner AO & light pools)
  const brightSanctuary = def.id === 28 || def.biome === 'poolrooms';
  const hemiIntensity = brightSanctuary
    ? Math.max(0.46, def.palette.ambientIntensity * 0.85)
    : Math.max(0.20, Math.min(0.46, def.palette.ambientIntensity * 0.56));
  const hemi = new THREE.HemisphereLight(
    def.palette.ambientColor,
    def.palette.floorColor,
    hemiIntensity,
  );
  root.add(hemi);

  // Precompute deterministic ceiling troffer & active radiosity light pool coordinates
  const lightStep = quality === 'low' ? 5 : quality === 'medium' ? 4 : 3;
  const fixtureCandidates: Array<{ x: number; y: number; z: number; dead: boolean }> = [];
  for (let gz = 2; gz < n - 2; gz += lightStep) {
    for (let gx = 2; gx < n - 2; gx += lightStep) {
      if (grid[gz][gx] === 0 && ceilH[gz][gx] > 0) {
        const wp = gridToWorld(gx, gz, n, cs);
        const dead = def.archetype !== 'poolrooms' && def.id !== 28 && ((gx * 17 + gz * 31) % 10) < 2;
        fixtureCandidates.push({ x: wp.x, y: ceilH[gz][gx] - 0.015, z: wp.z, dead });
      }
    }
  }
  const activeFixtures = fixtureCandidates.filter((f) => !f.dead);

  const isWallAtWorld = (wx: number, wz: number): boolean => {
    const gx = Math.floor((wx + half) / cs);
    const gz = Math.floor((wz + half) / cs);
    if (gx < 0 || gx >= n || gz < 0 || gz >= n) return true;
    return grid[gz][gx] === 1;
  };

  // Architectural Radiosity + Corner Crevice Ambient Occlusion evaluator
  const sampleVertexRadiosity = (
    v: [number, number, number],
    nx: number,
    ny: number,
    nz: number,
  ): [number, number, number] => {
    const [vx, vy, vz] = v;
    let ao = 1.0;

    if (ny > 0.45) {
      // Floor vertex: darken next to walls and double-darken inside 90° corners
      const probe = 0.55;
      const wE = isWallAtWorld(vx + probe, vz);
      const wW = isWallAtWorld(vx - probe, vz);
      const wS = isWallAtWorld(vx, vz + probe);
      const wN = isWallAtWorld(vx, vz - probe);
      const adjWalls = (wE ? 1 : 0) + (wW ? 1 : 0) + (wS ? 1 : 0) + (wN ? 1 : 0);
      if (adjWalls === 1) ao *= 0.72;
      else if (adjWalls >= 2) ao *= 0.52;
    } else if (ny < -0.45) {
      // Ceiling vertex: cove corner occlusion near perimeter walls
      const probe = 0.55;
      const adjWalls =
        (isWallAtWorld(vx + probe, vz) ? 1 : 0) +
        (isWallAtWorld(vx - probe, vz) ? 1 : 0) +
        (isWallAtWorld(vx, vz + probe) ? 1 : 0) +
        (isWallAtWorld(vx, vz - probe) ? 1 : 0);
      if (adjWalls === 1) ao *= 0.76;
      else if (adjWalls >= 2) ao *= 0.58;
    } else {
      // Wall vertex: darken horizontal inside corners + floor baseboard dust & ceiling cove top
      const cgx = Math.max(0, Math.min(n - 1, Math.floor((vx + nx * 0.4 + half) / cs)));
      const cgz = Math.max(0, Math.min(n - 1, Math.floor((vz + nz * 0.4 + half) / cs)));
      const localFloor = floorH[cgz]?.[cgx] ?? 0;
      const localCeil = ceilH[cgz]?.[cgx] ?? wh;
      if (vy <= localFloor + 0.18) ao *= 0.62;
      else if (localCeil > 0 && vy >= localCeil - 0.18) ao *= 0.72;
      // Tangent corner check
      const tx = Math.abs(nz) * 0.45;
      const tz = Math.abs(nx) * 0.45;
      const inCorner =
        isWallAtWorld(vx + nx * 0.35 + tx, vz + nz * 0.35 + tz) ||
        isWallAtWorld(vx + nx * 0.35 - tx, vz + nz * 0.35 - tz);
      if (inCorner) ao *= 0.64;
    }

    // Smooth inverse-square irradiance pool from working overhead fixtures
    let rad = 0.72;
    for (let i = 0; i < activeFixtures.length; i++) {
      const f = activeFixtures[i];
      const dx = f.x - vx;
      const dz = f.z - vz;
      const d2 = dx * dx + dz * dz;
      if (d2 > 220) continue;
      const dy = f.y - vy;
      const distSq = d2 + dy * dy * 0.45;
      if (ny < -0.4) {
        if (d2 < 10.5 && Math.abs(dy) < 0.9) rad += 0.16 * (1 - d2 / 10.5);
      } else {
        const dot = (nx * dx + ny * dy + nz * dz) / (Math.sqrt(distSq) + 0.1);
        if (dot > -0.15) {
          rad += (0.38 / (1.0 + distSq * 0.052)) * Math.max(0.28, dot * 0.85 + 0.25);
        }
      }
    }

    const macroDrift = 0.96 + Math.sin(vx * 0.23 + vz * 0.17) * 0.035 + Math.cos(vx * 0.11 - vz * 0.27) * 0.025;
    const lum = Math.max(0.44, Math.min(1.14, ao * rad * macroDrift));
    return [lum, lum * 0.995, lum * 0.985];
  };

  // Build Subdivided Multi-Elevation Floor & Ceiling Meshes with Radiosity + Structural Bulkhead Beams/Columns
  const fPos: number[] = [];
  const fNorm: number[] = [];
  const fUv: number[] = [];
  const fCol: number[] = [];
  const cPos: number[] = [];
  const cNorm: number[] = [];
  const cUv: number[] = [];
  const cCol: number[] = [];
  const railSegments: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];
  const bulkheadBeams: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const bulkheadColumns: Array<{ x: number; bottomY: number; topY: number; z: number }> = [];
  const uvTileScale = def.biome === 'lobby' || def.archetype === 'office_maze' ? 2.0 : 1.5;

  const cornerHeight = (vx: number, vz: number, baseH: number): number => {
    let sum = 0;
    let cnt = 0;
    for (const [ox, oz] of [[vx - 1, vz - 1], [vx, vz - 1], [vx - 1, vz], [vx, vz]]) {
      if (ox >= 0 && ox < n && oz >= 0 && oz < n && grid[oz][ox] !== 1) {
        const ch = floorH[oz][ox];
        if (Math.abs(ch - baseH) <= 1.25) {
          sum += ch;
          cnt++;
        }
      }
    }
    return cnt > 0 ? sum / cnt : baseH;
  };

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      if (grid[gz][gx] === 1) continue;
      const x0 = gx * cs - half;
      const x1 = x0 + cs;
      const xm = (x0 + x1) * 0.5;
      const z0 = gz * cs - half;
      const z1 = z0 + cs;
      const zm = (z0 + z1) * 0.5;
      const h = floorH[gz][gx];

      const hTL = cornerHeight(gx, gz, h);
      const hTR = cornerHeight(gx + 1, gz, h);
      const hBL = cornerHeight(gx, gz + 1, h);
      const hBR = cornerHeight(gx + 1, gz + 1, h);
      const hTM = (hTL + hTR) * 0.5;
      const hBM = (hBL + hBR) * 0.5;
      const hML = (hTL + hBL) * 0.5;
      const hMR = (hTR + hBR) * 0.5;
      const hC = (hTL + hTR + hBL + hBR) * 0.25;
      const uH = uvTileScale * 0.5;

      // 2x2 subdivided floor tile for crisp carpet/tile scale & silky smooth AO/light gradient
      pushQuadTri(fPos, fNorm, fUv, [x0, hBL, z1], [xm, hBM, z1], [xm, hC, zm], [x0, hML, zm], [0, uvTileScale], [uH, uvTileScale], [uH, uH], [0, uH], fCol, sampleVertexRadiosity);
      pushQuadTri(fPos, fNorm, fUv, [xm, hBM, z1], [x1, hBR, z1], [x1, hMR, zm], [xm, hC, zm], [uH, uvTileScale], [uvTileScale, uvTileScale], [uvTileScale, uH], [uH, uH], fCol, sampleVertexRadiosity);
      pushQuadTri(fPos, fNorm, fUv, [x0, hML, zm], [xm, hC, zm], [xm, hTM, z0], [x0, hTL, z0], [0, uH], [uH, uH], [uH, 0], [0, 0], fCol, sampleVertexRadiosity);
      pushQuadTri(fPos, fNorm, fUv, [xm, hC, zm], [x1, hMR, zm], [x1, hTR, z0], [xm, hTM, z0], [uH, uH], [uvTileScale, uH], [uvTileScale, 0], [uH, 0], fCol, sampleVertexRadiosity);

      // Floor drop/step risers against 4 neighbors
      const nbrs: Array<[number, number, [number, number, number], [number, number, number]]> = [
        [gx + 1, gz, [x1, h, z1], [x1, h, z0]],
        [gx - 1, gz, [x0, h, z0], [x0, h, z1]],
        [gx, gz + 1, [x0, h, z1], [x1, h, z1]],
        [gx, gz - 1, [x1, h, z0], [x0, h, z0]],
      ];
      for (const [nx, nz, pA, pB] of nbrs) {
        if (nx < 0 || nx >= n || nz < 0 || nz >= n || grid[nz][nx] === 1) continue;
        const nh = floorH[nz][nx];
        if (h - nh > 0.12) {
          pushQuadTri(
            fPos, fNorm, fUv,
            [pA[0], nh, pA[2]], [pB[0], nh, pB[2]], [pB[0], h, pB[2]], [pA[0], h, pA[2]],
            [0, 0], [1, 0], [1, Math.min(1, (h - nh) / 2)], [0, Math.min(1, (h - nh) / 2)],
            fCol, sampleVertexRadiosity,
          );
          if (h - nh > 1.25) {
            const mx = (pA[0] + pB[0]) * 0.5;
            const mz = (pA[2] + pB[2]) * 0.5;
            const dx = Math.abs(pA[0] - pB[0]);
            const dz = Math.abs(pA[2] - pB[2]);
            railSegments.push({ x: mx, y: h, z: mz, sx: dx > 0.1 ? dx : 0.08, sz: dz > 0.1 ? dz : 0.08 });
          }
        }
      }

      // Multi-height ceiling quad + thick structural bulkhead fascia beams & columns (zero paper-thin overhang slabs!)
      const ch = ceilH[gz][gx];
      if (ch > 0) {
        const cScale = def.biome === 'lobby' || def.archetype === 'office_maze' ? 1.5 : 1.0;
        pushQuadTri(
          cPos, cNorm, cUv,
          [x0, ch, z0], [x1, ch, z0], [x1, ch, z1], [x0, ch, z1],
          [0, 0], [cScale, 0], [cScale, cScale], [0, cScale],
          cCol, sampleVertexRadiosity,
        );
        const cNbrs: Array<[number, number, [number, number, number], [number, number, number], boolean]> = [
          [gx + 1, gz, [x1, ch, z0], [x1, ch, z1], true],
          [gx - 1, gz, [x0, ch, z1], [x0, ch, z0], true],
          [gx, gz + 1, [x1, ch, z1], [x0, ch, z1], false],
          [gx, gz - 1, [x0, ch, z0], [x1, ch, z0], false],
        ];
        for (const [nx, nz, eA, eB, alongZ] of cNbrs) {
          if (nx < 0 || nx >= n || nz < 0 || nz >= n || grid[nz][nx] === 1) continue;
          const nch = ceilH[nz][nx];
          const topY = nch === 0 ? ch + 5.5 : nch;
          if (topY > ch + 0.15) {
            pushQuadTri(
              cPos, cNorm, cUv,
              [eA[0], ch, eA[2]], [eB[0], ch, eB[2]], [eB[0], topY, eB[2]], [eA[0], topY, eA[2]],
              [0, 0], [1, 0], [1, Math.min(2, (topY - ch) / cs)], [0, Math.min(2, (topY - ch) / cs)],
              cCol, sampleVertexRadiosity,
            );
            // Solid structural fascia soffit header beam framing every ceiling drop edge
            const bmx = (eA[0] + eB[0]) * 0.5;
            const bmz = (eA[2] + eB[2]) * 0.5;
            bulkheadBeams.push({
              x: bmx,
              y: ch + 0.10,
              z: bmz,
              sx: alongZ ? 0.24 : cs + 0.24,
              sy: 0.24,
              sz: alongZ ? cs + 0.24 : 0.24,
            });
            // Grounded support column every 2nd drop step so overhangs never appear unsupported
            if ((gx + gz) % 2 === 0 && bulkheadColumns.length < 28) {
              const lowerFloor = Math.min(h, floorH[nz][nx]);
              bulkheadColumns.push({ x: bmx, bottomY: lowerFloor, topY: ch + 0.16, z: bmz });
            }
          }
        }
      }
    }
  }

  const floorGeo = buildBufferGeo(fPos, fNorm, fUv, fCol);
  const floorMesh = new THREE.Mesh(floorGeo, mats.floor);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  let ceilMesh: THREE.Mesh | null = null;
  if (cPos.length > 0) {
    const ceilGeo = buildBufferGeo(cPos, cNorm, cUv, cCol);
    ceilMesh = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceilMesh.receiveShadow = true;
    root.add(ceilMesh);
  }

  if (bulkheadBeams.length > 0) {
    const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.trim, bulkheadBeams.length);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    const bDummy = new THREE.Object3D();
    bulkheadBeams.forEach((b, i) => {
      bDummy.position.set(b.x, b.y, b.z);
      bDummy.scale.set(b.sx, b.sy, b.sz);
      bDummy.updateMatrix();
      bMesh.setMatrixAt(i, bDummy.matrix);
    });
    bMesh.instanceMatrix.needsUpdate = true;
    root.add(bMesh);
  }
  if (bulkheadColumns.length > 0) {
    const cShaft = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 1, 0.24), mats.pillar, bulkheadColumns.length);
    const cPlinth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.16, 0.34), mats.trim, bulkheadColumns.length * 2);
    cShaft.castShadow = true;
    cShaft.receiveShadow = true;
    cPlinth.receiveShadow = true;
    const bDummy = new THREE.Object3D();
    let pi = 0;
    bulkheadColumns.forEach((c, i) => {
      const colH = Math.max(1.2, c.topY - c.bottomY);
      bDummy.position.set(c.x, c.bottomY + colH * 0.5, c.z);
      bDummy.scale.set(1, colH, 1);
      bDummy.updateMatrix();
      cShaft.setMatrixAt(i, bDummy.matrix);
      addSolidBox(c.x, c.bottomY + colH * 0.5, c.z, 0.28, colH, 0.28);

      bDummy.position.set(c.x, c.bottomY + 0.08, c.z);
      bDummy.scale.set(1, 1, 1);
      bDummy.updateMatrix();
      cPlinth.setMatrixAt(pi++, bDummy.matrix);

      bDummy.position.set(c.x, c.topY - 0.08, c.z);
      bDummy.updateMatrix();
      cPlinth.setMatrixAt(pi++, bDummy.matrix);
    });
    cShaft.instanceMatrix.needsUpdate = true;
    cPlinth.instanceMatrix.needsUpdate = true;
    root.add(cShaft, cPlinth);
  }

  // Smooth Cylindrical Stainless/Iron Balcony Guardrails & Spherical Post Finials for high drops (> 1.25m)
  if (railSegments.length > 0) {
    const railMat = new THREE.MeshStandardMaterial({
      color: def.biome === 'poolrooms' || def.id === 5 || def.biome === 'office' ? 0xb4c2d0 : 0x525a64,
      roughness: 0.28,
      metalness: 0.78,
      envMapIntensity: 0.9,
    });
    const instCount = railSegments.length * 6;
    const postGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
    const rMesh = new THREE.InstancedMesh(postGeo, railMat, instCount);
    rMesh.castShadow = true;
    rMesh.receiveShadow = true;
    const finialGeo = new THREE.SphereGeometry(0.044, 12, 10);
    const finialMesh = new THREE.InstancedMesh(finialGeo, railMat, railSegments.length * 2);
    const rDummy = new THREE.Object3D();
    let ri = 0;
    let fi = 0;
    for (const seg of railSegments) {
      const alongX = seg.sx > seg.sz;
      const span = alongX ? seg.sx : seg.sz;
      addSolidBox(seg.x, seg.y + 0.54, seg.z, alongX ? span : 0.16, 1.08, alongX ? 0.16 : span);
      // Top cylindrical handrail
      rDummy.rotation.set(alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0);
      rDummy.position.set(seg.x, seg.y + 0.96, seg.z);
      rDummy.scale.set(0.036, span, 0.036);
      rDummy.updateMatrix();
      rMesh.setMatrixAt(ri++, rDummy.matrix);
      // Mid safety rail
      rDummy.position.set(seg.x, seg.y + 0.48, seg.z);
      rDummy.scale.set(0.022, span, 0.022);
      rDummy.updateMatrix();
      rMesh.setMatrixAt(ri++, rDummy.matrix);
      // 4 vertical tubular balusters
      rDummy.rotation.set(0, 0, 0);
      for (let b = 0; b < 4; b++) {
        const off = ((b + 0.5) / 4 - 0.5) * span * 0.9;
        rDummy.position.set(seg.x + (alongX ? off : 0), seg.y + 0.48, seg.z + (alongX ? 0 : off));
        rDummy.scale.set(0.024, 0.96, 0.024);
        rDummy.updateMatrix();
        rMesh.setMatrixAt(ri++, rDummy.matrix);
      }
      // Corner ball finials
      for (const end of [-0.46, 0.46]) {
        rDummy.position.set(seg.x + (alongX ? span * end : 0), seg.y + 0.98, seg.z + (alongX ? 0 : span * end));
        rDummy.scale.set(1, 1, 1);
        rDummy.updateMatrix();
        finialMesh.setMatrixAt(fi++, rDummy.matrix);
      }
    }
    rMesh.instanceMatrix.needsUpdate = true;
    finialMesh.instanceMatrix.needsUpdate = true;
    root.add(rMesh, finialMesh);
  }

  // Sunken Water Basins & Flooded Pools (merged at tile 3 elevations or base floor waterLevel)
  let waterMesh: THREE.Mesh | null = null;
  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const tile = grid[gz][gx];
      if (tile === 3 || (def.palette.waterLevel > 0 && tile !== 1 && floorH[gz][gx] <= 0.1)) {
        const wy = tile === 3 ? floorH[gz][gx] + 0.34 : def.palette.waterLevel;
        const x0 = gx * cs - half;
        const x1 = x0 + cs;
        const z0 = gz * cs - half;
        const z1 = z0 + cs;
        pushQuadTri(
          wPos, wNorm, wUv,
          [x0, wy, z1], [x1, wy, z1], [x1, wy, z0], [x0, wy, z0],
          [0, 1], [1, 1], [1, 0], [0, 0],
        );
      }
    }
  }
  if (wPos.length > 0) {
    const waterMat = new THREE.MeshStandardMaterial({
      color: def.palette.waterColor ?? 0x2299aa,
      transparent: true,
      opacity: 0.62,
      roughness: 0.08,
      metalness: 0.32,
      bumpMap: getWaterBumpTexture(),
      bumpScale: 0.028,
      envMapIntensity: 1.25,
    });
    waterMesh = new THREE.Mesh(buildBufferGeo(wPos, wNorm, wUv), waterMat);
    waterMesh.receiveShadow = true;
    root.add(waterMesh);
  }

  const contactShadows: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];

  // Collect wall bounds + architectural trim (baseboards, chair rails, crown moldings, rounded corner returns)
  const wallBottom = Array.from({ length: n }, () => new Float32Array(n));
  const wallTop = Array.from({ length: n }, () => new Float32Array(n));
  const walkableCells: Array<{ gx: number; gz: number }> = [];
  const baseboards: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const cornerPilasters: Array<{ x: number; y: number; z: number; h: number }> = [];
  const hasChairRail =
    def.biome === 'hotel' || def.id === 9 || def.id === 12 || def.id === 13 || def.id === 22;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const t = grid[gz][gx];
      if (t === 1) {
        let minF = 999;
        let maxC = 0;
        let hasSky = false;
        const openDirs: Array<[number, number]> = [];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
          const nx = gx + dx, nz = gz + dz;
          if (nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] !== 1) {
            openDirs.push([dx, dz]);
            minF = Math.min(minF, floorH[nz][nx]);
            const nc = ceilH[nz][nx];
            if (nc === 0) hasSky = true;
            else maxC = Math.max(maxC, nc);
          }
        }
        for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as Array<[number, number]>) {
          const nx = gx + dx, nz = gz + dz;
          if (nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] !== 1) {
            const nc = ceilH[nz][nx];
            if (nc > 0) maxC = Math.max(maxC, nc);
          }
        }
        const bY = minF < 900 ? minF - 0.8 : -2.0;
        const tY = hasSky ? Math.max(maxC, (minF < 900 ? minF : 0) + wh * 0.95) : maxC > 0 ? maxC + 0.5 : wh;
        wallBottom[gz][gx] = bY;
        wallTop[gz][gx] = Math.max(bY + 2.5, tY);

        if (openDirs.length > 0 && minF < 900) {
          const p = gridToWorld(gx, gz, n, cs);
          for (const [dx, dz] of openDirs) {
            const nx = gx + dx, nz = gz + dz;
            const adjF = floorH[nz][nx];
            const adjC = ceilH[nz][nx];
            // Stepped baseboard plinth closing wall-floor junctions smoothly
            baseboards.push({
              x: p.x + dx * (cs * 0.5),
              y: adjF + 0.08,
              z: p.z + dz * (cs * 0.5),
              sx: dx !== 0 ? 0.09 : cs + 0.08,
              sy: 0.16,
              sz: dz !== 0 ? 0.09 : cs + 0.08,
            });
            if (hasChairRail) {
              baseboards.push({
                x: p.x + dx * (cs * 0.5),
                y: adjF + 1.04,
                z: p.z + dz * (cs * 0.5),
                sx: dx !== 0 ? 0.055 : cs + 0.04,
                sy: 0.065,
                sz: dz !== 0 ? 0.055 : cs + 0.04,
              });
            }
            if (adjC > adjF + 2.1) {
              baseboards.push({
                x: p.x + dx * (cs * 0.5),
                y: adjC - 0.07,
                z: p.z + dz * (cs * 0.5),
                sx: dx !== 0 ? 0.10 : cs + 0.08,
                sy: 0.14,
                sz: dz !== 0 ? 0.10 : cs + 0.08,
              });
            }
          }
          const isOpen = (ox: number, oz: number) => {
            const nx = gx + ox, nz = gz + oz;
            return nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] !== 1;
          };
          const hW = Math.max(2.5, wallTop[gz][gx] - wallBottom[gz][gx]);
          for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as Array<[number, number]>) {
            if (isOpen(sx, 0) && isOpen(0, sz)) {
              cornerPilasters.push({
                x: p.x + sx * (cs * 0.5),
                y: bY + hW * 0.5,
                z: p.z + sz * (cs * 0.5),
                h: hW,
              });
            }
          }
        }
      } else if (t !== 2) {
        walkableCells.push({ gx, gz });
      }
    }
  }

  // Seamless Continuous Architectural Wall Surfaces with Baked Vertical & Corner Radiosity AO
  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];
  const wallCol: number[] = [];
  const addWallQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number,
  ) => {
    pushQuadTri(wallPos, wallNorm, wallUv, p0, p1, p2, p3, [u0, v0], [u1, v0], [u1, v1], [u0, v1], wallCol, sampleVertexRadiosity);
  };

  // N/S wall runs segmented per cell & split vertically at dado height for smooth light pools + corner AO
  for (let gz = 0; gz < n; gz++) {
    for (const dz of [-1, 1] as const) {
      let gx = 0;
      while (gx < n) {
        const nz = gz + dz;
        const exposed = grid[gz][gx] === 1 && nz >= 0 && nz < n && grid[nz][gx] !== 1;
        if (!exposed) { gx++; continue; }
        const bY = wallBottom[gz][gx];
        const tY = wallTop[gz][gx];
        let runEnd = gx + 1;
        while (
          runEnd < n &&
          grid[gz][runEnd] === 1 &&
          grid[nz][runEnd] !== 1 &&
          Math.abs(wallBottom[gz][runEnd] - bY) < 0.05 &&
          Math.abs(wallTop[gz][runEnd] - tY) < 0.05
        ) {
          runEnd++;
        }
        const zFace = (gz + (dz > 0 ? 1 : 0)) * cs - half;
        const vTot = (tY - bY) / cs;
        const splitY = Math.min(tY - 0.5, bY + Math.min(1.6, (tY - bY) * 0.45));
        const vMid = vTot * ((splitY - bY) / Math.max(0.1, tY - bY));
        for (let seg = gx; seg < runEnd; seg++) {
          const x0 = seg * cs - half;
          const x1 = (seg + 1) * cs - half;
          const u0 = seg - gx;
          const u1 = u0 + 1;
          if (dz > 0) {
            addWallQuad([x0, bY, zFace], [x1, bY, zFace], [x1, splitY, zFace], [x0, splitY, zFace], u0, u1, 0, vMid);
            addWallQuad([x0, splitY, zFace], [x1, splitY, zFace], [x1, tY, zFace], [x0, tY, zFace], u0, u1, vMid, vTot);
          } else {
            addWallQuad([x1, bY, zFace], [x0, bY, zFace], [x0, splitY, zFace], [x1, splitY, zFace], u0, u1, 0, vMid);
            addWallQuad([x1, splitY, zFace], [x0, splitY, zFace], [x0, tY, zFace], [x1, tY, zFace], u0, u1, vMid, vTot);
          }
        }
        gx = runEnd;
      }
    }
  }

  // E/W wall runs segmented per cell & split vertically at dado height
  for (let gx = 0; gx < n; gx++) {
    for (const dx of [-1, 1] as const) {
      let gz = 0;
      while (gz < n) {
        const nx = gx + dx;
        const exposed = grid[gz][gx] === 1 && nx >= 0 && nx < n && grid[gz][nx] !== 1;
        if (!exposed) { gz++; continue; }
        const bY = wallBottom[gz][gx];
        const tY = wallTop[gz][gx];
        let runEnd = gz + 1;
        while (
          runEnd < n &&
          grid[runEnd][gx] === 1 &&
          grid[runEnd][nx] !== 1 &&
          Math.abs(wallBottom[runEnd][gx] - bY) < 0.05 &&
          Math.abs(wallTop[runEnd][gx] - tY) < 0.05
        ) {
          runEnd++;
        }
        const xFace = (gx + (dx > 0 ? 1 : 0)) * cs - half;
        const vTot = (tY - bY) / cs;
        const splitY = Math.min(tY - 0.5, bY + Math.min(1.6, (tY - bY) * 0.45));
        const vMid = vTot * ((splitY - bY) / Math.max(0.1, tY - bY));
        for (let seg = gz; seg < runEnd; seg++) {
          const z0 = seg * cs - half;
          const z1 = (seg + 1) * cs - half;
          const u0 = seg - gz;
          const u1 = u0 + 1;
          if (dx > 0) {
            addWallQuad([xFace, bY, z1], [xFace, bY, z0], [xFace, splitY, z0], [xFace, splitY, z1], u0, u1, 0, vMid);
            addWallQuad([xFace, splitY, z1], [xFace, splitY, z0], [xFace, tY, z0], [xFace, tY, z1], u0, u1, vMid, vTot);
          } else {
            addWallQuad([xFace, bY, z0], [xFace, bY, z1], [xFace, splitY, z1], [xFace, splitY, z0], u0, u1, 0, vMid);
            addWallQuad([xFace, splitY, z0], [xFace, splitY, z1], [xFace, tY, z1], [xFace, tY, z0], u0, u1, vMid, vTot);
          }
        }
        gz = runEnd;
      }
    }
  }

  // Top parapet caps for open-sky walls
  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      if (grid[gz][gx] !== 1) continue;
      let hasOpen = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = gx + dx, nz = gz + dz;
        if (nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] !== 1) { hasOpen = true; break; }
      }
      if (!hasOpen) continue;
      const x0 = gx * cs - half, x1 = x0 + cs, z0 = gz * cs - half, z1 = z0 + cs;
      const tY = wallTop[gz][gx];
      addWallQuad([x0, tY, z1], [x1, tY, z1], [x1, tY, z0], [x0, tY, z0], 0, 1, 0, 1);
    }
  }

  if (wallPos.length > 0) {
    const mergedWallGeo = buildBufferGeo(wallPos, wallNorm, wallUv, wallCol);
    const wallMesh = new THREE.Mesh(mergedWallGeo, mats.wall);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    root.add(wallMesh);
  }

  // Instanced Baseboards, Chair Rails, Crown Trim & Smooth 16-Segment Rounded Corner Returns
  const dummy = new THREE.Object3D();
  if (baseboards.length > 0) {
    const trimInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.trim, baseboards.length);
    trimInst.receiveShadow = true;
    baseboards.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      trimInst.setMatrixAt(i, dummy.matrix);
    });
    trimInst.instanceMatrix.needsUpdate = true;
    root.add(trimInst);
  }
  if (cornerPilasters.length > 0) {
    const pilGeo = new THREE.CylinderGeometry(0.14, 0.14, 1, 16);
    const pilInst = new THREE.InstancedMesh(pilGeo, mats.trim, cornerPilasters.length);
    pilInst.castShadow = true;
    pilInst.receiveShadow = true;
    cornerPilasters.forEach((cp, i) => {
      dummy.position.set(cp.x, cp.y, cp.z);
      dummy.scale.set(1, cp.h, 1);
      dummy.updateMatrix();
      pilInst.setMatrixAt(i, dummy.matrix);
    });
    pilInst.instanceMatrix.needsUpdate = true;
    root.add(pilInst);
  }

  // Smooth Curved Overhead Architectural Vault Ribs / Arches in high vaulted levels
  if (def.id === 5 || def.id === 6 || def.id === 7 || def.id === 11 || def.id === 13 || def.id === 14 || def.id === 20 || def.id === 22 || def.id === 26 || def.id === 29) {
    const archRadius = cs * 2.2;
    const archGeo = new THREE.TorusGeometry(archRadius, 0.22, 12, 28, Math.PI);
    const archCount = 5;
    for (let i = 0; i < archCount; i++) {
      const gz = Math.round(((i + 1) / (archCount + 1)) * (n - 4)) + 2;
      const gx = Math.floor(n / 2);
      if (grid[gz]?.[gx] !== 1 && (ceilH[gz]?.[gx] || 0) >= 7.5) {
        const wp = gridToWorld(gx, gz, n, cs);
        const ch = ceilH[gz][gx];
        const arch = new THREE.Mesh(archGeo, mats.trim);
        arch.position.set(wp.x, Math.max(floorH[gz][gx] + 3.2, ch - archRadius), wp.z);
        arch.castShadow = true;
        arch.receiveShadow = true;
        root.add(arch);
      }
    }
  }

  const solidWallMat = mats.wall.clone();
  solidWallMat.vertexColors = false;

  // Diagonal / Curved Interior Walls with beveled base, chair rail & cap molding
  for (const aw of angledWalls) {
    const dx = aw.x2 - aw.x1;
    const dz = aw.z2 - aw.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;
    const wMat = aw.color !== undefined
      ? new THREE.MeshStandardMaterial({ color: aw.color, roughness: 0.78 })
      : solidWallMat;
    const angle = -Math.atan2(dz, dx);
    const cx = (aw.x1 + aw.x2) * 0.5;
    const cz = (aw.z1 + aw.z2) * 0.5;
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, aw.height, aw.thickness), wMat);
    m.position.set(cx, aw.bottomY + aw.height * 0.5, cz);
    m.rotation.y = angle;
    m.castShadow = true;
    m.receiveShadow = true;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.16, aw.thickness + 0.08), mats.trim);
    plinth.position.set(cx, aw.bottomY + 0.08, cz);
    plinth.rotation.y = angle;
    plinth.receiveShadow = true;
    root.add(m, plinth);
    if (hasChairRail && aw.height > 1.4) {
      const chair = new THREE.Mesh(new THREE.BoxGeometry(len + 0.02, 0.065, aw.thickness + 0.055), mats.trim);
      chair.position.set(cx, aw.bottomY + 1.04, cz);
      chair.rotation.y = angle;
      root.add(chair);
    }
    if (aw.height > 2.2) {
      const crown = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.14, aw.thickness + 0.09), mats.trim);
      crown.position.set(cx, aw.bottomY + aw.height - 0.07, cz);
      crown.rotation.y = angle;
      root.add(crown);
    }
  }

  // Smooth High-Segment Structural Columns clamped cleanly under local ceiling with Turned Plinth Bases & Capitals
  for (const cp of customPillars) {
    const localCeil = ceilH[cp.gz]?.[cp.gx] ?? 0;
    const effectiveH = localCeil > cp.bottomY + 1.5 ? Math.min(cp.height, localCeil - cp.bottomY) : cp.height;
    const pMat = cp.color !== undefined
      ? new THREE.MeshStandardMaterial({ color: cp.color, roughness: 0.72 })
      : mats.pillar;
    let geo: THREE.BufferGeometry;
    let baseGeo: THREE.BufferGeometry;
    if (cp.shape === 'round') {
      geo = new THREE.CylinderGeometry(cp.radius, cp.radius * 1.04, effectiveH, 24);
      baseGeo = new THREE.CylinderGeometry(cp.radius * 1.24, cp.radius * 1.32, 0.28, 24);
    } else if (cp.shape === 'octagon') {
      geo = new THREE.CylinderGeometry(cp.radius, cp.radius, effectiveH, 12);
      baseGeo = new THREE.CylinderGeometry(cp.radius * 1.22, cp.radius * 1.30, 0.28, 12);
    } else if (cp.shape === 'taper') {
      geo = new THREE.CylinderGeometry(cp.radius * 0.42, cp.radius * 1.15, effectiveH, 18);
      baseGeo = new THREE.CylinderGeometry(cp.radius * 1.25, cp.radius * 1.34, 0.24, 18);
    } else {
      geo = new THREE.CylinderGeometry(cp.radius * 1.1, cp.radius * 1.15, effectiveH, 16);
      baseGeo = new THREE.CylinderGeometry(cp.radius * 1.32, cp.radius * 1.4, 0.28, 16);
    }
    const pm = new THREE.Mesh(geo, pMat);
    pm.position.set(cp.x, cp.bottomY + effectiveH * 0.5, cp.z);
    pm.castShadow = true;
    pm.receiveShadow = true;
    const pBase = new THREE.Mesh(baseGeo, mats.trim);
    pBase.position.set(cp.x, cp.bottomY + 0.14, cp.z);
    pBase.castShadow = true;
    pBase.receiveShadow = true;
    const pCap = new THREE.Mesh(baseGeo, mats.trim);
    pCap.position.set(cp.x, cp.bottomY + effectiveH - 0.14, cp.z);
    pCap.castShadow = true;
    pCap.receiveShadow = true;
    root.add(pm, pBase, pCap);
    contactShadows.push({ x: cp.x, y: cp.bottomY + 0.015, z: cp.z, sx: cp.radius * 3.15, sz: cp.radius * 3.15 });
  }

  // Architectural Stepped Staircases with rounded bullnose treads & shadow receiving
  if (stairFlights.length > 0) {
    const treadMat = mats.floor.clone();
    treadMat.vertexColors = false;
    const totalSteps = stairFlights.reduce((acc, f) => acc + f.steps, 0);
    const treadInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), treadMat, totalSteps);
    treadInst.castShadow = true;
    treadInst.receiveShadow = true;
    const nosingInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 10), mats.trim, totalSteps);
    nosingInst.receiveShadow = true;
    const sDummy = new THREE.Object3D();
    let sIdx = 0;
    for (const st of stairFlights) {
      const wx0 = st.x0 * cs - half;
      const wx1 = (st.x1 + 1) * cs - half;
      const wz0 = st.z0 * cs - half;
      const wz1 = (st.z1 + 1) * cs - half;
      const spanX = Math.max(cs * 0.6, wx1 - wx0);
      const spanZ = Math.max(cs * 0.6, wz1 - wz0);
      const stepD = (st.axis === 'z' ? spanZ : spanX) / st.steps;
      const stepH = Math.max(0.14, Math.abs(st.hEnd - st.hStart) / st.steps);
      for (let i = 0; i < st.steps; i++) {
        const tMid = (i + 0.5) / st.steps;
        const yStep = st.hStart + (st.hEnd - st.hStart) * tMid;
        sDummy.rotation.set(0, 0, 0);
        if (st.axis === 'z') {
          sDummy.position.set((wx0 + wx1) * 0.5, yStep - stepH * 0.15, wz0 + (i + 0.5) * stepD);
          sDummy.scale.set(spanX * 0.96, stepH * 1.15, stepD * 1.04);
        } else {
          sDummy.position.set(wx0 + (i + 0.5) * stepD, yStep - stepH * 0.15, (wz0 + wz1) * 0.5);
          sDummy.scale.set(stepD * 1.04, stepH * 1.15, spanZ * 0.96);
        }
        sDummy.updateMatrix();
        treadInst.setMatrixAt(sIdx, sDummy.matrix);
        // Rounded cylindrical bullnose stair lip
        if (st.axis === 'z') {
          sDummy.rotation.set(0, 0, Math.PI / 2);
          sDummy.position.set((wx0 + wx1) * 0.5, yStep + stepH * 0.42, wz0 + (i + 0.5) * stepD);
          sDummy.scale.set(0.045, spanX * 0.96, 0.045);
        } else {
          sDummy.rotation.set(Math.PI / 2, 0, 0);
          sDummy.position.set(wx0 + (i + 0.5) * stepD, yStep + stepH * 0.42, (wz0 + wz1) * 0.5);
          sDummy.scale.set(0.045, spanZ * 0.96, 0.045);
        }
        sDummy.updateMatrix();
        nosingInst.setMatrixAt(sIdx, sDummy.matrix);
        sIdx++;
      }
    }
    treadInst.instanceMatrix.needsUpdate = true;
    nosingInst.instanceMatrix.needsUpdate = true;
    root.add(treadInst, nosingInst);
  }

  // Archetype-specific overhead pipes with flanged collars + staggered streetlights
  if (def.archetype === 'pipe_tunnels' || def.archetype === 'bunker') {
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x625a52, roughness: 0.42, metalness: 0.72 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0x3b3632, roughness: 0.35, metalness: 0.85 });
    const pipeGeo = new THREE.CylinderGeometry(0.11, 0.11, n * cs * 0.82, 10);
    const flangeGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10);
    for (let i = 2; i < n - 2; i += 4) {
      const p = gridToWorld(i, Math.floor(n / 2), n, cs);
      const localC = ceilH[Math.floor(n / 2)]?.[i] || wh;
      const py = Math.max(2.05, localC - 0.25);
      const px = p.x + (i % 2 === 0 ? 0.5 : -0.5);
      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px, py, 0);
      root.add(pipe);
      for (let fz = -n * cs * 0.35; fz <= n * cs * 0.35; fz += 7.5) {
        const fl = new THREE.Mesh(flangeGeo, collarMat);
        fl.rotation.x = Math.PI / 2;
        fl.position.set(px, py, fz);
        root.add(fl);
      }
    }
  } else if (def.archetype === 'night_city') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.7, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe0a3 });
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 3.6, 8);
    for (let i = 0; i < 14; i++) {
      const gx = 2 + Math.floor(rng() * (n - 4));
      const gz = 2 + Math.floor(rng() * (n - 4));
      if (grid[gz]?.[gx] === 0 && (gx + gz) % 2 === 0) {
        const wp = gridToWorld(gx, gz, n, cs);
        const gy = sampleFloorHeight(wp.x, wp.z);
        const ox = (rng() - 0.5) * cs * 0.55;
        const oz = (rng() - 0.5) * cs * 0.55;
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(wp.x + ox, gy + 1.8, wp.z + oz);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.06, 0.06), poleMat);
        arm.position.set(wp.x + ox + 0.3, gy + 3.55, wp.z + oz);
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), bulbMat);
        globe.position.set(wp.x + ox + 0.58, gy + 3.48, wp.z + oz);
        root.add(pole, arm, globe);
      }
    }
  }

  // Elevation-aware BFS from spawnCell (|dh| <= 1.25 and not crossing angledWalls)
  const bfsSeen = new Uint8Array(n * n);
  const bfsQ: Array<{ gx: number; gz: number }> = [spawnCell];
  bfsSeen[spawnCell.gz * n + spawnCell.gx] = 1;
  const reachableCells: Array<{ gx: number; gz: number }> = [];
  let bfsHead = 0;
  while (bfsHead < bfsQ.length) {
    const cur = bfsQ[bfsHead++];
    reachableCells.push(cur);
    const ch = floorH[cur.gz][cur.gx];
    const pCur = gridToWorld(cur.gx, cur.gz, n, cs);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.gx + dx;
      const nz = cur.gz + dz;
      if (nx <= 0 || nx >= n - 1 || nz <= 0 || nz >= n - 1) continue;
      if (bfsSeen[nz * n + nx]) continue;
      const t = grid[nz][nx];
      if (t === 1 || t === 2) continue;
      const nh = floorH[nz][nx];
      if (Math.abs(ch - nh) > 1.25) continue;
      const pNext = gridToWorld(nx, nz, n, cs);
      let blocked = false;
      for (const aw of angledWalls) {
        const midH = (ch + nh) * 0.5;
        if (midH >= aw.bottomY - 0.5 && midH <= aw.bottomY + aw.height) {
          if (segmentsIntersect2D(pCur.x, pCur.z, pNext.x, pNext.z, aw.x1, aw.z1, aw.x2, aw.z2)) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) continue;
      bfsSeen[nz * n + nx] = 1;
      bfsQ.push({ gx: nx, gz: nz });
    }
  }

  // Recessed Architectural Ceiling Light Troffers (beveled flange, recessed pan, dual T8 fluorescent tubes, 3x1 parabolic aluminum baffles)
  const flickerLights: FlickerLight[] = [];
  const ambientSoundAnchors: AmbientSoundAnchor[] = [];
  const fixtureGeo = new THREE.BoxGeometry(cs * 0.42, 0.014, cs * 0.24);
  const bezelGeo = new THREE.BoxGeometry(cs * 0.47, 0.016, cs * 0.29);
  const tubeSegs = quality === 'low' ? 6 : quality === 'medium' ? 8 : 10;
  const tubeGeo = new THREE.CylinderGeometry(0.014, 0.014, cs * 0.39, tubeSegs);
  tubeGeo.rotateZ(Math.PI / 2);
  const louverLongGeo = new THREE.BoxGeometry(cs * 0.41, 0.022, 0.020);
  const louverCrossGeo = new THREE.BoxGeometry(0.020, 0.022, cs * 0.23);
  const maxPointLights =
    def.id === 0
      ? (quality === 'low' ? 3 : quality === 'medium' ? 5 : 8)
      : (quality === 'low' ? 2 : quality === 'medium' ? 4 : 6);
  const fixtureMat = new THREE.MeshBasicMaterial({ color: def.palette.lightColor });
  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e0,
    emissive: def.palette.lightColor,
    emissiveIntensity: 0.92,
    roughness: 0.22,
    metalness: 0.08,
  });
  const bezelColor = def.archetype === 'poolrooms' ? 0xd9e1e2 : 0xd4d0c4;
  const bezelMat = new THREE.MeshStandardMaterial({ color: bezelColor, roughness: 0.42, metalness: 0.38 });
  const louverMat = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.32, metalness: 0.64 });
  const deadFixtureMat = new THREE.MeshStandardMaterial({ color: 0x6c6a60, roughness: 0.68, metalness: 0.12 });
  const fixtureInst = new THREE.InstancedMesh(fixtureGeo, fixtureMat, Math.max(1, fixtureCandidates.length));
  const bezelInst = new THREE.InstancedMesh(bezelGeo, bezelMat, Math.max(1, fixtureCandidates.length));
  const tubeInst = new THREE.InstancedMesh(tubeGeo, tubeMat, Math.max(1, fixtureCandidates.length * 2));
  const louverLongInst = new THREE.InstancedMesh(louverLongGeo, louverMat, Math.max(1, fixtureCandidates.length));
  const useCrossLouvers = quality !== 'low';
  const louverCrossInst = useCrossLouvers
    ? new THREE.InstancedMesh(louverCrossGeo, louverMat, Math.max(1, fixtureCandidates.length * 3))
    : null;

  fixtureCandidates.forEach((pos, idx) => {
    dummy.position.set(pos.x, pos.y + 0.008, pos.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bezelInst.setMatrixAt(idx, dummy.matrix);

    // Parabolic aluminum baffle dividers below the diffuser plane
    dummy.position.set(pos.x, pos.y - 0.008, pos.z);
    dummy.updateMatrix();
    louverLongInst.setMatrixAt(idx, dummy.matrix);

    if (louverCrossInst) {
      for (let cx = 0; cx < 3; cx++) {
        const offX = (cx - 1) * (cs * 0.105);
        dummy.position.set(pos.x + offX, pos.y - 0.008, pos.z);
        dummy.updateMatrix();
        louverCrossInst.setMatrixAt(idx * 3 + cx, dummy.matrix);
      }
    }

    if (pos.dead) {
      const deadMesh = new THREE.Mesh(fixtureGeo, deadFixtureMat);
      deadMesh.position.set(pos.x, pos.y - 0.002, pos.z);
      root.add(deadMesh);
      dummy.position.set(0, -50, 0);
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.updateMatrix();
      fixtureInst.setMatrixAt(idx, dummy.matrix);
      tubeInst.setMatrixAt(idx * 2, dummy.matrix);
      tubeInst.setMatrixAt(idx * 2 + 1, dummy.matrix);
      return;
    }
    dummy.position.set(pos.x, pos.y - 0.001, pos.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fixtureInst.setMatrixAt(idx, dummy.matrix);

    for (let t = 0; t < 2; t++) {
      dummy.position.set(pos.x, pos.y - 0.004, pos.z + (t === 0 ? -cs * 0.055 : cs * 0.055));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tubeInst.setMatrixAt(idx * 2 + t, dummy.matrix);
    }

    if (idx % Math.max(1, Math.floor(fixtureCandidates.length / maxPointLights)) === 0 && flickerLights.length < maxPointLights) {
      const isFlicker = rng() < def.palette.flickerChance;
      const pt = new THREE.PointLight(
        def.palette.lightColor,
        def.palette.lightIntensity,
        cs * 8.4,
        1.15,
      );
      pt.position.set(pos.x, Math.max(2.0, pos.y - 0.45), pos.z);
      root.add(pt);
      flickerLights.push({
        light: pt,
        baseIntensity: def.palette.lightIntensity,
        flickerChance: isFlicker ? Math.max(0.18, def.palette.flickerChance) : 0.02,
        phase: rng() * Math.PI * 2,
      });
      if (isFlicker && def.biome !== 'poolrooms' && def.archetype !== 'cavern' && def.id !== 28) {
        ambientSoundAnchors.push({ x: pos.x, y: pos.y, z: pos.z, kind: 'fluorescent_buzz' });
      }
    }
  });
  fixtureInst.instanceMatrix.needsUpdate = true;
  bezelInst.instanceMatrix.needsUpdate = true;
  tubeInst.instanceMatrix.needsUpdate = true;
  louverLongInst.instanceMatrix.needsUpdate = true;
  if (louverCrossInst) louverCrossInst.instanceMatrix.needsUpdate = true;
  if (fixtureCandidates.length > 0) {
    root.add(bezelInst, fixtureInst, tubeInst, louverLongInst);
    if (louverCrossInst) root.add(louverCrossInst);
  }

  // Spawn & Exit World Positions grounded cleanly on floorH
  const spawnWorld = gridToWorld(spawnCell.gx, spawnCell.gz, n, cs);
  const spawnY = sampleFloorHeight(spawnWorld.x, spawnWorld.z);
  const exitWorld = gridToWorld(exitCell.gx, exitCell.gz, n, cs);
  const exitY = sampleFloorHeight(exitWorld.x, exitWorld.z);

  let initialYaw = 0;
  if (spawnCell.gz + 1 < n && grid[spawnCell.gz + 1][spawnCell.gx] === 0) initialYaw = Math.PI;
  else if (spawnCell.gx + 1 < n && grid[spawnCell.gz][spawnCell.gx + 1] === 0) initialYaw = -Math.PI / 2;

  const exitGroup = new THREE.Group();
  exitGroup.position.set(exitWorld.x, exitY, exitWorld.z);
  // Side doorframe jamb colliders so player walks cleanly through the center doorway rather than clipping through posts
  addSolidBox(exitWorld.x - 0.80, exitY + 1.29, exitWorld.z, 0.20, 2.58, 0.26);
  addSolidBox(exitWorld.x + 0.80, exitY + 1.29, exitWorld.z, 0.20, 2.58, 0.26);
  addSolidBox(exitWorld.x, exitY + 2.58, exitWorld.z, 1.88, 0.24, 0.28);

  const lockedInitially = def.requiredFuses > 0;
  const exitBeaconMat = new THREE.MeshStandardMaterial({
    color: lockedInitially ? 0x9c6538 : 0x54916c,
    emissive: lockedInitially ? 0x522e12 : 0x244732,
    emissiveIntensity: 0.75,
    roughness: 0.42,
  });

  // Multi-part Architectural Exit Doorframe (casing, beveled lintel cornice, threshold sill, paneled door, wired glass & cylindrical panic bar)
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.48, metalness: 0.62 });
  const sillMat = new THREE.MeshStandardMaterial({ color: 0x727a84, roughness: 0.32, metalness: 0.82 });
  const postGeo = new THREE.BoxGeometry(0.18, 2.58, 0.24);
  const leftPost = new THREE.Mesh(postGeo, frameMat);
  leftPost.position.set(-0.80, 1.29, 0);
  const rightPost = new THREE.Mesh(postGeo, frameMat);
  rightPost.position.set(0.80, 1.29, 0);
  const topPost = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.22, 0.28), frameMat);
  topPost.position.set(0, 2.58, 0);
  const crownCornice = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.08, 0.34), frameMat);
  crownCornice.position.set(0, 2.71, 0);
  const thresholdPlate = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.04, 0.38), sillMat);
  thresholdPlate.position.set(0, 0.02, 0);

  const portalPlane = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 2.42, 0.08),
    new THREE.MeshStandardMaterial({
      color: lockedInitially ? 0x453f3a : 0x33473b,
      emissive: lockedInitially ? 0x17100b : 0x1b3626,
      emissiveIntensity: 0.48,
      roughness: 0.52,
      metalness: 0.42,
    }),
  );
  portalPlane.position.set(0, 1.21, 0);
  portalPlane.name = 'exitPortalPlane';

  const glassFrame = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.70, 0.10), frameMat);
  glassFrame.position.set(0.28, 1.72, 0);
  const doorGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.62, 0.115),
    new THREE.MeshStandardMaterial({ color: 0x89a8ba, roughness: 0.10, metalness: 0.32, transparent: true, opacity: 0.58 }),
  );
  doorGlass.position.set(0.28, 1.72, 0);

  const crashBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 1.06, 12),
    sillMat,
  );
  crashBar.rotation.z = Math.PI / 2;
  crashBar.position.set(0, 1.05, 0.075);

  const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.10), exitBeaconMat);
  signBox.position.set(0, 2.86, 0.06);

  exitGroup.add(leftPost, rightPost, topPost, crownCornice, thresholdPlate, portalPlane, glassFrame, doorGlass, crashBar, signBox);

  const exitLight = new THREE.PointLight(
    lockedInitially ? 0xc78950 : 0x7ac797,
    1.1,
    cs * 3.2,
    1.4,
  );
  exitLight.position.set(0, 2.4, 0.45);
  exitGroup.add(exitLight);
  root.add(exitGroup);

  const animatedProps: AnimatedProp[] = [];
  const distSq = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;
  const openCandidates = reachableCells
    .filter((c) => distSq(c.gx, c.gz, spawnCell.gx, spawnCell.gz) > 4 && distSq(c.gx, c.gz, exitCell.gx, exitCell.gz) > 2)
    .sort(() => rng() - 0.5);

  const pickups: PickupEntity[] = [];
  let cursor = 0;

  const isCellSafeForProp = (wx: number, wz: number) => {
    for (const aw of angledWalls) {
      const l2 = (aw.x2 - aw.x1) ** 2 + (aw.z2 - aw.z1) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((wx - aw.x1) * (aw.x2 - aw.x1) + (wz - aw.z1) * (aw.z2 - aw.z1)) / l2));
      const px = aw.x1 + t * (aw.x2 - aw.x1);
      const pz = aw.z1 + t * (aw.z2 - aw.z1);
      if (Math.hypot(wx - px, wz - pz) < 0.7) return false;
    }
    return true;
  };

  const occupiedCells = new Set<string>();
  const nextSafeCell = () => {
    while (cursor < openCandidates.length) {
      const c = openCandidates[cursor++];
      const key = `${c.gx},${c.gz}`;
      if (occupiedCells.has(key)) continue;
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      if (isCellSafeForProp(wp.x, wp.z)) {
        occupiedCells.add(key);
        return c;
      }
    }
    return openCandidates[0] ?? spawnCell;
  };

  const bottlePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.088, 0.0),
    new THREE.Vector2(0.092, 0.16),
    new THREE.Vector2(0.078, 0.21),
    new THREE.Vector2(0.038, 0.25),
    new THREE.Vector2(0.038, 0.285),
    new THREE.Vector2(0.0, 0.285),
  ];
  const bottleLatheGeo = new THREE.LatheGeometry(bottlePts, 20);

  const addPickupAtCell = (
    kind: PickupEntity['kind'],
    cell: { gx: number; gz: number },
    extra?: { label?: string; noteTitle?: string; noteText?: string },
  ) => {
    const wp = gridToWorld(cell.gx, cell.gz, n, cs);
    const fy = sampleFloorHeight(wp.x, wp.z);
    const id = `${def.id}_${kind}_${pickups.length + 1}`;
    pickups.push({
      id,
      kind,
      x: wp.x,
      y: fy + 0.16,
      z: wp.z,
      collected: false,
      label: extra?.label,
      noteTitle: extra?.noteTitle,
      noteText: extra?.noteText,
    });

    const meshGroup = new THREE.Group();
    meshGroup.position.set(wp.x, fy, wp.z);

    if (kind === 'almond_water') {
      const bottle = new THREE.Mesh(
        bottleLatheGeo,
        new THREE.MeshStandardMaterial({ color: 0x4b747e, roughness: 0.22, metalness: 0.18 }),
      );
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.044, 0.044, 0.04, 16),
        new THREE.MeshStandardMaterial({ color: 0xc2bcb0, roughness: 0.45 }),
      );
      cap.position.y = 0.295;
      meshGroup.add(bottle, cap);
    } else if (kind === 'battery') {
      const cellBody = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.42, metalness: 0.45 }),
      );
      cellBody.position.y = 0.09;
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.057, 0.057, 0.06, 16),
        new THREE.MeshStandardMaterial({ color: 0xb38336, roughness: 0.32, metalness: 0.72 }),
      );
      band.position.y = 0.145;
      const nip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.02, 12),
        new THREE.MeshStandardMaterial({ color: 0xcfd4da, roughness: 0.25, metalness: 0.85 }),
      );
      nip.position.y = 0.19;
      meshGroup.add(cellBody, band, nip);
    } else if (kind === 'medkit') {
      const caseMat = new THREE.MeshStandardMaterial({ color: 0xc4c2ba, roughness: 0.48, metalness: 0.15 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.24), caseMat);
      box.position.y = 0.06;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.03, 0.22), caseMat);
      lid.position.y = 0.13;
      const crossMat = new THREE.MeshStandardMaterial({ color: 0x7c2828, roughness: 0.55 });
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.036), crossMat);
      crossH.position.y = 0.148;
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.11), crossMat);
      crossV.position.y = 0.148;
      meshGroup.add(box, lid, crossH, crossV);
    } else if (kind === 'fuse') {
      const boxMat = new THREE.MeshStandardMaterial({ color: 0x3f4650, roughness: 0.48, metalness: 0.56 });
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.80, 0.24), boxMat);
      ped.position.y = 0.40;
      const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 12), boxMat);
      conduit.position.set(0.11, 0.42, -0.04);
      const ledBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.055, 0.255),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
      );
      ledBar.position.set(0, 0.68, 0);
      const lever = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.058, 0.17, 14),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xb45309, emissiveIntensity: 0.82, roughness: 0.28, metalness: 0.48 }),
      );
      lever.position.set(0, 0.88, 0);
      const floorRing = new THREE.Mesh(
        new THREE.RingGeometry(0.38, 0.49, 24),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false }),
      );
      floorRing.rotation.x = -Math.PI / 2;
      floorRing.position.y = 0.02;
      meshGroup.add(ped, conduit, ledBar, lever, floorRing);
    } else if (kind === 'relic') {
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.20, 0.27, 0.74, 18),
        new THREE.MeshStandardMaterial({ color: 0x32363c, roughness: 0.72 }),
      );
      ped.position.y = 0.37;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.20, 0.024, 10, 24),
        new THREE.MeshStandardMaterial({ color: 0xb08d44, roughness: 0.28, metalness: 0.82 }),
      );
      ring.position.y = 0.94;
      const artifact = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.12, 1),
        new THREE.MeshStandardMaterial({ color: 0x628b94, emissive: 0x16292e, emissiveIntensity: 0.42, roughness: 0.22, metalness: 0.6 }),
      );
      artifact.position.y = 0.94;
      meshGroup.add(ped, ring, artifact);
    } else {
      const sheetMat = new THREE.MeshStandardMaterial({ color: 0xcbc2ab, roughness: 0.92 });
      const sheetA = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.012, 0.33), sheetMat);
      sheetA.position.y = 0.012;
      sheetA.rotation.y = cell.gx * 0.7 + cell.gz * 0.3;
      const sheetB = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.010, 0.31), sheetMat);
      sheetB.position.set(0.02, 0.022, -0.01);
      sheetB.rotation.y = sheetA.rotation.y + 0.14;
      meshGroup.add(sheetA, sheetB);
    }

    meshGroup.name = `pickup_${id}`;
    root.add(meshGroup);
    contactShadows.push({
      x: wp.x,
      y: fy + 0.012,
      z: wp.z,
      sx: kind === 'medkit' ? 0.62 : kind === 'fuse' ? 0.68 : kind === 'relic' ? 0.85 : 0.42,
      sz: kind === 'medkit' ? 0.62 : kind === 'fuse' ? 0.68 : kind === 'relic' ? 0.85 : 0.42,
    });
  };

  const hidingSpots: HidingSpot[] = [];
  const lockerShellMat = new THREE.MeshStandardMaterial({ color: 0x677078, roughness: 0.46, metalness: 0.38 });
  const lockerTrimMat = new THREE.MeshStandardMaterial({ color: 0x454d54, roughness: 0.42, metalness: 0.55 });
  const lockerInnerMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.85, metalness: 0.15 });
  const lockerHardwareMat = new THREE.MeshStandardMaterial({ color: 0xadb5bd, roughness: 0.28, metalness: 0.82 });
  const addLockerAtCell = (cell: { gx: number; gz: number }) => {
    const wp = gridToWorld(cell.gx, cell.gz, n, cs);
    const ly = sampleFloorHeight(wp.x, wp.z);
    hidingSpots.push({ x: wp.x, y: ly, z: wp.z, radius: 1.25 });

    const booth = new THREE.Group();
    booth.position.set(wp.x, ly, wp.z);
    const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.09, 1.22), lockerTrimMat);
    basePlinth.position.y = 0.045;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.11, 1.26), lockerTrimMat);
    roof.position.y = 2.15;
    const crownCap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.04, 1.30), lockerShellMat);
    crownCap.position.y = 2.22;
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.26, 2.08, 0.08), lockerInnerMat);
    back.position.set(0, 1.09, -0.56);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.08, 1.16), lockerShellMat);
    sideL.position.set(-0.60, 1.09, 0);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.08, 1.16), lockerShellMat);
    sideR.position.set(0.60, 1.09, 0);
    // Partial front stile door leaves + stamped horizontal louver slots
    const doorStileL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.04, 0.05), lockerShellMat);
    doorStileL.position.set(-0.52, 1.08, 0.56);
    const doorStileR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.04, 0.05), lockerShellMat);
    doorStileR.position.set(0.52, 1.08, 0.56);
    const headerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.05), lockerShellMat);
    headerPanel.position.set(0, 1.98, 0.56);
    booth.add(basePlinth, roof, crownCap, back, sideL, sideR, doorStileL, doorStileR, headerPanel);
    for (let lv = 0; lv < 3; lv++) {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.018, 0.065), lockerTrimMat);
      louver.position.set(0, 1.92 + lv * 0.045, 0.565);
      booth.add(louver);
    }
    const grabBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 10), lockerHardwareMat);
    grabBar.position.set(-0.48, 1.08, 0.605);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.03), lockerHardwareMat);
    latch.position.set(0.48, 1.08, 0.59);
    booth.add(grabBar, latch);
    root.add(booth);
    contactShadows.push({ x: wp.x, y: ly + 0.015, z: wp.z, sx: 1.95, sz: 1.95 });

    // Hollow 3-wall solidBoxes collider (front entry +Z left clear so player can step inside to hide)
    addSolidBox(wp.x, ly + 1.09, wp.z - 0.56, 1.28, 2.15, 0.10);
    addSolidBox(wp.x - 0.60, ly + 1.09, wp.z, 0.10, 2.15, 1.18);
    addSolidBox(wp.x + 0.60, ly + 1.09, wp.z, 0.10, 2.15, 1.18);
    addSolidBox(wp.x, ly + 2.18, wp.z, 1.34, 0.14, 1.24);
  };

  const entitySpawns: Array<{ kind: EntityKind; x: number; y?: number; z: number; isBoss?: boolean }> = [];
  const warpDoors: WarpDoor[] = [];
  const secretZones: SecretZone[] = [];
  let pumpValve: PumpValve | null = null;

  const worldAtCell = (c: { gx: number; gz: number }) => {
    const wp = gridToWorld(c.gx, c.gz, n, cs);
    return { x: wp.x, y: sampleFloorHeight(wp.x, wp.z), z: wp.z };
  };

  const isWideClearCell = (gx: number, gz: number): boolean => {
    if (gx <= 1 || gx >= n - 2 || gz <= 1 || gz >= n - 2) return false;
    if (grid[gz][gx] !== 0) return false;
    if (distSq(gx, gz, spawnCell.gx, spawnCell.gz) <= 6 || distSq(gx, gz, exitCell.gx, exitCell.gz) <= 5) return false;
    const fy = floorH[gz][gx];
    let openAdj = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        if (grid[gz + dz]?.[gx + dx] !== 0 || Math.abs((floorH[gz + dz]?.[gx + dx] ?? 99) - fy) > 0.2) {
          return false;
        }
        openAdj++;
      }
    }
    if (openAdj < 8) return false;
    for (const sf of stairFlights) {
      if (gx >= sf.x0 - 1 && gx <= sf.x1 + 1 && gz >= sf.z0 - 1 && gz <= sf.z1 + 1) return false;
    }
    const wp = gridToWorld(gx, gz, n, cs);
    return isCellSafeForProp(wp.x, wp.z);
  };
  const nextWideClearCell = (): { gx: number; gz: number } | null => {
    for (const c of openCandidates) {
      const k = `${c.gx},${c.gz}`;
      if (occupiedCells.has(k)) continue;
      if (isWideClearCell(c.gx, c.gz)) {
        occupiedCells.add(k);
        return c;
      }
    }
    return null;
  };

  // Bespoke 3D architectural dressing grounded dynamically on local terrain elevation
  if (def.id === 0) {
    // Representative Showcase: Level 0 "The Lobby" — Damp 1990s Backrooms architectural relics, wet-floor markers, carpet blowers & cardboard cartons
    const yellowSignMat = new THREE.MeshStandardMaterial({ color: 0xcfa42a, roughness: 0.44, metalness: 0.06 });
    const darkInkMat = new THREE.MeshStandardMaterial({ color: 0x22201b, roughness: 0.72 });
    const dampCardboardMat = new THREE.MeshStandardMaterial({ color: 0x8a6d48, roughness: 0.91 });
    const cartonTapeMat = new THREE.MeshStandardMaterial({ color: 0xb79b68, roughness: 0.42 });
    const foldTopMat = new THREE.MeshStandardMaterial({ color: 0x9e957d, roughness: 0.56, metalness: 0.06 });
    const chromeLegMat = new THREE.MeshStandardMaterial({ color: 0x8f969d, roughness: 0.28, metalness: 0.82 });
    const blowerShellMat = new THREE.MeshStandardMaterial({ color: 0x385772, roughness: 0.46, metalness: 0.14 });
    const grilleMat = new THREE.MeshStandardMaterial({ color: 0x1b2025, roughness: 0.58, metalness: 0.45 });
    const dampPaperMat = new THREE.MeshStandardMaterial({ color: 0xd9d2be, roughness: 0.90 });
    const mugMat0 = new THREE.MeshStandardMaterial({ color: 0x7b332c, roughness: 0.32 });

    // Damp stagnant water-sheen stain patches beneath sunken basement wing & vestibule
    const sheenMat = new THREE.MeshStandardMaterial({
      color: 0x3a321d,
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (let gz = 2; gz < n - 2; gz += 3) {
      for (let gx = 2; gx < n - 2; gx += 3) {
        if (grid[gz][gx] === 0 && floorH[gz][gx] < -0.4 && (gx + gz) % 2 === 0) {
          const wp = gridToWorld(gx, gz, n, cs);
          const patch = new THREE.Mesh(new THREE.CircleGeometry(0.95 + ((gx * 7) % 4) * 0.22, 16), sheenMat);
          patch.rotation.x = -Math.PI / 2;
          patch.position.set(wp.x, floorH[gz][gx] + 0.012, wp.z);
          root.add(patch);
        }
      }
    }

    // 2 Folding Steel Tables tucked in wide bays with archival binders & ceramic mugs
    for (let i = 0; i < 2; i++) {
      const cell = nextWideClearCell();
      if (!cell) break;
      const w = worldAtCell(cell);
      const yaw = (i % 2) * (Math.PI / 2);
      const tbl = new THREE.Group();
      tbl.position.set(w.x, w.y, w.z);
      tbl.rotation.y = yaw;
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.046, 0.74), foldTopMat);
      top.position.y = 0.74;
      const apron = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.04, 0.66), chromeLegMat);
      apron.position.y = 0.70;
      tbl.add(top, apron);
      for (const lx of [-0.66, 0.66]) {
        for (const lz of [-0.28, 0.28]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.72, 8), chromeLegMat);
          leg.position.set(lx, 0.36, lz);
          tbl.add(leg);
        }
      }
      const binder = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.32), dampPaperMat);
      binder.position.set(-0.28, 0.79, -0.06);
      binder.rotation.y = 0.18;
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.095, 12), mugMat0);
      mug.position.set(0.38, 0.81, 0.12);
      tbl.add(binder, mug);
      root.add(tbl);
      addSolidRotatedBox(w.x, w.y + 0.42, w.z, 1.56, 0.84, 0.74, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.9, sz: 1.1 });
    }

    // 3 Industrial Carpet Dehumidifier Air Movers (near damp sunken basement ramp)
    const dryCells = reachableCells.filter((c) => isWideClearCell(c.gx, c.gz) && floorH[c.gz][c.gx] <= -0.15);
    for (let i = 0; i < 3; i++) {
      const cell = dryCells[i * 3] ?? nextWideClearCell();
      if (!cell) break;
      occupiedCells.add(`${cell.gx},${cell.gz}`);
      const w = worldAtCell(cell);
      const yaw = i * 1.1;
      const unit = new THREE.Group();
      unit.position.set(w.x, w.y, w.z);
      unit.rotation.y = yaw;
      const volute = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 16), blowerShellMat);
      volute.rotation.z = Math.PI / 2;
      volute.position.set(0, 0.24, 0);
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.34), blowerShellMat);
      snout.position.set(0, 0.10, 0.18);
      const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.38, 12), grilleMat);
      intake.rotation.z = Math.PI / 2;
      intake.position.set(0, 0.24, 0);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 12, Math.PI), chromeLegMat);
      handle.position.set(0, 0.44, -0.04);
      unit.add(volute, snout, intake, handle);
      root.add(unit);
      addSolidRotatedBox(w.x, w.y + 0.24, w.z, 0.44, 0.48, 0.56, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.013, z: w.z, sx: 0.85, sz: 0.85 });
    }

    // 3 Damp Corrugated Archive Box Stacks + 2 Fold-Out Wet Floor Signs in wide bays
    for (let i = 0; i < 3; i++) {
      const cell = nextWideClearCell();
      if (!cell) break;
      const w = worldAtCell(cell);
      const yaw = (i * 0.9 + 0.4) % (Math.PI * 2);
      const bGrp = new THREE.Group();
      bGrp.position.set(w.x, w.y, w.z);
      bGrp.rotation.y = yaw;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.38, 0.44), dampCardboardMat);
      b1.position.y = 0.19;
      const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.014, 0.06), cartonTapeMat);
      t1.position.y = 0.382;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.38), dampCardboardMat);
      b2.position.set(0.03, 0.54, -0.02);
      b2.rotation.y = 0.24;
      bGrp.add(b1, t1, b2);
      root.add(bGrp);
      addSolidRotatedBox(w.x, w.y + 0.36, w.z, 0.60, 0.72, 0.48, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.013, z: w.z, sx: 0.86, sz: 0.78 });
    }
    for (let i = 0; i < 2; i++) {
      const cell = nextWideClearCell();
      if (!cell) break;
      const w = worldAtCell(cell);
      const signGrp = new THREE.Group();
      signGrp.position.set(w.x, w.y, w.z);
      signGrp.rotation.y = 0.35 + i * 1.4;
      for (const side of [-1, 1]) {
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.66, 0.026), yellowSignMat);
        board.position.set(0, 0.31, side * 0.12);
        board.rotation.x = side * 0.24;
        const badge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.032), darkInkMat);
        badge.position.set(0, 0.36, side * 0.12);
        badge.rotation.x = side * 0.24;
        signGrp.add(board, badge);
      }
      root.add(signGrp);
      addSolidBox(w.x, w.y + 0.32, w.z, 0.38, 0.64, 0.42);
    }
  }

  // Bespoke 3D architectural dressing grounded dynamically on local terrain elevation
  if (def.id === 1) {
    const oakMat = new THREE.MeshStandardMaterial({ color: 0x9b7a53, roughness: 0.56, metalness: 0.04 });
    const frameSteelMat = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.42, metalness: 0.65 });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xaab1b7, roughness: 0.34, metalness: 0.72 });
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0x8f8872, roughness: 0.92, metalness: 0.02 });
    const beigePcMat = new THREE.MeshStandardMaterial({ color: 0xd4cbb5, roughness: 0.52, metalness: 0.05 });
    const beigeDarkMat = new THREE.MeshStandardMaterial({ color: 0xb7ad95, roughness: 0.58, metalness: 0.05 });
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x1c2b2c, emissive: 0x0f2422, emissiveIntensity: 0.55, roughness: 0.14, metalness: 0.25 });
    const chairFabricMat = new THREE.MeshStandardMaterial({ color: 0x3b444f, roughness: 0.88, metalness: 0.02 });
    const boxMat = new THREE.MeshStandardMaterial({ color: 0x8d6f4b, roughness: 0.88 });
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0xb79b6c, roughness: 0.45 });
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xdcd7c8, roughness: 0.90 });
    const mugMat = new THREE.MeshStandardMaterial({ color: 0x8d352e, roughness: 0.28, metalness: 0.08 });
    const brassLampMat = new THREE.MeshStandardMaterial({ color: 0x9c8248, roughness: 0.35, metalness: 0.75 });
    const lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xfbe5b0, emissive: 0xc29346, emissiveIntensity: 0.75, roughness: 0.35 });

    const buildOfficeBay = (wx: number, wy: number, wz: number, yaw: number, withLamp: boolean) => {
      const grp = new THREE.Group();
      grp.position.set(wx, wy, wz);
      grp.rotation.y = yaw;

      // L-shaped acoustic cubicle fabric partitions + anodized aluminum cap rails
      const backPart = new THREE.Mesh(new THREE.BoxGeometry(1.76, 1.44, 0.075), fabricMat);
      backPart.position.set(0, 0.72, -0.44);
      const backCap = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.045, 0.095), aluMat);
      backCap.position.set(0, 1.45, -0.44);
      const sidePart = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.44, 1.06), fabricMat);
      sidePart.position.set(-0.88, 0.72, 0.06);
      const sideCap = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.045, 1.10), aluMat);
      sideCap.position.set(-0.88, 1.45, 0.06);
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.48, 12), aluMat);
      postL.position.set(-0.88, 0.74, -0.44);
      const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.48, 12), aluMat);
      postR.position.set(0.88, 0.74, -0.44);
      grp.add(backPart, backCap, sidePart, sideCap, postL, postR);

      // Laminate beech desk + dark steel C-legs + modesty panel + 3-drawer rolling steel pedestal
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.045, 0.72), oakMat);
      top.position.set(0, 0.73, -0.02);
      const edgeTrim = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.035, 0.74), frameSteelMat);
      edgeTrim.position.set(0, 0.71, -0.02);
      const modesty = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.36, 0.025), frameSteelMat);
      modesty.position.set(0, 0.52, -0.30);
      grp.add(top, edgeTrim, modesty);
      for (const lx of [-0.68, 0.68]) {
        const vLeg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.69, 0.055), frameSteelMat);
        vLeg.position.set(lx, 0.355, -0.26);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.62), frameSteelMat);
        foot.position.set(lx, 0.018, -0.02);
        grp.add(vLeg, foot);
      }
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.64, 0.58), lockerShellMat);
      ped.position.set(0.46, 0.34, -0.02);
      grp.add(ped);
      for (let dr = 0; dr < 3; dr++) {
        const pull = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.02), aluMat);
        pull.position.set(0.46, 0.16 + dr * 0.19, 0.28);
        grp.add(pull);
      }

      // 90s Desktop PC horizontal unit + tapered CRT monitor + keyboard + mouse + desk clutter
      const pcCase = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.36), beigePcMat);
      pcCase.position.set(-0.14, 0.81, -0.14);
      const crtStand = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.06, 14), beigeDarkMat);
      crtStand.position.set(-0.14, 0.89, -0.13);
      const crtFront = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.16), beigePcMat);
      crtFront.position.set(-0.14, 1.07, -0.11);
      const crtBack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.24, 0.18), beigeDarkMat);
      crtBack.position.set(-0.14, 1.06, -0.26);
      const crtScreen = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.025), screenMat);
      crtScreen.position.set(-0.14, 1.07, -0.028);
      const kbd = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.024, 0.15), beigePcMat);
      kbd.position.set(-0.14, 0.765, 0.14);
      kbd.rotation.x = 0.08;
      const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.028, 0.10), beigePcMat);
      mouse.position.set(0.18, 0.765, 0.15);
      const folders = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.31), paperMat);
      folders.position.set(0.45, 0.78, -0.08);
      folders.rotation.y = 0.16;
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.095, 14), mugMat);
      mug.position.set(0.32, 0.80, 0.12);
      grp.add(pcCase, crtStand, crtFront, crtBack, crtScreen, kbd, mouse, folders, mug);

      if (withLamp) {
        const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.03, 14), brassLampMat);
        lampBase.position.set(-0.56, 0.77, -0.18);
        const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 8), brassLampMat);
        lampStem.position.set(-0.56, 0.94, -0.18);
        const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.11, 14), brassLampMat);
        lampHead.position.set(-0.48, 1.08, -0.10);
        lampHead.rotation.z = -0.35;
        const lampGlow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), lampBulbMat);
        lampGlow.position.set(-0.47, 1.04, -0.10);
        grp.add(lampBase, lampStem, lampHead, lampGlow);
      }

      // Ergonomic 5-star rolling swivel chair tucked cleanly in front of desk
      const chair = new THREE.Group();
      chair.position.set(-0.10, 0, 0.56);
      chair.rotation.y = 0.24;
      const cHub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.36, 10), frameSteelMat);
      cHub.position.y = 0.24;
      chair.add(cHub);
      for (let sp = 0; sp < 5; sp++) {
        const ang = (sp / 5) * Math.PI * 2;
        const legArm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.28), frameSteelMat);
        legArm.position.set(Math.sin(ang) * 0.13, 0.055, Math.cos(ang) * 0.13);
        legArm.rotation.y = ang;
        const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.022, 10), lockerInnerMat);
        caster.rotation.z = Math.PI / 2;
        caster.position.set(Math.sin(ang) * 0.25, 0.025, Math.cos(ang) * 0.25);
        chair.add(legArm, caster);
      }
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.44), chairFabricMat);
      seat.position.y = 0.45;
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.46, 0.045), frameSteelMat);
      spine.position.set(0, 0.65, 0.21);
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.38, 0.065), chairFabricMat);
      backrest.position.set(0, 0.77, 0.19);
      backrest.rotation.x = -0.10;
      for (const ax of [-0.24, 0.24]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.28), frameSteelMat);
        arm.position.set(ax, 0.61, 0.03);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.035), frameSteelMat);
        post.position.set(ax, 0.53, 0.06);
        chair.add(arm, post);
      }
      chair.add(seat, spine, backrest);
      grp.add(chair);

      root.add(grp);
      addSolidRotatedBox(wx, wy + 0.72, wz, 1.80, 1.48, 1.22, yaw);
      // Cover the protruding rolling swivel chair footprint cleanly in world space
      const chCos = Math.cos(yaw);
      const chSin = Math.sin(yaw);
      const chWx = wx + (-0.10) * chCos + 0.56 * chSin;
      const chWz = wz - (-0.10) * chSin + 0.56 * chCos;
      addSolidRotatedBox(chWx, wy + 0.48, chWz, 0.56, 0.96, 0.58, yaw);
      contactShadows.push({ x: wx, y: wy + 0.014, z: wz, sx: 2.25, sz: 1.95 });
    };

    const placeArchiveBoxes = (wx: number, wy: number, wz: number, yaw: number) => {
      const bGrp = new THREE.Group();
      bGrp.position.set(wx, wy, wz);
      bGrp.rotation.y = yaw;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.34, 0.38), boxMat);
      b1.position.set(0, 0.17, 0);
      const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.015, 0.06), tapeMat);
      t1.position.set(0, 0.342, 0);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.30, 0.34), boxMat);
      b2.position.set(0.04, 0.49, -0.02);
      b2.rotation.y = 0.22;
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.014, 0.055), tapeMat);
      t2.position.set(0.04, 0.642, -0.02);
      t2.rotation.y = 0.22;
      bGrp.add(b1, t1, b2, t2);
      root.add(bGrp);
      addSolidRotatedBox(wx, wy + 0.32, wz, 0.52, 0.66, 0.42, yaw);
      contactShadows.push({ x: wx, y: wy + 0.013, z: wz, sx: 0.78, sz: 0.72 });
    };

    const placeFilingCabinet = (wx: number, wy: number, wz: number, yaw: number) => {
      const fGrp = new THREE.Group();
      fGrp.position.set(wx, wy, wz);
      fGrp.rotation.y = yaw;
      const bodyC = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.36, 0.62), lockerShellMat);
      bodyC.position.y = 0.68;
      fGrp.add(bodyC);
      for (let d = 0; d < 4; d++) {
        const yD = 0.22 + d * 0.31;
        const face = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.27, 0.025), lockerTrimMat);
        face.position.set(0, yD, 0.315);
        const pull = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.025), aluMat);
        pull.position.set(0, yD + 0.03, 0.332);
        const label = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.015), paperMat);
        label.position.set(0, yD + 0.08, 0.328);
        fGrp.add(face, pull, label);
      }
      root.add(fGrp);
      addSolidRotatedBox(wx, wy + 0.68, wz, 0.50, 1.38, 0.64, yaw);
      contactShadows.push({ x: wx, y: wy + 0.014, z: wz, sx: 0.85, sz: 0.92 });
    };

    const placeConferenceSet = (wx: number, wy: number, wz: number) => {
      const cGrp = new THREE.Group();
      cGrp.position.set(wx, wy, wz);
      const tTop = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 1.16), oakMat);
      tTop.position.y = 0.74;
      const pedA = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.71, 14), frameSteelMat);
      pedA.position.set(-0.75, 0.355, 0);
      const pedB = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.71, 14), frameSteelMat);
      pedB.position.set(0.75, 0.355, 0);
      cGrp.add(tTop, pedA, pedB);
      for (const [cx, cz, cy] of [[-0.65, 0.74, 0], [0.65, 0.74, 0], [-0.65, -0.74, Math.PI], [0.65, -0.74, Math.PI]] as Array<[number, number, number]>) {
        const sc = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.42), chairFabricMat);
        sc.position.set(cx, 0.45, cz);
        const bk = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.055), chairFabricMat);
        bk.position.set(cx, 0.67, cz + (cy === 0 ? 0.18 : -0.18));
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.14, 0.42, 10), frameSteelMat);
        st.position.set(cx, 0.21, cz);
        cGrp.add(sc, bk, st);
      }
      root.add(cGrp);
      addSolidBox(wx, wy + 0.45, wz, 2.68, 0.90, 1.80);
      contactShadows.push({ x: wx, y: wy + 0.015, z: wz, sx: 3.1, sz: 2.0 });
    };

    // Showcase corporate workstations in verified wide office bays (never blocking 1-tile doorways like gx=8,gz=5)
    const deskCandidates: Array<{ gx: number; gz: number }> = [
      { gx: 6, gz: 3 },
      ...openCandidates,
    ];
    let deskPlaced = 0;
    for (let i = 0; i < deskCandidates.length && deskPlaced < 12; i++) {
      const c = deskCandidates[i];
      const key = `${c.gx},${c.gz}`;
      if (occupiedCells.has(key) || !isWideClearCell(c.gx, c.gz)) continue;
      const wp = worldAtCell(c);
      occupiedCells.add(key);
      const yaw = deskPlaced === 0 ? 0.55 : (deskPlaced % 4) * Math.PI * 0.5;
      buildOfficeBay(wp.x, wp.y, wp.z, yaw, deskPlaced % 2 === 0);
      if (deskPlaced % 2 === 1) {
        placeArchiveBoxes(wp.x + 1.12, wp.y, wp.z - 0.32, deskPlaced * 0.4);
      }
      deskPlaced++;
    }

    for (let fi = 0; fi < 5; fi++) {
      const fc = nextWideClearCell() ?? nextSafeCell();
      const fwp = worldAtCell(fc);
      placeFilingCabinet(fwp.x, fwp.y, fwp.z, (fi % 4) * (Math.PI * 0.5));
    }
    const confCell = { gx: Math.floor(n / 2) + 1, gz: Math.floor(n / 2) - 1 };
    if (isWideClearCell(confCell.gx, confCell.gz) && !occupiedCells.has(`${confCell.gx},${confCell.gz}`)) {
      occupiedCells.add(`${confCell.gx},${confCell.gz}`);
      const cwp = worldAtCell(confCell);
      placeConferenceSet(cwp.x, cwp.y, cwp.z);
    }

    // Water cooler dispenser in clean open alcove cell
    const coolerCell = nextWideClearCell() ?? nextSafeCell();
    const cw = worldAtCell(coolerCell);
    const cooler = new THREE.Group();
    cooler.position.set(cw.x, cw.y, cw.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.96, 0.38), beigePcMat);
    body.position.y = 0.48;
    const jug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.145, 0.42, 16),
      new THREE.MeshStandardMaterial({ color: 0x5ba8c8, roughness: 0.15, metalness: 0.12, transparent: true, opacity: 0.76 }),
    );
    jug.position.y = 1.18;
    cooler.add(body, jug);
    root.add(cooler);
    addSolidBox(cw.x, cw.y + 0.68, cw.z, 0.44, 1.38, 0.44);
    contactShadows.push({ x: cw.x, y: cw.y + 0.014, z: cw.z, sx: 0.68, sz: 0.68 });

    const secCell = nextSafeCell();
    const secW = worldAtCell(secCell);
    secretZones.push({ x: secW.x, y: secW.y, z: secW.z, label: 'Hidden Executive Mezzanine', found: false });
    addPickupAtCell('lore_note', secCell, {
      noteTitle: 'SECRET MEMO // ROOM 404-B',
      noteText: 'We tried rewiring the three main breakers, but the hallways shift height and loop back when nobody watches.',
    });
    const wA = worldAtCell(nextSafeCell());
    const wB = worldAtCell(nextSafeCell());
    warpDoors.push({ fromX: wA.x, fromY: wA.y, fromZ: wA.z, toX: wB.x, toY: wB.y, toZ: wB.z, label: 'Shifting Office Doorway' });
  } else if (def.id === 2) {
    const vCell = nextWideClearCell() ?? openCandidates[2] ?? spawnCell;
    const vw = worldAtCell(vCell);
    pumpValve = { x: vw.x, y: vw.y, z: vw.z, activated: false };
    const valveMesh = new THREE.Group();
    valveMesh.name = 'pumpValveObj';
    valveMesh.position.set(vw.x, vw.y + 1.1, vw.z);
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.075, 10, 18),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, emissiveIntensity: 0.65, roughness: 0.35, metalness: 0.4 }),
    );
    const spokeA = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), new THREE.MeshStandardMaterial({ color: 0x991b1b, metalness: 0.5 }));
    const spokeB = spokeA.clone();
    spokeB.rotation.z = Math.PI / 2;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.1, 10), new THREE.MeshStandardMaterial({ color: 0x566475, metalness: 0.6, roughness: 0.4 }));
    stand.position.y = -0.55;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 10), new THREE.MeshStandardMaterial({ color: 0x3b4450, metalness: 0.7 }));
    collar.position.y = -1.06;
    const valveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.54, 0.68, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    );
    valveRing.rotation.x = -Math.PI / 2;
    valveRing.position.y = -1.08;
    valveMesh.add(wheel, spokeA, spokeB, stand, collar, valveRing);
    root.add(valveMesh);
    addSolidBox(vw.x, vw.y + 0.55, vw.z, 0.54, 1.25, 0.54);
    const secW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.6)] ?? exitCell);
    secretZones.push({ x: secW.x, y: secW.y, z: secW.z, label: 'Submerged Pump Control Cistern', found: false });
  } else if (def.id === 3) {
    const rec = worldAtCell({ gx: Math.min(n - 2, spawnCell.gx + 1), gz: Math.min(n - 2, spawnCell.gz + 1) });
    const recGrp = new THREE.Group();
    recGrp.position.set(rec.x, rec.y, rec.z);
    const mahogMat = new THREE.MeshStandardMaterial({ color: 0x572d25, roughness: 0.5 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc29b45, metalness: 0.75, roughness: 0.3 });
    const counterBase = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.0, 0.76), mahogMat);
    counterBase.position.y = 0.5;
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.08, 0.9), new THREE.MeshStandardMaterial({ color: 0x2c1b18, roughness: 0.35 }));
    counterTop.position.y = 1.04;
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), brassMat);
    bell.position.set(0.65, 1.12, 0.2);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.34, 8), brassMat);
    lampBase.position.set(-0.7, 1.25, -0.1);
    const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0x2a5b44, roughness: 0.4 }));
    lampShade.position.set(-0.7, 1.46, -0.1);
    recGrp.add(counterBase, counterTop, bell, lampBase, lampShade);
    root.add(recGrp);
    addSolidBox(rec.x, rec.y + 0.56, rec.z, 2.44, 1.12, 0.92);
    const impW = worldAtCell(openCandidates[4] ?? spawnCell);
    const weirdGrp = new THREE.Group();
    weirdGrp.position.set(impW.x, impW.y + 2.45, impW.z);
    weirdGrp.rotation.z = Math.PI * 0.14;
    const weirdTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 1.15), mahogMat);
    weirdGrp.add(weirdTop);
    for (const lx of [-0.46, 0.46]) {
      for (const lz of [-0.46, 0.46]) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.72, 6), mahogMat);
        l.position.set(lx, -0.36, lz);
        weirdGrp.add(l);
      }
    }
    root.add(weirdGrp);
    secretZones.push({ x: impW.x, y: impW.y, z: impW.z, label: 'Impossible Suite 313', found: false });
    const w1 = worldAtCell(openCandidates[3] ?? spawnCell);
    const w2 = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.7)] ?? exitCell);
    warpDoors.push({ fromX: w1.x, fromY: w1.y, fromZ: w1.z, toX: w2.x, toY: w2.y, toZ: w2.z, label: 'Suite 209 -> Grand Ballroom Mezzanine' });
  } else if (def.id === 4) {
    // Detailed abandoned sedans: contoured hood/cabin/trunk, rubber bumpers, alloy rims, head/tail lights, mirrors + exact colliders
    const carColors = [0x64748b, 0x991b1b, 0x2548a8, 0x4a7319, 0xc8ccd2];
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.88 });
    const alloyMat = new THREE.MeshStandardMaterial({ color: 0xbac2cb, roughness: 0.28, metalness: 0.78 });
    const bumperMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.75 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x182530, roughness: 0.12, metalness: 0.68 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xd97706, emissiveIntensity: 0.25 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.3 });
    for (let i = 0; i < 8; i++) {
      const cell = nextWideClearCell();
      if (!cell) break;
      const wp = worldAtCell(cell);
      const yaw = (i % 3) * 0.32;
      const car = new THREE.Group();
      car.position.set(wp.x, wp.y, wp.z);
      car.rotation.y = yaw;
      const mat = new THREE.MeshStandardMaterial({ color: carColors[i % carColors.length], roughness: 0.36, metalness: 0.45 });
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.46, 2.74), mat);
      chassis.position.y = 0.46;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.18, 0.82), mat);
      hood.position.set(0, 0.64, 0.92);
      hood.rotation.x = 0.08;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.46, 1.30), mat);
      cabin.position.set(0, 0.90, -0.08);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.38, 1.34), glassMat);
      windshield.position.set(0, 0.89, -0.08);
      const bumpF = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.12), bumperMat);
      bumpF.position.set(0, 0.28, 1.38);
      const bumpB = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.12), bumperMat);
      bumpB.position.set(0, 0.28, -1.38);
      car.add(chassis, hood, cabin, windshield, bumpF, bumpB);
      for (const mx of [-0.84, 0.84]) {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.10), mat);
        mir.position.set(mx, 0.78, 0.42);
        car.add(mir);
      }
      for (const wx of [-0.79, 0.79]) {
        for (const wz of [-0.85, 0.85]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.18, 16), tireMat);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(wx, 0.28, wz);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.195, 12), alloyMat);
          hub.rotation.z = Math.PI / 2;
          hub.position.set(wx, 0.28, wz);
          car.add(wheel, hub);
        }
      }
      for (const hx of [-0.54, 0.54]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.06), headMat);
        hl.position.set(hx, 0.54, 1.37);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.06), tailMat);
        tl.position.set(hx, 0.54, -1.37);
        car.add(hl, tl);
      }
      root.add(car);
      addSolidRotatedBox(wp.x, wp.y + 0.65, wp.z, 1.66, 1.30, 2.86, yaw);
      contactShadows.push({ x: wp.x, y: wp.y + 0.014, z: wp.z, sx: 2.0, sz: 3.1 });
    }
    const secW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.55)] ?? exitCell);
    secretZones.push({ x: secW.x, y: secW.y, z: secW.z, label: 'Helical Exhaust Shaft Alcove', found: false });
  } else if (def.id === 5) {
    const midCell = { gx: Math.floor(n / 2), gz: Math.floor(n / 2) };
    const center = worldAtCell(midCell);
    const marbleMat = new THREE.MeshStandardMaterial({ color: 0xdcebf0, roughness: 0.28 });
    const poolWaterMat = new THREE.MeshStandardMaterial({ color: 0x3898ab, roughness: 0.15, metalness: 0.35 });
    const fountainGrp = new THREE.Group();
    fountainGrp.position.set(center.x, center.y, center.z);
    const outerRim = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.22, 10, 24), marbleMat);
    outerRim.rotation.x = Math.PI / 2;
    outerRim.position.y = 0.55;
    const basinWall = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 2.05, 0.55, 24), marbleMat);
    basinWall.position.y = 0.275;
    const basinWater = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.08, 24), poolWaterMat);
    basinWater.position.y = 0.50;
    const midPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 0.95, 14), marbleMat);
    midPedestal.position.y = 0.95;
    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.45, 0.28, 18), marbleMat);
    upperBowl.position.y = 1.45;
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 12), marbleMat);
    finial.position.y = 1.85;
    fountainGrp.add(outerRim, basinWall, basinWater, midPedestal, upperBowl, finial);
    const neonFrame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.58, 0.16), new THREE.MeshStandardMaterial({ color: 0x2a2e38, metalness: 0.5 }));
    neonFrame.position.set(center.x, center.y + 4.4, center.z - cs * 2 - 0.04);
    const neon = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.40, 0.10), new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    neon.position.set(center.x, center.y + 4.4, center.z - cs * 2 + 0.05);
    root.add(fountainGrp, neonFrame, neon);
    addSolidBox(center.x, center.y + 0.95, center.z, 3.85, 1.95, 3.85);
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0x8d99a6, metalness: 0.75, roughness: 0.3 });
    const seatMat5 = new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.65 });
    for (let i = 0; i < 6; i++) {
      const tc = nextWideClearCell();
      if (!tc) break;
      const wp = worldAtCell(tc);
      const tGrp = new THREE.Group();
      tGrp.position.set(wp.x, wp.y, wp.z);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 16), tableMat);
      top.position.y = 0.72;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.70, 10), chromeMat);
      stem.position.y = 0.36;
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.05, 12), chromeMat);
      foot.position.y = 0.025;
      tGrp.add(top, stem, foot);
      for (const cx of [-0.68, 0.68]) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), seatMat5);
        ch.position.set(cx, 0.44, 0);
        const cb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.36), seatMat5);
        cb.position.set(cx + (cx > 0 ? 0.16 : -0.16), 0.64, 0);
        tGrp.add(ch, cb);
      }
      root.add(tGrp);
      addSolidBox(wp.x, wp.y + 0.42, wp.z, 1.38, 0.84, 1.15);
    }
    const secW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.72)] ?? exitCell);
    secretZones.push({ x: secW.x, y: secW.y, z: secW.z, label: 'Hidden Mall Security Corridor', found: false });
  } else if (def.id === 6) {
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0dae0, metalness: 0.85, roughness: 0.18 });
    const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xe6efef, roughness: 0.28, metalness: 0.08 });
    const grateMat = new THREE.MeshStandardMaterial({ color: 0x5c6468, metalness: 0.65, roughness: 0.42 });

    // Stainless tubular pool ladders on stepped pool edges & tiled deck benches
    let laddersPlaced = 0;
    for (let gz = 2; gz < n - 2 && laddersPlaced < 5; gz++) {
      for (let gx = 2; gx < n - 2 && laddersPlaced < 5; gx++) {
        if (grid[gz][gx] === 0 && floorH[gz][gx] >= 0 && grid[gz + 1]?.[gx] === 3) {
          const wp = gridToWorld(gx, gz, n, cs);
          const fy = floorH[gz][gx];
          const lad = new THREE.Group();
          lad.position.set(wp.x, fy, wp.z + cs * 0.45);
          for (const rx of [-0.26, 0.26]) {
            const railV = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.55, 10), chromeMat);
            railV.position.set(rx, 0.10, 0.14);
            const arch = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 14, Math.PI), chromeMat);
            arch.rotation.y = Math.PI / 2;
            arch.position.set(rx, 0.85, -0.02);
            const anchor = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 10), chromeMat);
            anchor.position.set(rx, 0.64, -0.18);
            lad.add(railV, arch, anchor);
          }
          for (let r = 0; r < 3; r++) {
            const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.52, 8), chromeMat);
            rung.rotation.z = Math.PI / 2;
            rung.position.set(0, -0.45 + r * 0.28, 0.14);
            lad.add(rung);
          }
          root.add(lad);
          addSolidBox(wp.x, fy + 0.48, wp.z + cs * 0.45, 0.58, 0.96, 0.36);
          laddersPlaced++;
        }
      }
    }
    for (let bi = 0; bi < 4; bi++) {
      const bc = nextWideClearCell() ?? nextSafeCell();
      const bw = worldAtCell(bc);
      if (grid[bc.gz]?.[bc.gx] === 0) {
        const yaw = (bi % 2) * (Math.PI * 0.5);
        const bGrp = new THREE.Group();
        bGrp.position.set(bw.x, bw.y, bw.z);
        bGrp.rotation.y = yaw;
        const slab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.11, 0.52), ceramicMat);
        slab.position.y = 0.42;
        const pL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.38, 0.46), ceramicMat);
        pL.position.set(-0.52, 0.19, 0);
        const pR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.38, 0.46), ceramicMat);
        pR.position.set(0.52, 0.19, 0);
        bGrp.add(slab, pL, pR);
        root.add(bGrp);
        addSolidRotatedBox(bw.x, bw.y + 0.25, bw.z, 1.56, 0.50, 0.54, yaw);
        contactShadows.push({ x: bw.x, y: bw.y + 0.014, z: bw.z, sx: 1.8, sz: 0.85 });
      }
    }
    const grate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 16), grateMat);
    const mw = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    grate.position.set(mw.x, mw.y + 0.016, mw.z);
    root.add(grate);

    const vw = worldAtCell(nextWideClearCell() ?? nextSafeCell());
    pumpValve = { x: vw.x, y: vw.y, z: vw.z, activated: false };
    const secW = worldAtCell(nextSafeCell());
    secretZones.push({ x: secW.x, y: secW.y, z: secW.z, label: 'Deep Bathhouse Plunge Shaft', found: false });
  } else if (def.id === 7) {
    const slideMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.28, metalness: 0.06 });
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32 });
    const strutMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.68, roughness: 0.32 });
    const sw = worldAtCell(nextWideClearCell() ?? openCandidates[2] ?? spawnCell);
    const ew = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell);
    const slideGrp = new THREE.Group();
    slideGrp.position.set(sw.x, sw.y, sw.z);
    const slide = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.52, 3.8, 16), slideMat);
    slide.rotation.x = Math.PI * 0.32;
    slide.position.set(0, 1.45, 0);
    slideGrp.add(slide);
    for (const offset of [-1.2, 0, 1.2]) {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.06, 10, 16), ringMat);
      collar.rotation.x = Math.PI * 0.32;
      collar.position.set(0, 1.45 + offset * 0.54, offset * 0.84);
      slideGrp.add(collar);
    }
    for (const lx of [-0.42, 0.42]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.85, 10), strutMat);
      leg.position.set(lx, 0.92, -0.75);
      slideGrp.add(leg);
    }
    const plat = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.95), strutMat);
    plat.position.set(0, 1.82, -0.75);
    slideGrp.add(plat);
    root.add(slideGrp);
    addSolidBox(sw.x, sw.y + 1.15, sw.z, 1.24, 2.30, 1.75);
    warpDoors.push({ fromX: sw.x, fromY: sw.y, fromZ: sw.z, toX: ew.x, toY: ew.y, toZ: ew.z, label: 'Ride Giant Slide -> Sunken Wave Basin' });
    secretZones.push({ x: ew.x, y: ew.y, z: ew.z, label: 'Hidden Slide Control Platform', found: false });
  } else if (def.id === 8) {
    // Detailed Stainless Steel Subway Car: corrugated ribs, double sliding doors, HVAC roof pods, destination marquee, bogie wheels + exact collider
    const trainMat = new THREE.MeshStandardMaterial({ color: 0x5c6672, metalness: 0.72, roughness: 0.32 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.26 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x263848, emissive: 0x7a6c40, emissiveIntensity: 0.38, roughness: 0.14, metalness: 0.3 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x565e68, metalness: 0.8, roughness: 0.4 });
    const tieMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 });
    const bogieMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.6, metalness: 0.7 });
    const tw = worldAtCell(nextWideClearCell() ?? openCandidates[3] ?? spawnCell);
    const carGrp = new THREE.Group();
    carGrp.position.set(tw.x, tw.y, tw.z);
    const carBody = new THREE.Mesh(new THREE.BoxGeometry(2.25, 2.05, 5.6), trainMat);
    carBody.position.y = 1.32;
    const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.12, 5.6, 14), trimMat);
    roofCap.rotation.x = Math.PI / 2;
    roofCap.scale.set(1, 1, 0.36);
    roofCap.position.y = 2.34;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 5.62), new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 }));
    stripe.position.y = 1.05;
    const headSign = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.08), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    headSign.position.set(0, 2.15, 2.82);
    carGrp.add(carBody, roofCap, stripe, headSign);
    for (const hvacZ of [-1.45, 1.45]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, 1.25), trimMat);
      pod.position.set(0, 2.68, hvacZ);
      carGrp.add(pod);
    }
    for (let wz = -1.9; wz <= 1.9; wz += 1.25) {
      for (const sx of [-1.14, 1.14]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, 0.78), winMat);
        win.position.set(sx, 1.56, wz);
        carGrp.add(win);
      }
    }
    for (const wz of [-1.8, 1.8]) {
      for (const bx of [-0.72, 0.72]) {
        const bogieW = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 12), bogieMat);
        bogieW.rotation.z = Math.PI / 2;
        bogieW.position.set(bx, 0.28, wz);
        carGrp.add(bogieW);
      }
    }
    for (const rx of [-0.72, 0.72]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 8.8), railMat);
      rail.position.set(rx, 0.06, 0);
      carGrp.add(rail);
    }
    for (let tz = -4.0; tz <= 4.0; tz += 0.65) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.07, 0.18), tieMat);
      tie.position.set(0, 0.035, tz);
      carGrp.add(tie);
    }
    root.add(carGrp);
    addSolidBox(tw.x, tw.y + 1.28, tw.z, 2.28, 2.56, 5.64);
    const dw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.8)] ?? exitCell);
    warpDoors.push({ fromX: tw.x + 1.45, fromY: tw.y, fromZ: tw.z, toX: dw.x, toY: dw.y, toZ: dw.z, label: 'Board Operational Train -> South Terminal' });
    secretZones.push({ x: dw.x, y: dw.y, z: dw.z, label: 'Subway Skybridge Control Lounge', found: false });
  } else if (def.id === 9) {
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x623e24, roughness: 0.78 });
    const bookColors = [0x8b2e2e, 0x2c5282, 0x2f6b47, 0x8f6f2c];
    for (let i = 0; i < 6; i++) {
      const sc = nextWideClearCell();
      if (!sc) break;
      const wp = worldAtCell(sc);
      const rack = new THREE.Group();
      rack.position.set(wp.x + 0.5, wp.y, wp.z);
      for (const sx of [-0.68, 0.68]) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 0.44), shelfMat);
        side.position.set(sx, 1.05, 0);
        rack.add(side);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 0.04), shelfMat);
      back.position.set(0, 1.05, -0.2);
      rack.add(back);
      for (let sy = 0.25; sy <= 1.95; sy += 0.42) {
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 0.42), shelfMat);
        board.position.set(0, sy, 0);
        rack.add(board);
        if (sy < 1.8) {
          const bk = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.26), new THREE.MeshStandardMaterial({ color: bookColors[(i + Math.round(sy * 3)) % bookColors.length], roughness: 0.85 }));
          bk.position.set((sy % 2 === 0 ? -0.22 : 0.22), sy + 0.16, 0.04);
          rack.add(bk);
        }
      }
      root.add(rack);
      addSolidBox(wp.x + 0.5, wp.y + 1.05, wp.z, 1.44, 2.12, 0.48);
    }
    const aw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.65)] ?? exitCell);
    secretZones.push({ x: aw.x, y: aw.y, z: aw.z, label: 'Subterranean School Archive', found: false });
  } else if (def.id === 10) {
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x1d2532, metalness: 0.72, roughness: 0.34 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x384354, metalness: 0.75, roughness: 0.35 });
    const blueLed = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const redLed = new THREE.MeshBasicMaterial({ color: 0xf87171 });
    for (let i = 0; i < 12; i++) {
      const sc = nextWideClearCell();
      if (!sc) break;
      const wp = worldAtCell(sc);
      const rackGrp = new THREE.Group();
      rackGrp.position.set(wp.x, wp.y, wp.z);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.42, 0.88), rackMat);
      body.position.y = 1.21;
      const topHood = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.96), railMat);
      topHood.position.y = 2.47;
      rackGrp.add(body, topHood);
      for (let by = 0.45; by <= 2.1; by += 0.42) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 0.92), railMat);
        blade.position.y = by;
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.94), (i + Math.round(by * 2)) % 3 === 0 ? redLed : blueLed);
        led.position.set(0.2, by, 0);
        rackGrp.add(blade, led);
      }
      root.add(rackGrp);
      addSolidBox(wp.x, wp.y + 1.25, wp.z, 0.96, 2.52, 0.96);
    }
    const sw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.75)] ?? exitCell);
    secretZones.push({ x: sw.x, y: sw.y, z: sw.z, label: 'Cryogenic Core Catwalk Vault', found: false });
  } else if (def.id === 11) {
    const beltMat = new THREE.MeshStandardMaterial({ color: 0x282d36, roughness: 0.75, metalness: 0.45 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x623030, roughness: 0.5, metalness: 0.6 });
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0x768290, metalness: 0.8, roughness: 0.3 });
    const redBeacon = new THREE.MeshBasicMaterial({ color: 0xff4040 });
    for (let i = 0; i < 6; i++) {
      const fc = nextWideClearCell();
      if (!fc) break;
      const wp = worldAtCell(fc);
      const convGrp = new THREE.Group();
      convGrp.position.set(wp.x, wp.y, wp.z);
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 4.6), frameMat);
      railL.position.set(-0.68, 0.62, 0);
      const railR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 4.6), frameMat);
      railR.position.set(0.68, 0.62, 0);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.1, 4.4), beltMat);
      tread.position.y = 0.60;
      convGrp.add(railL, railR, tread);
      for (const lz of [-1.9, 0, 1.9]) {
        for (const lx of [-0.62, 0.62]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.60, 8), frameMat);
          leg.position.set(lx, 0.30, lz);
          convGrp.add(leg);
        }
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.32, 10), rollerMat);
        roller.rotation.z = Math.PI / 2;
        roller.position.set(0, 0.67, lz);
        convGrp.add(roller);
      }
      const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 8.5, 14), frameMat);
      chimney.position.set(1.5, 4.25, 0);
      convGrp.add(chimney);
      for (const ry of [1.2, 3.8, 6.4]) {
        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 14), rollerMat);
        flange.position.set(1.5, ry, 0);
        convGrp.add(flange);
      }
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.28, 12), redBeacon);
      beacon.position.set(1.5, 2.6, 0);
      convGrp.add(beacon);
      root.add(convGrp);
      addSolidBox(wp.x, wp.y + 0.42, wp.z, 1.44, 0.84, 4.64);
      addSolidBox(wp.x + 1.5, wp.y + 4.25, wp.z, 1.12, 8.5, 1.12);
    }
    const tsW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.6)] ?? spawnCell);
    const teW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.85)] ?? exitCell);
    warpDoors.push({ fromX: tsW.x, fromY: tsW.y, fromZ: tsW.z, toX: teW.x, toY: teW.y, toZ: teW.z, label: 'Boiler Flue Access -> Rear Foundry Catwalk' });
    secretZones.push({ x: teW.x, y: teW.y, z: teW.z, label: 'Hidden Steam Flue Catwalk', found: false });
  } else if (def.id === 12) {
    const sheetMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.55 });
    const frameSteel = new THREE.MeshStandardMaterial({ color: 0x708294, metalness: 0.7, roughness: 0.32 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x25282e, roughness: 0.8 });
    const orLight = new THREE.MeshBasicMaterial({ color: 0x8be2fc });
    for (let i = 0; i < 8; i++) {
      const bc = nextWideClearCell();
      if (!bc) break;
      const wp = worldAtCell(bc);
      const localC = sampleCeilHeight(wp.x, wp.z) || wh;
      const bedGrp = new THREE.Group();
      bedGrp.position.set(wp.x, wp.y, wp.z);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.1, 1.94), frameSteel);
      frame.position.y = 0.42;
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 1.84), sheetMat);
      mattress.position.y = 0.56;
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.34), sheetMat);
      pillow.position.set(0, 0.68, -0.66);
      const headBoard = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.58, 0.06), frameSteel);
      headBoard.position.set(0, 0.65, -0.96);
      const footBoard = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.44, 0.06), frameSteel);
      footBoard.position.set(0, 0.56, 0.96);
      bedGrp.add(frame, mattress, pillow, headBoard, footBoard);
      for (const railSide of [-0.50, 0.50]) {
        const sRail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.22, 1.05), frameSteel);
        sRail.position.set(railSide, 0.66, -0.1);
        bedGrp.add(sRail);
      }
      const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 1.65, 8), frameSteel);
      ivPole.position.set(-0.62, 0.85, -0.82);
      const ivBag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 0.05), orLight);
      ivBag.position.set(-0.62, 1.52, -0.74);
      bedGrp.add(ivPole, ivBag);
      for (const lx of [-0.42, 0.42]) {
        for (const lz of [-0.88, 0.88]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), frameSteel);
          leg.position.set(lx, 0.21, lz);
          bedGrp.add(leg);
        }
      }
      const wcGrp = new THREE.Group();
      wcGrp.position.set(1.1, 0, 0.1);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.44), tireMat);
      seat.position.y = 0.46;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.05), tireMat);
      back.position.set(0, 0.72, -0.2);
      wcGrp.add(seat, back);
      for (const wx of [-0.28, 0.28]) {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 8, 16), tireMat);
        wheel.rotation.y = Math.PI / 2;
        wheel.position.set(wx, 0.26, 0);
        wcGrp.add(wheel);
      }
      bedGrp.add(wcGrp);
      const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8), frameSteel);
      lampArm.position.set(wp.x, localC - 0.25, wp.z);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.14, 16), orLight);
      lamp.position.set(wp.x, localC - 0.52, wp.z);
      root.add(bedGrp, lampArm, lamp);
      addSolidBox(wp.x, wp.y + 0.55, wp.z, 1.06, 1.10, 1.98);
      addSolidBox(wp.x + 1.1, wp.y + 0.48, wp.z + 0.1, 0.62, 0.96, 0.54);
    }
    const wA = worldAtCell(openCandidates[3] ?? spawnCell);
    const wB = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.72)] ?? exitCell);
    warpDoors.push({ fromX: wA.x, fromY: wA.y, fromZ: wA.z, toX: wB.x, toY: wB.y, toZ: wB.z, label: 'Surgical Observation Airlock -> Ward C' });
    secretZones.push({ x: wB.x, y: wB.y, z: wB.z, label: 'Quarantine Surgical Amphitheater', found: false });
  } else if (def.id === 13) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c361d, roughness: 0.76 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b2110, roughness: 0.7 });
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.12 });
    for (let i = 0; i < 12; i++) {
      const lc = nextWideClearCell();
      if (!lc) break;
      const wp = worldAtCell(lc);
      const rackGrp = new THREE.Group();
      rackGrp.position.set(wp.x + 0.65, wp.y, wp.z);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.54, 9.2, 2.2), woodMat);
      body.position.y = 4.6;
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 2.38), trimMat);
      cornice.position.y = 9.3;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.25, 2.34), trimMat);
      plinth.position.y = 0.125;
      rackGrp.add(body, cornice, plinth);
      for (let sy = 1.2; sy < 8.8; sy += 1.5) {
        const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.06, 2.24), trimMat);
        ledge.position.y = sy;
        rackGrp.add(ledge);
      }
      root.add(rackGrp);
      addSolidBox(wp.x + 0.65, wp.y + 4.6, wp.z, 0.68, 9.2, 2.34);
      if (i % 4 === 0) {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.9, 14, 12), beamMat);
        shaft.position.set(wp.x - 0.6, wp.y + 7.0, wp.z);
        root.add(shaft);
      }
    }
    addPickupAtCell('lore_note', openCandidates[1] ?? spawnCell, {
      noteTitle: 'MAP OF THE INFINITE LIBRARY',
      noteText: 'Canyon Mezzanines rise above the reading wells. Gather Ancient Symbol Tomes to unlock the Threshold.',
    });
    const saW = worldAtCell(openCandidates[5] ?? spawnCell);
    const sbW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.68)] ?? exitCell);
    warpDoors.push({ fromX: saW.x, fromY: saW.y, fromZ: saW.z, toX: sbW.x, toY: sbW.y, toZ: sbW.z, label: 'Pull Secret Book -> Upper Rare Stacks' });
    secretZones.push({ x: sbW.x, y: sbW.y, z: sbW.z, label: 'Vaulted Canyon Rare Archive', found: false });
  } else if (def.id === 14) {
    // Detailed abandoned airliner: fuselage, tapered cockpit + windshield, under-wing turbofans, landing gear + colliders
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.55, roughness: 0.30 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, metalness: 0.42, roughness: 0.38 });
    const engMat = new THREE.MeshStandardMaterial({ color: 0x3b4452, metalness: 0.72, roughness: 0.34 });
    const cockpitMat = new THREE.MeshStandardMaterial({ color: 0x14202b, roughness: 0.14, metalness: 0.65 });
    const planeGrp = new THREE.Group();
    planeGrp.position.set(ctr.x, ctr.y + 1.45, ctr.z + cs * 3.2);
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 7.2, 20), bodyMat);
    fuselage.rotation.z = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 14), bodyMat);
    nose.scale.set(1.5, 1, 1);
    nose.position.x = 3.6;
    const cockpitWin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 1.05), cockpitMat);
    cockpitWin.position.set(4.15, 0.35, 0);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 7.2), bodyMat);
    wing.position.y = -0.15;
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 0.16), tailMat);
    tailFin.position.set(-3.1, 1.2, 0);
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.10, 2.8), bodyMat);
    hStab.position.set(-3.2, 0.38, 0);
    planeGrp.add(fuselage, nose, cockpitWin, wing, tailFin, hStab);
    for (const ez of [-1.85, 1.85]) {
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 1.25, 14), engMat);
      nac.rotation.z = Math.PI / 2;
      nac.position.set(0.35, -0.42, ez);
      planeGrp.add(nac);
    }
    for (const gx of [-1.2, 2.8]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8), engMat);
      strut.position.set(gx, -0.95, 0);
      const gearTire = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 12), cockpitMat);
      gearTire.rotation.x = Math.PI / 2;
      gearTire.position.set(gx, -1.25, 0);
      planeGrp.add(strut, gearTire);
    }
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.6, 0.24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }));
    boardFrame.position.set(ctr.x, ctr.y + 2.8, ctr.z - cs * 2 - 0.04);
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.15, 1.35, 0.12), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    board.position.set(ctr.x, ctr.y + 2.8, ctr.z - cs * 2 + 0.05);
    root.add(planeGrp, boardFrame, board);
    addSolidBox(ctr.x, ctr.y + 1.45, ctr.z + cs * 3.2, 7.2, 2.8, 2.1);
    addSolidBox(ctr.x, ctr.y + 2.8, ctr.z - cs * 2 - 0.04, 3.45, 1.65, 0.28);
    const laW = worldAtCell(openCandidates[4] ?? spawnCell);
    const lbW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell);
    warpDoors.push({ fromX: laW.x, fromY: laW.y, fromZ: laW.z, toX: lbW.x, toY: lbW.y, toZ: lbW.z, label: 'Security Jetbridge -> Elevated Gate C9' });
    secretZones.push({ x: lbW.x, y: lbW.y, z: lbW.z, label: 'Elevated Crew Jetbridge C9', found: false });
  } else if (def.id === 15) {
    // Organic 3-tier evergreens with root flares & undergrowth ferns + solid trunk colliders
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x452f20, roughness: 0.92 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x265428, roughness: 0.88 });
    const crownDark = new THREE.MeshStandardMaterial({ color: 0x1d4220, roughness: 0.90 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    for (let i = 0; i < 10; i++) {
      const tc = nextWideClearCell();
      if (!tc) break;
      const wp = worldAtCell(tc);
      const plant = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), glowMat);
      plant.scale.set(1.0, 1.35, 1.0);
      plant.position.set(wp.x + 0.55, wp.y + 0.20, wp.z - 0.55);
      const treeGrp = new THREE.Group();
      treeGrp.position.set(wp.x - 0.55, wp.y, wp.z + 0.45);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 2.0, 10), trunkMat);
      trunk.position.y = 1.0;
      const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 0.35, 10), trunkMat);
      flare.position.y = 0.175;
      const tier1 = new THREE.Mesh(new THREE.ConeGeometry(1.22, 1.5, 12), crownDark);
      tier1.position.y = 1.95;
      const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.4, 12), crownMat);
      tier2.position.y = 2.75;
      const tier3 = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.15, 12), crownMat);
      tier3.position.y = 3.55;
      treeGrp.add(trunk, flare, tier1, tier2, tier3);
      root.add(plant, treeGrp);
      addSolidBox(wp.x - 0.55, wp.y + 1.15, wp.z + 0.45, 0.52, 2.30, 0.52);
    }
    const cabinW = worldAtCell({ gx: 6, gz: 14 });
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.0, 2.6), trunkMat);
    cabin.position.set(cabinW.x, cabinW.y + 1.0, cabinW.z);
    const cabinRoof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 1.15, 4), new THREE.MeshStandardMaterial({ color: 0x332218, roughness: 0.9 }));
    cabinRoof.rotation.y = Math.PI / 4;
    cabinRoof.position.set(cabinW.x, cabinW.y + 2.55, cabinW.z);
    const pierceTree = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.40, 5.5, 12), trunkMat);
    pierceTree.position.set(cabinW.x, cabinW.y + 2.75, cabinW.z);
    root.add(cabin, cabinRoof, pierceTree);
    addSolidBox(cabinW.x, cabinW.y + 2.0, cabinW.z, 0.85, 4.0, 0.85);
    const caveW = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.72)] ?? exitCell);
    secretZones.push({ x: caveW.x, y: caveW.y, z: caveW.z, label: 'Hidden Subterranean Gorge Cave', found: false });
  } else if (def.id === 16) {
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x252259, roughness: 0.38, metalness: 0.35 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x161436, roughness: 0.45 });
    const screenCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const screenPink = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    for (let i = 0; i < 12; i++) {
      const ac = nextWideClearCell();
      if (!ac) break;
      const wp = worldAtCell(ac);
      const arcGrp = new THREE.Group();
      arcGrp.position.set(wp.x + 0.4, wp.y, wp.z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.85, 0.68), cabMat);
      base.position.y = 0.925;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.14, 0.32), deckMat);
      deck.position.set(0, 0.96, 0.36);
      deck.rotation.x = 0.15;
      const marquee = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.14), i % 2 === 0 ? screenPink : screenCyan);
      marquee.position.set(0, 1.72, 0.30);
      const crt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.06), i % 2 === 0 ? screenCyan : screenPink);
      crt.position.set(0, 1.32, 0.33);
      crt.rotation.x = -0.18;
      arcGrp.add(base, deck, marquee, crt);
      root.add(arcGrp);
      addSolidBox(wp.x + 0.4, wp.y + 0.95, wp.z + 0.06, 0.80, 1.90, 0.84);
    }
    const ctrlB = openCandidates[Math.floor(openCandidates.length * 0.75)] ?? exitCell;
    const caW = worldAtCell(openCandidates[4] ?? spawnCell);
    const cbW = worldAtCell(ctrlB);
    warpDoors.push({ fromX: caW.x, fromY: caW.y, fromZ: caW.z, toX: cbW.x, toY: cbW.y, toZ: cbW.z, label: 'Service Hatch -> Hidden Arcade Control Bay' });
    secretZones.push({ x: cbW.x, y: cbW.y, z: cbW.z, label: 'Back-Alley Arcade Control Vault', found: false });
    addPickupAtCell('medkit', ctrlB);
  } else if (def.id === 17) {
    const iceMat = new THREE.MeshStandardMaterial({ color: 0xc2ebff, roughness: 0.14, metalness: 0.18, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 8; i++) {
      const ic = nextWideClearCell();
      if (!ic) break;
      const wp = worldAtCell(ic);
      const shard = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, 2.5, 8), iceMat);
      shard.position.set(wp.x, wp.y + 1.25, wp.z);
      shard.rotation.y = i * 0.5;
      root.add(shard);
      addSolidBox(wp.x, wp.y + 1.25, wp.z, 1.15, 2.5, 1.15);
    }
    const hw = worldAtCell(nextWideClearCell() ?? openCandidates[2] ?? spawnCell);
    pumpValve = { x: hw.x, y: hw.y, z: hw.z, activated: false };
    const gearCell = openCandidates[Math.floor(openCandidates.length * 0.65)] ?? exitCell;
    const gw = worldAtCell(gearCell);
    secretZones.push({ x: gw.x, y: gw.y, z: gw.z, label: 'Elevated Thermal Control Deck', found: false });
    addPickupAtCell('almond_water', gearCell);
  } else if (def.id === 18) {
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x8e3a1a, roughness: 0.74 });
    const tw = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) + 4 });
    const obGrp = new THREE.Group();
    obGrp.position.set(tw.x, tw.y, tw.z);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.8, 3.0), towerMat);
    plinth.position.y = 0.4;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.55, 10.2, 4), towerMat);
    shaft.rotation.y = Math.PI / 4;
    shaft.position.y = 5.5;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.6, 4), new THREE.MeshStandardMaterial({ color: 0xd6a652, metalness: 0.65, roughness: 0.35 }));
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 11.4;
    obGrp.add(plinth, shaft, cap);
    root.add(obGrp);
    addSolidBox(tw.x, tw.y + 5.5, tw.z, 3.04, 11.0, 3.04);
    const ew = worldAtCell(openCandidates[5] ?? spawnCell);
    const cryptCell = openCandidates[Math.floor(openCandidates.length * 0.8)] ?? exitCell;
    const cw = worldAtCell(cryptCell);
    warpDoors.push({ fromX: ew.x, fromY: ew.y, fromZ: ew.z, toX: cw.x, toY: cw.y, toZ: cw.z, label: 'Buried Dune Stair -> Subterranean Crypt Vault' });
    secretZones.push({ x: cw.x, y: cw.y, z: cw.z, label: 'Buried Sandstone Chamber', found: false });
    addPickupAtCell('battery', cryptCell);
  } else if (def.id === 19) {
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.65, roughness: 0.30 });
    const wheelGrp = new THREE.Group();
    wheelGrp.position.set(ctr.x, ctr.y + 5.6, ctr.z + cs * 3);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.18, 10, 32), new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.6, 16), steelMat);
    hub.rotation.x = Math.PI / 2;
    wheelGrp.add(wheel, hub);
    for (const sideZ of [-0.65, 0.65]) {
      for (const legSpread of [-1, 1]) {
        const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 6.2, 8), steelMat);
        stanchion.position.set(legSpread * 1.45, -2.9, sideZ);
        stanchion.rotation.z = legSpread * 0.45;
        wheelGrp.add(stanchion);
      }
    }
    for (let s = 0; s < 8; s++) {
      const ang = (s / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 9.2, 8), steelMat);
      spoke.rotation.z = ang;
      wheelGrp.add(spoke);
      const car = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.68), new THREE.MeshStandardMaterial({ color: s % 2 === 0 ? 0xfacc15 : 0x38bdf8, roughness: 0.4 }));
      car.position.set(Math.cos(ang) * 4.6, Math.sin(ang) * 4.6, 0);
      wheelGrp.add(car);
    }
    const carouselRoof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.8, 16), new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0x6b4b06, emissiveIntensity: 0.35, roughness: 0.38 }));
    carouselRoof.position.set(ctr.x, ctr.y + 3.2, ctr.z - cs * 2);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 3.2, 12), steelMat);
    mast.position.set(ctr.x, ctr.y + 1.6, ctr.z - cs * 2);
    root.add(wheelGrp, carouselRoof, mast);
    addSolidBox(ctr.x, ctr.y + 1.6, ctr.z - cs * 2, 0.76, 3.2, 0.76);
    addSolidBox(ctr.x - 2.4, ctr.y + 1.8, ctr.z + cs * 3, 0.65, 3.6, 1.6);
    addSolidBox(ctr.x + 2.4, ctr.y + 1.8, ctr.z + cs * 3, 0.65, 3.6, 1.6);
    const offB = openCandidates[Math.floor(openCandidates.length * 0.72)] ?? exitCell;
    const oaw = worldAtCell(openCandidates[4] ?? spawnCell);
    const obw = worldAtCell(offB);
    warpDoors.push({ fromX: oaw.x, fromY: oaw.y, fromZ: oaw.z, toX: obw.x, toY: obw.y, toZ: obw.z, label: 'Staff Turnstile -> Ride Switchboard Booth' });
    secretZones.push({ x: obw.x, y: obw.y, z: obw.z, label: 'Amusement Switchboard Plaza', found: false });
    addPickupAtCell('medkit', offB);
  } else if (def.id === 20) {
    // Detailed Tunneling Excavator: tracked undercarriage, bogie rollers, glazed cab, articulated hydraulic boom & bucket + collider
    const vehMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45, metalness: 0.28 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.86 });
    const cabGlass = new THREE.MeshStandardMaterial({ color: 0x16242f, roughness: 0.14, metalness: 0.6 });
    const cylMat = new THREE.MeshStandardMaterial({ color: 0xb0bac5, metalness: 0.85, roughness: 0.22 });
    const vw = worldAtCell(nextWideClearCell() ?? openCandidates[3] ?? spawnCell);
    const excGrp = new THREE.Group();
    excGrp.position.set(vw.x, vw.y, vw.z);
    for (const tx of [-0.92, 0.92]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.48, 3.2), treadMat);
      track.position.set(tx, 0.24, 0);
      excGrp.add(track);
      for (const rz of [-1.25, 0, 1.25]) {
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.48, 12), cylMat);
        roller.rotation.z = Math.PI / 2;
        roller.position.set(tx, 0.24, rz);
        excGrp.add(roller);
      }
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.7, 2.5), vehMat);
    deck.position.y = 0.82;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.2), vehMat);
    cab.position.set(-0.45, 1.65, 0.2);
    const cabWin = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.62, 1.24), cabGlass);
    cabWin.position.set(-0.45, 1.72, 0.2);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 2.4), vehMat);
    boom.position.set(0.5, 1.85, 1.4);
    boom.rotation.x = -0.55;
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 1.6), vehMat);
    stick.position.set(0.5, 1.72, 2.55);
    stick.rotation.x = 0.85;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.35, 8), cylMat);
    piston.position.set(0.5, 1.45, 1.15);
    piston.rotation.x = -0.35;
    excGrp.add(deck, cab, cabWin, boom, stick, piston);
    root.add(excGrp);
    addSolidBox(vw.x, vw.y + 1.05, vw.z, 2.30, 2.10, 3.26);
    const shB = openCandidates[Math.floor(openCandidates.length * 0.82)] ?? exitCell;
    const saw = worldAtCell(openCandidates[5] ?? spawnCell);
    const sbw = worldAtCell(shB);
    warpDoors.push({ fromX: saw.x, fromY: saw.y, fromZ: saw.z, toX: sbw.x, toY: sbw.y, toZ: sbw.z, label: 'Tunnel Maintenance Hatch -> Deep Canal Bore' });
    secretZones.push({ x: sbw.x, y: sbw.y, z: sbw.z, label: 'High Truss Dispatch Catwalk', found: false });
    addPickupAtCell('battery', shB);
  } else if (def.id === 21) {
    // Detailed Research Submersible: riveted pressure hull, stern hydroplanes, bronze propeller, conning periscope & illuminated portholes + collider
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) + 4 });
    const subMat = new THREE.MeshStandardMaterial({ color: 0x26485e, metalness: 0.65, roughness: 0.34 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a448, metalness: 0.78, roughness: 0.28 });
    const portGlow = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    const subGrp = new THREE.Group();
    subGrp.position.set(ctr.x, ctr.y + 1.35, ctr.z);
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 5.6, 20), subMat);
    hull.rotation.x = Math.PI / 2;
    const bow = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 14), subMat);
    bow.position.z = 2.8;
    const stern = new THREE.Mesh(new THREE.ConeGeometry(1.05, 1.35, 16), subMat);
    stern.rotation.x = -Math.PI / 2;
    stern.position.z = -3.45;
    const prop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.14), brassMat);
    prop.position.z = -4.18;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 1.3, 14), subMat);
    tower.position.set(0, 1.15, 0.4);
    const periscope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8), brassMat);
    periscope.position.set(0, 2.15, 0.4);
    const viewport = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 16), brassMat);
    viewport.rotation.x = Math.PI / 2;
    viewport.position.z = 3.72;
    subGrp.add(hull, bow, stern, prop, tower, periscope, viewport);
    for (const pz of [-1.4, 0, 1.4]) {
      for (const px of [-1.04, 1.04]) {
        const port = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12), portGlow);
        port.rotation.z = Math.PI / 2;
        port.position.set(px, 0.12, pz);
        subGrp.add(port);
      }
    }
    root.add(subGrp);
    addSolidBox(ctr.x, ctr.y + 1.35, ctr.z, 2.16, 2.7, 5.85);
    const vCell = nextWideClearCell() ?? openCandidates[2] ?? spawnCell;
    const vw = worldAtCell(vCell);
    pumpValve = { x: vw.x, y: vw.y, z: vw.z, activated: false };
    const sw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.72)] ?? exitCell);
    secretZones.push({ x: sw.x, y: sw.y, z: sw.z, label: 'Abyssal Moonpool Observation Gallery', found: false });
    addPickupAtCell('lore_note', vCell, {
      noteTitle: 'ABYSS LAB // CONTAINMENT REPORT',
      noteText: 'Moonpool breach detected. Cycle the Bulkhead Valve and climb to the Observation Ring to restore all 3 Reactor Cores.',
    });
  } else if (def.id === 22) {
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a359, metalness: 0.75, roughness: 0.3 });
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0x3b2a28, roughness: 0.8 });
    const pw = worldAtCell(nextWideClearCell() ?? openCandidates[4] ?? spawnCell);
    const sw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell);
    const frameGrp = new THREE.Group();
    frameGrp.position.set(pw.x, pw.y + 1.5, pw.z);
    const outer = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.88, 0.14), goldMat);
    const canvas = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.58, 0.16), canvasMat);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.6, 12), new THREE.MeshStandardMaterial({ color: 0x4a291a, roughness: 0.6 }));
    ped.position.y = -1.2;
    frameGrp.add(outer, canvas, ped);
    root.add(frameGrp);
    addSolidBox(pw.x, pw.y + 1.25, pw.z, 1.52, 2.5, 0.88);
    warpDoors.push({ fromX: pw.x, fromY: pw.y, fromZ: pw.z + 0.9, toX: sw.x, toY: sw.y, toZ: sw.z, label: 'Secret Portrait Door -> Upper Ballroom Gallery' });
    secretZones.push({ x: sw.x, y: sw.y, z: sw.z, label: 'Hidden Oval Ballroom Gallery', found: false });
  } else if (def.id === 23) {
    const c1 = new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0x7e22ce, emissiveIntensity: 0.75, roughness: 0.15 });
    const c2 = new THREE.MeshStandardMaterial({ color: 0x5eead4, emissive: 0x0f766e, emissiveIntensity: 0.75, roughness: 0.15 });
    for (let i = 0; i < 10; i++) {
      const cc = nextWideClearCell();
      if (!cc) break;
      const wp = worldAtCell(cc);
      const cluster = new THREE.Group();
      cluster.position.set(wp.x, wp.y, wp.z);
      const mainSpire = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), i % 2 === 0 ? c1 : c2);
      mainSpire.scale.set(0.65, 2.2, 0.65);
      mainSpire.position.y = 1.1;
      const sideSpire = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), i % 2 === 0 ? c2 : c1);
      sideSpire.scale.set(0.6, 1.5, 0.6);
      sideSpire.position.set(0.32, 0.65, 0.18);
      sideSpire.rotation.z = -0.35;
      cluster.add(mainSpire, sideSpire);
      root.add(cluster);
      addSolidBox(wp.x, wp.y + 1.1, wp.z, 0.96, 2.2, 0.96);
    }
    const gwA = worldAtCell(openCandidates[3] ?? spawnCell);
    const gwB = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.76)] ?? exitCell);
    warpDoors.push({ fromX: gwA.x, fromY: gwA.y, fromZ: gwA.z, toX: gwB.x, toY: gwB.y, toZ: gwB.z, label: 'Crystal Crevice -> Deep Crystal Sanctuary' });
    secretZones.push({ x: gwB.x, y: gwB.y, z: gwB.z, label: 'Subterranean Crystal Lake Vault', found: false });
  } else if (def.id === 24) {
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    const stone = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
    const pGrp = new THREE.Group();
    pGrp.position.set(ctr.x, ctr.y, ctr.z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.6, 0.45, 20), stone);
    base.position.y = 0.225;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 2.2, 16), stone);
    column.position.y = 1.3;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.3 }));
    crown.position.y = 2.65;
    pGrp.add(base, column, crown);
    root.add(pGrp);
    addSolidBox(ctr.x, ctr.y + 1.35, ctr.z, 4.7, 2.7, 4.7);
    const taw = worldAtCell(openCandidates[4] ?? spawnCell);
    const tbw = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.8)] ?? exitCell);
    warpDoors.push({ fromX: taw.x, fromY: taw.y, fromZ: taw.z, toX: tbw.x, toY: tbw.y, toZ: tbw.z, label: 'Overpass Skybridge Lift -> Lobby' });
    secretZones.push({ x: tbw.x, y: tbw.y, z: tbw.z, label: 'Elevated City Overpass Plaza', found: false });
  } else if (def.id === 25) {
    const vwA = worldAtCell(openCandidates[3] ?? spawnCell);
    const vwB = worldAtCell(openCandidates[Math.floor(openCandidates.length * 0.82)] ?? exitCell);
    warpDoors.push({ fromX: vwA.x, fromY: vwA.y, fromZ: vwA.z, toX: vwB.x, toY: vwB.y, toZ: vwB.z, label: 'Monolith Rift -> Suspended Pinnacle Island' });
    secretZones.push({ x: vwB.x, y: vwB.y, z: vwB.z, label: 'Crimson Void Pinnacle', found: false });
  } else if (def.id === 26) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6b604e, roughness: 0.88 });
    const runeMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    const altarGrp = new THREE.Group();
    altarGrp.position.set(ctr.x, ctr.y, ctr.z);
    const step1 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.55, 0.55, 12), stoneMat);
    step1.position.y = 0.275;
    const step2 = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.65, 12), stoneMat);
    step2.position.y = 0.85;
    const altarGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), runeMat);
    altarGem.position.y = 2.25;
    altarGrp.add(step1, step2, altarGem);
    root.add(altarGrp);
    addSolidBox(ctr.x, ctr.y + 0.65, ctr.z, 4.7, 1.3, 4.7);
    const vw = worldAtCell(openCandidates[2] ?? spawnCell);
    pumpValve = { x: vw.x, y: vw.y, z: vw.z, activated: false };
    const sB = openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell;
    const swA = worldAtCell(openCandidates[4] ?? spawnCell);
    const swB = worldAtCell(sB);
    warpDoors.push({ fromX: swA.x, fromY: swA.y, fromZ: swA.z, toX: swB.x, toY: swB.y, toZ: swB.z, label: 'Carved Wall Symbol -> Ziggurat Crypt' });
    secretZones.push({ x: swB.x, y: swB.y, z: swB.z, label: 'Subterranean Ziggurat Crypt', found: false });
    addPickupAtCell('relic', sB, { label: 'Hidden Relic #1: Sun-Carved Idol' });
  } else if (def.id === 27) {
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34, roughness: 0.12 });
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x526273, metalness: 0.75, roughness: 0.32 });
    const ctr = worldAtCell({ gx: Math.floor(n / 2), gz: Math.floor(n / 2) });
    const labGrp = new THREE.Group();
    labGrp.position.set(ctr.x, ctr.y, ctr.z);
    const chamber = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 4.0, 24), glassMat);
    chamber.position.y = 2.2;
    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.8, 0.35, 24), ringMat);
    capBot.position.y = 0.175;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.35, 24), ringMat);
    capTop.position.y = 4.25;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 1), new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
    core.position.y = 2.2;
    labGrp.add(chamber, capBot, capTop, core);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.0, 10), ringMat);
      strut.position.set(Math.cos(ang) * 2.55, 2.2, Math.sin(ang) * 2.55);
      labGrp.add(strut);
    }
    root.add(labGrp);
    addSolidBox(ctr.x, ctr.y + 2.2, ctr.z, 5.1, 4.4, 5.1);
    const pw = worldAtCell(openCandidates[2] ?? spawnCell);
    pumpValve = { x: pw.x, y: pw.y, z: pw.z, activated: false };
    const lB = openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell;
    const lwA = worldAtCell(openCandidates[4] ?? spawnCell);
    const lwB = worldAtCell(lB);
    warpDoors.push({ fromX: lwA.x, fromY: lwA.y, fromZ: lwA.z, toX: lwB.x, toY: lwB.y, toZ: lwB.z, label: 'Containment Airlock -> Classified Lab Ring' });
    secretZones.push({ x: lwB.x, y: lwB.y, z: lwB.z, label: 'Classified Project Liminal Archive', found: false });
    addPickupAtCell('relic', lB, { label: 'Hidden Relic #2: Project Liminal Drive' });
  } else if (def.id === 28) {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.32 });
    const frameSteel = new THREE.MeshStandardMaterial({ color: 0x353b45, metalness: 0.55, roughness: 0.4 });
    const portalDark = new THREE.MeshStandardMaterial({ color: 0x181a20, roughness: 0.45 });
    for (let i = 0; i < 6 && i * 2 + 2 < openCandidates.length; i++) {
      const sw = worldAtCell(openCandidates[i * 2 + 1]);
      const floatPoly = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 1), whiteMat);
      floatPoly.position.set(sw.x, sw.y + 2.4 + (i % 2) * 0.85, sw.z);
      root.add(floatPoly);
    }
    const dB = openCandidates[Math.floor(openCandidates.length * 0.8)] ?? exitCell;
    const dwA = worldAtCell(nextWideClearCell() ?? openCandidates[3] ?? spawnCell);
    const dwB = worldAtCell(dB);
    const doorGrp = new THREE.Group();
    doorGrp.position.set(dwA.x, dwA.y, dwA.z);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.45, 0.16), portalDark);
    slab.position.y = 1.225;
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.55, 0.24), frameSteel);
    jambL.position.set(-0.68, 1.275, 0);
    const jambR = jambL.clone();
    jambR.position.x = 0.68;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.26), frameSteel);
    lintel.position.y = 2.52;
    doorGrp.add(slab, jambL, jambR, lintel);
    root.add(doorGrp);
    addSolidBox(dwA.x, dwA.y + 1.275, dwA.z, 1.52, 2.55, 0.28);
    warpDoors.push({ fromX: dwA.x, fromY: dwA.y, fromZ: dwA.z + 0.6, toX: dwB.x, toY: dwB.y, toZ: dwB.z, label: 'Solitary Black Door -> Trapezoidal Atrium' });
    secretZones.push({ x: dwB.x, y: dwB.y, z: dwB.z, label: 'Zero-Horizon Trapezoidal Atrium', found: false });
    addPickupAtCell('relic', dB, { label: 'Hidden Relic #3: Monochrome Prism' });
  } else if (def.id === 29) {
    const stoneFrame = new THREE.MeshStandardMaterial({ color: 0x3b3545, roughness: 0.78 });
    const glassRed = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide });
    const glassPurp = new THREE.MeshBasicMaterial({ color: 0xa855f7, side: THREE.DoubleSide });
    for (let z = 6; z < n - 6; z += 5) {
      for (const side of [-1, 1]) {
        const wCell = { gx: side < 0 ? 3 : n - 4, gz: z };
        const wpos = worldAtCell(wCell);
        const winGrp = new THREE.Group();
        winGrp.position.set(wpos.x, wpos.y + 5.8, wpos.z);
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 6.2), z % 2 === 0 ? glassRed : glassPurp);
        glass.rotation.y = Math.PI / 2;
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 12, Math.PI), stoneFrame);
        arch.rotation.y = Math.PI / 2;
        arch.position.y = 3.1;
        winGrp.add(glass, arch);
        root.add(winGrp);
      }
    }
    const cB = openCandidates[Math.floor(openCandidates.length * 0.78)] ?? exitCell;
    const cwA = worldAtCell(openCandidates[3] ?? spawnCell);
    const cwB = worldAtCell(cB);
    warpDoors.push({ fromX: cwA.x, fromY: cwA.y, fromZ: cwA.z, toX: cwB.x, toY: cwB.y, toZ: cwB.z, label: 'Choir Transept Stair -> Bell Crypt' });
    secretZones.push({ x: cwB.x, y: cwB.y, z: cwB.z, label: 'Hidden Obsidian Bell Crypt', found: false });
    addPickupAtCell('relic', cB, { label: 'Hidden Relic #4: Crimson Cathedral Seal' });
  } else if (def.id === 30) {
    const lobbyFrag = new THREE.MeshStandardMaterial({ color: 0xe6d475, roughness: 0.65 });
    const poolFrag = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.25 });
    const redFrag = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.65 });
    const crystalFrag = new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x6b21a8, emissiveIntensity: 0.7 });
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x3c4048, roughness: 0.7 });
    const frags = [
      { gx: Math.floor(n / 2) - 5, gz: 15, mat: lobbyFrag },
      { gx: Math.floor(n / 2) + 5, gz: 15, mat: poolFrag },
      { gx: Math.floor(n / 2) - 5, gz: 22, mat: redFrag },
      { gx: Math.floor(n / 2) + 5, gz: 22, mat: crystalFrag },
    ];
    for (const fg of frags) {
      const wp = worldAtCell(fg);
      const monGrp = new THREE.Group();
      monGrp.position.set(wp.x, wp.y, wp.z);
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.55, 12), plinthMat);
      plinth.position.y = 0.275;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 3.6, 12), fg.mat);
      shaft.position.y = 2.35;
      const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), fg.mat);
      spire.position.y = 4.9;
      monGrp.add(plinth, shaft, spire);
      root.add(monGrp);
      addSolidBox(wp.x, wp.y + 2.2, wp.z, 3.4, 4.4, 3.4);
    }
    const rCell = openCandidates[Math.floor(openCandidates.length * 0.84)] ?? { gx: 6, gz: n - 6 };
    const rGate = openCandidates[Math.floor(openCandidates.length * 0.3)] ?? { gx: Math.floor(n / 2) + 3, gz: 14 };
    const rgW = worldAtCell(rGate);
    const rcW = worldAtCell(rCell);
    warpDoors.push({ fromX: rgW.x, fromY: rgW.y, fromZ: rgW.z, toX: rcW.x, toY: rcW.y, toZ: rcW.z, label: 'Impossible Staircase Fracture -> Origin Chamber' });
    secretZones.push({ x: rcW.x, y: rcW.y, z: rcW.z, label: 'The Origin Chamber (Archive Core)', found: false });
    addPickupAtCell('relic', rCell, { label: 'Hidden Relic #5: The Origin Key' });
  }

  if (def.archetype === 'test_room') {
    addPickupAtCell('lore_note', { gx: 8, gz: 4 });
    addPickupAtCell('almond_water', { gx: 6, gz: 4 });
    addPickupAtCell('battery', { gx: 7, gz: 4 });
    addPickupAtCell('medkit', { gx: 9, gz: 4 });
    addPickupAtCell('fuse', { gx: 4, gz: 8 });
    addPickupAtCell('fuse', { gx: 12, gz: 8 });
    addLockerAtCell({ gx: 2, gz: 4 });
    addLockerAtCell({ gx: 14, gz: 4 });
    const smW = worldAtCell({ gx: 4, gz: 13 });
    const hwW = worldAtCell({ gx: 12, gz: 13 });
    const pmW = worldAtCell({ gx: 13, gz: 5 });
    const mqW = worldAtCell({ gx: 3, gz: 5 });
    entitySpawns.push({ kind: 'cryo_phantom', x: smW.x, y: smW.y, z: smW.z });
    entitySpawns.push({ kind: 'filament_strider', x: hwW.x, y: hwW.y, z: hwW.z });
    entitySpawns.push({ kind: 'pipe_maw', x: pmW.x, y: pmW.y, z: pmW.z });
    entitySpawns.push({ kind: 'showroom_mannequin', x: mqW.x, y: mqW.y, z: mqW.z });
  } else {
    const fuseLabel = def.id === 1 ? 'Flip Electrical Switch' : def.id === 2 ? 'Restore Maintenance Breaker' : 'Breaker / Key';
    for (let i = 0; i < def.requiredFuses; i++) {
      addPickupAtCell('fuse', nextSafeCell(), { label: `${fuseLabel} #${i + 1}` });
    }
    addPickupAtCell('lore_note', nextSafeCell());
    if (def.id >= 1 && def.id <= 30) {
      addPickupAtCell('lore_note', nextSafeCell(), {
        noteTitle: `SURVIVOR CLUE // LEVEL ${def.id}`,
        noteText: 'Field Note: Architecture shifts across elevations and hidden overlooks. Follow ramps, stairways, and secret doors to recover all keys.',
      });
    }
    const almondCount = def.archetype === 'crimson_run' ? 1 : 2 + (def.id % 2);
    const batteryCount = def.biome === 'darkness' || def.id === 30 ? 3 : 2;
    for (let i = 0; i < almondCount; i++) addPickupAtCell('almond_water', nextSafeCell());
    for (let i = 0; i < batteryCount; i++) addPickupAtCell('battery', nextSafeCell());
    if (def.id % 2 === 1 || def.survivalClass.includes('4') || def.survivalClass.includes('5') || def.id === 30) {
      addPickupAtCell('medkit', nextSafeCell());
    }
    const lockerCount = def.archetype === 'crimson_run' ? 0 : 2 + Math.floor(rng() * 2);
    for (let i = 0; i < lockerCount; i++) {
      addLockerAtCell(nextWideClearCell() ?? nextSafeCell());
    }

    if (def.id === 30) {
      const bCell = openCandidates[Math.floor(openCandidates.length * 0.55)] ?? { gx: Math.floor(n / 2), gz: Math.floor(n * 0.62) };
      const bw = worldAtCell(bCell);
      entitySpawns.push({ kind: 'architect_zero', x: bw.x, y: bw.y, z: bw.z, isBoss: true });
    }

    const entityCandidates = reachableCells
      .filter((c) => distSq(c.gx, c.gz, spawnCell.gx, spawnCell.gz) >= Math.max(36, Math.floor((n * n) / 10)))
      .sort(() => rng() - 0.5);

    let eIdx = 0;
    for (const spec of def.entities) {
      for (let i = 0; i < spec.count; i++) {
        const cell = entityCandidates[eIdx % Math.max(1, entityCandidates.length)] ?? reachableCells[Math.floor(reachableCells.length * 0.7)];
        eIdx++;
        const wp = worldAtCell(cell);
        entitySpawns.push({ kind: spec.kind, x: wp.x, y: wp.y, z: wp.z });
      }
    }
  }

  if (
    def.id === 2 || def.id === 4 || def.id === 5 || def.id === 10 ||
    def.id === 11 || def.id === 12 || def.id === 14 || def.id === 21 || def.id === 27
  ) {
    const ductMat = new THREE.MeshStandardMaterial({ color: 0x7f8892, roughness: 0.34, metalness: 0.78 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.45, metalness: 0.75 });
    const ductGeo = new THREE.CylinderGeometry(0.22, 0.22, n * cs * 0.72, 16);
    const bandGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.06, 16);
    for (const gxOff of [-3, 3]) {
      const gx = Math.max(2, Math.min(n - 3, Math.floor(n / 2) + gxOff));
      const gzMid = Math.floor(n / 2);
      const localC = ceilH[gzMid]?.[gx] || wh;
      if (localC >= 3.2) {
        const wp = gridToWorld(gx, gzMid, n, cs);
        const dy = localC - 0.32;
        const duct = new THREE.Mesh(ductGeo, ductMat);
        duct.rotation.x = Math.PI / 2;
        duct.position.set(wp.x, dy, 0);
        root.add(duct);
        for (let bz = -n * cs * 0.28; bz <= n * cs * 0.28; bz += 6.5) {
          const band = new THREE.Mesh(bandGeo, strapMat);
          band.rotation.x = Math.PI / 2;
          band.position.set(wp.x, dy, bz);
          root.add(band);
        }
      }
    }
  }

  applyWorldRealismPass({
    def,
    runSeed,
    n,
    cs,
    wh,
    half,
    grid,
    floorH,
    ceilH,
    root,
    animatedProps,
    ambientSoundAnchors,
    contactShadows,
    reachableCells,
    openCandidates,
    occupiedCells,
    spawnWorld,
    exitWorld,
    isWideClearCell,
    isCellSafeForProp,
    addSolidBox,
    addSolidRotatedBox,
    gridToWorld,
    sampleFloorHeight,
  });

  // Grounded floor contact AO shadow decals beneath every structural pillar, pickup & hiding booth
  if (contactShadows.length > 0) {
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    const aoMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, contactShadows.length);
    aoInst.name = 'contact_shadow_ao';
    const aoDummy = new THREE.Object3D();
    for (let i = 0; i < contactShadows.length; i++) {
      const c = contactShadows[i];
      aoDummy.position.set(c.x, c.y, c.z);
      aoDummy.rotation.set(-Math.PI / 2, 0, 0);
      aoDummy.scale.set(c.sx, c.sz, 1);
      aoDummy.updateMatrix();
      aoInst.setMatrixAt(i, aoDummy.matrix);
    }
    aoInst.instanceMatrix.needsUpdate = true;
    root.add(aoInst);
  }

  // Photorealistic abandoned-building MEP details & interior utility doors (ceiling HVAC diffusers, fire sprinklers, wall outlets/EMT conduit, flush doors)
  const isIndoorFacility =
    def.archetype !== 'cavern' &&
    def.archetype !== 'night_city' &&
    def.archetype !== 'void_liminal' &&
    def.id !== 15 &&
    def.id !== 17 &&
    def.id !== 18;

  if (isIndoorFacility) {
    const hvacCells: Array<{ x: number; y: number; z: number }> = [];
    const sprinklerCells: Array<{ x: number; y: number; z: number }> = [];
    const domeCamCells: Array<{ x: number; y: number; z: number }> = [];
    const outletSpots: Array<{ x: number; y: number; topY: number; z: number; rotY: number }> = [];
    const clockSpots: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const alarmSpots: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const exitSignSpots: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const floorWallProps: Array<{ x: number; y: number; z: number; rotY: number; kind: number }> = [];
    const utilDoors: Array<{ x: number; y: number; z: number; rotY: number }> = [];

    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        if (grid[gz][gx] === 0) {
          const ch = ceilH[gz][gx];
          const fy = floorH[gz][gx];
          if (ch >= fy + 2.6 && ch <= 9.5) {
            const wp = gridToWorld(gx, gz, n, cs);
            if ((gx + gz) % 3 === 1 && !(gx % 4 === 1 && gz % 4 === 1) && hvacCells.length < 36) {
              hvacCells.push({ x: wp.x, y: ch - 0.025, z: wp.z });
            }
            if ((gx * 7 + gz * 3) % 5 === 0 && sprinklerCells.length < 32) {
              sprinklerCells.push({ x: wp.x + cs * 0.18, y: ch - 0.035, z: wp.z - cs * 0.16 });
            }
            if ((gx * 11 + gz * 13 + 7) % 17 === 4 && domeCamCells.length < 16) {
              domeCamCells.push({ x: wp.x - cs * 0.22, y: ch - 0.015, z: wp.z + cs * 0.22 });
            }
          }
        } else if (grid[gz][gx] === 1) {
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
            const nx = gx + dx;
            const nz = gz + dz;
            if (nx <= 0 || nx >= n - 1 || nz <= 0 || nz >= n - 1) continue;
            if (grid[nz][nx] !== 0) continue;
            const fy = floorH[nz][nx];
            const cy = ceilH[nz][nx];
            if (Math.abs(fy - wallBottom[gz][gx]) > 0.25 || (cy > 0 && cy < fy + 2.55)) continue;
            const wxF = (gx + 0.5 + dx * 0.5) * cs - half;
            const wzF = (gz + 0.5 + dz * 0.5) * cs - half;
            if (Math.hypot(wxF - spawnWorld.x, wzF - spawnWorld.z) < 2.6) continue;
            if (Math.hypot(wxF - exitWorld.x, wzF - exitWorld.z) < 3.4) continue;
            const rotY = Math.atan2(dx, dz);
            const px = Math.abs(dz);
            const pz = Math.abs(dx);
            const hasWallFlanks =
              grid[gz + pz]?.[gx + px] === 1 &&
              grid[gz - pz]?.[gx - px] === 1;
            const hKey = (gx * 13 + gz * 7 + dx * 3 + dz * 5 + 200) % 29;
            if (hasWallFlanks && ((gx * 13 + gz * 7 + dx * 3 + dz * 5 + 100) % 9) === 3 && utilDoors.length < 18) {
              utilDoors.push({ x: wxF + dx * 0.022, y: fy, z: wzF + dz * 0.022, rotY });
            } else if (((gx * 5 + gz * 11 + dz * 3 + 100) % 9) === 2 && cy > fy + 2.6 && cy < 9.5 && outletSpots.length < 44) {
              outletSpots.push({ x: wxF + dx * 0.018, y: fy, topY: Math.min(fy + 4.8, cy - 0.05), z: wzF + dz * 0.018, rotY });
            } else if (hasWallFlanks && hKey === 4 && clockSpots.length < 12) {
              clockSpots.push({ x: wxF + dx * 0.026, y: Math.min(cy - 0.35, fy + 2.26), z: wzF + dz * 0.026, rotY });
            } else if (hKey === 11 && alarmSpots.length < 14) {
              alarmSpots.push({ x: wxF + dx * 0.024, y: fy + 1.32, z: wzF + dz * 0.024, rotY });
            } else if (hasWallFlanks && hKey === 19 && cy < 8.0 && exitSignSpots.length < 10) {
              exitSignSpots.push({ x: wxF + dx * 0.04, y: Math.min(cy - 0.22, fy + 2.55), z: wzF + dz * 0.04, rotY });
            } else if (
              hasWallFlanks &&
              floorWallProps.length < 24 &&
              (hKey === 7 || hKey === 16 || hKey === 23) &&
              nz + dz > 0 && nz + dz < n - 1 && nx + dx > 0 && nx + dx < n - 1 &&
              grid[nz + dz][nx + dx] === 0
            ) {
              floorWallProps.push({
                x: wxF + dx * 0.23,
                y: fy,
                z: wzF + dz * 0.23,
                rotY,
                kind: hKey === 7 ? 0 : hKey === 16 ? 1 : 2, // 0: trash bin, 1: potted plant, 2: archive rack
              });
            }
          }
        }
      }
    }

    const detDummy = new THREE.Object3D();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x8d949b, roughness: 0.40, metalness: 0.65 });
    const ventBezelMat = new THREE.MeshStandardMaterial({ color: 0xd0ccc2, roughness: 0.50, metalness: 0.25 });
    const ventSlatsMat = new THREE.MeshStandardMaterial({ color: 0x6c6e69, roughness: 0.65, metalness: 0.28 });

    if (hvacCells.length > 0) {
      const hvacFrame = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.014, 0.62), ventBezelMat, hvacCells.length);
      const hvacCore = new THREE.InstancedMesh(new THREE.BoxGeometry(0.50, 0.010, 0.50), ventSlatsMat, hvacCells.length);
      hvacCells.forEach((h, i) => {
        detDummy.position.set(h.x, h.y + 0.014, h.z);
        detDummy.rotation.set(0, 0, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.updateMatrix();
        hvacFrame.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(h.x, h.y + 0.008, h.z);
        detDummy.updateMatrix();
        hvacCore.setMatrixAt(i, detDummy.matrix);
      });
      hvacFrame.instanceMatrix.needsUpdate = true;
      hvacCore.instanceMatrix.needsUpdate = true;
      root.add(hvacFrame, hvacCore);
    }

    if (sprinklerCells.length > 0) {
      const spHead = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.028, 0.016, 0.045, 10),
        new THREE.MeshStandardMaterial({ color: 0x9c8e6e, roughness: 0.35, metalness: 0.78 }),
        sprinklerCells.length,
      );
      sprinklerCells.forEach((s, i) => {
        detDummy.position.set(s.x, s.y + 0.01, s.z);
        detDummy.rotation.set(0, 0, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.updateMatrix();
        spHead.setMatrixAt(i, detDummy.matrix);
      });
      spHead.instanceMatrix.needsUpdate = true;
      root.add(spHead);
    }

    if (domeCamCells.length > 0) {
      const camHousingMat = new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.42, metalness: 0.22 });
      const camBubbleMat = new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.08, metalness: 0.78 });
      const camRing = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.10, 0.11, 0.042, 16), camHousingMat, domeCamCells.length);
      const camDome = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.082, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        camBubbleMat,
        domeCamCells.length,
      );
      domeCamCells.forEach((c, i) => {
        detDummy.rotation.set(0, 0, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(c.x, c.y - 0.01, c.z);
        detDummy.updateMatrix();
        camRing.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(c.x, c.y - 0.025, c.z);
        detDummy.updateMatrix();
        camDome.setMatrixAt(i, detDummy.matrix);
      });
      camRing.instanceMatrix.needsUpdate = true;
      camDome.instanceMatrix.needsUpdate = true;
      root.add(camRing, camDome);
    }

    if (outletSpots.length > 0) {
      const plateMat = new THREE.MeshStandardMaterial({ color: 0xbcbab2, roughness: 0.50, metalness: 0.25 });
      const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.16, 0.024), plateMat, outletSpots.length);
      const conduits = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 8), steelMat, outletSpots.length);
      outletSpots.forEach((o, i) => {
        detDummy.position.set(o.x, o.y + 0.38, o.z);
        detDummy.rotation.set(0, o.rotY, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.updateMatrix();
        plates.setMatrixAt(i, detDummy.matrix);

        const cLen = Math.max(0.5, o.topY - (o.y + 0.45));
        detDummy.position.set(o.x, o.y + 0.45 + cLen * 0.5, o.z);
        detDummy.scale.set(1, cLen, 1);
        detDummy.updateMatrix();
        conduits.setMatrixAt(i, detDummy.matrix);
      });
      plates.instanceMatrix.needsUpdate = true;
      conduits.instanceMatrix.needsUpdate = true;
      root.add(plates, conduits);
    }

    if (utilDoors.length > 0) {
      const dFrameMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.48, metalness: 0.52 });
      const dLeafColor = def.biome === 'hotel' || def.id === 22 ? 0x5c4230 : def.biome === 'poolrooms' ? 0x99aeb4 : 0x7b6346;
      const dLeafMat = new THREE.MeshStandardMaterial({ color: dLeafColor, roughness: 0.58, metalness: 0.12 });
      const dGlassMat = new THREE.MeshStandardMaterial({ color: 0x39505c, roughness: 0.14, metalness: 0.48 });
      const swPlateMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d3, roughness: 0.42, metalness: 0.08 });
      const dFrames = new THREE.InstancedMesh(new THREE.BoxGeometry(1.14, 2.26, 0.06), dFrameMat, utilDoors.length);
      const dLeaves = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 2.16, 0.072), dLeafMat, utilDoors.length);
      const dKickplates = new THREE.InstancedMesh(new THREE.BoxGeometry(0.92, 0.24, 0.082), steelMat, utilDoors.length);
      const dGlasses = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.58, 0.084), dGlassMat, utilDoors.length);
      const dHandles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.032, 0.12), steelMat, utilDoors.length);
      const dSwitches = new THREE.InstancedMesh(new THREE.BoxGeometry(0.085, 0.13, 0.022), swPlateMat, utilDoors.length);
      utilDoors.forEach((d, i) => {
        detDummy.rotation.set(0, d.rotY, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(d.x, d.y + 1.13, d.z);
        detDummy.updateMatrix();
        dFrames.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(d.x, d.y + 1.08, d.z);
        detDummy.updateMatrix();
        dLeaves.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(d.x, d.y + 0.14, d.z);
        detDummy.updateMatrix();
        dKickplates.setMatrixAt(i, detDummy.matrix);
        const gxOff = d.x + Math.cos(d.rotY) * 0.20 + Math.sin(d.rotY) * 0.01;
        const gzOff = d.z - Math.sin(d.rotY) * 0.20 + Math.cos(d.rotY) * 0.01;
        detDummy.position.set(gxOff, d.y + 1.54, gzOff);
        detDummy.updateMatrix();
        dGlasses.setMatrixAt(i, detDummy.matrix);
        const hx = d.x + Math.cos(d.rotY) * 0.34 + Math.sin(d.rotY) * 0.03;
        const hz = d.z - Math.sin(d.rotY) * 0.34 + Math.cos(d.rotY) * 0.03;
        detDummy.position.set(hx, d.y + 1.02, hz);
        detDummy.updateMatrix();
        dHandles.setMatrixAt(i, detDummy.matrix);
        // Wall light switch plate beside the handle side of the doorway
        const sx = d.x + Math.cos(d.rotY) * 0.72 + Math.sin(d.rotY) * 0.005;
        const sz = d.z - Math.sin(d.rotY) * 0.72 + Math.cos(d.rotY) * 0.005;
        detDummy.position.set(sx, d.y + 1.18, sz);
        detDummy.updateMatrix();
        dSwitches.setMatrixAt(i, detDummy.matrix);
      });
      dFrames.instanceMatrix.needsUpdate = true;
      dLeaves.instanceMatrix.needsUpdate = true;
      dKickplates.instanceMatrix.needsUpdate = true;
      dGlasses.instanceMatrix.needsUpdate = true;
      dHandles.instanceMatrix.needsUpdate = true;
      dSwitches.instanceMatrix.needsUpdate = true;
      root.add(dFrames, dLeaves, dKickplates, dGlasses, dHandles, dSwitches);
    }

    if (clockSpots.length > 0) {
      const clkRim = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.18, 0.044, 18), steelMat, clockSpots.length);
      const clkFace = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.155, 0.155, 0.048, 18),
        new THREE.MeshStandardMaterial({ color: 0xeae5d6, roughness: 0.45, metalness: 0.05 }),
        clockSpots.length,
      );
      const clkHand = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.014, 0.11, 0.054),
        new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.5 }),
        clockSpots.length,
      );
      clockSpots.forEach((c, i) => {
        detDummy.position.set(c.x, c.y, c.z);
        detDummy.rotation.set(Math.PI * 0.5, 0, -c.rotY);
        detDummy.scale.set(1, 1, 1);
        detDummy.updateMatrix();
        clkRim.setMatrixAt(i, detDummy.matrix);
        clkFace.setMatrixAt(i, detDummy.matrix);
        detDummy.rotation.set(0, c.rotY, 0.65);
        detDummy.position.set(c.x + Math.sin(c.rotY) * 0.008, c.y + 0.03, c.z + Math.cos(c.rotY) * 0.008);
        detDummy.updateMatrix();
        clkHand.setMatrixAt(i, detDummy.matrix);
      });
      clkRim.instanceMatrix.needsUpdate = true;
      clkFace.instanceMatrix.needsUpdate = true;
      clkHand.instanceMatrix.needsUpdate = true;
      root.add(clkRim, clkFace, clkHand);
    }

    if (alarmSpots.length > 0) {
      const alBox = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.12, 0.16, 0.042),
        new THREE.MeshStandardMaterial({ color: 0x991c1c, roughness: 0.36, metalness: 0.25 }),
        alarmSpots.length,
      );
      const alBar = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.085, 0.025, 0.052),
        new THREE.MeshStandardMaterial({ color: 0xebebe8, roughness: 0.45 }),
        alarmSpots.length,
      );
      alarmSpots.forEach((a, i) => {
        detDummy.rotation.set(0, a.rotY, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(a.x, a.y, a.z);
        detDummy.updateMatrix();
        alBox.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(a.x + Math.sin(a.rotY) * 0.006, a.y - 0.02, a.z + Math.cos(a.rotY) * 0.006);
        detDummy.updateMatrix();
        alBar.setMatrixAt(i, detDummy.matrix);
      });
      alBox.instanceMatrix.needsUpdate = true;
      alBar.instanceMatrix.needsUpdate = true;
      root.add(alBox, alBar);
    }

    if (exitSignSpots.length > 0) {
      const signCase = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.42, 0.20, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.45, metalness: 0.52 }),
        exitSignSpots.length,
      );
      const signGlow = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.36, 0.14, 0.068),
        new THREE.MeshBasicMaterial({ color: 0x45b874 }),
        exitSignSpots.length,
      );
      exitSignSpots.forEach((s, i) => {
        detDummy.rotation.set(0, s.rotY, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(s.x, s.y, s.z);
        detDummy.updateMatrix();
        signCase.setMatrixAt(i, detDummy.matrix);
        signGlow.setMatrixAt(i, detDummy.matrix);
      });
      signCase.instanceMatrix.needsUpdate = true;
      signGlow.instanceMatrix.needsUpdate = true;
      root.add(signCase, signGlow);
    }

    // Human floor clutter tucked neatly flush against side walls (trash cans, office plants, 5-tier archive shelves)
    const bins = floorWallProps.filter((p) => p.kind === 0);
    const plants = floorWallProps.filter((p) => p.kind === 1);
    const racks = floorWallProps.filter((p) => p.kind === 2);

    if (bins.length > 0) {
      const binMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.14, 0.44, 14), steelMat, bins.length);
      const binRim = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.175, 0.175, 0.05, 14),
        new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.55 }),
        bins.length,
      );
      bins.forEach((b, i) => {
        detDummy.rotation.set(0, 0, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(b.x, b.y + 0.22, b.z);
        detDummy.updateMatrix();
        binMesh.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(b.x, b.y + 0.43, b.z);
        detDummy.updateMatrix();
        binRim.setMatrixAt(i, detDummy.matrix);
        addSolidBox(b.x, b.y + 0.24, b.z, 0.36, 0.48, 0.36);
      });
      binMesh.instanceMatrix.needsUpdate = true;
      binRim.instanceMatrix.needsUpdate = true;
      root.add(binMesh, binRim);
    }

    if (plants.length > 0) {
      const potMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.19, 0.14, 0.38, 16),
        new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.78 }),
        plants.length,
      );
      const soilMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.04, 14),
        new THREE.MeshStandardMaterial({ color: 0x261d15, roughness: 0.94 }),
        plants.length,
      );
      const stemMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.016, 0.024, 0.52, 8),
        new THREE.MeshStandardMaterial({ color: 0x455632, roughness: 0.82 }),
        plants.length * 2,
      );
      const leafMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.085, 0.36, 6),
        new THREE.MeshStandardMaterial({ color: 0x2d4d27, roughness: 0.58 }),
        plants.length * 7,
      );
      plants.forEach((p, i) => {
        detDummy.rotation.set(0, p.rotY + i * 0.9, 0);
        detDummy.scale.set(1, 1, 1);
        detDummy.position.set(p.x, p.y + 0.19, p.z);
        detDummy.updateMatrix();
        potMesh.setMatrixAt(i, detDummy.matrix);
        detDummy.position.set(p.x, p.y + 0.37, p.z);
        detDummy.updateMatrix();
        soilMesh.setMatrixAt(i, detDummy.matrix);
        for (let st = 0; st < 2; st++) {
          const sx = (st === 0 ? -0.04 : 0.04);
          detDummy.position.set(p.x + sx, p.y + 0.62, p.z);
          detDummy.rotation.set((st - 0.5) * 0.12, p.rotY, (st - 0.5) * 0.10);
          detDummy.scale.set(1, 1, 1);
          detDummy.updateMatrix();
          stemMesh.setMatrixAt(i * 2 + st, detDummy.matrix);
        }
        for (let f = 0; f < 7; f++) {
          const ang = (f / 7) * Math.PI * 2 + i * 0.6;
          detDummy.rotation.set(0.75 + (f % 2) * 0.25, ang, 0);
          detDummy.scale.set(1.0, 1.0 + (f % 3) * 0.12, 0.32);
          detDummy.position.set(p.x + Math.sin(ang) * 0.12, p.y + 0.78 + (f % 2) * 0.14, p.z + Math.cos(ang) * 0.12);
          detDummy.updateMatrix();
          leafMesh.setMatrixAt(i * 7 + f, detDummy.matrix);
        }
        addSolidBox(p.x, p.y + 0.52, p.z, 0.44, 1.05, 0.44);
      });
      potMesh.instanceMatrix.needsUpdate = true;
      soilMesh.instanceMatrix.needsUpdate = true;
      stemMesh.instanceMatrix.needsUpdate = true;
      leafMesh.instanceMatrix.needsUpdate = true;
      root.add(potMesh, soilMesh, stemMesh, leafMesh);
    }

    if (racks.length > 0) {
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0x484f56, roughness: 0.46, metalness: 0.62 });
      const boxMat = new THREE.MeshStandardMaterial({ color: 0x9c8260, roughness: 0.85, metalness: 0.04 });
      const rackPosts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 1.85, 0.04), shelfMat, racks.length * 4);
      const rackShelves = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.032, 0.36), shelfMat, racks.length * 4);
      const rackBoxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.24, 0.28), boxMat, racks.length * 3);
      racks.forEach((rk, i) => {
        const rightX = Math.cos(rk.rotY);
        const rightZ = -Math.sin(rk.rotY);
        const fwdX = Math.sin(rk.rotY);
        const fwdZ = Math.cos(rk.rotY);
        let pIdx = i * 4;
        for (const sx of [-0.46, 0.46]) {
          for (const sz of [-0.16, 0.16]) {
            detDummy.rotation.set(0, rk.rotY, 0);
            detDummy.scale.set(1, 1, 1);
            detDummy.position.set(rk.x + rightX * sx + fwdX * sz, rk.y + 0.925, rk.z + rightZ * sx + fwdZ * sz);
            detDummy.updateMatrix();
            rackPosts.setMatrixAt(pIdx++, detDummy.matrix);
          }
        }
        const heights = [0.16, 0.68, 1.20, 1.74];
        heights.forEach((h, hi) => {
          detDummy.rotation.set(0, rk.rotY, 0);
          detDummy.scale.set(1, 1, 1);
          detDummy.position.set(rk.x, rk.y + h, rk.z);
          detDummy.updateMatrix();
          rackShelves.setMatrixAt(i * 4 + hi, detDummy.matrix);
        });
        [0, 1, 2].forEach((bi) => {
          const sx = bi === 0 ? -0.22 : bi === 1 ? 0.24 : -0.15;
          const sy = bi === 2 ? 1.33 : 0.81;
          detDummy.rotation.set(0, rk.rotY + (bi - 1) * 0.08, 0);
          detDummy.scale.set(1, 1, 1);
          detDummy.position.set(rk.x + rightX * sx, rk.y + sy, rk.z + rightZ * sx);
          detDummy.updateMatrix();
          rackBoxes.setMatrixAt(i * 3 + bi, detDummy.matrix);
        });
        addSolidRotatedBox(rk.x, rk.y + 0.92, rk.z, 0.96, 1.85, 0.38, rk.rotY);
      });
      rackPosts.instanceMatrix.needsUpdate = true;
      rackShelves.instanceMatrix.needsUpdate = true;
      rackBoxes.instanceMatrix.needsUpdate = true;
      root.add(rackPosts, rackShelves, rackBoxes);
    }
  }

  // Guarantee no warp destination, pickup, or entity spawn overlaps any solidBox, angledWall, or customPillar
  const isBlockedSpot = (px: number, py: number, pz: number, r = 0.52): boolean => {
    const pMinY = py + 0.14;
    const pMaxY = py + 1.72;
    for (const b of solidBoxes) {
      if (pMaxY < b.minY || pMinY > b.maxY) continue;
      const cx = Math.max(b.minX, Math.min(px, b.maxX));
      const cz = Math.max(b.minZ, Math.min(pz, b.maxZ));
      if ((px - cx) ** 2 + (pz - cz) ** 2 < r * r) return true;
    }
    for (const aw of angledWalls) {
      if (py < aw.bottomY - 0.5 || py > aw.bottomY + aw.height) continue;
      const abx = aw.x2 - aw.x1;
      const abz = aw.z2 - aw.z1;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 0.001) continue;
      const t = Math.max(0, Math.min(1, ((px - aw.x1) * abx + (pz - aw.z1) * abz) / lenSq));
      const cx = aw.x1 + t * abx;
      const cz = aw.z1 + t * abz;
      const hitR = r + aw.thickness * 0.5;
      if ((px - cx) ** 2 + (pz - cz) ** 2 < hitR * hitR) return true;
    }
    for (const cp of customPillars) {
      if (py < cp.bottomY - 0.5 || py > cp.bottomY + cp.height) continue;
      const hitR = r + cp.radius * 0.95;
      if ((px - cp.x) ** 2 + (pz - cp.z) ** 2 < hitR * hitR) return true;
    }
    const minGx = Math.floor((px - r + half) / cs);
    const maxGx = Math.floor((px + r + half) / cs);
    const minGz = Math.floor((pz - r + half) / cs);
    const maxGz = Math.floor((pz + r + half) / cs);
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (gx < 0 || gx >= n || gz < 0 || gz >= n) return true;
        const t = grid[gz][gx];
        if (t === 1 || t === 2 || ((t === 0 || t === 3) && Math.abs(floorH[gz][gx] - py) > 1.2)) {
          return true;
        }
      }
    }
    return false;
  };
  const findClearReachableNear = (tx: number, tz: number) => {
    let best: { x: number; y: number; z: number } | null = null;
    let bestD = 1e9;
    for (const c of reachableCells) {
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      const fy = sampleFloorHeight(wp.x, wp.z);
      if (isBlockedSpot(wp.x, fy, wp.z)) continue;
      const d = Math.hypot(wp.x - tx, wp.z - tz);
      if (d < bestD) { bestD = d; best = { x: wp.x, y: fy, z: wp.z }; }
    }
    return best;
  };
  for (const wd of warpDoors) {
    const fyD = wd.toY ?? sampleFloorHeight(wd.toX, wd.toZ);
    if (isBlockedSpot(wd.toX, fyD, wd.toZ)) {
      const clr = findClearReachableNear(wd.toX, wd.toZ);
      if (clr) { wd.toX = clr.x; wd.toY = clr.y; wd.toZ = clr.z; }
    }
  }
  for (const p of pickups) {
    if (isBlockedSpot(p.x, p.y - 0.16, p.z, 0.35)) {
      const clr = findClearReachableNear(p.x, p.z);
      if (clr) {
        p.x = clr.x; p.y = clr.y + 0.16; p.z = clr.z;
        const obj = root.getObjectByName(`pickup_${p.id}`);
        if (obj) obj.position.set(clr.x, clr.y, clr.z);
      }
    }
  }
  for (const sp of entitySpawns) {
    const sy = sp.y ?? sampleFloorHeight(sp.x, sp.z);
    if (isBlockedSpot(sp.x, sy, sp.z)) {
      const clr = findClearReachableNear(sp.x, sp.z);
      if (clr) { sp.x = clr.x; sp.y = clr.y; sp.z = clr.z; }
    }
  }

  // ===== COOPERATIVE SHARED DOORS & TWIN-SYNC TERMINALS (4-Player Co-Op) =====
  const sharedDoors: CoopSharedDoorState[] = [];
  const coopConsoles: CoopSyncConsoleState[] = [];

  if (def.id >= 0 && def.archetype !== 'meadow' && def.archetype !== 'void_liminal') {
    // Place up to 2 hinged corridor doors on cells with opposite wall flanks (clean visual doorway, never seals walkable grid!)
    const doorCandidates: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let gz = 2; gz < n - 2 && doorCandidates.length < 2; gz++) {
      for (let gx = 2; gx < n - 2 && doorCandidates.length < 2; gx++) {
        if (grid[gz][gx] !== 0) continue;
        const fy = floorH[gz][gx];
        const cy = ceilH[gz][gx];
        if (cy < fy + 2.4 || cy > 7.5) continue;
        const wp = gridToWorld(gx, gz, n, cs);
        if (Math.hypot(wp.x - spawnWorld.x, wp.z - spawnWorld.z) < 4.5) continue;
        if (Math.hypot(wp.x - exitWorld.x, wp.z - exitWorld.z) < 4.5) continue;
        if (isBlockedSpot(wp.x, fy, wp.z, 0.55)) continue;

        const ewWalls = grid[gz][gx - 1] === 1 && grid[gz][gx + 1] === 1 && grid[gz - 1][gx] === 0 && grid[gz + 1][gx] === 0;
        const nsWalls = grid[gz - 1][gx] === 1 && grid[gz + 1][gx] === 1 && grid[gz][gx - 1] === 0 && grid[gz][gx + 1] === 0;
        if (ewWalls || nsWalls) {
          if (doorCandidates.every((d) => Math.hypot(d.x - wp.x, d.z - wp.z) > cs * 4)) {
            doorCandidates.push({ x: wp.x, y: fy, z: wp.z, yaw: ewWalls ? 0 : Math.PI * 0.5 });
          }
        }
      }
    }

    if (doorCandidates.length > 0) {
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.44, metalness: 0.52 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.58, metalness: 0.14 });
      const knobMat = new THREE.MeshStandardMaterial({ color: 0xc9a356, roughness: 0.28, metalness: 0.85 });
      const doorW = Math.min(1.55, cs * 0.62);
      const doorH = 2.25;

      doorCandidates.forEach((dc, di) => {
        const doorId = `door_${def.id}_${di}`;
        const portalGrp = new THREE.Group();
        portalGrp.position.set(dc.x, dc.y, dc.z);
        portalGrp.rotation.y = dc.yaw;

        // Flanking transom pillars hugging existing walls cleanly
        const sideSpan = Math.max(0.08, (cs - doorW) * 0.5);
        for (const sx of [-1, 1]) {
          const jamb = new THREE.Mesh(new THREE.BoxGeometry(sideSpan, doorH, 0.22), frameMat);
          jamb.position.set(sx * (doorW * 0.5 + sideSpan * 0.5), doorH * 0.5, 0);
          portalGrp.add(jamb);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(cs, 0.24, 0.22), frameMat);
        lintel.position.set(0, doorH + 0.12, 0);
        portalGrp.add(lintel);

        const pivot = new THREE.Group();
        pivot.name = `sharedDoor_${doorId}`;
        pivot.position.set(-doorW * 0.5, 0, 0);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.06), leafMat);
        leaf.position.set(doorW * 0.5, doorH * 0.5, 0);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.14), knobMat);
        handle.position.set(doorW - 0.14, 1.0, 0);
        pivot.add(leaf, handle);
        portalGrp.add(pivot);
        root.add(portalGrp);

        sharedDoors.push({
          id: doorId,
          x: dc.x,
          y: dc.y,
          z: dc.z,
          baseYaw: dc.yaw,
          open: false,
          locked: false,
        });
      });
    }
  }

  // Cooperative Twin-Sync Security Consoles on major industrial / facility / bunker / pool levels
  const isCoopConsoleLevel =
    def.id === 3 || def.id === 4 || def.id === 8 || def.id === 10 || def.id === 11 ||
    def.id === 14 || def.id === 16 || def.id === 21 || def.id === 27 || def.id === 28;
  if (isCoopConsoleLevel && reachableCells.length > 20) {
    const pickA = reachableCells[Math.floor(reachableCells.length * 0.28)] ?? spawnCell;
    const pickB = reachableCells[Math.floor(reachableCells.length * 0.66)] ?? exitCell;
    const wA = gridToWorld(pickA.gx, pickA.gz, n, cs);
    const clrA = findClearReachableNear(wA.x, wA.z);
    const wB = gridToWorld(pickB.gx, pickB.gz, n, cs);
    const clrB = findClearReachableNear(wB.x, wB.z);

    if (clrA && clrB && Math.hypot(clrA.x - clrB.x, clrA.z - clrB.z) > 3.5) {
      const pedMat = new THREE.MeshStandardMaterial({ color: 0x2d333b, roughness: 0.44, metalness: 0.62 });
      const spots = [
        { id: `console_${def.id}_a`, label: 'Sync Console Alpha', pos: clrA },
        { id: `console_${def.id}_b`, label: 'Sync Console Beta', pos: clrB },
      ];
      for (const sp of spots) {
        const cGrp = new THREE.Group();
        cGrp.name = `coopConsole_${sp.id}`;
        cGrp.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.96, 0.36), pedMat);
        base.position.y = 0.48;
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.32), pedMat);
        head.position.set(0, 1.02, 0);
        head.rotation.x = -0.35;
        const statusLed = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.08, 0.04),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
        );
        statusLed.name = `coopConsoleLed_${sp.id}`;
        statusLed.position.set(0, 1.06, 0.16);
        statusLed.rotation.x = -0.35;
        cGrp.add(base, head, statusLed);
        root.add(cGrp);

        coopConsoles.push({
          id: sp.id,
          x: sp.pos.x,
          y: sp.pos.y,
          z: sp.pos.z,
          label: sp.label,
          activated: false,
          holdUntilMs: 0,
          holderId: null,
        });
      }
    }
  }

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      if (obj.name !== 'contact_shadow_ao' && obj.name !== 'floor_weather_stains' && obj.name !== 'distant_horizon_vista') {
        obj.receiveShadow = true;
      }
    } else if (obj instanceof THREE.Mesh && obj !== waterMesh && obj !== floorMesh && obj !== ceilMesh) {
      if (!(obj.material instanceof THREE.MeshBasicMaterial)) {
        obj.receiveShadow = true;
        if (obj.geometry?.attributes?.position && obj.geometry.attributes.position.count < 450) {
          obj.castShadow = true;
        }
      }
    }
  });

  const excludedObjs: Array<THREE.Object3D | null | undefined> = [
    waterMesh,
    floorMesh,
    ceilMesh,
    ...animatedProps.map((ap) => ap.mesh),
    ...flickerLights.map((fl) => fl.emissiveMesh),
  ];
  batchStaticWorldMeshes(root, {
    chunkSize: 28,
    excludeObjects: excludedObjs,
    excludeMaterials: [exitBeaconMat],
  });

  return {
    data: {
      definition: def,
      grid,
      floorH,
      ceilH,
      angledWalls,
      customPillars,
      stairFlights,
      solidBoxes,
      sampleFloorHeight,
      sampleCeilHeight,
      gridSize: n,
      cellSize: cs,
      spawnPos: { x: spawnWorld.x, y: spawnY, z: spawnWorld.z, yaw: initialYaw },
      exitPos: { x: exitWorld.x, y: exitY, z: exitWorld.z },
      pickups,
      hidingSpots,
      warpDoors,
      sharedDoors,
      coopConsoles,
      secretZones,
      pumpValve,
      entitySpawns,
      walkableCells: reachableCells,
    },
    root,
    flickerLights,
    animatedProps,
    ambientSoundAnchors,
    exitLight,
    exitBeaconMat,
    waterMesh,
  };
}
