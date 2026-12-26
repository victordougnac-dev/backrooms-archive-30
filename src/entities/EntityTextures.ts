import * as THREE from 'three';

export type CreatureMaterialKey =
  | 'necrotic_cable'
  | 'oxidized_copper'
  | 'calcified_bone'
  | 'wet_sump_hide'
  | 'asphalt_keratin'
  | 'porcelain_cracked'
  | 'wool_charcoal'
  | 'brass_joint'
  | 'chlorine_mucous'
  | 'neon_trunks'
  | 'scorched_wool'
  | 'necrotic_ash'
  | 'cryo_chitin'
  | 'fiber_cable'
  | 'slag_iron'
  | 'asbestos_apron'
  | 'latex_film'
  | 'scrubs_iodine'
  | 'navy_leather'
  | 'charred_bark'
  | 'shelf_fungi'
  | 'fiberglass_jester'
  | 'hydraulic_steel'
  | 'ochre_linen'
  | 'obsidian_glass'
  | 'circus_stripe'
  | 'pustule_latex'
  | 'canvas_sack'
  | 'colossus_hide'
  | 'verdigris_brass'
  | 'diving_canvas'
  | 'quartz_slate'
  | 'amethyst_shard'
  | 'obsidian_bone'
  | 'sandstone_mask'
  | 'funeral_linen'
  | 'biotissue_pale'
  | 'crimson_muscle'
  | 'liturgical_plum'
  | 'carrara_marble'
  | 'void_slate'
  | 'astrolabe_brass';

const matCache = new Map<string, THREE.MeshStandardMaterial>();

function hash2(x: number, y: number, s: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 41.3) * 43758.5453;
  return n - Math.floor(n);
}

