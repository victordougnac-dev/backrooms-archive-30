import * as THREE from 'three';
import { getCreatureMaterial } from '../EntityTextures.ts';
import { createEmptyRig, finalizeRigShadows, type EntityRig } from '../EntityRig.ts';
import {
  addJawTeethRow,
  addSculptedLimb,
  addVertebraeColumn,
  makeArticulatedFoot,
  makeArticulatedHand,
  makeEyeOrb,
  makeSculptedLimb,
  makeSculptedSkull,
  makeSculptedTorso,
} from '../AnatomyKit.ts';
import type { EntityKind } from '../../types.ts';

export function buildCryoPhantom(): EntityRig {
  // L10 — 2.32m black-ice frosted chitin stalker with fiber-optic dreadlocks, halogen tooth grin & shearing talons
  const rig = createEmptyRig('cryo_phantom', 1.10);
  rig.spine.position.y = 0.12;
  rig.chest.position.y = 0.42;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.14;
  rig.jaw.position.set(0, -0.05, 0.04);

  rig.legL.position.set(-0.13, 0, 0);
  rig.legR.position.set(0.13, 0, 0);
  rig.shinL.position.set(0, -0.55, 0.03);
  rig.shinR.position.set(0, -0.55, 0.03);
  rig.footL.position.set(0, -0.55, -0.02);
  rig.footR.position.set(0, -0.55, -0.02);

  rig.armL.position.set(-0.30, 0.27, 0);
  rig.armR.position.set(0.30, 0.27, 0);
  rig.forearmL.position.set(0, -0.44, 0);
  rig.forearmR.position.set(0, -0.44, 0);
  rig.handL.position.set(0, -0.46, 0);
  rig.handR.position.set(0, -0.46, 0);

  const chitinMat = getCreatureMaterial('cryo_chitin');
  const cableMat = getCreatureMaterial('fiber_cable');
  const fangGlowMat = new THREE.MeshStandardMaterial({
    color: 0xf0fcff,
    emissive: 0xbae6fd,
    emissiveIntensity: 1.15,
    roughness: 0.12,
  });
  const ledRedMat = new THREE.MeshStandardMaterial({
    color: 0xff3b4e,
    emissive: 0xdc2626,
    emissiveIntensity: 1.4,
    roughness: 0.14,
    metalness: 0.15,
  });
  const ledBlueMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.4,
    roughness: 0.14,
    metalness: 0.15,
  });

  const pelvisPlate = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.09, rx: 0.14, rz: 0.11 },
      { y: 0.02, rx: 0.18, rz: 0.13, spineGroove: 0.18 },
      { y: 0.14, rx: 0.13, rz: 0.10 },
    ], 16),
    chitinMat,
  );
  rig.pelvis.add(pelvisPlate);

  const waspWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.12, rz: 0.095 },
      { y: 0.20, rx: 0.105, rz: 0.088, spineGroove: 0.22 },
      { y: 0.42, rx: 0.155, rz: 0.115 },
    ], 18),
    cableMat,
  );
  rig.spine.add(waspWaist);
  addVertebraeColumn(rig.spine, 6, 0.04, 0.065, -0.09, 1.0, chitinMat);

  const carapaceChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.16, rz: 0.12 },
      { y: 0.16, rx: 0.28, rz: 0.17, zOff: 0.02, spineGroove: 0.22 },
      { y: 0.30, rx: 0.30, rz: 0.16, zOff: 0.015 },
      { y: 0.37, rx: 0.16, rz: 0.11 },
    ], 20),
    chitinMat,
  );
  rig.chest.add(carapaceChest);

  addSculptedLimb(rig.neck, 0.068, 0.078, 0.060, 0.19, cableMat, chitinMat, 0.45, 12).position.y = 0.16;

  // Sculpted shoulder cooling shrouds & scapular caps
  for (const sx of [-1, 1]) {
    const vent = new THREE.Mesh(
      makeSculptedTorso([
        { y: -0.08, rx: 0.045, rz: 0.07 },
        { y: 0.08, rx: 0.06, rz: 0.09, zOff: -0.02 },
      ], 10),
      cableMat,
    );
    vent.position.set(sx * 0.25, 0.29, -0.04);
    vent.rotation.z = -sx * 0.42;
    const shCap = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), chitinMat);
    shCap.scale.set(1.1, 0.88, 1.05);
    shCap.position.set(sx * 0.30, 0.27, 0);
    rig.chest.add(vent, shCap);
  }

  // Swept obsidian predator skull with recessed eye sockets & glowing halogen grin
  const helm = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.145,
      height: 0.19,
      depth: 0.23,
      browFlare: 0.032,
      cheekFlare: 0.026,
      eyeDepth: 0.048,
      eyeSpread: 0.46,
      eyeY: 0.18,
      jawWidth: 0.72,
      snoutLen: 0.25,
      asymmetricWarp: 0.02,
    }),
    chitinMat,
  );
  helm.position.set(0, 0.06, 0.0);
  rig.head.add(helm);

  for (const sx of [-0.062, 0.062]) {
    const eye = makeEyeOrb(0.019, 0xbae6fd, 0x38bdf8, 0.9, true);
    eye.position.set(sx, 0.085, 0.175);
    rig.head.add(eye);
  }

  addJawTeethRow(rig.head, 9, fangGlowMat, 0.095, -0.015, 0.20, 0.042, true);
  addJawTeethRow(rig.jaw, 9, fangGlowMat, 0.09, 0.01, 0.16, 0.042, false);

  // 6 trailing fiber-optic cable dreadlocks tipped in crimson/cyan LEDs
  for (let c = 0; c < 6; c++) {
    const side = (c / 5 - 0.5) * 0.24;
    const lockGeo = makeSculptedTorso([
      { y: 0, rx: 0.016, rz: 0.016 },
      { y: -0.26, rx: 0.013, rz: 0.013, zOff: -0.02 },
      { y: -0.52, rx: 0.008, rz: 0.008, zOff: -0.03 },
    ], 7);
    const lock = new THREE.Mesh(lockGeo, cableMat);
    lock.position.set(side, 0.08, -0.15);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), c % 2 === 0 ? ledRedMat : ledBlueMat);
    tip.position.set(0, -0.52, -0.03);
    lock.add(tip);
    lock.userData.animMode = 'tendril';
    rig.head.add(lock);
    rig.extras.push(lock);
  }

  for (const [leg, shin, foot, side] of [
    [rig.legL, rig.shinL, rig.footL, -1],
    [rig.legR, rig.shinR, rig.footR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(leg, 0.072, 0.068, 0.045, 0.55, chitinMat, cableMat, 0.34, 12);
    addSculptedLimb(shin, 0.046, 0.042, 0.028, 0.55, cableMat, chitinMat, 0.34, 12);
    foot.add(
      makeArticulatedFoot(chitinMat, fangGlowMat, {
        width: 0.095,
        length: 0.24,
        height: 0.048,
        toes: 3,
        clawLen: 0.09,
      }),
    );
    foot.rotation.y = side * 0.06;
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.056, 0.050, 0.038, 0.44, chitinMat, cableMat, 0.34, 12);
    addSculptedLimb(fore, 0.040, 0.038, 0.026, 0.46, cableMat, chitinMat, 0.35, 12);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.34, 5), chitinMat);
    blade.position.set(side * 0.035, -0.34, 0.05);
    blade.rotation.x = Math.PI * 0.85;
    fore.add(blade);
    hand.add(
      makeArticulatedHand(cableMat, fangGlowMat, {
        fingers: 4,
        palmW: 0.068,
        palmL: 0.085,
        fingerLen: 0.13,
        clawLen: 0.16,
        thumb: true,
        curl: 0.34,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildSlagForeman(): EntityRig {
  // L11 — 2.20m iron-cowled foundry brute glowing cherry-orange inside visor, asbestos apron & massive iron tongs
  const rig = createEmptyRig('slag_foreman', 0.94);
  rig.spine.position.y = 0.12;
  rig.chest.position.y = 0.38;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.10;
  rig.legL.position.set(-0.16, 0, 0);
  rig.legR.position.set(0.16, 0, 0);
  rig.shinL.position.set(0, -0.47, 0);
  rig.shinR.position.set(0, -0.47, 0);
  rig.footL.position.set(0, -0.47, 0);
  rig.footR.position.set(0, -0.47, 0);
  rig.armL.position.set(-0.34, 0.28, 0);
  rig.armR.position.set(0.36, 0.30, 0);
  rig.forearmL.position.set(0, -0.38, 0);
  rig.forearmR.position.set(0, -0.40, 0);
  rig.handL.position.set(0, -0.38, 0);
  rig.handR.position.set(0, -0.40, 0);

  const ironMat = getCreatureMaterial('slag_iron');
  const apronMat = getCreatureMaterial('asbestos_apron');
  const heatMat = new THREE.MeshStandardMaterial({
    color: 0xff6b24,
    emissive: 0xff3c00,
    emissiveIntensity: 1.85,
    roughness: 0.2,
  });

  const beltPelvis = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.16, rx: 0.28, rz: 0.21 },
      { y: 0.0, rx: 0.25, rz: 0.19 },
      { y: 0.14, rx: 0.23, rz: 0.175 },
    ], 18),
    apronMat,
  );
  rig.pelvis.add(beltPelvis);

  const apronFlap = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.48, rx: 0.23, rz: 0.035, zOff: 0.19 },
      { y: -0.18, rx: 0.21, rz: 0.035, zOff: 0.185 },
      { y: 0.06, rx: 0.19, rz: 0.035, zOff: 0.175 },
    ], 14),
    apronMat,
  );
  rig.pelvis.add(apronFlap);

  const waistTorso = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.23, rz: 0.175 },
      { y: 0.20, rx: 0.26, rz: 0.195, spineGroove: 0.16 },
      { y: 0.38, rx: 0.29, rz: 0.21 },
    ], 18),
    apronMat,
  );
  rig.spine.add(waistTorso);

  const broadChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.28, rz: 0.20 },
      { y: 0.18, rx: 0.36, rz: 0.24, zOff: 0.015, spineGroove: 0.18 },
      { y: 0.34, rx: 0.34, rz: 0.22 },
      { y: 0.40, rx: 0.18, rz: 0.14 },
    ], 20),
    apronMat,
  );
  rig.chest.add(broadChest);

  // Heavy riveted cast-iron pauldron on oversized right shoulder
  const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), ironMat);
  pauldron.position.set(0.35, 0.34, 0);
  pauldron.rotation.z = -0.35;
  rig.chest.add(pauldron);

  // Welded cast-iron foundry mask cowl & recessed incandescent furnace visor eyes
  addSculptedLimb(rig.neck, 0.095, 0.105, 0.090, 0.16, ironMat, ironMat, 0.45, 12).position.y = 0.12;
  const cowl = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.18,
      height: 0.22,
      depth: 0.19,
      browFlare: 0.036,
      cheekFlare: 0.025,
      eyeDepth: 0.045,
      eyeSpread: 0.42,
      eyeY: 0.18,
      jawWidth: 0.88,
      asymmetricWarp: 0.02,
    }),
    ironMat,
  );
  cowl.position.y = 0.10;
  rig.head.add(cowl);

  for (const sx of [-0.055, 0.055]) {
    const emberEye = makeEyeOrb(0.024, 0xff6b24, 0xff3c00, 1.85, true);
    emberEye.position.set(sx, 0.125, 0.155);
    rig.head.add(emberEye);
  }

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.105, 0.095, 0.075, 0.47, apronMat, ironMat, 0.34, 12);
    addSculptedLimb(shin, 0.078, 0.075, 0.064, 0.47, ironMat, ironMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(ironMat, ironMat, {
        width: 0.145,
        length: 0.27,
        height: 0.068,
        toes: 3,
        clawLen: 0.02,
      }),
    );
  }

  // Left arm + heavy swinging iron chain loop
  addSculptedLimb(rig.armL, 0.078, 0.072, 0.060, 0.38, apronMat, ironMat, 0.35, 12);
  addSculptedLimb(rig.forearmL, 0.062, 0.056, 0.046, 0.38, ironMat, ironMat, 0.36, 12);
  rig.handL.add(
    makeArticulatedHand(ironMat, ironMat, {
      fingers: 4,
      palmW: 0.088,
      palmL: 0.10,
      fingerLen: 0.11,
      clawLen: 0.03,
      thumb: true,
      curl: 0.42,
      side: -1,
    }),
  );
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 8, 14), ironMat);
  chain.position.set(0, -0.08, 0.04);
  chain.userData.animMode = 'pendulum';
  rig.handL.add(chain);
  rig.extras.push(chain);

  // Oversized right foundry arm with hinged sculpted iron crucible tongs
  addSculptedLimb(rig.armR, 0.095, 0.086, 0.070, 0.40, apronMat, ironMat, 0.35, 12);
  addSculptedLimb(rig.forearmR, 0.076, 0.068, 0.054, 0.40, ironMat, ironMat, 0.36, 12);
  const tongGeo = makeSculptedLimb(0.028, 0.032, 0.014, 0.36, 0.45, 8);
  const tongA = new THREE.Mesh(tongGeo, heatMat);
  tongA.position.set(-0.042, 0, 0.04);
  tongA.rotation.set(0.28, 0, -0.12);
  const tongB = new THREE.Mesh(tongGeo, ironMat);
  tongB.position.set(0.042, 0, 0.04);
  tongB.rotation.set(0.28, 0, 0.12);
  rig.handR.add(tongA, tongB);

  return finalizeRigShadows(rig);
}

