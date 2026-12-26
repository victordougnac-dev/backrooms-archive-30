import * as THREE from 'three';
import type { ArchetypeId, BiomeId } from '../types.ts';

interface MaterialBundle {
  wall: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  pillar: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
}

const cache = new Map<string, MaterialBundle>();
let cachedGrainCanvas: HTMLCanvasElement | null = null;

function hexToRgb(hex: number): { r: number; g: number; b: number } {
  return {
    r: (hex >> 16) & 0xff,
    g: (hex >> 8) & 0xff,
    b: hex & 0xff,
  };
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${a})`;
}

function makeCanvas(size = 1024): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return [canvas, ctx];
}

export function getOrganicGrainTile(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const s = 256;
  const [c, ctx] = makeCanvas(s);
  const img = ctx.createImageData(s, s);
  const d = img.data;

  const hash2 = (ix: number, iy: number, p: number) => {
    const x = ((ix % p) + p) % p;
    const y = ((iy % p) + p) % p;
    const h = Math.sin(x * 127.1 + y * 311.7 + p * 19.3) * 43758.5453;
    return h - Math.floor(h);
  };
  const valNoise = (x: number, y: number, period: number) => {
    const gx = (x / s) * period;
    const gy = (y / s) * period;
    const i0 = Math.floor(gx), j0 = Math.floor(gy);
    const fx = gx - i0, fy = gy - j0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash2(i0, j0, period);
    const b = hash2(i0 + 1, j0, period);
    const c0 = hash2(i0, j0 + 1, period);
    const d0 = hash2(i0 + 1, j0 + 1, period);
    return (a * (1 - u) + b * u) * (1 - v) + (c0 * (1 - u) + d0 * u) * v;
  };

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Multi-octave seamless FBM plaster/wool variation + high-frequency micro-fiber texture
      const fbm =
        valNoise(x, y, 4) * 0.52 +
        valNoise(x, y, 12) * 0.30 +
        valNoise(x, y, 28) * 0.18;
      const micro = (Math.random() - 0.5) * 0.18;
      const v = Math.max(48, Math.min(212, Math.round(128 + (fbm - 0.5) * 96 + micro * 80)));
      const idx = (y * s + x) * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainCanvas = c;
  return c;
}

let textureSizeBudget: 256 | 512 | 1024 = 1024;
let textureAnisotropyBudget = 8;

export function setTextureBudget(maxSize: 256 | 512 | 1024, maxAnisotropy: number): void {
  textureSizeBudget = maxSize;
  textureAnisotropyBudget = Math.max(1, Math.min(16, Math.round(maxAnisotropy)));
}

export function toTexture(canvas: HTMLCanvasElement, isColor = true, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = textureAnisotropyBudget;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function overlayOrganicWear(
  ctx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  size: number,
  grainAlpha = 0.24,
  cracks = 6,
  stains = 6,
): void {
  const grain = getOrganicGrainTile();
  // Blend multi-scale seamless FBM variation into albedo, roughness, and bump
  ctx.save();
  ctx.globalAlpha = Math.min(0.42, grainAlpha * 1.25);
  ctx.globalCompositeOperation = 'overlay';
  for (let y = 0; y < size; y += 256) {
    for (let x = 0; x < size; x += 256) {
      ctx.drawImage(grain, x, y);
    }
  }
  ctx.restore();

  rCtx.save();
  rCtx.globalAlpha = 0.36;
  for (let y = 0; y < size; y += 256) {
    for (let x = 0; x < size; x += 256) {
      rCtx.drawImage(grain, x, y);
    }
  }
  rCtx.restore();

  bCtx.save();
  bCtx.globalAlpha = 0.38;
  for (let y = 0; y < size; y += 256) {
    for (let x = 0; x < size; x += 256) {
      bCtx.drawImage(grain, x, y);
    }
  }
  bCtx.restore();

  // Ultra-subtle hairline surface micro-variation without distracting per-tile repeating crack scribbles
  for (let c = 0; c < cracks; c++) {
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    ctx.strokeStyle = 'rgba(22, 19, 14, 0.05)';
    ctx.lineWidth = 0.9;
    bCtx.strokeStyle = 'rgba(112, 112, 112, 0.25)';
    bCtx.lineWidth = 1.1;
    ctx.beginPath();
    bCtx.beginPath();
    ctx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 3; s++) {
      const qx = cx + (Math.random() - 0.5) * 42;
      const qy = cy + (Math.random() - 0.3) * 38;
      cx += (Math.random() - 0.5) * 52;
      cy += (Math.random() - 0.2) * 44;
      ctx.quadraticCurveTo(qx, qy, cx, cy);
      bCtx.quadraticCurveTo(qx, qy, cx, cy);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Broad feathered organic tonal washes without hard repeating edge circles or false specular gloss
  for (let i = 0; i < stains; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const rad = 160 + Math.random() * 200;
    const grad = ctx.createRadialGradient(sx, sy, 24, sx, sy, rad);
    grad.addColorStop(0, 'rgba(34, 28, 18, 0.038)');
    grad.addColorStop(0.65, 'rgba(38, 31, 20, 0.018)');
    grad.addColorStop(1, 'rgba(38, 31, 20, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();

    const rGrad = rCtx.createRadialGradient(sx, sy, 16, sx, sy, rad);
    rGrad.addColorStop(0, 'rgba(195, 195, 195, 0.16)');
    rGrad.addColorStop(1, 'rgba(195, 195, 195, 0)');
    rCtx.fillStyle = rGrad;
    rCtx.beginPath();
    rCtx.arc(sx, sy, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
}

function createWallMaps(
  biome: BiomeId,
  archetype: ArchetypeId,
  baseColor: number,
  levelId: number,
  texSize = 1024,
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(texSize);
  const [bump, bCtx] = makeCanvas(texSize);
  const [rough, rCtx] = makeCanvas(texSize);
  if (texSize !== size) {
    const sc = texSize / size;
    ctx.scale(sc, sc);
    bCtx.scale(sc, sc);
    rCtx.scale(sc, sc);
  }
  const { r, g, b } = hexToRgb(baseColor);

  const isTile = archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 8 || levelId === 12;
  const isMetal = archetype === 'bunker' || archetype === 'pipe_tunnels' || levelId === 10 || levelId === 11 || levelId === 21 || levelId === 27;
  const baseRoughVal = isTile ? 72 : isMetal ? 120 : 210;

  ctx.fillStyle = rgbStr(r, g, b);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(140, 140, 140)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = rgbStr(baseRoughVal, baseRoughVal, baseRoughVal);
  rCtx.fillRect(0, 0, size, size);

  if (levelId === 13) {
    // Endless Library: warm paneled oak shelving with embossed molding & individual bound volumes
    ctx.fillStyle = rgbStr(r - 8, g - 6, b - 4);
    ctx.fillRect(0, 0, size, size);
    const cols = ['#8f2929', '#2b4d78', '#2a613d', '#946224', '#613078', '#a67128'];
    for (let y = 32; y < size - 32; y += 128) {
      const shelfGrad = ctx.createLinearGradient(0, y + 96, 0, y + 116);
      shelfGrad.addColorStop(0, rgbStr(r - 12, g - 8, b - 6));
      shelfGrad.addColorStop(1, rgbStr(r - 42, g - 32, b - 22));
      ctx.fillStyle = shelfGrad;
      ctx.fillRect(16, y + 96, size - 32, 20);
      bCtx.fillStyle = 'rgb(210, 210, 210)';
      bCtx.fillRect(16, y + 96, size - 32, 20);

      for (let x = 28; x < size - 32; x += 28) {
        const bh = 80 - ((x * 7) % 14);
        const col = cols[(x + y) % cols.length];
        ctx.fillStyle = col;
        ctx.fillRect(x, y + (96 - bh), 22, bh);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
        ctx.fillRect(x, y + (96 - bh), 4, bh);
        ctx.fillStyle = 'rgba(235, 205, 130, 0.65)';
        ctx.fillRect(x + 4, y + (96 - bh) + 14, 14, 4);
        ctx.fillRect(x + 4, y + (96 - bh) + 22, 14, 2);
        bCtx.fillStyle = 'rgb(185, 185, 185)';
        bCtx.fillRect(x, y + (96 - bh), 22, bh);
      }
    }
  } else if (levelId === 29) {
    // Black Cathedral: sculpted ashlar masonry + gothic traceried stained-glass bays
    const bw = 128, bh = 64;
    for (let y = 0; y < size; y += bh) {
      const off = ((y / bh) % 2) * (bw * 0.5);
      for (let x = -bw; x < size + bw; x += bw) {
        const shade = (Math.random() - 0.5) * 16;
        const gStone = ctx.createLinearGradient(x + off, y, x + off, y + bh);
        gStone.addColorStop(0, rgbStr(r + shade + 8, g + shade + 8, b + shade + 8));
        gStone.addColorStop(1, rgbStr(r + shade - 10, g + shade - 10, b + shade - 10));
        ctx.fillStyle = gStone;
        ctx.fillRect(x + off + 3, y + 3, bw - 6, bh - 6);
        bCtx.fillStyle = 'rgb(185, 185, 185)';
        bCtx.fillRect(x + off + 3, y + 3, bw - 6, bh - 6);
        rCtx.fillStyle = 'rgb(190, 190, 190)';
        rCtx.fillRect(x + off + 3, y + 3, bw - 6, bh - 6);
      }
    }
    for (const [wx, col] of [[192, 'rgba(168, 85, 247, 0.72)'], [576, 'rgba(239, 68, 68, 0.72)']] as Array<[number, string]>) {
      const gr = ctx.createLinearGradient(wx, 96, wx + 256, 720);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'rgba(40, 20, 50, 0.8)');
      ctx.fillStyle = gr;
      ctx.fillRect(wx, 96, 256, 620);
      ctx.strokeStyle = 'rgba(28, 22, 34, 0.95)';
      ctx.lineWidth = 14;
      ctx.strokeRect(wx, 96, 256, 620);
      rCtx.fillStyle = 'rgb(45, 45, 45)';
      rCtx.fillRect(wx, 96, 256, 620);
    }
  } else if (levelId === 26 || levelId === 18) {
    // Forgotten Temple / Endless Desert: chamfered sandstone courses + engraved gold frieze
    const bw = 192, bh = 96;
    for (let y = 0; y < size; y += bh) {
      const off = ((y / bh) % 2) * (bw * 0.5);
      for (let x = -bw; x < size + bw; x += bw) {
        const shade = (Math.random() - 0.5) * 18;
        ctx.fillStyle = rgbStr(r + shade, g + shade * 0.9, b + shade * 0.72);
        ctx.fillRect(x + off + 4, y + 4, bw - 8, bh - 8);
        bCtx.fillStyle = 'rgb(190, 190, 190)';
        bCtx.fillRect(x + off + 4, y + 4, bw - 8, bh - 8);
      }
    }
    if (levelId === 26) {
      ctx.strokeStyle = 'rgba(235, 190, 72, 0.65)';
      ctx.lineWidth = 6;
      ctx.strokeRect(368, 320, 288, 288);
      ctx.beginPath();
      ctx.arc(512, 464, 84, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (levelId === 12 || levelId === 27 || levelId === 21) {
    // Hospital / Lab / Underwater: architectural wall bays + dado rail + laminated glass window
    for (let x = 0; x < size; x += 256) {
      const bayG = ctx.createLinearGradient(x, 0, x + 256, 0);
      bayG.addColorStop(0, rgbStr(r - 10, g - 8, b - 6));
      bayG.addColorStop(0.5, rgbStr(r + 6, g + 6, b + 6));
      bayG.addColorStop(1, rgbStr(r - 12, g - 10, b - 8));
      ctx.fillStyle = bayG;
      ctx.fillRect(x + 3, 0, 250, size);
      bCtx.fillStyle = 'rgb(170, 170, 170)';
      bCtx.fillRect(x + 3, 0, 250, size);
    }
    ctx.fillStyle = levelId === 12 ? 'rgba(56, 189, 248, 0.58)' : levelId === 27 ? 'rgba(245, 158, 11, 0.62)' : 'rgba(14, 165, 233, 0.65)';
    ctx.fillRect(0, size * 0.72, size, 28);
    // Recessed panoramic observation pane with brushed frame & specular glass reflection
    ctx.fillStyle = levelId === 21 ? 'rgba(16, 52, 72, 0.92)' : 'rgba(24, 38, 52, 0.88)';
    ctx.fillRect(144, 128, 736, 392);
    ctx.strokeStyle = rgbStr(r - 42, g - 36, b - 30);
    ctx.lineWidth = 14;
    ctx.strokeRect(144, 128, 736, 392);
    const reflG = ctx.createLinearGradient(144, 128, 520, 520);
    reflG.addColorStop(0, 'rgba(210, 238, 255, 0.22)');
    reflG.addColorStop(1, 'rgba(210, 238, 255, 0.0)');
    ctx.fillStyle = reflG;
    ctx.fillRect(154, 138, 716, 372);
    rCtx.fillStyle = 'rgb(30, 30, 30)';
    rCtx.fillRect(144, 128, 736, 392);
  } else if (levelId === 10 || levelId === 16) {
    // Server / Arcade: sleek architectural bays with anodized frames & fine telemetry arrays
    for (let x = 48; x < size - 48; x += 232) {
      ctx.fillStyle = rgbStr(r - 22, g - 22, b - 18);
      ctx.fillRect(x, 56, 184, size - 128);
      ctx.strokeStyle = rgbStr(r + 24, g + 24, b + 30, 0.5);
      ctx.lineWidth = 4;
      ctx.strokeRect(x, 56, 184, size - 128);
      bCtx.fillStyle = 'rgb(195, 195, 195)';
      bCtx.fillRect(x, 56, 184, size - 128);
      rCtx.fillStyle = 'rgb(90, 90, 90)';
      rCtx.fillRect(x, 56, 184, size - 128);
      for (let y = 104; y < size - 112; y += 44) {
        ctx.fillStyle = levelId === 16 ? ((x + y) % 3 === 0 ? '#f43f5e' : '#22d3ee') : ((x + y) % 4 === 0 ? '#ef4444' : '#38bdf8');
        ctx.fillRect(x + 28, y, 28, 8);
      }
    }
  } else if (biome === 'lobby' || (archetype === 'office_maze' && biome !== 'void')) {
    // Photorealistic 1990s damp vinyl-coated Backrooms wallpaper: organic sheet variation, authentic chevron & medallion weave, moisture wicking & scuffed rubber cove base
    const sheets = 8;
    const sheetW = size / sheets;
    for (let sIdx = 0; sIdx < sheets; sIdx++) {
      const x = sIdx * sheetW;
      const sheetDelta = ((sIdx * 37) % 11) - 5;
      const stripG = ctx.createLinearGradient(x, 0, x + sheetW, 0);
      stripG.addColorStop(0, rgbStr(r + sheetDelta - 8, g + sheetDelta - 7, b + sheetDelta - 5));
      stripG.addColorStop(0.22, rgbStr(r + sheetDelta + 3, g + sheetDelta + 2, b + sheetDelta + 1));
      stripG.addColorStop(0.78, rgbStr(r + sheetDelta + 1, g + sheetDelta + 1, b + sheetDelta));
      stripG.addColorStop(1, rgbStr(r + sheetDelta - 10, g + sheetDelta - 9, b + sheetDelta - 7));
      ctx.fillStyle = stripG;
      ctx.fillRect(x, 0, sheetW, size - 72);

      // Fine cross-hatched vinyl embossing bump & slight sheen variance
      bCtx.fillStyle = `rgb(${144 + (sIdx % 3) * 4}, ${144 + (sIdx % 3) * 4}, ${144 + (sIdx % 3) * 4})`;
      bCtx.fillRect(x + 1, 0, sheetW - 2, size - 72);
      for (let vy = 0; vy < size - 72; vy += 4) {
        if ((vy + sIdx * 8) % 12 === 0) {
          ctx.fillStyle = 'rgba(255, 248, 210, 0.025)';
          ctx.fillRect(x, vy, sheetW, 1);
          bCtx.fillStyle = 'rgba(190, 190, 190, 0.14)';
          bCtx.fillRect(x, vy, sheetW, 1);
        }
      }

      // Butt-joint wallpaper seam with subtle shadow & lifted edge relief
      ctx.strokeStyle = rgbStr(r - 34, g - 31, b - 24, 0.48);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, size - 72);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 250, 225, 0.10)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(x + 2.0, 0);
      ctx.lineTo(x + 2.0, size - 72);
      ctx.stroke();
      bCtx.strokeStyle = 'rgb(88, 88, 88)';
      bCtx.lineWidth = 2.0;
      bCtx.beginPath();
      bCtx.moveTo(x + 0.5, 0);
      bCtx.lineTo(x + 0.5, size - 72);
      bCtx.stroke();

      // Authentic Backrooms vertical dotted pinstripe + alternating arrow/chevron + muted botanical diamond motif
      const dotCol = rgbStr(r - 22, g - 20, b - 15, 0.34);
      const lineCol = rgbStr(r - 20, g - 18, b - 14, 0.36);
      const hiCol = rgbStr(r + 14, g + 13, b + 8, 0.16);
      for (let y = 12; y < size - 84; y += 16) {
        ctx.fillStyle = dotCol;
        ctx.fillRect(x + 14, y, 2, 5);
        ctx.fillRect(x + sheetW - 16, y, 2, 5);
      }
      for (let y = 32; y < size - 88; y += 96) {
        // Subtle dotted chevron bracket
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x + 24, y + 28);
        ctx.lineTo(x + 64, y + 4);
        ctx.lineTo(x + 104, y + 28);
        ctx.stroke();
        // Embossed relief along motif
        bCtx.strokeStyle = 'rgb(168, 168, 168)';
        bCtx.lineWidth = 2.4;
        bCtx.beginPath();
        bCtx.moveTo(x + 24, y + 28);
        bCtx.lineTo(x + 64, y + 4);
        bCtx.lineTo(x + 104, y + 28);
        bCtx.stroke();
        // Inner upward dashed stem & vintage diamond medallion
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x + 64, y + 10);
        ctx.lineTo(x + 64, y + 32);
        ctx.stroke();
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(x + 64, y + 36);
        ctx.lineTo(x + 78, y + 56);
        ctx.lineTo(x + 64, y + 76);
        ctx.lineTo(x + 50, y + 56);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = lineCol;
        ctx.beginPath();
        ctx.arc(x + 64, y + 56, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Irregular ceiling-junction yellowing & subtle water-leak vertical streaks
    const topAgeG = ctx.createLinearGradient(0, 0, 0, 150);
    topAgeG.addColorStop(0, 'rgba(62, 52, 26, 0.16)');
    topAgeG.addColorStop(1, 'rgba(62, 52, 26, 0.0)');
    ctx.fillStyle = topAgeG;
    ctx.fillRect(0, 0, size, 150);

    // Uneven capillary moisture wicking rising from damp subfloor carpet
    for (let x = 0; x < size; x += 32) {
      const hWick = 95 + Math.sin(x * 0.032) * 32 + Math.cos(x * 0.085) * 18;
      const wG = ctx.createLinearGradient(0, size - 72 - hWick, 0, size - 72);
      wG.addColorStop(0, 'rgba(34, 27, 15, 0.0)');
      wG.addColorStop(0.65, 'rgba(34, 27, 15, 0.13)');
      wG.addColorStop(1, 'rgba(28, 22, 12, 0.28)');
      ctx.fillStyle = wG;
      ctx.fillRect(x, size - 72 - hWick, 34, hWick);
      rCtx.fillStyle = 'rgb(165, 165, 165)';
      rCtx.fillRect(x, size - 72 - hWick * 0.6, 34, hWick * 0.6);
    }

    // Extruded rubberized vinyl cove baseboard with bevel shadow & shoe scuff marks
    const baseG = ctx.createLinearGradient(0, size - 72, 0, size);
    baseG.addColorStop(0, rgbStr(r - 78, g - 72, b - 58));
    baseG.addColorStop(0.14, rgbStr(r - 52, g - 48, b - 38));
    baseG.addColorStop(0.82, rgbStr(r - 60, g - 55, b - 44));
    baseG.addColorStop(1, rgbStr(r - 82, g - 76, b - 62));
    ctx.fillStyle = baseG;
    ctx.fillRect(0, size - 72, size, 72);
    for (let sc = 0; sc < 14; sc++) {
      const sx = ((sc * 197 + 41) % (size - 40));
      const sy = size - 52 + ((sc * 29) % 34);
      ctx.fillStyle = 'rgba(18, 15, 10, 0.24)';
      ctx.fillRect(sx, sy, 16 + (sc % 4) * 6, 3);
    }
    bCtx.fillStyle = 'rgb(212, 212, 212)';
    bCtx.fillRect(0, size - 72, size, 72);
    bCtx.fillStyle = 'rgb(235, 235, 235)';
    bCtx.fillRect(0, size - 74, size, 4);
    rCtx.fillStyle = 'rgb(122, 122, 122)';
    rCtx.fillRect(0, size - 72, size, 72);
  } else if (archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 8) {
    // High-res beveled glazed ceramic tiles with smooth sheen gradients and deep matte grout lines
    const tw = levelId === 8 ? 128 : 85;
    const th = levelId === 8 ? 64 : 85;
    bCtx.fillStyle = 'rgb(70, 70, 70)';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(225, 225, 225)';
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += th) {
      const off = levelId === 8 && (Math.floor(y / th) % 2) === 1 ? tw * 0.5 : 0;
      for (let x = -tw; x < size + tw; x += tw) {
        const shade = (Math.random() - 0.5) * 12;
        const tG = ctx.createLinearGradient(x + off, y, x + off + tw, y + th);
        tG.addColorStop(0, rgbStr(r + shade + 10, g + shade + 10, b + shade + 10));
        tG.addColorStop(1, rgbStr(r + shade - 8, g + shade - 8, b + shade - 8));
        ctx.fillStyle = tG;
        ctx.fillRect(x + off + 3, y + 3, tw - 6, th - 6);
        bCtx.fillStyle = 'rgb(200, 200, 200)';
        bCtx.fillRect(x + off + 3, y + 3, tw - 6, th - 6);
        rCtx.fillStyle = 'rgb(58, 58, 58)';
        rCtx.fillRect(x + off + 3, y + 3, tw - 6, th - 6);
      }
    }
    if (levelId === 8) {
      ctx.fillStyle = 'rgba(30, 64, 175, 0.85)';
      ctx.fillRect(0, 390, size, 74);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.font = 'bold 48px monospace';
      ctx.fillText('METRO SECTOR B', 260, 444);
    }
  } else if (archetype === 'hotel' || biome === 'hotel') {
    // Satin striped hotel wallpaper + carved dado panel wainscoting + brushed brass trim
    for (let x = 0; x < size; x += 64) {
      const gW = ctx.createLinearGradient(x, 0, x + 64, 0);
      gW.addColorStop(0, (x / 64) % 2 === 0 ? rgbStr(r - 16, g - 12, b - 12) : rgbStr(r + 8, g + 6, b + 6));
      gW.addColorStop(1, (x / 64) % 2 === 0 ? rgbStr(r - 8, g - 6, b - 6) : rgbStr(r + 2, g + 2, b + 2));
      ctx.fillStyle = gW;
      ctx.fillRect(x, 0, 64, size - 276);
    }
    ctx.fillStyle = rgbStr(72, 48, 36);
    ctx.fillRect(0, size - 276, size, 276);
    ctx.strokeStyle = rgbStr(102, 70, 50);
    ctx.lineWidth = 6;
    for (let x = 32; x < size; x += 240) {
      ctx.strokeRect(x, size - 236, 192, 196);
      bCtx.strokeStyle = 'rgb(215, 215, 215)';
      bCtx.lineWidth = 8;
      bCtx.strokeRect(x, size - 236, 192, 196);
    }
    ctx.fillStyle = rgbStr(184, 148, 86);
    ctx.fillRect(0, size - 288, size, 14);
    rCtx.fillStyle = 'rgb(88, 88, 88)';
    rCtx.fillRect(0, size - 288, size, 288);
  } else if (biome === 'crimson' || archetype === 'crimson_run') {
    for (let x = 0; x < size; x += 256) {
      ctx.strokeStyle = 'rgba(32, 8, 8, 0.72)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x + 4, 4, 248, size - 8);
      for (let vy = 96; vy < 380; vy += 32) {
        ctx.fillStyle = 'rgba(28, 12, 12, 0.65)';
        ctx.fillRect(x + 48, vy, 160, 12);
        bCtx.fillStyle = 'rgb(60, 60, 60)';
        bCtx.fillRect(x + 48, vy, 160, 12);
      }
    }
    ctx.fillStyle = 'rgba(220, 60, 60, 0.78)';
    ctx.fillRect(0, size - 120, size, 40);
  } else if (archetype === 'night_city' || biome === 'city' || biome === 'suburbs') {
    ctx.fillStyle = rgbStr(r - 6, g - 6, b - 4);
    ctx.fillRect(0, 0, size, size);
    for (let y = 64; y < size - 80; y += 168) {
      for (let x = 64; x < size - 64; x += 168) {
        const lit = Math.random() < 0.34;
        ctx.fillStyle = lit ? 'rgba(246, 218, 148, 0.76)' : 'rgba(24, 30, 44, 0.88)';
        ctx.fillRect(x, y, 108, 116);
        ctx.strokeStyle = rgbStr(r + 24, g + 24, b + 28, 0.55);
        ctx.lineWidth = 6;
        ctx.strokeRect(x, y, 108, 116);
        rCtx.fillStyle = 'rgb(42, 42, 42)';
        rCtx.fillRect(x, y, 108, 116);
      }
    }
  } else {
    // Cast architectural concrete & brushed structural panels with soft pour seams & tie-rod dimples
    for (let x = 0; x < size; x += 256) {
      const shade = (Math.random() - 0.5) * 14;
      const gPanel = ctx.createLinearGradient(x, 0, x + 256, size);
      gPanel.addColorStop(0, rgbStr(r + shade + 8, g + shade + 8, b + shade + 8));
      gPanel.addColorStop(1, rgbStr(r + shade - 10, g + shade - 10, b + shade - 10));
      ctx.fillStyle = gPanel;
      ctx.fillRect(x + 3, 3, 250, size - 6);
      ctx.strokeStyle = rgbStr(r - 26, g - 26, b - 26, 0.65);
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 3, 3, 250, size - 6);
      bCtx.strokeStyle = 'rgb(80, 80, 80)';
      bCtx.lineWidth = 5;
      bCtx.strokeRect(x + 3, 3, 250, size - 6);
    }
    if (archetype === 'bunker' || archetype === 'pipe_tunnels') {
      ctx.fillStyle = 'rgba(205, 152, 42, 0.62)';
      for (let x = -size; x < size * 2; x += 96) {
        ctx.beginPath();
        ctx.moveTo(x, size - 64);
        ctx.lineTo(x + 40, size - 64);
        ctx.lineTo(x + 12, size);
        ctx.lineTo(x - 28, size);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  const clean = archetype === 'poolrooms' || levelId === 28;
  overlayOrganicWear(ctx, rCtx, bCtx, size, clean ? 0.12 : 0.24, clean ? 2 : 8, clean ? 2 : 7);
  return { albedo: canvas, bump, rough };
}

function createFloorMaps(
  biome: BiomeId,
  archetype: ArchetypeId,
  baseColor: number,
  levelId: number,
  texSize = 1024,
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(texSize);
  const [bump, bCtx] = makeCanvas(texSize);
  const [rough, rCtx] = makeCanvas(texSize);
  if (texSize !== size) {
    const sc = texSize / size;
    ctx.scale(sc, sc);
    bCtx.scale(sc, sc);
    rCtx.scale(sc, sc);
  }
  const { r, g, b } = hexToRgb(baseColor);

  const isGlossTile = archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 5 || levelId === 12 || levelId === 27 || levelId === 9 || levelId === 13 || levelId === 22;
  const baseRough = isGlossTile ? 82 : 218;

  ctx.fillStyle = rgbStr(r, g, b);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(145, 145, 145)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = rgbStr(baseRough, baseRough, baseRough);
  rCtx.fillRect(0, 0, size, size);

  if (levelId === 9 || levelId === 13 || levelId === 22) {
    // Realistic hardwood parquet planks with curved natural wood fiber lines
    const pw = 128, ph = 48;
    for (let y = 0; y < size; y += ph) {
      const off = ((y / ph) % 2) * 64;
      for (let x = -pw; x < size + pw; x += pw) {
        const s = (Math.random() - 0.5) * 18;
        ctx.fillStyle = rgbStr(r + s, g + s * 0.78, b + s * 0.55);
        ctx.fillRect(x + off + 2, y + 2, pw - 4, ph - 4);
        bCtx.fillStyle = 'rgb(175, 175, 175)';
        bCtx.fillRect(x + off + 2, y + 2, pw - 4, ph - 4);

        ctx.strokeStyle = rgbStr(r - 24, g - 18, b - 12, 0.32);
        ctx.lineWidth = 1.6;
        for (let k = 0; k < 3; k++) {
          const gy = y + 10 + k * 12;
          ctx.beginPath();
          ctx.moveTo(x + off + 6, gy);
          ctx.bezierCurveTo(x + off + pw * 0.35, gy + (k % 2 ? 4 : -4), x + off + pw * 0.7, gy - (k % 2 ? 3 : -3), x + off + pw - 6, gy);
          ctx.stroke();
        }
      }
    }
  } else if (archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 5 || levelId === 12 || levelId === 27) {
    // High-definition honed stone / terrazzo / ceramic floor tiles with satin specular surface
    const tile = levelId === 5 ? 170 : 85;
    bCtx.fillStyle = 'rgb(72, 72, 72)';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(220, 220, 220)';
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const s = (Math.random() - 0.5) * 12;
        const gTile = ctx.createLinearGradient(x, y, x + tile, y + tile);
        gTile.addColorStop(0, rgbStr(r + s + 8, g + s + 8, b + s + 8));
        gTile.addColorStop(1, rgbStr(r + s - 8, g + s - 8, b + s - 8));
        ctx.fillStyle = gTile;
        ctx.fillRect(x + 3, y + 3, tile - 6, tile - 6);
        bCtx.fillStyle = 'rgb(195, 195, 195)';
        bCtx.fillRect(x + 3, y + 3, tile - 6, tile - 6);
        rCtx.fillStyle = 'rgb(64, 64, 64)';
        rCtx.fillRect(x + 3, y + 3, tile - 6, tile - 6);
      }
    }
  } else if (archetype === 'hotel' || biome === 'hotel') {
    // Rich woven damask corridor runner carpet
    ctx.strokeStyle = rgbStr(r + 44, g + 28, b + 14, 0.52);
    ctx.lineWidth = 4;
    for (let y = 0; y < size; y += 128) {
      for (let x = 0; x < size; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x + 64, y + 14);
        ctx.lineTo(x + 114, y + 64);
        ctx.lineTo(x + 64, y + 114);
        ctx.lineTo(x + 14, y + 64);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + 64, y + 64, 18, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (levelId === 16) {
    // Retro dark arcade woven carpet with crisp diagonal geometric ribbons (non-blocky)
    const cols = ['#22d3ee', '#f43f5e', '#facc15', '#a855f7'];
    ctx.lineWidth = 4;
    for (let i = 0; i < 48; i++) {
      ctx.strokeStyle = cols[i % cols.length];
      const ax = (i * 179) % 940 + 40;
      const ay = (i * 293) % 940 + 40;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 32, ay + (i % 2 === 0 ? 18 : -18));
      ctx.stroke();
    }
  } else if (biome === 'void' || archetype === 'void_liminal') {
    const tile = 256;
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const alt = ((x + y) / tile) % 2 === 0;
        ctx.fillStyle = alt ? rgbStr(r + 12, g + 14, b + 18) : rgbStr(r - 10, g - 10, b - 8);
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
  } else {
    // Photographic damp 1990s commercial cut-pile carpet: dense multi-directional twisted wool/nylon fiber tufts, subtle tile seams, worn traffic path & moisture darkening
    const tile = 256;
    for (let ty = 0; ty < size / tile; ty++) {
      for (let tx = 0; tx < size / tile; tx++) {
        const x = tx * tile;
        const y = ty * tile;
        const s = (Math.random() - 0.5) * 6;
        ctx.fillStyle = rgbStr(r + s, g + s * 0.92, b + s * 0.78);
        ctx.fillRect(x, y, tile, tile);
        // Subtle quarter-turn carpet tile nap luminance & fiber orientation weave
        const isVertNap = (tx + ty) % 2 === 0;
        const napGrad = isVertNap
          ? ctx.createLinearGradient(x, y, x + tile, y)
          : ctx.createLinearGradient(x, y, x, y + tile);
        napGrad.addColorStop(0, isVertNap ? 'rgba(255,250,230,0.03)' : 'rgba(18,14,8,0.035)');
        napGrad.addColorStop(0.5, 'rgba(0,0,0,0)');
        napGrad.addColorStop(1, isVertNap ? 'rgba(18,14,8,0.03)' : 'rgba(255,250,230,0.025)');
        ctx.fillStyle = napGrad;
        ctx.fillRect(x, y, tile, tile);
        // Subtle glued carpet tile seam (hairline depressed join, no hard grid boxes)
        ctx.strokeStyle = rgbStr(r - 20, g - 18, b - 15, 0.28);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
        bCtx.strokeStyle = 'rgb(112, 112, 112)';
        bCtx.lineWidth = 1.5;
        bCtx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
      }
    }

    // Worn damp foot-traffic lane & irregular subfloor moisture patches
    const trafficGrad = ctx.createLinearGradient(0, 0, size, 0);
    trafficGrad.addColorStop(0.0, 'rgba(0,0,0,0)');
    trafficGrad.addColorStop(0.26, 'rgba(36,28,15,0.065)');
    trafficGrad.addColorStop(0.5, 'rgba(28,22,12,0.12)');
    trafficGrad.addColorStop(0.74, 'rgba(36,28,15,0.065)');
    trafficGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = trafficGrad;
    ctx.fillRect(0, 0, size, size);

    for (let p = 0; p < 5; p++) {
      const px = Math.random() * size;
      const py = Math.random() * size;
      const pr = 110 + Math.random() * 145;
      const dg = ctx.createRadialGradient(px, py, 20, px, py, pr);
      dg.addColorStop(0, rgbStr(r - 18, g - 16, b - 12, 0.11));
      dg.addColorStop(0.65, rgbStr(r - 12, g - 11, b - 8, 0.05));
      dg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dense 18,000-tuft twisted wool/nylon fiber loops with micro-shadow & highlight curls (replaces fake 4px grid lines)
    for (let i = 0; i < 18000; i++) {
      const fx = Math.random() * size;
      const fy = Math.random() * size;
      const ang = (i % 7) * 0.89 + (Math.random() - 0.5) * 0.7;
      const len = 1.6 + Math.random() * 2.6;
      const ex = fx + Math.cos(ang) * len;
      const ey = fy + Math.sin(ang) * len;
      const mode = Math.random();
      if (mode < 0.48) {
        ctx.strokeStyle = rgbStr(r - 28, g - 25, b - 20, 0.20 + Math.random() * 0.16);
        bCtx.strokeStyle = 'rgba(72,72,72,0.58)';
      } else if (mode < 0.84) {
        ctx.strokeStyle = rgbStr(r + 18, g + 16, b + 11, 0.16 + Math.random() * 0.14);
        bCtx.strokeStyle = 'rgba(208,208,208,0.58)';
      } else {
        // Warm olive/brown wool twist accent fiber
        ctx.strokeStyle = rgbStr(r + 6, g - 4, b - 14, 0.18);
        bCtx.strokeStyle = 'rgba(162,162,162,0.45)';
      }
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      bCtx.lineWidth = 1.25;
      bCtx.beginPath();
      bCtx.moveTo(fx, fy);
      bCtx.lineTo(ex, ey);
      bCtx.stroke();
    }
    // Keep commercial wool carpet strictly matte (no plastic/marble floor glare)
    rCtx.fillStyle = 'rgb(236, 236, 236)';
    rCtx.fillRect(0, 0, size, size);
  }

  overlayOrganicWear(ctx, rCtx, bCtx, size, archetype === 'poolrooms' ? 0.10 : 0.20, 0, 4);
  return { albedo: canvas, bump, rough };
}

function createCeilingMaps(
  biome: BiomeId,
  archetype: ArchetypeId,
  baseColor: number,
  levelId: number,
  texSize = 1024,
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(texSize);
  const [bump, bCtx] = makeCanvas(texSize);
  const [rough, rCtx] = makeCanvas(texSize);
  if (texSize !== size) {
    const sc = texSize / size;
    ctx.scale(sc, sc);
    bCtx.scale(sc, sc);
    rCtx.scale(sc, sc);
  }
  const { r, g, b } = hexToRgb(baseColor);

  ctx.fillStyle = rgbStr(r, g, b);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(155, 155, 155)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218, 218, 218)';
  rCtx.fillRect(0, 0, size, size);

  if (biome === 'lobby' || archetype === 'office_maze' || levelId === 5 || levelId === 9 || levelId === 12) {
    // Authentic Armstrong fissured mineral-fiber acoustic ceiling panels + beveled aluminum T-bar suspension grid
    const tile = 256;
    const baseR = Math.min(228, r + 42);
    const baseG = Math.min(222, g + 40);
    const baseB = Math.min(204, b + 36);
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const tint = (Math.random() - 0.5) * 11;
        ctx.fillStyle = rgbStr(baseR + tint, baseG + tint, baseB + tint);
        ctx.fillRect(x + 7, y + 7, tile - 14, tile - 14);
        // Subtle recessed reveal edge shadow inside T-grid flange
        ctx.strokeStyle = rgbStr(baseR - 36, baseG - 35, baseB - 30, 0.34);
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 8.5, y + 8.5, tile - 17, tile - 17);
        bCtx.fillStyle = 'rgb(180, 180, 180)';
        bCtx.fillRect(x + 7, y + 7, tile - 14, tile - 14);
      }
    }
    // Realistic random worm-like mineral wool fissures + pinholes (replaces uniform computer dot grid)
    for (let f = 0; f < 1650; f++) {
      const fx = Math.random() * size;
      const fy = Math.random() * size;
      const isWorm = f % 3 !== 0;
      ctx.fillStyle = rgbStr(baseR - 58, baseG - 55, baseB - 48, 0.24 + Math.random() * 0.20);
      bCtx.fillStyle = 'rgb(88, 88, 88)';
      if (isWorm) {
        const a = Math.random() * Math.PI;
        const len = 3 + Math.random() * 8;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1.2 + Math.random() * 1.4;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + Math.cos(a) * len, fy + Math.sin(a) * len);
        ctx.stroke();
        bCtx.strokeStyle = 'rgb(84, 84, 84)';
        bCtx.lineWidth = 1.8;
        bCtx.beginPath();
        bCtx.moveTo(fx, fy);
        bCtx.lineTo(fx + Math.cos(a) * len, fy + Math.sin(a) * len);
        bCtx.stroke();
      } else {
        const pr = 1.0 + Math.random() * 1.6;
        ctx.fillRect(fx, fy, pr, pr);
        bCtx.fillRect(fx, fy, pr + 0.5, pr + 0.5);
      }
    }
    // Extruded enameled steel T-bar suspension grid runners with centerline shadow & metallic roughness contrast
    for (let i = 0; i <= size; i += tile) {
      ctx.fillStyle = rgbStr(baseR - 52, baseG - 50, baseB - 46);
      ctx.fillRect(i - 5, 0, 10, size);
      ctx.fillRect(0, i - 5, size, 10);
      ctx.fillStyle = rgbStr(baseR - 22, baseG - 20, baseB - 18, 0.65);
      ctx.fillRect(i - 2, 0, 4, size);
      ctx.fillRect(0, i - 2, size, 4);
      bCtx.fillStyle = 'rgb(232, 232, 232)';
      bCtx.fillRect(i - 5, 0, 10, size);
      bCtx.fillRect(0, i - 5, size, 10);
      rCtx.fillStyle = 'rgb(112, 112, 112)';
      rCtx.fillRect(i - 5, 0, 10, size);
      rCtx.fillRect(0, i - 5, size, 10);
    }
    // Soft subtle mineral discoloration across panels without repeating dark circular bullseyes
    const ageWash = ctx.createLinearGradient(0, 0, size, size);
    ageWash.addColorStop(0, 'rgba(92, 76, 44, 0.02)');
    ageWash.addColorStop(0.5, 'rgba(84, 68, 38, 0.05)');
    ageWash.addColorStop(1, 'rgba(92, 76, 44, 0.02)');
    ctx.fillStyle = ageWash;
    ctx.fillRect(0, 0, size, size);
  } else if (archetype === 'poolrooms' || levelId === 6 || levelId === 7) {
    const tile = 128;
    ctx.strokeStyle = rgbStr(r - 28, g - 22, b - 18, 0.65);
    ctx.lineWidth = 4;
    for (let i = 0; i <= size; i += tile) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }
  } else {
    ctx.strokeStyle = rgbStr(r - 24, g - 24, b - 24, 0.52);
    ctx.lineWidth = 8;
    for (let x = 0; x < size; x += 256) ctx.strokeRect(x + 6, 6, 244, size - 12);
  }

  const cleanCeil = archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 6 || levelId === 7 || levelId === 12 || levelId === 27 || levelId === 28;
  overlayOrganicWear(ctx, rCtx, bCtx, size, cleanCeil ? 0.10 : 0.18, cleanCeil ? 2 : 4, cleanCeil ? 0 : 2);
  return { albedo: canvas, bump, rough };
}

let cachedEnvMap: THREE.CanvasTexture | null = null;
export function getIndoorEnvironmentMap(): THREE.CanvasTexture {
  if (cachedEnvMap) return cachedEnvMap;
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#c8c6ba');
  grad.addColorStop(0.28, '#999282');
  grad.addColorStop(0.50, '#726959');
  grad.addColorStop(0.75, '#413a2f');
  grad.addColorStop(1.0, '#231f19');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft overhead studio fluorescent reflection bands
  ctx.fillStyle = 'rgba(255, 246, 224, 0.72)';
  for (let x = 10; x < w; x += 32) {
    ctx.fillRect(x, 7, 16, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedEnvMap = tex;
  return tex;
}

export function bumpToNormalMap(bumpCanvas: HTMLCanvasElement, strength = 2.2): THREE.CanvasTexture {
  const s = bumpCanvas.width;
  const srcData = bumpCanvas.getContext('2d')!.getImageData(0, 0, s, s).data;
  const [normC, nCtx] = makeCanvas(s);
  const out = nCtx.createImageData(s, s);
  const dst = out.data;
  const k = strength / 255;

  for (let y = 0; y < s; y++) {
    const ym = y === 0 ? s - 1 : y - 1;
    const yp = y + 1 === s ? 0 : y + 1;
    const row = y * s;
    const rowM = ym * s;
    const rowP = yp * s;
    for (let x = 0; x < s; x++) {
      const xm = x === 0 ? s - 1 : x - 1;
      const xp = x + 1 === s ? 0 : x + 1;
      const nx = (srcData[(row + xm) << 2] - srcData[(row + xp) << 2]) * k;
      const ny = (srcData[(rowM + x) << 2] - srcData[(rowP + x) << 2]) * k;
      const invL = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (row + x) << 2;
      dst[i] = ((nx * invL * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[i + 1] = ((ny * invL * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[i + 2] = ((invL * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[i + 3] = 255;
    }
  }
  nCtx.putImageData(out, 0, 0);
  return toTexture(normC, false, 1, 1);
}

let cachedContactShadowTex: THREE.CanvasTexture | null = null;
export function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const size = 128;
  const [c, ctx] = makeCanvas(size);
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.06, size * 0.5, size * 0.5, size * 0.5);
  g.addColorStop(0.0, 'rgba(6, 7, 10, 0.56)');
  g.addColorStop(0.42, 'rgba(8, 10, 14, 0.34)');
  g.addColorStop(0.75, 'rgba(10, 12, 16, 0.12)');
  g.addColorStop(1.0, 'rgba(10, 12, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedContactShadowTex = tex;
  return tex;
}

let cachedWaterBumpTex: THREE.CanvasTexture | null = null;
export function getWaterBumpTexture(): THREE.CanvasTexture {
  if (cachedWaterBumpTex) return cachedWaterBumpTex;
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const w1 = Math.sin(u * 3 + Math.cos(v * 2) * 0.8);
      const w2 = Math.cos(v * 4 - Math.sin(u * 3) * 0.7);
      const w3 = Math.sin((u + v) * 5) * 0.45;
      const lum = Math.max(0, Math.min(255, Math.round(128 + (w1 + w2 + w3) * 34)));
      const idx = (y * size + x) * 4;
      img.data[idx] = lum;
      img.data[idx + 1] = lum;
      img.data[idx + 2] = lum;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  cachedWaterBumpTex = tex;
  return tex;
}

let cachedGrimeTex: THREE.CanvasTexture | null = null;
export function getGrimePatchTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedGrimeTex) return cachedGrimeTex;
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const lobes = [
    { x: 128, y: 128, r: 96, a: 0.42 },
    { x: 96, y: 112, r: 64, a: 0.34 },
    { x: 158, y: 142, r: 62, a: 0.32 },
    { x: 132, y: 88, r: 54, a: 0.28 },
    { x: 108, y: 158, r: 50, a: 0.26 },
  ];
  for (const lb of lobes) {
    const grad = ctx.createRadialGradient(lb.x, lb.y, lb.r * 0.14, lb.x, lb.y, lb.r);
    grad.addColorStop(0, `rgba(28, 24, 18, ${lb.a})`);
    grad.addColorStop(0.65, `rgba(38, 32, 24, ${lb.a * 0.45})`);
    grad.addColorStop(1, 'rgba(38, 32, 24, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lb.x, lb.y, lb.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedGrimeTex = tex;
  return tex;
}

function disposeBundle(bundle: MaterialBundle): void {
  const seen = new Set<THREE.Texture>();
  const mats = [bundle.wall, bundle.floor, bundle.ceiling, bundle.pillar, bundle.trim];
  for (const m of mats) {
    for (const t of [m.map, m.normalMap, m.roughnessMap]) {
      if (t && !seen.has(t)) {
        seen.add(t);
        t.dispose();
      }
    }
    m.dispose();
  }
}

const MAX_BIOME_CACHE = 10;

export function clearBiomeMaterialCache(): void {
  for (const b of cache.values()) disposeBundle(b);
  cache.clear();
}

export function getBiomeMaterials(
  biome: BiomeId,
  archetype: ArchetypeId,
  wallColor: number,
  floorColor: number,
  ceilingColor: number,
  levelId = -1,
  quality: 'low' | 'medium' | 'high' = 'high',
): MaterialBundle {
  const presetSize: 256 | 512 | 1024 = quality === 'high' ? 1024 : 512;
  const texSize: 256 | 512 | 1024 = Math.min(presetSize, textureSizeBudget) as 256 | 512 | 1024;
  const key = `${levelId}:${biome}:${archetype}:${wallColor}:${floorColor}:${ceilingColor}:${texSize}:${textureAnisotropyBudget}`;
  const existing = cache.get(key);
  if (existing) {
    // Refresh LRU order cleanly
    cache.delete(key);
    cache.set(key, existing);
    return existing;
  }

  const wMaps = createWallMaps(biome, archetype, wallColor, levelId, texSize);
  const fMaps = createFloorMaps(biome, archetype, floorColor, levelId, texSize);
  const cMaps = createCeilingMaps(biome, archetype, ceilingColor, levelId, texSize);

  const wallTex = toTexture(wMaps.albedo, true);
  const wallNorm = bumpToNormalMap(wMaps.bump, 2.35);
  const wallRough = toTexture(wMaps.rough, false);
  const floorTex = toTexture(fMaps.albedo, true);
  const floorNorm = bumpToNormalMap(fMaps.bump, 2.65);
  const floorRough = toTexture(fMaps.rough, false);
  const ceilTex = toTexture(cMaps.albedo, true);
  const ceilNorm = bumpToNormalMap(cMaps.bump, 1.95);
  const ceilRough = toTexture(cMaps.rough, false);
  if (quality === 'low') {
    const lowAniso = Math.min(textureAnisotropyBudget, 4);
    for (const t of [wallTex, wallNorm, wallRough, floorTex, floorNorm, floorRough, ceilTex, ceilNorm, ceilRough]) {
      t.anisotropy = lowAniso;
    }
  }

  const isTile = archetype === 'poolrooms' || biome === 'poolrooms' || levelId === 8 || levelId === 12;
  const isMetal = archetype === 'bunker' || archetype === 'pipe_tunnels' || levelId === 10 || levelId === 11 || levelId === 21 || levelId === 27;

  const bundle: MaterialBundle = {
    wall: new THREE.MeshStandardMaterial({
      map: wallTex,
      normalMap: wallNorm,
      normalScale: new THREE.Vector2(0.82, 0.82),
      roughnessMap: wallRough,
      roughness: isTile ? 0.45 : isMetal ? 0.62 : 0.94,
      metalness: isMetal ? 0.28 : 0.03,
      envMapIntensity: isTile || isMetal ? 0.85 : 0.36,
      vertexColors: true,
    }),
    floor: new THREE.MeshStandardMaterial({
      map: floorTex,
      normalMap: floorNorm,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: floorRough,
      roughness: isTile || biome === 'flooded' || levelId === 17 ? 0.42 : 0.96,
      metalness: biome === 'flooded' ? 0.14 : isMetal ? 0.18 : 0.02,
      envMapIntensity: isTile || biome === 'flooded' ? 0.9 : 0.34,
      vertexColors: true,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilTex,
      normalMap: ceilNorm,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: ceilRough,
      roughness: isTile ? 0.48 : 0.92,
      metalness: isMetal ? 0.16 : 0.05,
      envMapIntensity: 0.38,
      vertexColors: true,
    }),
    pillar: new THREE.MeshStandardMaterial({
      map: wallTex,
      normalMap: wallNorm,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughness: isMetal ? 0.48 : isTile ? 0.36 : 0.82,
      metalness: isMetal ? 0.34 : 0.06,
      envMapIntensity: 0.55,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: isMetal ? 0x454d58 : isTile ? 0x90adb6 : levelId === 13 || levelId === 22 || levelId === 3 ? 0x5c3c24 : 0x555046,
      roughness: isMetal ? 0.38 : 0.54,
      metalness: isMetal ? 0.56 : 0.18,
      envMapIntensity: 0.72,
    }),
  };

  for (const m of [bundle.wall, bundle.floor, bundle.ceiling, bundle.pillar, bundle.trim]) {
    m.userData.sharedCached = true;
  }

  while (cache.size >= MAX_BIOME_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldBundle = cache.get(oldestKey);
    if (oldBundle) disposeBundle(oldBundle);
    cache.delete(oldestKey);
  }

  cache.set(key, bundle);
  return bundle;
}
