import * as THREE from 'three';
import { createEntityRig, stepEntityRigAnimation } from '../entities/EntityModels.ts';
import type { IntroSceneId } from '../game/IntroSyncController.ts';
import type { BuiltLevelData, LevelDefinition, SolidBoxCollider, TileType } from '../types.ts';
import { buildFirstPersonFallShaft } from './FirstPersonFallShaft.ts';
import type { AnimatedProp, BuiltSceneResult, FlickerLight } from './LevelBuilder.ts';
import { buildLosAngelesCityBackdrop } from './LosAngelesCityBuilder.ts';
import { animateStudentCharacter, createStudentCharacter, type StudentPoseState } from './StudentCharacter.ts';
import {
  bumpToNormalMap,
  getBiomeMaterials,
  getContactShadowTexture,
  getOrganicGrainTile,
  overlayOrganicWear,
  toTexture,
} from './TextureFactory.ts';

export interface IntroTriggerZone {
  id: string;
  kind: 'door_unlock' | 'kitchen_action' | 'corridor_anomaly' | 'floor_collapse';
  x: number;
  z: number;
  radius: number;
}

export interface ResidentialPrologueState {
  built: BuiltSceneResult;
  breakfastDone: boolean;
  steppedOutDoor: boolean;
  hitRoadway: boolean;
  introTimer: number;
  readonly introDuration: number;
  breakfastPos: { x: number; y: number; z: number };
  interactionTriggers: IntroTriggerZone[];
  triggerBreakfast: () => void;
  skipToCorridorFall: () => void;
  skipIntro: () => void;
  setEpilogueStage: (stage: 'calm' | 'unease' | 'reveal', elapsedSec: number) => void;
  isIntroActive: () => boolean;
  getCurrentScene: () => IntroSceneId;
  getAudioWeights: () => { exterior: number; indoor: number; buzz: number };
  getExteriorFogMix: () => number;
  getFirstPersonFallState: () => {
    active: boolean;
    fallFactor: number;
    landingBrace: number;
    velocityFrac: number;
    stratumIndex: number;
  };
  updateAtIntroTime: (introTimeSec: number, dt: number, elapsedSec: number) => void;
  updateDynamic: (dt: number, elapsedSec: number, playerX: number, playerY: number, playerZ: number) => void;
  updateIntroCamera: (camera: THREE.PerspectiveCamera, baseFov: number) => { active: boolean; progress: number };
}

type IntroTexKind =
  | 'wood'
  | 'plaster'
  | 'tile'
  | 'brick'
  | 'asphalt'
  | 'rug'
  | 'screen'
  | 'carpet_hall'
  | 'cabinet'
  | 'stucco';

interface IntroPbrMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function makeIntroPbr(kind: IntroTexKind): IntroPbrMaps | null {
  if (typeof document === 'undefined') return null;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bCtx = b.getContext('2d', { willReadFrequently: true })!;

  const rg = document.createElement('canvas');
  rg.width = s;
  rg.height = s;
  const rCtx = rg.getContext('2d')!;

  bCtx.fillStyle = 'rgb(132,132,132)';
  bCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = 'rgb(192,192,192)';
  rCtx.fillRect(0, 0, s, s);