export function buildPagingOrderly(): EntityRig {
  // L12 — 2.04m hunched sterile orderly with translucent latex hood, hemostat fingers & mobile chrome IV pole
  const rig = createEmptyRig('paging_orderly', 0.94);
  rig.spine.rotation.z = -0.09;
  rig.chest.position.y = 0.34;
  rig.neck.position.y = 0.32;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.11, 0, 0);
  rig.legR.position.set(0.11, 0, 0);
  rig.shinL.position.set(0, -0.47, 0);
  rig.shinR.position.set(0, -0.47, 0);
  rig.footL.position.set(0, -0.47, 0);
  rig.footR.position.set(0, -0.47, 0);
  rig.armL.position.set(-0.24, 0.26, 0);
  rig.armR.position.set(0.24, 0.26, 0);
  rig.forearmL.position.set(0, -0.35, 0);
  rig.forearmR.position.set(0, -0.35, 0);
  rig.handL.position.set(0, -0.35, 0);
  rig.handR.position.set(0, -0.35, 0);

  const scrubsMat = getCreatureMaterial('scrubs_iodine');
  const latexMat = getCreatureMaterial('latex_film');
  const steelMat = getCreatureMaterial('hydraulic_steel');

  const hips = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.17, rz: 0.12 },
      { y: 0.02, rx: 0.18, rz: 0.13 },
      { y: 0.12, rx: 0.16, rz: 0.115 },
    ], 16),
    scrubsMat,
  );
  rig.pelvis.add(hips);

  const spineScrubs = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.155, rz: 0.115 },
      { y: 0.18, rx: 0.17, rz: 0.125, spineGroove: 0.16 },
      { y: 0.34, rx: 0.19, rz: 0.135 },
    ], 16),
    scrubsMat,
  );
  rig.spine.add(spineScrubs);

  const tunic = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.185, rz: 0.13 },
      { y: 0.16, rx: 0.225, rz: 0.15, spineGroove: 0.18 },
      { y: 0.30, rx: 0.20, rz: 0.135 },
      { y: 0.35, rx: 0.11, rz: 0.09 },
    ], 18),
    scrubsMat,
  );
  rig.chest.add(tunic);

  // Crooked laminated ID badge on scrubs pocket
  const badge = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.04, rx: 0.032, rz: 0.008 },
      { y: 0.04, rx: 0.032, rz: 0.008 },
    ], 8),
    latexMat,
  );
  badge.position.set(0.11, 0.22, 0.155);
  badge.rotation.z = 0.18;
  rig.chest.add(badge);

  addSculptedLimb(rig.neck, 0.050, 0.056, 0.048, 0.15, latexMat, undefined, 0.45, 12).position.y = 0.13;
  const skull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.135,
      height: 0.185,
      depth: 0.15,
      browFlare: 0.022,
      cheekFlare: 0.020,
      eyeDepth: 0.046,
      eyeSpread: 0.42,
      eyeY: 0.16,
      jawWidth: 0.66,
      asymmetricWarp: 0.04,
    }),
    latexMat,
  );
  skull.position.y = 0.07;
  rig.head.add(skull);

  for (const sx of [-0.052, 0.052]) {
    const hollow = makeEyeOrb(0.022, 0x2a1c1e, 0x16090b, 0.12, true);
    hollow.position.set(sx, 0.09, 0.122);
    rig.head.add(hollow);
  }

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.076, 0.068, 0.054, 0.47, scrubsMat, undefined, 0.34, 12);
    addSculptedLimb(shin, 0.054, 0.050, 0.038, 0.47, scrubsMat, latexMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(latexMat, steelMat, {
        width: 0.098,
        length: 0.21,
        height: 0.050,
        toes: 3,
        clawLen: 0,
      }),
    );
  }

  // Right arm with surgical gloves & gleaming hemostat scissor blades
  addSculptedLimb(rig.armR, 0.054, 0.048, 0.038, 0.35, scrubsMat, undefined, 0.35, 12);
  addSculptedLimb(rig.forearmR, 0.040, 0.036, 0.028, 0.35, latexMat, undefined, 0.36, 12);
  rig.handR.add(
    makeArticulatedHand(latexMat, steelMat, {
      fingers: 4,
      palmW: 0.06,
      palmL: 0.075,
      fingerLen: 0.095,
      clawLen: 0.15,
      thumb: true,
      curl: 0.28,
      side: 1,
    }),
  );

  // Left arm trailing rusted chrome mobile IV stand pole & saline drip bottle
  addSculptedLimb(rig.armL, 0.054, 0.048, 0.038, 0.35, scrubsMat, undefined, 0.35, 12);
  addSculptedLimb(rig.forearmL, 0.040, 0.036, 0.028, 0.35, latexMat, undefined, 0.36, 12);
  rig.handL.add(
    makeArticulatedHand(latexMat, steelMat, {
      fingers: 4,
      palmW: 0.06,
      palmL: 0.075,
      fingerLen: 0.09,
      clawLen: 0.03,
      thumb: true,
      curl: 0.5,
      side: -1,
    }),
  );

  const ivPoleGrp = new THREE.Group();
  ivPoleGrp.position.set(-0.08, 0.0, 0.08);
  const poleShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 1.52, 10), steelMat);
  poleShaft.position.y = 0.25;
  const casterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.03, 6), steelMat);
  casterBase.position.y = -0.50;
  const dripBag = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.07, rx: 0.045, rz: 0.022 },
      { y: 0.0, rx: 0.048, rz: 0.025 },
      { y: 0.07, rx: 0.035, rz: 0.018 },
    ], 12),
    latexMat,
  );
  dripBag.position.set(0.06, 0.90, 0);
  ivPoleGrp.add(poleShaft, casterBase, dripBag);
  ivPoleGrp.userData.animMode = 'pendulum';
  rig.handL.add(ivPoleGrp);
  rig.extras.push(ivPoleGrp);

  return finalizeRigShadows(rig);
}

