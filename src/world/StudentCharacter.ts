import * as THREE from 'three';
import {
  makeArticulatedHand,
  makeEyeOrb,
  makeSculptedLimb,
  makeSculptedSkull,
  makeSculptedTorso,
} from '../entities/AnatomyKit.ts';
import { bumpToNormalMap, getOrganicGrainTile, toTexture } from './TextureFactory.ts';

export type StudentPoseState =
  | 'idle'
  | 'walk'
  | 'reach_door'
  | 'drink_mug'
  | 'pause_listen'
  | 'fall_brace';

export interface StudentRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  forearmL: THREE.Group;
  handL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  footL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  footR: THREE.Group;
  mugInHand: THREE.Mesh;
}

interface TriplePbrMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedSkinMaps: TriplePbrMaps | null = null;
const fabricCache = new Map<string, TriplePbrMaps>();

function makeSkinMaps(): TriplePbrMaps | null {
  if (typeof document === 'undefined') return null;
  if (cachedSkinMaps) return cachedSkinMaps;

  const s = 512;
  const colC = document.createElement('canvas');
  colC.width = s;
  colC.height = s;
  const ctx = colC.getContext('2d')!;

  const bumpC = document.createElement('canvas');
  bumpC.width = s;
  bumpC.height = s;
  const bctx = bumpC.getContext('2d', { willReadFrequently: true })!;

  const roughC = document.createElement('canvas');
  roughC.width = s;
  roughC.height = s;
  const rctx = roughC.getContext('2d')!;

  ctx.fillStyle = '#cf9e80';
  ctx.fillRect(0, 0, s, s);
  bctx.fillStyle = 'rgb(128, 128, 128)';
  bctx.fillRect(0, 0, s, s);
  rctx.fillStyle = 'rgb(142, 142, 142)';
  rctx.fillRect(0, 0, s, s);

  const grain = getOrganicGrainTile();
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.drawImage(grain, 0, 0, s, s);
  ctx.restore();

  // Subtle realistic skin tone variation, subsurface warmth, and fine pore relief
  for (let i = 0; i < 4200; i++) {
    const x = (i * 137) % s;
    const y = (i * 251) % s;
    const warm = i % 3 === 0;
    ctx.fillStyle = warm ? 'rgba(182, 114, 88, 0.065)' : 'rgba(236, 198, 174, 0.055)';
    ctx.fillRect(x, y, 3, 2);
    const bv = i % 2 === 0 ? 136 : 119;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
    const rv = 128 + ((i * 19) % 34);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, 3, 3);
  }

  const map = toTexture(colC, true, 1, 1);
  const normalMap = bumpToNormalMap(bumpC, 0.85);
  const roughnessMap = toTexture(roughC, false, 1, 1);
  cachedSkinMaps = { map, normalMap, roughnessMap };
  return cachedSkinMaps;
}

