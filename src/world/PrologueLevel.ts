import * as THREE from 'three';
import type { LevelDefinition, SolidBoxCollider, TileType } from '../types.ts';
import type { AnimatedProp, BuiltSceneResult, FlickerLight } from './LevelBuilder.ts';
import { getBiomeMaterials } from './TextureFactory.ts';
import { buildResidentialIntroScene, type ResidentialPrologueState } from './ResidentialIntroBuilder.ts';

export type PrologueController = ResidentialPrologueState;

export interface BlissController {
  built: BuiltSceneResult;
  enteredHouse: boolean;
  houseDoorPos: { x: number; y: number; z: number };
  updateDynamic: (dt: number, elapsedSec: number, playerX: number, playerY: number, playerZ: number) => void;
}

function makeCanvasTexture(
  kind: 'wood' | 'plaster' | 'tile' | 'brick' | 'asphalt' | 'rug' | 'screen',
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  if (kind === 'wood') {
    ctx.fillStyle = '#6c4d35';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      const shade = ((y * 13) % 24) - 12;
      ctx.fillStyle = `rgb(${108 + shade}, ${76 + Math.floor(shade * 0.7)}, ${52 + Math.floor(shade * 0.5)})`;
      ctx.fillRect(0, y + 1, 256, 30);
      ctx.fillStyle = 'rgba(34,20,12,0.55)';
      ctx.fillRect(0, y, 256, 2);
      const jointX = (y * 3 + 48) % 256;
      ctx.fillRect(jointX, y, 2, 32);
      ctx.strokeStyle = 'rgba(48,28,16,0.22)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        ctx.moveTo(0, y + 5 + g * 4);
        ctx.bezierCurveTo(85, y + 3 + g * 4, 170, y + 8 + g * 4, 256, y + 5 + g * 4);
        ctx.stroke();
      }
    }
  } else if (kind === 'plaster') {
    ctx.fillStyle = '#c5beb0';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) {
      const v = 185 + ((i * 29) % 24);
      ctx.fillStyle = `rgba(${v},${v - 6},${v - 16},0.35)`;
      ctx.fillRect((i * 73) % 256, (i * 137) % 256, 3, 2);
    }
  } else if (kind === 'tile') {
    ctx.fillStyle = '#dad6ce';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#9aa0a6';
    ctx.lineWidth = 2;
    for (let x = 0; x <= 256; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }
  } else if (kind === 'brick') {
    ctx.fillStyle = '#473630';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) {
      const off = (row % 2) * 32;
      for (let col = -1; col < 5; col++) {
        const tone = ((row * 7 + col * 11) % 20) - 10;
        ctx.fillStyle = `rgb(${84 + tone}, ${60 + Math.floor(tone * 0.7)}, ${52 + Math.floor(tone * 0.6)})`;
        ctx.fillRect(col * 64 + off + 2, row * 16 + 2, 60, 12);
      }
    }
  } else if (kind === 'asphalt') {
    ctx.fillStyle = '#181b22';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const c = 18 + ((i * 19) % 28);
      ctx.fillStyle = `rgb(${c},${c + 2},${c + 6})`;
      ctx.fillRect((i * 97) % 256, (i * 193) % 256, 2, 2);
    }
  } else if (kind === 'rug') {
    ctx.fillStyle = '#2d3540';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(205,188,150,0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 228, 228);
    ctx.strokeRect(28, 28, 200, 200);
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect((i * 53) % 256, (i * 89) % 256, 2, 2);
    }
  } else {
    ctx.fillStyle = '#121b26';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#1c2b3d';
    ctx.fillRect(14, 18, 228, 175);
    ctx.fillStyle = '#6db6f2';
    ctx.fillRect(24, 30, 120, 12);
    ctx.fillStyle = '#a4b8cc';
    for (let l = 0; l < 6; l++) ctx.fillRect(24, 58 + l * 18, 180 - (l % 3) * 30, 6);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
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
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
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

export function buildPrologueScene(definition: LevelDefinition): PrologueController {
  return buildResidentialIntroScene(definition);
}


function scaleBoxUvs(geo: THREE.BoxGeometry, w: number, h: number, d: number, tileMeters = 3.2): THREE.BoxGeometry {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  if (pos && norm && uv) {
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      if (nx > 0.5) {
        uv.setXY(i, (uv.getX(i) * d) / tileMeters, (uv.getY(i) * h) / tileMeters);
      } else if (ny > 0.5) {
        uv.setXY(i, (uv.getX(i) * w) / tileMeters, (uv.getY(i) * d) / tileMeters);
      } else {
        uv.setXY(i, (uv.getX(i) * w) / tileMeters, (uv.getY(i) * h) / tileMeters);
      }
    }
    uv.needsUpdate = true;
  }
  return geo;
}

function addMenuTiledBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  tileMeters = 3.2,
): THREE.Mesh {
  const geo = scaleBoxUvs(new THREE.BoxGeometry(w, h, d), w, h, d, tileMeters);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export function buildMenuLostFootageScene(
  lobbyDef: LevelDefinition,
  quality: 'low' | 'medium' | 'high' = 'high',
): BuiltSceneResult {
  const root = new THREE.Group();
  root.name = 'menuLostFootageCorridor';
  const flickerLights: FlickerLight[] = [];
  const animatedProps: AnimatedProp[] = [];

  const mats = getBiomeMaterials(
    'lobby',
    'office_maze',
    lobbyDef.palette.wallColor,
    lobbyDef.palette.floorColor,
    lobbyDef.palette.ceilingColor,
    0,
    quality,
  );
  const wallMat = mats.wall.clone();
  wallMat.vertexColors = false;
  wallMat.color.setHex(0xcab974);
  wallMat.roughness = 0.90;

  const altWallMat = mats.wall.clone();
  altWallMat.vertexColors = false;
  altWallMat.color.setHex(0xb8a664);
  altWallMat.roughness = 0.93;

  const floorMat = mats.floor.clone();
  floorMat.vertexColors = false;
  floorMat.color.setHex(0x8e7c4d);
  floorMat.roughness = 0.94;

  const ceilMat = mats.ceiling.clone();
  ceilMat.vertexColors = false;
  ceilMat.color.setHex(0xbab194);
  ceilMat.roughness = 0.90;

  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b3324, roughness: 0.72 });
  const stainMat = new THREE.MeshStandardMaterial({ color: 0x2c2519, roughness: 0.96, transparent: true, opacity: 0.50 });
  const aoStripMat = new THREE.MeshBasicMaterial({ color: 0x0b0905, transparent: true, opacity: 0.36, depthWrite: false });
  const doorwayDarkMat = new THREE.MeshStandardMaterial({ color: 0x1a1711, roughness: 0.92 });
  const doorWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b3928, roughness: 0.62 });
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0x2a241c, roughness: 0.58, metalness: 0.16 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xa68a4d, roughness: 0.34, metalness: 0.82 });
  const gridBarMat = new THREE.MeshStandardMaterial({ color: 0x746d58, roughness: 0.55, metalness: 0.25 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c6159, roughness: 0.48, metalness: 0.64 });
  const trofferBezelMat = new THREE.MeshStandardMaterial({ color: 0x464136, roughness: 0.52, metalness: 0.2 });

  // Soft indirect ceiling/carpet bounce so damp carpet fibers & distant turns never sink into pitch black
  const menuBounce = new THREE.HemisphereLight(0xdccf8e, 0x4b3e20, 0.78);
  root.add(menuBounce);

  // ===== 1. MAIN ENORMOUS RECEDING BACKROOMS HALLWAY (`x: -2.7..+2.7, z: +10..-58m`) =====
  addMenuTiledBox(root, 44.0, 0.2, 76.0, 0, -0.1, -28.0, floorMat, 2.6);
  addMenuTiledBox(root, 44.0, 0.2, 76.0, 0, 3.25, -28.0, ceilMat, 2.4);

  // Subtle worn central carpet path + water leak stains + grounded contact-shadow AO strips
  addBox(root, 1.85, 0.008, 48.0, 0.05, 0.004, -18.0, stainMat);
  addBox(root, 1.45, 0.01, 2.2, -1.65, 0.006, -5.8, stainMat);
  addBox(root, 1.15, 0.01, 1.9, 1.75, 0.006, -15.4, stainMat);
  addBox(root, 1.65, 0.01, 2.4, -0.45, 0.006, -25.8, stainMat);
  addBox(root, 1.35, 0.01, 1.4, -1.35, 3.135, -4.6, stainMat); // subtle damp ceiling tile stain
  addBox(root, 0.28, 0.004, 62.0, -2.42, 0.003, -24.0, aoStripMat);
  addBox(root, 0.28, 0.004, 62.0, 2.42, 0.003, -24.0, aoStripMat);

  // Acoustic T-bar ceiling runners down the main vista & cross junctions + slightly displaced ceiling tile
  for (let z = 6.0; z >= -54.0; z -= 1.8) {
    addBox(root, 5.4, 0.03, 0.04, 0, 3.14, z, gridBarMat);
  }
  for (const gx of [-1.8, -0.6, 0.6, 1.8]) {
    addBox(root, 0.04, 0.03, 64.0, gx, 3.14, -24.0, gridBarMat);
  }
  const looseTile = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 1.72), doorwayDarkMat);
  looseTile.position.set(1.18, 3.12, -8.4);
  looseTile.rotation.set(0.06, 0.04, -0.09);
  root.add(looseTile);

  // ===== 2. WEST & EAST HALLWAY WALLS, REAL AJAR DOORWAYS & CROSSING LABYRINTH CORRIDORS =====
  // Left wall segments (`x = -2.7`) with 3D open/ajar doorways at z=-7.2 & z=-33.2 and crossings at z=-10.5..-14.5 & z=-24.5..-29.0
  addMenuTiledBox(root, 0.30, 3.15, 13.5, -2.7, 1.575, 1.25, wallMat, 3.0); // z: -5.5..+8
  addMenuTiledBox(root, 0.30, 3.15, 1.6, -2.7, 1.575, -9.7, wallMat, 3.0); // pier before Crossing 1
  addMenuTiledBox(root, 0.30, 3.15, 10.0, -2.7, 1.575, -19.5, altWallMat, 3.0); // z: -14.5..-24.5
  addMenuTiledBox(root, 0.30, 3.15, 3.4, -2.7, 1.575, -30.7, wallMat, 3.0); // pier before Doorway 3 (`z=-33.2`)
  addMenuTiledBox(root, 0.30, 3.15, 22.0, -2.7, 1.575, -45.0, altWallMat, 3.0); // z: -34..-56

  // Right wall segments (`x = +2.7`) with cracked doorway at z=-17.4 & crossings at z=-10.5..-14.5 & z=-38.5..-43.0
  addMenuTiledBox(root, 0.30, 3.15, 18.5, 2.7, 1.575, -1.25, wallMat, 3.0); // z: -10.5..+8
  addMenuTiledBox(root, 0.30, 3.15, 2.0, 2.7, 1.575, -15.5, wallMat, 3.0); // z: -14.5..-16.5
  addMenuTiledBox(root, 0.30, 3.15, 20.3, 2.7, 1.575, -28.35, altWallMat, 3.0); // z: -18.2..-38.5
  addMenuTiledBox(root, 0.30, 3.15, 13.0, 2.7, 1.575, -49.5, wallMat, 3.0); // z: -43..-56

  // Back wall far behind camera (`z = +8.0`) & far T-junction cross corridor (`z = -56..-63.5`) turning endlessly sideways
  addMenuTiledBox(root, 6.0, 3.15, 0.30, 0, 1.575, 8.0, wallMat, 3.0);
  addMenuTiledBox(root, 44.0, 3.15, 0.30, 0, 1.575, -63.5, altWallMat, 3.2);
  addMenuTiledBox(root, 18.0, 3.15, 0.30, -11.7, 1.575, -56.0, wallMat, 3.0);
  addMenuTiledBox(root, 18.0, 3.15, 0.30, 11.7, 1.575, -56.0, wallMat, 3.0);
  // Offset structural divider pillar standing inside far T-junction so corridor visually continues beyond
  addMenuTiledBox(root, 0.95, 3.15, 0.95, -0.45, 1.575, -59.5, altWallMat, 3.0);

  // Crossing Branch Corridors (full physical 3D walls disappearing around architectural corners)
  // Crossing 1 (`z = -10.5..-14.5`, West & East)
  addMenuTiledBox(root, 16.0, 3.15, 0.30, -10.7, 1.575, -10.5, wallMat, 3.0);
  addMenuTiledBox(root, 16.0, 3.15, 0.30, -10.7, 1.575, -14.5, altWallMat, 3.0);
  addMenuTiledBox(root, 0.30, 3.15, 4.4, -18.7, 1.575, -12.5, wallMat, 3.0);
  addMenuTiledBox(root, 16.0, 3.15, 0.30, 10.7, 1.575, -10.5, wallMat, 3.0);
  addMenuTiledBox(root, 16.0, 3.15, 0.30, 10.7, 1.575, -14.5, altWallMat, 3.0);
  addMenuTiledBox(root, 0.30, 3.15, 4.4, 18.7, 1.575, -12.5, wallMat, 3.0);

  // Crossing 2 (`z = -24.5..-29.0`, West open bay with structural pillars)
  addMenuTiledBox(root, 14.0, 3.15, 0.30, -9.7, 1.575, -24.5, altWallMat, 3.0);
  addMenuTiledBox(root, 14.0, 3.15, 0.30, -9.7, 1.575, -29.0, wallMat, 3.0);
  addMenuTiledBox(root, 0.30, 3.15, 4.8, -16.7, 1.575, -26.75, wallMat, 3.0);
  addMenuTiledBox(root, 0.62, 3.15, 0.62, -2.1, 1.575, -24.8, wallMat, 2.8);
  addMenuTiledBox(root, 0.62, 3.15, 0.62, -5.8, 1.575, -26.8, altWallMat, 2.8);

  // Crossing 3 (`z = -38.5..-43.0`, East unlit maintenance wing disappearing into darkness)
  addMenuTiledBox(root, 15.0, 3.15, 0.30, 10.2, 1.575, -38.5, altWallMat, 3.0);
  addMenuTiledBox(root, 15.0, 3.15, 0.30, 10.2, 1.575, -43.0, wallMat, 3.0);
  addMenuTiledBox(root, 0.30, 3.15, 4.8, 17.7, 1.575, -40.75, altWallMat, 3.0);

  // Foreground/Midground Structural Columns adding shadow depth
  addMenuTiledBox(root, 0.56, 3.15, 0.56, 2.28, 1.575, -14.6, wallMat, 2.8);
  addMenuTiledBox(root, 0.56, 3.15, 0.56, -2.28, 1.575, -41.5, altWallMat, 2.8);

  // ===== 3. THREE REAL 3D AJAR DOORWAYS OPENING INTO SHADOWED BACK ROOMS =====
  const buildSideRoomDoorway = (side: -1 | 1, zCenter: number, openAngle: number) => {
    const wallX = side * 2.7;
    // Cutout header above 2.25m door
    addMenuTiledBox(root, 0.30, 0.90, 1.5, wallX, 2.70, zCenter, wallMat, 3.0);
    // Steel jambs & header casing
    addBox(root, 0.34, 2.26, 0.08, wallX, 1.13, zCenter - 0.72, doorFrameMat);
    addBox(root, 0.34, 2.26, 0.08, wallX, 1.13, zCenter + 0.72, doorFrameMat);
    addBox(root, 0.34, 0.08, 1.52, wallX, 2.26, zCenter, doorFrameMat);

    // Physical unlit side room behind the doorway (`3.6m` deep) so ajar door reveals real depth
    const rx = side * 4.55;
    addMenuTiledBox(root, 3.6, 3.15, 0.24, rx, 1.575, zCenter - 1.75, doorwayDarkMat, 3.0);
    addMenuTiledBox(root, 3.6, 3.15, 0.24, rx, 1.575, zCenter + 1.75, doorwayDarkMat, 3.0);
    addMenuTiledBox(root, 0.24, 3.15, 3.7, side * 6.3, 1.575, zCenter, doorwayDarkMat, 3.0);

    // Hinged door leaf + brass lever handle
    const hinge = new THREE.Group();
    hinge.position.set(wallX - side * 0.06, 0, zCenter - 0.66);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.20, 1.28), doorWoodMat);
    leaf.position.set(0, 1.10, 0.64);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.14), brassMat);
    lever.position.set(-side * 0.05, 1.02, 1.14);
    hinge.add(leaf, lever);
    hinge.rotation.y = side * openAngle;
    root.add(hinge);
  };
  buildSideRoomDoorway(-1, -7.2, 0.42);   // Left room ajar ~24° into darkness
  buildSideRoomDoorway(1, -17.35, -0.18); // Right cracked door ~10°
  buildSideRoomDoorway(-1, -33.2, 0.78);  // Far left room wider open ~45°

  // ===== 4. REALISTIC ABANDONED DETAILS: BASEBOARDS, OUTLET PLATES, EMT CONDUITS, HVAC VENT =====
  addBox(root, 0.06, 0.14, 13.5, -2.53, 0.07, 1.25, trimMat);
  addBox(root, 0.06, 0.14, 10.0, -2.53, 0.07, -19.5, trimMat);
  addBox(root, 0.06, 0.14, 22.0, -2.53, 0.07, -45.0, trimMat);
  addBox(root, 0.06, 0.14, 18.5, 2.53, 0.07, -1.25, trimMat);
  addBox(root, 0.06, 0.14, 20.3, 2.53, 0.07, -28.35, trimMat);
  addBox(root, 0.06, 0.14, 13.0, 2.53, 0.07, -49.5, trimMat);

  // Wall electrical outlet plates & subtle vertical seepage marks along right/left walls
  addBox(root, 0.02, 0.13, 0.09, 2.54, 0.42, -4.8, gridBarMat);
  addBox(root, 0.02, 0.13, 0.09, -2.54, 0.42, -21.0, gridBarMat);
  addBox(root, 0.01, 1.15, 0.65, 2.54, 0.65, -8.2, stainMat);

  // Foreground ceiling HVAC louver vent & subtle exposed utility conduit on right wall pillar
  addBox(root, 0.92, 0.05, 0.92, -0.85, 3.125, -4.5, trofferBezelMat);
  for (let vx = -0.35; vx <= 0.35; vx += 0.12) {
    addBox(root, 0.03, 0.06, 0.80, -0.85 + vx, 3.115, -4.5, steelMat);
  }
  addBox(root, 0.24, 0.34, 0.05, 1.98, 1.32, -14.6, steelMat); // junction breaker box on column
  addBox(root, 0.032, 1.85, 0.032, 1.98, 2.28, -14.6, steelMat); // vertical steel conduit up to ceiling

  // Ceiling sprinkler pipe & hanging utility wire near crooked fixture
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 18.0, 10), steelMat);
  pipe.rotation.x = Math.PI / 2;
  pipe.position.set(2.38, 3.04, -18.5);
  root.add(pipe);

  const wirePivot = new THREE.Group();
  wirePivot.position.set(0.65, 3.15, -27.2);
  const hangWire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.55, 6), doorFrameMat);
  hangWire.position.y = -0.27;
  wirePivot.add(hangWire);
  root.add(wirePivot);
  animatedProps.push({ mesh: wirePivot, kind: 'cable', baseY: 3.15, phase: 0.7, speed: 0.65 });

  // ===== 5. ATMOSPHERIC FLUORESCENT LIGHTING (Sickly yellow pools, shadow gaps & distant T-junction glow) =====
  const lightPositions = [
    { z: -2.4, x: 0, flicker: 0.05, base: 3.6, dist: 16.5, dead: false },
    { z: -10.2, x: 0, flicker: 0.12, base: 2.9, dist: 16.5, dead: false },
    { z: -17.2, x: 0, flicker: 0.0, base: 0.0, dist: 12.0, dead: true },   // Dead dark troffer in mid-corridor!
    { z: -26.5, x: 0, flicker: 0.52, base: 2.85, dist: 16.0, dead: false }, // Crooked dimly flickering fixture
    { z: -39.5, x: 0, flicker: 0.24, base: 2.25, dist: 16.0, dead: false },
    { z: -53.5, x: 0, flicker: 0.36, base: 1.85, dist: 18.0, dead: false }, // Far T-junction depth spill
    { z: -12.5, x: -7.6, flicker: 0.16, base: 2.6, dist: 14.5, dead: false }, // Crossing West wing warm glow
    { z: -12.5, x: 7.4, flicker: 0.22, base: 1.6, dist: 13.5, dead: false },  // Crossing East wing dim spill
  ];

  for (let i = 0; i < lightPositions.length; i++) {
    const lp = lightPositions[i];
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.045, 1.55), trofferBezelMat);
    bezel.position.set(lp.x, 3.14, lp.z);
    if (i === 3) {
      bezel.rotation.z = 0.055;
      bezel.position.y = 3.09;
    }
    const panelMat = new THREE.MeshStandardMaterial({
      color: lp.dead ? 0x3b382d : 0xf4e6b8,
      emissive: lp.dead ? 0x000000 : 0xe4cf8a,
      emissiveIntensity: lp.dead ? 0 : i === 4 || i === 5 ? 0.58 : 0.92,
      roughness: 0.28,
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.025, 1.40), panelMat);
    panel.position.set(lp.x, i === 3 ? 3.075 : 3.125, lp.z);
    if (i === 3) panel.rotation.z = 0.055;
    root.add(bezel, panel);

    if (!lp.dead) {
      const pt = new THREE.PointLight(0xedd892, lp.base, lp.dist, 1.35);
      pt.position.set(lp.x, 2.86, lp.z);
      root.add(pt);
      flickerLights.push({
        light: pt,
        emissiveMesh: panel,
        baseIntensity: lp.base,
        flickerChance: lp.flicker,
        phase: i * 2.17,
      });
    }
  }

  // ===== 6. EASY-TO-MISS DISTANT SHADOW PRESENCE (NEVER standing in middle corridor; NO jumpscares!) =====
  // Soft indistinct shadow slipping silently across the deep West bay (`z = -26.8m`) or behind far doorway edge
  const farShadowMat = new THREE.MeshBasicMaterial({ color: 0x090805, transparent: true, opacity: 0.44, depthWrite: false });
  const farShadow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.92, 10), farShadowMat);
  farShadow.name = 'menuDistantShadow';
  farShadow.position.set(-5.3, 0.96, -26.8);
  farShadow.visible = false;
  root.add(farShadow);

  const floorShadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.8), farShadowMat);
  floorShadowPlane.name = 'menuFloorShadow';
  floorShadowPlane.rotation.x = -Math.PI / 2;
  floorShadowPlane.position.set(-2.5, 0.012, -26.5);
  floorShadowPlane.visible = false;
  root.add(floorShadowPlane);

  const dummyGrid: TileType[][] = [[0]];
  const exitLight = new THREE.PointLight(0, 0, 1);
  const exitBeaconMat = trimMat;

  return {
    data: {
      definition: lobbyDef,
      grid: dummyGrid,
      floorH: [[0]],
      ceilH: [[3.15]],
      angledWalls: [],
      customPillars: [],
      sampleFloorHeight: () => 0,
      sampleCeilHeight: () => 3.15,
      gridSize: 1,
      cellSize: 4,
      spawnPos: { x: 0.22, y: 0, z: 3.0, yaw: 0.02 },
      exitPos: { x: 0, y: 0, z: -56 },
      pickups: [],
      hidingSpots: [],
      warpDoors: [],
      secretZones: [],
      pumpValve: null,
      entitySpawns: [],
      walkableCells: [{ gx: 0, gz: 0 }],
    },
    root,
    flickerLights,
    animatedProps,
    exitLight,
    exitBeaconMat,
    waterMesh: null,
  };
}

