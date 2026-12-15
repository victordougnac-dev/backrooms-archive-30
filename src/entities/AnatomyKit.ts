import * as THREE from 'three';

/**
 * Procedural anatomical sculpting builders so every Backrooms creature is built from
 * organically contoured musculature, recessed orbital skulls, multi-digit palms,
 * spinal vertebrae, and grounded heeled/toed feet rather than raw cylinders or boxes.
 */

export function makeSculptedLimb(
  rTop: number,
  rMid: number,
  rBot: number,
  len: number,
  bulgeT = 0.36,
  radialSegs = 14,
): THREE.BufferGeometry {
  // Lathe profile anchored from y = 0 (top joint) down to y = -len (bottom joint)
  const pts: THREE.Vector2[] = [];
  const rings = 7;
  // LatheGeometry expects points ordered bottom (-len) to top (0) for outward-facing normals
  for (let i = rings; i >= 0; i--) {
    const t = i / rings; // 0 top .. 1 bottom
    const y = -t * len;
    const bell = Math.exp(-Math.pow((t - bulgeT) / 0.28, 2));
    const baseR = rTop * (1 - t) + rBot * t;
    const r = Math.max(0.004, baseR * (1 - bell * 0.25) + rMid * bell * 0.35 + (t === 0 || t === 1 ? -0.004 : 0));
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

export function addSculptedLimb(
  parent: THREE.Object3D,
  rTop: number,
  rMid: number,
  rBot: number,
  len: number,
  mat: THREE.Material,
  jointMat?: THREE.Material,
  bulgeT = 0.36,
  radialSegs = 14,
): THREE.Mesh {
  const geo = makeSculptedLimb(rTop, rMid, rBot, len, bulgeT, radialSegs);
  const mesh = new THREE.Mesh(geo, mat);
  parent.add(mesh);
  if (jointMat) {
    const topCap = new THREE.Mesh(new THREE.SphereGeometry(rTop * 1.04, 10, 8), jointMat);
    parent.add(topCap);
  }
  return mesh;
}

export interface TorsoStation {
  y: number;
  rx: number;
  rz: number;
  zOff?: number;
  spineGroove?: number;
}

export function makeSculptedTorso(
  stations: TorsoStation[],
  radialSegs = 20,
): THREE.BufferGeometry {
  const cols = radialSegs + 1;
  const rows = stations.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const st = stations[r];
    const groove = st.spineGroove ?? 0.14;
    for (let c = 0; c <= radialSegs; c++) {
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      // Slight pectoral/clavicle flare in front (+Z) & anatomical vertebral groove along rear (-Z)
      const backWeight = Math.max(0, -cosT);
      const frontWeight = Math.max(0, cosT);
      const spinalDip = 1 - Math.pow(backWeight, 6) * groove;
      const chestContour = 1 + Math.pow(frontWeight, 2) * 0.08 * (Math.abs(sinT) > 0.25 ? 1 : -0.4);
      const x = sinT * st.rx;
      const z = (st.zOff ?? 0) + cosT * st.rz * spinalDip * chestContour;
      positions.push(x, st.y, z);
      uvs.push(u, r / Math.max(1, rows - 1));
    }
  }

  const ascending = (stations[rows - 1]?.y ?? 0) >= (stations[0]?.y ?? 0);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      if (ascending) {
        indices.push(a, b, d);
        indices.push(b, e, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface SkullSpec {
  width?: number;
  height?: number;
  depth?: number;
  browFlare?: number;
  cheekFlare?: number;
  eyeDepth?: number;
  eyeSpread?: number;
  eyeY?: number;
  jawWidth?: number;
  snoutLen?: number;
  asymmetricWarp?: number;
}

export function makeSculptedSkull(spec: SkullSpec = {}): THREE.BufferGeometry {
  const w = spec.width ?? 0.15;
  const h = spec.height ?? 0.19;
  const d = spec.depth ?? 0.17;
  const brow = spec.browFlare ?? 0.022;
  const cheek = spec.cheekFlare ?? 0.020;
  const eyeD = spec.eyeDepth ?? 0.036;
  const eyeX = spec.eyeSpread ?? 0.42; // normalized X factor
  const eyeY = spec.eyeY ?? 0.14;
  const jawW = spec.jawWidth ?? 0.68;
  const snout = spec.snoutLen ?? 0.0;
  const asym = spec.asymmetricWarp ?? 0.04;

  const geo = new THREE.SphereGeometry(1, 24, 20);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let nx = pos.getX(i);
    let ny = pos.getY(i);
    let nz = pos.getZ(i);

    // Taper lower mandible narrower than cranium parietal dome
    if (ny < 0) {
      const jawT = Math.min(1, -ny);
      nx *= 1 - jawT * (1 - jawW);
      nz *= 1 - jawT * 0.16;
    }

    // Forward snout projection on front lower face
    if (nz > 0.2 && ny < 0.25 && snout > 0) {
      nz += snout * Math.max(0, nz - 0.2) * (1 - Math.abs(ny + 0.1) * 0.7);
    }

    // Orbital eye socket cavities on front (+Z) + prominent supraorbital brow & cheekbones
    if (nz > 0.35) {
      const distEyeL = Math.hypot(nx + eyeX, ny - eyeY);
      const distEyeR = Math.hypot(nx - eyeX, ny - eyeY);
      const minEyeD = Math.min(distEyeL, distEyeR);
      if (minEyeD < 0.34) {
        const scoop = Math.pow(1 - minEyeD / 0.34, 1.6);
        nz -= scoop * eyeD;
      }
      // Supraorbital brow ridge right above sockets
      if (ny > eyeY + 0.14 && ny < eyeY + 0.42 && Math.abs(nx) < 0.75) {
        nz += brow * Math.cos((nx / 0.75) * Math.PI * 0.5) * 4.5;
      }
      // Zygomatic cheek prominence just below sockets
      if (ny < eyeY - 0.12 && ny > eyeY - 0.42 && Math.abs(nx) > 0.22 && Math.abs(nx) < 0.82) {
        nx += Math.sign(nx) * cheek * 3.8;
        nz += cheek * 2.2;
      }
    }

    // Hollow temporal temple pinch & faint occipital ridge behind skull
    if (Math.abs(nx) > 0.65 && ny > -0.1 && ny < 0.45 && nz > -0.25 && nz < 0.45) {
      nx *= 0.90;
    }

    // Organic cranial asymmetry so creatures look disturbingly alive
    const asymShift = asym * Math.sin(ny * 4.2 + nz * 3.1);
    pos.setXYZ(i, nx * w + asymShift * 0.08, ny * h, nz * d);
  }

  geo.computeVertexNormals();
  return geo;
}

export function makeEyeOrb(
  radius: number,
  irisColor: number,
  emissiveColor = 0x000000,
  emissiveIntensity = 0,
  slitPupil = false,
): THREE.Group {
  const grp = new THREE.Group();
  const scleraMat = new THREE.MeshStandardMaterial({
    color: emissiveIntensity > 0.2 ? irisColor : 0xd4ccbe,
    emissive: emissiveColor,
    emissiveIntensity: emissiveIntensity * 0.65,
    roughness: 0.14,
  });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), scleraMat);
  grp.add(globe);

  const irisMat = new THREE.MeshStandardMaterial({
    color: irisColor,
    emissive: emissiveColor,
    emissiveIntensity,
    roughness: 0.12,
  });
  const iris = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.62, 10, 8), irisMat);
  iris.position.z = radius * 0.52;
  grp.add(iris);

  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x060607 });
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.34, 8, 8), pupilMat);
  pupil.scale.set(slitPupil ? 0.36 : 1.0, slitPupil ? 1.25 : 1.0, 0.55);
  pupil.position.z = radius * 0.92;
  grp.add(pupil);

  return grp;
}

