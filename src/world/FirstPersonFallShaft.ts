import * as THREE from 'three';

export interface FallShaftController {
  readonly group: THREE.Group;
  /** Minimum horizontal clearance from camera XZ to any shaft wall/beam */
  readonly safeRadius: number;
  /** Update travelling lights, swaying cables, and flickering ceiling fixtures relative to camera Y */
  update(camY: number, elapsedSec: number): void;
  /** Returns active stratum index (0..6) for synchronized spatial sound design */
  getStratumIndex(camY: number): number;
  dispose(): void;
}

interface ShaftTextureCache {
  yellowWallpaper: THREE.CanvasTexture;
  wallpaperNormal: THREE.CanvasTexture;
  carpet: THREE.CanvasTexture;
  carpetNormal: THREE.CanvasTexture;
  ceilingTile: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  hotelPaper: THREE.CanvasTexture;
  poolTile: THREE.CanvasTexture;
  subfloorWood: THREE.CanvasTexture;
}

let cachedTextures: ShaftTextureCache | null = null;

function makeTexCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function finalizeTex(c: HTMLCanvasElement, rx = 2, ry = 2, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function getShaftTextures(): ShaftTextureCache | null {
  if (cachedTextures) return cachedTextures;
  if (typeof document === 'undefined') return null;

  // 1. Yellow Backrooms Wallpaper (moist seams, faint vertical motif, damp base water-staining)
  const wpPair = makeTexCanvas(256, 256);
  const wpNormPair = makeTexCanvas(256, 256);
  const cpPair = makeTexCanvas(256, 256);
  const cpNormPair = makeTexCanvas(256, 256);
  const clPair = makeTexCanvas(256, 256);
  const cnPair = makeTexCanvas(256, 256);
  const htPair = makeTexCanvas(256, 256);
  const plPair = makeTexCanvas(256, 256);
  const wdPair = makeTexCanvas(256, 256);

  if (!wpPair || !wpNormPair || !cpPair || !cpNormPair || !clPair || !cnPair || !htPair || !plPair || !wdPair) {
    return null;
  }

  // Wallpaper albedo & normal
  {
    const [, ctx] = wpPair;
    const [, nctx] = wpNormPair;
    ctx.fillStyle = '#c4b46c';
    ctx.fillRect(0, 0, 256, 256);
    nctx.fillStyle = 'rgb(128,128,255)';
    nctx.fillRect(0, 0, 256, 256);
    // Vertical wallpaper stripes & chevron arrows
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = 'rgba(138, 120, 56, 0.24)';
      ctx.fillRect(x, 0, 12, 256);
      ctx.fillStyle = 'rgba(72, 62, 28, 0.22)';
      ctx.fillRect(x, 0, 2, 256);
      nctx.fillStyle = 'rgb(112,128,255)';
      nctx.fillRect(x, 0, 3, 256);
      ctx.strokeStyle = 'rgba(98, 86, 36, 0.25)';
      ctx.lineWidth = 2;
      for (let y = 12; y < 256; y += 36) {
        ctx.beginPath();
        ctx.moveTo(x + 16, y);
        ctx.lineTo(x + 24, y + 10);
        ctx.lineTo(x + 16, y + 20);
        ctx.stroke();
      }
    }
    // Moisture staining & plaster blotches
    for (let i = 0; i < 45; i++) {
      const rx = (i * 53) % 256;
      const ry = (i * 97) % 256;
      const gr = ctx.createRadialGradient(rx, ry, 2, rx, ry, 26);
      gr.addColorStop(0, 'rgba(74, 62, 30, 0.20)');
      gr.addColorStop(1, 'rgba(74, 62, 30, 0)');
      ctx.fillStyle = gr;
      ctx.fillRect(rx - 28, ry - 28, 56, 56);
    }
  }

  // Moist fiber carpet albedo & normal
  {
    const [, ctx] = cpPair;
    const [, nctx] = cpNormPair;
    ctx.fillStyle = '#927f4d';
    ctx.fillRect(0, 0, 256, 256);
    nctx.fillStyle = 'rgb(128,128,255)';
    nctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const px = (i * 73) % 256;
      const py = (i * 139) % 256;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(60, 50, 26, 0.28)' : 'rgba(182, 162, 108, 0.22)';
      ctx.fillRect(px, py, 2, 3);
      nctx.fillStyle = i % 2 === 0 ? 'rgb(142,118,248)' : 'rgb(112,138,248)';
      nctx.fillRect(px, py, 2, 2);
    }
  }

  // Acoustic ceiling tiles
  {
    const [, ctx] = clPair;
    ctx.fillStyle = '#cac6b8';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#7e7c72';
    ctx.lineWidth = 4;
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = 'rgba(55,52,44,0.22)';
      ctx.fillRect((i * 41) % 256, (i * 83) % 256, 2, 2);
    }
  }

  // Industrial poured concrete & water streaks
  {
    const [, ctx] = cnPair;
    ctx.fillStyle = '#53585e';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(30,34,38,0.22)' : 'rgba(115,120,125,0.16)';
      ctx.fillRect((i * 37) % 256, (i * 61) % 256, 3, 4);
    }
    ctx.fillStyle = 'rgba(26, 28, 30, 0.35)';
    ctx.fillRect(0, 126, 256, 3);
    ctx.fillRect(0, 252, 256, 4);
  }

  // Uncanny burgundy-tan hotel corridor paper
  {
    const [, ctx] = htPair;
    ctx.fillStyle = '#62483d';
    ctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 24) {
      ctx.fillStyle = x % 48 === 0 ? 'rgba(110, 74, 58, 0.45)' : 'rgba(46, 31, 26, 0.38)';
      ctx.fillRect(x, 0, 10, 256);
    }
    ctx.fillStyle = '#332219';
    ctx.fillRect(0, 196, 256, 60);
  }

  // Ceramic Poolrooms tile
  {
    const [, ctx] = plPair;
    ctx.fillStyle = '#dcebed';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#6f9ba2';
    ctx.lineWidth = 3;
    for (let g = 0; g <= 256; g += 32) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, 256);
      ctx.moveTo(0, g);
      ctx.lineTo(256, g);
      ctx.stroke();
    }
  }

  // Aged hardwood & subfloor joists
  {
    const [, ctx] = wdPair;
    ctx.fillStyle = '#5c412c';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 28) {
      ctx.fillStyle = y % 56 === 0 ? 'rgba(42, 27, 16, 0.4)' : 'rgba(112, 82, 54, 0.25)';
      ctx.fillRect(0, y, 256, 26);
      ctx.fillStyle = 'rgba(24, 16, 10, 0.55)';
      ctx.fillRect(0, y + 26, 256, 2);
    }
  }

  cachedTextures = {
    yellowWallpaper: finalizeTex(wpPair[0], 3, 2, true),
    wallpaperNormal: finalizeTex(wpNormPair[0], 3, 2, false),
    carpet: finalizeTex(cpPair[0], 4, 4, true),
    carpetNormal: finalizeTex(cpNormPair[0], 4, 4, false),
    ceilingTile: finalizeTex(clPair[0], 3, 3, true),
    concrete: finalizeTex(cnPair[0], 2, 2, true),
    hotelPaper: finalizeTex(htPair[0], 3, 2, true),
    poolTile: finalizeTex(plPair[0], 3, 3, true),
    subfloorWood: finalizeTex(wdPair[0], 2, 2, true),
  };
  return cachedTextures;
}