export function buildBlissPrizeScene(definition: LevelDefinition): BlissController {
  const root = new THREE.Group();
  root.name = 'blissPrizeSceneRoot';
  const solidBoxes: SolidBoxCollider[] = [];
  const animatedProps: AnimatedProp[] = [];
  const flickerLights: FlickerLight[] = [];

  const houseCenterZ = -12;
  const houseFloorY = 1.65;

  function sampleBlissHeight(x: number, z: number): number {
    const raw =
      1.35 +
      Math.sin(x * 0.082 + 0.45) * 1.2 +
      Math.cos(z * 0.068 - 0.35) * 1.1 +
      Math.sin((x - z) * 0.045) * 0.72;
    const distHouse = Math.hypot(x, z - houseCenterZ);
    const blend = Math.max(0, Math.min(1, (distHouse - 5.2) / 5.5));
    const smooth = blend * blend * (3 - 2 * blend);
    return houseFloorY * (1 - smooth) + raw * smooth;
  }

  // Lush sunlit XP Bliss meadow grass texture
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 256;
  grassCanvas.height = 256;
  const gCtx = grassCanvas.getContext('2d')!;
  gCtx.fillStyle = '#5ab82b';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3400; i++) {
    const gx = Math.random() * 256;
    const gy = Math.random() * 256;
    const hueShift = Math.random();
    gCtx.fillStyle =
      hueShift < 0.33 ? '#6ece34' : hueShift < 0.72 ? '#4ca321' : '#85de46';
    gCtx.fillRect(gx, gy, 1.5, 4 + Math.random() * 5);
  }
  const grassTex = new THREE.CanvasTexture(grassCanvas);
  grassTex.wrapS = THREE.RepeatWrapping;
  grassTex.wrapT = THREE.RepeatWrapping;
  grassTex.repeat.set(18, 18);
  grassTex.colorSpace = THREE.SRGBColorSpace;

  // Classic Bliss Azure Sky Dome Texture
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 256;
  skyCanvas.height = 256;
  const sCtx = skyCanvas.getContext('2d')!;
  const skyGrad = sCtx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0.0, '#185ec8');
  skyGrad.addColorStop(0.48, '#3b8ee8');
  skyGrad.addColorStop(0.74, '#7ac6fc');
  skyGrad.addColorStop(1.0, '#cbe9ff');
  sCtx.fillStyle = skyGrad;
  sCtx.fillRect(0, 0, 256, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(78, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  root.add(skyDome);

  // Sunny Hemisphere + Warm Directional Sunlight
  const hemi = new THREE.HemisphereLight(0xaad9ff, 0x4e9426, 1.05);
  root.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff5d8, 1.85);
  sunLight.position.set(22, 34, 18);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  root.add(sunLight);

  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff8df, fog: false }),
  );
  sunDisc.position.set(26, 38, -28);
  root.add(sunDisc);

  // Sculpted White Cumulus Clouds drifting overhead
  const clouds: THREE.Group[] = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdceeff,
    emissiveIntensity: 0.48,
    roughness: 0.92,
  });
  const cloudDefs = [
    { x: -18, y: 21, z: -26, s: 1.4 },
    { x: 14, y: 23, z: -32, s: 1.75 },
    { x: -4, y: 20, z: -18, s: 1.1 },
    { x: 24, y: 20, z: -12, s: 1.35 },
    { x: -24, y: 22, z: -4, s: 1.25 },
  ];
  for (const cd of cloudDefs) {
    const cg = new THREE.Group();
    cg.position.set(cd.x, cd.y, cd.z);
    for (let i = 0; i < 5; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry((1.8 + (i % 2) * 0.7) * cd.s, 12, 10),
        cloudMat,
      );
      puff.position.set((i - 2) * 1.45 * cd.s, (i === 2 ? 0.8 : 0.15) * cd.s, ((i % 3) - 1) * 0.65 * cd.s);
      puff.scale.set(1.25, 0.72, 1.0);
      cg.add(puff);
    }
    root.add(cg);
    clouds.push(cg);
  }

  // Rolling Bliss Green Hills Terrain Mesh
  const terrainGeo = new THREE.PlaneGeometry(92, 92, 72, 72);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colArr = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = sampleBlissHeight(vx, vz);
    posAttr.setY(i, vy);
    const shade = 0.86 + Math.min(0.28, Math.max(0, (vy - 0.5) * 0.11));
    colArr[i * 3] = 0.82 * shade;
    colArr[i * 3 + 1] = 1.0 * shade;
    colArr[i * 3 + 2] = 0.78 * shade;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  root.add(terrain);

  // Subtle dirt/stone stepping path leading up to the house front porch
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c0, roughness: 0.9 });
  for (let z = 6; z >= -7.2; z -= 1.5) {
    const sy = sampleBlissHeight(0, z);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.95), stoneMat);
    slab.position.set(Math.sin(z * 0.35) * 0.25, sy + 0.03, z);
    slab.receiveShadow = true;
    root.add(slab);
  }

  // Liminal Suburban House on the Hilltop (z = -12)
  const clapboardMat = new THREE.MeshStandardMaterial({
    map: makeCanvasTexture('plaster', 2, 1),
    color: 0xf7f5ef,
    roughness: 0.82,
  });
  const trimWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.86 });
  const porchWoodMat = new THREE.MeshStandardMaterial({
    map: makeCanvasTexture('wood', 2, 2),
    color: 0xb79067,
    roughness: 0.75,
  });
  const winGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffefc2,
    emissive: 0xffd278,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });

  const addHouseBox = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    solid = true,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    if (solid) {
      solidBoxes.push({
        minX: cx - w / 2,
        maxX: cx + w / 2,
        minY: cy - h / 2,
        maxY: cy + h / 2,
        minZ: cz - d / 2,
        maxZ: cz + d / 2,
      });
    }
    return mesh;
  };

  // Foundation slab & interior floor (flat at houseFloorY)
  addHouseBox(0, houseFloorY - 0.12, houseCenterZ, 8.6, 0.28, 7.2, stoneMat, false);
  // Subtle eerie yellow-wallpaper vestibule floor inside the house
  const innerMats = getBiomeMaterials('lobby', 'office_maze', 0xc8b566, 0xa8924d, 0xd8d0b8, 0);
  addHouseBox(0, houseFloorY + 0.03, houseCenterZ - 0.1, 7.8, 0.04, 6.4, innerMats.floor, false);

  // Exterior walls with OPEN centered doorway (x = -0.95..+0.95 on front z = -8.6)
  addHouseBox(-2.6, houseFloorY + 1.6, -8.6, 3.3, 3.2, 0.34, clapboardMat, true);
  addHouseBox(2.6, houseFloorY + 1.6, -8.6, 3.3, 3.2, 0.34, clapboardMat, true);
  addHouseBox(0, houseFloorY + 2.85, -8.6, 2.0, 0.7, 0.34, clapboardMat, true); // lintel over door
  // Side & rear walls
  addHouseBox(-4.2, houseFloorY + 1.6, houseCenterZ, 0.34, 3.2, 7.2, clapboardMat, true);
  addHouseBox(4.2, houseFloorY + 1.6, houseCenterZ, 0.34, 3.2, 7.2, clapboardMat, true);
  addHouseBox(0, houseFloorY + 1.6, -15.4, 8.6, 3.2, 0.34, clapboardMat, true);

  // Front doorway trim + open wooden door swung inward
  addHouseBox(-1.02, houseFloorY + 1.25, -8.44, 0.14, 2.5, 0.12, trimWhiteMat, false);
  addHouseBox(1.02, houseFloorY + 1.25, -8.44, 0.14, 2.5, 0.12, trimWhiteMat, false);
  addHouseBox(0, houseFloorY + 2.5, -8.44, 2.18, 0.14, 0.14, trimWhiteMat, false);
  const swungDoor = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.42, 0.08), porchWoodMat);
  swungDoor.position.set(-0.92, houseFloorY + 1.22, -9.25);
  swungDoor.rotation.y = Math.PI * 0.42;
  root.add(swungDoor);

  // Glowing front windows + porch deck & pillars
  addHouseBox(-2.6, houseFloorY + 1.65, -8.4, 1.35, 1.15, 0.08, winGlowMat, false);
  addHouseBox(2.6, houseFloorY + 1.65, -8.4, 1.35, 1.15, 0.08, winGlowMat, false);
  addHouseBox(0, houseFloorY + 0.02, -7.75, 4.4, 0.14, 1.7, porchWoodMat, false);
  addHouseBox(-1.95, houseFloorY + 1.35, -7.1, 0.16, 2.6, 0.16, trimWhiteMat, true);
  addHouseBox(1.95, houseFloorY + 1.35, -7.1, 0.16, 2.6, 0.16, trimWhiteMat, true);
  addHouseBox(0, houseFloorY + 2.68, -7.65, 4.8, 0.16, 1.85, roofMat, false);

  // Pitched gabled roof + brick chimney
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.22, 8.2), roofMat);
  roofL.position.set(-2.25, houseFloorY + 4.15, houseCenterZ);
  roofL.rotation.z = 0.42;
  roofL.castShadow = true;
  root.add(roofL);

  const roofR = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.22, 8.2), roofMat);
  roofR.position.set(2.25, houseFloorY + 4.15, houseCenterZ);
  roofR.rotation.z = -0.42;
  roofR.castShadow = true;
  root.add(roofR);

  addHouseBox(2.4, houseFloorY + 4.8, -13.2, 0.72, 2.1, 0.72, clapboardMat, false);

  // Warm interior doorway light beckoning the player inside
  const doorGlow = new THREE.PointLight(0xffdfa0, 1.45, 9.0, 1.5);
  doorGlow.position.set(0, houseFloorY + 2.15, -10.8);
  root.add(doorGlow);

  // White picket fence flanking the hilltop lawn
  for (const fx of [-9.5, -7.5, -5.5, 5.5, 7.5, 9.5]) {
    const fy = sampleBlissHeight(fx, -6.5);
    addHouseBox(fx, fy + 0.45, -6.5, 0.18, 0.9, 0.18, trimWhiteMat, true);
  }
  addHouseBox(-7.5, houseFloorY + 0.55, -6.5, 4.8, 0.12, 0.1, trimWhiteMat, false);
  addHouseBox(7.5, houseFloorY + 0.55, -6.5, 4.8, 0.12, 0.1, trimWhiteMat, false);

  // World hillside bounds
  solidBoxes.push(
    { minX: -40, maxX: 40, minY: -4, maxY: 12, minZ: -41, maxZ: -39 },
    { minX: -40, maxX: 40, minY: -4, maxY: 12, minZ: 39, maxZ: 41 },
    { minX: -41, maxX: -39, minY: -4, maxY: 12, minZ: -40, maxZ: 40 },
    { minX: 39, maxX: 41, minY: -4, maxY: 12, minZ: -40, maxZ: 40 },
  );

  const gs = definition.gridSize;
  const cs = definition.cellSize;
  const half = (gs * cs) / 2;
  const dummyGrid: TileType[][] = Array.from({ length: gs }, () => Array<TileType>(gs).fill(0));
  const dummyFloorH: number[][] = Array.from({ length: gs }, (_, gz) =>
    Array.from({ length: gs }, (_, gx) => sampleBlissHeight(gx * cs + cs * 0.5 - half, gz * cs + cs * 0.5 - half)),
  );
  const dummyCeilH: number[][] = Array.from({ length: gs }, () => Array<number>(gs).fill(25));

  const built: BuiltSceneResult = {
    data: {
      definition,
      grid: dummyGrid,
      floorH: dummyFloorH,
      ceilH: dummyCeilH,
      angledWalls: [],
      customPillars: [],
      solidBoxes,
      sampleFloorHeight: sampleBlissHeight,
      sampleCeilHeight: () => 25,
      gridSize: gs,
      cellSize: definition.cellSize,
      spawnPos: { x: 0, y: sampleBlissHeight(0, 12), z: 12, yaw: 0 },
      exitPos: { x: 0, y: houseFloorY, z: -11.4 },
      pickups: [],
      hidingSpots: [],
      warpDoors: [],
      secretZones: [],
      pumpValve: null,
      entitySpawns: [],
      walkableCells: [{ gx: 10, gz: 10 }],
    },
    root,
    flickerLights,
    animatedProps,
    exitLight: doorGlow,
    exitBeaconMat: winGlowMat,
    waterMesh: null,
  };

  const ctrl: BlissController = {
    built,
    enteredHouse: false,
    houseDoorPos: { x: 0, y: houseFloorY, z: -10.8 },
    updateDynamic: (dt: number, elapsedSec: number, playerX: number, _playerY: number, playerZ: number) => {
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x += dt * (0.28 + (i % 2) * 0.14);
        if (clouds[i].position.x > 34) clouds[i].position.x = -34;
        clouds[i].position.y = 20.5 + (i % 3) + Math.sin(elapsedSec * 0.25 + i) * 0.25;
      }
      if (!ctrl.enteredHouse && playerZ < -9.85 && Math.abs(playerX) < 3.6) {
        ctrl.enteredHouse = true;
      }
    },
  };

  return ctrl;
}

