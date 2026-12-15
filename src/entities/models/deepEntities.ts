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

export function buildSunNomad(): EntityRig {
  // L18 — 2.14m sun-bleached ochre desert pilgrim with glossy obsidian glass mirror mask & survey staff
  const rig = createEmptyRig('sun_nomad', 0.96);
  rig.spine.position.y = 0.10;
  rig.chest.position.y = 0.36;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.14;
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.48, 0);
  rig.shinR.position.set(0, -0.48, 0);
  rig.footL.position.set(0, -0.48, 0);
  rig.footR.position.set(0, -0.48, 0);
  rig.armL.position.set(-0.24, 0.28, 0);
  rig.armR.position.set(0.24, 0.28, 0);
  rig.forearmL.position.set(0, -0.36, 0);
  rig.forearmR.position.set(0, -0.36, 0);
  rig.handL.position.set(0, -0.36, 0);
  rig.handR.position.set(0, -0.36, 0);

  const linenMat = getCreatureMaterial('ochre_linen');
  const glassMat = getCreatureMaterial('obsidian_glass');
  const brassMat = getCreatureMaterial('brass_joint');
  const curedSkinMat = getCreatureMaterial('necrotic_cable');

  const robeSkirt = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.42, rx: 0.27, rz: 0.20 },
      { y: -0.14, rx: 0.21, rz: 0.16 },
      { y: 0.10, rx: 0.17, rz: 0.13 },
    ], 18),
    linenMat,
  );
  rig.pelvis.add(robeSkirt);

  const torsoWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.165, rz: 0.125 },
      { y: 0.18, rx: 0.18, rz: 0.14, spineGroove: 0.14 },
      { y: 0.36, rx: 0.205, rz: 0.155 },
    ], 18),
    linenMat,
  );
  rig.spine.add(torsoWaist);

  const torsoMantle = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.20, rz: 0.15 },
      { y: 0.16, rx: 0.25, rz: 0.18, spineGroove: 0.16 },
      { y: 0.32, rx: 0.23, rz: 0.16 },
      { y: 0.38, rx: 0.13, rz: 0.10 },
    ], 20),
    linenMat,
  );
  rig.chest.add(torsoMantle);

  addSculptedLimb(rig.neck, 0.056, 0.064, 0.052, 0.16, curedSkinMat, brassMat, 0.45, 12).position.y = 0.13;
  const hood = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.17,
      height: 0.215,
      depth: 0.18,
      browFlare: 0.028,
      cheekFlare: 0.018,
      eyeDepth: 0.036,
      eyeSpread: 0.40,
      eyeY: 0.15,
      jawWidth: 0.78,
      asymmetricWarp: 0.02,
    }),
    linenMat,
  );
  hood.position.set(0, 0.09, -0.015);
  rig.head.add(hood);

  // Glossy volcanic obsidian faceplate reflecting harsh desert sun
  const maskOval = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.118,
      height: 0.165,
      depth: 0.08,
      browFlare: 0.012,
      cheekFlare: 0.014,
      eyeDepth: 0.022,
      eyeSpread: 0.42,
      eyeY: 0.15,
      jawWidth: 0.68,
      asymmetricWarp: 0.01,
    }),
    glassMat,
  );
  maskOval.position.set(0, 0.08, 0.105);
  rig.head.add(maskOval);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.072, 0.066, 0.052, 0.48, linenMat, undefined, 0.34, 12);
    addSculptedLimb(shin, 0.046, 0.042, 0.032, 0.48, curedSkinMat, undefined, 0.35, 12);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.012, 8, 12), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.42;
    shin.add(ring);
    foot.add(
      makeArticulatedFoot(curedSkinMat, brassMat, {
        width: 0.092,
        length: 0.22,
        height: 0.040,
        toes: 4,
        clawLen: 0.03,
      }),
    );
  }

  for (const [arm, fore, hand, side, hasStaff] of [
    [rig.armL, rig.forearmL, rig.handL, -1, false],
    [rig.armR, rig.forearmR, rig.handR, 1, true],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number, boolean]>) {
    addSculptedLimb(arm, 0.056, 0.050, 0.040, 0.36, linenMat, undefined, 0.35, 12);
    addSculptedLimb(fore, 0.038, 0.034, 0.026, 0.36, curedSkinMat, brassMat, 0.36, 12);
    hand.add(
      makeArticulatedHand(curedSkinMat, brassMat, {
        fingers: 4,
        palmW: 0.062,
        palmL: 0.078,
        fingerLen: 0.095,
        clawLen: 0.04,
        thumb: true,
        curl: hasStaff ? 0.56 : 0.28,
        side,
      }),
    );
    if (hasStaff) {
      const staff = new THREE.Mesh(makeSculptedLimb(0.020, 0.018, 0.014, 1.98, 0.5, 10), brassMat);
      staff.position.set(0.04, 1.02, 0.14);
      staff.rotation.x = 0.22;
      hand.add(staff);
    }
  }

  return finalizeRigShadows(rig);
}

