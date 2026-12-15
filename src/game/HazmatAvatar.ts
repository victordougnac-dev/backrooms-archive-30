import * as THREE from 'three';
import { SUIT_COLOR_CATALOG, type RemoteAnimState, type SuitColorId } from '../types.ts';
import {
  makeEyeOrb,
  makeSculptedLimb,
  makeSculptedSkull,
  makeSculptedTorso,
} from '../entities/AnatomyKit.ts';
import { ensureSharedHazmatTextures } from './HazmatTextures.ts';

export interface PlayerLocomotionProfile {
  cadenceScale: number;
  strideBias: number;
  armSwingBias: number;
  postureLeanBias: number;
  shoulderRollBias: number;
  headScanRate: number;
  stepAsymmetry: number;
  phaseOffset: number;
}

export function computePlayerLocomotionProfile(animSeed = 0.37): PlayerLocomotionProfile {
  const s = ((animSeed % 1) + 1) % 1;
  const h1 = Math.sin(s * 127.1 + 1.3) * 0.5 + 0.5;
  const h2 = Math.sin(s * 311.7 + 4.9) * 0.5 + 0.5;
  const h3 = Math.sin(s * 74.7 + 9.2) * 0.5 + 0.5;
  const h4 = Math.sin(s * 269.5 + 2.1) * 0.5 + 0.5;
  return {
    cadenceScale: 0.94 + h1 * 0.13,
    strideBias: 0.93 + h2 * 0.15,
    armSwingBias: 0.88 + h3 * 0.24,
    postureLeanBias: (h4 - 0.5) * 0.055,
    shoulderRollBias: 0.86 + h2 * 0.3,
    headScanRate: 0.82 + h1 * 0.52,
    stepAsymmetry: (h3 - 0.5) * 0.06,
    phaseOffset: s * Math.PI * 2,
  };
}

export interface HazmatAnimateOptions {
  velX?: number;
  velZ?: number;
  facingYaw?: number;
  accelX?: number;
  accelZ?: number;
  animSeed?: number;
  cameraDist?: number;
}

export interface HazmatGaitWeights {
  walk: number;
  run: number;
  crouch: number;
  strafe: number;
  back: number;
  downed: number;
  interact: number;
  stopSettle: number;
  turnFollowHead: number;
  turnFollowTorso: number;
  prevSpeed: number;
  lastStepIndex: number;
}

export interface HazmatAvatarRig {
  root: THREE.Group;
  suitColor: SuitColorId;
  pelvis: THREE.Group;
  torso: THREE.Group;
  hoodGroup: THREE.Group;
  headGroup: THREE.Group;
  visorMesh: THREE.Mesh;
  respiratorGroup: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  forearmL: THREE.Group;
  forearmR: THREE.Group;
  handL: THREE.Group;
  handR: THREE.Group;
  elbowFoldL: THREE.Group;
  elbowFoldR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  footL: THREE.Group;
  footR: THREE.Group;
  kneeFoldL: THREE.Group;
  kneeFoldR: THREE.Group;
  hemSkirt: THREE.Group;
  hoseL: THREE.Group;
  hoseR: THREE.Group;
  flashlightGroup: THREE.Group;
  flashlightSpot: THREE.SpotLight;
  flashlightCone: THREE.Mesh;
  flashlightPoint: THREE.PointLight;
  suitMainMat: THREE.MeshStandardMaterial;
  suitSeamMat: THREE.MeshStandardMaterial;
  walkPhase: number;
  gait: HazmatGaitWeights;
  ownedGeometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
  ownedTextures: THREE.Texture[];
}

/**
 * Re-scales cylinder/box/sculpted UVs to consistent physical textile scale
 * (~1.05m per tile) so fabric ripstop grain and stitching stay sharp & uniform.
 */
function scaleGeometryUVs(geo: THREE.BufferGeometry, uScale: number, vScale: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Multi-ribbed accordion bellows joint for realistic rubberized/pleated flex
 * at elbows and knees without pinching or mesh splits.
 */
function makeAccordionBellows(
  rInner: number,
  rOuter: number,
  height: number,
  ribs = 4,
  segs = 18,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = ribs * 4;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = (t - 0.5) * height;
    const wave = 0.5 - 0.5 * Math.cos(t * ribs * Math.PI * 2);
    const r = rInner + (rOuter - rInner) * wave;
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Corrugated industrial air hose built by modulating radial cross-sections
 * along a smooth spline curve so both PAPR breather tubes show crisp ribs.
 */
function makeCorrugatedHoseGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegs = 44,
  baseRadius = 0.0175,
  radialSegs = 12,
  ribs = 18,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // End cuffs smooth out slightly at coupling fittings
    const endMask = Math.min(1, Math.min(t * 9, (1 - t) * 9));
    const ribRadius = baseRadius * (1 + Math.sin(t * Math.PI * 2 * ribs) * 0.14 * endMask);

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const px = center.x + ribRadius * (cosP * N.x + sinP * B.x);
      const py = center.y + ribRadius * (cosP * N.y + sinP * B.y);
      const pz = center.z + ribRadius * (cosP * N.z + sinP * B.z);
      positions.push(px, py, pz);
      uvs.push(v, t * 4);
    }
  }

  const ringCols = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringCols + j;
      const b = (i + 1) * ringCols + j;
      const c = (i + 1) * ringCols + (j + 1);
      const d = i * ringCols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom contoured hooded shell with a real sculpted frontal visor aperture,
 * crown tension seam ridge, temple fabric folds, and draped nape volume.
 */