export function buildFirstPersonFallShaft(centerX = 0, centerZ = 0): FallShaftController {
  const group = new THREE.Group();
  group.name = 'firstPersonFallShaft';
  group.position.set(centerX, 0, centerZ);

  const tex = getShaftTextures();

  // Materials (vertexColors NOT used so all BoxGeometry/CylinderGeometry render richly!)
  const woodMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.subfloorWood } : {}),
    color: 0xffffff,
    roughness: 0.78,
  });
  if (!tex) woodMat.color.setHex(0x5c412c);

  const yellowWallMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.yellowWallpaper, normalMap: tex.wallpaperNormal, normalScale: new THREE.Vector2(0.7, 0.7) } : {}),
    color: 0xffffff,
    roughness: 0.90,
  });
  if (!tex) yellowWallMat.color.setHex(0xc4b46c);

  const dampCarpetMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.carpet, normalMap: tex.carpetNormal, normalScale: new THREE.Vector2(0.8, 0.8) } : {}),
    color: 0xffffff,
    roughness: 0.95,
  });
  if (!tex) dampCarpetMat.color.setHex(0x927f4d);

  const ceilingTileMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.ceilingTile } : {}),
    color: 0xffffff,
    roughness: 0.90,
  });
  if (!tex) ceilingTileMat.color.setHex(0xcac6b8);

  const concreteMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.concrete } : {}),
    color: 0xffffff,
    roughness: 0.88,
  });
  if (!tex) concreteMat.color.setHex(0x53585e);

  const hotelWallMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.hotelPaper } : {}),
    color: 0xffffff,
    roughness: 0.84,
  });
  if (!tex) hotelWallMat.color.setHex(0x62483d);

  const poolTileMat = new THREE.MeshStandardMaterial({
    ...(tex ? { map: tex.poolTile } : {}),
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.08,
  });
  if (!tex) poolTileMat.color.setHex(0xdcebed);

  const steelDuctMat = new THREE.MeshStandardMaterial({ color: 0x6f7782, roughness: 0.42, metalness: 0.68 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.55, metalness: 0.65 });
  const rustPipeMat = new THREE.MeshStandardMaterial({ color: 0x5f3828, roughness: 0.74, metalness: 0.38 });
  const copperPipeMat = new THREE.MeshStandardMaterial({ color: 0x8d5236, roughness: 0.36, metalness: 0.78 });
  const trimWoodMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.58 });
  const burgundyCarpetMat = new THREE.MeshStandardMaterial({ color: 0x4b2429, roughness: 0.92 });
  const poolWaterMat = new THREE.MeshStandardMaterial({ color: 0x2f8e9d, roughness: 0.14, metalness: 0.16, transparent: true, opacity: 0.84 });

  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xfefbe8,
    emissive: 0xfff0b2,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const amberBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffd28c,
    emissive: 0xffa642,
    emissiveIntensity: 1.35,
    roughness: 0.3,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0xb7f2f8,
    emissive: 0x6dd7e8,
    emissiveIntensity: 1.25,
    roughness: 0.25,
  });

  const disposables: THREE.Material[] = [
    woodMat,
    yellowWallMat,
    dampCarpetMat,
    ceilingTileMat,
    concreteMat,
    hotelWallMat,
    poolTileMat,
    steelDuctMat,
    darkIronMat,
    rustPipeMat,
    copperPipeMat,
    trimWoodMat,
    burgundyCarpetMat,
    poolWaterMat,
    tubeMat,
    amberBulbMat,
    cyanGlowMat,
  ];
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    ry = 0,
    rz = 0,
  ) => {
    const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    parent.add(m);
    return m;
  };

  const addPipe = (
    parent: THREE.Object3D,
    rad: number,
    len: number,
    x: number,
    y: number,
    z: number,
    axis: 'x' | 'y' | 'z',
    mat: THREE.Material,
  ) => {
    const m = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(rad, rad, len, 12)), mat);
    m.position.set(x, y, z);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    else if (axis === 'z') m.rotation.x = Math.PI / 2;
    parent.add(m);
    return m;
  };

  const cables: Array<{ mesh: THREE.Object3D; phase: number }> = [];
  const flickerPanels: THREE.MeshStandardMaterial[] = [tubeMat];

  // Outer containment backdrop (deep shaft dark haze beyond corridor sightlines so zero void ever appears)
  const voidOuterMat = new THREE.MeshBasicMaterial({ color: 0x0b0a08, side: THREE.BackSide });
  disposables.push(voidOuterMat);
  const outerEncl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(24, 24, 54, 18, 1, true)), voidOuterMat);
  outerEncl.position.y = -24;
  group.add(outerEncl);

  // Corner Structural Shaft Piers spanning Y: -0.4 -> -47.0 (`±2.75` keeps clear center > 4.2m wide!)
  for (const [px, pz] of [
    [-2.75, -2.75],
    [2.75, -2.75],
    [-2.75, 2.75],
    [2.75, 2.75],
  ]) {
    addBox(group, 0.55, 47.0, 0.55, px, -23.7, pz, darkIronMat);
  }

  // ===== STRATUM 0 (Y: -0.2 .. -2.9): Torn Apartment Hardwood Floorboards & Subfloor Joists =====
  for (let i = 0; i < 6; i++) {
    const px = -1.6 + i * 0.64;
    addBox(group, 0.42, 0.08, 1.35, px, -0.32 - (i % 2) * 0.09, -2.05, woodMat, (i % 2 === 0 ? 1 : -1) * 0.08, (i % 3 - 1) * 0.07);
    addBox(group, 0.42, 0.08, 1.35, px, -0.35 - ((i + 1) % 2) * 0.08, 2.05, woodMat, ((i + 1) % 2 === 0 ? 1 : -1) * 0.06, 0);
  }
  // Subfloor wooden joists & copper plumbing along shaft edges (`|X|, |Z| >= 1.65`)
  for (const jy of [-1.05, -2.15]) {
    addBox(group, 5.2, 0.22, 0.20, 0, jy, -2.05, woodMat);
    addBox(group, 5.2, 0.22, 0.20, 0, jy, 2.05, woodMat);
    addPipe(group, 0.045, 5.0, -2.15, jy - 0.18, 0, 'z', copperPipeMat);
  }

  // ===== STRATUM 1 (Y: -3.2 .. -9.2): Suspended Drop-Ceiling Plenum, HVAC Ducts & Swaying Cables =====
  for (const py of [-4.1, -6.5, -8.8]) {
    addBox(group, 0.72, 0.48, 5.4, -2.05, py, 0, steelDuctMat);
    addBox(group, 5.4, 0.44, 0.68, 0, py - 0.45, 2.05, steelDuctMat);
    addPipe(group, 0.19, 5.4, 2.05, py + 0.3, 0, 'z', steelDuctMat);
    addPipe(group, 0.06, 5.2, 0, py - 0.85, -2.02, 'x', rustPipeMat);
    // Torn acoustic ceiling T-bar grid rims
    addBox(group, 5.4, 0.06, 0.9, 0, py - 1.15, -2.15, ceilingTileMat);
    addBox(group, 5.4, 0.06, 0.9, 0, py - 1.15, 2.15, ceilingTileMat);
    addBox(group, 0.9, 0.06, 3.6, -2.15, py - 1.15, 0, ceilingTileMat);
    addBox(group, 0.9, 0.06, 3.6, 2.15, py - 1.15, 0, ceilingTileMat);
  }
  for (let cIdx = 0; cIdx < 8; cIdx++) {
    const cx = cIdx % 2 === 0 ? -1.85 : 1.85;
    const cz = cIdx < 4 ? -1.65 + cIdx * 0.45 : 1.65 - (cIdx - 4) * 0.45;
    const cy = -2.2 - cIdx * 0.82;
    const cable = addPipe(group, 0.022, 2.2, cx, cy, cz, 'y', darkIronMat);
    cables.push({ mesh: cable, phase: cIdx * 1.15 });
  }

  // ===== STRATUM 2 (Y: -9.5 .. -17.3): Unnaturally Long Yellow Backrooms Office Corridors =====
  // Build two full-height cross-hall levels spanning ±14.5m out sideways with lit fluorescent troffers!
  for (const levelY of [-13.4, -17.0]) {
    const corrHeight = 3.2;
    const wallY = levelY + corrHeight * 0.5;
    // Extending East-West endless Backrooms hallways (leaving clear central 4.6m opening around X,Z in [-2.3..2.3])
    for (const dir of [-1, 1] as const) {
      // Floor carpet slab outside shaft rim (`|X|: 2.15 .. 14.5`)
      addBox(group, 12.4, 0.16, 4.4, dir * 8.35, levelY, 0, dampCarpetMat);
      // Baseboard trim
      addBox(group, 12.4, 0.18, 0.08, dir * 8.35, levelY + 0.14, -2.16, trimWoodMat);
      addBox(group, 12.4, 0.18, 0.08, dir * 8.35, levelY + 0.14, 2.16, trimWoodMat);
      // Side walls
      addBox(group, 12.4, corrHeight, 0.20, dir * 8.35, wallY, -2.25, yellowWallMat);
      addBox(group, 12.4, corrHeight, 0.20, dir * 8.35, wallY, 2.25, yellowWallMat);
      // End wall far into distance (`X = ±14.5`)
      addBox(group, 0.24, corrHeight, 4.7, dir * 14.5, wallY, 0, yellowWallMat);
      // Ceiling deck + glowing fluorescent troffer panels along the deep corridors
      addBox(group, 12.4, 0.18, 4.6, dir * 8.35, levelY + corrHeight, 0, ceilingTileMat);
      for (const lx of [3.8, 7.6, 11.4]) {
        addBox(group, 1.35, 0.06, 0.62, dir * lx, levelY + corrHeight - 0.10, 0, tubeMat);
      }
      // Yellow structural wall columns flanking the shaft opening
      addBox(group, 0.55, corrHeight, 0.55, dir * 2.35, wallY, -1.9, yellowWallMat);
      addBox(group, 0.55, corrHeight, 0.55, dir * 2.35, wallY, 1.9, yellowWallMat);
    }

    // North-South wings (`|Z|: 2.25 .. 13.5`)
    for (const dirZ of [-1, 1] as const) {
      addBox(group, 4.4, 0.16, 11.2, 0, levelY, dirZ * 7.85, dampCarpetMat);
      addBox(group, 0.20, corrHeight, 11.2, -2.25, wallY, dirZ * 7.85, yellowWallMat);
      addBox(group, 0.20, corrHeight, 11.2, 2.25, wallY, dirZ * 7.85, yellowWallMat);
      addBox(group, 4.7, corrHeight, 0.24, 0, wallY, dirZ * 13.45, yellowWallMat);
      addBox(group, 4.6, 0.18, 11.2, 0, levelY + corrHeight, dirZ * 7.85, ceilingTileMat);
      for (const lz of [4.2, 8.0, 11.4]) {
        addBox(group, 0.62, 0.06, 1.35, 0, levelY + corrHeight - 0.10, dirZ * lz, tubeMat);
      }
    }
  }

  // ===== STRATUM 3 (Y: -17.6 .. -24.6): Industrial Maintenance & Concrete Pipe Gallery =====
  for (const indY of [-19.2, -21.8, -24.2]) {
    // Weathered concrete perimeter gallery ledges (`|X|, |Z| >= 2.05`)
    addBox(group, 1.4, 2.4, 5.8, -2.75, indY + 1.2, 0, concreteMat);
    addBox(group, 1.4, 2.4, 5.8, 2.75, indY + 1.2, 0, concreteMat);
    addBox(group, 5.8, 2.4, 1.4, 0, indY + 1.2, -2.75, concreteMat);
    addBox(group, 5.8, 2.4, 1.4, 0, indY + 1.2, 2.75, concreteMat);
    // Steel catwalk walkways + safety railings jutting slightly over edges (`|X|, |Z| >= 1.85`)
    addBox(group, 0.85, 0.12, 4.2, -1.95, indY, 0, darkIronMat);
    addBox(group, 0.85, 0.12, 4.2, 1.95, indY, 0, darkIronMat);
    addPipe(group, 0.032, 4.1, -1.62, indY + 0.85, 0, 'z', amberBulbMat);
    addPipe(group, 0.032, 4.1, 1.62, indY + 0.85, 0, 'z', darkIronMat);
    // Heavy rust industrial horizontal pipes + amber bulkhead caged lamps
    addPipe(group, 0.14, 5.2, 0, indY + 1.45, -1.95, 'x', rustPipeMat);
    addPipe(group, 0.10, 5.2, 0, indY + 1.15, 1.95, 'x', copperPipeMat);
    addBox(group, 0.36, 0.22, 0.18, 0, indY + 1.85, -2.02, amberBulbMat);
  }

  // ===== STRATUM 4 (Y: -25.0 .. -32.2): Skewed Liminal Hotel & Archive Corridors =====
  for (const hIdx of [0, 1] as const) {
    const hy = hIdx === 0 ? -28.0 : -31.6;
    const skew = hIdx === 0 ? 0.075 : -0.075; // Unsettling slight architectural tilt
    const hGroup = new THREE.Group();
    hGroup.position.set(0, hy, 0);
    hGroup.rotation.z = skew;
    for (const dir of [-1, 1] as const) {
      addBox(hGroup, 11.0, 0.16, 4.2, dir * 7.6, 0, 0, burgundyCarpetMat);
      addBox(hGroup, 11.0, 3.1, 0.20, dir * 7.6, 1.55, -2.15, hotelWallMat);
      addBox(hGroup, 11.0, 3.1, 0.20, dir * 7.6, 1.55, 2.15, hotelWallMat);
      addBox(hGroup, 0.24, 3.1, 4.4, dir * 13.0, 1.55, 0, hotelWallMat);
      addBox(hGroup, 11.0, 0.18, 4.4, dir * 7.6, 3.15, 0, ceilingTileMat);
      // Warm crooked brass hotel sconces
      addBox(hGroup, 0.18, 0.34, 0.14, dir * 4.5, 1.85, -1.98, amberBulbMat);
      addBox(hGroup, 0.18, 0.34, 0.14, dir * 8.5, 1.85, 1.98, amberBulbMat);
      // Ajar dark walnut corridor doors leading into shadowy hotel rooms
      addBox(hGroup, 1.05, 2.15, 0.08, dir * 5.8, 1.10, -1.90, trimWoodMat, dir * 0.42);
    }
    group.add(hGroup);
  }

  // ===== STRATUM 5 (Y: -32.6 .. -39.8): Ceramic Poolrooms Shaft & Aqua Atrium =====
  for (const py of [-35.2, -38.8]) {
    addBox(group, 1.6, 3.2, 6.2, -2.95, py + 1.6, 0, poolTileMat);
    addBox(group, 1.6, 3.2, 6.2, 2.95, py + 1.6, 0, poolTileMat);
    addBox(group, 6.2, 3.2, 1.6, 0, py + 1.6, -2.95, poolTileMat);
    addBox(group, 6.2, 3.2, 1.6, 0, py + 1.6, 2.95, poolTileMat);
    // Flanking Poolrooms plunge terraces & turquoise water shimmer (`|Z| >= 2.25`)
    for (const dirZ of [-1, 1] as const) {
      addBox(group, 4.4, 0.18, 10.5, 0, py, dirZ * 7.6, poolTileMat);
      addBox(group, 3.8, 0.06, 9.6, 0, py + 0.12, dirZ * 7.6, poolWaterMat);
      addBox(group, 0.22, 3.2, 10.5, -2.25, py + 1.6, dirZ * 7.6, poolTileMat);
      addBox(group, 0.22, 3.2, 10.5, 2.25, py + 1.6, dirZ * 7.6, poolTileMat);
      addBox(group, 2.4, 0.08, 1.8, 0, py + 3.12, dirZ * 5.2, cyanGlowMat);
    }
    // Stainless steel ladder rungs on West pier
    for (let r = 0; r < 5; r++) {
      addPipe(group, 0.025, 0.55, -2.05, py + 0.35 + r * 0.55, 0, 'z', steelDuctMat);
    }
  }

  // ===== STRATUM 6 (Y: -40.2 .. -46.8): Final Level 0 Office Threshold & Carpet Approach =====
  addBox(group, 16.0, 0.22, 16.0, 0, -40.3, 0, ceilingTileMat); // Perforated drop rim? Wait: open hole above!
  // Wait: leave central 4.6x4.6 shaft OPEN at Y=-40.3 by framing 4 slabs around it so camera never clips a slab!
  group.remove(group.children[group.children.length - 1]);
  addBox(group, 16.0, 0.22, 5.8, 0, -40.3, -5.2, ceilingTileMat);
  addBox(group, 16.0, 0.22, 5.8, 0, -40.3, 5.2, ceilingTileMat);
  addBox(group, 5.8, 0.22, 4.8, -5.2, -40.3, 0, ceilingTileMat);
  addBox(group, 5.8, 0.22, 4.8, 5.2, -40.3, 0, ceilingTileMat);
  for (const [tx, tz] of [[-2.0, 0], [2.0, 0], [0, -2.0], [0, 2.0]]) {
    addBox(group, Math.abs(tx) > 0.1 ? 0.12 : 1.5, 0.08, Math.abs(tz) > 0.1 ? 0.12 : 1.5, tx, -40.42, tz, tubeMat);
  }
  // Open yellow-walled destination chamber at Y = -46.4 -> -40.4
  for (const dir of [-1, 1] as const) {
    addBox(group, 12.0, 5.8, 0.22, 0, -43.4, dir * 5.8, yellowWallMat);
    addBox(group, 0.22, 5.8, 12.0, dir * 5.8, -43.4, 0, yellowWallMat);
  }
  // Damp yellowish carpet floor below at Y = -46.4
  addBox(group, 12.0, 0.2, 12.0, 0, -46.4, 0, dampCarpetMat);

  // ===== 3 STEADY TRAVELLING POINT LIGHTS (ZERO SHADER RECOMPILE DURING FALL) =====
  const upperLight = new THREE.PointLight(0xffdfb0, 5.5, 22, 1.35);
  upperLight.position.set(0, -1.2, 0);
  const aheadLight = new THREE.PointLight(0xf6eba8, 6.2, 26, 1.25);
  aheadLight.position.set(0, -4.5, 0);
  const horizonLight = new THREE.PointLight(0xe8d58b, 4.5, 32, 1.15);
  horizonLight.position.set(3.5, -12.0, 0);
  group.add(upperLight, aheadLight, horizonLight);

  const getStratumIndex = (camY: number): number => {
    if (camY > -3.0) return 0;
    if (camY > -9.4) return 1;
    if (camY > -17.5) return 2;
    if (camY > -24.8) return 3;
    if (camY > -32.4) return 4;
    if (camY > -40.0) return 5;
    return 6;
  };

  return {
    group,
    safeRadius: 1.55,
    getStratumIndex,
    update: (camY: number, elapsedSec: number) => {
      upperLight.position.set(Math.sin(elapsedSec * 1.4) * 0.4, camY + 3.6, Math.cos(elapsedSec * 1.1) * 0.4);
      aheadLight.position.set(Math.cos(elapsedSec * 1.1) * 0.5, camY - 3.4, Math.sin(elapsedSec * 1.3) * 0.5);

      const stratum = getStratumIndex(camY);
      const flick = Math.sin(elapsedSec * 36) > 0.72 ? 0.62 : 1.0;

      if (stratum === 0 || stratum === 1) {
        upperLight.color.setHex(0xffd7a3);
        aheadLight.color.setHex(0xb8c5d6);
        aheadLight.intensity = 4.6;
        horizonLight.position.set(0, -12.2, 0);
        horizonLight.color.setHex(0xf3e49c);
      } else if (stratum === 2) {
        upperLight.color.setHex(0xf6eb9e);
        aheadLight.color.setHex(0xfff1a8);
        aheadLight.intensity = 6.6 * flick;
        horizonLight.position.set(5.5, -11.5, 0);
        horizonLight.color.setHex(0xf3e49c);
      } else if (stratum === 3) {
        upperLight.color.setHex(0xd99b52);
        aheadLight.color.setHex(0xe89c4a);
        aheadLight.intensity = 5.4;
        horizonLight.position.set(0, -20.5, 0);
        horizonLight.color.setHex(0xd99044);
      } else if (stratum === 4) {
        upperLight.color.setHex(0xd99b6a);
        aheadLight.color.setHex(0xc48252);
        aheadLight.intensity = 5.2;
        horizonLight.position.set(-5.0, -26.8, 0);
        horizonLight.color.setHex(0xd4965c);
      } else if (stratum === 5) {
        upperLight.color.setHex(0x8be4f2);
        aheadLight.color.setHex(0x9ceef7);
        aheadLight.intensity = 6.0;
        horizonLight.position.set(0, -34.2, 4.8);
        horizonLight.color.setHex(0x7be0ef);
      } else {
        upperLight.color.setHex(0xf4eb9c);
        aheadLight.color.setHex(0xfff0aa);
        aheadLight.intensity = 7.2 * flick;
        horizonLight.position.set(0, -43.0, 0);
        horizonLight.color.setHex(0xf4eb9c);
      }

      for (const fl of flickerPanels) {
        fl.emissiveIntensity = 1.45 * flick;
      }
      for (const cb of cables) {
        cb.mesh.rotation.z = Math.sin(elapsedSec * 2.8 + cb.phase) * 0.14;
        cb.mesh.rotation.x = Math.cos(elapsedSec * 2.3 + cb.phase) * 0.09;
      }
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of disposables) m.dispose();
    },
  };
}