function makeFabricMaps(baseHex: number, darkHex: number, weave = true): TriplePbrMaps | null {
  if (typeof document === 'undefined') return null;
  const cacheKey = `${baseHex}_${darkHex}_${weave ? 1 : 0}`;
  const hit = fabricCache.get(cacheKey);
  if (hit) return hit;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bctx = b.getContext('2d', { willReadFrequently: true })!;

  const rg = document.createElement('canvas');
  rg.width = s;
  rg.height = s;
  const rctx = rg.getContext('2d')!;

  const cr = (baseHex >> 16) & 0xff;
  const cg = (baseHex >> 8) & 0xff;
  const cb = baseHex & 0xff;
  const r2 = (darkHex >> 16) & 0xff;
  const g2 = (darkHex >> 8) & 0xff;
  const b2 = darkHex & 0xff;

  ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
  ctx.fillRect(0, 0, s, s);
  bctx.fillStyle = 'rgb(128, 128, 128)';
  bctx.fillRect(0, 0, s, s);
  rctx.fillStyle = 'rgb(212, 212, 212)';
  rctx.fillRect(0, 0, s, s);

  const grain = getOrganicGrainTile();
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.drawImage(grain, 0, 0, s, s);
  ctx.restore();

  if (weave) {
    ctx.strokeStyle = `rgba(${r2},${g2},${b2},0.20)`;
    ctx.lineWidth = 1;
    bctx.strokeStyle = 'rgba(156,156,156,0.5)';
    bctx.lineWidth = 1;
    for (let i = 0; i < s; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, s);
      ctx.moveTo(0, i);
      ctx.lineTo(s, i);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(i, 0);
      bctx.lineTo(i, s);
      bctx.moveTo(0, i);
      bctx.lineTo(s, i);
      bctx.stroke();
    }

    // Diagonal twill / denim & field-jacket seam folds
    ctx.strokeStyle = `rgba(${r2},${g2},${b2},0.28)`;
    ctx.lineWidth = 2.5;
    bctx.strokeStyle = 'rgba(84,84,84,0.55)';
    bctx.lineWidth = 3;
    rctx.strokeStyle = 'rgba(176,176,176,0.5)';
    rctx.lineWidth = 4;
    for (let k = 0; k < 24; k++) {
      const yy = (k * 43) % s;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(s * 0.3, yy + 9, s * 0.7, yy - 8, s, yy + 3);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(0, yy);
      bctx.bezierCurveTo(s * 0.3, yy + 9, s * 0.7, yy - 8, s, yy + 3);
      bctx.stroke();

      rctx.beginPath();
      rctx.moveTo(0, yy);
      rctx.bezierCurveTo(s * 0.3, yy + 9, s * 0.7, yy - 8, s, yy + 3);
      rctx.stroke();
    }
  }

  const map = toTexture(c, true, 2, 2);
  const normalMap = bumpToNormalMap(b, 1.55);
  normalMap.repeat.set(2, 2);
  const roughnessMap = toTexture(rg, false, 2, 2);
  const out = { map, normalMap, roughnessMap };
  fabricCache.set(cacheKey, out);
  return out;
}