function makeSculptedHazmatHood(): THREE.BufferGeometry {
  const segU = 32;
  const segV = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = 0.08 + v * (Math.PI * 0.78); // top crown -> base of neck drape
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2; // 0 = +Z front, PI = -Z occiput
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rx = 0.128;
      let ry = 0.142;
      let rz = 0.136;

      // Subtle natural skull/hood silhouette: fuller occiput, gentle jaw taper, neck drape flare
      const crownT = Math.max(0, cosP);
      const neckFlare = Math.max(0, -cosP);
      const napeBulge = Math.max(0, -cosT) * (1 - crownT) * 0.018;
      const fabricFolds =
        Math.sin(theta * 5.0 + phi * 3.0) * 0.0038 * (0.35 + neckFlare) +
        Math.cos(phi * 11.0) * 0.0022;
      const crownSeamRidge = Math.exp(-Math.pow(sinT / 0.12, 2)) * 0.0045;

      let x = sinP * sinT * (rx + fabricFolds + neckFlare * 0.022);
      let y = cosP * ry + 0.148;
      let z = sinP * cosT * (rz + fabricFolds) - napeBulge - 0.006 + crownSeamRidge * cosT;

      // Push front face area back smoothly around the panoramic gasket bezel so hood wraps around it cleanly
      if (cosT > 0.32 && y > 0.06 && y < 0.238) {
        const aperture = Math.min(1, (cosT - 0.32) * 2.1);
        z -= aperture * 0.024;
      }

      // Gently tuck lower collar circumference around shoulders
      if (v > 0.78) {
        const drape = (v - 0.78) / 0.22;
        x *= 1 + drape * 0.16;
        z *= 1 + drape * 0.08;
      }

      positions.push(x, y, z);
      uvs.push(u * 1.4, v * 1.2);
    }
  }

  const cols = segU + 1;
  const rows = segV;
  for (let iv = 0; iv < rows; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      // Leave clean open frontal facial window where curved visor + gasket lock in
      const uMid = (iu + 0.5) / segU;
      const vMid = (iv + 0.5) / segV;
      const thetaMid = uMid * Math.PI * 2;
      const phiMid = 0.08 + vMid * (Math.PI * 0.78);
      const isFrontFaceWindow =
        Math.cos(thetaMid) > 0.62 &&
        phiMid > 0.72 &&
        phiMid < 1.92;
      if (isFrontFaceWindow) continue;

      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically double-curved panoramic polycarbonate shield geometry matching
 * an industrial full-face respirator visor contour.
 */
function makeCurvedVisorGeometry(): THREE.BufferGeometry {
  const segU = 24;
  const segV = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 bottom .. 1 top
    const vy = (v - 0.5) * 2; // -1 .. +1
    const yProfile = vy * 0.056;
    // Slight inward cheek taper at lower corners
    const widthTaper = 1 - Math.max(0, -vy) * 0.16;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const ux = (u - 0.5) * 2; // -1 .. +1
      const yaw = ux * 0.88 * widthTaper;
      // Convex dome bulge across both horizontal wrap and vertical bridge
      const rDome = 0.098 - vy * vy * 0.011;
      const x = Math.sin(yaw) * rDome;
      const z = Math.cos(yaw) * rDome + 0.022;
      const y = yProfile + 0.163 - ux * ux * 0.008;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const cols = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically complete 5-finger butyl-rubber protective glove with palm volume,
 * thenar pad, knuckle ridge, two-phalanx fingers (Index..Pinky), reinforced
 * fingertips, and opposable 2-segment medial thumb.
 */
function makeHazmatGlove(
  gloveMat: THREE.Material,
  reinforceMat: THREE.Material,
  side: -1 | 1,
  curlAmount: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const grp = new THREE.Group();
  const pw = 0.068;
  const pl = 0.076;

  // Sculpted metacarpal palm volume (broad across knuckles, tapered to wrist)
  const palmGeo = trackGeo(new THREE.BoxGeometry(pw * 0.92, pl * 0.88, 0.028, 3, 3, 2));
  const pPos = palmGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    let x = pPos.getX(i);
    const y = pPos.getY(i);
    let z = pPos.getZ(i);
    const yNorm = y / (pl * 0.44); // +1 wrist .. -1 knuckles
    const taper = yNorm > 0 ? 1 - yNorm * 0.24 : 1 + Math.abs(yNorm) * 0.05;
    x *= taper;
    // Slight concave palm arch inside (-Z) and convex metacarpal dorsum (+Z)
    z += Math.cos((x / (pw * 0.5)) * Math.PI * 0.5) * 0.004;
    pPos.setXYZ(i, x, y, z);
  }
  palmGeo.computeVertexNormals();
  const palmMesh = new THREE.Mesh(palmGeo, gloveMat);
  palmMesh.position.set(0, -pl * 0.48, 0.004);
  palmMesh.castShadow = true;
  palmMesh.receiveShadow = true;
  grp.add(palmMesh);

  // Thenar eminence muscle pad beneath medial thumb root
  const thenarMesh = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.017, 10, 8)),
    gloveMat,
  );
  thenarMesh.scale.set(0.85, 1.35, 0.72);
  thenarMesh.position.set(-side * pw * 0.28, -pl * 0.44, 0.011);
  grp.add(thenarMesh);

  // Protective dorsal knuckle bar / molded ridge across 4 metacarpal heads
  const knuckleRidge = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0095, 0.0095, pw * 0.88, 10)),
    reinforceMat,
  );
  knuckleRidge.rotation.z = Math.PI / 2;
  knuckleRidge.scale.set(1, 1, 0.68);
  knuckleRidge.position.set(0, -pl * 0.89, 0.013);
  grp.add(knuckleRidge);

  // 4 fingers ordered medial (index) -> lateral (pinky)
  const fingerSpecs = [
    { name: 'index', offset: -side * 0.023, len: 0.058, r: 0.0076, curlBias: -0.06, splay: -side * 0.045 },
    { name: 'middle', offset: -side * 0.0075, len: 0.065, r: 0.0079, curlBias: 0.0, splay: 0 },
    { name: 'ring', offset: side * 0.0085, len: 0.059, r: 0.0074, curlBias: 0.06, splay: side * 0.035 },
    { name: 'pinky', offset: side * 0.0235, len: 0.047, r: 0.0066, curlBias: 0.14, splay: side * 0.08 },
  ];

  for (const fs of fingerSpecs) {
    const fBase = new THREE.Group();
    const archY = Math.abs(fs.offset) * 0.18;
    fBase.position.set(fs.offset, -pl * 0.91 + archY, 0.005);
    const c1 = curlAmount + fs.curlBias;
    fBase.rotation.set(c1 * 0.62, 0, fs.splay);

    const proxLen = fs.len * 0.54;
    const proxMesh = new THREE.Mesh(
      trackGeo(makeSculptedLimb(fs.r, fs.r * 0.96, fs.r * 0.88, proxLen, 0.45, 8)),
      gloveMat,
    );
    proxMesh.castShadow = true;
    fBase.add(proxMesh);

    const pipJoint = new THREE.Group();
    pipJoint.position.set(0, -proxLen, 0);
    pipJoint.rotation.x = Math.max(0.18, c1 * 0.78);

    const pipKnuckle = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(fs.r * 0.92, 8, 6)),
      reinforceMat,
    );
    pipJoint.add(pipKnuckle);

    const distLen = fs.len * 0.46;
    const distMesh = new THREE.Mesh(
      trackGeo(makeSculptedLimb(fs.r * 0.86, fs.r * 0.82, fs.r * 0.74, distLen, 0.4, 8)),
      gloveMat,
    );
    distMesh.castShadow = true;
    pipJoint.add(distMesh);

    const fingerTip = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(fs.r * 0.76, 8, 6)),
      reinforceMat,
    );
    fingerTip.scale.set(1, 1.15, 0.88);
    fingerTip.position.set(0, -distLen, 0.001);
    pipJoint.add(fingerTip);

    fBase.add(pipJoint);
    grp.add(fBase);
  }

  // Opposable 2-segment thumb on medial side
  const thumbBase = new THREE.Group();
  thumbBase.position.set(-side * pw * 0.43, -pl * 0.42, 0.013);
  thumbBase.rotation.set(0.32 + curlAmount * 0.35, -side * 0.42, -side * 0.46);

  const thumbProx = new THREE.Mesh(
    trackGeo(makeSculptedLimb(0.0094, 0.0088, 0.008, 0.030, 0.45, 8)),
    gloveMat,
  );
  thumbProx.castShadow = true;
  thumbBase.add(thumbProx);

  const thumbDistPivot = new THREE.Group();
  thumbDistPivot.position.set(0, -0.030, 0);
  thumbDistPivot.rotation.set(0.36 + curlAmount * 0.4, 0, side * 0.14);

  const thumbDist = new THREE.Mesh(
    trackGeo(makeSculptedLimb(0.008, 0.0076, 0.0068, 0.025, 0.42, 8)),
    gloveMat,
  );
  thumbDistPivot.add(thumbDist);

  const thumbTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.007, 8, 6)),
    reinforceMat,
  );
  thumbTip.position.set(0, -0.025, 0);
  thumbDistPivot.add(thumbTip);

  thumbBase.add(thumbDistPivot);
  grp.add(thumbBase);

  return grp;
}