export function buildMidwayHarvester(): EntityRig {
  // L19 — 2.12m striped circus stalker with sack grin mask, glowing back gas pustules & hooked fingers
  const rig = createEmptyRig('midway_harvester', 0.96);
  rig.spine.position.y = 0.10;
  rig.chest.position.y = 0.34;
  rig.neck.position.y = 0.32;
  rig.head.position.y = 0.12;
  rig.jaw.position.set(0, -0.05, 0.04);
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.48, 0);
  rig.shinR.position.set(0, -0.48, 0);
  rig.footL.position.set(0, -0.48, 0);
  rig.footR.position.set(0, -0.48, 0);
  rig.armL.position.set(-0.26, 0.26, 0);
  rig.armR.position.set(0.26, 0.26, 0);
  rig.forearmL.position.set(0, -0.42, 0);
  rig.forearmR.position.set(0, -0.42, 0);
  rig.handL.position.set(0, -0.44, 0);
  rig.handR.position.set(0, -0.44, 0);

  const coatMat = getCreatureMaterial('circus_stripe');
  const sackMat = getCreatureMaterial('canvas_sack');
  const pustuleMat = getCreatureMaterial('pustule_latex');
  const grinPaintMat = new THREE.MeshStandardMaterial({ color: 0x8f1818, roughness: 0.48, metalness: 0.04 });
  const stitchMat = new THREE.MeshStandardMaterial({ color: 0x1a1613, roughness: 0.88 });

  const tailCoat = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.30, rx: 0.22, rz: 0.16, zOff: -0.04 },
      { y: -0.04, rx: 0.18, rz: 0.13, zOff: -0.02 },
      { y: 0.12, rx: 0.16, rz: 0.12 },
    ], 18),
    coatMat,
  );
  rig.pelvis.add(tailCoat);

  const coatWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.155, rz: 0.115 },
      { y: 0.18, rx: 0.17, rz: 0.125, spineGroove: 0.16 },
      { y: 0.34, rx: 0.195, rz: 0.14 },
    ], 18),
    coatMat,
  );
  rig.spine.add(coatWaist);

  const chestCoat = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.19, rz: 0.135 },
      { y: 0.16, rx: 0.245, rz: 0.16, spineGroove: 0.18 },
      { y: 0.31, rx: 0.22, rz: 0.14 },
      { y: 0.36, rx: 0.12, rz: 0.09 },
    ], 20),
    coatMat,
  );
  rig.chest.add(chestCoat);

  // 3 pulsating yellow translucent gas pustules bursting from spine coat
  for (let p = 0; p < 3; p++) {
    const pust = new THREE.Mesh(new THREE.SphereGeometry(0.095 - p * 0.012, 12, 10), pustuleMat);
    pust.position.set((p - 1) * 0.08, 0.26 - p * 0.06, -0.175);
    pust.userData.animMode = 'pulse';
    rig.chest.add(pust);
    rig.extras.push(pust);
  }

  // Canvas sack skull with recessed orbital sockets, stitched crosses & jagged crimson grin
  addSculptedLimb(rig.neck, 0.052, 0.058, 0.048, 0.14, sackMat, undefined, 0.45, 12).position.y = 0.12;
  const sackHead = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.145,
      height: 0.195,
      depth: 0.16,
      browFlare: 0.024,
      cheekFlare: 0.028,
      eyeDepth: 0.044,
      eyeSpread: 0.42,
      eyeY: 0.18,
      jawWidth: 0.72,
      asymmetricWarp: 0.045,
    }),
    sackMat,
  );
  sackHead.position.y = 0.08;
  rig.head.add(sackHead);

  for (const sx of [-0.06, 0.06]) {
    const eyeSocket = makeEyeOrb(0.022, 0x171412, 0x7f1d1d, 0.35, true);
    eyeSocket.position.set(sx, 0.105, 0.13);
    rig.head.add(eyeSocket);
  }
  addJawTeethRow(rig.head, 7, grinPaintMat, 0.09, -0.005, 0.145, 0.03, true);
  addJawTeethRow(rig.jaw, 7, grinPaintMat, 0.085, 0.01, 0.12, 0.03, false);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.074, 0.066, 0.052, 0.48, coatMat, undefined, 0.34, 12);
    addSculptedLimb(shin, 0.054, 0.048, 0.036, 0.48, coatMat, sackMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(sackMat, stitchMat, {
        width: 0.10,
        length: 0.25,
        height: 0.052,
        toes: 4,
        clawLen: 0.04,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.056, 0.048, 0.038, 0.42, coatMat, undefined, 0.34, 12);
    addSculptedLimb(fore, 0.040, 0.036, 0.028, 0.44, pustuleMat, stitchMat, 0.35, 12);
    hand.add(
      makeArticulatedHand(sackMat, stitchMat, {
        fingers: 4,
        palmW: 0.066,
        palmL: 0.085,
        fingerLen: 0.135,
        clawLen: 0.14,
        thumb: true,
        curl: 0.36,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildBoreholeColossus(): EntityRig {
  // L20 — 2.55m colossal wide-shouldered underground boulder brute studded with steel rail spikes
  const rig = createEmptyRig('borehole_colossus', 1.12);
  rig.spine.position.y = 0.16;
  rig.chest.position.y = 0.46;
  rig.neck.position.set(0, 0.34, 0.10);
  rig.head.position.set(0, 0.12, 0.08);
  rig.jaw.position.set(0, -0.07, 0.06);
  rig.legL.position.set(-0.24, 0, 0);
  rig.legR.position.set(0.24, 0, 0);
  rig.shinL.position.set(0, -0.56, 0);
  rig.shinR.position.set(0, -0.56, 0);
  rig.footL.position.set(0, -0.56, 0);
  rig.footR.position.set(0, -0.56, 0);
  rig.armL.position.set(-0.46, 0.32, 0.04);
  rig.armR.position.set(0.46, 0.32, 0.04);
  rig.forearmL.position.set(0, -0.52, 0);
  rig.forearmR.position.set(0, -0.52, 0);
  rig.handL.position.set(0, -0.54, 0);
  rig.handR.position.set(0, -0.54, 0);

  const hideMat = getCreatureMaterial('colossus_hide');
  const skullBoneMat = getCreatureMaterial('calcified_bone');
  const ironMat = getCreatureMaterial('slag_iron');

  const pelvisMass = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.14, rx: 0.28, rz: 0.22 },
      { y: 0.04, rx: 0.33, rz: 0.25, spineGroove: 0.2 },
      { y: 0.18, rx: 0.27, rz: 0.21 },
    ], 18),
    hideMat,
  );
  rig.pelvis.add(pelvisMass);

  const spineMass = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.25, rz: 0.20 },
      { y: 0.22, rx: 0.29, rz: 0.23, spineGroove: 0.22 },
      { y: 0.44, rx: 0.34, rz: 0.26 },
    ], 18),
    hideMat,
  );
  rig.spine.add(spineMass);
  addVertebraeColumn(rig.spine, 6, 0.04, 0.075, -0.20, 1.5, ironMat);

  const colossalTorso = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.33, rz: 0.25 },
      { y: 0.20, rx: 0.48, rz: 0.32, zOff: 0.02, spineGroove: 0.24 },
      { y: 0.38, rx: 0.44, rz: 0.29 },
      { y: 0.46, rx: 0.24, rz: 0.18 },
    ], 22),
    hideMat,
  );
  rig.chest.add(colossalTorso);

  // Embedded rusted rail-tie steel spikes jutting out across broad hunched shoulders
  for (const [sx, sy, sz, rz] of [
    [-0.28, 0.42, -0.06, 0.45],
    [0.32, 0.38, 0.02, -0.52],
    [-0.12, 0.46, -0.14, 0.18],
    [0.14, 0.44, -0.12, -0.22],
  ] as Array<[number, number, number, number]>) {
    const spike = new THREE.Mesh(makeSculptedLimb(0.022, 0.03, 0.038, 0.34, 0.5, 8), ironMat);
    spike.geometry.rotateX(Math.PI);
    spike.position.set(sx, sy, sz);
    spike.rotation.z = rz;
    rig.chest.add(spike);
  }

  // Pale calcified battering-ram dome skull with deep sunken sockets & cobblestone teeth
  addSculptedLimb(rig.neck, 0.14, 0.16, 0.12, 0.18, hideMat, undefined, 0.45, 12).position.y = 0.14;
  const ramSkull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.21,
      height: 0.24,
      depth: 0.24,
      browFlare: 0.044,
      cheekFlare: 0.036,
      eyeDepth: 0.056,
      eyeSpread: 0.44,
      eyeY: 0.18,
      jawWidth: 0.86,
      asymmetricWarp: 0.05,
    }),
    skullBoneMat,
  );
  ramSkull.position.y = 0.08;
  rig.head.add(ramSkull);

  for (const sx of [-0.075, 0.075]) {
    const pit = makeEyeOrb(0.026, 0x291a14, 0x7c2d12, 0.28, true);
    pit.position.set(sx, 0.11, 0.195);
    rig.head.add(pit);
  }
  addJawTeethRow(rig.jaw, 5, skullBoneMat, 0.09, 0.02, 0.20, 0.055, false);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.145, 0.135, 0.110, 0.56, hideMat, hideMat, 0.34, 14);
    addSculptedLimb(shin, 0.115, 0.110, 0.092, 0.56, hideMat, ironMat, 0.35, 14);
    foot.add(
      makeArticulatedFoot(hideMat, ironMat, {
        width: 0.22,
        length: 0.34,
        height: 0.08,
        toes: 3,
        clawLen: 0.06,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.135, 0.125, 0.105, 0.52, hideMat, ironMat, 0.34, 14);
    addSculptedLimb(fore, 0.108, 0.102, 0.082, 0.54, hideMat, ironMat, 0.36, 14);
    hand.add(
      makeArticulatedHand(hideMat, ironMat, {
        fingers: 4,
        palmW: 0.135,
        palmL: 0.14,
        fingerLen: 0.15,
        clawLen: 0.20,
        thumb: true,
        curl: 0.38,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildBathysphereHusk(): EntityRig {
  // L21 — 2.16m verdigris Mark-V deep-sea diving suit breached with black brine & trailing air hose
  const rig = createEmptyRig('bathysphere_husk', 0.96);
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.34;
  rig.neck.position.y = 0.30;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.14, 0, 0);
  rig.legR.position.set(0.14, 0, 0);
  rig.shinL.position.set(0, -0.48, 0);
  rig.shinR.position.set(0, -0.48, 0);
  rig.footL.position.set(0, -0.48, 0);
  rig.footR.position.set(0, -0.48, 0);
  rig.armL.position.set(-0.30, 0.26, 0);
  rig.armR.position.set(0.30, 0.26, 0);
  rig.forearmL.position.set(0, -0.36, 0);
  rig.forearmR.position.set(0, -0.36, 0);
  rig.handL.position.set(0, -0.36, 0);
  rig.handR.position.set(0, -0.36, 0);

  const canvasMat = getCreatureMaterial('diving_canvas');
  const brassMat = getCreatureMaterial('verdigris_brass');

  const leadBelt = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.22, rz: 0.17 },
      { y: 0.02, rx: 0.225, rz: 0.175 },
      { y: 0.12, rx: 0.21, rz: 0.16 },
    ], 16),
    brassMat,
  );
  rig.pelvis.add(leadBelt);

  const suitWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.21, rz: 0.165 },
      { y: 0.18, rx: 0.23, rz: 0.185 },
      { y: 0.34, rx: 0.24, rz: 0.19 },
    ], 16),
    canvasMat,
  );
  rig.spine.add(suitWaist);

  const suitChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.23, rz: 0.185 },
      { y: 0.18, rx: 0.295, rz: 0.23, spineGroove: 0.12 },
      { y: 0.32, rx: 0.27, rz: 0.21 },
    ], 18),
    canvasMat,
  );
  rig.chest.add(suitChest);

  // Brass breastplate corselet collar
  const corselet = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.27, rx: 0.28, rz: 0.22 },
      { y: 0.36, rx: 0.22, rz: 0.18 },
    ], 18),
    brassMat,
  );
  rig.chest.add(corselet);

  // Severed armored umbilical hose dragging behind back
  const hoseGeo = makeSculptedTorso([
    { y: 0, rx: 0.028, rz: 0.028 },
    { y: -0.65, rx: 0.025, rz: 0.025, zOff: -0.05 },
    { y: -1.35, rx: 0.022, rz: 0.022, zOff: -0.08 },
  ], 10);
  const hose = new THREE.Mesh(hoseGeo, canvasMat);
  hose.position.set(0.08, 0.22, -0.21);
  hose.userData.animMode = 'tendril';
  rig.chest.add(hose);
  rig.extras.push(hose);

  // Heavy Mark-V riveted brass helmet & viewport cage with glowing abyssal eye inside
  const helmet = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.195,
      height: 0.215,
      depth: 0.205,
      browFlare: 0.022,
      cheekFlare: 0.020,
      eyeDepth: 0.032,
      eyeSpread: 0.0,
      eyeY: 0.12,
      jawWidth: 0.92,
      asymmetricWarp: 0.01,
    }),
    brassMat,
  );
  helmet.position.y = 0.09;
  rig.head.add(helmet);

  const portRim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 10, 16), brassMat);
  portRim.position.set(0, 0.10, 0.178);
  rig.head.add(portRim);

  const glowInside = makeEyeOrb(0.028, 0x67e8f9, 0x06b6d4, 1.35, true);
  glowInside.position.set(0.02, 0.105, 0.175);
  rig.head.add(glowInside);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.096, 0.088, 0.076, 0.48, canvasMat, brassMat, 0.36, 12);
    addSculptedLimb(shin, 0.078, 0.074, 0.066, 0.48, canvasMat, brassMat, 0.36, 12);
    foot.add(
      makeArticulatedFoot(brassMat, brassMat, {
        width: 0.155,
        length: 0.29,
        height: 0.082,
        toes: 3,
        clawLen: 0,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.076, 0.068, 0.058, 0.36, canvasMat, brassMat, 0.36, 12);
    addSculptedLimb(fore, 0.060, 0.056, 0.048, 0.36, brassMat, brassMat, 0.36, 12);
    hand.add(
      makeArticulatedHand(canvasMat, brassMat, {
        fingers: 4,
        palmW: 0.078,
        palmL: 0.088,
        fingerLen: 0.095,
        clawLen: 0.02,
        thumb: true,
        curl: 0.32,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildQuartzScavenger(): EntityRig {
  // L23 — 1.98m slate cave scavenger encrusted asymmetrically with luminous violet amethyst clusters
  const rig = createEmptyRig('quartz_scavenger', 0.94);
  rig.spine.position.y = 0.10;
  rig.chest.position.y = 0.32;
  rig.neck.position.y = 0.30;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.47, 0);
  rig.shinR.position.set(0, -0.47, 0);
  rig.footL.position.set(0, -0.47, 0);
  rig.footR.position.set(0, -0.47, 0);
  rig.armL.position.set(-0.24, 0.24, 0);
  rig.armR.position.set(0.28, 0.28, 0);
  rig.forearmL.position.set(0, -0.36, 0);
  rig.forearmR.position.set(0, -0.36, 0);
  rig.handL.position.set(0, -0.38, 0);
  rig.handR.position.set(0, -0.38, 0);

  const slateMat = getCreatureMaterial('quartz_slate');
  const crystalMat = getCreatureMaterial('amethyst_shard');

  const hips = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.09, rx: 0.15, rz: 0.12 },
      { y: 0.02, rx: 0.175, rz: 0.14, spineGroove: 0.2 },
      { y: 0.12, rx: 0.145, rz: 0.115 },
    ], 10),
    slateMat,
  );
  rig.pelvis.add(hips);

  const waist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.135, rz: 0.11 },
      { y: 0.16, rx: 0.13, rz: 0.105, spineGroove: 0.24 },
      { y: 0.32, rx: 0.165, rz: 0.13 },
    ], 10),
    slateMat,
  );
  rig.spine.add(waist);
  addVertebraeColumn(rig.spine, 5, 0.04, 0.065, -0.10, 1.15, crystalMat);

  const torso = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.16, rz: 0.125 },
      { y: 0.16, rx: 0.26, rz: 0.18, spineGroove: 0.22 },
      { y: 0.30, rx: 0.23, rz: 0.16 },
    ], 12),
    slateMat,
  );
  rig.chest.add(torso);

  // Asymmetrical crystal spires erupting from hunched right shoulder & spine
  for (const [cx, cy, cz, h, rx, rz] of [
    [0.24, 0.34, 0, 0.42, 0.2, -0.48],
    [0.16, 0.40, -0.14, 0.36, -0.35, -0.24],
    [0.02, 0.34, -0.22, 0.44, -0.55, 0.05],
    [-0.14, 0.24, -0.18, 0.28, -0.45, 0.35],
    [0.28, 0.16, 0.08, 0.26, 0.3, -0.65],
  ] as Array<[number, number, number, number, number, number]>) {
    const prism = new THREE.Mesh(new THREE.ConeGeometry(0.052, h, 5), crystalMat);
    prism.position.set(cx, cy, cz);
    prism.rotation.set(rx, 0, rz);
    rig.chest.add(prism);
  }

  addSculptedLimb(rig.neck, 0.066, 0.078, 0.060, 0.15, slateMat, crystalMat, 0.45, 8).position.y = 0.12;
  const head = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.135,
      height: 0.165,
      depth: 0.195,
      browFlare: 0.032,
      cheekFlare: 0.028,
      eyeDepth: 0.044,
      eyeSpread: 0.44,
      eyeY: 0.16,
      jawWidth: 0.72,
      snoutLen: 0.25,
      asymmetricWarp: 0.07,
    }),
    slateMat,
  );
  head.position.y = 0.06;
  rig.head.add(head);

  const headCrystal = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.24, 5), crystalMat);
  headCrystal.position.set(0.07, 0.17, -0.02);
  headCrystal.rotation.set(-0.35, 0, -0.4);
  rig.head.add(headCrystal);

  // Cluster of 6 arachnid violet crystal eyes recessed along brow
  for (let i = 0; i < 6; i++) {
    const sx = (i % 3 - 1) * 0.045;
    const sy = i < 3 ? 0.075 : 0.035;
    const eye = makeEyeOrb(0.015, 0xe9d5ff, 0x9333ea, 1.05, true);
    eye.position.set(sx, sy, 0.165);
    rig.head.add(eye);
  }

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.072, 0.064, 0.048, 0.47, slateMat, crystalMat, 0.34, 8);
    addSculptedLimb(shin, 0.048, 0.044, 0.032, 0.47, slateMat, crystalMat, 0.35, 8);
    foot.add(
      makeArticulatedFoot(slateMat, crystalMat, {
        width: 0.105,
        length: 0.21,
        height: 0.048,
        toes: 3,
        clawLen: 0.11,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.056, 0.048, 0.038, 0.36, slateMat, crystalMat, 0.34, 8);
    addSculptedLimb(fore, 0.042, 0.038, 0.028, 0.38, slateMat, crystalMat, 0.35, 8);
    hand.add(
      makeArticulatedHand(slateMat, crystalMat, {
        fingers: 3,
        palmW: 0.068,
        palmL: 0.085,
        fingerLen: 0.12,
        clawLen: 0.16,
        thumb: true,
        curl: 0.35,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildMeridianWatchman(): EntityRig {
  // L25 — 2.42m crimson-void geometric pendulum sentinel with spinning brass meridian ring & ruby fissure
  const rig = createEmptyRig('meridian_watchman', 1.10);
  rig.spine.position.y = 0.12;
  rig.chest.position.y = 0.42;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.14;
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.54, 0);
  rig.shinR.position.set(0, -0.54, 0);
  rig.footL.position.set(0, -0.54, 0);
  rig.footR.position.set(0, -0.54, 0);
  rig.armL.position.set(-0.26, 0.28, 0);
  rig.armR.position.set(0.26, 0.28, 0);
  rig.forearmL.position.set(0, -0.44, 0);
  rig.forearmR.position.set(0, -0.44, 0);
  rig.handL.position.set(0, -0.46, 0);
  rig.handR.position.set(0, -0.46, 0);

  const obsMat = getCreatureMaterial('obsidian_bone');
  const brassMat = getCreatureMaterial('astrolabe_brass');
  const slateMat = getCreatureMaterial('void_slate');
  const rubyEmber = new THREE.MeshStandardMaterial({
    color: 0xff2b47,
    emissive: 0xe11d48,
    emissiveIntensity: 1.75,
    roughness: 0.18,
  });

  const pelvPlate = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.095, rz: 0.085 },
      { y: 0.02, rx: 0.145, rz: 0.115 },
      { y: 0.12, rx: 0.12, rz: 0.095 },
    ], 12),
    obsMat,
  );
  rig.pelvis.add(pelvPlate);

  const spineSeg = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.085, rz: 0.075 },
      { y: 0.22, rx: 0.095, rz: 0.082, spineGroove: 0.24 },
      { y: 0.44, rx: 0.12, rz: 0.10 },
    ], 12),
    slateMat,
  );
  rig.spine.add(spineSeg);
  addVertebraeColumn(rig.spine, 6, 0.04, 0.07, -0.08, 1.05, brassMat);

  addSculptedLimb(rig.neck, 0.054, 0.062, 0.048, 0.18, obsMat, brassMat, 0.45, 10).position.y = 0.15;

  // Brass censer tail pendulum swinging below pelvis
  const tailPendulum = new THREE.Group();
  tailPendulum.position.set(0, -0.05, -0.12);
  const tailRod = new THREE.Mesh(makeSculptedLimb(0.012, 0.012, 0.010, 0.72, 0.5, 8), brassMat);
  const censerOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 1), rubyEmber);
  censerOrb.position.y = -0.74;
  tailPendulum.add(tailRod, censerOrb);
  tailPendulum.userData.animMode = 'pendulum';
  rig.pelvis.add(tailPendulum);
  rig.extras.push(tailPendulum);

  const torsoCage = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.125, rz: 0.10 },
      { y: 0.20, rx: 0.23, rz: 0.16, spineGroove: 0.22 },
      { y: 0.38, rx: 0.20, rz: 0.14 },
    ], 14),
    obsMat,
  );
  rig.chest.add(torsoCage);

  const coreEmber = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 1), rubyEmber);
  coreEmber.position.set(0, 0.20, 0.06);
  coreEmber.userData.animMode = 'pulse';
  rig.chest.add(coreEmber);
  rig.extras.push(coreEmber);

  // Split obsidian miter skull with glowing ruby fissure & rotating meridian brass ring
  const miter = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.135,
      height: 0.25,
      depth: 0.15,
      browFlare: 0.032,
      cheekFlare: 0.022,
      eyeDepth: 0.044,
      eyeSpread: 0.40,
      eyeY: 0.18,
      jawWidth: 0.62,
      asymmetricWarp: 0.02,
    }),
    obsMat,
  );
  miter.position.y = 0.12;
  rig.head.add(miter);

  const rubySlit = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.12, rx: 0.008, rz: 0.016 },
      { y: 0.0, rx: 0.018, rz: 0.028 },
      { y: 0.14, rx: 0.008, rz: 0.016 },
    ], 10),
    rubyEmber,
  );
  rubySlit.position.set(0, 0.11, 0.13);
  rig.head.add(rubySlit);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.014, 8, 22), brassMat);
  ring.position.y = 0.14;
  ring.rotation.x = 0.45;
  ring.userData.animMode = 'spin_y';
  rig.head.add(ring);
  rig.extras.push(ring);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.056, 0.048, 0.036, 0.54, slateMat, brassMat, 0.34, 10);
    addSculptedLimb(shin, 0.038, 0.032, 0.022, 0.54, obsMat, brassMat, 0.35, 10);
    foot.add(
      makeArticulatedFoot(obsMat, brassMat, {
        width: 0.085,
        length: 0.21,
        height: 0.042,
        toes: 3,
        clawLen: 0.08,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.048, 0.040, 0.032, 0.44, obsMat, brassMat, 0.34, 10);
    addSculptedLimb(fore, 0.034, 0.028, 0.020, 0.46, slateMat, brassMat, 0.35, 10);
    hand.add(
      makeArticulatedHand(obsMat, brassMat, {
        fingers: 3,
        palmW: 0.060,
        palmL: 0.078,
        fingerLen: 0.13,
        clawLen: 0.18,
        thumb: true,
        curl: 0.32,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildDeepEntity(kind: EntityKind): EntityRig | null {
  switch (kind) {
    case 'sun_nomad':
      return buildSunNomad();
    case 'midway_harvester':
      return buildMidwayHarvester();
    case 'borehole_colossus':
      return buildBoreholeColossus();
    case 'bathysphere_husk':
      return buildBathysphereHusk();
    case 'quartz_scavenger':
      return buildQuartzScavenger();
    case 'meridian_watchman':
      return buildMeridianWatchman();
    default:
      return null;
  }
}