  if (kind === 'wood') {
    ctx.fillStyle = '#6c4d35';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(132,132,132)';
    rCtx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 48) {
      const shade = ((y * 13) % 24) - 12;
      ctx.fillStyle = `rgb(${112 + shade}, ${79 + Math.floor(shade * 0.7)}, ${54 + Math.floor(shade * 0.5)})`;
      ctx.fillRect(0, y + 2, s, 44);
      // Subtle wood grain streaks along plank length
      for (let g = 0; g < 10; g++) {
        const gy = y + 5 + g * 4;
        ctx.fillStyle = g % 2 === 0 ? 'rgba(48,30,18,0.14)' : 'rgba(156,118,82,0.10)';
        ctx.fillRect(0, gy, s, 1.5);
        bCtx.fillStyle = g % 2 === 0 ? 'rgb(122,122,122)' : 'rgb(144,144,144)';
        bCtx.fillRect(0, gy, s, 1.5);
      }
      // Tongue-and-groove plank seams
      ctx.fillStyle = 'rgba(26,15,9,0.68)';
      ctx.fillRect(0, y, s, 2.5);
      bCtx.fillStyle = 'rgb(48,48,48)';
      bCtx.fillRect(0, y, s, 3);
      rCtx.fillStyle = 'rgb(210,210,210)';
      rCtx.fillRect(0, y, s, 3);
      const bx = (y * 5 + 96) % s;
      ctx.fillRect(bx, y, 2.5, 48);
      bCtx.fillRect(bx, y, 3, 48);
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.14, 0, 3);
  } else if (kind === 'plaster') {
    ctx.fillStyle = '#d3cbbd';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(218,218,218)';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 3800; i++) {
      const v = 192 + ((i * 29) % 24);
      ctx.fillStyle = `rgba(${v},${v - 5},${v - 13},0.28)`;
      ctx.fillRect((i * 73) % s, (i * 137) % s, 3, 2);
      const bv = 122 + ((i * 17) % 20);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect((i * 73) % s, (i * 137) % s, 3, 2);
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.22, 3, 4);
  } else if (kind === 'stucco') {
    ctx.fillStyle = '#bca995';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(228,228,228)';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 4800; i++) {
      const v = 166 + ((i * 31) % 30);
      ctx.fillStyle = `rgba(${v},${v - 10},${v - 20},0.32)`;
      ctx.fillRect((i * 89) % s, (i * 113) % s, 3, 3);
      const bv = 104 + ((i * 23) % 48);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect((i * 89) % s, (i * 113) % s, 3, 3);
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.26, 2, 5);
  } else if (kind === 'tile') {
    ctx.fillStyle = '#d7d3cb';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = 'rgb(64,64,64)';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(226,226,226)';
    rCtx.fillRect(0, 0, s, s);
    const step = 64;
    for (let y = 0; y < s; y += step) {
      for (let x = 0; x < s; x += step) {
        const shade = ((x * 7 + y * 13) % 14) - 7;
        const grad = ctx.createLinearGradient(x, y, x + step, y + step);
        grad.addColorStop(0, `rgb(${218 + shade},${214 + shade},${206 + shade})`);
        grad.addColorStop(1, `rgb(${202 + shade},${198 + shade},${190 + shade})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + 3, y + 3, step - 6, step - 6);
        bCtx.fillStyle = 'rgb(196,196,196)';
        bCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
        rCtx.fillStyle = 'rgb(88,88,88)';
        rCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
      }
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.14, 1, 3);
  } else if (kind === 'brick') {
    ctx.fillStyle = '#8b837b';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = 'rgb(62,62,62)';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(232,232,232)';
    rCtx.fillRect(0, 0, s, s);
    for (let row = 0; row < 16; row++) {
      const off = (row % 2) * 48;
      for (let col = -1; col < 7; col++) {
        const tone = ((row * 7 + col * 11) % 24) - 12;
        ctx.fillStyle = `rgb(${108 + tone}, ${74 + Math.floor(tone * 0.7)}, ${60 + Math.floor(tone * 0.6)})`;
        ctx.fillRect(col * 96 + off + 3, row * 32 + 3, 90, 26);
        bCtx.fillStyle = `rgb(${182 + (tone % 12)},${182 + (tone % 12)},${182 + (tone % 12)})`;
        bCtx.fillRect(col * 96 + off + 3, row * 32 + 3, 90, 26);
        rCtx.fillStyle = 'rgb(194,194,194)';
        rCtx.fillRect(col * 96 + off + 3, row * 32 + 3, 90, 26);
      }
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.24, 2, 5);
  } else if (kind === 'asphalt') {
    ctx.fillStyle = '#1e222a';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(138,138,138)';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 6500; i++) {
      const v = 22 + ((i * 19) % 30);
      const ax = (i * 97) % s;
      const ay = (i * 193) % s;
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(ax, ay, 2, 2);
      const bv = 110 + ((i * 13) % 44);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(ax, ay, 2, 2);
    }
    overlayOrganicWear(ctx, rCtx, bCtx, s, 0.28, 4, 6);
  } else if (kind === 'rug') {
    ctx.fillStyle = '#333b47';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(236,236,236)';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 4200; i++) {
      const fx = (i * 61) % s;
      const fy = (i * 113) % s;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(68,78,94,0.28)' : 'rgba(34,40,48,0.28)';
      ctx.fillRect(fx, fy, 3, 2);
      const bv = i % 2 === 0 ? 152 : 112;
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(fx, fy, 2, 2);
    }
    ctx.strokeStyle = 'rgba(218,196,158,0.28)';
    ctx.lineWidth = 10;
    ctx.strokeRect(26, 26, s - 52, s - 52);
    ctx.strokeRect(52, 52, s - 104, s - 104);
  } else if (kind === 'carpet_hall') {
    ctx.fillStyle = '#403b36';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(232,232,232)';
    rCtx.fillRect(0, 0, s, s);
    const grain = getOrganicGrainTile();
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.drawImage(grain, 0, 0, s, s);
    ctx.restore();
    ctx.strokeStyle = 'rgba(130,120,104,0.22)';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 0, s - 48, s);
  } else if (kind === 'cabinet') {
    ctx.fillStyle = '#2d333b';
    ctx.fillRect(0, 0, s, s);
    rCtx.fillStyle = 'rgb(122,122,122)';
    rCtx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#1d2127';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, s / 2 - 20, s - 24);
    ctx.strokeRect(s / 2 + 8, 12, s / 2 - 20, s - 24);
    bCtx.strokeStyle = 'rgb(64,64,64)';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(12, 12, s / 2 - 20, s - 24);
    bCtx.strokeRect(s / 2 + 8, 12, s / 2 - 20, s - 24);
  } else {
    ctx.fillStyle = '#101822';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#1b2c3f';
    ctx.fillRect(28, 36, s - 56, s - 162);
    ctx.fillStyle = '#6db6f2';
    ctx.fillRect(48, 60, 224, 24);
    ctx.fillStyle = '#8fa4ba';
    for (let l = 0; l < 5; l++) ctx.fillRect(48, 116 + l * 36, 340 - (l % 3) * 64, 12);
    rCtx.fillStyle = 'rgb(36,36,36)';
    rCtx.fillRect(0, 0, s, s);
  }

  return {
    map: toTexture(c, true, 1, 1),
    normalMap: bumpToNormalMap(b, kind === 'wood' || kind === 'brick' || kind === 'tile' ? 2.1 : 1.5),
    roughnessMap: toTexture(rg, false, 1, 1),
  };
}

function scaleIntroBoxUvs(geo: THREE.BoxGeometry, sx: number, sy: number, sz: number, uvMeters = 2.8): void {
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!uvAttr || !normAttr) return;
  for (let i = 0; i < uvAttr.count; i++) {
    const nx = Math.abs(normAttr.getX(i));
    const ny = Math.abs(normAttr.getY(i));
    let uScale = sx;
    let vScale = sy;
    if (nx > 0.5) {
      uScale = sz;
      vScale = sy;
    } else if (ny > 0.5) {
      uScale = sx;
      vScale = sz;
    }
    uvAttr.setXY(i, (uvAttr.getX(i) * uScale) / uvMeters, (uvAttr.getY(i) * vScale) / uvMeters);
  }
  uvAttr.needsUpdate = true;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  solidBoxes?: SolidBoxCollider[],
  opts?: { uvMeters?: number; castShadow?: boolean; receiveShadow?: boolean },
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uvMeters = opts?.uvMeters ?? 2.8;
  if (uvMeters > 0) {
    scaleIntroBoxUvs(geo, w, h, d, uvMeters);
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  const isFlatGround = h <= 0.2 && Math.max(w, d) >= 4.0;
  m.castShadow = opts?.castShadow ?? !isFlatGround;
  m.receiveShadow = opts?.receiveShadow ?? true;
  parent.add(m);
  if (solidBoxes) {
    solidBoxes.push({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minY: y - h * 0.5,
      maxY: y + h * 0.5,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
    });
  }
  return m;
}

function addContactAO(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  opacity = 0.52,
): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function buildParkedSedan(colorHex: number, dir: 1 | -1): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.22, metalness: 0.62, envMapIntensity: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x162230, roughness: 0.08, metalness: 0.48, envMapIntensity: 1.0 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.88, envMapIntensity: 0.25 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xabb4be, roughness: 0.24, metalness: 0.86, envMapIntensity: 0.95 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xc22b26 });

  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.56, 1.82), bodyMat);
  lowerBody.position.y = 0.54;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  const cabin = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.96, 2.25, 12), bodyMat);
  cabin.rotation.z = Math.PI * 0.5;
  cabin.scale.set(0.72, 1.0, 0.88);
  cabin.position.set(-0.14 * dir, 1.02, 0);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  const windows = new THREE.Mesh(new THREE.CylinderGeometry(0.80, 0.92, 2.08, 12), glassMat);
  windows.rotation.z = Math.PI * 0.5;
  windows.scale.set(0.68, 1.0, 0.90);
  windows.position.set(-0.14 * dir, 1.01, 0);
  g.add(lowerBody, cabin, windows);

  for (const wz of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.28), headMat);
    hl.position.set(dir * 2.08, 0.58, wz);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.28), tailMat);
    tl.position.set(-dir * 2.08, 0.60, wz);
    g.add(hl, tl);
  }

  for (const wx of [-1.26, 1.26]) {
    for (const wz of [-0.84, 0.84]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.22, 16), tireMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.31, wz);
      wheel.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 12), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(wx, 0.31, wz);
      g.add(wheel, rim);
    }
  }
  addContactAO(g, 0, 0.012, 0, 4.7, 2.35, 0.68);
  return g;
}

function buildStreetTree(x: number, z: number, solidBoxes: SolidBoxCollider[]): THREE.Group {
  const grp = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.92, envMapIntensity: 0.25 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x223828, roughness: 0.85, envMapIntensity: 0.3 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 3.2, 10), trunkMat);
  trunk.position.y = 1.6;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  grp.add(trunk);
  for (const [ox, oy, oz, r] of [
    [0, 3.65, 0, 1.38],
    [-0.75, 3.25, 0.4, 1.02],
    [0.75, 3.35, -0.35, 1.06],
    [0.1, 3.3, 0.68, 0.94],
  ]) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), leafMat);
    crown.position.set(ox, oy, oz);
    crown.castShadow = true;
    crown.receiveShadow = true;
    grp.add(crown);
  }
  addContactAO(grp, 0, 0.04, 0, 2.4, 2.4, 0.45);
  grp.position.set(x, 0, z);
  solidBoxes.push({ minX: x - 0.32, maxX: x + 0.32, minY: 0, maxY: 3.0, minZ: z - 0.32, maxZ: z + 0.32 });
  return grp;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.max(0, Math.min(1, t));
}

function dampedCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  const lo = Math.min(p1, p2) - Math.abs(p2 - p1) * 0.14;
  const hi = Math.max(p1, p2) + Math.abs(p2 - p1) * 0.14;
  return Math.max(lo, Math.min(hi, val));
}

interface Keyframe {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: StudentPoseState;
  headYaw?: number;
  headPitch?: number;
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  splineCam?: boolean;
  splineBody?: boolean;
}

const INTRO_KEYFRAMES: Keyframe[] = [
  // Scene 1: Smooth Los Angeles Sunset Skyline + L.A. River Establishing Sweep -> Oakridge Street (0..15s)
  {
    t: 0.0,
    x: -11.2,
    y: 0,
    z: -9.8,
    yaw: Math.PI * 0.5,
    pose: 'walk',
    camX: 25.0,
    camY: 28.0,
    camZ: -37.0,
    lookX: -20.0,
    lookY: 10.0,
    lookZ: -120.0,
    splineCam: true,
    splineBody: true,
  },
  {
    t: 4.5,
    x: -7.8,
    y: 0,
    z: -9.7,
    yaw: Math.PI * 0.49,
    pose: 'walk',
    camX: 13.5,
    camY: 19.0,
    camZ: -27.5,
    lookX: -11.0,
    lookY: 5.8,
    lookZ: -48.0,
    splineCam: true,
    splineBody: true,
  },
  {
    t: 7.5,
    x: -5.4,
    y: 0,
    z: -9.55,
    yaw: Math.PI * 0.46,
    pose: 'walk',
    camX: 3.2,
    camY: 11.0,
    camZ: -20.5,
    lookX: -4.2,
    lookY: 3.0,
    lookZ: -13.5,
    splineCam: true,
    splineBody: true,
  },
  {
    t: 10.5,
    x: -2.4,
    y: 0,
    z: -9.55,
    yaw: Math.PI * 0.42,
    pose: 'walk',
    camX: -1.6,
    camY: 4.8,
    camZ: -16.2,
    lookX: -1.8,
    lookY: 2.0,
    lookZ: -9.8,
    splineCam: true,
    splineBody: true,
  },
  {
    t: 13.0,
    x: -0.65,
    y: 0,
    z: -8.85,
    yaw: Math.PI * 0.20,
    pose: 'walk',
    camX: -0.65,
    camY: 2.15,
    camZ: -12.1,
    lookX: -0.35,
    lookY: 1.62,
    lookZ: -7.4,
    splineCam: true,
    splineBody: true,
  },
  {
    t: 15.0,
    x: 0.0,
    y: 0,
    z: -7.55,
    yaw: 0.0,
    pose: 'walk',
    camX: 0.28,
    camY: 1.70,
    camZ: -9.45,
    lookX: 0.0,
    lookY: 1.48,
    lookZ: -6.2,
    splineCam: true,
    splineBody: true,
  },

  // Scene 2: Unlocks main door -> door opens inward -> enters lobby, mailboxes, elevator/stairs hall (15..36s)
  { t: 16.4, x: 0.08, y: 0, z: -7.15, yaw: 0.0, pose: 'reach_door', camX: 0.34, camY: 1.67, camZ: -8.85, lookX: 0.0, lookY: 1.44, lookZ: -6.1, splineCam: true },
  { t: 18.8, x: 0.12, y: 0, z: -6.28, yaw: 0.0, pose: 'walk', camX: 0.34, camY: 1.66, camZ: -8.15, lookX: 0.0, lookY: 1.46, lookZ: -5.2, splineCam: true, splineBody: true },
  { t: 21.2, x: 0.10, y: 0, z: -4.55, yaw: -0.10, pose: 'walk', headYaw: -0.22, camX: 0.38, camY: 1.66, camZ: -6.55, lookX: -0.28, lookY: 1.45, lookZ: -4.2, splineCam: true, splineBody: true },
  { t: 23.6, x: -0.46, y: 0, z: -4.05, yaw: -0.58, pose: 'walk', headYaw: -0.36, camX: 0.68, camY: 1.66, camZ: -5.25, lookX: -0.82, lookY: 1.44, lookZ: -3.95, splineCam: true },
  { t: 26.0, x: -0.92, y: 0, z: -4.00, yaw: -Math.PI * 0.45, pose: 'idle', headYaw: -0.10, camX: 0.85, camY: 1.65, camZ: -4.95, lookX: -1.35, lookY: 1.42, lookZ: -3.95 },
  { t: 30.8, x: -0.05, y: 0, z: -2.05, yaw: 0.04, pose: 'walk', headYaw: 0.32, camX: 0.46, camY: 1.66, camZ: -3.72, lookX: 0.38, lookY: 1.48, lookZ: -0.5, splineCam: true, splineBody: true },
  { t: 35.8, x: 0.12, y: 0, z: 1.25, yaw: 0.0, pose: 'walk', camX: 0.32, camY: 1.66, camZ: -0.45, lookX: 0.0, lookY: 1.44, lookZ: 2.2, splineCam: true },

  // Scene 3: Unlocks Apartment 1B, door opens inward -> enters foyer at comfortable follow distance (>=1.4m), enters Living Room (36..52s)
  { t: 37.2, x: 0.14, y: 0, z: 1.45, yaw: 0.0, pose: 'reach_door', camX: 0.30, camY: 1.65, camZ: -0.15, lookX: 0.0, lookY: 1.40, lookZ: 2.2, splineCam: true },
  { t: 40.4, x: 0.16, y: 0, z: 2.95, yaw: 0.14, pose: 'walk', headYaw: 0.18, camX: 0.20, camY: 1.65, camZ: 1.32, lookX: 0.16, lookY: 1.43, lookZ: 3.9, splineCam: true, splineBody: true },
  { t: 42.6, x: 0.48, y: 0, z: 3.72, yaw: 0.58, pose: 'walk', headYaw: 0.28, camX: 0.12, camY: 1.65, camZ: 2.72, lookX: 0.42, lookY: 1.42, lookZ: 4.3, splineCam: true },
  { t: 44.6, x: 0.62, y: 0, z: 3.88, yaw: Math.PI * 0.40, pose: 'idle', camX: -0.24, camY: 1.65, camZ: 3.05, lookX: 0.45, lookY: 1.40, lookZ: 3.95 },
  { t: 48.2, x: 0.22, y: 0, z: 5.25, yaw: -0.05, pose: 'walk', headYaw: 0.12, camX: -0.22, camY: 1.66, camZ: 3.72, lookX: 0.45, lookY: 1.44, lookZ: 7.4, splineCam: true, splineBody: true },
  { t: 52.0, x: -0.08, y: 0, z: 7.18, yaw: -0.45, pose: 'walk', headYaw: -0.28, camX: 0.85, camY: 1.66, camZ: 5.88, lookX: -1.15, lookY: 1.40, lookZ: 7.9, splineCam: true, splineBody: true },

  // Scene 4: Ordinary evening in Kitchen (mug/sip) & cozy Living Room settle (52..80s)
  { t: 56.4, x: -2.45, y: 0, z: 7.65, yaw: -Math.PI * 0.45, pose: 'walk', camX: -0.62, camY: 1.65, camZ: 6.95, lookX: -3.95, lookY: 1.38, lookZ: 8.05, splineCam: true, splineBody: true },
  { t: 60.4, x: -4.92, y: 0, z: 8.08, yaw: -Math.PI * 0.48, pose: 'walk', camX: -2.65, camY: 1.65, camZ: 7.05, lookX: -5.35, lookY: 1.40, lookZ: 8.15, splineCam: true },
  { t: 64.5, x: -5.08, y: 0, z: 8.14, yaw: -Math.PI * 0.45, pose: 'drink_mug', camX: -3.05, camY: 1.62, camZ: 7.12, lookX: -5.18, lookY: 1.44, lookZ: 8.18 },
  { t: 69.5, x: -4.55, y: 0, z: 8.28, yaw: Math.PI * 0.46, pose: 'walk', camX: -2.75, camY: 1.65, camZ: 7.08, lookX: -3.65, lookY: 1.40, lookZ: 8.55, splineCam: true, splineBody: true },
  { t: 75.2, x: -0.45, y: 0, z: 7.85, yaw: Math.PI * 0.36, pose: 'walk', camX: -1.65, camY: 1.65, camZ: 6.85, lookX: 0.35, lookY: 1.42, lookZ: 8.75, splineCam: true, splineBody: true },
  { t: 79.8, x: 1.18, y: 0, z: 8.48, yaw: Math.PI * 0.25, pose: 'idle', camX: 2.38, camY: 1.63, camZ: 7.05, lookX: 0.98, lookY: 1.45, lookZ: 9.45 },

  // Scene 5: First strange flicker & distant hallway thud -> pauses calmly & turns toward dark corridor (80..98s)
  { t: 85.0, x: 1.18, y: 0, z: 8.48, yaw: 0.10, pose: 'pause_listen', headYaw: -0.22, camX: 2.18, camY: 1.64, camZ: 7.12, lookX: 0.55, lookY: 1.50, lookZ: 10.6, splineCam: true },
  { t: 91.5, x: 0.96, y: 0, z: 8.95, yaw: -0.25, pose: 'pause_listen', headYaw: 0.08, camX: 1.58, camY: 1.65, camZ: 7.42, lookX: 0.15, lookY: 1.48, lookZ: 12.2, splineCam: true },
  { t: 98.0, x: 0.60, y: 0, z: 9.70, yaw: -0.20, pose: 'pause_listen', headYaw: 0.0, camX: 1.12, camY: 1.65, camZ: 8.15, lookX: 0.0, lookY: 1.48, lookZ: 14.5, splineCam: true },

  // Scene 6: Hallway light turns ON, bathroom door cracks ajar, corridor subtly stretches (98..120.2s)
  { t: 104.5, x: 0.28, y: 0, z: 10.52, yaw: -0.14, pose: 'walk', camX: 0.64, camY: 1.65, camZ: 8.95, lookX: 0.0, lookY: 1.46, lookZ: 16.0, splineCam: true, splineBody: true },
  { t: 111.5, x: 0.06, y: 0, z: 11.25, yaw: 0.0, pose: 'pause_listen', headYaw: 0.12, camX: 0.34, camY: 1.65, camZ: 9.72, lookX: 0.0, lookY: 1.45, lookZ: 19.5, splineCam: true },
  { t: 115.5, x: 0.0, y: 0, z: 12.15, yaw: 0.0, pose: 'walk', camX: 0.28, camY: 1.64, camZ: 10.68, lookX: 0.0, lookY: 1.45, lookZ: 21.2, splineCam: true, splineBody: true },
  { t: 120.2, x: 0.0, y: 0, z: 14.35, yaw: 0.0, pose: 'walk', camX: 0.34, camY: 1.63, camZ: 12.95, lookX: 0.0, lookY: 1.44, lookZ: 21.8, splineCam: false, splineBody: true },

  // Scene 7: Seamless right-shoulder arc into Eye Plane (120.2..122.0) -> 1st-person boards -> 7-stratum plunge (122..130s)
  { t: 122.0, x: 0.0, y: 0, z: 16.4, yaw: 0.0, pose: 'walk', camX: 0.0, camY: 1.65, camZ: 16.4, lookX: 0.0, lookY: 1.42, lookZ: 21.8 },
  { t: 124.2, x: 0.0, y: 0, z: 18.45, yaw: 0.0, pose: 'fall_brace', camX: 0.0, camY: 1.62, camZ: 18.45, lookX: 0.0, lookY: 0.55, lookZ: 19.3 },
  { t: 130.0, x: 0.0, y: -44.6, z: 18.5, yaw: 0.0, pose: 'fall_brace', camX: 0.0, camY: -44.6, camZ: 18.5, lookX: 0.0, lookY: -50.0, lookZ: 18.5 },
];

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function sampleKeyframe(t: number): Keyframe {
  if (t <= INTRO_KEYFRAMES[0].t) return INTRO_KEYFRAMES[0];
  const last = INTRO_KEYFRAMES[INTRO_KEYFRAMES.length - 1];
  if (t >= last.t) return last;

  for (let i = 0; i < INTRO_KEYFRAMES.length - 1; i++) {
    const a = INTRO_KEYFRAMES[i];
    const b = INTRO_KEYFRAMES[i + 1];
    if (t >= a.t && t <= b.t) {
      const segDur = Math.max(0.01, b.t - a.t);
      const u = (t - a.t) / segDur;
      const f = smoothstep(u);

      const prev = INTRO_KEYFRAMES[Math.max(0, i - 1)];
      const next = INTRO_KEYFRAMES[Math.min(INTRO_KEYFRAMES.length - 1, i + 2)];

      const useBodySpline = Boolean(a.splineBody);
      const x = useBodySpline ? dampedCatmullRom(prev.x, a.x, b.x, next.x, u) : lerp(a.x, b.x, f);
      const z = useBodySpline ? dampedCatmullRom(prev.z, a.z, b.z, next.z, u) : lerp(a.z, b.z, f);
      const y = lerp(a.y, b.y, f);

      const useCamSpline = Boolean(a.splineCam);
      const camX = useCamSpline ? dampedCatmullRom(prev.camX, a.camX, b.camX, next.camX, u) : lerp(a.camX, b.camX, f);
      const camY = useCamSpline ? dampedCatmullRom(prev.camY, a.camY, b.camY, next.camY, u) : lerp(a.camY, b.camY, f);
      const camZ = useCamSpline ? dampedCatmullRom(prev.camZ, a.camZ, b.camZ, next.camZ, u) : lerp(a.camZ, b.camZ, f);
      const lookX = useCamSpline ? dampedCatmullRom(prev.lookX, a.lookX, b.lookX, next.lookX, u) : lerp(a.lookX, b.lookX, f);
      const lookY = useCamSpline ? dampedCatmullRom(prev.lookY, a.lookY, b.lookY, next.lookY, u) : lerp(a.lookY, b.lookY, f);
      const lookZ = useCamSpline ? dampedCatmullRom(prev.lookZ, a.lookZ, b.lookZ, next.lookZ, u) : lerp(a.lookZ, b.lookZ, f);

      // Estimate true horizontal displacement speed (zero when standing at idle/drink/listen segments)
      const segDist = Math.hypot(b.x - a.x, b.z - a.z);
      const movingPose: StudentPoseState =
        a.pose === 'walk' && b.pose === 'walk'
          ? 'walk'
          : segDist > 0.35 && u > 0.12 && u < 0.88
            ? 'walk'
            : u < 0.5
              ? a.pose
              : b.pose;

      return {
        t,
        x,
        y,
        z,
        yaw: lerpAngle(a.yaw, b.yaw, f),
        pose: movingPose,
        headYaw: lerp(a.headYaw ?? 0, b.headYaw ?? 0, f),
        headPitch: lerp(a.headPitch ?? 0, b.headPitch ?? 0, f),
        camX,
        camY,
        camZ,
        lookX,
        lookY,
        lookZ,
      };
    }
  }
  return last;
}

export function buildResidentialIntroScene(definition: LevelDefinition): ResidentialPrologueState {
  // Unified grid `gs = 24, cs = 2.0, half = 24.0` (`-24 .. +24`) covering Street, Lobby, Stairs, and 5-Room Apartment
  const gs = 24;
  const cs = 2.0;
  const half = 24.0;
  const grid: TileType[][] = Array.from({ length: gs }, () => Array<TileType>(gs).fill(1));
  const floorH: number[][] = Array.from({ length: gs }, () => Array<number>(gs).fill(0));
  const ceilH: number[][] = Array.from({ length: gs }, () => Array<number>(gs).fill(2.9));

  const carveRect = (x0: number, x1: number, z0: number, z1: number, fh = 0, ch = 2.9) => {
    const gx0 = Math.max(0, Math.floor((x0 + half) / cs));
    const gx1 = Math.min(gs - 1, Math.floor((x1 + half) / cs));
    const gz0 = Math.max(0, Math.floor((z0 + half) / cs));
    const gz1 = Math.min(gs - 1, Math.floor((z1 + half) / cs));
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        grid[gz][gx] = 0;
        floorH[gz][gx] = fh;
        ceilH[gz][gx] = ch;
      }
    }
  };

  // Carve logical walkable zones matching CAD footprint cleanly
  carveRect(-20.0, 20.0, -21.0, -7.8, 0, 0); // Oakridge Blvd street & sidewalk
  carveRect(-2.0, 8.6, -7.8, -1.8, 0, 2.95); // Stoop, Lobby, Mailboxes, Elevator & Stairwell
  carveRect(-2.0, 1.6, -1.8, 2.2, 0, 2.95); // Ground Floor Apartment Corridor (1A, 1B)
  carveRect(-1.8, 1.8, 2.2, 5.4, 0, 2.85); // Apt 1B Entrance Foyer
  carveRect(-6.8, 6.8, 5.4, 11.4, 0, 2.85); // Kitchen + Living Room open connected zone
  carveRect(-6.8, 6.8, 11.4, 15.8, 0, 2.85); // Bedroom + Connecting Hall + Bathroom

  const root = new THREE.Group();
  root.name = 'prologueResidentialScene';
  const solidBoxes: SolidBoxCollider[] = [];
  const flickerLights: FlickerLight[] = [];
  const animatedProps: AnimatedProp[] = [];

  const sampleFloorHeight = (wx: number, wz: number): number => {
    // Interior residential stairs on East foyer (`X: 5.0..8.4`, `Z: -5.8..-1.8` rising 0 -> 2.8m)
    if (wx >= 4.9 && wx <= 8.5 && wz >= -5.9 && wz <= -1.6) {
      if (wz <= -5.8) return 0;
      if (wz >= -1.8) return 2.8;
      return 2.8 * ((wz + 5.8) / 4.0);
    }
    return 0;
  };
  const sampleCeilHeight = (_wx: number, wz: number): number => (wz < -7.8 ? 0 : 2.9);

  // Materials (512px PBR albedo + tangent-space normalMap + calibrated roughnessMap + world-space UV scaling)
  const woodPbr = makeIntroPbr('wood');
  const plasterPbr = makeIntroPbr('plaster');
  const tilePbr = makeIntroPbr('tile');
  const brickPbr = makeIntroPbr('brick');
  const stuccoPbr = makeIntroPbr('stucco');
  const asphaltPbr = makeIntroPbr('asphalt');
  const rugPbr = makeIntroPbr('rug');
  const runnerPbr = makeIntroPbr('carpet_hall');
  const cabinetPbr = makeIntroPbr('cabinet');
  const screenPbr = makeIntroPbr('screen');

  const pbrOpts = (pbr: IntroPbrMaps | null, nScale = 0.72) =>
    pbr
      ? {
          map: pbr.map,
          normalMap: pbr.normalMap,
          normalScale: new THREE.Vector2(nScale, nScale),
          roughnessMap: pbr.roughnessMap,
        }
      : {};

  const hardwoodMat = new THREE.MeshStandardMaterial({ ...pbrOpts(woodPbr, 0.85), color: 0xffffff, roughness: 0.48, envMapIntensity: 0.55 });
  if (!hardwoodMat.map) hardwoodMat.color.setHex(0x6c4d35);
  const plasterMat = new THREE.MeshStandardMaterial({ ...pbrOpts(plasterPbr, 0.55), color: 0xffffff, roughness: 0.88, envMapIntensity: 0.35 });
  if (!plasterMat.map) plasterMat.color.setHex(0xd3cbbd);
  const hallPaintMat = new THREE.MeshStandardMaterial({ ...pbrOpts(plasterPbr, 0.55), color: 0xd0c9ba, roughness: 0.86, envMapIntensity: 0.35 });
  const tileMat = new THREE.MeshStandardMaterial({ ...pbrOpts(tilePbr, 0.82), color: 0xffffff, roughness: 0.36, metalness: 0.04, envMapIntensity: 0.72 });
  if (!tileMat.map) tileMat.color.setHex(0xd7d3cb);
  const lobbyStoneMat = new THREE.MeshStandardMaterial({ ...pbrOpts(tilePbr, 0.78), color: 0xa1a7b0, roughness: 0.42, metalness: 0.06, envMapIntensity: 0.68 });
  const brickMat = new THREE.MeshStandardMaterial({ ...pbrOpts(brickPbr, 0.92), color: 0xffffff, roughness: 0.86, envMapIntensity: 0.32 });
  if (!brickMat.map) brickMat.color.setHex(0x5c4138);
  const stuccoMat = new THREE.MeshStandardMaterial({ ...pbrOpts(stuccoPbr, 0.78), color: 0xffffff, roughness: 0.90, envMapIntensity: 0.32 });
  if (!stuccoMat.map) stuccoMat.color.setHex(0xbca995);
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0x804c3e, roughness: 0.82, envMapIntensity: 0.32 });
  const asphaltMat = new THREE.MeshStandardMaterial({ ...pbrOpts(asphaltPbr, 0.88), color: 0xffffff, roughness: 0.56, metalness: 0.10, envMapIntensity: 0.48 });
  if (!asphaltMat.map) asphaltMat.color.setHex(0x20242c);
  const sidewalkMat = new THREE.MeshStandardMaterial({ ...pbrOpts(tilePbr, 0.65), color: 0x6a6e76, roughness: 0.64, envMapIntensity: 0.42 });
  const rugMat = new THREE.MeshStandardMaterial({ ...pbrOpts(rugPbr, 0.72), color: 0xffffff, roughness: 0.92, envMapIntensity: 0.28 });
  if (!rugMat.map) rugMat.color.setHex(0x333b47);
  const runnerMat = new THREE.MeshStandardMaterial({ ...pbrOpts(runnerPbr, 0.75), color: 0xffffff, roughness: 0.92, envMapIntensity: 0.28 });
  if (!runnerMat.map) runnerMat.color.setHex(0x403b36);
  const cabinetMat = new THREE.MeshStandardMaterial({ ...pbrOpts(cabinetPbr, 0.68), color: 0xffffff, roughness: 0.46, envMapIntensity: 0.55 });
  if (!cabinetMat.map) cabinetMat.color.setHex(0x2d333b);
  const oakMat = new THREE.MeshStandardMaterial({ ...pbrOpts(woodPbr, 0.70), color: 0x825e40, roughness: 0.50, envMapIntensity: 0.5 });
  const walnutMat = new THREE.MeshStandardMaterial({ ...pbrOpts(woodPbr, 0.55), color: 0x453123, roughness: 0.46, envMapIntensity: 0.52 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.52, envMapIntensity: 0.45 });
  const ceilMat = new THREE.MeshStandardMaterial({ ...pbrOpts(plasterPbr, 0.35), color: 0xe8e4dc, roughness: 0.92, envMapIntensity: 0.34 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.32, metalness: 0.80, envMapIntensity: 0.8 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc2c8cf, roughness: 0.16, metalness: 0.92, envMapIntensity: 0.95 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a356, roughness: 0.26, metalness: 0.88, envMapIntensity: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9ac4e6, transparent: true, opacity: 0.24, roughness: 0.06, metalness: 0.18, envMapIntensity: 1.0 });
  const screenMat = new THREE.MeshStandardMaterial({
    ...(screenPbr ? { map: screenPbr.map, emissiveMap: screenPbr.map, emissive: 0x9ec8f2, emissiveIntensity: 0.65, roughness: 0.14 } : { color: 0x1b2c3f, emissive: 0x1b2c3f }),
  });
  const sofaMat = new THREE.MeshStandardMaterial({ ...pbrOpts(rugPbr, 0.45), color: 0x3a4350, roughness: 0.90, envMapIntensity: 0.3 });
  const counterTopMat = new THREE.MeshStandardMaterial({ ...pbrOpts(plasterPbr, 0.25), color: 0xe2dfd6, roughness: 0.24, metalness: 0.05, envMapIntensity: 0.78 });
  const beddingMat = new THREE.MeshStandardMaterial({ color: 0x34475b, roughness: 0.88, envMapIntensity: 0.28 });
  const pillowMat = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.82, envMapIntensity: 0.32 });
  const towelMat = new THREE.MeshStandardMaterial({ color: 0x8e969e, roughness: 0.92, envMapIntensity: 0.28 });
  const curtainMat = new THREE.MeshStandardMaterial({ color: 0x4b4e56, roughness: 0.90, envMapIntensity: 0.26 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x2a452d, roughness: 0.90, envMapIntensity: 0.28 });

  // ===== 1. LOS ANGELES EVENING SKYLINE, RIVER, BRIDGES & FOOTHILLS =====
  const laCity = buildLosAngelesCityBackdrop();
  root.add(laCity.group);

  // Foreground Oakridge Ave Asphalt, Dashed Markings, Curbs & Sidewalks
  addBox(root, 72.0, 0.12, 13.0, 0, -0.08, -20.0, asphaltMat, undefined, { uvMeters: 4.5, castShadow: false }); // Road Z: -26.5..-13.5
  addBox(root, 72.0, 0.16, 5.8, 0, -0.05, -10.7, sidewalkMat, undefined, { uvMeters: 3.2, castShadow: false }); // Front sidewalk Z: -13.6..-7.8
  addBox(root, 72.0, 0.18, 0.24, 0, -0.04, -13.6, trimMat, undefined, { uvMeters: 2.0 }); // Curb
  for (let mx = -30; mx <= 30; mx += 4.5) {
    addBox(root, 2.2, 0.015, 0.14, mx, -0.01, -19.8, brassMat, undefined, { castShadow: false }); // dashed amber center divider
  }

  const carA = buildParkedSedan(0x344252, 1);
  carA.position.set(-9.5, 0, -14.9);
  solidBoxes.push({ minX: -11.6, maxX: -7.4, minY: 0, maxY: 1.5, minZ: -15.8, maxZ: -14.0 });
  const carB = buildParkedSedan(0x593034, -1);
  carB.position.set(10.5, 0, -14.9);
  solidBoxes.push({ minX: 8.4, maxX: 12.6, minY: 0, maxY: 1.5, minZ: -15.8, maxZ: -14.0 });
  root.add(carA, carB);

  for (const [tx, tz] of [[-14.5, -12.4], [-5.4, -12.4], [6.6, -12.4], [14.5, -12.4]] as Array<[number, number]>) {
    root.add(buildStreetTree(tx, tz, solidBoxes));
  }

  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd794 });
  for (const lx of [-13.5, -3.6, 5.8, 15.5]) {
    addBox(root, 0.12, 4.6, 0.12, lx, 2.3, -12.8, metalMat, solidBoxes);
    addBox(root, 0.10, 0.08, 0.9, lx, 4.55, -13.2, metalMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), bulbMat);
    bulb.position.set(lx, 4.46, -13.55);
    root.add(bulb);
    if (lx === -3.6 || lx === 5.8) {
      const sl = new THREE.PointLight(0xffcf91, 4.4, 16, 1.55);
      sl.position.set(lx, 4.2, -13.4);
      root.add(sl);
    }
  }

  // Opposite Oakridge Blvd apartments across the street (`Z = -31`), framed cleanly behind trees/palms
  const warmWin = new THREE.MeshBasicMaterial({ color: 0xffd89c });
  const dimWin = new THREE.MeshBasicMaterial({ color: 0x3b485a });
  for (let bx = -22; bx <= 22; bx += 11) {
    addBox(root, 9.2, 10.6, 7.2, bx, 5.3, -31.0, Math.abs(bx) % 22 === 0 ? brickMat : stuccoMat);
    addBox(root, 9.8, 0.55, 7.8, bx, 10.8, -31.0, terracottaMat);
    for (let r = 0; r < 3; r++) {
      for (const cx of [-2.4, 0.0, 2.4]) {
        addBox(root, 1.25, 1.55, 0.08, bx + cx, 2.8 + r * 2.9, -27.36, (r + bx + cx) % 2 === 0 ? warmWin : dimWin);
      }
    }
  }

  // ===== 2. OAKRIDGE RESIDENCE COMPLETE 3-STORY EXTERIOR + NON-OVERLAPPING PORTICO =====
  // Front wings terminate cleanly at X = ±2.18 so Entrance Wall at Z = -6.2 never overlaps solid colliders!
  addBox(root, 9.8, 9.4, 1.65, -7.1, 4.7, -6.95, brickMat, solidBoxes); // West wing (`X: -12.0..-2.2`)
  addBox(root, 9.8, 9.4, 1.65, 7.1, 4.7, -6.95, brickMat, solidBoxes); // East wing (`X: +2.2..+12.0`)
  addBox(root, 4.4, 6.2, 1.65, 0.0, 6.3, -6.95, stuccoMat); // 2F/3F bridge over main entrance canopy

  // Full 3-story side, rear, upper courtyard & rooftop parapet closure (`X: -12..+12, Z: -7.8..+16.6, H=9.4m`)
  // Ground floor side wings extend along X=±12 from Z=-6.2..+16.6 outside interior rooms (zero interference with interior Apt 1B walls!)
  addBox(root, 0.5, 9.4, 24.4, -12.0, 4.7, 4.4, stuccoMat); // West outer 3-story shell wall
  addBox(root, 0.5, 9.4, 24.4, 12.0, 4.7, 4.4, stuccoMat); // East outer 3-story shell wall
  addBox(root, 24.5, 9.4, 0.5, 0.0, 4.7, 16.6, stuccoMat); // Rear 3-story facade behind Apartment 1B
  addBox(root, 24.6, 0.45, 24.8, 0.0, 9.6, 4.4, terracottaMat); // Rooftop deck & cornice
  addBox(root, 25.0, 0.65, 0.6, 0.0, 9.95, -7.9, trimMat); // Parapet trim front
  addBox(root, 3.2, 1.2, 2.4, -4.5, 10.4, 2.5, chromeMat); // Rooftop HVAC unit A
  addBox(root, 2.6, 1.0, 2.0, 5.2, 10.3, 6.0, chromeMat); // Rooftop HVAC unit B

  // Exterior planters flanking front portico steps
  for (const sx of [-3.2, 3.2]) {
    addBox(root, 1.8, 0.45, 1.1, sx, 0.22, -8.3, trimMat, solidBoxes);
    addBox(root, 1.5, 0.62, 0.8, sx, 0.68, -8.3, shrubMat);
  }

  // Warm upstairs residential windows (2F & 3F) on Oakridge Residence
  for (const wx of [-9.5, -5.2, 0.0, 5.2, 9.5]) {
    for (const wy of [4.6, 7.4]) {
      if (wx === 0.0 && wy < 4.5) continue;
      addBox(root, 1.45, 1.58, 0.1, wx, wy, -7.80, (wx + wy) % 3 === 0 ? dimWin : warmWin);
      addBox(root, 1.62, 0.14, 0.20, wx, wy - 0.85, -7.82, trimMat); // stone sill
    }
  }

  // Entrance Stoop Canopy, House "418" Plaque, Keypad & Warm Sconce
  addBox(root, 3.8, 0.12, 1.6, 0.0, 2.85, -7.1, metalMat);
  addBox(root, 0.6, 0.20, 0.05, 0.0, 2.65, -7.85, brassMat);
  addBox(root, 0.14, 0.28, 0.05, 1.05, 1.32, -6.22, chromeMat);
  addBox(root, 0.26, 0.18, 0.14, -1.05, 2.25, -7.75, warmWin);

  // Main Entrance Wall (`Z = -6.2`), framed cleanly around `X: -0.75 .. +0.75` doorway
  addBox(root, 1.45, 3.0, 0.24, -1.48, 1.5, -6.2, plasterMat, solidBoxes);
  addBox(root, 1.45, 3.0, 0.24, 1.48, 1.5, -6.2, plasterMat, solidBoxes);
  addBox(root, 1.6, 0.72, 0.24, 0.0, 2.64, -6.2, plasterMat);
  addBox(root, 0.08, 2.28, 0.28, -0.76, 1.14, -6.2, metalMat);
  addBox(root, 0.08, 2.28, 0.28, 0.76, 1.14, -6.2, metalMat);

  // Hinged Main Entrance Door + Dynamic Collider
  const mainDoorCollider: SolidBoxCollider = { minX: -0.72, maxX: 0.72, minY: 0.0, maxY: 2.24, minZ: -6.26, maxZ: -6.14 };
  solidBoxes.push(mainDoorCollider);
  const mainDoorPivot = new THREE.Group();
  mainDoorPivot.name = 'mainDoorPivot';
  mainDoorPivot.position.set(-0.74, 0.0, -6.2);
  const mainDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.46, 2.24, 0.07), walnutMat);
  mainDoorFrame.position.set(0.73, 1.12, 0);
  const mainDoorGlass = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.55, 0.04), glassMat);
  mainDoorGlass.position.set(0.73, 1.24, 0);
  const mainHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.14), chromeMat);
  mainHandle.position.set(1.32, 1.04, 0);
  const mainLock = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.09, 10), brassMat);
  mainLock.rotation.x = Math.PI / 2;
  mainLock.position.set(1.32, 0.90, 0);
  mainDoorPivot.add(mainDoorFrame, mainDoorGlass, mainHandle, mainLock);
  root.add(mainDoorPivot);

  // ===== 3. BUILDING LOBBY, MAILBOXES, ELEVATOR, STAIRCASE & APARTMENT HALL =====
  addBox(root, 11.2, 0.2, 8.6, 3.3, -0.1, -2.0, lobbyStoneMat); // Lobby stone floor
  addBox(root, 7.2, 0.2, 8.8, 1.3, 3.05, -2.0, ceilMat); // Lobby West ceiling (`X: -2.3..+4.9`)
  addBox(root, 4.2, 0.2, 8.8, 6.9, 5.45, -2.0, ceilMat); // Raised 2F Stairwell ceiling (`X: +4.8..+9.0`)
  addBox(root, 0.24, 2.5, 8.6, 4.9, 4.2, -2.0, hallPaintMat); // Stairwell upper left fascia
  addBox(root, 0.26, 5.5, 8.6, -2.15, 2.75, -2.0, hallPaintMat); // West hall upper closure
  addBox(root, 0.26, 3.1, 8.6, -2.15, 1.55, -2.0, hallPaintMat, solidBoxes); // West hall collider
  addBox(root, 0.26, 5.5, 4.8, 8.75, 2.75, -4.0, hallPaintMat, solidBoxes); // East stair wall full 2F height
  addBox(root, 3.0, 3.1, 0.26, 3.4, 1.55, -1.65, hallPaintMat, solidBoxes); // elevator bay wall & collider
  addBox(root, 4.0, 5.5, 0.26, 6.8, 2.75, -1.25, hallPaintMat, solidBoxes); // stairwell rear landing wall
  addBox(root, 1.35, 2.15, 0.08, 6.8, 3.9, -1.39, walnutMat); // 2F stairwell landing door
  addBox(root, 0.26, 3.1, 4.4, 1.75, 1.55, 0.35, hallPaintMat, solidBoxes); // East side of Apt hallway
  addBox(root, 1.5, 0.02, 4.2, -0.15, 0.015, 0.0, runnerMat); // Woven corridor runner

  // Brushed aluminum Mailboxes (#101-112) & noticeboard on West Foyer Wall (`X = -1.96`)
  addBox(root, 0.16, 0.92, 1.45, -1.95, 1.38, -4.0, chromeMat, solidBoxes);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      addBox(root, 0.03, 0.22, 0.28, -1.86, 1.06 + row * 0.28, -4.52 + col * 0.34, metalMat);
    }
  }

  // Brushed Steel Elevator Bay (`X: 2.3..4.4, Z = -1.8`)
  addBox(root, 1.65, 2.25, 0.10, 3.4, 1.12, -1.82, chromeMat);
  addBox(root, 0.04, 2.22, 0.12, 3.4, 1.11, -1.82, metalMat);
  addBox(root, 0.22, 0.16, 0.06, 3.4, 2.42, -1.80, new THREE.MeshBasicMaterial({ color: 0xffb347 }));

  // Physical Residential Staircase (`X: 5.0..8.4, Z = -5.8..-1.8`, 14 oak/concrete steps + balustrade)
  for (let s = 0; s < 14; s++) {
    const sy = 2.8 * ((s + 1) / 14);
    const sz = -5.8 + (s + 0.5) * (4.0 / 14);
    addBox(root, 2.8, sy, 0.30, 6.7, sy * 0.5, sz, plasterMat);
    addBox(root, 2.82, 0.045, 0.31, 6.7, sy + 0.01, sz, oakMat);
  }
  const handrailLen = Math.hypot(4.0, 2.8);
  const handrailSlope = Math.atan2(2.8, 4.0);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, handrailLen, 8), metalMat);
  rail.rotation.x = Math.PI / 2 + handrailSlope;
  rail.position.set(5.35, 1.4 + 0.9, -3.8);
  root.add(rail);
  for (let bp = 0; bp < 5; bp++) {
    const f = bp / 4;
    addBox(root, 0.04, 0.9, 0.04, 5.35, f * 2.8 + 0.45, -5.7 + f * 3.8, metalMat);
  }

  // Neighbor Apt 1A Door (`X = -2.0, Z = +0.2`) & lobby ceiling sconce globes + practical PointLights
  addBox(root, 0.08, 2.15, 1.15, -2.01, 1.08, 0.2, walnutMat);
  addBox(root, 0.04, 0.10, 0.18, -1.96, 1.56, 0.2, brassMat);
  addBox(root, 0.42, 0.06, 0.42, 0.0, 2.91, -4.0, warmWin, undefined, { castShadow: false });
  addBox(root, 0.42, 0.06, 0.42, 0.0, 2.91, 0.2, warmWin, undefined, { castShadow: false });
  addBox(root, 0.42, 0.06, 0.42, 6.5, 2.91, -4.0, warmWin, undefined, { castShadow: false });
  for (const [lx, ly, lz, inten] of [
    [0.0, 2.65, -4.0, 3.6],
    [0.0, 2.65, 0.4, 3.1],
    [6.4, 3.4, -3.8, 2.8],
  ] as Array<[number, number, number, number]>) {
    const lgt = new THREE.PointLight(0xffdca8, inten, 13, 1.55);
    lgt.position.set(lx, ly, lz);
    root.add(lgt);
  }

  // ===== 4. APARTMENT 1B EXTERIOR WALL & HINGED DOOR (`Z = +2.2`) =====
  addBox(root, 5.8, 3.0, 0.24, -3.6, 1.5, 2.2, hallPaintMat, solidBoxes);
  addBox(root, 5.8, 3.0, 0.24, 3.6, 1.5, 2.2, hallPaintMat, solidBoxes);
  addBox(root, 1.5, 0.72, 0.24, 0.0, 2.64, 2.2, hallPaintMat);
  addBox(root, 0.08, 2.24, 0.28, -0.70, 1.12, 2.2, trimMat);
  addBox(root, 0.08, 2.24, 0.28, 0.70, 1.12, 2.2, trimMat);
  addBox(root, 0.22, 0.12, 0.04, 0.92, 1.56, 2.06, brassMat);

  const aptDoorCollider: SolidBoxCollider = { minX: -0.68, maxX: 0.68, minY: 0.0, maxY: 2.22, minZ: 2.14, maxZ: 2.26 };
  solidBoxes.push(aptDoorCollider);
  const aptDoorPivot = new THREE.Group();
  aptDoorPivot.name = 'aptDoorPivot';
  aptDoorPivot.position.set(-0.68, 0.0, 2.2);
  const aptLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.34, 2.22, 0.07), walnutMat);
  aptLeaf.position.set(0.67, 1.11, 0);
  aptLeaf.castShadow = true;
  aptLeaf.receiveShadow = true;
  const aptHandle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.14), brassMat);
  aptHandle.position.set(1.22, 1.00, 0);
  aptDoorPivot.add(aptLeaf, aptHandle);
  root.add(aptDoorPivot);

  // ===== 5. COMPLETE 5-ROOM APARTMENT 1B SHELL, TRIM & LIVED-IN INTERIOR =====
  addBox(root, 8.8, 0.18, 14.0, 2.4, -0.09, 9.2, hardwoodMat, undefined, { uvMeters: 2.2, castShadow: false });
  addBox(root, 4.8, 0.18, 6.0, -4.4, -0.09, 8.4, tileMat, undefined, { uvMeters: 1.8, castShadow: false });
  addBox(root, 5.8, 0.18, 4.8, -3.9, -0.09, 13.8, hardwoodMat, undefined, { uvMeters: 2.2, castShadow: false });
  addBox(root, 5.8, 0.18, 4.8, 3.9, -0.09, 13.8, tileMat, undefined, { uvMeters: 1.8, castShadow: false });
  addBox(root, 14.0, 0.22, 14.4, 0.0, 2.96, 9.2, ceilMat, undefined, { uvMeters: 3.4, castShadow: false });

  // Outer perimeter walls (`X = -6.8`, `X = +6.8`, `Z = +16.2`) + baseboards & crown trim
  addBox(root, 0.24, 3.0, 14.2, -6.8, 1.5, 9.2, plasterMat, solidBoxes);
  addBox(root, 0.24, 3.0, 14.2, 6.8, 1.5, 9.2, plasterMat, solidBoxes);
  addBox(root, 5.8, 3.0, 0.24, -3.9, 1.5, 16.2, plasterMat, solidBoxes);
  addBox(root, 5.8, 3.0, 0.24, 3.9, 1.5, 16.2, plasterMat, solidBoxes);
  addBox(root, 0.04, 0.12, 13.8, 6.66, 0.06, 9.2, trimMat);
  addBox(root, 0.04, 0.12, 13.8, -6.66, 0.06, 9.2, trimMat);
  addBox(root, 0.04, 0.10, 13.8, 6.66, 2.81, 9.2, trimMat, undefined, { castShadow: false });
  addBox(root, 0.04, 0.10, 13.8, -6.66, 2.81, 9.2, trimMat, undefined, { castShadow: false });

  // Foyer Side Walls + Key shelf/Mirror/Coat rack + Foyer lighting
  addBox(root, 0.20, 2.9, 3.2, -1.8, 1.45, 3.8, plasterMat, solidBoxes);
  addBox(root, 0.20, 2.9, 3.2, 1.8, 1.45, 3.8, plasterMat, solidBoxes);
  addBox(root, 5.2, 2.9, 0.22, -4.2, 1.45, 5.4, plasterMat, solidBoxes);
  addBox(root, 5.2, 2.9, 0.22, 4.2, 1.45, 5.4, plasterMat, solidBoxes);

  addBox(root, 0.18, 0.08, 0.72, -1.62, 1.62, 3.5, oakMat);
  addBox(root, 0.36, 0.48, 0.26, -1.48, 0.24, 3.5, new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.85 }), solidBoxes);
  addContactAO(root, -1.48, 0.008, 3.5, 0.6, 0.48, 0.42);
  addBox(root, 0.28, 0.06, 0.85, 1.56, 0.92, 3.5, oakMat, solidBoxes);
  addBox(root, 0.04, 0.95, 0.65, 1.68, 1.68, 3.5, chromeMat);
  addBox(root, 0.36, 0.06, 0.36, 0.0, 2.82, 3.8, warmWin, undefined, { castShadow: false });
  const foyerLight = new THREE.PointLight(0xffdfb4, 2.6, 9, 1.6);
  foyerLight.position.set(0.0, 2.62, 3.8);
  root.add(foyerLight);

  // Living Room / Kitchen Divider
  addBox(root, 0.20, 2.9, 0.6, -2.0, 1.45, 5.6, plasterMat, solidBoxes);
  addBox(root, 0.20, 2.9, 2.0, -2.0, 1.45, 10.4, plasterMat, solidBoxes);
  addBox(root, 0.20, 0.55, 3.8, -2.0, 2.62, 7.6, plasterMat);

  // Kitchen Appliances, Cabinets, Sink, Fridge, Stove, Dishware & 4-Legged Dining Set (zero collider overlaps)
  addBox(root, 0.88, 0.88, 3.0, -6.26, 0.44, 8.40, cabinetMat, solidBoxes); // Cabinets Z: 6.90..9.90
  addBox(root, 0.94, 0.06, 3.08, -6.23, 0.91, 8.40, counterTopMat);
  addBox(root, 0.46, 0.72, 3.0, -6.48, 2.15, 8.40, cabinetMat);
  addBox(root, 0.52, 0.03, 0.62, -6.18, 0.95, 8.15, chromeMat);
  addBox(root, 0.04, 0.24, 0.04, -6.46, 1.07, 8.15, chromeMat);
  addBox(root, 0.14, 0.04, 0.04, -6.38, 1.18, 8.15, chromeMat);
  addBox(root, 0.88, 0.92, 0.84, -6.22, 0.46, 6.40, metalMat, solidBoxes); // Stove Z: 5.98..6.82
  addBox(root, 0.78, 0.36, 0.86, -6.30, 2.18, 6.40, chromeMat);
  addBox(root, 0.92, 1.98, 0.92, -6.18, 0.99, 10.45, chromeMat, solidBoxes); // Fridge Z: 9.99..10.91
  addBox(root, 0.03, 1.1, 0.03, -5.70, 1.25, 10.12, metalMat); // fridge door handle
  addBox(root, 0.36, 0.28, 0.50, -6.22, 1.08, 9.20, metalMat);
  addContactAO(root, -6.15, 0.008, 8.4, 1.4, 5.2, 0.44);
  const kitchenLight = new THREE.PointLight(0xffe7c2, 3.2, 10.5, 1.55);
  kitchenLight.position.set(-4.3, 2.68, 8.4);
  root.add(kitchenLight);
  const counterMug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.038, 0.095, 12),
    new THREE.MeshStandardMaterial({ color: 0xc94a36, roughness: 0.24, envMapIntensity: 0.6 }),
  );
  counterMug.position.set(-5.92, 0.99, 8.25);
  counterMug.castShadow = true;
  root.add(counterMug);

  // Dining Table + Sculpted 4-Legged Oak Chairs (`X = -3.5, Z = 9.9`)
  addBox(root, 1.35, 0.06, 0.88, -3.5, 0.76, 9.9, oakMat, solidBoxes);
  addContactAO(root, -3.5, 0.008, 9.9, 2.3, 1.4, 0.46);
  for (const lx of [-4.05, -2.95]) for (const lz of [9.55, 10.25]) addBox(root, 0.05, 0.74, 0.05, lx, 0.37, lz, metalMat);
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf0ede6, roughness: 0.22, envMapIntensity: 0.55 });
  const plateA = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.02, 14), plateMat);
  plateA.position.set(-3.8, 0.80, 9.9);
  root.add(plateA);
  for (const cx of [-4.45, -2.55]) {
    addBox(root, 0.44, 0.05, 0.44, cx, 0.44, 9.9, oakMat, solidBoxes);
    for (const lx of [-0.18, 0.18]) for (const lz of [-0.18, 0.18]) addBox(root, 0.04, 0.42, 0.04, cx + lx, 0.21, 9.9 + lz, walnutMat);
    addBox(root, 0.05, 0.46, 0.42, cx + (cx < -3.5 ? -0.20 : 0.20), 0.68, 9.9, oakMat); // backrest
  }

  // Living Room Sofa with Armrests & Cushions, Grounded Coffee Table, Textbooks & Laptop, TV Console & Framed Art
  addBox(root, 3.6, 0.02, 2.6, 3.3, 0.015, 8.3, rugMat, undefined, { uvMeters: 2.6, castShadow: false });
  addBox(root, 2.25, 0.36, 0.88, 3.3, 0.18, 10.25, sofaMat, solidBoxes);
  addBox(root, 2.25, 0.50, 0.22, 3.3, 0.62, 10.60, sofaMat, solidBoxes);
  addBox(root, 0.20, 0.42, 0.90, 2.22, 0.39, 10.25, sofaMat); // left armrest
  addBox(root, 0.20, 0.42, 0.90, 4.38, 0.39, 10.25, sofaMat); // right armrest
  addBox(root, 0.34, 0.28, 0.14, 2.65, 0.50, 10.35, pillowMat); // throw pillow
  addContactAO(root, 3.3, 0.028, 10.25, 2.6, 1.35, 0.52);
  addBox(root, 1.35, 0.06, 0.72, 3.3, 0.44, 8.3, oakMat, solidBoxes);
  addContactAO(root, 3.3, 0.028, 8.3, 1.65, 1.05, 0.42);
  for (const lx of [2.72, 3.88]) for (const lz of [8.00, 8.60]) addBox(root, 0.045, 0.42, 0.045, lx, 0.21, lz, walnutMat);
  addBox(root, 0.28, 0.04, 0.22, 3.05, 0.49, 8.25, pillowMat); // open textbook
  addBox(root, 0.34, 0.024, 0.24, 3.52, 0.482, 8.34, chromeMat); // closed student laptop
  addBox(root, 1.75, 0.48, 0.46, 3.3, 0.24, 5.85, walnutMat, solidBoxes);
  addContactAO(root, 3.3, 0.008, 5.85, 2.1, 0.8, 0.45);
  addBox(root, 1.32, 0.76, 0.05, 3.3, 0.92, 5.82, screenMat, undefined, { uvMeters: 0 });
  addBox(root, 1.15, 2.0, 0.40, 5.95, 1.0, 6.2, walnutMat, solidBoxes);
  addContactAO(root, 5.95, 0.008, 6.2, 1.5, 0.75, 0.46);
  addBox(root, 0.04, 0.85, 1.15, 1.92, 1.65, 8.3, trimMat); // framed print on wall
  addBox(root, 0.05, 0.68, 0.98, 1.93, 1.65, 8.3, sofaMat);

  addBox(root, 0.14, 1.65, 0.14, 5.85, 0.82, 10.55, brassMat, solidBoxes);
  const lampHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.24, 0.28, 12),
    new THREE.MeshStandardMaterial({ color: 0xf7dfb0, emissive: 0xffba5c, emissiveIntensity: 0.75, roughness: 0.45 }),
  );
  lampHead.position.set(5.85, 1.68, 10.55);
  root.add(lampHead);
  addBox(root, 0.08, 1.6, 2.2, 6.72, 1.45, 8.4, glassMat, undefined, { castShadow: false });
  // Window sill, jambs, and mullions for Living Room exterior window (`X = 6.72, Z = 8.4`)
  addBox(root, 0.12, 0.08, 2.34, 6.68, 0.62, 8.4, trimMat);
  addBox(root, 0.12, 0.08, 2.34, 6.68, 2.28, 8.4, trimMat);
  addBox(root, 0.10, 1.68, 0.06, 6.68, 1.45, 8.4, trimMat);
  addBox(root, 0.12, 2.2, 0.38, 6.62, 1.45, 7.2, curtainMat);
  addBox(root, 0.12, 2.2, 0.38, 6.62, 1.45, 9.6, curtainMat);

  const heroWarmLight = new THREE.PointLight(0xffe1b5, 5.0, 22, 1.35);
  heroWarmLight.position.set(1.2, 2.6, 8.2);
  heroWarmLight.visible = true;
  root.add(heroWarmLight);

  // ===== 6. CONNECTING HALLWAY + BEDROOM + BATHROOM (`Z: +11.4 .. +16.2`) =====
  addBox(root, 6.0, 2.9, 0.22, -3.8, 1.45, 11.4, plasterMat, solidBoxes);
  addBox(root, 6.0, 2.9, 0.22, 3.8, 1.45, 11.4, plasterMat, solidBoxes);
  addBox(root, 1.6, 0.65, 0.22, 0.0, 2.58, 11.4, plasterMat);

  addBox(root, 0.20, 2.9, 0.95, -1.0, 1.45, 11.88, plasterMat, solidBoxes);
  addBox(root, 0.20, 2.9, 2.8, -1.0, 1.45, 14.8, plasterMat, solidBoxes);
  addBox(root, 0.20, 0.65, 1.15, -1.0, 2.58, 12.85, plasterMat);
  addBox(root, 0.20, 2.9, 0.95, 1.0, 1.45, 11.88, plasterMat, solidBoxes);
  addBox(root, 0.20, 2.9, 2.8, 1.0, 1.45, 14.8, plasterMat, solidBoxes);
  addBox(root, 0.20, 0.65, 1.15, 1.0, 2.58, 12.85, plasterMat);
  // Connecting Hallway baseboards (`X = ±0.89`)
  addBox(root, 0.03, 0.11, 4.7, -0.89, 0.055, 13.75, trimMat, undefined, { castShadow: false });
  addBox(root, 0.03, 0.11, 4.7, 0.89, 0.055, 13.75, trimMat, undefined, { castShadow: false });

  // Bedroom Door (`X = -1.0`, gently ajar into bedroom, zero blockage)
  const bedDoorPivot = new THREE.Group();
  bedDoorPivot.position.set(-1.0, 0, 12.32);
  const bedDoorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.18, 1.06), walnutMat);
  bedDoorLeaf.position.set(0, 1.09, 0.53);
  bedDoorLeaf.castShadow = true;
  bedDoorLeaf.receiveShadow = true;
  bedDoorPivot.add(bedDoorLeaf);
  bedDoorPivot.rotation.y = -0.35;
  root.add(bedDoorPivot);

  // Bathroom Door (`X = +1.0`, dynamic collider opens when ajar/open!)
  const bathDoorCollider: SolidBoxCollider = { minX: 0.95, maxX: 1.05, minY: 0.0, maxY: 2.18, minZ: 12.34, maxZ: 13.34 };
  solidBoxes.push(bathDoorCollider);
  const bathDoorPivot = new THREE.Group();
  bathDoorPivot.name = 'bathDoorPivot';
  bathDoorPivot.position.set(1.0, 0, 12.32);
  const bathDoorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.18, 1.06), walnutMat);
  bathDoorLeaf.position.set(0, 1.09, 0.53);
  bathDoorLeaf.castShadow = true;
  bathDoorLeaf.receiveShadow = true;
  const bathHandle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.12), brassMat);
  bathHandle.position.set(0, 1.0, 0.94);
  bathDoorPivot.add(bathDoorLeaf, bathHandle);
  root.add(bathDoorPivot);

  // Bedroom Props + Practical Bedside Lamp PointLight
  addBox(root, 2.05, 0.42, 1.55, -5.5, 0.21, 14.6, walnutMat, solidBoxes);
  addContactAO(root, -5.5, 0.008, 14.6, 2.4, 1.9, 0.52);
  addBox(root, 0.10, 1.05, 1.58, -6.5, 0.55, 14.6, walnutMat); // headboard
  addBox(root, 1.95, 0.22, 1.42, -5.5, 0.52, 14.6, beddingMat);
  addBox(root, 0.46, 0.14, 0.54, -6.2, 0.69, 14.25, pillowMat);
  addBox(root, 0.46, 0.14, 0.54, -6.2, 0.69, 14.95, pillowMat);
  addBox(root, 0.52, 0.54, 0.52, -3.9, 0.27, 15.75, walnutMat, solidBoxes);
  addContactAO(root, -3.9, 0.008, 15.75, 0.78, 0.78, 0.44);
  addBox(root, 1.35, 2.1, 0.62, -2.0, 1.05, 15.7, oakMat, solidBoxes);
  addContactAO(root, -2.0, 0.008, 15.7, 1.65, 0.9, 0.46);
  addBox(root, 0.52, 0.48, 0.52, -5.9, 0.24, 12.35, sofaMat, solidBoxes);
  addContactAO(root, -5.9, 0.008, 12.35, 0.75, 0.75, 0.4);
  addBox(root, 0.08, 1.5, 1.6, -6.68, 1.4, 13.8, curtainMat);
  addBox(root, 0.22, 0.28, 0.22, -3.9, 0.68, 15.75, warmWin, undefined, { castShadow: false }); // bedside lamp shade
  const bedLampLight = new THREE.PointLight(0xffcf8f, 2.5, 9.5, 1.6);
  bedLampLight.position.set(-3.9, 1.28, 15.5);
  root.add(bedLampLight);

  // Bathroom Props + Cool-White Vanity Practical Light
  addBox(root, 1.45, 0.85, 0.58, 3.5, 0.42, 15.72, cabinetMat, solidBoxes);
  addContactAO(root, 3.5, 0.008, 15.72, 1.75, 0.85, 0.44);
  addBox(root, 1.50, 0.05, 0.62, 3.5, 0.87, 15.72, counterTopMat);
  addBox(root, 0.44, 0.04, 0.36, 3.5, 0.91, 15.72, chromeMat);
  addBox(root, 1.15, 0.85, 0.04, 3.5, 1.65, 15.96, chromeMat);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.14, 0.38, 14), pillowMat);
  bowl.position.set(5.9, 0.20, 12.3);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  root.add(bowl);
  addContactAO(root, 5.9, 0.008, 12.3, 0.68, 0.68, 0.45);
  solidBoxes.push({ minX: 5.65, maxX: 6.15, minY: 0, maxY: 0.46, minZ: 12.0, maxZ: 12.6 });
  addBox(root, 0.46, 0.52, 0.22, 6.18, 0.62, 12.3, pillowMat);
  addBox(root, 1.35, 0.14, 1.85, 5.8, 0.07, 14.95, counterTopMat, solidBoxes);
  addBox(root, 0.04, 2.05, 1.85, 5.12, 1.08, 14.95, glassMat, undefined, { castShadow: false });
  addBox(root, 0.55, 0.04, 0.06, 2.0, 1.35, 15.96, chromeMat);
  addBox(root, 0.42, 0.55, 0.08, 2.0, 1.08, 15.92, towelMat);
  addBox(root, 0.34, 0.06, 0.34, 3.8, 2.82, 14.2, pillowMat, undefined, { castShadow: false }); // bathroom vanity ceiling fixture
  const bathLight = new THREE.PointLight(0xeef4ff, 2.8, 8.5, 1.6);
  bathLight.position.set(3.8, 2.55, 14.4);
  root.add(bathLight);

  // ===== 7. CONNECTING HALLWAY IMPOSSIBLE ELONGATION & TRAP FLOOR (Scenes 5-7) =====
  const hallStaticSeg = new THREE.Group();
  addBox(hallStaticSeg, 2.0, 0.16, 1.3, 0.0, -0.08, 16.85, hardwoodMat, undefined, { uvMeters: 2.2, castShadow: false });
  addBox(hallStaticSeg, 2.0, 0.16, 3.8, 0.0, -0.08, 21.4, hardwoodMat, undefined, { uvMeters: 2.2, castShadow: false });
  addBox(hallStaticSeg, 0.20, 2.9, 7.2, -1.0, 1.45, 19.8, plasterMat);
  addBox(hallStaticSeg, 0.20, 2.9, 7.2, 1.0, 1.45, 19.8, plasterMat);
  addBox(hallStaticSeg, 0.03, 0.11, 7.2, -0.89, 0.055, 19.8, trimMat, undefined, { castShadow: false });
  addBox(hallStaticSeg, 0.03, 0.11, 7.2, 0.89, 0.055, 19.8, trimMat, undefined, { castShadow: false });
  addBox(hallStaticSeg, 2.2, 0.22, 7.2, 0.0, 2.96, 19.8, ceilMat, undefined, { castShadow: false });
  root.add(hallStaticSeg);

  const trapLeftPivot = new THREE.Group();
  trapLeftPivot.position.set(-0.95, 0, 18.5);
  const trapLeftGeo = new THREE.BoxGeometry(0.96, 0.14, 2.0);
  scaleIntroBoxUvs(trapLeftGeo, 0.96, 0.14, 2.0, 2.2);
  const trapLeftMesh = new THREE.Mesh(trapLeftGeo, hardwoodMat);
  trapLeftMesh.position.set(0.48, -0.07, 0);
  trapLeftMesh.receiveShadow = true;
  trapLeftPivot.add(trapLeftMesh);

  const trapRightPivot = new THREE.Group();
  trapRightPivot.position.set(0.95, 0, 18.5);
  const trapRightGeo = new THREE.BoxGeometry(0.96, 0.14, 2.0);
  scaleIntroBoxUvs(trapRightGeo, 0.96, 0.14, 2.0, 2.2);
  const trapRightMesh = new THREE.Mesh(trapRightGeo, hardwoodMat);
  trapRightMesh.position.set(-0.48, -0.07, 0);
  trapRightMesh.receiveShadow = true;
  trapRightPivot.add(trapRightMesh);
  root.add(trapLeftPivot, trapRightPivot);

  const hallStretchEndGroup = new THREE.Group();
  const rearGeo = new THREE.BoxGeometry(2.1, 2.9, 0.24);
  scaleIntroBoxUvs(rearGeo, 2.1, 2.9, 0.24, 2.8);
  const rearWall = new THREE.Mesh(rearGeo, plasterMat);
  rearWall.position.set(0, 1.45, 0);
  rearWall.receiveShadow = true;
  const closetDoor = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.15, 0.08), walnutMat);
  closetDoor.position.set(0, 1.08, -0.11);
  closetDoor.castShadow = true;
  closetDoor.receiveShadow = true;
  hallStretchEndGroup.add(rearWall, closetDoor);
  hallStretchEndGroup.position.set(0, 0, 16.2);
  root.add(hallStretchEndGroup);

  const hallFixtureMat = new THREE.MeshStandardMaterial({ color: 0xd9d6c5, emissive: 0xf4ea9e, emissiveIntensity: 0 });
  const hallFixture = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 1.15), hallFixtureMat);
  hallFixture.position.set(0, 2.83, 14.5);
  root.add(hallFixture);
  const hallLight = new THREE.PointLight(0xf6eba8, 0, 16, 1.3);
  hallLight.position.set(0, 2.6, 15.8);
  hallLight.visible = true;
  root.add(hallLight);

  const introFallShaft = buildFirstPersonFallShaft(0, 18.5);
  introFallShaft.group.visible = false;
  root.add(introFallShaft.group);

  // Dormant Return-to-Reality Epilogue Breach (reuses exact Level 0 1024px triple-map PBR wallpaper & carpet)
  const realityBreachGroup = new THREE.Group();
  realityBreachGroup.name = 'epilogueRealityBreach';
  realityBreachGroup.visible = false;
  const l0Breach =
    typeof document !== 'undefined'
      ? getBiomeMaterials('lobby', 'office_maze', 0xc2b26d, 0x8d7b4b, 0xbab49e, 0, 'high')
      : null;
  const breachYellowWallMat = new THREE.MeshStandardMaterial({
    ...(l0Breach
      ? {
          map: l0Breach.wall.map,
          normalMap: l0Breach.wall.normalMap,
          normalScale: new THREE.Vector2(0.82, 0.82),
          roughnessMap: l0Breach.wall.roughnessMap,
          color: 0xffffff,
        }
      : { color: 0xc8b66c }),
    roughness: 0.94,
    envMapIntensity: 0.36,
  });
  const breachCarpetMat = new THREE.MeshStandardMaterial({
    ...(l0Breach
      ? {
          map: l0Breach.floor.map,
          normalMap: l0Breach.floor.normalMap,
          normalScale: new THREE.Vector2(0.92, 0.92),
          roughnessMap: l0Breach.floor.roughnessMap,
          color: 0xffffff,
        }
      : { color: 0x7d6e42 }),
    roughness: 0.96,
    envMapIntensity: 0.34,
  });
  addBox(realityBreachGroup, 1.92, 0.015, 5.4, 0, 0.01, 13.5, breachCarpetMat, undefined, { uvMeters: 3.0, castShadow: false });
  addBox(realityBreachGroup, 0.03, 2.84, 5.2, -0.94, 1.42, 13.5, breachYellowWallMat, undefined, { uvMeters: 3.0 });
  addBox(realityBreachGroup, 0.03, 2.84, 5.2, 0.94, 1.42, 13.5, breachYellowWallMat, undefined, { uvMeters: 3.0 });
  const breachEntityRig = createEntityRig('filament_strider');
  breachEntityRig.root.position.set(0.0, 0.0, 14.35);
  breachEntityRig.root.rotation.y = Math.PI; // Facing -Z into living room
  realityBreachGroup.add(breachEntityRig.root);
  root.add(realityBreachGroup);

  // ===== 8. THE UNIVERSITY STUDENT CHARACTER =====
  const student = createStudentCharacter();
  student.root.name = 'studentCharacter';
  root.add(student.root);

  const builtData: BuiltLevelData = {
    definition,
    grid,
    floorH,
    ceilH,
    angledWalls: [],
    customPillars: [],
    solidBoxes,
    stairFlights: [{ x0: 14, z0: 9, x1: 16, z1: 11, hStart: 0.0, hEnd: 2.8, axis: 'z', steps: 14 }],
    sampleFloorHeight,
    sampleCeilHeight,
    gridSize: gs,
    cellSize: cs,
    spawnPos: { x: 1.1, y: 0, z: 7.4, yaw: Math.PI * 0.25 },
    exitPos: { x: 0, y: 0, z: 18.5 },
    pickups: [],
    hidingSpots: [],
    warpDoors: [],
    secretZones: [],
    pumpValve: null,
    entitySpawns: [],
    walkableCells: [{ gx: 12, gz: 15 }],
  };

  const built: BuiltSceneResult = {
    data: builtData,
    root,
    flickerLights,
    animatedProps,
    exitLight: hallLight,
    exitBeaconMat: hallFixtureMat,
    waterMesh: null,
  };

  let lastStudentPos = { x: -11.2, z: -9.8 };
  let walkPhase = 0;
  let smoothedSpeed = 0;
  let prevSampleT = -1;

  const syncDoorColliderStates = () => {
    const mainAng = Math.abs(mainDoorPivot.rotation.y);
    if (mainAng < 0.25) {
      mainDoorCollider.minX = -0.72;
      mainDoorCollider.maxX = 0.72;
      mainDoorCollider.minZ = -6.26;
      mainDoorCollider.maxZ = -6.14;
      mainDoorCollider.maxY = 2.24;
    } else if (mainAng >= 1.1) {
      // Swung inward (+Z) flush along hinge jamb on west side of vestibule
      mainDoorCollider.minX = -0.78;
      mainDoorCollider.maxX = -0.66;
      mainDoorCollider.minZ = -6.2;
      mainDoorCollider.maxZ = -4.76;
      mainDoorCollider.maxY = 2.24;
    } else {
      // Mid-swing: keep doorway unobstructed once opened past character clearance
      mainDoorCollider.maxY = -1.0;
    }

    const aptAng = Math.abs(aptDoorPivot.rotation.y);
    if (aptAng < 0.25) {
      aptDoorCollider.minX = -0.68;
      aptDoorCollider.maxX = 0.68;
      aptDoorCollider.minZ = 2.14;
      aptDoorCollider.maxZ = 2.26;
      aptDoorCollider.maxY = 2.22;
    } else if (aptAng >= 1.1) {
      // Swung inward (+Z) flush along west foyer wall
      aptDoorCollider.minX = -0.72;
      aptDoorCollider.maxX = -0.60;
      aptDoorCollider.minZ = 2.2;
      aptDoorCollider.maxZ = 3.54;
      aptDoorCollider.maxY = 2.22;
    } else {
      aptDoorCollider.maxY = -1.0;
    }

    bathDoorCollider.maxY = Math.abs(bathDoorPivot.rotation.y) > 0.25 ? -1.0 : 2.18;
  };

  const ctrl: ResidentialPrologueState = {
    built,
    breakfastDone: true,
    steppedOutDoor: false,
    hitRoadway: false,
    introTimer: 0,
    introDuration: 136.0,
    breakfastPos: { x: -5.2, y: 0, z: 8.15 },
    interactionTriggers: [
      { id: 'main_door_unlock', kind: 'door_unlock', x: 0.08, z: -7.15, radius: 1.1 },
      { id: 'apt_door_unlock', kind: 'door_unlock', x: 0.14, z: 1.45, radius: 1.0 },
      { id: 'kitchen_mug', kind: 'kitchen_action', x: -5.08, z: 8.14, radius: 1.2 },
      { id: 'hall_stretch', kind: 'corridor_anomaly', x: 0.0, z: 11.4, radius: 1.4 },
      { id: 'floor_trap', kind: 'floor_collapse', x: 0.0, z: 18.5, radius: 1.2 },
    ],

    triggerBreakfast: () => {
      ctrl.breakfastDone = true;
    },

    skipToCorridorFall: () => {
      ctrl.updateAtIntroTime(122.0, 0.016, 122.0);
    },

    skipIntro: () => {
      ctrl.introTimer = ctrl.introDuration;
      student.root.visible = false;
      introFallShaft.group.visible = false;
      realityBreachGroup.visible = false;
      laCity.farCityGroup.visible = true;
      heroWarmLight.position.set(1.2, 2.6, 8.2);
      heroWarmLight.intensity = 6.0;
      mainDoorPivot.rotation.y = -1.52;
      aptDoorPivot.rotation.y = -1.52;
      bathDoorPivot.rotation.y = 0.65;
      syncDoorColliderStates();
      hallStretchEndGroup.position.z = 16.2;
      trapLeftPivot.rotation.z = 0;
      trapRightPivot.rotation.z = 0;
      hallLight.position.set(0.0, 2.65, -2.5);
      hallLight.color.setHex(0xffdfb0);
      hallLight.intensity = 4.6;
      hallLight.visible = true;
      hallFixtureMat.emissiveIntensity = 0;
    },

    setEpilogueStage: (stage, elapsedSec) => {
      if (stage === 'calm') {
        realityBreachGroup.visible = false;
        heroWarmLight.intensity = 6.0;
        hallLight.position.set(0.0, 2.65, -2.5);
        hallLight.color.setHex(0xffdfb0);
        hallLight.intensity = 4.6;
        hallFixtureMat.emissiveIntensity = 0;
        return;
      }
      if (stage === 'unease') {
        realityBreachGroup.visible = false;
        const flick = Math.sin(elapsedSec * 42) > 0.3 ? 0.32 : 1.0;
        heroWarmLight.intensity = 3.4 * flick;
        hallLight.position.set(0.0, 2.6, 14.5);
        hallLight.color.setHex(0xf6eba8);
        hallLight.intensity = 3.2 * flick;
        hallFixtureMat.emissiveIntensity = 0.72 * flick;
        bathDoorPivot.rotation.y = 0.92;
        syncDoorColliderStates();
        return;
      }
      // 'reveal': mono-yellow Backrooms strip bleeds down apartment hallway with motionless Strider silhouette
      realityBreachGroup.visible = true;
      const strobing = Math.sin(elapsedSec * 36) > -0.25 ? 1.0 : 0.25;
      heroWarmLight.intensity = 1.15;
      hallLight.position.set(0.0, 2.65, 13.8);
      hallLight.color.setHex(0xf6eba8);
      hallLight.intensity = 5.4 * strobing;
      hallFixtureMat.emissiveIntensity = 0.95 * strobing;
      stepEntityRigAnimation(breachEntityRig, elapsedSec * 1.4, 'stalk', elapsedSec, 0.18, 0, true, 0);
    },

    isIntroActive: () => ctrl.introTimer < ctrl.introDuration,

    getCurrentScene: (): IntroSceneId => {
      const t = ctrl.introTimer;
      if (t < 15) return 1;
      if (t < 36) return 2;
      if (t < 52) return 3;
      if (t < 80) return 4;
      if (t < 98) return 5;
      if (t < 118) return 6;
      if (t < 130) return 7;
      return 8;
    },

    getAudioWeights: () => {
      const t = ctrl.introTimer;
      const exterior = t < 18.5 ? 1.0 : t < 38 ? 0.35 : 0.12;
      const indoor = t >= 38 && t < 124.2 ? 1.0 : t >= 18.5 && t < 38 ? 0.3 : 0.0;
      const buzz = t < 80 ? 0.0 : t >= 124.2 ? 0.25 : Math.min(1.0, (t - 80) / 42.0);
      return { exterior, indoor, buzz };
    },

    getExteriorFogMix: () => {
      const t = ctrl.introTimer;
      if (t <= 14.0) return 0.0;
      if (t >= 21.0) return 1.0;
      return smoothstep((t - 14.0) / 7.0);
    },

    getFirstPersonFallState: () => {
      const t = ctrl.introTimer;
      if (t < 122.0 || t >= ctrl.introDuration) {
        return { active: false, fallFactor: 0, landingBrace: 0, velocityFrac: 0, stratumIndex: 0 };
      }
      if (t < 124.2) {
        const pre = smoothstep((t - 122.0) / 2.2);
        return {
          active: true,
          fallFactor: Math.max(0, (pre - 0.72) * 1.4),
          landingBrace: 0,
          velocityFrac: 0,
          stratumIndex: 0,
        };
      }
      const p = Math.min(1, (t - 124.2) / 5.8);
      const camY = 1.60 - Math.pow(p, 1.32) * 46.2;
      return {
        active: true,
        fallFactor: 1.0,
        landingBrace: p > 0.85 ? (p - 0.85) / 0.15 : 0,
        velocityFrac: Math.min(1, 0.25 + p * 0.75),
        stratumIndex: introFallShaft.getStratumIndex(camY),
      };
    },

    updateAtIntroTime: (introTimeSec: number, dt: number, elapsedSec: number) => {
      ctrl.introTimer = introTimeSec;
      const t = introTimeSec;
      laCity.farCityGroup.visible = t < 26.5;
      introFallShaft.group.visible = t >= 118.0 && t < 130.0;

      const kf = sampleKeyframe(t);
      // Smooth right-shoulder arc passes outside shoulder (0.34m) before hiding 3P body cleanly at t >= 121.20s
      student.root.visible = t < 121.20;
      student.root.position.set(kf.x, kf.y, kf.z);
      student.root.rotation.y = kf.yaw;

      const isScrubOrJump = prevSampleT < 0 || t < prevSampleT || t - prevSampleT > 1.0;
      prevSampleT = t;
      const stepDist = isScrubOrJump ? 0 : Math.hypot(kf.x - lastStudentPos.x, kf.z - lastStudentPos.z);
      lastStudentPos = { x: kf.x, z: kf.z };
      const rawSpeed = !isScrubOrJump && dt > 0.0001 ? stepDist / dt : kf.pose === 'walk' ? 1.05 : 0;
      smoothedSpeed = isScrubOrJump ? rawSpeed : smoothedSpeed + (rawSpeed - smoothedSpeed) * Math.min(1, dt * 10);
      if (stepDist > 0.0004) {
        walkPhase += stepDist * 2.95;
      }

      student.mugInHand.visible = t >= 61.0 && t <= 69.0;
      counterMug.visible = !student.mugInHand.visible;

      if (student.root.visible) {
        animateStudentCharacter(
          student,
          kf.pose,
          elapsedSec,
          walkPhase,
          smoothedSpeed / 1.12,
          kf.headYaw ?? 0,
          kf.headPitch ?? 0,
          isScrubOrJump ? undefined : dt,
        );
      }

      // Doors swing INWARD (-1.52 rad into vestibule/foyer) BEFORE character enters doorway, and close AFTER camera clears
      if (t < 16.3) mainDoorPivot.rotation.y = 0;
      else if (t < 17.8) mainDoorPivot.rotation.y = -smoothstep((t - 16.3) / 1.5) * 1.52;
      else if (t < 23.4) mainDoorPivot.rotation.y = -1.52;
      else if (t < 25.0) mainDoorPivot.rotation.y = -(1 - smoothstep((t - 23.4) / 1.6)) * 1.52;
      else mainDoorPivot.rotation.y = 0;

      if (t < 37.0) aptDoorPivot.rotation.y = 0;
      else if (t < 38.4) aptDoorPivot.rotation.y = -smoothstep((t - 37.0) / 1.4) * 1.52;
      else if (t < 43.2) aptDoorPivot.rotation.y = -1.52;
      else if (t < 44.8) aptDoorPivot.rotation.y = -(1 - smoothstep((t - 43.2) / 1.6)) * 1.52;
      else aptDoorPivot.rotation.y = 0;

      heroWarmLight.position.set(kf.x, Math.max(2.35, kf.y + 2.55), kf.z + 0.5);
      const lampMat = lampHead.material as THREE.MeshStandardMaterial;
      if (t >= 81.8 && t <= 83.6) {
        const flick = Math.sin(t * 48) > 0.2 ? 0.35 : 1.0;
        heroWarmLight.intensity = 5.4 * flick;
        lampMat.emissiveIntensity = 0.75 * flick;
      } else if (t >= 116.0) {
        const coolFrac = Math.min(1, (t - 116.0) / 10.0);
        heroWarmLight.intensity = 5.4 * (1 - coolFrac * 0.65);
        lampMat.emissiveIntensity = 0.75 * (1 - coolFrac * 0.65);
      } else {
        heroWarmLight.intensity = t < 16.0 ? 4.4 : 5.4;
        lampMat.emissiveIntensity = 0.75;
      }

      hallLight.position.set(0, 2.6, 15.8);
      hallLight.color.setHex(0xf6eba8);
      hallLight.visible = true;
      if (t < 99.0) {
        hallLight.intensity = 0;
        hallFixtureMat.emissiveIntensity = 0;
        bathDoorPivot.rotation.y = 0;
        hallStretchEndGroup.position.z = 16.2;
      } else {
        const wrongP = smoothstep((t - 99.0) / 18.0);
        hallLight.intensity = 2.4 + Math.min(1, (t - 99.0) / 1.2) * 2.2;
        hallFixtureMat.emissiveIntensity = 0.85;
        bathDoorPivot.rotation.y = smoothstep((t - 99.5) / 3.0) * 0.38;
        hallStretchEndGroup.position.z = 16.2 + wrongP * 6.8;
      }

      if (t >= 124.2) {
        const dropP = smoothstep((t - 124.2) / 0.55);
        trapLeftPivot.rotation.z = -dropP * 1.48;
        trapRightPivot.rotation.z = dropP * 1.48;
        const camY = 1.60 - Math.pow(Math.min(1, (t - 124.2) / 5.8), 1.32) * 46.2;
        introFallShaft.update(camY, elapsedSec);
      } else {
        trapLeftPivot.rotation.z = 0;
        trapRightPivot.rotation.z = 0;
        if (introFallShaft.group.visible) {
          introFallShaft.update(0, elapsedSec);
        }
      }

      syncDoorColliderStates();
      laCity.update(elapsedSec);
    },

    updateDynamic: (dt: number, elapsedSec: number, _px: number, _py: number, _pz: number) => {
      if (ctrl.introTimer < ctrl.introDuration) {
        ctrl.updateAtIntroTime(Math.min(ctrl.introDuration, ctrl.introTimer + dt), dt, elapsedSec);
      } else {
        laCity.update(elapsedSec);
      }
    },

    updateIntroCamera: (camera: THREE.PerspectiveCamera, baseFov: number) => {
      if (ctrl.introTimer >= ctrl.introDuration) {
        return { active: false, progress: 1 };
      }
      const t = ctrl.introTimer;
      if (t >= 122.0 && t < 124.2) {
        // Strict 1st-person walk into creaking floor planks (`Z: 16.4 -> 18.45`)
        const u = (t - 122.0) / 2.2;
        const z = lerp(16.4, 18.45, u);
        const stepBob = Math.sin(u * Math.PI * 5.0) * 0.024 * (1 - u * 0.35);
        camera.position.set(Math.sin(u * 5) * 0.03, 1.65 + stepBob, z);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(-0.08 - smoothstep(Math.max(0, u - 0.5) * 2) * 0.62, Math.PI, Math.sin(u * 4) * 0.025);
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
        return { active: true, progress: Math.min(1, t / ctrl.introDuration) };
      }
      if (t >= 124.2) {
        // Strict 1st-person continuous fall down 7 stacked architectural Backrooms strata (`Y: 1.60 -> -44.6m`)
        const fallP = Math.min(1, (t - 124.2) / 5.8);
        const camY = 1.60 - Math.pow(fallP, 1.32) * 46.2;
        const swayX = Math.sin(t * 2.5) * 0.22;
        const swayZ = 18.5 + Math.cos(t * 2.1) * 0.20;

        // Smooth eye pitch curve: glance upward toward broken apartment floor above, sweep across passing Backrooms levels, look down onto Level 0 carpet
        const pitch =
          fallP < 0.24
            ? THREE.MathUtils.lerp(-0.62, 0.78, smoothstep(fallP / 0.24))
            : THREE.MathUtils.lerp(0.78, -0.54, (fallP - 0.24) / 0.76);
        const yaw = Math.PI + Math.sin(fallP * Math.PI * 1.9) * 0.98 + Math.cos(t * 1.5) * 0.14;
        const roll = Math.sin(t * 2.7) * 0.14;

        camera.position.set(swayX, camY, swayZ);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(pitch, yaw, roll);
        camera.fov = baseFov + Math.sin(fallP * Math.PI) * 7.5;
        camera.updateProjectionMatrix();
        return { active: true, progress: Math.min(1, t / ctrl.introDuration) };
      }

      const kf = sampleKeyframe(t);

      // Seamless right-shoulder arc into First-Person Eyes (`t: 120.2 .. 122.0s`)
      if (t >= 120.2 && t < 122.0) {
        const u = (t - 120.2) / 1.8;
        const f = smoothstep(u);
        const shoulderLat = 0.34 * (1 - smoothstep(Math.max(0, (u - 0.56) / 0.44)));
        const zLag = 1.40 * (1 - f);
        camera.position.set(kf.x + shoulderLat, lerp(1.63, 1.65, f), kf.z - zLag);

        const lookTarget = new THREE.Vector3(0.0, lerp(1.44, 1.42, f), 21.8);
        const m = new THREE.Matrix4().lookAt(camera.position, lookTarget, new THREE.Vector3(0, 1, 0));
        const qLook = new THREE.Quaternion().setFromRotationMatrix(m);
        const qFp = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, Math.PI, 0, 'YXZ'));
        const orientBlend = smoothstep(Math.max(0, (u - 0.45) / 0.55));
        qLook.slerp(qFp, orientBlend);
        camera.quaternion.copy(qLook);
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
        return { active: true, progress: Math.min(1, t / ctrl.introDuration) };
      }

      // Runtime safety clamp during 3P interior tracking: prevent entering character or clipping walls/doorframes
      let cx = kf.camX;
      let cy = kf.camY;
      let cz = kf.camZ;
      if (t >= 15.0) {
        const dx = cx - kf.x;
        const dz = cz - kf.z;
        const dXZ = Math.hypot(dx, dz);
        const minFollow = 1.15;
        if (dXZ < minFollow && dXZ > 0.001) {
          cx = kf.x + (dx / dXZ) * minFollow;
          cz = kf.z + (dz / dXZ) * minFollow;
        }
        const pad = 0.28;
        for (const b of solidBoxes) {
          if (b.maxY < 0.4 || cy < b.minY - pad || cy > b.maxY + pad) continue;
          if (cx > b.minX - pad && cx < b.maxX + pad && cz > b.minZ - pad && cz < b.maxZ + pad) {
            const leftPen = cx - (b.minX - pad);
            const rightPen = b.maxX + pad - cx;
            const backPen = cz - (b.minZ - pad);
            const frontPen = b.maxZ + pad - cz;
            const mPen = Math.min(leftPen, rightPen, backPen, frontPen);
            if (mPen === leftPen) cx = b.minX - pad;
            else if (mPen === rightPen) cx = b.maxX + pad;
            else if (mPen === backPen) cz = b.minZ - pad;
            else cz = b.maxZ + pad;
          }
        }
      }

      camera.position.set(cx, cy, cz);
      camera.lookAt(kf.lookX, kf.lookY, kf.lookZ);
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      return { active: true, progress: Math.min(1, t / ctrl.introDuration) };
    },
  };

  return ctrl;
}