export function createStudentCharacter(): StudentRig {
  const root = new THREE.Group();
  root.name = 'universityStudentCharacter';
  // Scaled subtly for authentic ~1.76 m adult student height
  root.scale.setScalar(0.955);

  const jacketMaps = makeFabricMaps(0x3a4740, 0x202824, true);
  const denimMaps = makeFabricMaps(0x283649, 0x151e2b, true);
  const skinMaps = makeSkinMaps();

  const jacketMat = new THREE.MeshStandardMaterial({
    map: jacketMaps?.map ?? null,
    normalMap: jacketMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: jacketMaps?.roughnessMap ?? null,
    color: jacketMaps ? 0xffffff : 0x3a4740,
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.42,
  });

  const teeMat = new THREE.MeshStandardMaterial({ color: 0x5c636a, roughness: 0.88, envMapIntensity: 0.35 });
  const denimMat = new THREE.MeshStandardMaterial({
    map: denimMaps?.map ?? null,
    normalMap: denimMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.52, 0.52),
    roughnessMap: denimMaps?.roughnessMap ?? null,
    color: denimMaps ? 0xffffff : 0x283649,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.38,
  });

  const skinMat = new THREE.MeshStandardMaterial({
    map: skinMaps?.map ?? null,
    normalMap: skinMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: skinMaps?.roughnessMap ?? null,
    color: skinMaps ? 0xffffff : 0xcfa083,
    roughness: 0.62,
    metalness: 0.01,
    envMapIntensity: 0.45,
  });

  const lipMat = new THREE.MeshStandardMaterial({ color: 0xb17665, roughness: 0.52, envMapIntensity: 0.4 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x241a15, roughness: 0.82, envMapIntensity: 0.42 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.52, envMapIntensity: 0.45 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb89c64, roughness: 0.26, metalness: 0.84, envMapIntensity: 0.85 });
  const sneakerMat = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.72, envMapIntensity: 0.4 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ce, roughness: 0.65, envMapIntensity: 0.35 });

  // 1. Sculpted Pelvis & Denim Waistband (center of mass at y = 0.89m)
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.89;
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: -0.09, rx: 0.148, rz: 0.112 },
        { y: 0.02, rx: 0.158, rz: 0.120, spineGroove: 0.08 },
        { y: 0.10, rx: 0.144, rz: 0.108 },
      ],
      18,
    ),
    denimMat,
  );
  pelvis.add(pelvisMesh);

  const belt = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: 0.06, rx: 0.150, rz: 0.114 },
        { y: 0.10, rx: 0.150, rz: 0.114 },
      ],
      18,
    ),
    beltMat,
  );
  pelvis.add(belt);
  const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 8), brassMat);
  buckle.rotation.x = Math.PI * 0.5;
  buckle.scale.set(1.25, 1.0, 0.8);
  buckle.position.set(0, 0.08, 0.112);
  pelvis.add(buckle);

  // 2. Spine & Field Jacket Waist with Natural Hem Folds
  const spine = new THREE.Group();
  spine.position.y = 0.09;
  pelvis.add(spine);

  const waistCoat = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: -0.02, rx: 0.162, rz: 0.122 },
        { y: 0.12, rx: 0.155, rz: 0.116, spineGroove: 0.10 },
        { y: 0.26, rx: 0.170, rz: 0.126 },
      ],
      18,
    ),
    jacketMat,
  );
  spine.add(waistCoat);

  // 3. Chest, Shoulders, Open Collar Lapels & Inner Shirt
  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const chestCoat = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: -0.02, rx: 0.168, rz: 0.124 },
        { y: 0.14, rx: 0.194, rz: 0.132, zOff: 0.008, spineGroove: 0.11 },
        { y: 0.27, rx: 0.212, rz: 0.128 },
        { y: 0.34, rx: 0.142, rz: 0.102 },
      ],
      20,
    ),
    jacketMat,
  );
  chest.add(chestCoat);

  // Jacket front center zipper bead & shirt collar opening (cylindrical trim, zero boxes)
  const zipTrack = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.50, 8), beltMat);
  zipTrack.position.set(0, 0.07, 0.128);
  chest.add(zipTrack);

  const innerShirt = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: 0.24, rx: 0.088, rz: 0.086 },
        { y: 0.35, rx: 0.078, rz: 0.078 },
      ],
      14,
    ),
    teeMat,
  );
  chest.add(innerShirt);

  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      makeSculptedTorso(
        [
          { y: 0.20, rx: 0.026, rz: 0.016 },
          { y: 0.33, rx: 0.036, rz: 0.022 },
        ],
        10,
      ),
      jacketMat,
    );
    lapel.position.set(side * 0.068, 0.02, 0.105);
    lapel.rotation.set(0.18, side * 0.22, -side * 0.24);
    chest.add(lapel);
  }

  // 4. Anatomically Proportioned Neck & Sculpted Human Head
  const neck = new THREE.Group();
  neck.position.y = 0.34;
  chest.add(neck);

  const neckMesh = new THREE.Mesh(makeSculptedLimb(0.056, 0.052, 0.062, 0.115, 0.5, 14), skinMat);
  neckMesh.position.y = 0.105;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.y = 0.10;
  neck.add(head);

  const headMesh = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.102,
      height: 0.140,
      depth: 0.118,
      browFlare: 0.012,
      cheekFlare: 0.014,
      eyeDepth: 0.020,
      eyeSpread: 0.42,
      eyeY: 0.12,
      jawWidth: 0.66,
      snoutLen: 0.05,
      asymmetricWarp: 0.002,
    }),
    skinMat,
  );
  headMesh.position.y = 0.085;
  head.add(headMesh);

  // Sculpted nasal bridge + nose tip + subtle sculpted upper/lower lips
  const nose = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: -0.024, rx: 0.014, rz: 0.016, zOff: 0.004 },
        { y: 0.0, rx: 0.010, rz: 0.012, zOff: 0.002 },
        { y: 0.024, rx: 0.007, rz: 0.008 },
      ],
      10,
    ),
    skinMat,
  );
  nose.position.set(0, 0.075, 0.108);
  nose.rotation.x = 0.24;
  head.add(nose);

  const upperLip = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0045, 6, 10, Math.PI), lipMat);
  upperLip.rotation.set(Math.PI * 0.48, 0, Math.PI);
  upperLip.position.set(0, 0.036, 0.104);
  const lowerLip = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.005, 6, 10, Math.PI), lipMat);
  lowerLip.rotation.set(Math.PI * 0.52, 0, 0);
  lowerLip.position.set(0, 0.029, 0.102);
  head.add(upperLip, lowerLip);

  // Realistic Recessed Eyes (sclera, dark-brown iris, pupil & natural curved eyelids/brows)
  for (const sx of [-0.036, 0.036]) {
    const eye = makeEyeOrb(0.013, 0x3b2c20, 0, 0, false);
    eye.position.set(sx, 0.095, 0.094);
    head.add(eye);

    const upperLid = new THREE.Mesh(new THREE.TorusGeometry(0.0145, 0.0038, 6, 10, Math.PI), skinMat);
    upperLid.position.set(sx, 0.097, 0.095);
    upperLid.rotation.x = 0.35;
    head.add(upperLid);

    const brow = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.0042, 6, 10, Math.PI * 0.72), hairMat);
    brow.position.set(sx, 0.111, 0.096);
    brow.rotation.z = Math.PI * 0.14;
    head.add(brow);

    // Sculpted Left & Right Anatomical Ears
    const ear = new THREE.Mesh(
      makeSculptedTorso(
        [
          { y: -0.024, rx: 0.007, rz: 0.013 },
          { y: 0.0, rx: 0.009, rz: 0.018 },
          { y: 0.026, rx: 0.007, rz: 0.015 },
        ],
        10,
      ),
      skinMat,
    );
    ear.position.set(sx < 0 ? -0.088 : 0.088, 0.082, -0.005);
    ear.rotation.y = sx < 0 ? -0.22 : 0.22;
    head.add(ear);
  }

  // Vertex-fitted natural brunette hair wrapping full crown, occiput & temples seamlessly without skull poke-through
  const hairShellGeo = new THREE.SphereGeometry(1, 24, 18);
  const hPos = hairShellGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    const nx = hPos.getX(i);
    const ny = hPos.getY(i);
    const nz = hPos.getZ(i);
    // Open face cutout cleanly over front forehead, eyes, nose & mouth while keeping full back & top dome
    const faceMask = Math.max(0, Math.min(1, (nz - 0.10) * 3.2)) * Math.max(0, Math.min(1, (0.62 - ny) * 3.2));
    const lowerNeckCut = Math.max(0, Math.min(1, (-0.54 - ny) * 3.5));
    const recess = Math.max(faceMask, lowerNeckCut);
    const wave = 1.0 + Math.sin(nx * 14 + ny * 9) * 0.025 + Math.cos(nz * 11 - ny * 7) * 0.02;
    const radScale = (1.0 - recess * 0.46) * wave;
    hPos.setXYZ(i, nx * 0.114 * radScale, ny * 0.150 * radScale, nz * 0.130 * radScale);
  }
  hairShellGeo.computeVertexNormals();
  const hairShell = new THREE.Mesh(hairShellGeo, hairMat);
  hairShell.position.set(0, 0.088, -0.004);
  head.add(hairShell);

  const hairNape = new THREE.Mesh(
    makeSculptedTorso(
      [
        { y: -0.056, rx: 0.068, rz: 0.055 },
        { y: 0.015, rx: 0.090, rz: 0.072 },
        { y: 0.070, rx: 0.094, rz: 0.082 },
      ],
      14,
    ),
    hairMat,
  );
  hairNape.position.set(0, 0.058, -0.048);
  head.add(hairNape);

  // Short swept front hairline locks framing upper forehead without shadowing eyes
  for (const [fx, fz, ry, rz] of [
    [-0.052, 0.074, -0.42, 0.34],
    [-0.018, 0.088, -0.18, 0.20],
    [0.018, 0.088, 0.22, -0.18],
    [0.052, 0.074, 0.44, -0.34],
  ]) {
    const lock = new THREE.Mesh(makeSculptedLimb(0.018, 0.015, 0.004, 0.036, 0.45, 8), hairMat);
    lock.position.set(fx, 0.184, fz);
    lock.rotation.set(0.16, ry, rz);
    head.add(lock);
  }
  for (const side of [-1, 1]) {
    const temple = new THREE.Mesh(makeSculptedLimb(0.014, 0.012, 0.006, 0.054, 0.5, 8), hairMat);
    temple.position.set(side * 0.092, 0.122, 0.030);
    temple.rotation.set(0.12, side * 0.25, -side * 0.14);
    head.add(temple);
  }

  // 5. Sculpted Arms, Contoured Shoulders & Anatomically Rounded 5-Fingered Human Hands
  const armL = new THREE.Group();
  armL.position.set(-0.194, 0.264, 0);
  chest.add(armL);
  const forearmL = new THREE.Group();
  forearmL.position.set(0, -0.295, 0);
  armL.add(forearmL);
  const handL = new THREE.Group();
  handL.position.set(0, -0.275, 0);
  forearmL.add(handL);

  const armR = new THREE.Group();
  armR.position.set(0.194, 0.264, 0);
  chest.add(armR);
  const forearmR = new THREE.Group();
  forearmR.position.set(0, -0.295, 0);
  armR.add(forearmR);
  const handR = new THREE.Group();
  handR.position.set(0, -0.275, 0);
  forearmR.add(handR);

  for (const [arm, fore, hand, side] of [
    [armL, forearmL, handL, -1],
    [armR, forearmR, handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), jacketMat);
    sh.scale.set(0.86, 0.82, 0.92);
    sh.userData.noSelfShadow = true;
    arm.add(sh);
    const upperMesh = new THREE.Mesh(makeSculptedLimb(0.055, 0.050, 0.043, 0.295, 0.36, 12), jacketMat);
    arm.add(upperMesh);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.039, 10, 10), jacketMat);
    elbow.userData.noSelfShadow = true;
    fore.add(elbow);
    const foreMesh = new THREE.Mesh(makeSculptedLimb(0.043, 0.040, 0.031, 0.265, 0.30, 12), jacketMat);
    fore.add(foreMesh);

    const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.027, 10, 8), skinMat);
    hand.add(wrist);

    // Sculpted palm + thumb + 4 anatomical human fingers (clawLen: 0, natural gentle curl)
    const naturalHand = makeArticulatedHand(skinMat, skinMat, {
      fingers: 4,
      palmW: 0.072,
      palmL: 0.082,
      fingerLen: 0.068,
      clawLen: 0.0,
      thumb: true,
      curl: 0.26,
      side,
    });
    naturalHand.rotation.y = side * Math.PI * 0.5;
    hand.add(naturalHand);
  }

  // Ceramic kitchen mug held naturally in right hand during Scene 4
  const mugInHand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.040, 0.036, 0.095, 14),
    new THREE.MeshStandardMaterial({ color: 0xc94a36, roughness: 0.26 }),
  );
  const mugHandle = new THREE.Mesh(
    new THREE.TorusGeometry(0.025, 0.006, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0xc94a36, roughness: 0.26 }),
  );
  mugHandle.position.set(0.038, 0, 0);
  mugInHand.add(mugHandle);
  mugInHand.position.set(0, -0.058, 0.045);
  mugInHand.rotation.x = Math.PI * 0.44;
  mugInHand.visible = false;
  handR.add(mugInHand);

  // 6. Sculpted Denim Legs & Cushioned Low-Top Sneakers Grounded at y = 0.000m
  const legL = new THREE.Group();
  legL.position.set(-0.098, 0, 0);
  pelvis.add(legL);
  const shinL = new THREE.Group();
  shinL.position.set(0, -0.41, 0);
  legL.add(shinL);
  const footL = new THREE.Group();
  footL.position.set(0, -0.405, 0);
  shinL.add(footL);

  const legR = new THREE.Group();
  legR.position.set(0.098, 0, 0);
  pelvis.add(legR);
  const shinR = new THREE.Group();
  shinR.position.set(0, -0.41, 0);
  legR.add(shinR);
  const footR = new THREE.Group();
  footR.position.set(0, -0.405, 0);
  shinR.add(footR);

  for (const [leg, shin, foot] of [
    [legL, shinL, footL],
    [legR, shinR, footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 10), denimMat);
    hipBall.userData.noSelfShadow = true;
    leg.add(hipBall);
    leg.add(new THREE.Mesh(makeSculptedLimb(0.072, 0.066, 0.055, 0.41, 0.38, 12), denimMat));

    const kneeBall = new THREE.Mesh(new THREE.SphereGeometry(0.049, 10, 10), denimMat);
    kneeBall.userData.noSelfShadow = true;
    shin.add(kneeBall);
    shin.add(new THREE.Mesh(makeSculptedLimb(0.054, 0.052, 0.041, 0.405, 0.34, 12), denimMat));

    // Sculpted canvas sneaker resting cleanly at foot-local y = -0.075 (world y = 0.89 - 0.41 - 0.405 - 0.075 = 0.000)
    const shoeUpper = new THREE.Mesh(
      makeSculptedTorso(
        [
          { y: -0.056, rx: 0.044, rz: 0.102, zOff: 0.042 },
          { y: -0.025, rx: 0.042, rz: 0.088, zOff: 0.036 },
          { y: 0.005, rx: 0.040, rz: 0.048, zOff: 0.004 },
        ],
        14,
      ),
      sneakerMat,
    );
    const shoeSole = new THREE.Mesh(
      makeSculptedTorso(
        [
          { y: -0.075, rx: 0.046, rz: 0.108, zOff: 0.042 },
          { y: -0.054, rx: 0.046, rz: 0.106, zOff: 0.042 },
        ],
        14,
      ),
      soleMat,
    );
    foot.add(shoeUpper, shoeSole);
  }

  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = !o.userData.noSelfShadow;
      o.receiveShadow = true;
    }
  });

  return {
    root,
    pelvis,
    spine,
    chest,
    neck,
    head,
    armL,
    forearmL,
    handL,
    armR,
    forearmR,
    handR,
    legL,
    shinL,
    footL,
    legR,
    shinR,
    footR,
    mugInHand,
  };
}

