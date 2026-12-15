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

export function buildBasaltHierophant(): EntityRig {
  // L26 — 2.22m ancient sandstone-masked ceremonial priest in funeral linens with basalt crozier staff
  const rig = createEmptyRig('basalt_hierophant', 0.96);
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
  rig.armL.position.set(-0.27, 0.28, 0);
  rig.armR.position.set(0.27, 0.28, 0);
  rig.forearmL.position.set(0, -0.36, 0);
  rig.forearmR.position.set(0, -0.36, 0);
  rig.handL.position.set(0, -0.36, 0);
  rig.handR.position.set(0, -0.36, 0);

  const linenMat = getCreatureMaterial('funeral_linen');
  const stoneMat = getCreatureMaterial('sandstone_mask');
  const bronzeMat = getCreatureMaterial('verdigris_brass');
  const goldRune = new THREE.MeshStandardMaterial({
    color: 0xe6b85c,
    emissive: 0xb47b1e,
    emissiveIntensity: 1.1,
    roughness: 0.25,
    metalness: 0.55,
  });

  const lowerRobe = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.44, rx: 0.28, rz: 0.21 },
      { y: -0.14, rx: 0.22, rz: 0.17 },
      { y: 0.12, rx: 0.19, rz: 0.145 },
    ], 18),
    linenMat,
  );
  rig.pelvis.add(lowerRobe);

  const waistLinen = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.18, rz: 0.14 },
      { y: 0.18, rx: 0.195, rz: 0.15, spineGroove: 0.14 },
      { y: 0.36, rx: 0.22, rz: 0.17 },
    ], 18),
    linenMat,
  );
  rig.spine.add(waistLinen);

  const priestlyTorso = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.21, rz: 0.16 },
      { y: 0.16, rx: 0.27, rz: 0.195, spineGroove: 0.16 },
      { y: 0.32, rx: 0.24, rz: 0.17 },
      { y: 0.38, rx: 0.14, rz: 0.11 },
    ], 20),
    linenMat,
  );
  rig.chest.add(priestlyTorso);

  const medallion = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 16), bronzeMat);
  medallion.position.set(0, 0.22, 0.185);
  rig.chest.add(medallion);

  // Carved ceremonial sandstone skull mask with obsidian tear sockets & horn crest
  addSculptedLimb(rig.neck, 0.064, 0.072, 0.056, 0.16, stoneMat, bronzeMat, 0.45, 12).position.y = 0.13;
  const mask = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.145,
      height: 0.20,
      depth: 0.155,
      browFlare: 0.032,
      cheekFlare: 0.028,
      eyeDepth: 0.048,
      eyeSpread: 0.42,
      eyeY: 0.18,
      jawWidth: 0.72,
      asymmetricWarp: 0.015,
    }),
    stoneMat,
  );
  mask.position.set(0, 0.09, 0.02);
  rig.head.add(mask);

  const crest = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.026, 8, 14, Math.PI), stoneMat);
  crest.position.set(0, 0.27, 0.02);
  crest.rotation.z = Math.PI;
  rig.head.add(crest);

  for (const sx of [-0.058, 0.058]) {
    const socket = makeEyeOrb(0.024, 0x0f1215, 0xb45309, 0.35, true);
    socket.position.set(sx, 0.125, 0.135);
    const tearStreak = new THREE.Mesh(makeSculptedLimb(0.012, 0.010, 0.004, 0.11, 0.4, 7), bronzeMat);
    tearStreak.position.set(sx, 0.10, 0.145);
    rig.head.add(socket, tearStreak);
  }
  const runeBrow = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI), goldRune);
  runeBrow.position.set(0, 0.21, 0.145);
  rig.head.add(runeBrow);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.076, 0.068, 0.054, 0.48, linenMat, undefined, 0.34, 12);
    addSculptedLimb(shin, 0.048, 0.044, 0.034, 0.48, stoneMat, bronzeMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(bronzeMat, stoneMat, {
        width: 0.10,
        length: 0.23,
        height: 0.046,
        toes: 4,
        clawLen: 0.03,
      }),
    );
  }

  for (const [arm, fore, hand, side, hasCrozier] of [
    [rig.armL, rig.forearmL, rig.handL, -1, false],
    [rig.armR, rig.forearmR, rig.handR, 1, true],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number, boolean]>) {
    addSculptedLimb(arm, 0.058, 0.052, 0.042, 0.36, linenMat, bronzeMat, 0.34, 12);
    addSculptedLimb(fore, 0.040, 0.036, 0.028, 0.36, stoneMat, undefined, 0.35, 12);
    hand.add(
      makeArticulatedHand(stoneMat, bronzeMat, {
        fingers: 4,
        palmW: 0.064,
        palmL: 0.080,
        fingerLen: 0.095,
        clawLen: 0.04,
        thumb: true,
        curl: hasCrozier ? 0.56 : 0.28,
        side,
      }),
    );
    if (hasCrozier) {
      const crozier = new THREE.Group();
      const shaft = new THREE.Mesh(makeSculptedLimb(0.022, 0.020, 0.016, 1.95, 0.5, 10), stoneMat);
      shaft.position.y = 1.02;
      const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 16), bronzeMat);
      ringTop.position.y = 1.12;
      crozier.add(shaft, ringTop);
      crozier.position.set(0.06, 0.04, 0.14);
      crozier.rotation.x = 0.22;
      hand.add(crozier);
    }
  }

  return finalizeRigShadows(rig);
}