export function makeArticulatedHand(
  skinMat: THREE.Material,
  clawMat: THREE.Material,
  spec: {
    fingers?: number;
    palmW?: number;
    palmL?: number;
    fingerLen?: number;
    clawLen?: number;
    thumb?: boolean;
    curl?: number;
    side?: number;
  } = {},
): THREE.Group {
  const grp = new THREE.Group();
  const fingers = spec.fingers ?? 4;
  const pw = spec.palmW ?? 0.068;
  const pl = spec.palmL ?? 0.088;
  const fl = spec.fingerLen ?? 0.11;
  const cl = spec.clawLen ?? 0.05;
  const curl = spec.curl ?? 0.28;
  const side = spec.side ?? 1;

  const palm = new THREE.Mesh(new THREE.SphereGeometry(pw * 0.52, 12, 10), skinMat);
  palm.scale.set(1.0, (pl * 0.56) / (pw * 0.52), 0.42);
  palm.position.y = -pl * 0.48;
  grp.add(palm);

  // Knuckle ridge bar across metacarpal heads
  const knuckles = new THREE.Mesh(new THREE.SphereGeometry(pw * 0.24, 10, 8), skinMat);
  knuckles.scale.set(2.0, 0.55, 0.72);
  knuckles.position.set(0, -pl * 0.88, pw * 0.04);
  grp.add(knuckles);

  const phalGeo = makeSculptedLimb(pw * 0.14, pw * 0.12, pw * 0.09, fl, 0.4, 7);
  const tipGeo = cl > 0.005 ? new THREE.ConeGeometry(pw * 0.09, cl, 6) : null;

  for (let i = 0; i < fingers; i++) {
    const t = fingers === 1 ? 0 : (i / (fingers - 1) - 0.5);
    const fPivot = new THREE.Group();
    fPivot.position.set(t * pw * 0.85, -pl * 0.92, pw * 0.05);
    fPivot.rotation.set(curl + Math.abs(t) * 0.12, 0, -t * 0.16);
    const seg = new THREE.Mesh(phalGeo, skinMat);
    fPivot.add(seg);
    if (tipGeo) {
      const tip = new THREE.Mesh(tipGeo, clawMat);
      tip.position.set(0, -fl - cl * 0.35, cl * 0.18);
      tip.rotation.x = Math.PI + curl * 0.7;
      fPivot.add(tip);
    }
    grp.add(fPivot);
  }

  if (spec.thumb !== false) {
    const thPivot = new THREE.Group();
    thPivot.position.set(-side * pw * 0.48, -pl * 0.35, pw * 0.12);
    thPivot.rotation.set(0.35, 0, -side * 0.58);
    const thSeg = new THREE.Mesh(makeSculptedLimb(pw * 0.15, pw * 0.13, pw * 0.1, fl * 0.68, 0.4, 7), skinMat);
    thPivot.add(thSeg);
    if (tipGeo) {
      const thTip = new THREE.Mesh(tipGeo, clawMat);
      thTip.position.set(0, -fl * 0.68 - cl * 0.3, cl * 0.12);
      thTip.rotation.x = Math.PI + 0.3;
      thPivot.add(thTip);
    }
    grp.add(thPivot);
  }

  return grp;
}