function makeProceduralMaps(
  key: string,
  baseHex: number,
  secondaryHex: number,
  roughBase: number,
  pattern:
    | 'fibers'
    | 'scales'
    | 'cracks'
    | 'weave'
    | 'stripes'
    | 'veins'
    | 'marble'
    | 'rust'
    | 'bark',
): { map?: THREE.CanvasTexture; normalMap?: THREE.CanvasTexture; roughnessMap?: THREE.CanvasTexture } {
  if (typeof document === 'undefined') return {};
  const size = 512;
  const colC = document.createElement('canvas');
  const hgtC = document.createElement('canvas');
  const nrmC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  colC.width = hgtC.width = nrmC.width = rghC.width = size;
  colC.height = hgtC.height = nrmC.height = rghC.height = size;
  const ctx = colC.getContext('2d')!;
  const hCtx = hgtC.getContext('2d', { willReadFrequently: true })!;
  const nCtx = nrmC.getContext('2d')!;
  const rCtx = rghC.getContext('2d')!;

  const r1 = (baseHex >> 16) & 0xff;
  const g1 = (baseHex >> 8) & 0xff;
  const b1 = baseHex & 0xff;
  const r2 = (secondaryHex >> 16) & 0xff;
  const g2 = (secondaryHex >> 8) & 0xff;
  const b2 = secondaryHex & 0xff;

  ctx.fillStyle = `rgb(${r1},${g1},${b1})`;
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);
  const roughVal = Math.max(18, Math.min(246, Math.round(roughBase * 255)));
  rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
  rCtx.fillRect(0, 0, size, size);

  const seed = key.split('').reduce((a, ch) => a + ch.charCodeAt(0) * 17, 3);

  // Sub-surface mottling & organic bruising base variation
  for (let i = 0; i < 220; i++) {
    const x = hash2(i, 71, seed) * size;
    const y = hash2(i, 72, seed) * size;
    const rad = 12 + hash2(i, 73, seed) * 34;
    const mix = hash2(i, 74, seed);
    const rr = Math.round(r1 * (1 - mix * 0.45) + r2 * (mix * 0.45));
    const gg = Math.round(g1 * (1 - mix * 0.45) + g2 * (mix * 0.45));
    const bb = Math.round(b1 * (1 - mix * 0.45) + b2 * (mix * 0.45));
    ctx.fillStyle = `rgba(${rr},${gg},${bb},0.16)`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();

    const hv = Math.round(114 + mix * 28);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.22)`;
    hCtx.beginPath();
    hCtx.arc(x, y, rad * 0.85, 0, Math.PI * 2);
    hCtx.fill();
  }

  if (pattern === 'fibers' || pattern === 'bark') {
    const count = pattern === 'bark' ? 920 : 1280;
    for (let i = 0; i < count; i++) {
      const x = hash2(i, 1, seed) * size;
      const y = hash2(i, 2, seed) * size;
      const len = 24 + hash2(i, 3, seed) * 68;
      const w = pattern === 'bark' ? 2.0 + hash2(i, 4, seed) * 6.0 : 1.0 + hash2(i, 4, seed) * 3.0;
      const mix = hash2(i, 5, seed);
      const r = Math.round(r1 * (1 - mix) + r2 * mix);
      const g = Math.round(g1 * (1 - mix) + g2 * mix);
      const b = Math.round(b1 * (1 - mix) + b2 * mix);
      ctx.strokeStyle = `rgba(${r},${g},${b},0.58)`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const cx = x + (hash2(i, 6, seed) - 0.5) * 18;
      const ex = x + (hash2(i, 7, seed) - 0.5) * 14;
      ctx.quadraticCurveTo(cx, y + len * 0.5, ex, y + len);
      ctx.stroke();

      const bv = Math.round(62 + mix * 165);
      hCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.55)`;
      hCtx.lineWidth = w;
      hCtx.beginPath();
      hCtx.moveTo(x, y);
      hCtx.quadraticCurveTo(cx, y + len * 0.5, ex, y + len);
      hCtx.stroke();
    }
  } else if (pattern === 'scales' || pattern === 'rust') {
    for (let i = 0; i < 950; i++) {
      const x = hash2(i, 11, seed) * size;
      const y = hash2(i, 12, seed) * size;
      const rad = pattern === 'rust' ? 4 + hash2(i, 13, seed) * 20 : 3 + hash2(i, 13, seed) * 9;
      const mix = hash2(i, 14, seed);
      const r = Math.round(r1 * (1 - mix) + r2 * mix);
      const g = Math.round(g1 * (1 - mix) + g2 * mix);
      const b = Math.round(b1 * (1 - mix) + b2 * mix);
      ctx.fillStyle = `rgba(${r},${g},${b},0.46)`;
      ctx.beginPath();
      ctx.ellipse(x, y, rad, rad * 0.72, mix * Math.PI, 0, Math.PI * 2);
      ctx.fill();

      const bv = pattern === 'scales' ? 182 : 84;
      hCtx.fillStyle = `rgba(${bv},${bv},${bv},0.42)`;
      hCtx.beginPath();
      hCtx.ellipse(x, y, rad * 0.85, rad * 0.62, mix * Math.PI, 0, Math.PI * 2);
      hCtx.fill();

      const rv = Math.max(12, Math.min(250, Math.round((roughBase + (mix - 0.5) * 0.42) * 255)));
      rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.5)`;
      rCtx.beginPath();
      rCtx.arc(x, y, rad, 0, Math.PI * 2);
      rCtx.fill();
    }
  } else if (pattern === 'cracks' || pattern === 'veins' || pattern === 'marble') {
    const count = pattern === 'cracks' ? 76 : pattern === 'marble' ? 48 : 96;
    for (let i = 0; i < count; i++) {
      let x = hash2(i, 21, seed) * size;
      let y = hash2(i, 22, seed) * size;
      ctx.strokeStyle = `rgba(${r2},${g2},${b2},${pattern === 'cracks' ? 0.68 : 0.48})`;
      ctx.lineWidth = pattern === 'cracks' ? 1.1 + hash2(i, 23, seed) * 1.8 : 1.5 + hash2(i, 23, seed) * 3.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      hCtx.strokeStyle = pattern === 'cracks' ? 'rgba(28,28,28,0.80)' : 'rgba(176,176,176,0.52)';
      hCtx.lineWidth = ctx.lineWidth;
      hCtx.beginPath();
      hCtx.moveTo(x, y);
      for (let s = 0; s < 10; s++) {
        x += (hash2(i * 10 + s, 24, seed) - 0.5) * 48;
        y += (hash2(i * 10 + s, 25, seed) - 0.35) * 48;
        ctx.lineTo(x, y);
        hCtx.lineTo(x, y);
      }
      ctx.stroke();
      hCtx.stroke();
    }
  } else if (pattern === 'stripes') {
    const stripeW = 48;
    for (let x = 0; x < size; x += stripeW * 2) {
      ctx.fillStyle = `rgba(${r2},${g2},${b2},0.82)`;
      ctx.fillRect(x, 0, stripeW, size);
      hCtx.fillStyle = 'rgba(155,155,155,0.28)';
      hCtx.fillRect(x, 0, stripeW, size);
    }
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 31, seed) * size;
      const y = hash2(i, 32, seed) * size;
      ctx.fillStyle = 'rgba(22,16,12,0.22)';
      ctx.fillRect(x, y, 8 + hash2(i, 33, seed) * 22, 3);
    }
  } else {
    // 'weave' — linen / suit / burlap cross-thread micro-relief
    ctx.strokeStyle = `rgba(${r2},${g2},${b2},0.32)`;
    ctx.lineWidth = 1.2;
    for (let p = 0; p < size; p += 5) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
      hCtx.strokeStyle = p % 10 === 0 ? 'rgba(176,176,176,0.42)' : 'rgba(84,84,84,0.42)';
      hCtx.beginPath();
      hCtx.moveTo(p, 0);
      hCtx.lineTo(p, size);
      hCtx.moveTo(0, p);
      hCtx.lineTo(size, p);
      hCtx.stroke();
    }
  }

  // Fine pore & scar wear grain
  for (let i = 0; i < 380; i++) {
    const x = hash2(i, 91, seed) * size;
    const y = hash2(i, 92, seed) * size;
    const rad = 2 + hash2(i, 93, seed) * 9;
    ctx.fillStyle = 'rgba(12, 10, 8, 0.11)';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    rCtx.fillStyle = i % 2 === 0 ? 'rgba(42,42,42,0.16)' : 'rgba(225,225,225,0.14)';
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 0.9, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Sobel gradient -> true tangent-space normalMap for crisp directional flashlight relief
  const hImg = hCtx.getImageData(0, 0, size, size).data;
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const strScale = (pattern === 'bark' || pattern === 'fibers' ? 2.4 : 1.75) / 255;
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const yPrev = ((y - 1) & mask) * size;
    const yCurr = y * size;
    const yNext = ((y + 1) & mask) * size;
    for (let x = 0; x < size; x++) {
      const xPrev = (x - 1) & mask;
      const xNext = (x + 1) & mask;
      const tl = hImg[(yPrev + xPrev) << 2];
      const t = hImg[(yPrev + x) << 2];
      const tr = hImg[(yPrev + xNext) << 2];
      const l = hImg[(yCurr + xPrev) << 2];
      const r = hImg[(yCurr + xNext) << 2];
      const bl = hImg[(yNext + xPrev) << 2];
      const b = hImg[(yNext + x) << 2];
      const br = hImg[(yNext + xNext) << 2];
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dx * strScale;
      const ny = -dy * strScale;
      const invLen = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
      const idx = (yCurr + x) << 2;
      nd[idx] = (nx * invLen + 127.5) | 0;
      nd[idx + 1] = (ny * invLen + 127.5) | 0;
      nd[idx + 2] = (invLen + 127.5) | 0;
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const wrap = (tex: THREE.CanvasTexture, srgb: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: wrap(new THREE.CanvasTexture(colC), true),
    normalMap: wrap(new THREE.CanvasTexture(nrmC), false),
    roughnessMap: wrap(new THREE.CanvasTexture(rghC), false),
  };
}

const SPEC_TABLE: Record<
  CreatureMaterialKey,
  {
    color: number;
    secondary: number;
    roughness: number;
    metalness: number;
    pattern: 'fibers' | 'scales' | 'cracks' | 'weave' | 'stripes' | 'veins' | 'marble' | 'rust' | 'bark';
    normalScale?: number;
    emissive?: number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
  }
> = {
  necrotic_cable: { color: 0x1e1915, secondary: 0x3b3125, roughness: 0.84, metalness: 0.14, pattern: 'fibers', normalScale: 1.35 },
  oxidized_copper: { color: 0x6b4730, secondary: 0x3c6b5a, roughness: 0.54, metalness: 0.68, pattern: 'rust', normalScale: 1.1 },
  calcified_bone: { color: 0xa69b86, secondary: 0x5c5345, roughness: 0.70, metalness: 0.04, pattern: 'cracks', normalScale: 1.15 },
  wet_sump_hide: { color: 0x3b484f, secondary: 0x6b3e28, roughness: 0.22, metalness: 0.08, pattern: 'scales', normalScale: 1.25 },
  asphalt_keratin: { color: 0x26282e, secondary: 0x63676e, roughness: 0.72, metalness: 0.08, pattern: 'fibers', normalScale: 1.25 },
  porcelain_cracked: { color: 0xd1c8ba, secondary: 0x38312b, roughness: 0.36, metalness: 0.05, pattern: 'cracks', normalScale: 0.95 },
  wool_charcoal: { color: 0x323740, secondary: 0x1d2026, roughness: 0.88, metalness: 0.02, pattern: 'weave', normalScale: 0.9 },
  brass_joint: { color: 0x997442, secondary: 0x45351f, roughness: 0.34, metalness: 0.82, pattern: 'rust', normalScale: 0.85 },
  chlorine_mucous: { color: 0x89aab0, secondary: 0x4d345e, roughness: 0.18, metalness: 0.04, pattern: 'veins', normalScale: 1.15, transparent: true, opacity: 0.94 },
  neon_trunks: { color: 0xc95a2b, secondary: 0x6b2f19, roughness: 0.82, metalness: 0.02, pattern: 'weave', normalScale: 0.85 },
  scorched_wool: { color: 0x2d323a, secondary: 0x171412, roughness: 0.90, metalness: 0.05, pattern: 'weave', normalScale: 1.1 },
  necrotic_ash: { color: 0x5c5752, secondary: 0x241f1c, roughness: 0.76, metalness: 0.05, pattern: 'cracks', normalScale: 1.2 },
  cryo_chitin: { color: 0x222a36, secondary: 0xa2c0d4, roughness: 0.32, metalness: 0.32, pattern: 'cracks', normalScale: 1.2 },
  fiber_cable: { color: 0x171d26, secondary: 0x3b6382, roughness: 0.42, metalness: 0.52, pattern: 'fibers', normalScale: 1.0 },
  slag_iron: { color: 0x302b2a, secondary: 0x5c3624, roughness: 0.52, metalness: 0.74, pattern: 'rust', normalScale: 1.3 },
  asbestos_apron: { color: 0x3a2a23, secondary: 0x1c1411, roughness: 0.88, metalness: 0.08, pattern: 'cracks', normalScale: 1.2 },
  latex_film: { color: 0xc9c2a1, secondary: 0x7d6b4e, roughness: 0.40, metalness: 0.02, pattern: 'veins', normalScale: 0.95 },
  scrubs_iodine: { color: 0x3d6360, secondary: 0x6e3123, roughness: 0.78, metalness: 0.02, pattern: 'rust', normalScale: 0.95 },
  navy_leather: { color: 0x222938, secondary: 0x141821, roughness: 0.50, metalness: 0.14, pattern: 'weave', normalScale: 0.95 },
  charred_bark: { color: 0x29221d, secondary: 0x453b32, roughness: 0.92, metalness: 0.02, pattern: 'bark', normalScale: 1.55 },
  shelf_fungi: { color: 0xc9bfa6, secondary: 0x7d725d, roughness: 0.76, metalness: 0.0, pattern: 'veins', normalScale: 1.0 },
  fiberglass_jester: { color: 0xd99b30, secondary: 0xa62b68, roughness: 0.44, metalness: 0.12, pattern: 'cracks', normalScale: 0.95 },
  hydraulic_steel: { color: 0x6e7580, secondary: 0x24272b, roughness: 0.32, metalness: 0.85, pattern: 'rust', normalScale: 0.85 },
  ochre_linen: { color: 0xbda175, secondary: 0x8a704b, roughness: 0.92, metalness: 0.02, pattern: 'weave', normalScale: 1.05 },
  obsidian_glass: { color: 0x19171e, secondary: 0x453a4f, roughness: 0.14, metalness: 0.42, pattern: 'cracks', normalScale: 0.7 },
  circus_stripe: { color: 0x61242b, secondary: 0x9c7f38, roughness: 0.84, metalness: 0.04, pattern: 'stripes', normalScale: 1.0 },
  pustule_latex: { color: 0xd4ba55, secondary: 0x8c7026, roughness: 0.28, metalness: 0.04, pattern: 'veins', emissive: 0x4a3d10, emissiveIntensity: 0.22 },
  canvas_sack: { color: 0xcbc0a4, secondary: 0x7a684e, roughness: 0.90, metalness: 0.02, pattern: 'weave', normalScale: 1.1 },
  colossus_hide: { color: 0x474a52, secondary: 0x8a8378, roughness: 0.82, metalness: 0.08, pattern: 'cracks', normalScale: 1.45 },
  verdigris_brass: { color: 0x6e5636, secondary: 0x3b786a, roughness: 0.44, metalness: 0.72, pattern: 'rust', normalScale: 1.1 },
  diving_canvas: { color: 0x3e4a44, secondary: 0x1e2622, roughness: 0.72, metalness: 0.08, pattern: 'weave', normalScale: 1.05 },
  quartz_slate: { color: 0x484d57, secondary: 0x348f87, roughness: 0.86, metalness: 0.14, pattern: 'cracks', normalScale: 1.35 },
  amethyst_shard: { color: 0x9c59e8, secondary: 0x3ec4ba, roughness: 0.15, metalness: 0.22, pattern: 'cracks', emissive: 0x4d228a, emissiveIntensity: 0.35 },
  obsidian_bone: { color: 0x22181c, secondary: 0x6b1420, roughness: 0.36, metalness: 0.35, pattern: 'cracks', normalScale: 1.15 },
  sandstone_mask: { color: 0x8a806d, secondary: 0x362a20, roughness: 0.88, metalness: 0.04, pattern: 'cracks', normalScale: 1.35 },
  funeral_linen: { color: 0x6b5f4a, secondary: 0x3f362a, roughness: 0.92, metalness: 0.02, pattern: 'weave', normalScale: 1.1 },
  biotissue_pale: { color: 0xc9bdb5, secondary: 0x8f4343, roughness: 0.42, metalness: 0.02, pattern: 'veins', normalScale: 1.0 },
  crimson_muscle: { color: 0x7d1e23, secondary: 0x450b0e, roughness: 0.24, metalness: 0.08, pattern: 'fibers', normalScale: 1.35 },
  liturgical_plum: { color: 0x281930, secondary: 0x755d2f, roughness: 0.88, metalness: 0.08, pattern: 'weave', normalScale: 1.0 },
  carrara_marble: { color: 0xe3e7ed, secondary: 0x606978, roughness: 0.28, metalness: 0.10, pattern: 'marble', normalScale: 0.85 },
  void_slate: { color: 0x151824, secondary: 0x383e54, roughness: 0.42, metalness: 0.36, pattern: 'cracks', normalScale: 1.05 },
  astrolabe_brass: { color: 0xd4a64a, secondary: 0x6e501b, roughness: 0.26, metalness: 0.88, pattern: 'rust', normalScale: 0.9, emissive: 0x5c3d0e, emissiveIntensity: 0.25 },
};

export function getCreatureMaterial(key: CreatureMaterialKey): THREE.MeshStandardMaterial {
  const existing = matCache.get(key);
  if (existing) return existing;

  const spec = SPEC_TABLE[key];
  const maps = makeProceduralMaps(key, spec.color, spec.secondary, spec.roughness, spec.pattern);

  const mat = new THREE.MeshStandardMaterial({
    color: maps.map ? 0xffffff : spec.color,
    map: maps.map ?? null,
    normalMap: maps.normalMap ?? null,
    normalScale: new THREE.Vector2(spec.normalScale ?? 1.0, spec.normalScale ?? 1.0),
    roughnessMap: maps.roughnessMap ?? null,
    roughness: spec.roughness,
    metalness: spec.metalness,
    emissive: spec.emissive ?? 0x000000,
    emissiveIntensity: spec.emissiveIntensity ?? 0,
    transparent: Boolean(spec.transparent),
    opacity: spec.opacity ?? 1,
  });

  matCache.set(key, mat);
  return mat;
}