export function buildTerminalAttendant(): EntityRig {
  // L14 — 1.92m formal navy leather airline attendant with vertical zipper face & amber collar slits
  const rig = createEmptyRig('terminal_attendant', 0.94);
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.31;
  rig.neck.position.y = 0.31;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.105, 0, 0);
  rig.legR.position.set(0.105, 0, 0);
  rig.shinL.position.set(0, -0.47, 0);
  rig.shinR.position.set(0, -0.47, 0);
  rig.footL.position.set(0, -0.47, 0);
  rig.footR.position.set(0, -0.47, 0);
  rig.armL.position.set(-0.24, 0.24, 0);
  rig.armR.position.set(0.24, 0.24, 0);
  rig.forearmL.position.set(0, -0.35, 0);
  rig.forearmR.position.set(0, -0.35, 0);
  rig.handL.position.set(0, -0.35, 0);
  rig.handR.position.set(0, -0.35, 0);

  const leatherMat = getCreatureMaterial('navy_leather');
  const brassMat = getCreatureMaterial('brass_joint');
  const amberLed = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
    roughness: 0.18,
  });
  const gloveMat = getCreatureMaterial('porcelain_cracked');
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.24, metalness: 0.18 });

  const coatTail = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.18, rx: 0.205, rz: 0.145 },
      { y: 0.0, rx: 0.175, rz: 0.125 },
      { y: 0.12, rx: 0.16, rz: 0.115 },
    ], 18),
    leatherMat,
  );
  rig.pelvis.add(coatTail);

  const coatWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.155, rz: 0.115 },
      { y: 0.18, rx: 0.175, rz: 0.125, spineGroove: 0.14 },
      { y: 0.34, rx: 0.20, rz: 0.14 },
    ], 18),
    leatherMat,
  );
  rig.spine.add(coatWaist);

  const coatChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.195, rz: 0.135 },
      { y: 0.16, rx: 0.235, rz: 0.155, spineGroove: 0.15 },
      { y: 0.31, rx: 0.215, rz: 0.135 },
      { y: 0.35, rx: 0.115, rz: 0.09 },
    ], 20),
    leatherMat,
  );
  rig.chest.add(coatChest);

  // Tarnished gold airline wings lapel + glowing amber boarding slits at collar
  const wingGeo = makeSculptedLimb(0.012, 0.016, 0.004, 0.06, 0.4, 6);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(wingGeo, brassMat);
    w.position.set(-0.09, 0.24, 0.155);
    w.rotation.z = s * Math.PI * 0.48;
    rig.chest.add(w);
  }
  for (const sx of [-0.04, 0.04]) {
    const slit = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), amberLed);
    slit.scale.set(1.5, 0.5, 0.6);
    slit.position.set(sx, 0.31, 0.13);
    rig.chest.add(slit);
  }

  // Tall suitcase-leather skull with sunken orbital shadows & brass vertical zipper seam
  addSculptedLimb(rig.neck, 0.052, 0.056, 0.048, 0.14, leatherMat, brassMat, 0.45, 12).position.y = 0.12;
  const head = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.13,
      height: 0.21,
      depth: 0.145,
      browFlare: 0.020,
      cheekFlare: 0.016,
      eyeDepth: 0.040,
      eyeSpread: 0.42,
      eyeY: 0.16,
      jawWidth: 0.72,
      asymmetricWarp: 0.025,
    }),
    leatherMat,
  );
  head.position.y = 0.08;
  rig.head.add(head);

  const zip = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.13, rx: 0.010, rz: 0.014 },
      { y: 0.0, rx: 0.013, rz: 0.018 },
      { y: 0.15, rx: 0.010, rz: 0.014 },
    ], 10),
    brassMat,
  );
  zip.position.set(0, 0.08, 0.138);
  rig.head.add(zip);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.076, 0.068, 0.054, 0.47, leatherMat, undefined, 0.34, 12);
    addSculptedLimb(shin, 0.054, 0.048, 0.038, 0.47, leatherMat, undefined, 0.35, 12);
    foot.add(
      makeArticulatedFoot(shoeMat, brassMat, {
        width: 0.088,
        length: 0.22,
        height: 0.044,
        toes: 3,
        clawLen: 0,
      }),
    );
  }

  for (const [arm, fore, hand, side, hasBaton] of [
    [rig.armL, rig.forearmL, rig.handL, -1, false],
    [rig.armR, rig.forearmR, rig.handR, 1, true],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number, boolean]>) {
    addSculptedLimb(arm, 0.055, 0.050, 0.040, 0.35, leatherMat, brassMat, 0.34, 12);
    addSculptedLimb(fore, 0.040, 0.036, 0.028, 0.35, leatherMat, undefined, 0.35, 12);
    hand.add(
      makeArticulatedHand(gloveMat, brassMat, {
        fingers: 4,
        palmW: 0.056,
        palmL: 0.074,
        fingerLen: 0.085,
        clawLen: 0,
        thumb: true,
        curl: hasBaton ? 0.55 : 0.25,
        side,
      }),
    );
    if (hasBaton) {
      const baton = new THREE.Mesh(makeSculptedLimb(0.018, 0.016, 0.011, 0.42, 0.5, 10), brassMat);
      baton.position.set(0, -0.04, 0.14);
      baton.rotation.x = Math.PI * 0.45;
      hand.add(baton);
    }
  }

  return finalizeRigShadows(rig);
}