export function createHazmatAvatar(initialColor: SuitColorId = 'yellow'): HazmatAvatarRig {
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const pbr = ensureSharedHazmatTextures();
  const cfg = SUIT_COLOR_CATALOG[initialColor];

  const suitMainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.mainHex),
      map: pbr?.suitAlbedoTex ?? null,
      normalMap: pbr?.suitNormalTex ?? null,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: pbr?.suitRoughTex ?? null,
      aoMap: pbr?.suitAoTex ?? null,
      aoMapIntensity: 0.55,
      roughness: 0.72,
      metalness: 0.03,
      envMapIntensity: 0.85,
    }),
  );

  const suitSeamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.seamHex),
      map: pbr?.suitAlbedoTex ?? null,
      normalMap: pbr?.suitNormalTex ?? null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: pbr?.suitRoughTex ?? null,
      roughness: 0.52,
      metalness: 0.06,
      envMapIntensity: 0.9,
    }),
  );

  const rubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1e24,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: pbr?.rubberRoughTex ?? null,
      roughness: 0.58,
      metalness: 0.08,
      envMapIntensity: 0.7,
    }),
  );

  const gloveReinforceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x15181d,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.48,
      metalness: 0.1,
    }),
  );

  const bellowsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262b33,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.72,
      metalness: 0.06,
    }),
  );

  const bootUpperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x181b20,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: pbr?.rubberRoughTex ?? null,
      roughness: 0.44,
      metalness: 0.09,
    }),
  );

  const bootSoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2d30,
      normalMap: pbr?.bootTreadNormalTex ?? null,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const visorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x203242,
      roughness: 0.09,
      roughnessMap: pbr?.visorRoughTex ?? null,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      ior: 1.52,
      reflectivity: 0.92,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  const innerScrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x17191e,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );

  const innerFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa27e68,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.76,
      metalness: 0.02,
    }),
  );

  const canisterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f353f,
      normalMap: pbr?.metalNormalTex ?? null,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: pbr?.metalRoughTex ?? null,
      roughness: 0.36,
      metalness: 0.62,
      envMapIntensity: 1.0,
    }),
  );

  const chromeHardwareMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e96a0,
      normalMap: pbr?.metalNormalTex ?? null,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.26,
      metalness: 0.86,
    }),
  );

  const filterBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a263e,
      roughness: 0.42,
      metalness: 0.22,
    }),
  );

  const hoseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20242a,
      normalMap: pbr?.rubberNormalTex ?? null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.6,
      metalness: 0.12,
    }),
  );

  const lampMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x282d34,
      normalMap: pbr?.metalNormalTex ?? null,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: pbr?.metalRoughTex ?? null,
      roughness: 0.28,
      metalness: 0.78,
    }),
  );

  const lampLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffdf99,
      emissiveIntensity: 1.35,
      roughness: 0.12,
    }),
  );

  const packLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
  );

  const root = new THREE.Group();
  root.name = `hazmat_avatar_${initialColor}`;

  // Pelvis root at y = 0.90m (legs + boot soles extend 0.90m down to world floor y = 0.000)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.9, 0);
  root.add(pelvis);

  // Sculpted pelvic suit section with realistic hip volume & dorsal tailbone crease
  const pelvisGeo = scaleGeometryUVs(
    trackGeo(
      makeSculptedTorso(
        [
          { y: -0.065, rx: 0.146, rz: 0.106, zOff: -0.004, spineGroove: 0.012 },
          { y: 0.01, rx: 0.168, rz: 0.121, zOff: 0, spineGroove: 0.014 },
          { y: 0.08, rx: 0.159, rz: 0.115, zOff: 0.004, spineGroove: 0.012 },
        ],
        24,
      ),
    ),
    0.75,
    0.35,
  );
  const pelvisMesh = new THREE.Mesh(pelvisGeo, suitMainMat);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  pelvis.add(pelvisMesh);

  // Heavy webbing waist belt + side hardware + alloy side-release buckle + hip utility pouch
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.168, 0.171, 0.046, 24)),
    rubberMat,
  );
  beltMesh.scale.set(1.0, 1.0, 0.73);
  beltMesh.position.y = 0.046;
  beltMesh.castShadow = true;
  pelvis.add(beltMesh);

  const bucklePlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.056, 0.050, 0.022)),
    canisterMat,
  );
  bucklePlate.position.set(0, 0.046, 0.124);
  pelvis.add(bucklePlate);

  const bucklePin = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.042, 0.026)),
    chromeHardwareMat,
  );
  bucklePin.position.set(0, 0.046, 0.125);
  pelvis.add(bucklePin);

  const pouchBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.068, 0.092, 0.052)),
    rubberMat,
  );
  pouchBody.position.set(-0.172, 0.008, 0.022);
  pouchBody.rotation.z = 0.08;
  pouchBody.castShadow = true;
  pelvis.add(pouchBody);

  const pouchFlap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.072, 0.036, 0.056)),
    bellowsMat,
  );
  pouchFlap.position.set(-0.174, 0.036, 0.023);
  pouchFlap.rotation.z = 0.08;
  pelvis.add(pouchFlap);

  // Pleated double-walled lower jacket tunic covering hip joints seamlessly
  const hemSkirt = new THREE.Group();
  hemSkirt.position.set(0, 0.036, 0);
  const skirtOuterGeo = scaleGeometryUVs(
    trackGeo(new THREE.CylinderGeometry(0.167, 0.196, 0.148, 24, 3, true)),
    0.9,
    0.35,
  );
  const skPos = skirtOuterGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < skPos.count; i++) {
    const x = skPos.getX(i);
    const y = skPos.getY(i);
    const z = skPos.getZ(i);
    const ang = Math.atan2(x, z);
    const pleat = Math.sin(ang * 7.0 + y * 12.0) * 0.006 * (0.5 - y / 0.148);
    skPos.setXYZ(i, x * (1 + pleat), y, z * (1 + pleat));
  }
  skirtOuterGeo.computeVertexNormals();
  const skirtMesh = new THREE.Mesh(skirtOuterGeo, suitMainMat);
  skirtMesh.scale.set(1.0, 1.0, 0.76);
  skirtMesh.position.y = -0.055;
  skirtMesh.castShadow = true;
  skirtMesh.receiveShadow = true;

  const skirtInMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.191, 0.163, 0.142, 20, 1, true)),
    suitSeamMat,
  );
  skirtInMesh.scale.set(1.0, 1.0, 0.75);
  skirtInMesh.position.y = -0.055;
  hemSkirt.add(skirtMesh, skirtInMesh);
  pelvis.add(hemSkirt);

  // Lumbar spine pivot (world y = 0.97)
  const torso = new THREE.Group();
  torso.position.set(0, 0.07, 0);
  pelvis.add(torso);

  // Anatomically contoured protective suit torso with subtle fabric creases
  const torsoGeo = scaleGeometryUVs(
    trackGeo(
      makeSculptedTorso(
        [
          { y: 0.0, rx: 0.154, rz: 0.112, zOff: 0.004, spineGroove: 0.014 },
          { y: 0.09, rx: 0.165, rz: 0.119, zOff: 0.006, spineGroove: 0.015 },
          { y: 0.19, rx: 0.178, rz: 0.126, zOff: 0.008, spineGroove: 0.016 },
          { y: 0.29, rx: 0.196, rz: 0.132, zOff: 0.010, spineGroove: 0.015 },
          { y: 0.38, rx: 0.214, rz: 0.124, zOff: 0.004, spineGroove: 0.013 },
          { y: 0.45, rx: 0.184, rz: 0.111, zOff: -0.004, spineGroove: 0.008 },
          { y: 0.495, rx: 0.099, rz: 0.089, zOff: 0.002, spineGroove: 0.004 },
        ],
        28,
      ),
    ),
    1.1,
    1.05,
  );
  // Add soft organic fabric tension wrinkles across lower torso & waist folds
  const tPos = torsoGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const y = tPos.getY(i);
    const z = tPos.getZ(i);
    const ang = Math.atan2(x, z);
    const waistFactor = Math.exp(-Math.pow((y - 0.11) / 0.11, 2));
    const fold = Math.sin(ang * 5.0 + y * 24.0) * 0.0042 * waistFactor;
    tPos.setXYZ(i, x * (1 + fold), y, z * (1 + fold));
  }
  torsoGeo.computeVertexNormals();

  const torsoMesh = new THREE.Mesh(torsoGeo, suitMainMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torso.add(torsoMesh);

  // Heat-welded storm flap, collar seal tab, zipper track & metallic pull slider
  const stormFlap = new THREE.Mesh(
    scaleGeometryUVs(trackGeo(new THREE.BoxGeometry(0.050, 0.44, 0.020)), 0.18, 0.8),
    suitSeamMat,
  );
  stormFlap.position.set(0, 0.245, 0.133);
  stormFlap.rotation.x = -0.024;
  torso.add(stormFlap);

  const zipperPull = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 0.026, 0.010)),
    chromeHardwareMat,
  );
  zipperPull.position.set(0.006, 0.43, 0.139);
  zipperPull.rotation.x = 0.2;
  torso.add(zipperPull);

  for (const vy of [0.14, 0.26, 0.37]) {
    const velcroTab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.028, 0.018, 0.008)),
      rubberMat,
    );
    velcroTab.position.set(-0.014, vy, 0.141);
    torso.add(velcroTab);
  }

  // Chest M.E.G. dosimeter / ID badge clip + chest D-ring attachment
  const chestBadge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.074, 0.042, 0.014)),
    rubberMat,
  );
  chestBadge.position.set(-0.088, 0.338, 0.128);
  chestBadge.rotation.y = -0.24;
  torso.add(chestBadge);

  const badgeClip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.012, 0.018)),
    chromeHardwareMat,
  );
  badgeClip.position.set(-0.088, 0.362, 0.129);
  badgeClip.rotation.y = -0.24;
  torso.add(badgeClip);

  const chestDRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.014, 0.0035, 8, 14)),
    chromeHardwareMat,
  );
  chestDRing.position.set(0.095, 0.325, 0.128);
  chestDRing.rotation.y = 0.25;
  torso.add(chestDRing);

  const shoulderBand = new THREE.Mesh(
    scaleGeometryUVs(trackGeo(new THREE.CylinderGeometry(0.214, 0.219, 0.046, 22)), 1.0, 0.22),
    suitSeamMat,
  );
  shoulderBand.scale.set(1.0, 1.0, 0.56);
  shoulderBand.position.set(0, 0.39, 0.002);
  torso.add(shoulderBand);

  // Rear SCBA / PAPR Filtration Pack: beveled housing, dual HEPA pods, fan grill, LED & harness
  const packHousing = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.236, 0.325, 0.105)),
    canisterMat,
  );
  packHousing.position.set(0, 0.27, -0.146);
  packHousing.castShadow = true;
  packHousing.receiveShadow = true;
  torso.add(packHousing);

  const packTopCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.21, 0.036, 0.088)),
    rubberMat,
  );
  packTopCap.position.set(0, 0.435, -0.142);
  torso.add(packTopCap);

  const packFanHousing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.068, 0.074, 0.044, 18)),
    rubberMat,
  );
  packFanHousing.rotation.x = Math.PI / 2;
  packFanHousing.position.set(0, 0.215, -0.198);
  torso.add(packFanHousing);

  const packFanCenter = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.048, 12)),
    chromeHardwareMat,
  );
  packFanCenter.rotation.x = Math.PI / 2;
  packFanCenter.position.set(0, 0.215, -0.201);
  torso.add(packFanCenter);

  // Twin side HEPA pods on PAPR casing + green operational status LED
  for (const side of [-1, 1]) {
    const sidePod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.038, 0.040, 0.115, 14)),
      bellowsMat,
    );
    sidePod.position.set(side * 0.078, 0.325, -0.196);
    sidePod.castShadow = true;
    torso.add(sidePod);

    const podBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.0405, 0.0405, 0.016, 14)),
      filterBandMat,
    );
    podBand.position.set(side * 0.078, 0.345, -0.196);
    torso.add(podBand);

    const strap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.046, 0.37, 0.195)),
      rubberMat,
    );
    strap.position.set(side * 0.106, 0.28, -0.01);
    strap.rotation.z = side * 0.05;
    torso.add(strap);

    const strapBuckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.050, 0.022, 0.018)),
      chromeHardwareMat,
    );
    strapBuckle.position.set(side * 0.105, 0.205, 0.125);
    torso.add(strapBuckle);
  }

  const sternumStrap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.205, 0.024, 0.016)),
    rubberMat,
  );
  sternumStrap.position.set(0, 0.295, 0.127);
  torso.add(sternumStrap);

  const sternumLatch = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.034, 0.030, 0.022)),
    chromeHardwareMat,
  );
  sternumLatch.position.set(0, 0.295, 0.130);
  torso.add(sternumLatch);

  const packLed = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.007, 8, 6)),
    packLedMat,
  );
  packLed.position.set(-0.078, 0.405, -0.200);
  torso.add(packLed);

  // Twin corrugated side air hoses looping smoothly from PAPR pack to respirator manifolds
  const createHoseGroup = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.13, 0.365, -0.12);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.025, -0.022),
      new THREE.Vector3(side * 0.066, -0.055, 0.042),
      new THREE.Vector3(side * 0.074, -0.175, 0.145),
      new THREE.Vector3(side * 0.030, -0.245, 0.215),
    ]);
    const hoseGeo = trackGeo(makeCorrugatedHoseGeometry(curve, 44, 0.0175, 12, 18));
    const hoseMesh = new THREE.Mesh(hoseGeo, hoseMat);
    hoseMesh.castShadow = true;
    g.add(hoseMesh);

    const fittingRear = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.023, 0.023, 0.024, 12)),
      chromeHardwareMat,
    );
    fittingRear.rotation.x = Math.PI / 2;
    fittingRear.position.set(0, 0.025, -0.022);
    g.add(fittingRear);

    torso.add(g);
    return g;
  };
  const hoseL = createHoseGroup(-1);
  const hoseR = createHoseGroup(1);

  // Hood mantle drape around shoulders & clavicles
  const hoodGroup = new THREE.Group();
  hoodGroup.position.set(0, 0.47, 0.004);
  torso.add(hoodGroup);

  const collarDrapeGeo = scaleGeometryUVs(
    trackGeo(new THREE.CylinderGeometry(0.106, 0.178, 0.115, 24, 3)),
    0.9,
    0.3,
  );
  const cdPos = collarDrapeGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < cdPos.count; i++) {
    const x = cdPos.getX(i);
    const y = cdPos.getY(i);
    const z = cdPos.getZ(i);
    const ang = Math.atan2(x, z);
    const mantleWave = Math.sin(ang * 4.0) * 0.009 * (0.5 - y / 0.115);
    cdPos.setXYZ(i, x * (1 + mantleWave), y, z * (1 + mantleWave));
  }
  collarDrapeGeo.computeVertexNormals();
  const collarDrape = new THREE.Mesh(collarDrapeGeo, suitSeamMat);
  collarDrape.scale.set(1.06, 1.0, 0.92);
  collarDrape.position.y = -0.024;
  collarDrape.castShadow = true;
  hoodGroup.add(collarDrape);

  // Head assembly: world y = 0.90 + 0.07 + 0.54 = 1.51; hood top ~1.80m
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.54, 0.01);
  torso.add(headGroup);

  const neckSeal = new THREE.Mesh(
    scaleGeometryUVs(trackGeo(new THREE.CylinderGeometry(0.068, 0.080, 0.088, 16)), 0.5, 0.25),
    suitMainMat,
  );
  neckSeal.position.set(0, 0.02, -0.005);
  headGroup.add(neckSeal);

  // Inner anatomical skull + subtle dark scrim cap + realistic eyes behind curved polycarbonate visor
  const innerHeadMesh = new THREE.Mesh(
    trackGeo(
      makeSculptedSkull({
        width: 0.079,
        height: 0.098,
        depth: 0.088,
        browFlare: 0.006,
        cheekFlare: 0.006,
        eyeDepth: 0.014,
        eyeSpread: 0.42,
        eyeY: 0.18,
        jawWidth: 0.72,
        asymmetricWarp: 0.0,
      }),
    ),
    innerFaceMat,
  );
  innerHeadMesh.position.set(0, 0.148, 0.022);
  headGroup.add(innerHeadMesh);

  // Inner protective balaclava hair-cap covering cranium back/top inside hood
  const scrimCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.083, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    innerScrimMat,
  );
  scrimCap.scale.set(0.95, 1.15, 1.06);
  scrimCap.position.set(0, 0.155, 0.014);
  headGroup.add(scrimCap);

  // Subtle nasal bridge + eye orbs with upper eyelid shadow behind visor
  const noseBridge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.016, 0.030, 0.018)),
    innerFaceMat,
  );
  noseBridge.position.set(0, 0.148, 0.106);
  noseBridge.rotation.x = -0.22;
  headGroup.add(noseBridge);

  for (const side of [-1, 1]) {
    const eyeOrb = makeEyeOrb(0.0115, 0x3f5361, 0x000000, 0, false);
    eyeOrb.position.set(side * 0.031, 0.168, 0.095);
    eyeOrb.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        ownedGeometries.push(obj.geometry);
        if (obj.material instanceof THREE.Material) ownedMaterials.push(obj.material);
      }
    });
    headGroup.add(eyeOrb);

    const browRidge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.028, 0.007, 0.012)),
      innerFaceMat,
    );
    browRidge.position.set(side * 0.031, 0.182, 0.098);
    browRidge.rotation.z = side * -0.08;
    headGroup.add(browRidge);
  }

  // Interior silicone oral-nasal cup inside lower mask
  const innerNoseCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.026, 0.038, 0.044, 12)),
    bellowsMat,
  );
  innerNoseCup.rotation.x = Math.PI * 0.36;
  innerNoseCup.position.set(0, 0.118, 0.104);
  headGroup.add(innerNoseCup);

  // Sculpted outer Tyvek protective hood with open face aperture
  const hoodShell = new THREE.Mesh(
    trackGeo(makeSculptedHazmatHood()),
    suitMainMat,
  );
  hoodShell.castShadow = true;
  hoodShell.receiveShadow = true;
  headGroup.add(hoodShell);

  // Reinforced seam rim around face opening & forehead drip brow trim
  const hoodRimBezel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.092, 0.014, 10, 26)),
    suitSeamMat,
  );
  hoodRimBezel.scale.set(0.96, 1.06, 0.72);
  hoodRimBezel.position.set(0, 0.156, 0.096);
  headGroup.add(hoodRimBezel);

  // Molded EPDM rubber full-face respirator gasket + 6 perimeter clamping studs
  const visorSealFrame = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.084, 0.015, 12, 26)),
    rubberMat,
  );
  visorSealFrame.scale.set(1.02, 0.79, 0.68);
  visorSealFrame.position.set(0, 0.162, 0.104);
  headGroup.add(visorSealFrame);

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const clampScrew = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.0045, 0.0045, 0.012, 6)),
      chromeHardwareMat,
    );
    clampScrew.rotation.x = Math.PI / 2;
    clampScrew.position.set(
      Math.cos(ang) * 0.085,
      0.162 + Math.sin(ang) * 0.066,
      0.113,
    );
    headGroup.add(clampScrew);
  }

  // Head-harness elastic straps wrapping behind hood temples & occiput
  for (const hy of [0.125, 0.195]) {
    const headStrap = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.116, 0.0065, 6, 22, Math.PI * 1.45)),
      rubberMat,
    );
    headStrap.rotation.x = Math.PI / 2;
    headStrap.rotation.z = -Math.PI * 0.22;
    headStrap.position.set(0, hy, -0.005);
    headGroup.add(headStrap);
  }

  // Double-curved panoramic polycarbonate visor (preserved as rig.visorMesh)
  const visorMesh = new THREE.Mesh(trackGeo(makeCurvedVisorGeometry()), visorMat);
  visorMesh.castShadow = false;
  visorMesh.renderOrder = 4;
  headGroup.add(visorMesh);

  // Multi-part Industrial Twin-Cartridge Half-Mask Respirator Assembly (preserved as rig.respiratorGroup)
  const respiratorGroup = new THREE.Group();
  respiratorGroup.position.set(0, 0.072, 0.108);
  headGroup.add(respiratorGroup);

  const maskCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.056, 0.068, 16)),
    rubberMat,
  );
  maskCup.rotation.x = Math.PI * 0.42;
  maskCup.position.set(0, 0.008, 0.022);
  maskCup.castShadow = true;
  respiratorGroup.add(maskCup);

  const exhalationValve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.026, 0.026, 14)),
    canisterMat,
  );
  exhalationValve.rotation.x = Math.PI / 2;
  exhalationValve.position.set(0, -0.004, 0.054);
  respiratorGroup.add(exhalationValve);

  const speechDiaphragm = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.010, 14)),
    chromeHardwareMat,
  );
  speechDiaphragm.rotation.x = Math.PI / 2;
  speechDiaphragm.position.set(0, 0.022, 0.053);
  respiratorGroup.add(speechDiaphragm);

  for (const side of [-1, 1]) {
    const bayonetMount = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.018, 12)),
      rubberMat,
    );
    bayonetMount.rotation.x = Math.PI * 0.44;
    bayonetMount.rotation.z = side * -0.45;
    bayonetMount.position.set(side * 0.044, -0.001, 0.016);
    respiratorGroup.add(bayonetMount);

    const cartridge = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.036, 0.039, 0.040, 16)),
      canisterMat,
    );
    cartridge.rotation.x = Math.PI * 0.44;
    cartridge.rotation.z = side * -0.45;
    cartridge.position.set(side * 0.060, -0.003, 0.022);
    cartridge.castShadow = true;
    respiratorGroup.add(cartridge);

    const band = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.0395, 0.0395, 0.012, 16)),
      filterBandMat,
    );
    band.rotation.copy(cartridge.rotation);
    band.position.set(side * 0.064, -0.004, 0.030);
    respiratorGroup.add(band);

    const grillCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.031, 0.031, 0.006, 14)),
      bellowsMat,
    );
    grillCap.rotation.copy(cartridge.rotation);
    grillCap.position.set(side * 0.068, -0.005, 0.037);
    respiratorGroup.add(grillCap);
  }

  // Arms + 4-rib elbow accordion flex + taped wrist cuff + 5-finger butyl gloves
  const buildArm = (
    side: -1 | 1,
  ): {
    arm: THREE.Group;
    forearm: THREE.Group;
    elbowFold: THREE.Group;
    hand: THREE.Group;
  } => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.232, 0.405, 0);
    torso.add(arm);

    const shoulderCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.066, 14, 12)),
      suitSeamMat,
    );
    shoulderCap.scale.set(1.02, 0.94, 0.96);
    shoulderCap.castShadow = true;
    arm.add(shoulderCap);

    const upperArmGeo = scaleGeometryUVs(
      trackGeo(makeSculptedLimb(0.059, 0.054, 0.045, 0.28, 0.34, 16)),
      0.45,
      0.42,
    );
    const upperArmMesh = new THREE.Mesh(upperArmGeo, suitMainMat);
    upperArmMesh.castShadow = true;
    upperArmMesh.receiveShadow = true;
    arm.add(upperArmMesh);

    const elbowFold = new THREE.Group();
    elbowFold.position.set(0, -0.28, 0);
    const elbowBellows = new THREE.Mesh(
      trackGeo(makeAccordionBellows(0.039, 0.049, 0.052, 4, 16)),
      bellowsMat,
    );
    elbowFold.add(elbowBellows);
    arm.add(elbowFold);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.28, 0);
    arm.add(forearm);

    const forearmGeo = scaleGeometryUVs(
      trackGeo(makeSculptedLimb(0.046, 0.049, 0.036, 0.25, 0.28, 16)),
      0.4,
      0.38,
    );
    const forearmMesh = new THREE.Mesh(forearmGeo, suitMainMat);
    forearmMesh.castShadow = true;
    forearmMesh.receiveShadow = true;
    forearm.add(forearmMesh);

    // Taped sleeve-to-glove cuff seal ring + flared rubber gauntlet collar
    const tapeSealCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.0405, 0.0405, 0.022, 14)),
      suitSeamMat,
    );
    tapeSealCuff.position.y = -0.228;
    forearm.add(tapeSealCuff);

    const wristCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.0395, 0.0365, 0.038, 14)),
      rubberMat,
    );
    wristCuff.position.y = -0.248;
    forearm.add(wristCuff);

    const gloveCurl = side === 1 ? 0.68 : 0.26;
    const hand = makeHazmatGlove(rubberMat, gloveReinforceMat, side, gloveCurl, trackGeo);
    hand.position.set(0, -0.262, 0);
    forearm.add(hand);

    return { arm, forearm, elbowFold, hand };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Knurled tactical flashlight anchored inside right 5-finger gloved grip
  const flashlightGroup = new THREE.Group();
  flashlightGroup.position.set(-0.003, -0.052, 0.042);
  rightArm.hand.add(flashlightGroup);

  const torchBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0165, 0.0155, 0.165, 14)),
    lampMetalMat,
  );
  torchBody.rotation.x = Math.PI / 2;
  torchBody.castShadow = true;
  flashlightGroup.add(torchBody);

  const torchSwitch = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 8)),
    rubberMat,
  );
  torchSwitch.position.set(0, 0.017, 0.032);
  flashlightGroup.add(torchSwitch);

  const torchHead = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.025, 0.0175, 0.044, 16)),
    lampMetalMat,
  );
  torchHead.rotation.x = Math.PI / 2;
  torchHead.position.z = 0.093;
  flashlightGroup.add(torchHead);

  const torchBezelRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.0245, 0.0025, 8, 16)),
    chromeHardwareMat,
  );
  torchBezelRing.position.z = 0.114;
  flashlightGroup.add(torchBezelRing);

  const torchLens = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.022, 14)),
    lampLensMat,
  );
  torchLens.position.z = 0.115;
  flashlightGroup.add(torchLens);

  const flashlightSpot = new THREE.SpotLight(0xffeed0, 1.85, 19, Math.PI / 5.5, 0.48, 1.5);
  flashlightSpot.position.set(0, 0, 0.12);
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, -0.1, 6);
  flashlightGroup.add(spotTarget);
  flashlightSpot.target = spotTarget;
  flashlightGroup.add(flashlightSpot);

  const flashlightPoint = new THREE.PointLight(0xffecd0, 0.35, 3.2, 2);
  flashlightPoint.position.set(0, 0.02, 0.2);
  flashlightGroup.add(flashlightPoint);

  const coneGeo = trackGeo(new THREE.ConeGeometry(0.42, 3.2, 16, 1, true));
  coneGeo.translate(0, -1.6, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff0cc,
      transparent: true,
      opacity: 0.032,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const flashlightCone = new THREE.Mesh(coneGeo, coneMat);
  flashlightCone.position.set(0, 0, 0.12);
  flashlightGroup.add(flashlightCone);

  // Legs + 4-rib knee accordion flex + armored knee pad + ankle cuff + industrial lugged boots (floor y=0)
  const buildLeg = (
    side: -1 | 1,
  ): {
    leg: THREE.Group;
    shin: THREE.Group;
    kneeFold: THREE.Group;
    foot: THREE.Group;
  } => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.104, 0, 0);
    pelvis.add(leg);

    const thighGeo = scaleGeometryUVs(
      trackGeo(makeSculptedLimb(0.086, 0.074, 0.057, 0.42, 0.34, 16)),
      0.55,
      0.52,
    );
    const thighMesh = new THREE.Mesh(thighGeo, suitMainMat);
    thighMesh.castShadow = true;
    thighMesh.receiveShadow = true;
    leg.add(thighMesh);

    const kneeFold = new THREE.Group();
    kneeFold.position.set(0, -0.42, 0);
    const kneeBellows = new THREE.Mesh(
      trackGeo(makeAccordionBellows(0.049, 0.060, 0.064, 4, 18)),
      bellowsMat,
    );
    kneeFold.add(kneeBellows);

    // Armored molded rubber knee pad mounted cleanly on front of joint
    const kneePad = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.090, 0.102, 0.026)),
      rubberMat,
    );
    kneePad.position.set(0, 0, 0.056);
    kneePad.castShadow = true;
    kneeFold.add(kneePad);
    leg.add(kneeFold);

    const shin = new THREE.Group();
    shin.position.set(0, -0.42, 0);
    leg.add(shin);

    const calfGeo = scaleGeometryUVs(
      trackGeo(makeSculptedLimb(0.058, 0.064, 0.046, 0.39, 0.32, 16)),
      0.48,
      0.48,
    );
    const calfMesh = new THREE.Mesh(calfGeo, suitMainMat);
    calfMesh.castShadow = true;
    calfMesh.receiveShadow = true;
    shin.add(calfMesh);

    // Taped trouser cuff over heavy boot shaft collar
    const trouserCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.056, 0.059, 0.036, 16)),
      suitSeamMat,
    );
    trouserCuff.position.y = -0.325;
    shin.add(trouserCuff);

    const bootShaft = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.053, 0.056, 0.095, 16)),
      bootUpperMat,
    );
    bootShaft.position.y = -0.358;
    bootShaft.castShadow = true;
    shin.add(bootShaft);

    const bootCollarLip = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.053, 0.007, 8, 16)),
      bellowsMat,
    );
    bootCollarLip.rotation.x = Math.PI / 2;
    bootCollarLip.position.y = -0.312;
    shin.add(bootCollarLip);

    // Ankle pivot at y = -0.39 relative to knee => world y = 0.90 - 0.42 - 0.39 = 0.090
    const foot = new THREE.Group();
    foot.position.set(0, -0.39, 0);
    shin.add(foot);

    // Contoured boot vamp + heel stabilizer + reinforced steel-toe cap + heavy lugged sole (bottom = -0.090)
    const bootUpper = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.096, 0.062, 0.195)),
      bootUpperMat,
    );
    bootUpper.position.set(0, -0.038, 0.044);
    bootUpper.castShadow = true;
    bootUpper.receiveShadow = true;
    foot.add(bootUpper);

    const heelCounter = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.100, 0.058, 0.072)),
      gloveReinforceMat,
    );
    heelCounter.position.set(0, -0.040, -0.030);
    heelCounter.castShadow = true;
    foot.add(heelCounter);

    const steelToeCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.049, 14, 10)),
      bootUpperMat,
    );
    steelToeCap.scale.set(1.0, 0.66, 1.24);
    steelToeCap.position.set(0, -0.046, 0.136);
    steelToeCap.castShadow = true;
    foot.add(steelToeCap);

    const toeWelt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.102, 0.012, 0.246)),
      bellowsMat,
    );
    toeWelt.position.set(0, -0.067, 0.056);
    foot.add(toeWelt);

    const bootSole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.104, 0.018, 0.254)),
      bootSoleMat,
    );
    bootSole.position.set(0, -0.081, 0.056); // bottom -0.090 exact!
    bootSole.castShadow = true;
    bootSole.receiveShadow = true;
    foot.add(bootSole);

    // Individual molded traction cleats recessed flush with y = -0.090 bottom
    for (const tz of [-0.045, 0.005, 0.055, 0.105, 0.152]) {
      const cleat = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.094, 0.006, 0.020)),
        gloveReinforceMat,
      );
      cleat.position.set(0, -0.087, tz);
      foot.add(cleat);
    }

    return { leg, shin, kneeFold, foot };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  const rig: HazmatAvatarRig = {
    root,
    suitColor: initialColor,
    pelvis,
    torso,
    hoodGroup,
    headGroup,
    visorMesh,
    respiratorGroup,
    armL: leftArm.arm,
    armR: rightArm.arm,
    forearmL: leftArm.forearm,
    forearmR: rightArm.forearm,
    handL: leftArm.hand,
    handR: rightArm.hand,
    elbowFoldL: leftArm.elbowFold,
    elbowFoldR: rightArm.elbowFold,
    legL: leftLeg.leg,
    legR: rightLeg.leg,
    shinL: leftLeg.shin,
    shinR: rightLeg.shin,
    footL: leftLeg.foot,
    footR: rightLeg.foot,
    kneeFoldL: leftLeg.kneeFold,
    kneeFoldR: rightLeg.kneeFold,
    hemSkirt,
    hoseL,
    hoseR,
    flashlightGroup,
    flashlightSpot,
    flashlightCone,
    flashlightPoint,
    suitMainMat,
    suitSeamMat,
    walkPhase: 0,
    gait: {
      walk: 0,
      run: 0,
      crouch: 0,
      strafe: 0,
      back: 0,
      downed: 0,
      interact: 0,
      stopSettle: 0,
      turnFollowHead: 0,
      turnFollowTorso: 0,
      prevSpeed: 0,
      lastStepIndex: 0,
    },
    ownedGeometries,
    ownedMaterials,
    ownedTextures,
  };

  applySuitColor(rig, initialColor);
  return rig;
}