interface JointStateBlend {
  pelvisX: number;
  pelvisY: number;
  pelvisZRot: number;
  spineX: number;
  spineY: number;
  spineZ: number;
  chestY: number;
  headX: number;
  headY: number;
  headZ: number;
  armLX: number;
  armLZ: number;
  foreLX: number;
  armRX: number;
  armRY: number;
  armRZ: number;
  foreRX: number;
  legLX: number;
  shinLX: number;
  footLX: number;
  legRX: number;
  shinRX: number;
  footRX: number;
}

export function animateStudentCharacter(
  rig: StudentRig,
  pose: StudentPoseState,
  elapsed: number,
  walkPhase: number,
  speedRatio: number,
  headLookYaw = 0,
  headLookPitch = 0,
  dt?: number,
): void {
  const breath = Math.sin(elapsed * 1.55) * 0.013;
  rig.chest.scale.set(1 + breath, 1, 1 + breath * 0.85);

  let tgt: JointStateBlend;
  if (pose === 'fall_brace') {
    const flail = Math.sin(elapsed * 14);
    tgt = {
      pelvisX: 0,
      pelvisY: 0.84,
      pelvisZRot: flail * 0.05,
      spineX: 0.28,
      spineY: flail * 0.14,
      spineZ: flail * 0.08,
      chestY: 0,
      headX: -0.32,
      headY: 0,
      headZ: 0,
      armLX: -2.05 + flail * 0.32,
      armLZ: 0.42,
      foreLX: -0.35,
      armRX: -2.05 - flail * 0.32,
      armRY: 0,
      armRZ: -0.42,
      foreRX: -0.35,
      legLX: -0.42 + flail * 0.26,
      shinLX: 0.65,
      footLX: 0.28,
      legRX: -0.25 - flail * 0.26,
      shinRX: 0.45,
      footRX: 0.22,
    };
  } else {
    // True speed-coupled locomotion: smoothly ramps to 0 at stops so feet never kick or slide in place
    const clampedSpeed = Math.min(1.15, Math.max(0, speedRatio));
    const move = pose === 'walk' ? clampedSpeed : clampedSpeed * 0.45;
    const sw = Math.sin(walkPhase) * move;
    const swOpp = Math.sin(walkPhase + Math.PI) * move;
    const dbl = Math.cos(walkPhase * 2);

    // Biomechanical human gait: forward hip flexion, knee swing flexion (posterior arc), heel-strike ankle flexion
    const legLX = sw * 0.40;
    const legRX = swOpp * 0.40;
    const shinLX = Math.max(0, -sw) * 0.50 + Math.max(0, sw) * 0.08 + move * 0.04;
    const shinRX = Math.max(0, sw) * 0.50 + Math.max(0, -sw) * 0.08 + move * 0.04;
    const footLX = -(legLX * 0.62 + shinLX * 0.48) + Math.max(0, sw) * 0.10;
    const footRX = -(legRX * 0.62 + shinRX * 0.48) + Math.max(0, -sw) * 0.10;

    let armRX = sw * 0.28;
    let armRY = 0;
    let armRZ = -0.095; // natural outward shoulder hang away from jacket ribs
    let foreRX = -0.22 - Math.max(0, sw) * 0.15;

    if (pose === 'reach_door') {
      armRX = -0.78;
      armRY = 0.12;
      armRZ = -0.10;
      foreRX = -0.32;
    } else if (pose === 'drink_mug') {
      // Single calm raise-and-sip envelope (smooth hold rather than fast looping arm flap)
      const sipEnv = Math.sin(Math.min(Math.PI, Math.max(0, (elapsed % 8.0) * 0.48)));
      const sipCurve = sipEnv * sipEnv;
      armRX = -0.52 - sipCurve * 0.44;
      armRY = 0.22;
      armRZ = -0.13;
      foreRX = -0.68 - sipCurve * 0.46;
    } else if (pose === 'pause_listen') {
      armRX = -0.10;
      armRY = 0;
      armRZ = -0.10;
      foreRX = -0.28;
    }

    tgt = {
      pelvisX: -Math.cos(walkPhase) * 0.015 * move,
      pelvisY: 0.89 - (dbl * 0.5 - 0.5) * 0.018 * move,
      pelvisZRot: Math.cos(walkPhase) * 0.022 * move,
      spineX: move * 0.042 + (pose === 'pause_listen' ? -0.02 : 0),
      spineY: sw * 0.045,
      spineZ: Math.cos(walkPhase) * 0.015 * move,
      chestY: -sw * 0.055,
      headX: headLookPitch + Math.sin(elapsed * 0.9) * 0.008,
      headY: headLookYaw,
      headZ: Math.sin(elapsed * 0.65) * 0.012,
      armLX: swOpp * 0.28,
      armLZ: 0.095,
      foreLX: -0.22 - Math.max(0, swOpp) * 0.15,
      armRX,
      armRY,
      armRZ,
      foreRX,
      legLX,
      shinLX,
      footLX,
      legRX,
      shinRX,
      footRX,
    };
  }

  let cur = rig.root.userData.animBlend as JointStateBlend | undefined;
  if (!cur || dt === undefined || dt <= 0 || dt > 0.5) {
    cur = { ...tgt };
    rig.root.userData.animBlend = cur;
  } else {
    const a = 1 - Math.exp(-dt * 9.5);
    const l = (c: number, t: number) => c + (t - c) * a;
    cur.pelvisX = l(cur.pelvisX, tgt.pelvisX);
    cur.pelvisY = l(cur.pelvisY, tgt.pelvisY);
    cur.pelvisZRot = l(cur.pelvisZRot, tgt.pelvisZRot);
    cur.spineX = l(cur.spineX, tgt.spineX);
    cur.spineY = l(cur.spineY, tgt.spineY);
    cur.spineZ = l(cur.spineZ, tgt.spineZ);
    cur.chestY = l(cur.chestY, tgt.chestY);
    cur.headX = l(cur.headX, tgt.headX);
    cur.headY = l(cur.headY, tgt.headY);
    cur.headZ = l(cur.headZ, tgt.headZ);
    cur.armLX = l(cur.armLX, tgt.armLX);
    cur.armLZ = l(cur.armLZ, tgt.armLZ);
    cur.foreLX = l(cur.foreLX, tgt.foreLX);
    cur.armRX = l(cur.armRX, tgt.armRX);
    cur.armRY = l(cur.armRY, tgt.armRY);
    cur.armRZ = l(cur.armRZ, tgt.armRZ);
    cur.foreRX = l(cur.foreRX, tgt.foreRX);
    cur.legLX = l(cur.legLX, tgt.legLX);
    cur.shinLX = l(cur.shinLX, tgt.shinLX);
    cur.footLX = l(cur.footLX, tgt.footLX);
    cur.legRX = l(cur.legRX, tgt.legRX);
    cur.shinRX = l(cur.shinRX, tgt.shinRX);
    cur.footRX = l(cur.footRX, tgt.footRX);
  }

  rig.pelvis.position.set(cur.pelvisX, cur.pelvisY, 0);
  rig.pelvis.rotation.z = cur.pelvisZRot;
  rig.spine.rotation.set(cur.spineX, cur.spineY, cur.spineZ);
  rig.chest.rotation.y = cur.chestY;
  rig.head.rotation.set(cur.headX, cur.headY, cur.headZ);
  rig.armL.rotation.set(cur.armLX, 0, cur.armLZ);
  rig.forearmL.rotation.x = cur.foreLX;
  rig.armR.rotation.set(cur.armRX, cur.armRY, cur.armRZ);
  rig.forearmR.rotation.x = cur.foreRX;
  rig.legL.rotation.x = cur.legLX;
  rig.shinL.rotation.x = cur.shinLX;
  rig.footL.rotation.x = cur.footLX;
  rig.legR.rotation.x = cur.legRX;
  rig.shinR.rotation.x = cur.shinRX;
  rig.footR.rotation.x = cur.footRX;
}
