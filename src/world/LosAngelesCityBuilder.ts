import * as THREE from 'three';
import { getWaterBumpTexture } from './TextureFactory.ts';

export interface LosAngelesBackdropResult {
  group: THREE.Group;
  farCityGroup: THREE.Group;
  update: (elapsedSec: number) => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeWatercolorSunsetSkyTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Late-evening Los Angeles watercolor dusk wash: muted blue -> lavender/violet -> dusty pink -> soft peach & warm golden-orange
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1e2c4a');
  grad.addColorStop(0.24, '#324063');
  grad.addColorStop(0.42, '#5c4e6f');
  grad.addColorStop(0.54, '#956377');
  grad.addColorStop(0.64, '#c8877d');
  grad.addColorStop(0.73, '#e8ad86');
  grad.addColorStop(0.82, '#d1a28e');
  grad.addColorStop(0.92, '#5e5368');
  grad.addColorStop(1.0, '#2c2938');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const sunGlow = ctx.createRadialGradient(w * 0.28, h * 0.69, 12, w * 0.28, h * 0.69, w * 0.34);
  sunGlow.addColorStop(0.0, 'rgba(255, 224, 174, 0.74)');
  sunGlow.addColorStop(0.28, 'rgba(244, 174, 134, 0.40)');
  sunGlow.addColorStop(0.65, 'rgba(182, 114, 134, 0.14)');
  sunGlow.addColorStop(1.0, 'rgba(80, 62, 92, 0.0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  const rand = mulberry32(4182026);
  for (let i = 0; i < 48; i++) {
    const cx = rand() * w;
    const cy = h * (0.28 + rand() * 0.42);
    const rw = 65 + rand() * 180;
    const rh = 8 + rand() * 18;
    const warm = cy > h * 0.52;
    const cg = ctx.createRadialGradient(cx, cy, rh * 0.1, cx, cy, rw * 0.55);
    if (warm) {
      cg.addColorStop(0, `rgba(248, 196, 168, ${0.09 + rand() * 0.11})`);
      cg.addColorStop(0.55, `rgba(188, 122, 136, ${0.05 + rand() * 0.07})`);
    } else {
      cg.addColorStop(0, `rgba(154, 136, 174, ${0.07 + rand() * 0.08})`);
      cg.addColorStop(0.55, `rgba(92, 86, 122, ${0.04 + rand() * 0.05})`);
    }
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, rh / rw);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rw * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let s = 0; s < 50; s++) {
    const sx = rand() * w;
    const sy = rand() * h * 0.25;
    ctx.fillStyle = `rgba(235, 240, 255, ${0.15 + rand() * 0.28})`;
    ctx.fillRect(sx, sy, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCityFacadeTexture(seed: number, highrise: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const rand = mulberry32(seed);

  ctx.fillStyle = highrise ? '#434857' : '#5e5653';
  ctx.fillRect(0, 0, 256, 512);

  const cols = highrise ? 8 : 6;
  const rows = highrise ? 24 : 12;
  const cw = 256 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = highrise ? 'rgba(26,28,38,0.52)' : 'rgba(34,29,28,0.42)';
    ctx.fillRect(0, r * rh, 256, Math.max(2, rh * 0.18));

    for (let col = 0; col < cols; col++) {
      const litRoll = rand();
      const x = col * cw + cw * 0.14;
      const y = r * rh + rh * 0.24;
      const ww = cw * 0.72;
      const wh = rh * 0.64;

      if (litRoll < (highrise ? 0.36 : 0.28)) {
        const warm = rand() > 0.24;
        ctx.fillStyle = warm
          ? litRoll < 0.15
            ? '#f7cf8e'
            : '#deaa72'
          : '#a4c2de';
        ctx.fillRect(x, y, ww, wh);
      } else {
        ctx.fillStyle = rand() > 0.5 ? '#2f3546' : '#3d374a';
        ctx.fillRect(x, y, ww, wh);
        ctx.fillStyle = 'rgba(222, 154, 138, 0.14)';
        ctx.fillRect(x, y, ww, wh * 0.45);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeRiverWaterTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const base = ctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, '#44536b');
  base.addColorStop(0.35, '#73637d');
  base.addColorStop(0.55, '#a88182');
  base.addColorStop(0.75, '#6a6278');
  base.addColorStop(1, '#364359');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  const rand = mulberry32(9911);
  for (let i = 0; i < 420; i++) {
    const rx = rand() * 512;
    const ry = rand() * 512;
    const len = 18 + rand() * 68;
    const golden = rand() < 0.28;
    ctx.fillStyle = golden
      ? `rgba(248, 194, 140, ${0.14 + rand() * 0.20})`
      : `rgba(140, 162, 196, ${0.08 + rand() * 0.10})`;
    ctx.fillRect(rx, ry, len, 1.5 + rand() * 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 2);
  return tex;
}

export function buildLosAngelesCityBackdrop(): LosAngelesBackdropResult {
  const group = new THREE.Group();
  group.name = 'losAngelesEveningCity';
  const farCityGroup = new THREE.Group();
  farCityGroup.name = 'losAngelesFarHorizon';
  group.add(farCityGroup);

  const rand = mulberry32(20260418);

  // 1. Continuous Watercolor Late-Evening Sky Dome (covers full 360 horizon with zero void)
  const skyTex = makeWatercolorSunsetSkyTex();
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(430, 24, 16),
    new THREE.MeshBasicMaterial({
      ...(skyTex ? { map: skyTex } : {}),
      color: skyTex ? 0xffffff : 0x5d4c68,
      side: THREE.BackSide,
      fog: false,
    }),
  );
  group.add(skyDome);

  // Sunset directional key light (casts evening shadows across Oakridge street & facade) + twilight hemisphere fill
  const sunsetDir = new THREE.DirectionalLight(0xffbe8a, 1.38);
  sunsetDir.position.set(-140, 58, -110);
  sunsetDir.castShadow = true;
  sunsetDir.shadow.mapSize.set(1024, 1024);
  sunsetDir.shadow.camera.near = 60;
  sunsetDir.shadow.camera.far = 320;
  sunsetDir.shadow.camera.left = -28;
  sunsetDir.shadow.camera.right = 28;
  sunsetDir.shadow.camera.top = 24;
  sunsetDir.shadow.camera.bottom = -24;
  sunsetDir.shadow.bias = -0.0005;
  sunsetDir.shadow.normalBias = 0.028;
  const skyHemi = new THREE.HemisphereLight(0x9a8fb8, 0x3b3545, 0.94);
  group.add(sunsetDir, skyHemi);

  // 2. Vast Urban Basin Ground Planes (split cleanly north & south of the L.A. River channel at Z = -90..-66)
  const basinGroundMat = new THREE.MeshStandardMaterial({ color: 0x2a2c38, roughness: 0.92, envMapIntensity: 0.35 });
  const southGround = new THREE.Mesh(new THREE.PlaneGeometry(760, 366), basinGroundMat);
  southGround.rotation.x = -Math.PI / 2;
  southGround.position.set(0, -0.35, 117); // z = -66 .. +300
  southGround.receiveShadow = true;
  const northGround = new THREE.Mesh(new THREE.PlaneGeometry(760, 370), basinGroundMat);
  northGround.rotation.x = -Math.PI / 2;
  northGround.position.set(0, -0.35, -275); // z = -460 .. -90
  northGround.receiveShadow = true;
  farCityGroup.add(southGround, northGround);

  const roadSpecs: Array<{ x: number; z: number; w: number; d: number }> = [];
  for (let z = -255; z <= 135; z += 36) {
    if (Math.abs(z + 78) < 20 || Math.abs(z + 18) < 12) continue;
    roadSpecs.push({ x: 0, z, w: 560, d: 4.8 });
  }
  for (let x = -240; x <= 240; x += 42) {
    // North & south avenue segments stopping at the riverbanks (only the 3 arch bridges span Z = -90..-66)
    roadSpecs.push({ x, z: -185, w: 4.8, d: 190 });
    roadSpecs.push({ x, z: 45, w: 4.8, d: 222 });
  }
  const roadStripMat = new THREE.MeshLambertMaterial({
    color: 0x35313c,
    emissive: 0x8a5b38,
    emissiveIntensity: 0.38,
  });
  const roadInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), roadStripMat, roadSpecs.length);
  const rDummy = new THREE.Object3D();
  for (let i = 0; i < roadSpecs.length; i++) {
    const r = roadSpecs[i];
    rDummy.position.set(r.x, -0.31, r.z);
    rDummy.rotation.set(-Math.PI / 2, 0, 0);
    rDummy.scale.set(r.w, r.d, 1);
    rDummy.updateMatrix();
    roadInst.setMatrixAt(i, rDummy.matrix);
  }
  roadInst.instanceMatrix.needsUpdate = true;
  farCityGroup.add(roadInst);

  // 3. Surrounding Los Angeles Coastal & San Gabriel Foothills Ring (42 smooth overlapping ridges — zero low-poly cones)
  const ridgeSteps = 42;
  const hillMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const hillInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hillMat,
    ridgeSteps,
  );
  const hDummy = new THREE.Object3D();
  const hColor = new THREE.Color();
  for (let i = 0; i < ridgeSteps; i++) {
    const ang = (i / ridgeSteps) * Math.PI * 2;
    const outerBand = i % 2 === 1;
    const r = (outerBand ? 312 : 268) + Math.sin(i * 2.3) * 18;
    const h = (outerBand ? 46 : 30) + Math.abs(Math.sin(i * 1.65 + 0.5)) * 34;
    const w = 68 + rand() * 34;
    hDummy.position.set(Math.cos(ang) * r, -3.5, Math.sin(ang) * r - 48);
    hDummy.rotation.set(0, ang + Math.PI * 0.5, 0);
    hDummy.scale.set(w * 1.45, h, w * 0.78);
    hDummy.updateMatrix();
    hillInst.setMatrixAt(i, hDummy.matrix);
    hillInst.setColorAt(i, hColor.setHex(outerBand ? 0x62506d : 0x4b425c));
  }
  hillInst.instanceMatrix.needsUpdate = true;
  if (hillInst.instanceColor) hillInst.instanceColor.needsUpdate = true;
  farCityGroup.add(hillInst);

  const obsDome = new THREE.Mesh(
    new THREE.SphereGeometry(5.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshLambertMaterial({ color: 0x998aa0 }),
  );
  obsDome.position.set(-76, 33, -278);
  farCityGroup.add(obsDome);

  // 4. The Los Angeles River Flood-Control Channel & 3 Concrete Arch Bridges (`Z = -68..-88`)
  const riverCenterZ = -78;
  const riverWidth = 24;
  const riverTex = makeRiverWaterTexture();
  const riverBump = typeof document !== 'undefined' ? getWaterBumpTexture() : null;
  const waterMat = new THREE.MeshStandardMaterial({
    ...(riverTex ? { map: riverTex } : {}),
    ...(riverBump ? { bumpMap: riverBump, bumpScale: 0.065 } : {}),
    color: riverTex ? 0xf5dce2 : 0x8d7ea0,
    roughness: 0.14,
    metalness: 0.24,
    emissive: 0x8e5665,
    emissiveIntensity: 0.46,
    envMapIntensity: 0.95,
  });
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(580, riverWidth), waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(0, -0.74, riverCenterZ);
  farCityGroup.add(waterMesh);

  // Soft sunset golden-peach & lavender reflection shimmer bands across central river channel
  const riverGlintMat = new THREE.MeshBasicMaterial({
    color: 0xf7c5a6,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const riverGlint = new THREE.Mesh(new THREE.PlaneGeometry(520, 8.8), riverGlintMat);
  riverGlint.rotation.x = -Math.PI / 2;
  riverGlint.position.set(0, -0.70, riverCenterZ - 1.2);
  const riverCoreGlint = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 3.2),
    new THREE.MeshBasicMaterial({ color: 0xffe2be, transparent: true, opacity: 0.38, depthWrite: false }),
  );
  riverCoreGlint.rotation.x = -Math.PI / 2;
  riverCoreGlint.position.set(0, -0.68, riverCenterZ - 2.4);
  farCityGroup.add(riverGlint, riverCoreGlint);

  const concreteBankMat = new THREE.MeshStandardMaterial({ color: 0x5c5c64, roughness: 0.88, envMapIntensity: 0.35 });
  const bankTopMat = new THREE.MeshStandardMaterial({ color: 0x45474f, roughness: 0.84, envMapIntensity: 0.35 });
  for (const side of [-1, 1]) {
    const bankSlope = new THREE.Mesh(new THREE.BoxGeometry(580, 4.2, 6.2), concreteBankMat);
    bankSlope.position.set(0, -0.95, riverCenterZ + side * (riverWidth * 0.5 + 1.8));
    bankSlope.rotation.x = side * 0.56;
    const bankPromenade = new THREE.Mesh(new THREE.BoxGeometry(580, 0.5, 5.2), bankTopMat);
    bankPromenade.position.set(0, -0.1, riverCenterZ + side * (riverWidth * 0.5 + 5.6));
    farCityGroup.add(bankSlope, bankPromenade);
  }

  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0x80797d, roughness: 0.78, envMapIntensity: 0.45 });
  const deckRoadMat = new THREE.MeshStandardMaterial({ color: 0x24262e, roughness: 0.65, envMapIntensity: 0.4 });
  const bridgeLampMat = new THREE.MeshBasicMaterial({ color: 0xffd08a });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff493b });

  const bridgeXs = [-118, -32, 62];
  const lampPostTransforms: Array<[number, number, number]> = [];
  const movingTraffic: Array<{ mesh: THREE.Mesh; minZ: number; maxZ: number; speed: number }> = [];

  for (const bx of bridgeXs) {
    const bridge = new THREE.Group();
    bridge.position.set(bx, 0, riverCenterZ);

    const spanLen = 36;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.15, spanLen), bridgeMat);
    deck.position.y = 3.2;
    const asphaltDeck = new THREE.Mesh(new THREE.PlaneGeometry(8.4, spanLen), deckRoadMat);
    asphaltDeck.rotation.x = -Math.PI / 2;
    asphaltDeck.position.y = 3.79;
    bridge.add(deck, asphaltDeck);

    for (const sx of [-4.6, 4.6]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.48, 5, 14, Math.PI), bridgeMat);
      arch.rotation.y = Math.PI * 0.5;
      arch.position.set(sx, 3.6, 0);
      bridge.add(arch);

      for (let lz = -13; lz <= 13; lz += 6.5) {
        lampPostTransforms.push([bx + sx, 5.1, riverCenterZ + lz]);
      }
    }

    for (const pz of [-11, 0, 11]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(9.2, 5.2, 1.4), concreteBankMat);
      pier.position.set(0, 0.6, pz);
      bridge.add(pier);
    }

    for (let c = 0; c < 3; c++) {
      const dir = c % 2 === 0 ? 1 : -1;
      const dot = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.25, 1.2),
        dir > 0 ? headlightMat : taillightMat,
      );
      dot.position.set(dir * 2.1, 4.05, -14 + c * 11);
      bridge.add(dot);
      movingTraffic.push({ mesh: dot, minZ: -17, maxZ: 17, speed: dir * (7.5 + (c % 2) * 2.5) });
    }

    farCityGroup.add(bridge);
  }

  const postInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 2.8, 5), concreteBankMat, lampPostTransforms.length);
  const globeInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 5, 5), bridgeLampMat, lampPostTransforms.length);
  const lpDummy = new THREE.Object3D();
  for (let i = 0; i < lampPostTransforms.length; i++) {
    const [lx, ly, lz] = lampPostTransforms[i];
    lpDummy.position.set(lx, ly, lz);
    lpDummy.rotation.set(0, 0, 0);
    lpDummy.scale.set(1, 1, 1);
    lpDummy.updateMatrix();
    postInst.setMatrixAt(i, lpDummy.matrix);
    lpDummy.position.set(lx, ly + 1.45, lz);
    lpDummy.updateMatrix();
    globeInst.setMatrixAt(i, lpDummy.matrix);
  }
  postInst.instanceMatrix.needsUpdate = true;
  globeInst.instanceMatrix.needsUpdate = true;
  farCityGroup.add(postInst, globeInst);

  // 5. Layered City Architecture via InstancedMesh (`MeshLambertMaterial` = 10x faster software WebGL + softer watercolor tonal depth)
  const highriseTex = makeCityFacadeTexture(101, true);
  const midriseTex = makeCityFacadeTexture(202, false);

  const skyscraperMat = new THREE.MeshLambertMaterial({
    ...(highriseTex ? { map: highriseTex } : {}),
    color: 0xffffff,
  });
  const glassTowerMat = new THREE.MeshLambertMaterial({
    ...(highriseTex ? { map: highriseTex } : {}),
    color: 0xc2cfe0,
  });
  const midriseMat = new THREE.MeshLambertMaterial({
    ...(midriseTex ? { map: midriseTex } : {}),
    color: 0xffffff,
  });
  const stuccoResMat = new THREE.MeshLambertMaterial({ color: 0x827570 });
  const terracottaMat = new THREE.MeshLambertMaterial({ color: 0x73493e });

  interface BuildingSpec {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    tint: number;
  }

  const skyscrapers: BuildingSpec[] = [];
  const glassMonoliths: BuildingSpec[] = [];
  const midrises: BuildingSpec[] = [];
  const residentialBlocks: BuildingSpec[] = [];

  const dtSpire = { x: -34, z: -182, w: 18, h: 108, d: 18 };
  skyscrapers.push({ x: dtSpire.x, y: dtSpire.h * 0.5, z: dtSpire.z, w: dtSpire.w, h: dtSpire.h, d: dtSpire.d, rotY: 0.12, tint: 0xd9c6bd });
  skyscrapers.push({ x: dtSpire.x, y: dtSpire.h + 7, z: dtSpire.z, w: 11.5, h: 14, d: 11.5, rotY: 0.12, tint: 0xf2cfb4 });
  skyscrapers.push({ x: dtSpire.x, y: dtSpire.h + 18, z: dtSpire.z, w: 4.5, h: 10, d: 4.5, rotY: 0.12, tint: 0xffd7b0 });

  const spire2 = { x: -6, z: -172, w: 16, h: 96, d: 15 };
  glassMonoliths.push({ x: spire2.x, y: spire2.h * 0.5, z: spire2.z, w: spire2.w, h: spire2.h, d: spire2.d, rotY: -0.08, tint: 0xb5c9e0 });
  glassMonoliths.push({ x: spire2.x, y: spire2.h + 11, z: spire2.z, w: 1.1, h: 22, d: 1.1, rotY: 0, tint: 0xffc8a8 });

  // Clean Downtown Skyline Cluster (`48` distinct highrises + penthouses)
  for (let i = 0; i < 48; i++) {
    const clusterLeft = i < 32;
    const x = clusterLeft ? -145 + rand() * 220 : 85 + rand() * 145;
    const z = -128 - rand() * 130;
    const distFromCenter = Math.hypot(x + 18, z + 178);
    const hBase = Math.max(22, 86 - distFromCenter * 0.36) * (0.68 + rand() * 0.62);
    const w = 11 + rand() * 14;
    const d = 11 + rand() * 14;
    const spec: BuildingSpec = {
      x,
      y: hBase * 0.5 - 0.3,
      z,
      w,
      h: hBase,
      d,
      rotY: (rand() - 0.5) * 0.22,
      tint: rand() > 0.45 ? 0xd8c8ce : 0xc6cde0,
    };
    if (i % 3 === 0) glassMonoliths.push(spec);
    else skyscrapers.push(spec);

    if (i % 2 === 0) {
      midrises.push({
        x,
        y: hBase + 2.2,
        z,
        w: w * 0.55,
        h: 4.8,
        d: d * 0.55,
        rotY: spec.rotY,
        tint: 0x99909b,
      });
    }
  }

  // Streamlined 360° Midground & Neighboring Residential Districts (`step 38` cuts excessive overdraw while keeping horizon 100% full!)
  for (let gx = -220; gx <= 220; gx += 38) {
    for (let gz = -215; gz <= 155; gz += 38) {
      if (Math.abs(gx) < 34 && gz > -44 && gz < 26) continue;
      if (gz > riverCenterZ - 17 && gz < riverCenterZ + 17) continue;
      if (gz < -120 && gx > -150 && gx < 140) continue;

      const jitterX = gx + (rand() - 0.5) * 9;
      const jitterZ = gz + (rand() - 0.5) * 9;
      const radialDist = Math.hypot(jitterX, jitterZ + 20);
      const nearHome = radialDist < 78;
      const w = nearHome ? 13 + rand() * 8 : 16 + rand() * 14;
      const d = nearHome ? 11 + rand() * 8 : 15 + rand() * 12;
      const h = nearHome
        ? 8.0 + rand() * 8.0
        : gz < -45
          ? 14 + rand() * 28
          : 10 + rand() * 18;

      const paletteChoice = rand();
      const tint =
        paletteChoice < 0.33
          ? 0xd9c2ac
          : paletteChoice < 0.66
            ? 0xc2c8d6
            : 0xcfb5b0;

      if (nearHome && rand() > 0.35) {
        residentialBlocks.push({ x: jitterX, y: h * 0.5 - 0.2, z: jitterZ, w, h, d, rotY: 0, tint });
      } else {
        midrises.push({ x: jitterX, y: h * 0.5 - 0.2, z: jitterZ, w, h, d, rotY: (rand() - 0.5) * 0.08, tint });
      }
    }
  }

  const spawnInstances = (specs: BuildingSpec[], mat: THREE.Material, name: string) => {
    if (specs.length === 0) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(geo, mat, specs.length);
    inst.name = name;
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.rotY, 0);
      dummy.scale.set(s.w, s.h, s.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, c.setHex(s.tint));
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    farCityGroup.add(inst);
  };

  spawnInstances(skyscrapers, skyscraperMat, 'laDowntownSkyscrapers');
  spawnInstances(glassMonoliths, glassTowerMat, 'laGlassTowers');
  spawnInstances(midrises, midriseMat, 'laMidriseBlocks');
  spawnInstances(residentialBlocks, stuccoResMat, 'laResidentialNeighbors');

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff463a });
  const beacons: THREE.Mesh[] = [];
  for (const [bx, by, bz] of [
    [-34, 128.5, -182],
    [-6, 118.5, -172],
    [-68, 92, -165],
    [32, 86, -158],
  ]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.45, 5, 5), beaconMat);
    b.position.set(bx, by, bz);
    farCityGroup.add(b);
    beacons.push(b);
  }

  if (residentialBlocks.length > 0) {
    const roofCap = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.75, 1.0, 4),
      terracottaMat,
      residentialBlocks.length,
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < residentialBlocks.length; i++) {
      const b = residentialBlocks[i];
      dummy.position.set(b.x, b.y + b.h * 0.5 + 1.15, b.z);
      dummy.rotation.set(0, Math.PI * 0.25, 0);
      dummy.scale.set(b.w * 0.96, 2.3, b.d * 0.96);
      dummy.updateMatrix();
      roofCap.setMatrixAt(i, dummy.matrix);
    }
    roofCap.instanceMatrix.needsUpdate = true;
    farCityGroup.add(roofCap);
  }

  // 6. Signature Los Angeles Washingtonia Fan Palms (2 InstancedMeshes with Lambert material)
  const palmCoords: Array<[number, number, number]> = [
    [-22, -12.6, 0.95],
    [-16, -24.5, 1.05],
    [-2.5, -24.5, 1.0],
    [13.5, -24.5, 0.92],
    [24.0, -12.8, 1.04],
    [-28, -42, 1.12],
    [-12, -45, 0.98],
    [8, -44, 1.08],
    [26, -42, 0.96],
    [-36, -61, 1.02],
    [-18, -61, 1.06],
    [4, -61, 0.95],
    [22, -61, 1.05],
    [40, -61, 0.98],
  ];
  const trunkSegs = 6;
  const frondsPerPalm = 9;
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4f4338 });
  const frondMat = new THREE.MeshLambertMaterial({ color: 0x2f4734, side: THREE.DoubleSide });

  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.22, 1.7, 5),
    trunkMat,
    palmCoords.length * trunkSegs,
  );
  const frondInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.45, 2.8, 4),
    frondMat,
    palmCoords.length * frondsPerPalm,
  );
  const pDummy = new THREE.Object3D();
  const rootDummy = new THREE.Object3D();
  const childDummy = new THREE.Object3D();
  let tIdx = 0;
  let fIdx = 0;

  for (const [px, pz, scale] of palmCoords) {
    rootDummy.position.set(px, -0.1, pz);
    rootDummy.rotation.set(0, px * 0.7 + pz * 0.3, 0);
    rootDummy.scale.setScalar(scale);
    rootDummy.updateMatrix();

    const segH = 1.65;
    for (let i = 0; i < trunkSegs; i++) {
      const taper = 1 - i * 0.08;
      childDummy.position.set(Math.pow(i / trunkSegs, 1.5) * 0.65, i * segH + segH * 0.5, 0);
      childDummy.rotation.set(0, 0, -i * 0.025);
      childDummy.scale.set(taper, 1, taper);
      childDummy.updateMatrix();
      pDummy.matrix.multiplyMatrices(rootDummy.matrix, childDummy.matrix);
      trunkInst.setMatrixAt(tIdx++, pDummy.matrix);
    }

    const crownY = trunkSegs * segH;
    const crownX = Math.pow((trunkSegs - 1) / trunkSegs, 1.5) * 0.65;
    for (let f = 0; f < frondsPerPalm; f++) {
      const ang = (f / frondsPerPalm) * Math.PI * 2;
      childDummy.position.set(
        crownX + Math.cos(ang) * 1.15,
        crownY - 0.15 + (f % 2) * 0.18,
        Math.sin(ang) * 1.15,
      );
      childDummy.rotation.order = 'YXZ';
      childDummy.rotation.set(1.28 + (f % 3) * 0.14, -ang + Math.PI * 0.5, 0);
      childDummy.scale.set(1.0, 1.0, 0.22);
      childDummy.updateMatrix();
      pDummy.matrix.multiplyMatrices(rootDummy.matrix, childDummy.matrix);
      frondInst.setMatrixAt(fIdx++, pDummy.matrix);
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  farCityGroup.add(trunkInst, frondInst);

  return {
    group,
    farCityGroup,
    update: (elapsedSec: number) => {
      if (riverTex) {
        riverTex.offset.x = (elapsedSec * 0.015) % 1;
      }
      for (let i = 0; i < beacons.length; i++) {
        beacons[i].visible = Math.sin(elapsedSec * 2.6 + i * 1.4) > -0.25;
      }
      for (const tc of movingTraffic) {
        tc.mesh.position.z += tc.speed * 0.016;
        if (tc.mesh.position.z > tc.maxZ) tc.mesh.position.z = tc.minZ;
        if (tc.mesh.position.z < tc.minZ) tc.mesh.position.z = tc.maxZ;
      }
    },
  };
}