export function buildBarkStag(): EntityRig {
  // L15 — 2.45m petrified root-bark forest hunter with glowing chest sap sacs, shelf fungi & multi-branch antlers
  const rig = createEmptyRig('bark_stag', 1.04);
  rig.spine.position.y = 0.12;
  rig.chest.position.y = 0.38;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.14;
  rig.jaw.position.set(0, -0.05, 0.06);

  rig.legL.position.set(-0.13, 0, 0);
  rig.legR.position.set(0.13, 0, 0);
  rig.shinL.position.set(0, -0.52, 0.03);
  rig.shinR.position.set(0, -0.52, 0.03);
  rig.footL.position.set(0, -0.52, 0);
  rig.footR.position.set(0, -0.52, 0);

  rig.armL.position.set(-0.27, 0.28, 0);
  rig.armR.position.set(0.27, 0.28, 0);
  rig.forearmL.position.set(0, -0.40, 0);
  rig.forearmR.position.set(0, -0.40, 0);
  rig.handL.position.set(0, -0.42, 0);
  rig.handR.position.set(0, -0.42, 0);

  const barkMat = getCreatureMaterial('charred_bark');
  const fungiMat = getCreatureMaterial('shelf_fungi');
  const boneMat = getCreatureMaterial('calcified_bone');
  const sapMat = new THREE.MeshStandardMaterial({
    color: 0x4ef0d0,
    emissive: 0x16a38d,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  const pelvisRoot = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.16, rz: 0.12 },
      { y: 0.02, rx: 0.175, rz: 0.13, spineGroove: 0.2 },
      { y: 0.14, rx: 0.14, rz: 0.105 },
    ], 14),
    barkMat,
  );
  rig.pelvis.add(pelvisRoot);

  const barkSpine = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.11, rz: 0.09 },
      { y: 0.20, rx: 0.105, rz: 0.088, spineGroove: 0.22 },
      { y: 0.38, rx: 0.15, rz: 0.115 },
    ], 14),
    barkMat,
  );
  rig.spine.add(barkSpine);
  addVertebraeColumn(rig.spine, 6, 0.04, 0.06, -0.09, 1.1, barkMat);

  const barkRibs = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.155, rz: 0.12 },
      { y: 0.16, rx: 0.25, rz: 0.17, spineGroove: 0.24 },
      { y: 0.32, rx: 0.24, rz: 0.155 },
      { y: 0.38, rx: 0.13, rz: 0.10 },
    ], 16),
    barkMat,
  );
  rig.chest.add(barkRibs);

  // Glowing bioluminescent sap nodule heart pulsing in chest hollow
  const sapHeart = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 2), sapMat);
  sapHeart.position.set(0, 0.18, 0.145);
  sapHeart.userData.animMode = 'pulse';
  rig.chest.add(sapHeart);
  rig.extras.push(sapHeart);

  // Pale fan shelf fungi stepping down spine
  for (let i = 0; i < 4; i++) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12 - i * 0.015, 0.02, 0.03, 9, 1, false, 0, Math.PI), fungiMat);
    cap.position.set(0, 0.30 - i * 0.12, -0.155);
    cap.rotation.x = Math.PI * 0.5;
    rig.chest.add(cap);
  }

  // Narrow bleached cervine skull & glowing cyan orbital hollows + asymmetrical multi-tine tree antlers
  addSculptedLimb(rig.neck, 0.065, 0.072, 0.056, 0.18, barkMat, undefined, 0.45, 10).position.y = 0.14;
  const stagSkull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.118,
      height: 0.145,
      depth: 0.22,
      browFlare: 0.026,
      cheekFlare: 0.022,
      eyeDepth: 0.044,
      eyeSpread: 0.46,
      eyeY: 0.18,
      jawWidth: 0.58,
      snoutLen: 0.55,
      asymmetricWarp: 0.03,
    }),
    boneMat,
  );
  stagSkull.position.set(0, 0.05, 0.06);
  rig.head.add(stagSkull);

  for (const sx of [-0.052, 0.052]) {
    const eye = makeEyeOrb(0.021, 0x4ef0d0, 0x16a38d, 1.1, true);
    eye.position.set(sx, 0.075, 0.185);
    rig.head.add(eye);
  }
  addJawTeethRow(rig.jaw, 5, boneMat, 0.04, 0.015, 0.19, 0.032, false);

  for (const sx of [-1, 1]) {
    const beam = new THREE.Mesh(makeSculptedLimb(0.034, 0.026, 0.014, 0.62, 0.35, 8), barkMat);
    beam.position.set(sx * 0.08, 0.16, -0.01);
    beam.rotation.set(-0.22, 0, -sx * 0.48);
    // Flip lathe to grow upward from skull
    beam.geometry.rotateX(Math.PI);
    const tine1 = new THREE.Mesh(makeSculptedLimb(0.018, 0.014, 0.007, 0.32, 0.4, 7), barkMat);
    tine1.geometry.rotateX(Math.PI);
    tine1.position.set(sx * 0.04, 0.24, 0.04);
    tine1.rotation.set(0.65, 0, -sx * 0.3);
    beam.add(tine1);
    rig.head.add(beam);
  }

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.074, 0.068, 0.048, 0.52, barkMat, barkMat, 0.34, 10);
    addSculptedLimb(shin, 0.048, 0.044, 0.034, 0.52, barkMat, boneMat, 0.34, 10);
    foot.add(
      makeArticulatedFoot(boneMat, barkMat, {
        width: 0.095,
        length: 0.19,
        height: 0.056,
        toes: 2,
        clawLen: 0.06,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.058, 0.050, 0.040, 0.40, barkMat, barkMat, 0.34, 10);
    addSculptedLimb(fore, 0.040, 0.036, 0.026, 0.42, barkMat, boneMat, 0.35, 10);
    hand.add(
      makeArticulatedHand(barkMat, boneMat, {
        fingers: 4,
        palmW: 0.066,
        palmL: 0.085,
        fingerLen: 0.12,
        clawLen: 0.11,
        thumb: true,
        curl: 0.34,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildTicketJester(): EntityRig {
  // L16 — 1.88m broken 1980s fiberglass arcade animatronic with split CRT eyes & exposed steel pistons
  const rig = createEmptyRig('ticket_jester', 0.90);
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.28;
  rig.neck.position.y = 0.28;
  rig.head.position.y = 0.10;
  rig.jaw.position.set(0, -0.05, 0.04);
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.45, 0);
  rig.shinR.position.set(0, -0.45, 0);
  rig.footL.position.set(0, -0.45, 0);
  rig.footR.position.set(0, -0.45, 0);
  rig.armL.position.set(-0.30, 0.24, 0);
  rig.armR.position.set(0.30, 0.24, 0);
  rig.forearmL.position.set(0, -0.35, 0);
  rig.forearmR.position.set(0, -0.35, 0);
  rig.handL.position.set(0, -0.34, 0);
  rig.handR.position.set(0, -0.34, 0);

  const shellMat = getCreatureMaterial('fiberglass_jester');
  const steelMat = getCreatureMaterial('hydraulic_steel');
  const gloveMat = getCreatureMaterial('canvas_sack');

  const hips = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.09, rx: 0.15, rz: 0.12 },
      { y: 0.02, rx: 0.165, rz: 0.13 },
      { y: 0.10, rx: 0.13, rz: 0.10 },
    ], 14),
    steelMat,
  );
  rig.pelvis.add(hips);

  addSculptedLimb(rig.spine, 0.06, 0.065, 0.052, 0.28, steelMat, steelMat, 0.5, 10).position.y = 0.28;

  const wideChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.18, rz: 0.14 },
      { y: 0.15, rx: 0.30, rz: 0.21, zOff: 0.015, spineGroove: 0.15 },
      { y: 0.28, rx: 0.27, rz: 0.19 },
      { y: 0.33, rx: 0.14, rz: 0.11 },
    ], 18),
    shellMat,
  );
  rig.chest.add(wideChest);

  // Hydraulic steel neck rod & split fiberglass jester skull
  addSculptedLimb(rig.neck, 0.036, 0.040, 0.036, 0.15, steelMat, steelMat, 0.5, 10).position.y = 0.13;
  const maskHead = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.165,
      height: 0.185,
      depth: 0.165,
      browFlare: 0.028,
      cheekFlare: 0.032,
      eyeDepth: 0.044,
      eyeSpread: 0.42,
      eyeY: 0.16,
      jawWidth: 0.78,
      asymmetricWarp: 0.035,
    }),
    shellMat,
  );
  maskHead.position.y = 0.07;
  rig.head.add(maskHead);

  // Jester curved two-prong fiberglass hat horns
  for (const sx of [-1, 1]) {
    const prong = new THREE.Mesh(makeSculptedLimb(0.052, 0.040, 0.010, 0.26, 0.32, 10), shellMat);
    prong.geometry.rotateX(Math.PI);
    prong.position.set(sx * 0.11, 0.17, 0);
    prong.rotation.z = -sx * 0.74;
    rig.head.add(prong);
  }

  // Mismatched glass CRT eyes (dead grey vs live amber pixel glow)
  const deadEye = makeEyeOrb(0.031, 0x4b5563, 0x000000, 0, false);
  deadEye.position.set(-0.062, 0.095, 0.135);
  const liveEye = makeEyeOrb(0.031, 0xfbbf24, 0xf59e0b, 1.25, true);
  liveEye.position.set(0.062, 0.095, 0.135);
  rig.head.add(deadEye, liveEye);

  addJawTeethRow(rig.jaw, 6, steelMat, 0.065, 0.015, 0.135, 0.028, false);

  // Exposed hydraulic aluminum leg struts + fiberglass carnival mech feet
  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.048, 0.044, 0.036, 0.45, steelMat, shellMat, 0.35, 10);
    const kPiston = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.09, 10), shellMat);
    kPiston.rotation.z = Math.PI / 2;
    kPiston.position.y = -0.45;
    leg.add(kPiston);
    addSculptedLimb(shin, 0.038, 0.034, 0.028, 0.45, steelMat, steelMat, 0.36, 10);
    foot.add(
      makeArticulatedFoot(shellMat, steelMat, {
        width: 0.115,
        length: 0.25,
        height: 0.048,
        toes: 3,
        clawLen: 0,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.046, 0.042, 0.034, 0.35, steelMat, shellMat, 0.35, 10);
    addSculptedLimb(fore, 0.038, 0.034, 0.028, 0.34, steelMat, gloveMat, 0.36, 10);
    hand.add(
      makeArticulatedHand(gloveMat, steelMat, {
        fingers: 4,
        palmW: 0.072,
        palmL: 0.085,
        fingerLen: 0.10,
        clawLen: 0.02,
        thumb: true,
        curl: 0.28,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildMidEntity(kind: EntityKind): EntityRig | null {
  switch (kind) {
    case 'cryo_phantom':
      return buildCryoPhantom();
    case 'slag_foreman':
      return buildSlagForeman();
    case 'paging_orderly':
      return buildPagingOrderly();
    case 'terminal_attendant':
      return buildTerminalAttendant();
    case 'bark_stag':
      return buildBarkStag();
    case 'ticket_jester':
      return buildTicketJester();
    default:
      return null;
  }
}
