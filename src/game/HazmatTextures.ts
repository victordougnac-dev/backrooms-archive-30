import * as THREE from 'three';

export interface HazmatPbrTextures {
  suitAlbedoTex: THREE.CanvasTexture;
  suitNormalTex: THREE.CanvasTexture;
  suitRoughTex: THREE.CanvasTexture;
  suitAoTex: THREE.CanvasTexture;
  rubberNormalTex: THREE.CanvasTexture;
  rubberRoughTex: THREE.CanvasTexture;
  metalNormalTex: THREE.CanvasTexture;
  metalRoughTex: THREE.CanvasTexture;
  visorRoughTex: THREE.CanvasTexture;
  bootTreadNormalTex: THREE.CanvasTexture;
}

let cachedHazmatPbr: HazmatPbrTextures | null = null;

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    const row = y * size;
    const rowUp = ym1 * size;
    const rowDn = yp1 * size;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;

      const tl = height[rowUp + xm1];
      const t = height[rowUp + x];
      const tr = height[rowUp + xp1];
      const l = height[row + xm1];
      const r = height[row + xp1];
      const bl = height[rowDn + xm1];
      const b = height[rowDn + x];
      const br = height[rowDn + xp1];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, nz);

      const idx = (row + x) * 4;
      out[idx] = Math.max(0, Math.min(255, Math.round((-dx * invLen * 0.5 + 0.5) * 255)));
      out[idx + 1] = Math.max(0, Math.min(255, Math.round((-dy * invLen * 0.5 + 0.5) * 255)));
      out[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function configureTex(tex: THREE.CanvasTexture, isColor = false, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates shared high-resolution procedural PBR maps for industrial Hazmat
 * Tyvek/Nomex fabric, molded EPDM rubber, brushed alloy hardware, optical
 * polycarbonate visor micro-wear, and deep-lugged chemical boot outsoles.
 */
export function ensureSharedHazmatTextures(): HazmatPbrTextures | null {
  if (cachedHazmatPbr) return cachedHazmatPbr;
  if (typeof document === 'undefined') return null;

  // 1. Primary Technical Fabric PBR Maps (2048x2048 for crisp close-up weave & seams)
  const S = 2048;
  const suitHeight = new Float32Array(S * S);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = S;
  albedoCanvas.height = S;
  const aCtx = albedoCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = S;
  roughCanvas.height = S;
  const rCtx = roughCanvas.getContext('2d');

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = S;
  aoCanvas.height = S;
  const aoCtx = aoCanvas.getContext('2d');

  if (!aCtx || !rCtx || !aoCtx) return null;

  const aImg = aCtx.createImageData(S, S);
  const rImg = rCtx.createImageData(S, S);
  const aoImg = aoCtx.createImageData(S, S);
  const aData = aImg.data;
  const rData = rImg.data;
  const aoData = aoImg.data;

  // Precompute seam band coordinates for welded panel transitions & double stitching
  const seamY1 = 512;
  const seamY2 = 1536;
  const seamX1 = 1024;

  for (let y = 0; y < S; y++) {
    const ny = y / S;
    // Broad realistic multi-harmonic garment creases + lower-hem dust band
    const foldWaveY = Math.sin(ny * Math.PI * 6.0) * 0.16;
    const dustWear = Math.max(0, Math.sin(ny * Math.PI * 2.0 + 0.4)) * 0.05;

    const dySeam1 = Math.abs(y - seamY1);
    const dySeam2 = Math.abs(y - seamY2);
    const nearHSeam = Math.min(dySeam1, dySeam2);

    for (let x = 0; x < S; x++) {
      const nx = x / S;
      const dxSeam = Math.abs(x - seamX1);

      // Fine ripstop cross-weave (2px warp/weft interlock + subtle ripstop grid every 24px)
      const warp = Math.sin(x * 1.5708);
      const weft = Math.sin(y * 1.5708);
      const weave = ((x ^ y) & 2 ? 0.045 : -0.045) + (warp + weft) * 0.022;
      const ripstopCell = (x % 24 < 2 || y % 24 < 2) ? 0.065 : 0;

      // Diagonal fabric tension folds & spunbond micro-grain
      const microNoise = (hash2D(x, y, 71) - 0.5) * 0.08;
      const drapeFold =
        Math.sin(nx * Math.PI * 4.0 + Math.sin(ny * Math.PI * 6.0) * 1.45) * 0.18 +
        Math.cos(ny * Math.PI * 10.0 - nx * Math.PI * 2.0) * 0.10 +
        foldWaveY;

      // Heat-welded seam welt & twin stitch needle tracks
      let seamLift = 0;
      let stitchDimple = 0;
      let seamTone = 0;
      let seamRoughBias = 0;

      const minSeamDist = Math.min(nearHSeam, dxSeam);
      if (minSeamDist < 18) {
        seamLift = Math.cos((minSeamDist / 18) * Math.PI * 0.5) * 0.24;
        seamTone = -0.055;
        seamRoughBias = -38;
      }
      // Double-needle stitch rows at +/- 11px from seam centerline
      const stitchTrack = Math.min(Math.abs(nearHSeam - 11), Math.abs(dxSeam - 11));
      if (stitchTrack < 1.8) {
        const along = nearHSeam < dxSeam ? x : y;
        const threadDash = along % 14 < 9 ? 1 : -0.45;
        stitchDimple = threadDash * 0.19;
        seamTone += threadDash > 0 ? 0.04 : -0.14;
      }

      const h = 0.5 + drapeFold + weave + ripstopCell + microNoise + seamLift + stitchDimple;
      const idx = y * S + x;
      suitHeight[idx] = h;

      // Neutral monochrome albedo base (multiplied by suitMainMat.color so color selection stays exact)
      const panelShift = ((x < seamX1 ? 0.015 : -0.015) + (y > seamY1 && y < seamY2 ? 0.01 : -0.01));
      const baseLum = Math.max(
        182,
        Math.min(
          255,
          Math.round((0.93 + drapeFold * 0.08 + weave * 0.25 + ripstopCell * 0.35 + microNoise * 0.35 + seamTone + panelShift - dustWear) * 255),
        ),
      );
      const p4 = idx * 4;
      aData[p4] = baseLum;
      aData[p4 + 1] = Math.max(178, baseLum - Math.round(dustWear * 45));
      aData[p4 + 2] = Math.max(172, baseLum - Math.round(dustWear * 80));
      aData[p4 + 3] = 255;

      // Roughness: matte woven body (~0.70-0.80), burnished fold crests (~0.54), slick heat-taped seams (~0.45)
      const roughVal = Math.max(
        98,
        Math.min(
          238,
          Math.round(182 - drapeFold * 38 - ripstopCell * 75 + microNoise * 90 + seamRoughBias + dustWear * 140),
        ),
      );
      rData[p4] = roughVal;
      rData[p4 + 1] = roughVal;
      rData[p4 + 2] = roughVal;
      rData[p4 + 3] = 255;

      // Ambient occlusion in recessed creases, weave valleys, and seam edges
      const aoVal = Math.max(
        145,
        Math.min(255, Math.round((0.92 + drapeFold * 0.16 + stitchDimple * 0.32 - Math.abs(seamTone) * 0.4) * 255)),
      );
      aoData[p4] = aoVal;
      aoData[p4 + 1] = aoVal;
      aoData[p4 + 2] = aoVal;
      aoData[p4 + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  const normalCanvas = buildNormalFromHeight(suitHeight, S, 2.6);

  // 2. Molded EPDM / Butyl Rubber Stipple PBR (512x512)
  const R = 512;
  const rubH = new Float32Array(R * R);
  const rubRoughCanvas = document.createElement('canvas');
  rubRoughCanvas.width = R;
  rubRoughCanvas.height = R;
  const rrCtx = rubRoughCanvas.getContext('2d')!;
  const rrImg = rrCtx.createImageData(R, R);
  const rrData = rrImg.data;
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < R; x++) {
      const stipple = hash2D(x >> 1, y >> 1, 13) * 0.42 + hash2D(x, y, 29) * 0.22;
      const moldLine = Math.abs((y % 128) - 64) < 1.5 ? -0.18 : 0;
      const idx = y * R + x;
      rubH[idx] = 0.5 + stipple + moldLine;
      const rv = Math.max(92, Math.min(205, Math.round(138 + stipple * 68)));
      const p4 = idx * 4;
      rrData[p4] = rv;
      rrData[p4 + 1] = rv;
      rrData[p4 + 2] = rv;
      rrData[p4 + 3] = 255;
    }
  }
  rrCtx.putImageData(rrImg, 0, 0);
  const rubNormCanvas = buildNormalFromHeight(rubH, R, 1.9);

  // 3. Brushed Anodized Metal & Industrial Hardware PBR (512x512)
  const M = 512;
  const metH = new Float32Array(M * M);
  const metRoughCanvas = document.createElement('canvas');
  metRoughCanvas.width = M;
  metRoughCanvas.height = M;
  const mrCtx = metRoughCanvas.getContext('2d')!;
  const mrImg = mrCtx.createImageData(M, M);
  const mrData = mrImg.data;
  for (let y = 0; y < M; y++) {
    const streak = (hash2D(0, y, 91) - 0.5) * 0.25;
    for (let x = 0; x < M; x++) {
      const brush = Math.sin(y * 0.85) * 0.08 + streak + (hash2D(x, y, 47) - 0.5) * 0.08;
      const wearScratch = hash2D(x >> 3, y >> 1, 103) > 0.996 ? -0.22 : 0;
      const idx = y * M + x;
      metH[idx] = 0.5 + brush + wearScratch;
      const rv = Math.max(58, Math.min(168, Math.round(92 + streak * 85 + Math.abs(wearScratch) * 140)));
      const p4 = idx * 4;
      mrData[p4] = rv;
      mrData[p4 + 1] = rv;
      mrData[p4 + 2] = rv;
      mrData[p4 + 3] = 255;
    }
  }
  mrCtx.putImageData(mrImg, 0, 0);
  const metNormCanvas = buildNormalFromHeight(metH, M, 1.6);

  // 4. Polycarbonate Visor Subtle Micro-Wear Roughness Map (512x512 — crystal-clear center, subtle edge wear)
  const V = 512;
  const visorRoughCanvas = document.createElement('canvas');
  visorRoughCanvas.width = V;
  visorRoughCanvas.height = V;
  const vrCtx = visorRoughCanvas.getContext('2d')!;
  vrCtx.fillStyle = '#121212'; // ultra-smooth ~0.07 optical center
  vrCtx.fillRect(0, 0, V, V);
  const edgeGrad = vrCtx.createRadialGradient(V * 0.5, V * 0.5, V * 0.28, V * 0.5, V * 0.5, V * 0.56);
  edgeGrad.addColorStop(0, 'rgba(20, 20, 20, 0)');
  edgeGrad.addColorStop(1, 'rgba(110, 110, 110, 0.55)');
  vrCtx.fillStyle = edgeGrad;
  vrCtx.fillRect(0, 0, V, V);
  vrCtx.strokeStyle = 'rgba(130, 130, 130, 0.22)';
  vrCtx.lineWidth = 1;
  for (let i = 0; i < 28; i++) {
    const sx = hash2D(i, 1, 55) * V;
    const sy = hash2D(i, 2, 55) * V;
    const len = 10 + hash2D(i, 3, 55) * 32;
    const ang = hash2D(i, 4, 55) * Math.PI * 2;
    vrCtx.beginPath();
    vrCtx.moveTo(sx, sy);
    vrCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    vrCtx.stroke();
  }

  // 5. Heavy Boot Chevron Lug Outsole Normal Map (512x512)
  const B = 512;
  const bootH = new Float32Array(B * B);
  for (let y = 0; y < B; y++) {
    for (let x = 0; x < B; x++) {
      const cx = Math.abs(x / B - 0.5);
      const chevron = Math.sin((y / B) * Math.PI * 22 + cx * 14.0);
      const lug = chevron > 0.05 ? 0.85 : 0.15;
      const gran = (hash2D(x, y, 77) - 0.5) * 0.08;
      bootH[y * B + x] = lug + gran;
    }
  }
  const bootNormCanvas = buildNormalFromHeight(bootH, B, 2.8);

  cachedHazmatPbr = {
    suitAlbedoTex: configureTex(new THREE.CanvasTexture(albedoCanvas), true, 1.5, 1.5),
    suitNormalTex: configureTex(new THREE.CanvasTexture(normalCanvas), false, 1.5, 1.5),
    suitRoughTex: configureTex(new THREE.CanvasTexture(roughCanvas), false, 1.5, 1.5),
    suitAoTex: configureTex(new THREE.CanvasTexture(aoCanvas), false, 1.5, 1.5),
    rubberNormalTex: configureTex(new THREE.CanvasTexture(rubNormCanvas), false, 2, 2),
    rubberRoughTex: configureTex(new THREE.CanvasTexture(rubRoughCanvas), false, 2, 2),
    metalNormalTex: configureTex(new THREE.CanvasTexture(metNormCanvas), false, 2, 2),
    metalRoughTex: configureTex(new THREE.CanvasTexture(metRoughCanvas), false, 2, 2),
    visorRoughTex: configureTex(new THREE.CanvasTexture(visorRoughCanvas), false, 1, 1),
    bootTreadNormalTex: configureTex(new THREE.CanvasTexture(bootNormCanvas), false, 1, 2),
  };

  return cachedHazmatPbr;
}