export function applySuitColor(rig: HazmatAvatarRig, suitColor: SuitColorId): void {
  const cfg = SUIT_COLOR_CATALOG[suitColor] ?? SUIT_COLOR_CATALOG.yellow;
  rig.suitColor = suitColor;
  rig.suitMainMat.color.setHex(cfg.mainHex);
  rig.suitSeamMat.color.setHex(cfg.seamHex);
  rig.root.name = `hazmat_avatar_${suitColor}`;
  rig.visorMesh.visible = true;
  rig.respiratorGroup.visible = true;
}

/**
 * Sets the character into a relaxed, neutral presentation stance for the
 * multiplayer party showcase: shoulder-width flat boots, subtle arm abduct
 * clear of the torso with relaxed elbows, and head strictly facing forward.
 */
export function poseHazmatShowcase(rig: HazmatAvatarRig): void {
  rig.flashlightSpot.visible = false;
  rig.flashlightCone.visible = false;
  rig.flashlightPoint.visible = false;

  rig.pelvis.position.set(0, 0.9, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.hoodGroup.rotation.set(0, 0, 0);
  rig.headGroup.rotation.set(0, 0, 0);
  rig.hemSkirt.rotation.set(0, 0, 0);
  rig.hoseL.rotation.set(0, 0, 0);
  rig.hoseR.rotation.set(0, 0, 0);

  // Relaxed legs, shoulder-width stance, boot soles parallel with floor
  rig.legL.rotation.set(0, 0.05, -0.055);
  rig.legR.rotation.set(0, -0.05, 0.055);
  rig.shinL.rotation.set(0.03, 0, 0);
  rig.shinR.rotation.set(0.03, 0, 0);
  rig.kneeFoldL.rotation.set(0.015, 0, 0);
  rig.kneeFoldR.rotation.set(0.015, 0, 0);
  rig.footL.rotation.set(-0.03, 0, 0.055);
  rig.footR.rotation.set(-0.03, 0, -0.055);

  // Arms gently angled outward below shoulders (non-T-pose), small torso gap & relaxed elbows
  rig.armL.rotation.set(-0.05, 0.04, -0.24);
  rig.forearmL.rotation.set(-0.22, 0.06, 0.06);
  rig.elbowFoldL.rotation.set(-0.11, 0, 0);
  rig.handL.rotation.set(0.06, 0, -0.04);

  rig.armR.rotation.set(-0.07, -0.04, 0.24);
  rig.forearmR.rotation.set(-0.26, -0.06, -0.06);
  rig.elbowFoldR.rotation.set(-0.13, 0, 0);
  rig.handR.rotation.set(0.12, 0, 0.04);
}

function expApproach(curr: number, target: number, dt: number, rate: number): number {
  const k = 1 - Math.exp(-Math.max(0, dt) * rate);
  return curr + (target - curr) * k;
}

function deterministicStepJitter(stepIdx: number, seed: number): number {
  const x = Math.sin(stepIdx * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export function animateHazmatAvatar(
  rig: HazmatAvatarRig,
  dt: number,
  anim: RemoteAnimState,
  speed: number,
  pitch: number,
  turnRateYaw: number,
  flashlightOn: boolean,
  elapsedSec: number,
  opts?: HazmatAnimateOptions,
): void {
  const safeDt = Math.max(0.0001, Math.min(0.25, dt));
  const seed = opts?.animSeed ?? 0.37;
  const profile = computePlayerLocomotionProfile(seed);
  const g = rig.gait;

  rig.flashlightSpot.visible = flashlightOn;
  rig.flashlightCone.visible = flashlightOn;
  rig.flashlightPoint.visible = flashlightOn;

  let vFwd = 0;
  let vSide = 0;
  let aFwd = 0;
  let aSide = 0;
  if (
    opts?.velX !== undefined &&
    opts?.velZ !== undefined &&
    opts?.facingYaw !== undefined
  ) {
    const fy = opts.facingYaw;
    const fx = -Math.sin(fy);
    const fz = -Math.cos(fy);
    const rx = Math.cos(fy);
    const rz = -Math.sin(fy);
    vFwd = opts.velX * fx + opts.velZ * fz;
    vSide = opts.velX * rx + opts.velZ * rz;
    const ax = opts.accelX ?? 0;
    const az = opts.accelZ ?? 0;
    aFwd = ax * fx + az * fz;
    aSide = ax * rx + az * rz;
  } else {
    const isLocomoting = anim === 'walk' || anim === 'run' || anim === 'crouch_walk';
    vFwd = isLocomoting ? speed : 0;
  }

  const absSpeed = Math.max(speed, Math.hypot(vFwd, vSide));

  const wantDowned = anim === 'downed' ? 1 : 0;
  const wantCrouch = anim === 'crouch' || anim === 'crouch_walk' ? 1 : 0;
  const wantInteract = anim === 'interact' ? 1 : 0;
  const isMoving = absSpeed > 0.22 && !wantDowned;
  const wantRun = !wantCrouch && !wantDowned && (anim === 'run' || absSpeed > 4.6) ? 1 : 0;
  const wantStrafe =
    isMoving && Math.abs(vSide) > Math.abs(vFwd) * 0.72 && Math.abs(vSide) > 0.35 ? 1 : 0;
  const wantBack = isMoving && vFwd < -0.35 && wantStrafe < 0.5 ? 1 : 0;
  const wantWalk = isMoving && !wantRun ? 1 : 0;

  const speedDrop = g.prevSpeed - absSpeed;
  if (speedDrop > 1.2 * safeDt && absSpeed < 1.1) {
    g.stopSettle = Math.min(1, g.stopSettle + 0.55);
  } else {
    g.stopSettle = expApproach(g.stopSettle, 0, safeDt, 4.8);
  }
  g.prevSpeed = absSpeed;

  g.downed = expApproach(g.downed, wantDowned, safeDt, 8);
  g.crouch = expApproach(g.crouch, wantCrouch, safeDt, 11);
  g.interact = expApproach(g.interact, wantInteract, safeDt, 10);
  g.run = expApproach(g.run, wantRun, safeDt, 9.5);
  g.walk = expApproach(g.walk, wantWalk, safeDt, 10.5);
  g.strafe = expApproach(g.strafe, wantStrafe, safeDt, 10);
  g.back = expApproach(g.back, wantBack, safeDt, 10);

  const clampedTurn = Math.max(-4.5, Math.min(4.5, turnRateYaw));
  g.turnFollowHead = expApproach(g.turnFollowHead, clampedTurn * 0.11, safeDt, 14);
  g.turnFollowTorso = expApproach(g.turnFollowTorso, g.turnFollowHead * 0.65, safeDt, 7.5);

  if (g.downed > 0.65) {
    const pulse = Math.sin(elapsedSec * 2.8) * 0.025;
    rig.pelvis.position.set(0, 0.16, 0);
    rig.pelvis.rotation.set(-1.32, 0, 0.14);
    rig.torso.rotation.set(0.24 + pulse, 0.1, 0.06);
    rig.hoodGroup.rotation.set(0.08, 0, 0);
    rig.headGroup.rotation.set(0.55, Math.sin(elapsedSec * 0.9) * 0.22, 0.1);
    rig.armL.rotation.set(-0.65, 0.18, 0.42);
    rig.armR.rotation.set(-0.78, -0.22, -0.35);
    rig.forearmL.rotation.set(-0.48, 0, 0);
    rig.forearmR.rotation.set(-0.55, 0, 0);
    rig.elbowFoldL.rotation.x = -0.24;
    rig.elbowFoldR.rotation.x = -0.27;
    rig.legL.rotation.set(0.26, 0, 0.16);
    rig.legR.rotation.set(0.32, 0, -0.14);
    rig.shinL.rotation.set(0.28, 0, 0);
    rig.shinR.rotation.set(0.22, 0, 0);
    rig.footL.rotation.set(0.32, 0, 0);
    rig.footR.rotation.set(0.28, 0, 0);
    rig.kneeFoldL.rotation.x = 0.14;
    rig.kneeFoldR.rotation.x = 0.11;
    rig.hemSkirt.rotation.set(-0.18, 0, 0);
    rig.hoseL.rotation.set(0, 0, 0);
    rig.hoseR.rotation.set(0, 0, 0);
    return;
  }

  const camDist = opts?.cameraDist ?? 0;
  const farLod = camDist > 45;
  const midLod = camDist > 22 && camDist <= 45;

  const wMove = Math.min(1, g.walk + g.run);
  const strideLen = (0.68 + g.run * 0.42 - g.crouch * 0.14) * profile.strideBias;
  const dirSign = g.back > 0.5 ? -1 : 1;
  if (absSpeed > 0.18) {
    const omega = (Math.PI * absSpeed * profile.cadenceScale) / Math.max(0.42, strideLen);
    rig.walkPhase += Math.max(1.8, Math.min(15.5, omega)) * dirSign * safeDt;
  } else {
    rig.walkPhase += 0.0001;
  }

  const phase = rig.walkPhase + profile.phaseOffset;
  const stepIdx = Math.floor(Math.abs(rig.walkPhase) / Math.PI);
  g.lastStepIndex = stepIdx;
  const stepVar = farLod ? 0 : deterministicStepJitter(stepIdx, seed);

  if (farLod) {
    const sw = Math.sin(phase) * (0.42 * g.walk + 0.78 * g.run);
    const bob = Math.abs(Math.cos(phase)) * (0.028 * g.walk + 0.055 * g.run);
    rig.pelvis.position.set(0, 0.9 - g.crouch * 0.28 + bob, 0);
    rig.pelvis.rotation.set(0, 0, 0);
    rig.torso.rotation.set(
      profile.postureLeanBias + g.run * 0.2 + g.crouch * 0.25,
      Math.sin(phase) * -0.08 * wMove,
      0,
    );
    rig.legL.rotation.set(-sw, 0, 0);
    rig.legR.rotation.set(sw, 0, 0);
    rig.shinL.rotation.x = Math.max(0, -sw * 0.9);
    rig.shinR.rotation.x = Math.max(0, sw * 0.9);
    rig.armL.rotation.set(sw * 0.65, 0, -0.08);
    if (flashlightOn) {
      rig.armR.rotation.set(-0.55, 0, 0.08);
      rig.forearmR.rotation.set(-0.45, 0, 0);
      rig.handR.rotation.set(0.95 - Math.max(-0.5, Math.min(0.5, pitch)) * 0.8, 0, 0);
    } else {
      rig.armR.rotation.set(-sw * 0.65, 0, 0.08);
      rig.forearmR.rotation.set(-0.22, 0, 0);
      rig.handR.rotation.set(0.1, 0, 0);
    }
    rig.headGroup.rotation.set(-Math.max(-0.5, Math.min(0.5, pitch)) * 0.6, 0, 0);
    return;
  }

  const idleW = Math.max(0, 1 - wMove);
  const breath = Math.sin(elapsedSec * 1.48 + profile.phaseOffset) * (0.011 + g.run * 0.018);
  const idleHipShift = Math.sin(elapsedSec * 0.55 + profile.phaseOffset) * 0.018 * idleW;
  const idleHeadScan =
    (Math.sin(elapsedSec * 0.72 * profile.headScanRate) * 0.14 +
      Math.cos(elapsedSec * 0.31 * profile.headScanRate) * 0.07) *
    idleW;

  const walkNorm = Math.min(1.25, absSpeed / 3.4);
  const walkAmp = (0.36 + 0.18 * walkNorm) * (1 + stepVar * 0.04) * profile.strideBias * g.walk;
  const runAmp = (0.86 + stepVar * 0.035) * profile.strideBias * g.run;
  const strideAmp = (walkAmp + runAmp) * (1 - 0.35 * g.strafe);

  const cSin = Math.sin(phase);
  const cCos = Math.cos(phase);
  const doubleFreq = Math.abs(Math.cos(phase));
  const flightBounce = (0.022 * g.walk * walkNorm + 0.058 * g.run) * doubleFreq;

  const crouchDrop = g.crouch * 0.285;
  const stopDip = g.stopSettle * 0.032;
  const pelY = Math.max(0.52, 0.9 - crouchDrop - stopDip - 0.028 * g.walk + flightBounce);
  const pelSideShift = idleHipShift + cSin * (0.014 * g.walk + 0.018 * g.run);
  rig.pelvis.position.set(pelSideShift, pelY, 0);

  const strafeDir = vSide >= 0 ? 1 : -1;
  const pelYaw = -cSin * (0.075 * g.walk + 0.11 * g.run) + g.strafe * -strafeDir * 0.12;
  const pelRoll =
    cSin * (0.034 * g.walk + 0.048 * g.run) - g.turnFollowHead * 0.25 + aSide * 0.012;
  rig.pelvis.rotation.set(0.03 * g.crouch, pelYaw, pelRoll);

  const accelLean = Math.max(-0.1, Math.min(0.12, aFwd * 0.012 - g.stopSettle * 0.065));
  const torsoPitch =
    profile.postureLeanBias +
    g.walk * (0.045 * walkNorm) +
    g.run * 0.235 +
    g.crouch * 0.29 +
    g.interact * 0.16 +
    accelLean +
    breath * 0.55;
  const torsoYaw =
    cSin * (0.085 * g.walk + 0.145 * g.run) * profile.shoulderRollBias +
    g.turnFollowTorso * 0.85 +
    (g.back > 0.5 ? Math.sin(elapsedSec * 1.4) * 0.06 + 0.22 : 0);
  const torsoRoll =
    -pelRoll * 0.45 +
    g.turnFollowTorso * 0.35 -
    Math.max(-0.08, Math.min(0.08, aSide * 0.014));
  rig.torso.rotation.set(torsoPitch, torsoYaw, torsoRoll);

  const forwardSwingL = cSin * strideAmp + profile.stepAsymmetry * g.walk;
  const forwardSwingR = -cSin * strideAmp - profile.stepAsymmetry * g.walk;
  const legFlexL = -forwardSwingL - g.crouch * 0.42;
  const legFlexR = -forwardSwingR - g.crouch * 0.42;

  const strafeSpreadL =
    g.strafe > 0.05 ? -g.strafe * (Math.max(0, cSin) * 0.34 + 0.09) : -0.035;
  const strafeSpreadR =
    g.strafe > 0.05 ? g.strafe * (Math.max(0, -cSin) * 0.34 + 0.09) : 0.035;

  rig.legL.rotation.set(legFlexL, 0, strafeSpreadL);
  rig.legR.rotation.set(legFlexR, 0, strafeSpreadR);

  const kneeDriveL =
    Math.max(0, -cSin) * (0.58 * g.walk + 1.05 * g.run) +
    Math.max(0, cSin) * (0.14 * g.walk + 0.28 * g.run) +
    g.crouch * 0.84;
  const kneeDriveR =
    Math.max(0, cSin) * (0.58 * g.walk + 1.05 * g.run) +
    Math.max(0, -cSin) * (0.14 * g.walk + 0.28 * g.run) +
    g.crouch * 0.84;
  rig.shinL.rotation.set(kneeDriveL, 0, 0);
  rig.shinR.rotation.set(kneeDriveR, 0, 0);
  rig.kneeFoldL.rotation.x = kneeDriveL * 0.48;
  rig.kneeFoldR.rotation.x = kneeDriveR * 0.48;

  const heelToe = (forwardSin: number, hipRotX: number, kneeVal: number): number => {
    const moveScale = wMove * (0.85 + 0.35 * g.run);
    const heelDorsiflex = -Math.max(0, forwardSin) * 0.26 * moveScale;
    const toePush = Math.max(0, -forwardSin) * 0.44 * moveScale;
    return heelDorsiflex + toePush - (hipRotX + kneeVal) * 0.25 + g.crouch * 0.14;
  };
  rig.footL.rotation.set(heelToe(cSin, legFlexL, kneeDriveL), 0, -strafeSpreadL * 0.4);
  rig.footR.rotation.set(heelToe(-cSin, legFlexR, kneeDriveR), 0, -strafeSpreadR * 0.4);

  const armBaseL =
    cSin * (0.34 * g.walk + 0.88 * g.run) * profile.armSwingBias * (1 + stepVar * 0.04) -
    g.run * 0.16 +
    Math.sin(elapsedSec * 1.1 + profile.phaseOffset) * 0.025 * idleW;
  const armZ_L = -(0.095 + g.run * 0.055 + g.crouch * 0.04);
  const elbowL =
    -(0.16 + Math.max(0, -armBaseL) * 0.38 * g.walk + 1.15 * g.run + g.crouch * 0.28);

  rig.armL.rotation.set(armBaseL, g.run * -0.14, armZ_L);
  rig.forearmL.rotation.set(elbowL, 0, 0);
  rig.elbowFoldL.rotation.x = elbowL * 0.5;
  rig.handL.rotation.set(0.1 + g.run * -0.18, 0, -0.06);

  const aimPitch = Math.max(-0.55, Math.min(0.65, pitch));
  const swayR =
    -cSin * (0.34 * g.walk + 0.88 * g.run) * profile.armSwingBias * (1 - stepVar * 0.03);
  if (flashlightOn || g.interact > 0.25) {
    const interactBoost = g.interact * 0.42;
    const bobArm = Math.cos(phase) * (0.025 * g.walk + 0.055 * g.run) + breath * 0.6;
    const armRx = -(0.34 + aimPitch * 0.48 + interactBoost) + bobArm;
    const elbowR = -0.92 - g.run * 0.22 - interactBoost * 0.2;
    rig.armR.rotation.set(armRx, -0.06, 0.095);
    rig.forearmR.rotation.set(elbowR, 0.05, 0);
    rig.elbowFoldR.rotation.x = elbowR * 0.5;
    rig.handR.rotation.set(1.22 - aimPitch * 0.35 - interactBoost * 0.22, 0, 0.04);
  } else {
    const armRx = swayR - g.run * 0.16 + Math.cos(elapsedSec * 1.15) * 0.024 * idleW;
    const elbowR =
      -(0.16 + Math.max(0, -armRx) * 0.38 * g.walk + 1.15 * g.run + g.crouch * 0.28);
    rig.armR.rotation.set(armRx, g.run * 0.14, 0.095 + g.run * 0.055);
    rig.forearmR.rotation.set(elbowR, 0, 0);
    rig.elbowFoldR.rotation.x = elbowR * 0.5;
    rig.handR.rotation.set(0.1 + g.run * -0.18, 0, 0.06);
  }

  const headStabPitch = -(torsoPitch * 0.48) - aimPitch * 0.62 + g.stopSettle * 0.04;
  const headYaw =
    idleHeadScan +
    g.turnFollowHead * 1.25 -
    torsoYaw * 0.35 +
    (g.back > 0.5 ? 0.38 : 0);
  rig.headGroup.rotation.set(headStabPitch, headYaw, -torsoRoll * 0.45);

  rig.hoodGroup.rotation.set(-torsoPitch * 0.22, headYaw * 0.35, -torsoRoll * 0.3);
  if (!midLod) {
    const legSpreadFront = Math.max(Math.abs(legFlexL), Math.abs(legFlexR));
    rig.hemSkirt.rotation.set(
      -0.06 - legSpreadFront * 0.22 - g.crouch * 0.18,
      pelYaw * 0.35,
      (legFlexL - legFlexR) * 0.08 + aSide * 0.015,
    );
    const hoseBounce = cCos * (0.04 * g.walk + 0.095 * g.run) + breath * 0.8;
    const hoseLag = Math.max(-0.18, Math.min(0.18, -aFwd * 0.018));
    rig.hoseL.rotation.set(hoseBounce + hoseLag, 0, -0.04 - hoseBounce * 0.3);
    rig.hoseR.rotation.set(-hoseBounce + hoseLag, 0, 0.04 + hoseBounce * 0.3);
  }
}

export function disposeHazmatAvatar(rig: HazmatAvatarRig): void {
  for (const g of rig.ownedGeometries) g.dispose();
  for (const m of rig.ownedMaterials) m.dispose();
  for (const t of rig.ownedTextures) t.dispose();
}
