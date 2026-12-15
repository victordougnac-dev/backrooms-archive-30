import type { AngledWall, CustomPillar, LevelDefinition, StairFlight, TileType } from '../types.ts';

export interface GeneratedArchitecture {
  grid: TileType[][];
  floorH: number[][];
  ceilH: number[][];
  angledWalls: AngledWall[];
  customPillars: CustomPillar[];
  stairFlights: StairFlight[];
  spawnCell: { gx: number; gz: number };
  exitCell: { gx: number; gz: number };
  sampleFloorHeight: (x: number, z: number) => number;
  sampleCeilHeight: (x: number, z: number) => number;
}

export function createFloorHeightSampler(
  grid: TileType[][],
  floorH: number[][],
  n: number,
  cs: number,
): (x: number, z: number) => number {
  const half = (n * cs) / 2;
  const clampIdx = (v: number) => Math.max(0, Math.min(n - 1, v));
  return (x: number, z: number): number => {
    const px = clampIdx(Math.floor((x + half) / cs));
    const pz = clampIdx(Math.floor((z + half) / cs));
    const baseH = floorH[pz][px];

    const fx = (x + half) / cs - 0.5;
    const fz = (z + half) / cs - 0.5;
    const i0 = clampIdx(Math.floor(fx));
    const j0 = clampIdx(Math.floor(fz));
    const i1 = clampIdx(i0 + 1);
    const j1 = clampIdx(j0 + 1);
    const tx = Math.max(0, Math.min(1, fx - i0));
    const tz = Math.max(0, Math.min(1, fz - j0));

    const pick = (ci: number, cj: number) => {
      if (grid[cj][ci] === 1) return baseH;
      const h = floorH[cj][ci];
      return Math.abs(h - baseH) <= 1.25 ? h : baseH;
    };

    const h00 = pick(i0, j0);
    const h10 = pick(i1, j0);
    const h01 = pick(i0, j1);
    const h11 = pick(i1, j1);
    const top = h00 * (1 - tx) + h10 * tx;
    const bot = h01 * (1 - tx) + h11 * tx;
    return top * (1 - tz) + bot * tz;
  };
}

