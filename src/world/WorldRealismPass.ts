import * as THREE from 'three';
import type { LevelDefinition, TileType } from '../types.ts';
import type { AmbientSoundAnchor, AnimatedProp } from './LevelBuilder.ts';
import { getGrimePatchTexture } from './TextureFactory.ts';

function detailPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WorldRealismContext {
  def: LevelDefinition;
  runSeed: number;
  n: number;
  cs: number;
  wh: number;
  half: number;
  grid: TileType[][];
  floorH: number[][];
  ceilH: number[][];
  root: THREE.Group;
  animatedProps: AnimatedProp[];
  ambientSoundAnchors: AmbientSoundAnchor[];
  contactShadows: Array<{ x: number; y: number; z: number; sx: number; sz: number }>;
  reachableCells: Array<{ gx: number; gz: number }>;
  openCandidates: Array<{ gx: number; gz: number }>;
  occupiedCells: Set<string>;
  spawnWorld: { x: number; z: number };
  exitWorld: { x: number; z: number };
  isWideClearCell: (gx: number, gz: number) => boolean;
  isCellSafeForProp: (wx: number, wz: number) => boolean;
  addSolidBox: (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => void;
  addSolidRotatedBox: (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number) => void;
  gridToWorld: (gx: number, gz: number, gridSize: number, cellSize: number) => { x: number; z: number };
  sampleFloorHeight: (x: number, z: number) => number;
}

export function applyWorldRealismPass(ctx: WorldRealismContext): void {
  const {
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
  } = ctx;

  if (def.id < 0 || def.archetype === 'meadow') return;

  const rng = detailPrng((def.id + 101) * 9973 + runSeed * 37);
  const dummy = new THREE.Object3D();

  const worldAt = (c: { gx: number; gz: number }) => {
    const wp = gridToWorld(c.gx, c.gz, n, cs);
    return { x: wp.x, y: sampleFloorHeight(wp.x, wp.z), z: wp.z };
  };

  const takeWideCell = (): { gx: number; gz: number } | null => {
    for (let i = 0; i < openCandidates.length; i++) {
      const c = openCandidates[i];
      const key = `${c.gx},${c.gz}`;
      if (occupiedCells.has(key)) continue;
      if (!isWideClearCell(c.gx, c.gz)) continue;
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      if (Math.hypot(wp.x - spawnWorld.x, wp.z - spawnWorld.z) < 3.6) continue;
      if (Math.hypot(wp.x - exitWorld.x, wp.z - exitWorld.z) < 4.2) continue;
      occupiedCells.add(key);
      return c;
    }
    return null;
  };

  const findWallMounts = (maxCount: number): Array<{ x: number; y: number; z: number; rotY: number; cy: number }> => {
    const spots: Array<{ x: number; y: number; z: number; rotY: number; cy: number }> = [];
    for (let gz = 2; gz < n - 2 && spots.length < maxCount; gz++) {
      for (let gx = 2; gx < n - 2 && spots.length < maxCount; gx++) {
        if (grid[gz][gx] !== 1) continue;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as Array<[number, number]>) {
          const nx = gx + dx;
          const nz = gz + dz;
          if (nx <= 1 || nx >= n - 2 || nz <= 1 || nz >= n - 2) continue;
          if (grid[nz][nx] !== 0) continue;
          const fy = floorH[nz][nx];
          const cy = ceilH[nz][nx] || wh;
          const px = Math.abs(dz);
          const pz = Math.abs(dx);
          const hasFlanks = grid[gz + pz]?.[gx + px] === 1 && grid[gz - pz]?.[gx - px] === 1;
          if (!hasFlanks) continue;
          const wx = (gx + 0.5 + dx * 0.5) * cs - half;
          const wz = (gz + 0.5 + dz * 0.5) * cs - half;
          if (Math.hypot(wx - spawnWorld.x, wz - spawnWorld.z) < 3.4) continue;
          if (Math.hypot(wx - exitWorld.x, wz - exitWorld.z) < 3.8) continue;
          if (!isCellSafeForProp(wx + dx * 0.35, wz + dz * 0.35)) continue;
          if (spots.some((s) => Math.hypot(s.x - wx, s.z - wz) < cs * 2.1)) continue;
          if (rng() < 0.34) {
            spots.push({ x: wx + dx * 0.025, y: fy, z: wz + dz * 0.025, rotY: Math.atan2(dx, dz), cy });
          }
        }
      }
    }
    return spots;
  };

  // =========================================================================
  // 1. ORGANIC FLOOR STAINS, DAMP WATER BLOTCHES & WEATHERED GRIME DECALS
  // =========================================================================
  const grimeTex = getGrimePatchTexture();
  if (grimeTex) {
    const stainColor =
      def.biome === 'flooded' || def.biome === 'poolrooms'
        ? 0x1e383d
        : def.biome === 'crimson'
          ? 0x2d1010
          : def.id === 17
            ? 0x99b8c7
            : def.id === 18
              ? 0x6b5133
              : def.biome === 'warehouse' || def.biome === 'electrical' || def.biome === 'pipes'
                ? 0x1d1f24
                : 0x3a3222;
    const stainMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      color: stainColor,
      transparent: true,
      opacity: def.id === 28 ? 0.14 : 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const stainSpots: Array<{ x: number; y: number; z: number; scale: number; yaw: number }> = [];
    for (let i = 0; i < reachableCells.length && stainSpots.length < 34; i += Math.max(2, Math.floor(reachableCells.length / 36))) {
      const c = reachableCells[i];
      if (grid[c.gz][c.gx] !== 0) continue;
      const w = worldAt(c);
      if (rng() < 0.72) {
        stainSpots.push({
          x: w.x + (rng() - 0.5) * cs * 0.45,
          y: w.y + 0.008,
          z: w.z + (rng() - 0.5) * cs * 0.45,
          scale: 0.75 + rng() * 1.15,
          yaw: rng() * Math.PI * 2,
        });
      }
    }
    if (stainSpots.length > 0) {
      const sGeo = new THREE.PlaneGeometry(1, 1);
      const sInst = new THREE.InstancedMesh(sGeo, stainMat, stainSpots.length);
      sInst.name = 'floor_weather_stains';
      stainSpots.forEach((s, idx) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(-Math.PI / 2, 0, s.yaw);
        dummy.scale.set(s.scale, s.scale * (0.75 + (idx % 3) * 0.15), 1);
        dummy.updateMatrix();
        sInst.setMatrixAt(idx, dummy.matrix);
      });
      sInst.instanceMatrix.needsUpdate = true;
      root.add(sInst);
    }
  }

  // =========================================================================
  // 2. CEILING PLENUM CUTOUTS, HANGING SWAYING CABLES & EXHAUST FANS
  // =========================================================================
  const isAcousticCeiling =
    def.id === 0 ||
    def.id === 1 ||
    def.id === 3 ||
    def.id === 5 ||
    def.id === 9 ||
    def.id === 10 ||
    def.id === 12 ||
    def.id === 14 ||
    def.id === 16 ||
    def.id === 22 ||
    def.id === 27;

  if (isAcousticCeiling) {
    const cavitySpots: Array<{ x: number; y: number; z: number }> = [];
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.72, metalness: 0.18 });
    const cavityMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.92, metalness: 0.25 });
    const tileDebrisMat = new THREE.MeshStandardMaterial({ color: def.palette.ceilingColor, roughness: 0.85 });

    for (let i = 0; i < openCandidates.length && cavitySpots.length < 10; i++) {
      const c = openCandidates[i];
      if ((c.gx + c.gz) % 4 === 1) continue; // avoid direct light troffer centers
      const cy = ceilH[c.gz]?.[c.gx] ?? 0;
      const fy = floorH[c.gz]?.[c.gx] ?? 0;
      if (cy < fy + 2.5 || cy > 5.8) continue;
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      cavitySpots.push({ x: wp.x, y: cy, z: wp.z });
    }

    if (cavitySpots.length > 0) {
      const cavInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.68, 0.05, 0.68), cavityMat, cavitySpots.length);
      const fellTiles: Array<{ x: number; y: number; z: number; yaw: number }> = [];
      cavitySpots.forEach((cv, idx) => {
        dummy.position.set(cv.x, cv.y - 0.016, cv.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cavInst.setMatrixAt(idx, dummy.matrix);

        // Hang swaying severed electrical/comm cable from every 2nd cutout
        if (idx % 2 === 0) {
          const cablePivot = new THREE.Group();
          cablePivot.position.set(cv.x + (idx % 4 === 0 ? 0.12 : -0.12), cv.y - 0.02, cv.z);
          const wireLen = Math.min(0.85, Math.max(0.45, cv.y - sampleFloorHeight(cv.x, cv.z) - 2.05));
          const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, wireLen, 6), cableMat);
          wire.position.y = -wireLen * 0.5;
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.04, 0.036), cableMat);
          cap.position.y = -wireLen;
          cablePivot.add(wire, cap);
          root.add(cablePivot);
          animatedProps.push({
            mesh: cablePivot,
            kind: 'cable',
            baseY: cv.y - 0.02,
            phase: rng() * Math.PI * 2,
            speed: 0.75 + rng() * 0.55,
          });
          ambientSoundAnchors.push({ x: cv.x, y: cv.y - 0.3, z: cv.z, kind: 'fluorescent_buzz' });
        } else {
          // Fallen acoustic ceiling panel resting flat on the floor beneath the hole
          const fy = sampleFloorHeight(cv.x, cv.z);
          if (isCellSafeForProp(cv.x, cv.z)) {
            fellTiles.push({ x: cv.x + 0.18, y: fy + 0.014, z: cv.z - 0.14, yaw: rng() * Math.PI });
          }
        }
      });
      cavInst.instanceMatrix.needsUpdate = true;
      root.add(cavInst);

      if (fellTiles.length > 0) {
        const fTileInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.58, 0.022, 0.58), tileDebrisMat, fellTiles.length);
        fellTiles.forEach((ft, idx) => {
          dummy.position.set(ft.x, ft.y, ft.z);
          dummy.rotation.set(0, ft.yaw, 0.03);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          fTileInst.setMatrixAt(idx, dummy.matrix);
        });
        fTileInst.instanceMatrix.needsUpdate = true;
        root.add(fTileInst);
      }
    }
  }

  // Slowly spinning ventilation exhaust fans
  const hasActiveFans =
    def.id === 0 || def.id === 2 || def.id === 4 || def.id === 5 || def.id === 7 || def.id === 8 ||
    def.id === 10 || def.id === 11 || def.id === 13 || def.id === 14 || def.id === 16 || def.id === 17 ||
    def.id === 20 || def.id === 21 || def.id === 27;
  if (hasActiveFans) {
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.45, metalness: 0.72 });
    const shroudMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.42, metalness: 0.65 });
    let fansAdded = 0;
    for (let i = 0; i < openCandidates.length && fansAdded < 6; i++) {
      const c = openCandidates[i];
      if ((c.gx + c.gz) % 3 !== 1 && fansAdded > 2) continue;
      const cy = ceilH[c.gz]?.[c.gx] ?? 0;
      const fy = floorH[c.gz]?.[c.gx] ?? 0;
      if (cy <= 0 || cy < fy + 2.5 || cy > 16.5) continue;
      const fanY = Math.min(cy - 0.06, fy + 6.4);
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      const hubGrp = new THREE.Group();
      hubGrp.position.set(wp.x, fanY, wp.z);
      const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.06, 16, 1, true), shroudMat);
      shroud.position.set(wp.x, fanY + 0.02, wp.z);
      root.add(shroud);
      if (cy > fanY + 0.25) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, cy - fanY, 8), shroudMat);
        stem.position.set(wp.x, (cy + fanY) * 0.5, wp.z);
        root.add(stem);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), bladeMat);
      hubGrp.add(hub);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.08), bladeMat);
        blade.rotation.y = (b * Math.PI) / 2;
        blade.rotation.x = 0.25;
        blade.position.set(Math.cos((b * Math.PI) / 2) * 0.14, 0, Math.sin((b * Math.PI) / 2) * 0.14);
        hubGrp.add(blade);
      }
      root.add(hubGrp);
      animatedProps.push({
        mesh: hubGrp,
        kind: 'fan',
        baseY: fanY,
        phase: rng() * Math.PI * 2,
        speed: def.id === 10 || def.id === 11 || def.id === 17 ? 3.4 : 1.75,
      });
      ambientSoundAnchors.push({ x: wp.x, y: fanY, z: wp.z, kind: 'vent_tick' });
      fansAdded++;
    }
  }

  // =========================================================================
  // 3. ANIMATED WATER DRIPS (HUMID / FLOODED / PIPE / CAVERN LEVELS)
  // =========================================================================
  const hasWaterDrips =
    def.id === 0 || def.id === 2 || def.id === 6 || def.id === 7 || def.id === 15 ||
    def.id === 20 || def.id === 21 || def.id === 23 || def.id === 26;
  if (hasWaterDrips) {
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.85,
    });
    const dropGeo = new THREE.SphereGeometry(0.026, 8, 8);
    let dripsAdded = 0;
    for (let i = 0; i < openCandidates.length && dripsAdded < 7; i++) {
      const c = openCandidates[i];
      const cy = ceilH[c.gz]?.[c.gx] ?? 0;
      const fy = floorH[c.gz]?.[c.gx] ?? 0;
      if (cy > 0 && cy < fy + 2.3) continue;
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      const drop = new THREE.Mesh(dropGeo, dropMat);
      drop.scale.set(0.85, 1.45, 0.85);
      const startY = cy > 0 ? Math.min(cy - 0.14, fy + 5.6) : fy + 5.4;
      const landY = Math.max(fy + 0.02, def.palette.waterLevel > 0 && fy <= 0.1 ? def.palette.waterLevel : fy + 0.02);
      drop.position.set(wp.x + 0.18, startY, wp.z - 0.14);
      root.add(drop);
      animatedProps.push({
        mesh: drop,
        kind: 'drip',
        baseY: startY,
        groundY: landY,
        phase: rng() * 5.0,
        speed: 0.6 + rng() * 0.45,
      });
      ambientSoundAnchors.push({ x: wp.x, y: landY + 0.2, z: wp.z, kind: 'water_drip' });
      dripsAdded++;
    }
  }

  // =========================================================================
  // 4. SWAYING CURTAINS (HOTEL, HOSPITAL, MANSION, BLACK CATHEDRAL)
  // =========================================================================
  if (def.id === 3 || def.id === 12 || def.id === 22 || def.id === 29) {
    const curCol = def.id === 12 ? 0xa7d0cb : def.id === 29 ? 0x3b1824 : 0x6b222a;
    const curMat = new THREE.MeshStandardMaterial({ color: curCol, roughness: 0.88, side: THREE.DoubleSide });
    const rodMat = new THREE.MeshStandardMaterial({ color: 0xb89c54, roughness: 0.35, metalness: 0.72 });
    const curtainSpots = findWallMounts(6);
    for (const csSpot of curtainSpots) {
      const cGrp = new THREE.Group();
      const topY = Math.min(csSpot.cy - 0.12, csSpot.y + 2.38);
      cGrp.position.set(csSpot.x, topY, csSpot.z);
      cGrp.rotation.y = csSpot.rotY;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.35, 8), rodMat);
      rod.rotation.z = Math.PI / 2;
      cGrp.add(rod);
      for (const sideX of [-0.46, 0.46]) {
        const clothPivot = new THREE.Group();
        clothPivot.position.set(sideX, 0, 0.035);
        const dropH = Math.max(1.5, topY - csSpot.y - 0.06);
        const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.36, dropH, 0.022), curMat);
        cloth.position.y = -dropH * 0.5;
        clothPivot.add(cloth);
        cGrp.add(clothPivot);
        animatedProps.push({
          mesh: clothPivot,
          kind: 'curtain',
          baseY: topY,
          phase: rng() * Math.PI * 2,
          speed: 0.9 + rng() * 0.4,
        });
      }
      root.add(cGrp);
    }
  }

  // =========================================================================
  // 5. PER-LEVEL ARCHITECTURAL PROPS & STORYTELLING (LEVELS 0..30)
  // =========================================================================
  const steelDarkMat = new THREE.MeshStandardMaterial({ color: 0x3a414a, roughness: 0.46, metalness: 0.65 });
  const coneOrangeMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.42 });
  const coneWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.78 });

  // Cones / Pallets (Lobby, Warehouse, Parking, Factory, Tunnels)
  if (def.id === 0 || def.id === 2 || def.id === 4 || def.id === 11 || def.id === 20) {
    const coneCount = def.id === 4 ? 7 : 4;
    for (let i = 0; i < coneCount; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const grp = new THREE.Group();
      grp.position.set(w.x, w.y, w.z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.035, 0.36), coneOrangeMat);
      base.position.y = 0.0175;
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.58, 12), coneOrangeMat);
      body.position.y = 0.32;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.105, 0.14, 12), coneWhiteMat);
      band.position.y = 0.36;
      grp.add(base, body, band);
      root.add(grp);
      addSolidBox(w.x, w.y + 0.3, w.z, 0.38, 0.62, 0.38);
      contactShadows.push({ x: w.x, y: w.y + 0.012, z: w.z, sx: 0.55, sz: 0.55 });
    }
  }

  // Industrial Steel Hazard Drums (Basement, Steam Tunnels, Red Factory, Underwater Lab)
  if (def.id === 2 || def.id === 11 || def.id === 20 || def.id === 21) {
    const drumCol = def.id === 11 ? 0x991b1b : def.id === 21 ? 0x25536b : 0x4b5563;
    const drumMat = new THREE.MeshStandardMaterial({ color: drumCol, roughness: 0.46, metalness: 0.68 });
    for (let i = 0; i < 5; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const dGrp = new THREE.Group();
      dGrp.position.set(w.x, w.y, w.z);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 16), drumMat);
      drum.position.y = 0.44;
      const rim1 = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.02, 8, 16), steelDarkMat);
      rim1.rotation.x = Math.PI / 2;
      rim1.position.y = 0.28;
      const rim2 = rim1.clone();
      rim2.position.y = 0.62;
      dGrp.add(drum, rim1, rim2);
      root.add(dGrp);
      addSolidBox(w.x, w.y + 0.45, w.z, 0.64, 0.90, 0.64);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 0.88, sz: 0.88 });
      ambientSoundAnchors.push({ x: w.x, y: w.y + 0.5, z: w.z, kind: 'pipe_clink' });
    }
  }

  // Framed Hallway Artwork & Brass Luggage Carts (Hotel & Infinite Mansion)
  if (def.id === 3 || def.id === 22) {
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a356, roughness: 0.28, metalness: 0.82 });
    const artSpots = findWallMounts(8);
    const artCols = [0x3b2f2a, 0x26353d, 0x452b2d, 0x2d3a2c];
    artSpots.forEach((sp, idx) => {
      const fGrp = new THREE.Group();
      fGrp.position.set(sp.x, Math.min(sp.cy - 0.5, sp.y + 1.56), sp.z);
      fGrp.rotation.y = sp.rotY;
      const outer = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.66, 0.04), brassMat);
      const canvas = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.52, 0.048),
        new THREE.MeshStandardMaterial({ color: artCols[idx % artCols.length], roughness: 0.78 }),
      );
      fGrp.add(outer, canvas);
      root.add(fGrp);
    });

    for (let i = 0; i < 3; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 4) * (Math.PI * 0.5);
      const cart = new THREE.Group();
      cart.position.set(w.x, w.y, w.z);
      cart.rotation.y = yaw;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 1.05), new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.82 }));
      deck.position.y = 0.14;
      const archL = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.025, 8, 16, Math.PI), brassMat);
      archL.rotation.y = Math.PI / 2;
      archL.position.set(0, 1.15, 0);
      const suitcase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.26), woodMat);
      suitcase.position.set(0, 0.44, 0.12);
      cart.add(deck, archL, suitcase);
      for (const sx of [-0.28, 0.28]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 8), brassMat);
        post.position.set(sx, 0.65, 0);
        cart.add(post);
      }
      root.add(cart);
      addSolidRotatedBox(w.x, w.y + 0.6, w.z, 0.72, 1.25, 1.08, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.05, sz: 1.35 });
    }
    ambientSoundAnchors.push({ x: exitWorld.x, y: 2.0, z: exitWorld.z, kind: 'elevator_chime' });
  }

  // Lifebuoy Wall Rings (Poolrooms & Waterpark)
  if (def.id === 6 || def.id === 7) {
    const buoyWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42 });
    const buoyRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
    const wSpots = findWallMounts(6);
    for (const sp of wSpots) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 10, 20), buoyWhite);
      ring.position.set(sp.x, sp.y + 1.45, sp.z);
      ring.rotation.y = sp.rotY;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.16), buoyRed);
      band.position.copy(ring.position);
      band.rotation.y = sp.rotY;
      root.add(ring, band);
    }
  }

  // Subway Platform Benches & Overhead Boards (Level 8)
  if (def.id === 8) {
    const alumMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.34, metalness: 0.72 });
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const bGrp = new THREE.Group();
      bGrp.position.set(w.x, w.y, w.z);
      bGrp.rotation.y = yaw;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.055, 0.48), alumMat);
      seat.position.y = 0.44;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.44, 0.05), alumMat);
      back.position.set(0, 0.68, -0.22);
      for (const lx of [-0.62, 0.62]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.42), steelDarkMat);
        leg.position.set(lx, 0.22, 0);
        bGrp.add(leg);
      }
      bGrp.add(seat, back);
      root.add(bGrp);
      addSolidRotatedBox(w.x, w.y + 0.45, w.z, 1.60, 0.90, 0.52, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.85, sz: 0.8 });
    }
    ambientSoundAnchors.push({ x: spawnWorld.x + cs * 2, y: 1.8, z: spawnWorld.z + cs * 2, kind: 'machinery_thrum' });
  }

  // Student Desk-Chair Rows & Green Chalkboards (Level 9 — School)
  if (def.id === 9) {
    const deskTopMat = new THREE.MeshStandardMaterial({ color: 0xb08a58, roughness: 0.62 });
    const chairSeatMat = new THREE.MeshStandardMaterial({ color: 0x3b526b, roughness: 0.72 });
    for (let i = 0; i < 6; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 4) * (Math.PI * 0.5);
      const dGrp = new THREE.Group();
      dGrp.position.set(w.x, w.y, w.z);
      dGrp.rotation.y = yaw;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.036, 0.48), deskTopMat);
      top.position.set(0, 0.72, -0.14);
      for (const lx of [-0.28, 0.28]) {
        for (const lz of [-0.32, 0.04]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.71, 6), steelDarkMat);
          leg.position.set(lx, 0.355, lz);
          dGrp.add(leg);
        }
      }
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.38), chairSeatMat);
      seat.position.set(0, 0.43, 0.32);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.36, 0.04), chairSeatMat);
      back.position.set(0, 0.66, 0.50);
      dGrp.add(top, seat, back);
      root.add(dGrp);
      addSolidRotatedBox(w.x, w.y + 0.44, w.z, 0.72, 0.88, 1.02, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.0, sz: 1.25 });
    }
    const chalkMat = new THREE.MeshStandardMaterial({ color: 0x1e3a2b, roughness: 0.82 });
    for (const sp of findWallMounts(5)) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.88, 0.04), chalkMat);
      board.position.set(sp.x, sp.y + 1.42, sp.z);
      board.rotation.y = sp.rotY;
      root.add(board);
    }
  }

  // Overhead Cable-Ladder Trays & Perforated Floor Grates (Level 10 Server Facility & Level 27 Lab)
  if (def.id === 10 || def.id === 27) {
    const trayMat = new THREE.MeshStandardMaterial({ color: 0xc9962a, roughness: 0.42, metalness: 0.55 });
    const trayMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, n * cs * 0.65), trayMat);
    const midY = (ceilH[Math.floor(n / 2)]?.[Math.floor(n / 2)] || wh) - 0.38;
    if (midY >= 2.3) {
      trayMesh.position.set(0, midY, 0);
      root.add(trayMesh);
      ambientSoundAnchors.push({ x: 0, y: midY, z: 0, kind: 'machinery_thrum' });
    }
  }

  // Pulsing Red Emergency Rotary Beacons (Level 11 Red Factory)
  if (def.id === 11) {
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    for (const sp of findWallMounts(5)) {
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 12), beaconMat);
      beacon.position.set(sp.x, Math.min(sp.cy - 0.25, sp.y + 2.2), sp.z);
      root.add(beacon);
      animatedProps.push({
        mesh: beacon,
        kind: 'beacon',
        baseY: beacon.position.y,
        phase: rng() * Math.PI * 2,
        speed: 2.2,
      });
    }
  }

  // Vinyl Airport Gate Seating Rows & Abandoned Rolling Suitcases (Level 14 Airport)
  if (def.id === 14) {
    const seatMat14 = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.58 });
    const bagMatA = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.44, metalness: 0.25 });
    const bagMatB = new THREE.MeshStandardMaterial({ color: 0x7c2d2d, roughness: 0.44, metalness: 0.22 });
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const rowGrp = new THREE.Group();
      rowGrp.position.set(w.x, w.y, w.z);
      rowGrp.rotation.y = yaw;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, 0.12), steelDarkMat);
      beam.position.y = 0.34;
      rowGrp.add(beam);
      for (const sx of [-0.58, 0, 0.58]) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.44), seatMat14);
        seat.position.set(sx, 0.42, 0.04);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.06), seatMat14);
        back.position.set(sx, 0.66, -0.16);
        rowGrp.add(seat, back);
      }
      root.add(rowGrp);
      addSolidRotatedBox(w.x, w.y + 0.45, w.z, 1.82, 0.90, 0.52, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 2.0, sz: 0.85 });
    }
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const sGrp = new THREE.Group();
      sGrp.position.set(w.x, w.y, w.z);
      sGrp.rotation.y = rng() * Math.PI;
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.58, 0.24), i % 2 === 0 ? bagMatA : bagMatB);
      shell.position.y = 0.31;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.04), steelDarkMat);
      handle.position.set(0, 0.72, -0.07);
      sGrp.add(shell, handle);
      root.add(sGrp);
      addSolidBox(w.x, w.y + 0.35, w.z, 0.42, 0.70, 0.32);
    }
  }

  // Library Oak Reading Desks, Banker Lamps & Swaying Brass Reading Lanterns (Level 13)
  if (def.id === 13) {
    const oakMat13 = new THREE.MeshStandardMaterial({ color: 0x523118, roughness: 0.65 });
    const brassMat13 = new THREE.MeshStandardMaterial({ color: 0xc29b45, roughness: 0.32, metalness: 0.8 });
    const greenShade = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.35 });
    const bulbWarm = new THREE.MeshBasicMaterial({ color: 0xfde68a });
    const pageMat = new THREE.MeshStandardMaterial({ color: 0xe6dec8, roughness: 0.9 });

    for (let i = 0; i < 5; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const tGrp = new THREE.Group();
      tGrp.position.set(w.x, w.y, w.z);
      tGrp.rotation.y = yaw;
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.06, 0.82), oakMat13);
      top.position.y = 0.74;
      for (const lx of [-0.66, 0.66]) {
        for (const lz of [-0.32, 0.32]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.72, 0.07), oakMat13);
          leg.position.set(lx, 0.36, lz);
          tGrp.add(leg);
        }
      }
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.24), pageMat);
      book.position.set(-0.26, 0.79, 0.08);
      book.rotation.y = 0.18;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.04, 0.34, 8), brassMat13);
      stem.position.set(0.45, 0.93, -0.14);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.12, 8), greenShade);
      shade.rotation.z = Math.PI / 2;
      shade.position.set(0.45, 1.09, -0.10);
      tGrp.add(top, book, stem, shade);
      root.add(tGrp);
      addSolidRotatedBox(w.x, w.y + 0.42, w.z, 1.58, 0.84, 0.84, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.85, sz: 1.1 });

      // Suspended gently swaying brass chandelier lantern high above reading well
      const lanPivot = new THREE.Group();
      const topH = ceilH[c.gz]?.[c.gx] > w.y + 4.2 ? ceilH[c.gz][c.gx] : w.y + 6.4;
      lanPivot.position.set(w.x, topH, w.z);
      const dropLen = Math.min(2.6, Math.max(1.2, topH - w.y - 3.6));
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, dropLen, 6), brassMat13);
      chain.position.y = -dropLen * 0.5;
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), bulbWarm);
      lan.position.y = -dropLen;
      lanPivot.add(chain, lan);
      root.add(lanPivot);
      animatedProps.push({ mesh: lanPivot, kind: 'cable', baseY: topH, phase: rng() * Math.PI * 2, speed: 0.65 });
    }
  }

  // Rolling Arcade Bar Stools & Amusement Park Bunting + Slow Ride Motion (Levels 16 & 19)
  if (def.id === 16) {
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.42 });
    for (let i = 0; i < 6; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const stl = new THREE.Group();
      stl.position.set(w.x, w.y, w.z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 8, 14), steelDarkMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.22;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.60, 10), steelDarkMat);
      stem.position.y = 0.30;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 14), cushionMat);
      top.position.y = 0.62;
      stl.add(ring, stem, top);
      root.add(stl);
      addSolidBox(w.x, w.y + 0.34, w.z, 0.38, 0.68, 0.38);
    }
  }

  // Frozen Hanging Icicles (Level 17) & Mineral Cavern Stalactites (Level 23)
  if (def.id === 17 || def.id === 23) {
    const spikeMat =
      def.id === 17
        ? new THREE.MeshStandardMaterial({ color: 0xd6f3ff, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.82 })
        : new THREE.MeshStandardMaterial({ color: 0x4f4942, roughness: 0.88 });
    for (let i = 0; i < 16 && i < openCandidates.length; i++) {
      const c = openCandidates[i];
      const cy = ceilH[c.gz]?.[c.gx] ?? 0;
      const fy = floorH[c.gz]?.[c.gx] ?? 0;
      if (cy < fy + 3.2) continue;
      const wp = gridToWorld(c.gx, c.gz, n, cs);
      const len = Math.min(1.4, Math.max(0.55, cy - fy - 2.35));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14 + (i % 3) * 0.05, len, 7), spikeMat);
      cone.rotation.x = Math.PI;
      cone.position.set(wp.x + (rng() - 0.5) * cs * 0.5, cy - len * 0.5, wp.z + (rng() - 0.5) * cs * 0.5);
      root.add(cone);
    }
    if (def.id === 17) {
      ambientSoundAnchors.push({ x: spawnWorld.x, y: 2.0, z: spawnWorld.z + cs * 3, kind: 'wind_gust' });
    }
  }

  // Traffic Signals & Street Park Benches (Level 24 — Abandoned City)
  if (def.id === 24) {
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x3b2f24, roughness: 0.82 });
    const sigLampMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const bGrp = new THREE.Group();
      bGrp.position.set(w.x, w.y, w.z);
      bGrp.rotation.y = yaw;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.06, 0.44), benchMat);
      seat.position.y = 0.44;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.36, 0.05), benchMat);
      back.position.set(0, 0.66, -0.2);
      const sigHead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.18), sigLampMat);
      sigHead.position.set(0.95, 2.9, 0);
      const sigPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.9, 8), steelDarkMat);
      sigPole.position.set(0.95, 1.45, 0);
      bGrp.add(seat, back, sigHead, sigPole);
      root.add(bGrp);
      addSolidRotatedBox(w.x, w.y + 0.45, w.z, 1.5, 0.9, 0.5, yaw);
      addSolidRotatedBox(w.x + Math.cos(yaw) * 0.95, w.y + 1.45, w.z - Math.sin(yaw) * 0.95, 0.22, 2.9, 0.22, yaw);
      animatedProps.push({ mesh: sigHead, kind: 'beacon', baseY: w.y + 2.9, phase: i * 1.1, speed: 0.7 });
    }
  }

  // Abandoned Office Cubicle Partitions & CRT Workstations (Level 1 — The Yellow Office)
  if (def.id === 1) {
    const partitionMat = new THREE.MeshStandardMaterial({ color: 0x8a815e, roughness: 0.88 });
    const trimDark = new THREE.MeshStandardMaterial({ color: 0x3b382e, roughness: 0.6 });
    const crtPlastic = new THREE.MeshStandardMaterial({ color: 0xc2bea8, roughness: 0.54 });
    const screenDark = new THREE.MeshStandardMaterial({ color: 0x161b1c, roughness: 0.18, metalness: 0.35 });
    for (let i = 0; i < 6; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 4) * (Math.PI * 0.5);
      const cGrp = new THREE.Group();
      cGrp.position.set(w.x, w.y, w.z);
      cGrp.rotation.y = yaw;
      const wallBack = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.38, 0.08), partitionMat);
      wallBack.position.set(0, 0.69, -0.44);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.05, 0.72), trimDark);
      desk.position.set(0, 0.74, -0.06);
      const monBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.34), crtPlastic);
      monBox.position.set(-0.22, 0.94, -0.14);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.24, 0.02), screenDark);
      screen.position.set(-0.22, 0.95, 0.04);
      cGrp.add(wallBack, desk, monBox, screen);
      root.add(cGrp);
      addSolidRotatedBox(w.x, w.y + 0.68, w.z - 0.18, 1.58, 1.38, 0.88, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.013, z: w.z - 0.1, sx: 1.75, sz: 1.1 });
    }
  }

  // Chrome Pool Entry Railings & Towel Benches (Level 6 — The Poolrooms)
  if (def.id === 6) {
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd6e2e8, roughness: 0.16, metalness: 0.88 });
    const tileBenchMat = new THREE.MeshStandardMaterial({ color: 0xcbe3e6, roughness: 0.28 });
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const pGrp = new THREE.Group();
      pGrp.position.set(w.x, w.y, w.z);
      pGrp.rotation.y = yaw;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.42, 0.48), tileBenchMat);
      bench.position.y = 0.21;
      for (const rx of [-0.32, 0.32]) {
        const rail = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 8, 14, Math.PI), chromeMat);
        rail.rotation.y = Math.PI / 2;
        rail.position.set(rx, 0.58, 0.36);
        pGrp.add(rail);
      }
      pGrp.add(bench);
      root.add(pGrp);
      addSolidRotatedBox(w.x, w.y + 0.35, w.z, 1.5, 0.72, 0.82, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.012, z: w.z, sx: 1.7, sz: 1.0 });
    }
  }

  // Abandoned Hospital Steel Gurneys & Lab Observation Benches (Levels 12 & 27)
  if (def.id === 12 || def.id === 27) {
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.32, metalness: 0.76 });
    const padMat = new THREE.MeshStandardMaterial({
      color: def.id === 12 ? 0xdbe2e4 : 0x1e293b,
      roughness: 0.62,
    });
    for (let i = 0; i < 4; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const gGrp = new THREE.Group();
      gGrp.position.set(w.x, w.y, w.z);
      gGrp.rotation.y = yaw;
      const bed = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 1.85), padMat);
      bed.position.y = 0.78;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.06, 1.90), frameMat);
      deck.position.y = 0.68;
      for (const lx of [-0.34, 0.34]) {
        for (const lz of [-0.78, 0.78]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.68, 8), frameMat);
          leg.position.set(lx, 0.34, lz);
          gGrp.add(leg);
        }
      }
      gGrp.add(bed, deck);
      root.add(gGrp);
      addSolidRotatedBox(w.x, w.y + 0.45, w.z, 0.86, 0.92, 1.94, yaw);
      contactShadows.push({ x: w.x, y: w.y + 0.014, z: w.z, sx: 1.15, sz: 2.15 });
    }
  }

  // Cathedral Oak Nave Pews Flanking Corridor Sides (Level 29 — Black Cathedral)
  if (def.id === 29) {
    const pewMat = new THREE.MeshStandardMaterial({ color: 0x261a18, roughness: 0.72 });
    for (let i = 0; i < 6; i++) {
      const c = takeWideCell();
      if (!c) break;
      const w = worldAt(c);
      const yaw = (i % 2) * (Math.PI * 0.5);
      const pGrp = new THREE.Group();
      pGrp.position.set(w.x, w.y, w.z);
      pGrp.rotation.y = yaw;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.48), pewMat);
      seat.position.y = 0.46;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.68, 0.08), pewMat);
      back.position.set(0, 0.78, -0.20);
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.54), pewMat);
      sideL.position.set(-0.88, 0.475, 0);
      const sideR = sideL.clone();
      sideR.position.x = 0.88;
      pGrp.add(seat, back, sideL, sideR);
      root.add(pGrp);
      addSolidRotatedBox(w.x, w.y + 0.5, w.z, 1.84, 1.0, 0.58, yaw);
    }
  }

  // Orbiting Reality Rings & Levitating Concrete Slabs (Levels 25, 28, 30)
  if (def.id === 25 || def.id === 28 || def.id === 30) {
    const shardMat =
      def.id === 28
        ? new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.35 })
        : new THREE.MeshStandardMaterial({
            color: def.id === 25 ? 0x6b2020 : 0x525866,
            emissive: def.id === 25 ? 0x3b0a0a : 0x161a26,
            emissiveIntensity: 0.45,
            roughness: 0.5,
          });
    for (let i = 0; i < 6 && i < openCandidates.length; i++) {
      const c = openCandidates[i];
      const w = worldAt(c);
      const h = ceilH[c.gz]?.[c.gx] || wh;
      if (h > 0 && h < w.y + 4.0) continue;
      const shard = new THREE.Mesh(
        def.id === 30 ? new THREE.TorusGeometry(0.95, 0.06, 8, 24) : new THREE.OctahedronGeometry(0.45, 0),
        shardMat,
      );
      const sy = w.y + 3.4 + (i % 3) * 0.65;
      shard.position.set(w.x, sy, w.z);
      root.add(shard);
      animatedProps.push({
        mesh: shard,
        kind: 'fan',
        baseY: sy,
        phase: rng() * Math.PI * 2,
        speed: 0.25 + (i % 3) * 0.08,
      });
    }
  }

  // Hanging Forest Vines, Desert Ruin Banners, Amusement Park Pennants & Temple Braziers (Levels 15, 18, 19, 26)
  if (def.id === 15 || def.id === 18 || def.id === 19 || def.id === 26) {
    const col = def.id === 15 ? 0x2d5a2e : def.id === 18 ? 0x9c7246 : def.id === 19 ? 0xf43f5e : 0xf59e0b;
    const mat =
      def.id === 26
        ? new THREE.MeshBasicMaterial({ color: col })
        : new THREE.MeshStandardMaterial({ color: col, roughness: 0.78 });
    for (let i = 0; i < 6 && i < openCandidates.length; i++) {
      const c = openCandidates[i];
      const w = worldAt(c);
      if (def.id === 26) {
        const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mat);
        ember.position.set(w.x + 0.55, w.y + 0.85, w.z - 0.55);
        root.add(ember);
        animatedProps.push({ mesh: ember, kind: 'beacon', baseY: w.y + 0.85, phase: i * 1.2, speed: 1.4 });
      } else {
        const sw = new THREE.Group();
        const hangY = Math.min((ceilH[c.gz]?.[c.gx] || 0) > 2.8 ? ceilH[c.gz][c.gx] : w.y + 4.2, w.y + 4.4);
        sw.position.set(w.x, hangY, w.z);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.04), mat);
        strip.position.y = -0.68;
        sw.add(strip);
        root.add(sw);
        animatedProps.push({ mesh: sw, kind: 'cable', baseY: hangY, phase: rng() * Math.PI * 2, speed: 0.85 });
      }
    }
  }

  // Ensure every single level 0..30 has at least 4 believable localized 3D ambient sound emitters
  let aTry = 0;
  while (ambientSoundAnchors.length < 4 && aTry < openCandidates.length) {
    const c = openCandidates[aTry++];
    const w = worldAt(c);
    const kind: AmbientSoundAnchor['kind'] =
      def.id === 13 || def.id === 5 || def.id === 22 || def.id === 24
        ? 'elevator_chime'
        : def.id === 15 || def.id === 17 || def.id === 18 || def.id === 19 || def.id >= 25
          ? 'wind_gust'
          : def.id === 4 || def.id === 20 || def.id === 26
            ? 'pipe_clink'
            : 'vent_tick';
    ambientSoundAnchors.push({ x: w.x, y: w.y + 2.2, z: w.z, kind });
  }

  // =========================================================================
  // 6. VAST DISTANT HORIZON SILHOUETTE ARCHITECTURE (OPEN / COLOSSAL LEVELS)
  // =========================================================================
  const hasVista =
    def.id === 4 || def.id === 5 || def.id === 13 || def.id === 14 || def.id === 15 || def.id === 18 ||
    def.id === 19 || def.id === 23 || def.id === 24 || def.id === 25 || def.id === 26 || def.id === 28 ||
    def.id === 29 || def.id === 30;
  if (hasVista) {
    const vistaMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.palette.fogColor).lerp(new THREE.Color(def.palette.wallColor), 0.22),
    });
    const vistaCount = 32;
    const vInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), vistaMat, vistaCount);
    vInst.name = 'distant_horizon_vista';
    const baseRadius = n * cs * 0.5 + 16;
    for (let i = 0; i < vistaCount; i++) {
      const ang = (i / vistaCount) * Math.PI * 2 + 0.09;
      const dist = baseRadius + (i % 4) * 9.5;
      const h =
        def.id === 24 || def.id === 14 || def.id === 29
          ? 24 + (i % 5) * 9
          : def.id === 13 || def.id === 28 || def.id === 30
            ? 28 + (i % 3) * 10
            : 14 + (i % 4) * 6;
      const w = 4.5 + (i % 3) * 2.8;
      dummy.position.set(Math.cos(ang) * dist, h * 0.35 - 4, Math.sin(ang) * dist);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      vInst.setMatrixAt(i, dummy.matrix);
    }
    vInst.instanceMatrix.needsUpdate = true;
    root.add(vInst);
  }
}
