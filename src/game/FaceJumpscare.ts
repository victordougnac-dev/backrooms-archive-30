import * as THREE from 'three';
import type { EntityKind } from '../types.ts';

interface SpeciesAppearance {
  skinTint: number;
  rimColor: number;
  fillColor: number;
  scleraTint: number;
  eyeGlow: number;
  eyeGlowIntensity: number;
  jawScale: number;
}

const SPECIES_PRESETS: Partial<Record<EntityKind, SpeciesAppearance>> = {
  filament_strider: {
    skinTint: 0xb59c86,
    rimColor: 0xf3dcc4,
    fillColor: 0xd9bf9e,
    scleraTint: 0xd8d0c4,
    eyeGlow: 0x1c1410,
    eyeGlowIntensity: 0.12,
    jawScale: 1.18,
  },
  showroom_mannequin: {
    skinTint: 0xded6c6,
    rimColor: 0xfff0d4,
    fillColor: 0xd6cab4,
    scleraTint: 0xc2bbb0,
    eyeGlow: 0x161412,
    eyeGlowIntensity: 0.0,
    jawScale: 0.92,
  },
  pipe_maw: {
    skinTint: 0x7d7469,
    rimColor: 0xe8b48a,
    fillColor: 0xc8a484,
    scleraTint: 0xbcb6aa,
    eyeGlow: 0x201812,
    eyeGlowIntensity: 0.18,
    jawScale: 1.24,
  },
  deck_jackal: {
    skinTint: 0x5c534c,
    rimColor: 0xc8d2dc,
    fillColor: 0x8d959e,
    scleraTint: 0x0b0b0c,
    eyeGlow: 0xe6f0fa,
    eyeGlowIntensity: 1.35,
    jawScale: 1.22,
  },
  chlorine_leech: {
    skinTint: 0x8c9b8f,
    rimColor: 0xb2e3db,
    fillColor: 0x8fbeb6,
    scleraTint: 0xb7c4bc,
    eyeGlow: 0x15221e,
    eyeGlowIntensity: 0.25,
    jawScale: 1.16,
  },
  cryo_phantom: {
    skinTint: 0x9aaec2,
    rimColor: 0xb8dcff,
    fillColor: 0x92b4d4,
    scleraTint: 0x111720,
    eyeGlow: 0xcce8ff,
    eyeGlowIntensity: 1.4,
    jawScale: 1.12,
  },
  bathysphere_husk: {
    skinTint: 0x7a7766,
    rimColor: 0xd4cf9d,
    fillColor: 0xb0aa7e,
    scleraTint: 0xbab498,
    eyeGlow: 0x1a1d14,
    eyeGlowIntensity: 0.12,
    jawScale: 1.14,
  },
  specimen_27: {
    skinTint: 0x453e3d,
    rimColor: 0xd8dfd8,
    fillColor: 0x9fa8a0,
    scleraTint: 0x050506,
    eyeGlow: 0xf4f6e8,
    eyeGlowIntensity: 1.75,
    jawScale: 1.25,
  },
  architect_zero: {
    skinTint: 0x8c877f,
    rimColor: 0xffd2a6,
    fillColor: 0xc2b8a8,
    scleraTint: 0x0b0b0c,
    eyeGlow: 0xffddb0,
    eyeGlowIntensity: 1.55,
    jawScale: 1.28,
  },
  architect_sentinel: {
    skinTint: 0x4a4742,
    rimColor: 0xffb894,
    fillColor: 0xb88b76,
    scleraTint: 0x080809,
    eyeGlow: 0xffcaa4,
    eyeGlowIntensity: 1.6,
    jawScale: 1.22,
  },
};

function createSkinTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const size = 512;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const actx = albedo.getContext('2d')!;
  const bctx = bump.getContext('2d')!;
  const rctx = rough.getContext('2d')!;

  // Base desiccated pale-ash organic skin tone
  actx.fillStyle = '#a89c8a';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#929292';
  rctx.fillRect(0, 0, size, size);

  // Subtle mottled skin variation + aged discoloration patches
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 8 + rand() * 34;
    const g = actx.createRadialGradient(x, y, 0, x, y, rad);
    const dark = rand() > 0.48;
    g.addColorStop(0, dark ? 'rgba(54, 45, 38, 0.13)' : 'rgba(218, 208, 192, 0.11)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(x, y, rad, 0, Math.PI * 2);
    actx.fill();

    // Fine roughness patch variation (clammy forehead / dry cheeks)
    rctx.fillStyle = dark ? 'rgba(130,130,130,0.08)' : 'rgba(72,72,72,0.09)';
    rctx.beginPath();
    rctx.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    rctx.fill();
  }

  // Organic pores & micro-stress fissures
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 1.4;
    bctx.fillStyle = rand() > 0.5 ? 'rgba(42,42,42,0.22)' : 'rgba(205,205,205,0.16)';
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Vertical & radial gaunt tension creases
  bctx.strokeStyle = 'rgba(35,35,35,0.28)';
  actx.strokeStyle = 'rgba(48,40,34,0.14)';
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 14 + rand() * 44;
    const ang = (rand() - 0.5) * 1.1;
    bctx.lineWidth = 0.8 + rand() * 1.4;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5 + 4, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bctx.stroke();

    actx.lineWidth = 1.0;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    actx.stroke();
  }

  const map = new THREE.CanvasTexture(albedo);
  const bumpTex = new THREE.CanvasTexture(bump);
  const roughTex = new THREE.CanvasTexture(rough);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping;
  return { map, bump: bumpTex, rough: roughTex };
}

function createEyeTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  // Aged ivory sclera facing front (+Z in local sphere UV centers around u=0.5, v=0.5 or u=0.25)
  ctx.fillStyle = '#cec7b8';
  ctx.fillRect(0, 0, s, s);

  const cx = s * 0.5;
  const cy = s * 0.5;

  // Faint strained dry scleral striations around perimeter (non-gore uncanny realism)
  let seed = 91823;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.strokeStyle = 'rgba(78, 66, 58, 0.22)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
    ctx.lineTo(cx + Math.cos(a + 0.08) * 76, cy + Math.sin(a + 0.08) * 76);
    ctx.stroke();
  }

  // Dark periorbital shadow & detailed iris
  const irisGrad = ctx.createRadialGradient(cx, cy, 5, cx, cy, 34);
  irisGrad.addColorStop(0, '#070707');
  irisGrad.addColorStop(0.28, '#171614');
  irisGrad.addColorStop(0.72, '#3d3932');
  irisGrad.addColorStop(1, '#151412');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris fibers
  ctx.strokeStyle = 'rgba(130, 122, 106, 0.25)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11);
    ctx.lineTo(cx + Math.cos(a) * 31, cy + Math.sin(a) * 31);
    ctx.stroke();
  }

  // Constricted pinprick dilated black pupil
  ctx.fillStyle = '#020202';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Deforms a high-resolution cranium sphere into a gaunt, sculpted 3D humanoid face:
 * deep orbital sockets, prominent brow ridge, sharp nasal bridge, emaciated cheeks, and parted upper mouth.
 */
function buildSculptedUpperFaceGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.145, 56, 44);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Elongate head vertically & narrow width slightly for unsettling proportions
    let x = v.x * 0.84;
    let y = v.y * 1.18;
    let z = v.z * 0.94;

    if (z > 0.01) {
      const fMask = Math.min(1, z / 0.12);
      const ax = Math.abs(x);

      // Brow ridge protrusion across upper forehead
      const browDist = Math.abs(y - 0.056);
      if (browDist < 0.032 && ax < 0.088) {
        z += (1 - browDist / 0.032) * 0.022 * fMask;
      }

      // Deep sunken eye sockets (bilateral hollows at x = +-0.044, y = 0.026)
      const eyeDx = (ax - 0.043) / 0.027;
      const eyeDy = (y - 0.026) / 0.023;
      const eyeSq = eyeDx * eyeDx + eyeDy * eyeDy;
      if (eyeSq < 1.0) {
        const depth = Math.pow(1 - eyeSq, 1.35);
        z -= depth * 0.036;
      }

      // Prominent sharp zygomatic cheekbones right beneath eye sockets
      const cheekDx = (ax - 0.058) / 0.036;
      const cheekDy = (y - -0.014) / 0.024;
      const cheekSq = cheekDx * cheekDx + cheekDy * cheekDy;
      if (cheekSq < 1.0) {
        z += (1 - cheekSq) * 0.018;
      }

      // Gaunter sunken mid-cheek hollows below cheekbones
      const hollowDx = (ax - 0.055) / 0.036;
      const hollowDy = (y - -0.056) / 0.034;
      const hollowSq = hollowDx * hollowDx + hollowDy * hollowDy;
      if (hollowSq < 1.0) {
        const cDepth = (1 - hollowSq) * 0.025;
        z -= cDepth;
        x *= 1 - (1 - hollowSq) * 0.14;
      }

      // Sculpted nasal bridge & narrow nostrils
      if (ax < 0.024 && y > -0.038 && y < 0.048) {
        const nxT = 1 - ax / 0.024;
        const nyT = 1 - Math.abs(y - 0.002) / 0.046;
        const tipBoost = y < -0.014 ? 0.024 : 0.014;
        z += nxT * nyT * tipBoost;
      }

      // Carve deep upper oral cavity opening beneath upper lip margin so articulated jaw drops cleanly
      const mouthDx = ax / 0.048;
      const mouthDy = (y - -0.095) / 0.042;
      const mouthSq = mouthDx * mouthDx + mouthDy * mouthDy;
      if (mouthSq < 1.0 && y < -0.062) {
        z -= (1 - mouthSq) * 0.058;
        y += 0.014 * (1 - mouthSq);
      }

      // Subtle upper lip ridge
      if (ax < 0.048 && y >= -0.072 && y <= -0.052) {
        z += (1 - ax / 0.048) * 0.012;
      }
    }

    // Taper lower rear cranium smoothly toward neck
    if (y < -0.075 && z < 0.02) {
      x *= 0.86;
      z *= 0.88;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildSculptedJawGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.105, 36, 26);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Elongated horseshoe lower jaw curving forward into gaunt chin
    let x = v.x * 0.78;
    let y = v.y * 0.62 - 0.028;
    let z = v.z * 0.96 + 0.02;

    if (v.y > 0.015 && Math.abs(x) < 0.044 && z > 0.01) {
      // Recess top-interior mouth cavity wall behind lower teeth
      z -= 0.025;
      y -= 0.015;
    }
    if (y < -0.05 && z > 0.045) {
      // Pointed gaunt chin
      z += 0.016;
      x *= 0.82;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export class FaceJumpscareController {
  readonly root: THREE.Group;
  private faceGroup: THREE.Group;
  private jawPivot: THREE.Group;
  private leftEye: THREE.Mesh;
  private rightEye: THREE.Mesh;
  private skinMat: THREE.MeshStandardMaterial;
  private scleraMat: THREE.MeshStandardMaterial;
  private darkMouthMat: THREE.MeshBasicMaterial;
  private rimLight: THREE.SpotLight;
  private fillLight: THREE.PointLight;

  private active = false;
  private elapsed = 0;
  private readonly duration = 0.80;
  private currentDamageEventId: string | null = null;
  private activeSpecies: SpeciesAppearance = SPECIES_PRESETS.filament_strider!;
  private seedTilt = 1;

  // Temporary camera offset deltas applied post-player update (restored cleanly)
  private camShakePitch = 0;
  private camShakeYaw = 0;
  private camShakeRoll = 0;
  private camFovOffset = 0;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'FaceJumpscareRig';
    this.root.visible = false;

    const skinTex = typeof document !== 'undefined'
      ? createSkinTextures()
      : null;
    const eyeTex = typeof document !== 'undefined'
      ? createEyeTexture()
      : null;

    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xb59c86,
      map: skinTex?.map ?? null,
      bumpMap: skinTex?.bump ?? null,
      bumpScale: 0.0085,
      roughnessMap: skinTex?.rough ?? null,
      roughness: 0.56,
      metalness: 0.04,
    });

    this.scleraMat = new THREE.MeshStandardMaterial({
      color: 0xd8d0c4,
      map: eyeTex,
      roughness: 0.14,
      metalness: 0.06,
      emissive: 0x1a1410,
      emissiveIntensity: 0.12,
    });

    this.darkMouthMat = new THREE.MeshBasicMaterial({ color: 0x050404 });
    const toothMat = new THREE.MeshStandardMaterial({
      color: 0xc8bfa8,
      roughness: 0.34,
      metalness: 0.04,
    });

    this.faceGroup = new THREE.Group();
    this.root.add(this.faceGroup);

    // Sculpted upper cranium & face
    const upperFace = new THREE.Mesh(buildSculptedUpperFaceGeometry(), this.skinMat);
    upperFace.castShadow = false;
    upperFace.receiveShadow = false;
    this.faceGroup.add(upperFace);

    // Deep recessed oral cavity backing
    const cavity = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), this.darkMouthMat);
    cavity.position.set(0, -0.072, 0.056);
    cavity.scale.set(0.95, 1.15, 0.85);
    this.faceGroup.add(cavity);

    // Gaunt upper tooth row inside oral hollow (uncanny horror without blood/gore)
    for (let t = -4; t <= 4; t++) {
      const ang = t * 0.21;
      const tooth = new THREE.Mesh(new THREE.CylinderGeometry(0.0044, 0.0036, 0.016, 8), toothMat);
      tooth.position.set(Math.sin(ang) * 0.037, -0.065, 0.070 + Math.cos(ang) * 0.036);
      tooth.rotation.x = 0.08;
      this.faceGroup.add(tooth);
    }

    // Sunken anatomical eyes seated deep inside orbital cavities
    const eyeGeo = new THREE.SphereGeometry(0.0225, 22, 18);
    this.leftEye = new THREE.Mesh(eyeGeo, this.scleraMat);
    this.leftEye.position.set(-0.042, 0.026, 0.089);
    // Rotate sphere UV center (u=0.5, v=0.5 is at +X on SphereGeometry unless rotated -PI/2 around Y)
    this.leftEye.rotation.y = -Math.PI * 0.5;

    this.rightEye = new THREE.Mesh(eyeGeo, this.scleraMat);
    this.rightEye.position.set(0.042, 0.026, 0.089);
    this.rightEye.rotation.y = -Math.PI * 0.5;
    this.faceGroup.add(this.leftEye, this.rightEye);

    // Hinged articulated lower mandible / jaw with lower teeth
    this.jawPivot = new THREE.Group();
    this.jawPivot.position.set(0, -0.058, 0.015);
    const jawMesh = new THREE.Mesh(buildSculptedJawGeometry(), this.skinMat);
    jawMesh.position.set(0, -0.032, 0.034);
    this.jawPivot.add(jawMesh);
    for (let t = -3; t <= 3; t++) {
      const ang = t * 0.24;
      const tooth = new THREE.Mesh(new THREE.CylinderGeometry(0.0040, 0.0032, 0.015, 8), toothMat);
      tooth.position.set(Math.sin(ang) * 0.033, -0.020, 0.052 + Math.cos(ang) * 0.032);
      tooth.rotation.x = -0.10;
      this.jawPivot.add(tooth);
    }
    this.faceGroup.add(this.jawPivot);

    // Emaciated neck cords & hunched collar silhouette entering below frame
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.072, 0.22, 20), this.skinMat);
    neck.position.set(0, -0.19, -0.022);
    const shoulders = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.095, 0.28, 10, 18),
      new THREE.MeshStandardMaterial({ color: 0x171514, roughness: 0.92, metalness: 0.02 }),
    );
    shoulders.rotation.z = Math.PI * 0.5;
    shoulders.position.set(0, -0.31, -0.04);
    this.faceGroup.add(neck, shoulders);

    // Dedicated close-range horror illumination locked to camera space so sculptural face details read sharply in all darkness levels
    this.rimLight = new THREE.SpotLight(0xf3dcc4, 5.5, 2.2, Math.PI * 0.42, 0.55, 1.0);
    this.rimLight.position.set(0.24, -0.14, 0.10);
    this.rimLight.target = this.faceGroup;
    this.fillLight = new THREE.PointLight(0xd9bf9e, 3.4, 1.8, 1.0);
    this.fillLight.position.set(-0.18, 0.10, 0.02);
    this.root.add(this.rimLight, this.fillLight);
  }

  isActive(): boolean {
    return this.active;
  }

  getActiveDamageEventId(): string | null {
    return this.currentDamageEventId;
  }

  trigger(damageEventId: string, kind: EntityKind = 'filament_strider'): void {
    const preset = SPECIES_PRESETS[kind] ?? SPECIES_PRESETS.filament_strider!;
    this.activeSpecies = preset;
    this.currentDamageEventId = damageEventId;
    this.active = true;
    this.elapsed = 0;
    this.seedTilt = (damageEventId.length % 2 === 0 ? 1 : -1) * (0.9 + (damageEventId.charCodeAt(damageEventId.length - 1) % 5) * 0.08);

    this.skinMat.color.setHex(preset.skinTint);
    this.scleraMat.color.setHex(preset.scleraTint);
    this.scleraMat.emissive.setHex(preset.eyeGlow);
    this.scleraMat.emissiveIntensity = preset.eyeGlowIntensity;
    this.rimLight.color.setHex(preset.rimColor);
    this.fillLight.color.setHex(preset.fillColor);

    this.faceGroup.position.set(0, -0.015, -0.68);
    this.faceGroup.rotation.set(0.06, 0, 0);
    this.jawPivot.rotation.x = 0.14;
    this.root.visible = true;
  }

  clear(): void {
    this.active = false;
    this.elapsed = 0;
    this.root.visible = false;
    this.camShakePitch = 0;
    this.camShakeYaw = 0;
    this.camShakeRoll = 0;
    this.camFovOffset = 0;
  }

  update(dt: number): {
    active: boolean;
    camPitchOffset: number;
    camYawOffset: number;
    camRollOffset: number;
    fovOffset: number;
    vignetteStrength: number;
  } {
    if (!this.active) {
      return {
        active: false,
        camPitchOffset: 0,
        camYawOffset: 0,
        camRollOffset: 0,
        fovOffset: 0,
        vignetteStrength: 0,
      };
    }

    this.elapsed += dt;
    const p = this.elapsed / this.duration;
    if (p >= 1) {
      this.clear();
      return {
        active: false,
        camPitchOffset: 0,
        camYawOffset: 0,
        camRollOffset: 0,
        fovOffset: 0,
        vignetteStrength: 0,
      };
    }

    // Three-phase motion envelope:
    // [0..0.14] Violent slam close toward camera (z: -0.68 -> -0.265)
    // [0.14..0.74] Unhinged mandible drop, twitching fixation & high-frequency dread tremor
    // [0.74..1.0] Rapid recoil & clean withdrawal back into FPS view
    let zPos: number;
    let yOff: number;
    let jawOpen: number;
    let shakeEnv: number;
    let fovPunch: number;

    if (p < 0.14) {
      const k = p / 0.14;
      const easeOut = 1 - Math.pow(1 - k, 3);
      zPos = THREE.MathUtils.lerp(-0.68, -0.265, easeOut);
      yOff = THREE.MathUtils.lerp(-0.04, 0.008, easeOut);
      jawOpen = THREE.MathUtils.lerp(0.12, 0.56, easeOut) * this.activeSpecies.jawScale;
      shakeEnv = k;
      fovPunch = easeOut * 6.5;
    } else if (p < 0.74) {
      const holdP = (p - 0.14) / 0.60;
      zPos = -0.265 + Math.sin(this.elapsed * 32) * 0.009 - holdP * 0.02;
      yOff = 0.008 + Math.cos(this.elapsed * 24) * 0.008;
      jawOpen = (0.56 + Math.abs(Math.sin(this.elapsed * 26)) * 0.16) * this.activeSpecies.jawScale;
      shakeEnv = 1 - holdP * 0.55;
      fovPunch = 6.5 * (1 - holdP * 0.45);
    } else {
      const outP = (p - 0.74) / 0.26;
      const easeIn = outP * outP;
      zPos = THREE.MathUtils.lerp(-0.285, -0.78, easeIn);
      yOff = THREE.MathUtils.lerp(0.008, -0.10, easeIn);
      jawOpen = THREE.MathUtils.lerp(0.56, 0.15, easeIn);
      shakeEnv = (1 - outP) * 0.4;
      fovPunch = 3.5 * (1 - easeIn);
    }

    const headRoll = Math.sin(this.elapsed * 19) * 0.08 + 0.12 * this.seedTilt;
    const headYaw = Math.cos(this.elapsed * 23) * 0.055;
    const headPitch = -0.05 + Math.sin(this.elapsed * 27) * 0.045;

    this.faceGroup.position.set(Math.sin(this.elapsed * 38) * 0.011 * shakeEnv, yOff, zPos);
    this.faceGroup.rotation.set(headPitch, headYaw, headRoll);
    this.jawPivot.rotation.x = Math.min(0.84, jawOpen);

    // Subtle psychotic eye micro-darting centered forward toward player
    const eyeJitterX = Math.sin(this.elapsed * 43) * 0.05;
    const eyeJitterY = Math.cos(this.elapsed * 37) * 0.04;
    this.leftEye.rotation.set(eyeJitterY, -Math.PI * 0.5 + eyeJitterX, 0);
    this.rightEye.rotation.set(-eyeJitterY * 0.8, -Math.PI * 0.5 + eyeJitterX, 0);

    // Cold strobe flicker on horror lights during peak contact
    const strobe = 0.82 + Math.abs(Math.sin(this.elapsed * 47)) * 0.48;
    this.rimLight.intensity = 6.2 * strobe * Math.max(0.25, shakeEnv + 0.2);
    this.fillLight.intensity = 3.6 * strobe * Math.max(0.25, shakeEnv + 0.2);

    this.camShakePitch = Math.sin(this.elapsed * 52) * 0.045 * shakeEnv;
    this.camShakeYaw = Math.cos(this.elapsed * 44) * 0.042 * shakeEnv;
    this.camShakeRoll = Math.sin(this.elapsed * 39) * 0.065 * shakeEnv;
    this.camFovOffset = fovPunch;

    return {
      active: true,
      camPitchOffset: this.camShakePitch,
      camYawOffset: this.camShakeYaw,
      camRollOffset: this.camShakeRoll,
      fovOffset: this.camFovOffset,
      vignetteStrength: Math.min(1, shakeEnv * 1.1),
    };
  }
}