export function createCeilHeightSampler(
  ceilH: number[][],
  n: number,
  cs: number,
): (x: number, z: number) => number {
  const half = (n * cs) / 2;
  return (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(n - 1, Math.floor((x + half) / cs)));
    const gz = Math.max(0, Math.min(n - 1, Math.floor((z + half) / cs)));
    return ceilH[gz][gx];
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

export function generateLevelArchitecture(
  def: LevelDefinition,
  rng: () => number,
): GeneratedArchitecture {
  const n = def.gridSize;
  const cs = def.cellSize;
  const wh = def.wallHeight;
  const half = (n * cs) / 2;
  const mid = Math.floor(n / 2);

  const grid: TileType[][] = Array.from({ length: n }, () => Array<TileType>(n).fill(1));
  const floorH: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  const ceilH: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(wh));
  const angledWalls: AngledWall[] = [];
  const customPillars: CustomPillar[] = [];
  const stairFlights: StairFlight[] = [];

  const g2w = (gx: number, gz: number) => ({
    x: gx * cs + cs * 0.5 - half,
    z: gz * cs + cs * 0.5 - half,
  });

  const clampI = (v: number, lo = 1, hi = n - 2) => Math.max(lo, Math.min(hi, Math.round(v)));

  const carveRect = (
    x0: number, z0: number, x1: number, z1: number,
    fY = 0, cY = wh, tile: TileType = 0,
  ) => {
    const ax0 = clampI(Math.min(x0, x1)), ax1 = clampI(Math.max(x0, x1));
    const az0 = clampI(Math.min(z0, z1)), az1 = clampI(Math.max(z0, z1));
    for (let gz = az0; gz <= az1; gz++) {
      for (let gx = ax0; gx <= ax1; gx++) {
        grid[gz][gx] = tile;
        floorH[gz][gx] = fY;
        ceilH[gz][gx] = cY === 0 ? 0 : Math.max(fY + 2.15, cY);
      }
    }
  };

  const carveAllOpen = (fY = 0, cY = wh, tile: TileType = 0) => {
    carveRect(1, 1, n - 2, n - 2, fY, cY, tile);
  };

  const carveCircle = (
    cx: number, cz: number, r: number,
    fY = 0, cY = wh, wallRim = false, tile: TileType = 0,
  ) => {
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        const d = Math.hypot(gx - cx, gz - cz);
        if (d <= r) {
          grid[gz][gx] = tile;
          floorH[gz][gx] = fY;
          ceilH[gz][gx] = cY === 0 ? 0 : Math.max(fY + 2.15, cY);
        } else if (wallRim && d <= r + 1.15 && d > r) {
          grid[gz][gx] = 1;
        }
      }
    }
  };

  const carveCorridor = (
    x0: number, z0: number, x1: number, z1: number,
    halfW: number, h0: number, h1: number, cY: number,
  ) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = Math.round(x0 + (x1 - x0) * t);
      const cz = Math.round(z0 + (z1 - z0) * t);
      const fY = h0 + (h1 - h0) * t;
      for (let dz = -halfW; dz <= halfW; dz++) {
        for (let dx = -halfW; dx <= halfW; dx++) {
          const gx = clampI(cx + dx), gz = clampI(cz + dz);
          grid[gz][gx] = 0;
          floorH[gz][gx] = fY;
          ceilH[gz][gx] = cY === 0 ? 0 : Math.max(fY + 2.15, cY);
        }
      }
    }
  };

  const carveRampRect = (
    x0: number, z0: number, x1: number, z1: number,
    hStart: number, hEnd: number, axis: 'x' | 'z', cY: number,
  ) => {
    const ax0 = clampI(Math.min(x0, x1)), ax1 = clampI(Math.max(x0, x1));
    const az0 = clampI(Math.min(z0, z1)), az1 = clampI(Math.max(z0, z1));
    for (let gz = az0; gz <= az1; gz++) {
      for (let gx = ax0; gx <= ax1; gx++) {
        const t = axis === 'z'
          ? (az1 === az0 ? 0 : (gz - az0) / (az1 - az0))
          : (ax1 === ax0 ? 0 : (gx - ax0) / (ax1 - ax0));
        const fY = hStart + (hEnd - hStart) * t;
        grid[gz][gx] = 0;
        floorH[gz][gx] = fY;
        ceilH[gz][gx] = cY === 0 ? 0 : Math.max(fY + 2.15, cY);
      }
    }
  };

  const carveStairRect = (
    x0: number, z0: number, x1: number, z1: number,
    hStart: number, hEnd: number, axis: 'x' | 'z', cY: number, steps = 9,
  ) => {
    carveRampRect(x0, z0, x1, z1, hStart, hEnd, axis, cY);
    const ax0 = clampI(Math.min(x0, x1)), ax1 = clampI(Math.max(x0, x1));
    const az0 = clampI(Math.min(z0, z1)), az1 = clampI(Math.max(z0, z1));
    stairFlights.push({ x0: ax0, z0: az0, x1: ax1, z1: az1, hStart, hEnd, axis, steps });
  };

  const addAngled = (
    gx1: number, gz1: number, gx2: number, gz2: number,
    bottomY: number, height: number, thickness = 0.36, color?: number,
  ) => {
    const p1 = g2w(gx1, gz1);
    const p2 = g2w(gx2, gz2);
    angledWalls.push({ x1: p1.x, z1: p1.z, x2: p2.x, z2: p2.z, bottomY, height, thickness, color });
  };

  const addCurvedWall = (
    cx: number, cz: number, radiusTiles: number,
    startDeg: number, endDeg: number, segs: number,
    bottomY: number, height: number, thickness = 0.34, color?: number,
  ) => {
    const cWorld = g2w(cx, cz);
    const rMeters = radiusTiles * cs;
    for (let i = 0; i < segs; i++) {
      const a0 = ((startDeg + ((endDeg - startDeg) * i) / segs) * Math.PI) / 180;
      const a1 = ((startDeg + ((endDeg - startDeg) * (i + 1)) / segs) * Math.PI) / 180;
      angledWalls.push({
        x1: cWorld.x + Math.cos(a0) * rMeters,
        z1: cWorld.z + Math.sin(a0) * rMeters,
        x2: cWorld.x + Math.cos(a1) * rMeters,
        z2: cWorld.z + Math.sin(a1) * rMeters,
        bottomY, height, thickness, color,
      });
    }
  };

  const addPillar = (
    gx: number, gz: number,
    shape: CustomPillar['shape'],
    radius: number, height: number, color?: number,
  ) => {
    const ix = clampI(gx), iz = clampI(gz);
    grid[iz][ix] = 2;
    const wp = g2w(ix, iz);
    customPillars.push({
      gx: ix, gz: iz, x: wp.x, z: wp.z,
      bottomY: floorH[iz][ix], height, radius: Math.min(cs * 0.34, radius), shape, color,
    });
  };

  let spawnCell = { gx: mid, gz: 2 };
  let exitCell = { gx: mid, gz: n - 3 };

  const id = def.id;

  if (id === -1 || def.archetype === 'test_room') {
    // TEST ROOM: Split-level M.E.G. chamber — sunken pool pit, raised observation deck, low maintenance squeeze tunnel, diagonal acoustic baffle
    carveAllOpen(0, 6.2, 0);
    carveRect(2, 5, 5, 11, -0.6, 5.4, 3); // sunken water bay on west
    carveRampRect(5, 5, 6, 11, -0.6, 0, 'x', 5.8);
    carveRect(n - 6, 3, n - 2, n - 4, 1.35, 6.4, 0); // raised east observation deck
    carveRampRect(n - 8, n - 6, n - 6, n - 4, 0, 1.35, 'x', 6.2); // east access ramp
    carveRect(1, 1, 5, 4, 0, 2.25, 0); // low compressed NW corner alcove
    addAngled(7, 6, 10, 9, 0, 3.8, 0.34);
    addPillar(8, 8, 'octagon', 0.85, 6.2);
    addPillar(5, 13, 'round', 0.42, 6.2);
    addPillar(11, 3, 'square', 0.58, 3.2);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: n - 3, gz: n - 3 };
  } else if (id === 0) {
    // LEVEL 0 — The Lobby: claustrophobic damp entry opening into vast interconnected Backrooms office bays, double-height rotunda & lower basement wing
    carveRect(2, 2, 8, 7, 0, 2.55, 0); // damp low ceiling entry vestibule
    carveCorridor(8, 4, 14, 5, 1, 0, 0, 2.75);
    carveRect(9, 2, n - 3, n - 10, 0, 4.9, 0); // colossal main office expanse
    carveCircle(mid + 1, mid, 6.4, 0, 7.8, false, 0); // double-height central atrium
    carveRect(10, mid + 3, n - 3, n - 3, 0, 4.6, 0); // asymmetrical L-wing south
    carveRect(2, 13, 9, n - 3, -0.85, 4.4, 0); // sunken stagnant basement carpet wing
    carveRampRect(8, 14, 12, 17, -0.85, 0, 'x', 5.2);
    // Iconic Backrooms partial sheetrock partition walls (creating layered doorways & vanishing hallways)
    for (let gx = 12; gx <= n - 6; gx++) {
      if (gx !== 15 && gx !== 16 && gx !== 21 && gx !== 22) grid[8][gx] = 1;
    }
    for (let gz = 10; gz <= n - 6; gz++) {
      if (gz !== 14 && gz !== 15 && gz !== 19 && gz !== 20) grid[gz][n - 8] = 1;
    }
    addAngled(11, 6, 15, 5, 0, 4.9, 0.36);
    addAngled(15, 12, 19, 15, 0, 7.6, 0.36);
    // Asymmetric irregular pillars
    addPillar(11, 11, 'square', 0.62, 7.8);
    addPillar(17, 11, 'square', 0.48, 7.8);
    addPillar(5, 18, 'round', 0.55, 4.4);
    addPillar(n - 6, n - 6, 'octagon', 0.78, 4.6);
    spawnCell = { gx: 3, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 1) {
    // LEVEL 1 — The Yellow Office: staggered massive wings — open atrium bays, curved partition, executive stairwell & upper mezzanine
    carveRect(2, 2, 12, 8, 0, 3.4, 0);
    carveCorridor(10, 5, 16, 5, 0, 0, 0, 2.55);
    carveCircle(mid + 1, mid, 7.4, -0.7, 6.8, false, 0);
    carveRampRect(10, mid - 2, 13, mid + 1, 0, -0.7, 'x', 5.8);
    carveRect(n - 9, 2, n - 2, n - 4, 1.75, 6.8, 0);
    carveStairRect(n - 11, 4, n - 8, 9, 0, 1.75, 'z', 6.4, 8);
    carveRect(2, n - 10, 12, n - 2, 0, 3.6, 0);
    carveCorridor(6, 7, 6, n - 9, 1, 0, 0, 2.8);
    carveRampRect(11, n - 6, n - 8, n - 4, 0, 1.75, 'x', 5.4);
    // Partial interior office partitions with wide open passages
    for (let gz = 3; gz <= 7; gz++) {
      if (gz !== 5) grid[gz][8] = 1;
    }
    for (let gx = 4; gx <= 10; gx++) {
      if (gx !== 6 && gx !== 7) grid[n - 6][gx] = 1;
    }
    addCurvedWall(mid + 1, mid, 4.5, 20, 125, 5, -0.7, 4.2, 0.30);
    addAngled(4, 12, 8, 15, 0, 3.6, 0.32);
    addPillar(mid - 3, mid - 2, 'square', 0.44, 7.5);
    addPillar(mid + 4, mid + 3, 'square', 0.78, 7.5);
    addPillar(5, n - 4, 'octagon', 0.56, 3.6);
    spawnCell = { gx: 3, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 2) {
    // LEVEL 2 — The Flooded Basement: compact 23x23 network descending down steep ramps from dry brick pipes to -1.5m deep flooded cisterns under 6.8m shafts
    carveRect(2, 2, 9, 6, 0.8, 3.2, 0);
    carveCorridor(8, 5, 14, 5, 0, 0.8, 0.8, 2.2);
    carveStairRect(4, 6, 7, 10, 0.8, -1.4, 'z', 3.4, 10);
    carveCircle(mid, mid + 1, 6.2, -1.4, 7.0, false, 3);
    carveRect(2, 11, 8, n - 3, -1.4, 2.35, 3);
    carveRect(n - 7, 8, n - 2, n - 3, 0.2, 4.0, 0);
    carveRampRect(mid + 1, mid + 2, n - 6, mid + 5, -1.4, 0.2, 'x', 5.4);
    addCurvedWall(mid, mid + 1, 3.6, 195, 315, 5, -1.4, 6.5, 0.38);
    addAngled(mid - 3, mid - 1, mid - 1, mid + 3, -1.4, 6.8, 0.42);
    addPillar(11, 13, 'round', 0.52, 8.4);
    addPillar(15, 10, 'square', 0.78, 8.4);
    addPillar(5, 17, 'round', 0.36, 3.8);
    spawnCell = { gx: 4, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 3) {
    // LEVEL 3 — The Endless Hotel: L-shaped velvet wings, asymmetrical grand circular Ballroom (9.2m ceil + curved balcony screen), grand staircase & raised mezzanine
    carveRect(2, 2, 10, 7, 0, 3.4, 0);
    carveCorridor(3, 7, 3, n - 4, 1, 0, 0.8, 2.55);
    carveCircle(mid + 1, mid, 7.4, -0.4, 9.2, false, 0);
    carveRampRect(9, mid - 1, 13, mid + 1, 0, -0.4, 'x', 6.5);
    carveRect(n - 8, 2, n - 2, n - 3, 1.85, 9.2, 0);
    carveStairRect(mid + 3, 4, n - 8, 6, -0.4, 1.85, 'x', 9.0, 10);
    carveRect(8, n - 6, n - 5, n - 2, 0.8, 3.5, 0);
    carveRampRect(n - 7, n - 8, n - 5, n - 6, 1.85, 0.8, 'z', 5.2);
    addCurvedWall(mid + 1, mid, 5.2, 210, 340, 6, -0.4, 8.8, 0.34);
    addAngled(7, n - 8, 10, n - 5, 0.8, 3.5, 0.35);
    addPillar(mid - 2, mid - 3, 'round', 0.44, 9.6);
    addPillar(mid + 4, mid + 3, 'taper', 0.62, 9.6);
    addPillar(mid - 4, mid + 4, 'octagon', 0.78, 9.6);
    spawnCell = { gx: 4, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 4) {
    // LEVEL 4 — The Parking Structure: beveled octagonal spiral decks + central 11m exhaust well + asymmetric curved ramp wall
    carveCircle(mid, mid, mid - 1.2, 0, 2.8, false, 0); // non-rectangular beveled octagonal outer footprint!
    carveRect(7, 7, n - 8, n - 8, 0, 11.2, 0);
    carveRampRect(4, 3, n - 5, 6, 0, 1.2, 'x', 2.9);
    carveRampRect(n - 6, 6, n - 3, n - 5, 1.2, 2.2, 'z', 3.4);
    carveRampRect(4, n - 6, n - 5, n - 3, 2.8, 2.2, 'x', 3.6);
    carveRampRect(2, 6, 5, n - 7, 0, 2.8, 'z', 3.8);
    carveStairRect(11, n - 9, 15, n - 7, 0, 2.3, 'z', 6.5, 9);
    for (let x = 7; x <= n - 8; x++) if (x !== 12 && x !== n - 12) grid[7][x] = 1;
    addCurvedWall(mid, mid, 5.5, 35, 145, 5, 0, 10.2, 0.45);
    addAngled(n - 11, 10, n - 8, 14, 0, 9.8, 0.48);
    addPillar(9, 9, 'square', 0.85, 11.2);
    addPillar(n - 10, 19, 'square', 0.62, 11.2);
    addPillar(17, n - 11, 'octagon', 0.94, 11.2);
    addPillar(5, 11, 'square', 0.48, 4.2);
    spawnCell = { gx: 5, gz: 4 };
    exitCell = { gx: 6, gz: n - 5 };
  } else if (id === 5) {
    // LEVEL 5 — The Abandoned Shopping Mall: cruciform/T-winged non-rectangular atrium + upper balcony overlooking sunken fountain + twin staircases & curved rotunda wall
    carveCircle(mid, mid, mid - 2.2, 2.1, 10.2, false, 0); // circular outer concourse plaza
    carveRect(2, mid - 6, n - 3, mid + 6, 2.1, 9.8, 0); // long east-west wing
    carveRect(mid - 7, 2, mid + 7, n - 3, 2.1, 10.6, 0); // north-south entry-exit gallery
    carveRect(10, 9, n - 11, n - 10, -0.8, 12.2, 0); // deep sunken center atrium (keeps wide circular upper balcony perimeter)
    carveCircle(mid, mid, 3.2, -0.35, 12.2, false, 3);
    carveStairRect(6, mid - 2, 10, mid + 2, 2.1, -0.8, 'x', 10.0, 11);
    carveStairRect(n - 11, mid - 2, n - 7, mid + 2, -0.8, 2.1, 'x', 10.0, 11);
    carveRect(mid - 6, 2, mid + 6, 4, 2.1, 2.25, 0); // low back-of-house security corridor
    addCurvedWall(mid, mid, 6.5, 195, 290, 5, 2.1, 6.8, 0.32);
    addAngled(n - 11, n - 10, n - 14, n - 13, -0.8, 5.2, 0.34);
    addPillar(10, 11, 'round', 0.55, 12.6);
    addPillar(n - 10, n - 12, 'round', 0.68, 12.6);
    addPillar(mid + 6, 9, 'octagon', 0.78, 12.6);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 6) {
    // LEVEL 6 — The Poolrooms: non-rectangular double-rotunda cloverleaf bathhouse, curved colonnade screen, sunken deep plunge (-1.55m -> 15.5m dome), low 2.2m tiled squeeze alley
    carveCircle(mid, mid - 2, 10.5, 0, 9.2, false, 0); // grand circular tiled pool dome
    carveCircle(mid + 3, mid + 5, 7.8, -0.85, 11.8, false, 3); // offset south bath annex (asymmetrical silhouette)
    carveCircle(mid, mid, 4.2, -1.55, 15.5, false, 3); // deep plunge dome shaft
    carveCorridor(mid, 2, mid, mid - 4, 2, 0, 0, 6.2); // north entry terrace
    carveCorridor(mid, n - 3, mid, mid + 5, 2, 0, -0.85, 8.8); // south stepped exit gallery
    carveCorridor(3, 5, mid - 2, mid - 2, 1, 0.6, 0.6, 8.2);
    carveRampRect(6, 7, 9, 10, 0, -0.85, 'z', 8.5);
    carveRampRect(mid - 3, mid, mid + 3, mid, -0.85, -1.55, 'x', 14.5);
    carveRect(n - 7, 8, n - 2, n - 8, -0.85, 1.45, 3); // tight low water tunnel east (2.3m above water)
    carveCorridor(n - 9, 11, n - 7, 11, 1, -0.85, -0.85, 3.4);
    addCurvedWall(mid, mid - 2, 6.8, -20, 110, 6, -0.85, 9.0, 0.38);
    addPillar(8, 11, 'round', 0.68, 10.5);
    addPillar(n - 9, 14, 'octagon', 0.90, 12.0);
    addPillar(11, n - 8, 'round', 0.56, 11.5);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 7) {
    // LEVEL 7 — The Abandoned Waterpark: irregular figure-eight complex — high curved slide tower (+2.75m), meandering canal, sunken wave basin (-1.2m), vaulted 13m roof
    carveCircle(10, 9, 7.5, -0.4, 12.2, false, 0); // north curved slide dome
    carveCircle(10, 9, 4.2, 2.75, 13.0, false, 0); // elevated slide tower
    carveStairRect(3, 6, 7, 8, -0.4, 1.2, 'x', 11.5, 6);
    carveStairRect(7, 4, 10, 6, 1.2, 2.75, 'z', 11.5, 6);
    carveRect(n - 11, 2, n - 3, 13, 0.8, 3.0, 0); // NE low locker pavilion
    carveRampRect(n - 11, 11, n - 6, 14, 0.8, -0.4, 'z', 6.5);
    carveCircle(mid + 1, n - 10, 9.5, -1.2, 13.0, false, 3); // vast south circular wave basin
    carveCorridor(mid, 12, mid + 1, n - 12, 2, -0.4, -1.2, 12.0); // central connecting ramp bridge
    carveRampRect(n - 6, mid - 1, n - 3, mid + 5, -0.4, -1.2, 'z', 7.5);
    addCurvedWall(mid + 1, n - 10, 5.4, 10, 140, 6, -1.2, 8.5, 0.36);
    addPillar(18, 9, 'round', 0.88, 12.8);
    addPillar(10, n - 7, 'octagon', 0.62, 13.5);
    addPillar(n - 8, n - 10, 'taper', 0.72, 13.5);
    spawnCell = { gx: 6, gz: 4 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 8) {
    // LEVEL 8 — The Underground Subway: offset twin tunnel arms (non-rectangular staggered Z-layout), deep -1.4m tracks, +0.5m platforms, +2.4m overhead skybridge stairways
    carveRect(2, 2, n - 5, 10, 0.5, 6.2, 0); // wide north platform wing shifted west
    carveRect(5, n - 11, n - 3, n - 3, 0.5, 6.2, 0); // offset south platform wing shifted east
    carveRect(3, 10, n - 4, n - 11, -1.4, 8.5, 0); // deep twin subterranean tracks
    carveRampRect(3, 8, 6, 12, 0.5, -1.4, 'z', 5.5);
    carveRampRect(n - 7, n - 13, n - 4, n - 9, -1.4, 0.5, 'z', 5.5);
    carveRect(mid - 3, 6, mid + 3, n - 7, 2.4, 5.4, 0); // elevated overpass skybridge
    carveStairRect(mid - 6, 4, mid - 2, 7, 0.5, 2.4, 'x', 5.8, 7);
    carveStairRect(mid + 2, n - 8, mid + 6, n - 5, 2.4, 0.5, 'x', 5.8, 7);
    for (let gx = 6; gx < n - 3; gx++) if (Math.abs(gx - mid) > 3) grid[mid][gx] = 1;
    addCurvedWall(mid, mid, 6.0, 15, 75, 4, -1.4, 6.5, 0.40);
    addAngled(6, 12, 10, 15, -1.4, 6.0, 0.42);
    addPillar(8, 5, 'square', 0.42, 6.2);
    addPillar(n - 9, n - 5, 'octagon', 0.54, 6.2);
    addPillar(mid - 4, mid + 4, 'round', 0.48, 9.6);
    spawnCell = { gx: 4, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 9) {
    // LEVEL 9 — The Abandoned School: L-shaped classroom corridor, circular rotunda, -1.0m gym pit + stepped +1.4m bleacher stairs, 2.25m subterranean archive
    carveRect(2, 2, 11, n - 3, 0, 3.2, 0);
    for (let gz = 7; gz < n - 5; gz += 6) {
      for (let gx = 1; gx <= 11; gx++) if (gx !== 6 && gx !== 7) grid[gz][gx] = 1;
    }
    carveCircle(13, 5, 4.4, 0, 5.6, false, 0);
    carveRect(15, 4, n - 3, mid + 2, -1.0, 9.8, 0);
    carveRect(n - 5, 4, n - 2, mid + 2, 1.4, 9.8, 0);
    carveStairRect(n - 7, 6, n - 5, 11, -1.0, 1.4, 'x', 9.2, 8); // bleacher steps
    carveRampRect(13, 8, 16, 11, 0, -1.0, 'x', 6.5);
    carveRect(11, mid + 3, n - 3, n - 3, 0, 3.6, 0);
    carveRampRect(11, mid + 1, 15, mid + 3, 0, -1.0, 'z', 7.0);
    carveRampRect(n - 6, mid + 1, n - 3, mid + 5, 1.4, 0, 'z', 7.5);
    carveRect(2, n - 8, 9, n - 2, -0.8, 1.45, 0);
    carveRampRect(7, n - 9, 10, n - 6, 0, -0.8, 'z', 2.8);
    addCurvedWall(13, 5, 3.2, 180, 300, 4, 0, 5.4, 0.28);
    addAngled(4, 10, 9, 13, 0, 3.2, 0.30);
    addPillar(19, 10, 'square', 0.65, 10.6);
    addPillar(15, n - 6, 'round', 0.45, 3.6);
    spawnCell = { gx: 13, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 10) {
    // LEVEL 10 — The Infinite Server Facility: octagonal circular core dome flanked by asymmetric staggered data bays & 2.2m low cable crawlways (no uniform rect shell)
    carveCircle(mid, mid, 9.5, 1.5, 5.2, false, 0); // circular core complex
    carveRect(mid - 5, 2, mid + 6, 8, 1.5, 3.7, 0); // tight north entry wing
    carveRect(mid - 6, n - 9, mid + 5, n - 3, 1.5, 3.7, 0); // offset south exit wing
    carveRect(2, mid - 5, 9, mid + 4, 1.5, 2.25, 0); // compressed west server bay
    carveCircle(mid, mid, 6.2, -1.2, 12.5, false, 0); // deep cryogenic cooling pit
    carveStairRect(mid - 2, 5, mid + 2, 9, 1.5, -1.2, 'z', 10.5, 10);
    addCurvedWall(mid, mid, 4.4, 30, 160, 5, -1.2, 11.0, 0.36);
    addAngled(n - 8, 7, n - 11, 10, 1.5, 5.0, 0.36);
    addPillar(mid - 4, mid + 3, 'square', 0.64, 13.0);
    addPillar(mid + 5, mid - 3, 'octagon', 0.78, 13.0);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 11) {
    // LEVEL 11 — The Red Factory: massive asymmetrical cruciform foundry — towering 19.5m smoke vault, -1.4m sunken furnace trench, +2.2m overhead walkways, 2.2m north boiler pipe
    carveRect(3, 7, n - 4, n - 9, 2.2, 17.5, 0); // soaring E-W foundry bay
    carveRect(9, 2, n - 8, n - 3, 2.2, 19.5, 0); // off-center N-S crane bay (barely visible 19.5m roof!)
    carveRect(7, 8, n - 8, n - 10, -1.4, 19.5, 0); // sunken red smelter pit
    carveStairRect(4, 9, 8, 12, 2.2, -1.4, 'x', 16.0, 12);
    carveRampRect(n - 9, n - 13, n - 4, n - 9, -1.4, 2.2, 'x', 16.0);
    carveRect(9, 2, n - 8, 4, 2.2, 4.42, 0); // compressed boiler flue tunnel
    for (let gx = 10; gx < n - 8; gx++) if (gx !== mid && gx !== 11) grid[5][gx] = 1;
    addCurvedWall(mid, mid, 5.0, 180, 270, 4, -1.4, 16.5, 0.44);
    addAngled(n - 11, n - 12, n - 15, n - 16, -1.4, 16.5, 0.44);
    addPillar(11, mid + 4, 'octagon', 0.92, 19.5);
    addPillar(n - 11, mid - 4, 'round', 0.72, 19.5);
    addPillar(mid + 1, mid, 'square', 1.08, 19.5);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 12) {
    // LEVEL 12 — The Abandoned Hospital: curved radial triage hub, asymmetric sloped clinical wings, sunken Operating Theater (-0.9m) overlooked by +1.9m gallery, 2.25m morgue
    carveCircle(mid, mid, 5.5, 0, 6.4, false, 0);
    carveCorridor(mid, mid, 4, 4, 1, 0, 0, 3.0);
    carveCorridor(mid, mid, n - 5, 5, 1, 0, 1.9, 6.8);
    carveCorridor(mid, mid, 5, n - 5, 1, 0, -0.8, 2.25);
    carveCorridor(mid, mid, n - 5, n - 5, 1, 0, 0, 3.1);
    carveRect(n - 9, 3, n - 3, 11, 1.9, 7.6, 0);
    carveRect(n - 12, 6, n - 9, 14, -0.9, 8.2, 0);
    carveStairRect(n - 14, 12, n - 10, 15, 0, -0.9, 'x', 7.4, 6);
    carveRect(2, n - 9, 9, n - 3, -0.8, 1.45, 0);
    addCurvedWall(mid, mid, 3.4, 30, 140, 4, 0, 6.0, 0.28);
    addPillar(mid - 3, mid + 3, 'round', 0.36, 6.2);
    addPillar(mid + 4, mid + 2, 'octagon', 0.44, 6.2);
    spawnCell = { gx: 4, gz: 4 };
    exitCell = { gx: n - 5, gz: n - 5 };
  } else if (id === 13) {
    // LEVEL 13 — The Infinite Library: colossal 22m void-like reading chasm (ceil barely visible), curved central rotunda, cantilevered +2.2m mezzanine staircases, 2.18m crypt stacks
    carveCircle(mid, mid, 11.2, -0.8, 22.0, false, 0); // circular colossal library chasm!
    carveRect(mid - 5, 2, mid + 5, 7, 2.2, 19.5, 0); // north loft terrace
    carveRect(mid - 6, n - 8, mid + 6, n - 3, 2.2, 19.5, 0); // south loft exit gallery
    carveCircle(mid, mid, 5.2, 0, 22.0, false, 0);
    carveStairRect(mid - 2, 10, mid + 2, 13, -0.8, 0, 'z', 21.0, 6);
    carveStairRect(mid - 4, 6, mid, 10, 2.2, -0.8, 'z', 20.0, 10);
    carveStairRect(mid, n - 11, mid + 4, n - 7, -0.8, 2.2, 'z', 20.0, 10);
    carveRect(2, 11, 7, 17, -0.8, 1.45, 0); // tight compressed rare-book cellar
    addCurvedWall(mid, mid, 4.0, 195, 340, 6, 0, 14.0, 0.34);
    addPillar(9, 11, 'square', 0.72, 22.0);
    addPillar(n - 10, 13, 'octagon', 0.88, 22.0);
    addPillar(11, n - 10, 'taper', 0.65, 22.0);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 4 };
  } else if (id === 14) {
    // LEVEL 14 — The Abandoned Airport: swept diagonal V-chevron concourse (diagonal playable footprint!), -1.1m baggage claim well, escalating departure stairs to +2.4m gate deck
    carveCorridor(6, 4, mid + 4, mid + 2, 5, 0, 1.2, 14.0); // oblique NW-center concourse arm
    carveCorridor(mid + 2, mid, n - 5, n - 4, 5, 1.2, 2.4, 14.5); // oblique center-SE gate arm
    carveRect(3, 11, 11, n - 10, -1.1, 10.5, 0); // sunken circular/L baggage bay
    carveStairRect(11, 11, 14, 16, -1.1, 0, 'x', 11.5, 7);
    carveRect(n - 9, n - 9, n - 2, n - 2, 2.4, 5.2, 0);
    carveRampRect(n - 12, n - 8, n - 8, n - 5, 1.8, 2.4, 'x', 8.0);
    addCurvedWall(mid, mid, 5.2, 220, 320, 5, 1.2, 11.0, 0.36);
    addAngled(16, 8, 22, 14, 0, 11.0, 0.38);
    addPillar(19, 11, 'round', 0.62, 14.0);
    addPillar(25, mid + 2, 'round', 0.78, 14.5);
    spawnCell = { gx: 6, gz: 4 };
    exitCell = { gx: n - 5, gz: n - 4 };
  } else if (id === 15) {
    // LEVEL 15 — The Underground Forest: organic scalloped cavern dome (no rect perimeter) + rolling ridges (-1.2m creek -> +2.3m slopes) + low 2.2m cabin + 16m cavern roof
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        const d = Math.hypot((gx - mid) * 1.05, gz - mid) + Math.sin(gz * 0.45) * 1.4;
        if (d > mid - 1.2 && Math.abs(gx - mid) > 3) {
          grid[gz][gx] = 1;
          continue;
        }
        const creekDist = Math.abs(gx - (mid + Math.sin(gz * 0.35) * 4));
        const hill = Math.sin(gx * 0.25) * 1.1 + Math.cos(gz * 0.22) * 1.0 + 0.5;
        grid[gz][gx] = creekDist <= 1.2 ? 3 : 0;
        floorH[gz][gx] = creekDist <= 1.2 ? -1.1 : Number(Math.max(-0.5, Math.min(2.3, hill)).toFixed(2));
        ceilH[gz][gx] = d < 6.5 ? 16.0 : 12.2;
      }
    }
    carveRect(mid - 2, 2, mid + 2, 7, 0.2, 11.5, 0);
    carveRect(mid - 2, n - 8, mid + 2, n - 3, 0.4, 11.5, 0);
    carveRect(4, 12, 9, 17, 0.2, 2.38, 0); // claustrophobic cabin interior inside high dome
    for (let gz = 12; gz <= 17; gz++) grid[gz][9] = gz === 14 || gz === 15 ? 0 : 1;
    for (let gx = 4; gx <= 9; gx++) grid[12][gx] = gx === 6 ? 0 : 1;
    for (let i = 0; i < 14; i++) {
      const tx = clampI(3 + Math.floor(rng() * (n - 6)));
      const tz = clampI(3 + Math.floor(rng() * (n - 6)));
      if (Math.hypot(tx - mid, tz - 3) > 3 && Math.hypot(tx - mid, tz - (n - 4)) > 3 && grid[tz][tx] === 0) {
        addPillar(tx, tz, i % 3 === 0 ? 'taper' : 'round', 0.35 + rng() * 0.35, 14.5);
      }
    }
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 4 };
  } else if (id === 16) {
    // LEVEL 16 — The Neon Arcade: curved circular dance arena (-1.2m) joined to asymmetrical L-wing party rooms + cramped 2.2m maintenance alley behind screens
    carveCircle(mid, mid, 8.8, 1.4, 7.2, false, 0);
    carveRect(mid - 4, 2, mid + 4, 8, 1.4, 3.8, 0); // north ticket vestibule
    carveRect(mid - 3, n - 9, n - 3, n - 3, 1.4, 6.2, 0); // asymmetric SE prize wing
    carveCircle(mid, mid, 6.0, -1.2, 8.4, false, 0);
    carveStairRect(mid - 1, 4, mid + 1, 7, 1.4, -1.2, 'z', 7.4, 9);
    carveStairRect(mid - 1, n - 8, mid + 1, n - 5, -1.2, 1.4, 'z', 7.4, 9);
    carveRect(2, 6, 4, n - 6, 1.4, 3.6, 0); // tight low service bypass
    carveCorridor(4, 9, 7, 9, 0, 1.4, 1.4, 3.6);
    addCurvedWall(mid, mid, 4.6, 200, 320, 5, -1.2, 6.2, 0.30);
    addAngled(n - 9, n - 9, n - 12, n - 11, -1.2, 6.2, 0.30);
    addPillar(mid + 1, mid - 1, 'octagon', 0.82, 9.6);
    addPillar(n - 6, n - 6, 'round', 0.45, 6.2);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 17) {
    // LEVEL 17 — The Frozen Complex: tight 2.3m airlock, long descending frozen stair-ramp (-1.5m) into giant ice dome (13.5m), +1.8m cantilevered observation gallery
    carveRect(2, 2, 9, 6, 0.2, 2.38, 0);
    carveStairRect(6, 5, 11, 8, 0.2, -1.5, 'x', 8.5, 8);
    carveCircle(mid + 1, mid + 1, 8.2, -1.5, 13.5, false, 3);
    carveRect(n - 7, 3, n - 2, n - 4, 1.8, 10.5, 0);
    carveRampRect(n - 9, n - 7, n - 6, n - 4, -1.5, 1.8, 'x', 11.5);
    addCurvedWall(mid + 1, mid + 1, 5.4, 190, 300, 5, -1.5, 11.5, 0.44);
    addAngled(9, 13, 13, 16, -1.5, 11.5, 0.45);
    addPillar(10, 10, 'taper', 0.78, 14.0);
    addPillar(17, 16, 'taper', 0.96, 14.0);
    spawnCell = { gx: 4, gz: 3 };
    exitCell = { gx: n - 4, gz: n - 4 };
  } else if (id === 18) {
    // LEVEL 18 — The Endless Desert: flowing sand dunes (-0.8m to +3.0m, open sky 0 ceiling) + buried subterranean sandstone vault (-1.8m, low 2.75m ceiling)
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        const dune = 1.1 + Math.sin(gx * 0.22 + gz * 0.14) * 1.4 + Math.cos(gz * 0.28) * 0.6;
        grid[gz][gx] = 0;
        floorH[gz][gx] = Number(Math.max(-0.8, Math.min(3.0, dune)).toFixed(2));
        ceilH[gz][gx] = 0;
      }
    }
    carveRect(5, n - 12, 13, n - 4, -1.8, 0.95, 0); // covered subterranean sandstone vault
    carveStairRect(13, n - 10, 17, n - 7, -1.8, floorH[n - 8][17], 'x', 2.8, 8);
    addCurvedWall(22, 14, 4.5, 0, 145, 5, 0.5, 9.5, 0.60);
    addAngled(15, 10, 21, 14, 0.5, 10.0, 0.65);
    addPillar(12, 11, 'taper', 0.95, 12.0);
    addPillar(26, 20, 'square', 1.1, 13.5);
    addPillar(9, n - 8, 'octagon', 0.68, 2.9);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 19) {
    // LEVEL 19 — The Abandoned Amusement Park: asymmetrical star-midway open night sky (0) + raised curved Carousel Plaza (+0.85m) + covered 2.25m mirror-house hall + +2.5m coaster pier
    carveCircle(mid, mid, mid - 2.0, -0.7, 0, false, 0); // rounded midway apron
    carveRect(mid - 6, 2, mid + 6, n - 3, -0.7, 0, 0);
    carveCircle(mid, mid, 6.2, 0.85, 0, false, 0); // raised carousel hub
    carveStairRect(mid - 2, 7, mid + 2, 11, -0.7, 0.85, 'z', 0, 6);
    carveStairRect(mid - 2, n - 12, mid + 2, n - 8, 0.85, -0.7, 'z', 0, 6);
    // Enclosed low 2.25m indoor Funhouse Wing on west side!
    carveRect(3, 11, 10, n - 10, -0.7, 1.55, 0);
    carveCorridor(4, 5, n - 5, n - 16, 1, 2.5, 2.5, 0); // roller-coaster boardwalk
    carveRampRect(4, 2, 6, 6, -0.7, 2.5, 'z', 0);
    carveRampRect(n - 7, n - 17, n - 3, n - 13, 2.5, -0.7, 'z', 0);
    addCurvedWall(mid, mid, 5.2, 20, 120, 5, 0.85, 6.2, 0.36);
    addAngled(5, 18, 11, 22, -0.7, 6.0, 0.42);
    addPillar(mid, mid, 'round', 1.05, 8.5);
    addPillar(8, 13, 'octagon', 0.65, 9.0);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 20) {
    // LEVEL 20 — The Giant Underground Tunnels: colossal 20.5m diagonal bore cavern NW->SE, -1.5m flooded canal crossed by +2.1m truss bridge & low 2.2m culvert
    carveCorridor(4, 3, n - 5, n - 4, 6, 0, 0, 20.5); // towering 20.5m tunnel arch
    carveRect(6, mid - 3, n - 7, mid + 3, -1.5, 20.5, 3);
    carveRampRect(4, mid - 6, 7, mid - 2, 0, -1.5, 'z', 19.0);
    carveCorridor(mid - 1, mid - 5, mid - 1, mid + 5, 1, 2.1, 2.1, 20.5);
    carveStairRect(mid - 2, mid - 9, mid, mid - 4, 0, 2.1, 'z', 19.5, 8);
    carveStairRect(mid - 2, mid + 4, mid, mid + 9, 2.1, 0, 'z', 19.5, 8);
    carveRect(n - 6, 6, n - 3, 14, 0, 2.2, 0); // cramped low maintenance culvert
    addCurvedWall(mid, mid, 6.2, 135, 225, 5, -1.5, 18.0, 0.50);
    addAngled(10, 8, 14, 11, 0, 12.0, 0.52);
    addPillar(11, 12, 'octagon', 0.98, 20.5);
    addPillar(22, 23, 'taper', 1.08, 20.5);
    spawnCell = { gx: 5, gz: 3 };
    exitCell = { gx: n - 5, gz: n - 4 };
  } else if (id === 21) {
    // LEVEL 21 — The Underwater Research Facility: circular panoramic dome (8.8m ceil) + narrow 2.2m bulkhead tube -> sunken moonpool (-1.3m) + +2.0m command balcony
    carveCircle(mid, 8, 6.2, 0, 8.8, false, 0);
    carveCorridor(mid, 14, mid, 19, 0, 0, 0, 2.25);
    carveRect(4, 18, n - 5, n - 3, -1.3, 9.2, 3);
    carveRampRect(mid - 1, 16, mid + 1, 19, 0, -1.3, 'z', 7.5);
    carveRect(2, 16, 6, n - 3, 2.0, 9.2, 0);
    carveStairRect(3, 11, 6, 16, 0, 2.0, 'z', 6.5, 8);
    addCurvedWall(mid, 8, 4.6, 205, 335, 6, 0, 8.4, 0.28);
    addPillar(mid - 4, 9, 'round', 0.44, 8.8);
    addPillar(mid + 4, 7, 'octagon', 0.62, 8.8);
    spawnCell = { gx: mid, gz: 4 };
    exitCell = { gx: mid, gz: n - 4 };
  } else if (id === 22) {
    // LEVEL 22 — The Infinite Mansion: L-shaped foyer & unequal asymmetric conservatory wings wrapping a curved oval 11.5m ballroom with twin sweeping staircases
    carveRect(mid - 6, 2, mid + 7, 9, 0, 4.2, 0); // grand foyer
    carveCircle(mid, mid + 2, 8.2, -0.4, 11.5, false, 0); // circular oval grand ballroom
    carveStairRect(mid - 2, 7, mid + 2, 11, 0, -0.4, 'z', 9.5, 5);
    carveRect(2, 6, 7, n - 4, 2.4, 11.5, 0); // west balcony wing (longer)
    carveRect(n - 8, 8, n - 3, n - 7, 2.4, 11.5, 0); // shorter asymmetrical east mezzanine
    carveStairRect(3, 3, 7, 7, 0, 2.4, 'z', 8.5, 9);
    carveStairRect(n - 8, 4, n - 4, 8, 0, 2.4, 'z', 8.5, 9);
    carveRect(8, n - 4, n - 9, n - 2, 0, 2.2, 0); // low servant passage
    carveRampRect(6, n - 4, 9, n - 2, 2.4, 0, 'x', 3.4);
    addCurvedWall(mid, mid + 2, 5.8, -30, 150, 7, -0.4, 11.0, 0.34);
    addPillar(11, 14, 'round', 0.56, 11.8);
    addPillar(n - 11, 16, 'round', 0.64, 11.8);
    addPillar(mid - 1, mid + 6, 'octagon', 0.72, 11.8);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 5 };
  } else if (id === 23) {
    // LEVEL 23 — The Crystal Caverns: winding rocky chasm sloping steeply +2.4m cliffs down to -1.7m luminous cavern lake under 19.5m vault
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        const dCenter = Math.hypot((gx - mid) * 1.08, gz - mid) + Math.cos(gx * 0.4) * 1.2;
        if (dCenter < 5.2) {
          grid[gz][gx] = 3;
          floorH[gz][gx] = -1.7;
          ceilH[gz][gx] = 19.5;
        } else if (dCenter < 11.5) {
          grid[gz][gx] = 0;
          floorH[gz][gx] = Number((-1.7 + ((dCenter - 5.2) / 6.3) * 3.8).toFixed(2));
          ceilH[gz][gx] = 17.5;
        } else {
          grid[gz][gx] = rng() < 0.32 ? 1 : 0;
          floorH[gz][gx] = 2.4;
          ceilH[gz][gx] = 12.0;
        }
      }
    }
    carveRampRect(mid - 2, 2, mid + 2, 11, 2.4, -1.7, 'z', 18.0);
    carveRampRect(mid - 2, n - 12, mid + 2, n - 3, -1.7, 2.4, 'z', 18.0);
    carveRect(n - 6, mid - 4, n - 2, mid + 4, 0.8, 3.05, 0);
    addCurvedWall(mid, mid, 6.2, 20, 140, 5, -1.7, 16.0, 0.44);
    for (const [cx, cz, rad, h] of [[8, 9, 0.58, 7.5], [22, 10, 0.85, 11.0], [10, 23, 0.72, 9.5], [24, 22, 0.52, 8.0]]) {
      addPillar(cx, cz, 'taper', rad, h);
    }
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 24) {
    // LEVEL 24 — The Abandoned City: asymmetrical diagonal & L-shaped avenue canyon, sunken -1.4m underpass beneath +2.5m skybridge, open sky (0) + low dark lobbies
    carveAllOpen(0, 0, 0);
    carveRect(2, mid - 2, n - 3, mid + 2, -1.4, 0, 0);
    carveRampRect(3, mid - 5, 7, mid - 1, 0, -1.4, 'z', 0);
    carveRampRect(n - 8, mid + 1, n - 4, mid + 5, -1.4, 0, 'z', 0);
    carveRect(mid - 2, 6, mid + 2, n - 7, 2.5, 0, 0);
    carveStairRect(mid - 2, 2, mid + 2, 7, 0, 2.5, 'z', 0, 8);
    carveStairRect(mid - 2, n - 8, mid + 2, n - 3, 2.5, 0, 'z', 0, 8);
    const blocks = [[3, 3, 7, 7], [22, 4, 29, 9], [4, 22, 10, 29], [23, 21, 31, 28]];
    for (const [bx0, bz0, bx1, bz1] of blocks) {
      for (let gz = bz0; gz <= bz1; gz++) {
        for (let gx = bx0; gx <= bx1; gx++) {
          const shell = gz === bz0 || gz === bz1 || gx === bx0 || gx === bx1;
          grid[gz][gx] = shell ? 1 : 0;
          ceilH[gz][gx] = shell ? 0 : 3.2 + (bx0 % 3) * 1.4;
        }
      }
      grid[bz1][Math.floor((bx0 + bx1) / 2)] = 0;
    }
    addCurvedWall(mid, mid, 5.2, 210, 320, 4, 0, 12.0, 0.50);
    addAngled(9, 10, 14, 14, 0, 11.5, 0.55);
    addAngled(21, 20, 26, 16, 0, 13.0, 0.55);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 25) {
    // LEVEL 25 — The Red Void: pitch-black open void (0) of suspended islands (-1.2m to +2.9m) joined by sloped light-bridges & an enclosed 2.35m obsidian monolith tunnel!
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        grid[gz][gx] = 1;
        ceilH[gz][gx] = 0;
      }
    }
    carveRect(mid - 3, 2, mid + 3, 7, 0, 0, 0);
    carveRampRect(mid - 1, 7, mid + 1, 11, 0, 1.8, 'z', 2.45); // claustrophobic covered obsidian void tunnel!
    carveCircle(mid, 14, 4.4, 1.8, 0, false, 0);
    carveRampRect(mid - 8, 13, mid - 3, 15, -1.2, 1.8, 'x', 0);
    carveRect(4, 11, 9, 19, -1.2, 0, 0);
    carveRampRect(mid + 3, 13, mid + 9, 15, 1.8, 2.9, 'x', 0);
    carveRect(n - 9, 10, n - 3, 19, 2.9, 0, 0);
    carveRampRect(mid - 1, 18, mid + 1, n - 7, 1.8, 0.4, 'z', 0);
    carveRect(mid - 4, n - 7, mid + 4, n - 2, 0.4, 0, 0);
    addCurvedWall(mid, 14, 3.8, 15, 70, 4, 1.8, 10.0, 0.34);
    addPillar(6, 15, 'octagon', 0.85, 14.0);
    addPillar(n - 6, 16, 'taper', 0.92, 15.0);
    spawnCell = { gx: mid, gz: 3 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 26) {
    // LEVEL 26 — The Forgotten Temple: Latin-cross cruciform aqueducts (-1.25m) framing a central stepped ziggurat (+2.1m stairs) inside a colossal 21m ceremonial dome + 2.25m crypt
    carveRect(mid - 8, 2, mid + 8, n - 3, 0, 21.0, 0); // main N-S ceremonial hall
    carveRect(2, mid - 8, n - 3, mid + 8, 0, 18.5, 0); // E-W crossing wings (cruciform outer hull!)
    carveRect(mid - 6, mid - 6, mid + 6, mid + 6, 0.9, 21.0, 0);
    carveRect(mid - 3, mid - 3, mid + 3, mid + 3, 2.1, 21.0, 0);
    carveStairRect(mid - 1, mid - 8, mid + 1, mid - 5, 0, 0.9, 'z', 20.0, 5);
    carveStairRect(mid - 1, mid - 5, mid + 1, mid - 2, 0.9, 2.1, 'z', 20.0, 5);
    carveStairRect(mid - 1, mid + 2, mid + 1, mid + 6, 2.1, 0, 'z', 20.0, 6);
    carveRect(3, mid - 6, 8, mid + 6, -1.25, 18.0, 3);
    carveRampRect(3, mid - 8, 6, mid - 5, 0, -1.25, 'z', 17.5);
    carveRect(n - 9, mid - 6, n - 4, mid + 6, -1.25, 18.0, 3);
    carveRampRect(n - 8, mid + 5, n - 5, mid + 8, -1.25, 0, 'z', 17.5);
    carveRect(mid - 8, n - 6, mid - 4, n - 2, -0.5, 1.75, 0); // low crypt tunnel
    addCurvedWall(mid, mid, 5.2, 200, 340, 6, 0.9, 16.0, 0.42);
    addPillar(mid - 5, mid - 4, 'octagon', 0.92, 21.0);
    addPillar(mid + 5, mid + 3, 'octagon', 1.15, 21.0);
    addPillar(11, 12, 'round', 0.65, 18.5);
    addPillar(n - 11, n - 12, 'taper', 0.85, 18.5);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 27) {
    // LEVEL 27 — The Abandoned Laboratory: circular 11.8m reactor dome joined to three asymmetric radial laboratory wings + compressed 2.2m airlock
    carveCircle(mid, mid, 9.6, 2.1, 7.6, false, 0); // circular outer observation deck
    carveRect(mid - 4, 2, mid + 4, 9, 2.1, 6.2, 0); // north intake wing
    carveRect(mid - 5, n - 9, mid + 5, n - 3, 2.1, 7.6, 0); // south exit wing
    carveRect(2, mid - 6, 8, mid + 4, 2.1, 4.35, 0); // tight compressed west decontamination airlock
    carveCircle(mid, mid, 6.6, -1.1, 11.8, false, 0); // sunken reactor pit
    carveStairRect(mid - 1, 4, mid + 1, 9, 2.1, -1.1, 'z', 10.5, 10);
    carveStairRect(mid - 1, n - 10, mid + 1, n - 5, -1.1, 2.1, 'z', 10.5, 10);
    addCurvedWall(mid, mid, 5.0, 20, 140, 5, -1.1, 11.2, 0.25);
    addAngled(mid + 4, mid + 2, mid + 1, mid + 5, -1.1, 11.2, 0.25);
    addPillar(mid - 4, mid + 3, 'round', 0.42, 12.6);
    addPillar(mid + 5, mid - 3, 'octagon', 0.56, 12.6);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 28) {
    // LEVEL 28 — The White Infinity: suffocating 2.18m white vestibule funneling outward in a widening trapezoid toward a blinding 18m abyssal gallery + rising twin stairs
    for (let gz = 1; gz < n - 1; gz++) {
      const span = gz <= 6 ? 1 : Math.min(mid - 2, Math.floor(1 + (gz - 5) * 0.72));
      for (let gx = mid - span; gx <= mid + span; gx++) {
        grid[gz][gx] = 0;
        floorH[gz][gx] = 0;
        ceilH[gz][gx] = gz <= 6 ? 2.18 : 18.0; // stark transition from tiny vestibule -> 18m funnel!
      }
    }
    carveCircle(mid, mid + 2, 5.2, -0.9, 18.0, false, 0);
    carveRampRect(mid - 1, 7, mid + 1, 12, 0, -0.9, 'z', 16.5);
    carveStairRect(4, 14, 8, n - 4, 0, 2.8, 'z', 18.0, 11);
    carveStairRect(n - 9, 14, n - 5, n - 4, 2.8, 0, 'z', 18.0, 11);
    carveRampRect(8, n - 6, mid - 2, n - 4, 2.8, 0, 'x', 16.0);
    addCurvedWall(mid, mid + 2, 4.2, 195, 345, 5, -0.9, 14.0, 0.34);
    addAngled(n - 7, 15, n - 11, 19, 1.4, 14.0, 0.36);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else if (id === 29) {
    // LEVEL 29 — The Black Cathedral: true Latin-Cross Cruciform Cathedral (long nave + wide uneven transepts + rounded apse via addCurvedWall) towering 23m into mist + +2.9m transept bridge
    carveRect(mid - 7, 2, mid + 7, n - 4, -0.7, 23.0, 0); // colossal 23m main gothic nave (vault vanishes upward!)
    carveRect(2, 9, n - 3, n - 12, -0.7, 20.0, 0); // wide cruciform transept cross-arm
    carveCircle(mid, n - 7, 6.2, 1.8, 23.0, false, 0); // circular apse sanctuary
    carveStairRect(mid - 3, n - 16, mid + 3, n - 10, -0.7, 1.8, 'z', 22.0, 10);
    carveRect(2, 9, 6, n - 13, 2.9, 20.0, 0); // west elevated transept balcony
    carveRect(n - 7, 10, n - 3, n - 12, 2.9, 20.0, 0); // asymmetrical east transept balcony
    carveStairRect(3, 9, 6, 12, -0.7, 2.9, 'z', 19.0, 10);
    carveStairRect(n - 7, n - 15, n - 4, n - 12, -0.7, 2.9, 'z', 19.0, 10);
    carveCorridor(5, 14, n - 6, 14, 1, 2.9, 2.9, 22.0); // walkable upper loft bridge spanning center nave!
    carveRect(mid - 2, 2, mid + 2, 6, -0.7, 2.35, 0); // low compressed cathedral narthex entry
    addCurvedWall(mid, n - 7, 5.2, 20, 160, 7, 1.8, 21.0, 0.48); // curved apse ambulatory wall
    for (const [px, pz, rad, shp] of [[11, 12, 0.82, 'octagon'], [n - 11, 13, 0.96, 'octagon'], [10, 20, 1.08, 'taper'], [n - 12, 22, 0.78, 'round']] as const) {
      addPillar(px, pz, shp, rad, 23.0);
    }
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 4 };
  } else if (id === 30) {
    // LEVEL 30 — The Last Room: suffocating 2.25m white entry corridor tearing open into an asymmetrical celestial island & ramp archipelago hovering over pitch-black void (0)
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        grid[gz][gx] = 1;
        ceilH[gz][gx] = 0;
      }
    }
    carveRect(mid - 1, 1, mid + 1, 10, 0, 2.25, 0); // cramped white threshold chute
    carveCircle(mid, 17, 7.6, 0, 0, false, 0); // circular open-sky Threshold Sanctum island
    carveRect(6, 13, 12, 20, -1.0, 0, 0);
    carveRampRect(12, 15, 14, 18, -1.0, 0, 'x', 0);
    carveRect(n - 13, 13, n - 7, 20, -1.0, 0, 0);
    carveRampRect(n - 15, 15, n - 12, 18, 0, -1.0, 'x', 0);
    carveStairRect(mid - 3, 21, mid + 3, n - 5, 0, 2.8, 'z', 0, 12);
    carveRect(mid - 4, n - 6, mid + 4, n - 2, 2.8, 0, 0);
    addCurvedWall(mid, 17, 6.2, 205, 335, 6, 0, 12.0, 0.42);
    addPillar(7, 24, 'octagon', 0.92, 16.0);
    addPillar(n - 8, 25, 'taper', 1.05, 16.0);
    spawnCell = { gx: mid, gz: 2 };
    exitCell = { gx: mid, gz: n - 3 };
  } else {
    // Levels 31+ (if accessed): non-rectangular procedural multi-elevation rotunda + wings
    carveCircle(mid, mid, mid - 2.0, 0, wh * 1.35, false, 0);
    const rotR = 4 + (id % 4);
    carveCircle(mid, mid, rotR, -0.9, wh * 1.5, false, 0);
    carveStairRect(mid - 1, mid - rotR - 2, mid + 1, mid - rotR + 1, 0, -0.9, 'z', wh * 1.2, 6);
    carveRect(3, 3, 8, 7, 1.4, wh * 0.9, 0);
    carveRampRect(7, 3, 10, 5, 1.4, 0, 'x', wh);
    addCurvedWall(mid, mid, rotR + 1.5, 25, 140, 5, 0, wh, 0.36);
    addPillar(mid - 3, mid + 3, 'octagon', 0.65, wh * 1.4);
    spawnCell = { gx: 4, gz: 4 };
    exitCell = { gx: n - 5, gz: n - 5 };
  }

  // Ensure border walls are solid and spawn/exit are open walkable
  for (let i = 0; i < n; i++) {
    grid[0][i] = 1;
    grid[n - 1][i] = 1;
    grid[i][0] = 1;
    grid[i][n - 1] = 1;
  }
  grid[spawnCell.gz][spawnCell.gx] = 0;
  grid[exitCell.gz][exitCell.gx] = 0;

  // Enforce 3D elevation-aware BFS reachability from spawnCell to exitCell
  const canStepEdge = (ax: number, az: number, bx: number, bz: number): boolean => {
    const bt = grid[bz][bx];
    if (bt === 1 || bt === 2) return false;
    if (Math.abs(floorH[az][ax] - floorH[bz][bx]) > 1.25) return false;
    const pA = g2w(ax, az);
    const pB = g2w(bx, bz);
    for (const aw of angledWalls) {
      const midH = (floorH[az][ax] + floorH[bz][bx]) * 0.5;
      if (midH >= aw.bottomY - 0.5 && midH <= aw.bottomY + aw.height) {
        if (segmentsIntersect2D(pA.x, pA.z, pB.x, pB.z, aw.x1, aw.z1, aw.x2, aw.z2)) {
          return false;
        }
      }
    }
    return true;
  };

  const runReachBfs = () => {
    const vis = new Uint8Array(n * n);
    const q: Array<[number, number]> = [[spawnCell.gx, spawnCell.gz]];
    vis[spawnCell.gz * n + spawnCell.gx] = 1;
    for (let head = 0; head < q.length; head++) {
      const [cx, cz] = q[head];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (nx <= 0 || nx >= n - 1 || nz <= 0 || nz >= n - 1) continue;
        if (vis[nz * n + nx]) continue;
        if (!canStepEdge(cx, cz, nx, nz)) continue;
        vis[nz * n + nx] = 1;
        q.push([nx, nz]);
      }
    }
    return vis;
  };

  let vis = runReachBfs();
  if (!vis[exitCell.gz * n + exitCell.gx]) {
    const dist = new Int32Array(n * n).fill(1e9);
    const prev = new Int32Array(n * n).fill(-1);
    const dq: Array<[number, number]> = [[exitCell.gx, exitCell.gz]];
    dist[exitCell.gz * n + exitCell.gx] = 0;
    let hit = -1;
    while (dq.length > 0) {
      const [cx, cz] = dq.shift()!;
      const ci = cz * n + cx;
      if (vis[ci]) { hit = ci; break; }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (nx <= 0 || nx >= n - 1 || nz <= 0 || nz >= n - 1) continue;
        const ni = nz * n + nx;
        const cost = canStepEdge(nx, nz, cx, cz) ? 0 : 1;
        if (dist[ci] + cost < dist[ni]) {
          dist[ni] = dist[ci] + cost;
          prev[ni] = ci;
          if (cost === 0) dq.unshift([nx, nz]);
          else dq.push([nx, nz]);
        }
      }
    }
    if (hit >= 0) {
      const pathCells: number[] = [];
      for (let cur = hit; cur >= 0; cur = prev[cur]) pathCells.push(cur);
      const startH = floorH[Math.floor(hit / n)][hit % n];
      const endH = floorH[exitCell.gz][exitCell.gx];
      for (let idx = 0; idx < pathCells.length; idx++) {
        const cur = pathCells[idx];
        const gx = cur % n, gz = Math.floor(cur / n);
        if (grid[gz][gx] === 1 || grid[gz][gx] === 2 || !vis[cur]) {
          if (grid[gz][gx] === 1 || grid[gz][gx] === 2) grid[gz][gx] = 0;
          const t = pathCells.length > 1 ? idx / (pathCells.length - 1) : 0;
          floorH[gz][gx] = startH + (endH - startH) * t;
          if (ceilH[gz][gx] > 0) ceilH[gz][gx] = Math.max(ceilH[gz][gx], floorH[gz][gx] + 2.4);
        }
      }
      vis = runReachBfs();
    }
  }

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      if (ceilH[gz][gx] > 0 && ceilH[gz][gx] < floorH[gz][gx] + 2.15) {
        ceilH[gz][gx] = floorH[gz][gx] + 2.25;
      }
    }
  }

  return {
    grid,
    floorH,
    ceilH,
    angledWalls,
    customPillars,
    stairFlights,
    spawnCell,
    exitCell,
    sampleFloorHeight: createFloorHeightSampler(grid, floorH, n, cs),
    sampleCeilHeight: createCeilHeightSampler(ceilH, n, cs),
  };
}