export function buildSpecimen27(): EntityRig {
  // L27 — 2.06m flayed pale bio-lab hybrid with exposed striated muscle, telemetry crown & shattered muzzle
  const rig = createEmptyRig('specimen_27', 0.96);
  rig.spine.position.y = 0.10;
  rig.chest.position.y = 0.34;
  rig.neck.position.y = 0.34;
  rig.head.position.y = 0.12;
  rig.jaw.position.set(0, -0.05, 0.05);
  rig.legL.position.set(-0.12, 0, 0);
  rig.legR.position.set(0.12, 0, 0);
  rig.shinL.position.set(0, -0.48, 0);
  rig.shinR.position.set(0, -0.48, 0);
  rig.footL.position.set(0, -0.48, 0);
  rig.footR.position.set(0, -0.48, 0);
  rig.armL.position.set(-0.25, 0.26, 0);
  rig.armR.position.set(0.25, 0.26, 0);
  rig.forearmL.position.set(0, -0.38, 0);
  rig.forearmR.position.set(0, -0.38, 0);
  rig.handL.position.set(0, -0.40, 0);
  rig.handR.position.set(0, -0.40, 0);

  const skinMat = getCreatureMaterial('biotissue_pale');
  const muscleMat = getCreatureMaterial('crimson_muscle');
  const steelMat = getCreatureMaterial('hydraulic_steel');
  const diodeMat = new THREE.MeshStandardMaterial({
    color: 0xff3b4d,
    emissive: 0xff1e34,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });

  const pelvis = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.09, rx: 0.15, rz: 0.12 },
      { y: 0.02, rx: 0.175, rz: 0.135, spineGroove: 0.2 },
      { y: 0.12, rx: 0.145, rz: 0.11 },
    ], 18),
    skinMat,
  );
  rig.pelvis.add(pelvis);

  const spineCol = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.12, rz: 0.095 },
      { y: 0.18, rx: 0.115, rz: 0.092, spineGroove: 0.24 },
      { y: 0.34, rx: 0.15, rz: 0.12 },
    ], 18),
    skinMat,
  );
  rig.spine.add(spineCol);
  addVertebraeColumn(rig.spine, 6, 0.03, 0.055, -0.095, 1.0, steelMat);

  const torso = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.155, rz: 0.12 },
      { y: 0.16, rx: 0.25, rz: 0.175, spineGroove: 0.22 },
      { y: 0.31, rx: 0.23, rz: 0.155 },
      { y: 0.36, rx: 0.13, rz: 0.10 },
    ], 20),
    skinMat,
  );
  rig.chest.add(torso);

  // Exposed glossy crimson striated muscle wrap over left shoulder & upper ribs
  const flayedPatch = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.04, rx: 0.10, rz: 0.09 },
      { y: 0.18, rx: 0.145, rz: 0.12 },
      { y: 0.30, rx: 0.11, rz: 0.095 },
    ], 14),
    muscleMat,
  );
  flayedPatch.position.set(-0.12, 0.02, 0.045);
  rig.chest.add(flayedPatch);

  // Spinal diagnostic electrode nodes
  for (let e = 0; e < 4; e++) {
    const node = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 10), steelMat);
    node.rotation.x = Math.PI / 2;
    node.position.set(0, 0.28 - e * 0.09, -0.17);
    rig.chest.add(node);
  }

  // Pale skull with bolted steel telemetry halo, bloodshot eye & fractured steel muzzle
  addSculptedLimb(rig.neck, 0.056, 0.062, 0.050, 0.14, muscleMat, steelMat, 0.45, 12).position.y = 0.12;
  const skull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.135,
      height: 0.18,
      depth: 0.17,
      browFlare: 0.026,
      cheekFlare: 0.022,
      eyeDepth: 0.044,
      eyeSpread: 0.42,
      eyeY: 0.16,
      jawWidth: 0.72,
      snoutLen: 0.22,
      asymmetricWarp: 0.05,
    }),
    skinMat,
  );
  skull.position.y = 0.06;
  rig.head.add(skull);

  for (const sx of [-0.055, 0.055]) {
    const eye = makeEyeOrb(0.021, 0xf87171, 0xdc2626, 0.65, true);
    eye.position.set(sx, 0.085, 0.145);
    rig.head.add(eye);
  }

  const clampBand = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.015, 8, 16), steelMat);
  clampBand.rotation.x = Math.PI / 2;
  clampBand.position.y = 0.13;
  rig.head.add(clampBand);

  const diode = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), diodeMat);
  diode.position.set(0.12, 0.14, 0.08);
  diode.userData.animMode = 'pulse';
  rig.head.add(diode);
  rig.extras.push(diode);

  // Shattered muzzle band & exposed lab specimen fangs
  const muzzleBar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 7, 12, Math.PI), steelMat);
  muzzleBar.position.set(0.03, -0.01, 0.12);
  muzzleBar.rotation.set(Math.PI * 0.45, 0, -0.35);
  rig.jaw.add(muzzleBar);
  addJawTeethRow(rig.jaw, 6, steelMat, 0.06, 0.015, 0.155, 0.038, false);

  for (const [leg, shin, foot, side] of [
    [rig.legL, rig.shinL, rig.footL, -1],
    [rig.legR, rig.shinR, rig.footR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(leg, 0.076, 0.068, 0.052, 0.48, skinMat, steelMat, 0.34, 12);
    addSculptedLimb(shin, 0.052, 0.048, 0.036, 0.48, muscleMat, steelMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(muscleMat, steelMat, {
        width: 0.10,
        length: 0.22,
        height: 0.046,
        toes: 4,
        clawLen: 0.09,
      }),
    );
    foot.rotation.y = side * 0.05;
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.058, 0.052, 0.040, 0.38, side < 0 ? muscleMat : skinMat, steelMat, 0.34, 12);
    addSculptedLimb(fore, 0.042, 0.038, 0.028, 0.40, skinMat, steelMat, 0.35, 12);
    hand.add(
      makeArticulatedHand(muscleMat, steelMat, {
        fingers: 4,
        palmW: 0.066,
        palmL: 0.082,
        fingerLen: 0.125,
        clawLen: 0.14,
        thumb: true,
        curl: 0.36,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildNaveWarden(): EntityRig {
  // L29 — 3.15m towering abyssal cathedral warden with 6 spiked rib-wings, iron thorn halo & swinging thuribles
  const rig = createEmptyRig('nave_warden', 1.38);
  rig.spine.position.y = 0.18;
  rig.chest.position.y = 0.48;
  rig.neck.position.y = 0.44;
  rig.head.position.y = 0.16;
  rig.legL.position.set(-0.15, 0, 0);
  rig.legR.position.set(0.15, 0, 0);
  rig.shinL.position.set(0, -0.69, 0);
  rig.shinR.position.set(0, -0.69, 0);
  rig.footL.position.set(0, -0.69, 0);
  rig.footR.position.set(0, -0.69, 0);
  rig.armL.position.set(-0.34, 0.34, 0);
  rig.armR.position.set(0.34, 0.34, 0);
  rig.forearmL.position.set(0, -0.52, 0);
  rig.forearmR.position.set(0, -0.52, 0);
  rig.handL.position.set(0, -0.54, 0);
  rig.handR.position.set(0, -0.54, 0);

  const vestMat = getCreatureMaterial('liturgical_plum');
  const boneMat = getCreatureMaterial('obsidian_bone');
  const ironMat = getCreatureMaterial('slag_iron');
  const brassMat = getCreatureMaterial('astrolabe_brass');
  const stainedGlow = new THREE.MeshStandardMaterial({
    color: 0xe879f9,
    emissive: 0xa21caf,
    emissiveIntensity: 1.8,
    roughness: 0.15,
  });

  const lowerCassock = new THREE.Mesh(
    makeSculptedTorso([
      { y: -1.16, rx: 0.42, rz: 0.30 },
      { y: -0.52, rx: 0.28, rz: 0.21 },
      { y: 0.14, rx: 0.22, rz: 0.165 },
    ], 18),
    vestMat,
  );
  rig.pelvis.add(lowerCassock);

  const spineVest = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.20, rz: 0.15 },
      { y: 0.24, rx: 0.21, rz: 0.16, spineGroove: 0.18 },
      { y: 0.48, rx: 0.24, rz: 0.18 },
    ], 18),
    vestMat,
  );
  rig.spine.add(spineVest);
  addVertebraeColumn(rig.spine, 7, 0.04, 0.068, -0.155, 1.3, ironMat);

  const torsoVest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.23, rz: 0.17 },
      { y: 0.22, rx: 0.33, rz: 0.23, spineGroove: 0.2 },
      { y: 0.40, rx: 0.30, rz: 0.20 },
      { y: 0.46, rx: 0.16, rz: 0.12 },
    ], 20),
    vestMat,
  );
  rig.chest.add(torsoVest);

  // Six withered skeletal rib-wings arching from spine hung with swinging incense thuribles
  for (let w = 0; w < 3; w++) {
    for (const [side, mode] of [
      [-1, 'wing_L'],
      [1, 'wing_R'],
    ] as Array<[number, string]>) {
      const wingGrp = new THREE.Group();
      wingGrp.position.set(side * 0.14, 0.38 - w * 0.12, -0.18);
      const spar = new THREE.Mesh(makeSculptedLimb(0.026, 0.020, 0.010, 1.15 - w * 0.16, 0.35, 8), boneMat);
      spar.position.set(side * 0.04, 0.04, -0.04);
      spar.rotation.z = side * (1.02 + w * 0.15);
      wingGrp.add(spar);

      if (w === 1) {
        const censer = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 1), brassMat);
        censer.position.set(side * 0.78, -0.16, -0.08);
        censer.userData.animMode = 'pendulum';
        wingGrp.add(censer);
        rig.extras.push(censer);
      }

      wingGrp.userData.animMode = mode;
      rig.chest.add(wingGrp);
      rig.extras.push(wingGrp);
    }
  }

  // Elongated gargoyle obsidian skull split by stained-glass fissure & tilted spiked iron halo
  addSculptedLimb(rig.neck, 0.070, 0.078, 0.058, 0.18, boneMat, ironMat, 0.45, 12).position.y = 0.14;
  const head = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.15,
      height: 0.26,
      depth: 0.18,
      browFlare: 0.032,
      cheekFlare: 0.026,
      eyeDepth: 0.046,
      eyeSpread: 0.42,
      eyeY: 0.18,
      jawWidth: 0.64,
      asymmetricWarp: 0.03,
    }),
    boneMat,
  );
  head.position.y = 0.11;
  rig.head.add(head);

  const fissure = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.14, rx: 0.010, rz: 0.020 },
      { y: 0.02, rx: 0.022, rz: 0.032 },
      { y: 0.18, rx: 0.008, rz: 0.020 },
    ], 10),
    stainedGlow,
  );
  fissure.position.set(0, 0.10, 0.155);
  rig.head.add(fissure);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.018, 8, 22), ironMat);
  halo.position.set(0, 0.28, -0.04);
  halo.rotation.z = 0.24;
  rig.head.add(halo);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.070, 0.062, 0.046, 0.69, boneMat, ironMat, 0.34, 10);
    addSculptedLimb(shin, 0.048, 0.042, 0.030, 0.69, boneMat, ironMat, 0.35, 10);
    foot.add(
      makeArticulatedFoot(boneMat, ironMat, {
        width: 0.105,
        length: 0.24,
        height: 0.050,
        toes: 3,
        clawLen: 0.09,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.062, 0.056, 0.042, 0.52, vestMat, ironMat, 0.34, 10);
    addSculptedLimb(fore, 0.042, 0.036, 0.026, 0.54, boneMat, ironMat, 0.35, 10);
    hand.add(
      makeArticulatedHand(boneMat, ironMat, {
        fingers: 4,
        palmW: 0.075,
        palmL: 0.095,
        fingerLen: 0.15,
        clawLen: 0.20,
        thumb: true,
        curl: 0.34,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildArchitectZero(): EntityRig {
  // L30 Boss — 3.45m sovereign of veined Carrara marble, amber chest core, 4 arms & astrolabe rings
  const rig = createEmptyRig('architect_zero', 1.48);
  rig.spine.position.y = 0.22;
  rig.chest.position.y = 0.54;
  rig.neck.position.y = 0.48;
  rig.head.position.y = 0.18;
  rig.legL.position.set(-0.18, 0, 0);
  rig.legR.position.set(0.18, 0, 0);
  rig.shinL.position.set(0, -0.74, 0);
  rig.shinR.position.set(0, -0.74, 0);
  rig.footL.position.set(0, -0.74, 0);
  rig.footR.position.set(0, -0.74, 0);
  rig.armL.position.set(-0.38, 0.36, 0);
  rig.armR.position.set(0.38, 0.36, 0);
  rig.forearmL.position.set(0, -0.54, 0);
  rig.forearmR.position.set(0, -0.54, 0);
  rig.handL.position.set(0, -0.56, 0);
  rig.handR.position.set(0, -0.56, 0);

  const marbleMat = getCreatureMaterial('carrara_marble');
  const voidMat = getCreatureMaterial('void_slate');
  const brassMat = getCreatureMaterial('astrolabe_brass');
  const coreGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffeba8,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });

  const pelvGuard = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.18, rx: 0.20, rz: 0.15 },
      { y: 0.04, rx: 0.25, rz: 0.185, spineGroove: 0.16 },
      { y: 0.22, rx: 0.19, rz: 0.14 },
    ], 16),
    marbleMat,
  );
  rig.pelvis.add(pelvGuard);

  const spineVoid = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.125, rz: 0.10 },
      { y: 0.26, rx: 0.115, rz: 0.095, spineGroove: 0.20 },
      { y: 0.50, rx: 0.135, rz: 0.105 },
    ], 14),
    voidMat,
  );
  rig.spine.add(spineVoid);
  addVertebraeColumn(rig.spine, 7, 0.04, 0.075, -0.095, 1.35, brassMat);

  // Monumental hollowed marble pectoral wings & dorsal backplate framing the amber Memory Core
  const dorsalPlate = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.145, rz: 0.085, zOff: -0.04 },
      { y: 0.24, rx: 0.22, rz: 0.105, zOff: -0.05, spineGroove: 0.16 },
      { y: 0.45, rx: 0.18, rz: 0.09, zOff: -0.03 },
    ], 16),
    marbleMat,
  );
  rig.chest.add(dorsalPlate);

  for (const sx of [-1, 1]) {
    const breast = new THREE.Mesh(
      makeSculptedTorso([
        { y: -0.02, rx: 0.115, rz: 0.12 },
        { y: 0.24, rx: 0.145, rz: 0.15, zOff: 0.025 },
        { y: 0.46, rx: 0.115, rz: 0.11 },
      ], 14),
      marbleMat,
    );
    breast.position.set(sx * 0.20, 0.0, 0);
    rig.chest.add(breast);
  }

  const memoryCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.155, 1), coreGlowMat);
  memoryCore.position.set(0, 0.24, 0.07);
  memoryCore.userData.animMode = 'pulse';
  rig.chest.add(memoryCore);
  rig.extras.push(memoryCore);

  // Orbiting chest & crown astrolabe rings
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.022, 8, 28), brassMat);
  ringA.position.y = 0.24;
  ringA.rotation.x = 0.55;
  ringA.userData.animMode = 'spin_y';
  rig.chest.add(ringA);
  rig.extras.push(ringA);

  const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.50, 0.018, 8, 24), brassMat);
  ringB.position.y = 0.24;
  ringB.rotation.y = 0.72;
  ringB.userData.animMode = 'spin_z';
  rig.chest.add(ringB);
  rig.extras.push(ringB);

  // Secondary lower articulated void-cable arms seated in brass flank sockets outside marble wings
  for (const side of [-1, 1]) {
    const subArm = new THREE.Group();
    subArm.position.set(side * 0.34, -0.04, 0.02);
    const subSocket = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 10), brassMat);
    subArm.add(subSocket);
    addSculptedLimb(subArm, 0.040, 0.036, 0.026, 0.58, voidMat, brassMat, 0.35, 10);
    const subHand = makeArticulatedHand(voidMat, brassMat, {
      fingers: 3,
      palmW: 0.05,
      palmL: 0.065,
      fingerLen: 0.11,
      clawLen: 0.18,
      thumb: true,
      curl: 0.35,
      side,
    });
    subHand.position.y = -0.58;
    subArm.add(subHand);
    subArm.userData.animMode = 'tendril';
    rig.chest.add(subArm);
    rig.extras.push(subArm);
  }

  // Faceless Carrara marble sovereign skull bisected by golden crack + crown astrolabe
  addSculptedLimb(rig.neck, 0.072, 0.080, 0.064, 0.20, marbleMat, brassMat, 0.45, 12).position.y = 0.16;
  const monolithHead = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.15,
      height: 0.26,
      depth: 0.165,
      browFlare: 0.028,
      cheekFlare: 0.024,
      eyeDepth: 0.040,
      eyeSpread: 0.40,
      eyeY: 0.18,
      jawWidth: 0.76,
      asymmetricWarp: 0.01,
    }),
    marbleMat,
  );
  monolithHead.position.y = 0.18;
  rig.head.add(monolithHead);

  const headSeam = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.18, rx: 0.009, rz: 0.018 },
      { y: 0.0, rx: 0.016, rz: 0.026 },
      { y: 0.20, rx: 0.008, rz: 0.018 },
    ], 10),
    coreGlowMat,
  );
  headSeam.position.set(0, 0.18, 0.145);
  rig.head.add(headSeam);

  const crownHalo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.016, 8, 24), brassMat);
  crownHalo.position.y = 0.34;
  crownHalo.userData.animMode = 'spin_y';
  rig.head.add(crownHalo);
  rig.extras.push(crownHalo);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.098, 0.088, 0.070, 0.74, marbleMat, brassMat, 0.34, 12);
    addSculptedLimb(shin, 0.070, 0.064, 0.046, 0.74, voidMat, brassMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(brassMat, marbleMat, {
        width: 0.135,
        length: 0.28,
        height: 0.062,
        toes: 3,
        clawLen: 0.06,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), marbleMat);
    arm.add(sh);
    addSculptedLimb(arm, 0.076, 0.068, 0.052, 0.54, marbleMat, brassMat, 0.34, 12);
    addSculptedLimb(fore, 0.052, 0.046, 0.032, 0.56, voidMat, brassMat, 0.35, 12);
    hand.add(
      makeArticulatedHand(marbleMat, brassMat, {
        fingers: 4,
        palmW: 0.088,
        palmL: 0.11,
        fingerLen: 0.16,
        clawLen: 0.22,
        thumb: true,
        curl: 0.34,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildArchitectSentinel(): EntityRig {
  // L30 Sentinel — 2.10m floating marble-and-brass ward guarding outer memory relics
  const rig = createEmptyRig('architect_sentinel', 0.98);
  rig.spine.position.y = 0.10;
  rig.chest.position.y = 0.36;
  rig.neck.position.y = 0.32;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.13, 0, 0);
  rig.legR.position.set(0.13, 0, 0);
  rig.shinL.position.set(0, -0.49, 0);
  rig.shinR.position.set(0, -0.49, 0);
  rig.footL.position.set(0, -0.49, 0);
  rig.footR.position.set(0, -0.49, 0);
  rig.armL.position.set(-0.27, 0.26, 0);
  rig.armR.position.set(0.27, 0.26, 0);
  rig.forearmL.position.set(0, -0.36, 0);
  rig.forearmR.position.set(0, -0.36, 0);
  rig.handL.position.set(0, -0.38, 0);
  rig.handR.position.set(0, -0.38, 0);

  const marbleMat = getCreatureMaterial('carrara_marble');
  const voidMat = getCreatureMaterial('void_slate');
  const brassMat = getCreatureMaterial('astrolabe_brass');
  const amber = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.9,
    roughness: 0.15,
  });

  const hips = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.09, rx: 0.105, rz: 0.088 },
      { y: 0.02, rx: 0.125, rz: 0.102 },
      { y: 0.12, rx: 0.105, rz: 0.086 },
    ], 12),
    voidMat,
  );
  rig.pelvis.add(hips);

  const waist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.100, rz: 0.082 },
      { y: 0.18, rx: 0.105, rz: 0.085, spineGroove: 0.18 },
      { y: 0.34, rx: 0.112, rz: 0.088 },
    ], 12),
    voidMat,
  );
  rig.spine.add(waist);

  addSculptedLimb(rig.neck, 0.056, 0.066, 0.052, 0.16, marbleMat, brassMat, 0.45, 10).position.y = 0.13;

  const chestPlate = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.165, rz: 0.125 },
      { y: 0.18, rx: 0.235, rz: 0.17, spineGroove: 0.18 },
      { y: 0.34, rx: 0.20, rz: 0.15 },
    ], 14),
    marbleMat,
  );
  rig.chest.add(chestPlate);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.015, 8, 22), brassMat);
  ring.position.y = 0.20;
  ring.userData.animMode = 'spin_y';
  rig.chest.add(ring);
  rig.extras.push(ring);

  const helm = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.135,
      height: 0.21,
      depth: 0.145,
      browFlare: 0.024,
      cheekFlare: 0.020,
      eyeDepth: 0.038,
      eyeSpread: 0.40,
      eyeY: 0.17,
      jawWidth: 0.72,
      asymmetricWarp: 0.015,
    }),
    marbleMat,
  );
  helm.position.y = 0.09;
  rig.head.add(helm);

  const visor = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.008, rz: 0.016 },
      { y: 0.0, rx: 0.016, rz: 0.024 },
      { y: 0.11, rx: 0.008, rz: 0.016 },
    ], 10),
    amber,
  );
  visor.position.set(0, 0.08, 0.13);
  rig.head.add(visor);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.062, 0.054, 0.042, 0.49, marbleMat, brassMat, 0.34, 10);
    addSculptedLimb(shin, 0.042, 0.036, 0.024, 0.49, voidMat, brassMat, 0.35, 10);
    foot.add(
      makeArticulatedFoot(voidMat, brassMat, {
        width: 0.09,
        length: 0.20,
        height: 0.044,
        toes: 3,
        clawLen: 0.07,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.050, 0.044, 0.034, 0.36, marbleMat, brassMat, 0.34, 10);
    addSculptedLimb(fore, 0.034, 0.028, 0.020, 0.38, voidMat, brassMat, 0.35, 10);
    hand.add(
      makeArticulatedHand(marbleMat, brassMat, {
        fingers: 3,
        palmW: 0.058,
        palmL: 0.074,
        fingerLen: 0.11,
        clawLen: 0.16,
        thumb: true,
        curl: 0.32,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildEndgameEntity(kind: EntityKind): EntityRig | null {
  switch (kind) {
    case 'basalt_hierophant':
      return buildBasaltHierophant();
    case 'specimen_27':
      return buildSpecimen27();
    case 'nave_warden':
      return buildNaveWarden();
    case 'architect_zero':
      return buildArchitectZero();
    case 'architect_sentinel':
      return buildArchitectSentinel();
    default:
      return null;
  }
}