export function makeArticulatedFoot(
  skinMat: THREE.Material,
  clawMat: THREE.Material,
  spec: {
    width?: number;
    length?: number;
    height?: number;
    toes?: number;
    clawLen?: number;
    webbed?: boolean;
  } = {},
): THREE.Group {
  const grp = new THREE.Group();
  const w = spec.width ?? 0.10;
  const l = spec.length ?? 0.22;
  const h = spec.height ?? 0.045;
  const toes = spec.toes ?? 3;
  const cl = spec.clawLen ?? 0.045;

  // Calcaneus heel & sculpted metatarsal arch sitting cleanly on y = 0 floor plane
  const heel = new THREE.Mesh(new THREE.SphereGeometry(w * 0.45, 10, 8), skinMat);
  heel.scale.set(0.96, (h * 0.5) / (w * 0.45), 1.15);
  heel.position.set(0, h * 0.5, -l * 0.18);
  grp.add(heel);

  const arch = new THREE.Mesh(new THREE.SphereGeometry(w * 0.48, 12, 10), skinMat);
  arch.scale.set(1.0, (h * 0.5) / (w * 0.48), (l * 0.42) / (w * 0.48));
  arch.position.set(0, h * 0.5, l * 0.16);
  grp.add(arch);

  if (spec.webbed) {
    const web = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.36, w * 0.85, h * 0.42, 6), skinMat);
    web.position.set(0, h * 0.22, l * 0.34);
    grp.add(web);
  }

  const toeGeo = makeSculptedLimb(w * 0.14, w * 0.12, w * 0.09, l * 0.28, 0.35, 7);
  toeGeo.rotateX(Math.PI * 0.5);
  const nailGeo = cl > 0.005 ? new THREE.ConeGeometry(w * 0.08, cl, 5) : null;

  for (let i = 0; i < toes; i++) {
    const t = toes === 1 ? 0 : (i / (toes - 1) - 0.5);
    const toeGrp = new THREE.Group();
    toeGrp.position.set(t * w * 0.85, h * 0.32, l * 0.42);
    toeGrp.rotation.y = t * (spec.webbed ? 0.55 : 0.22);
    const digit = new THREE.Mesh(toeGeo, skinMat);
    toeGrp.add(digit);
    if (nailGeo) {
      const nail = new THREE.Mesh(nailGeo, clawMat);
      nail.rotation.x = Math.PI * 0.54;
      nail.position.set(0, -h * 0.04, l * 0.28 + cl * 0.35);
      toeGrp.add(nail);
    }
    grp.add(toeGrp);
  }

  return grp;
}

export function addVertebraeColumn(
  parent: THREE.Object3D,
  count: number,
  yStart: number,
  yStep: number,
  zBack: number,
  scale: number,
  mat: THREE.Material,
): void {
  const ridgeGeo = new THREE.ConeGeometry(0.022 * scale, 0.055 * scale, 5);
  ridgeGeo.rotateX(-Math.PI * 0.46);
  for (let i = 0; i < count; i++) {
    const v = new THREE.Mesh(ridgeGeo, mat);
    v.position.set(0, yStart + i * yStep, zBack);
    parent.add(v);
  }
}

export function addJawTeethRow(
  parent: THREE.Object3D,
  count: number,
  mat: THREE.Material,
  spread: number,
  y: number,
  zCenter: number,
  toothH: number,
  pointDown: boolean,
): void {
  const geo = new THREE.ConeGeometry(0.0085, toothH, 5);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
    const f = new THREE.Mesh(geo, mat);
    f.position.set(t * spread, y, zCenter - t * t * (spread * 0.52));
    f.rotation.x = pointDown ? Math.PI - 0.12 : 0.12;
    f.rotation.z = -t * 0.14;
    parent.add(f);
  }
}
