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

export function buildFilamentStrider(): EntityRig {
  // L00 — 2.65m necrotic fibrous cable colony with sculpted skull, vertebrae, exposed ribs & hanging copper filaments
  const rig = createEmptyRig('filament_strider', 1.24);
  rig.spine.position.y = 0.14;
  rig.chest.position.y = 0.46;
  rig.neck.position.y = 0.36;
  rig.head.position.y = 0.18;
  rig.jaw.position.set(0, -0.08, 0.04);

  rig.legL.position.set(-0.14, 0, 0);
  rig.legR.position.set(0.14, 0, 0);
  rig.shinL.position.set(0, -0.62, 0.04);
  rig.shinR.position.set(0, -0.62, 0.04);
  rig.footL.position.set(0, -0.62, -0.02);
  rig.footR.position.set(0, -0.62, -0.02);

  rig.armL.position.set(-0.28, 0.30, 0.02);
  rig.armR.position.set(0.28, 0.30, 0.02);
  rig.armL.rotation.z = 0.12;
  rig.armR.rotation.z = -0.12;
  rig.forearmL.position.set(0, -0.52, 0);
  rig.forearmR.position.set(0, -0.52, 0);
  rig.handL.position.set(0, -0.58, 0);
  rig.handR.position.set(0, -0.58, 0);

  const cableMat = getCreatureMaterial('necrotic_cable');
  const copperMat = getCreatureMaterial('oxidized_copper');
  const boneMat = getCreatureMaterial('calcified_bone');
  const voidMat = new THREE.MeshStandardMaterial({ color: 0x070606, roughness: 0.92, metalness: 0.05 });

  // Dark necrotic pelvic girdle with lateral iliac bone ridges (cohesive silhouette)
  const pelvisShell = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.08, rx: 0.13, rz: 0.10, zOff: -0.01 },
      { y: 0.02, rx: 0.16, rz: 0.115, zOff: 0 },
      { y: 0.13, rx: 0.11, rz: 0.085, zOff: 0.01 },
    ], 16),
    cableMat,
  );
  rig.pelvis.add(pelvisShell);
  for (const sx of [-1, 1]) {
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 6, 10, Math.PI * 0.75), boneMat);
    crest.position.set(sx * 0.11, 0.03, 0.01);
    crest.rotation.set(Math.PI * 0.45, sx * 0.4, sx * 0.2);
    rig.pelvis.add(crest);
  }

  const spineTorso = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.08, rz: 0.068 },
      { y: 0.18, rx: 0.068, rz: 0.06, spineGroove: 0.2 },
      { y: 0.36, rx: 0.092, rz: 0.075, zOff: 0.015 },
      { y: 0.48, rx: 0.12, rz: 0.095, zOff: 0.02 },
    ], 18),
    cableMat,
  );
  rig.spine.add(spineTorso);
  addVertebraeColumn(rig.spine, 7, 0.04, 0.065, -0.065, 1.0, boneMat);

  // Braided vascular copper/fibrous conduits wrapping waist
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const cord = new THREE.Mesh(
      makeSculptedTorso([
        { y: 0.02, rx: 0.018, rz: 0.018, zOff: 0 },
        { y: 0.24, rx: 0.022, rz: 0.022, zOff: 0.01 },
        { y: 0.46, rx: 0.016, rz: 0.016, zOff: 0 },
      ], 8),
      i % 2 === 0 ? cableMat : copperMat,
    );
    cord.position.set(Math.cos(a) * 0.068, 0, Math.sin(a) * 0.056);
    rig.spine.add(cord);
  }

  // Sculpted ribcage core + splayed calcified rib arcs & wide copper collar
  const ribCore = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.12, rz: 0.09 },
      { y: 0.14, rx: 0.19, rz: 0.135, zOff: 0.02, spineGroove: 0.22 },
      { y: 0.28, rx: 0.25, rz: 0.145, zOff: 0.025, spineGroove: 0.2 },
      { y: 0.36, rx: 0.15, rz: 0.10, zOff: 0.01 },
    ], 20),
    cableMat,
  );
  rig.chest.add(ribCore);
  addVertebraeColumn(rig.chest, 6, 0.02, 0.062, -0.12, 1.15, boneMat);

  for (let r = 0; r < 5; r++) {
    const ry = 0.04 + r * 0.066;
    const rad = 0.125 + Math.sin((r / 4) * Math.PI) * 0.078;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.016, 7, 16, Math.PI * 1.48), r % 2 === 0 ? boneMat : cableMat);
    rib.position.set(0, ry, 0.01);
    rib.rotation.x = Math.PI * 0.52;
    rib.rotation.z = -Math.PI * 0.24;
    rig.chest.add(rib);
  }
  const clavicle = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.025, 8, 14, Math.PI), copperMat);
  clavicle.position.set(0, 0.31, 0.015);
  clavicle.rotation.x = 0.36;
  rig.chest.add(clavicle);

  // Scapular hanging copper/cable filaments swaying organically
  for (let t = 0; t < 5; t++) {
    const tLen = 0.56 + (t % 2) * 0.22;
    const tendrilGeo = makeSculptedTorso([
      { y: 0, rx: 0.015, rz: 0.015 },
      { y: -tLen * 0.5, rx: 0.011, rz: 0.011, zOff: -0.02 },
      { y: -tLen, rx: 0.004, rz: 0.004, zOff: -0.03 },
    ], 7);
    const tendril = new THREE.Mesh(tendrilGeo, t % 2 === 1 ? copperMat : cableMat);
    tendril.position.set(-0.14 + t * 0.07, 0.22, -0.11);
    tendril.userData.animMode = 'tendril';
    rig.chest.add(tendril);
    rig.extras.push(tendril);
  }

  // Sculpted neck + asymmetric cranium with recessed orbits, blind sunken lenses, vertical slit cavity & needles
  addSculptedLimb(rig.neck, 0.052, 0.058, 0.044, 0.22, cableMat, copperMat, 0.45, 12).position.y = 0.21;
  const craniumGeo = makeSculptedSkull({
    width: 0.135,
    height: 0.23,
    depth: 0.155,
    browFlare: 0.026,
    cheekFlare: 0.022,
    eyeDepth: 0.042,
    eyeSpread: 0.44,
    eyeY: 0.18,
    jawWidth: 0.54,
    asymmetricWarp: 0.06,
  });
  const skull = new THREE.Mesh(craniumGeo, cableMat);
  skull.position.y = 0.09;
  rig.head.add(skull);

  // Sunken blind optical/sensory sockets nested inside cranium orbits
  for (const sx of [-0.054, 0.054]) {
    const pit = makeEyeOrb(0.021, 0x453222, 0x3b1f0d, 0.26, true);
    pit.position.set(sx, 0.13, 0.106);
    rig.head.add(pit);
  }

  // Vertical bone resonator faceplate + carved acoustic slit & interlocking needle fangs
  const maskGeo = makeSculptedTorso([
    { y: -0.14, rx: 0.046, rz: 0.028 },
    { y: 0.0, rx: 0.076, rz: 0.042, zOff: 0.012 },
    { y: 0.13, rx: 0.066, rz: 0.036, zOff: 0.005 },
  ], 14);
  const facePlate = new THREE.Mesh(maskGeo, boneMat);
  facePlate.position.set(0, 0.065, 0.088);
  rig.head.add(facePlate);

  const slitMesh = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.11, rx: 0.007, rz: 0.018 },
      { y: 0.0, rx: 0.019, rz: 0.028 },
      { y: 0.11, rx: 0.006, rz: 0.018 },
    ], 10),
    voidMat,
  );
  slitMesh.position.set(0, 0.065, 0.122);
  rig.head.add(slitMesh);

  for (let f = -3; f <= 3; f++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.0085, 0.04, 6), boneMat);
    tooth.position.set(f % 2 === 0 ? -0.022 : 0.022, 0.065 + f * 0.029, 0.132);
    tooth.rotation.z = f % 2 === 0 ? -Math.PI * 0.45 : Math.PI * 0.45;
    rig.head.add(tooth);
  }
  addJawTeethRow(rig.jaw, 5, boneMat, 0.035, 0.02, 0.095, 0.028, false);

  // Reverse-knee legs ending cleanly in 3-toed grounded feet (0.62 + 0.62 = 1.24 pelvis height -> y = 0!)
  for (const [leg, shin, foot, side] of [
    [rig.legL, rig.shinL, rig.footL, -1],
    [rig.legR, rig.shinR, rig.footR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(leg, 0.064, 0.056, 0.040, 0.62, cableMat, copperMat, 0.34, 12);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), copperMat);
    knee.position.set(0, -0.62, 0.03);
    leg.add(knee);
    addSculptedLimb(shin, 0.042, 0.038, 0.028, 0.62, cableMat, boneMat, 0.3, 12);
    foot.add(
      makeArticulatedFoot(cableMat, boneMat, {
        width: 0.105,
        length: 0.24,
        height: 0.052,
        toes: 3,
        clawLen: 0.09,
        webbed: false,
      }),
    );
    foot.rotation.y = side * 0.06;
  }

  // Long fibrous arms with articulated 4-fingered + opposable-thumb hooked hands
  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.058, 0.048, 0.036, 0.52, cableMat, copperMat, 0.32, 12);
    addSculptedLimb(fore, 0.038, 0.035, 0.024, 0.58, cableMat, copperMat, 0.35, 12);
    hand.add(
      makeArticulatedHand(cableMat, boneMat, {
        fingers: 4,
        palmW: 0.072,
        palmL: 0.09,
        fingerLen: 0.145,
        clawLen: 0.12,
        thumb: true,
        curl: 0.34,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildPipeMaw(): EntityRig {
  // L02 — Quadrupedal 1.18m blind amphibious tunnel predator, sculpted hide, osteoderms, rudder tail & webbed claws
  const rig = createEmptyRig('pipe_maw', 0.60);
  rig.spine.position.set(0, 0.02, 0.18);
  rig.chest.position.set(0, 0.06, 0.34);
  rig.neck.position.set(0, 0.05, 0.24);
  rig.head.position.set(0, 0.04, 0.14);
  rig.jaw.position.set(0, -0.05, 0.06);

  rig.legL.position.set(-0.20, 0.02, -0.24);
  rig.legR.position.set(0.20, 0.02, -0.24);
  rig.shinL.position.set(0, -0.30, -0.04);
  rig.shinR.position.set(0, -0.30, -0.04);
  rig.footL.position.set(0, -0.30, 0);
  rig.footR.position.set(0, -0.30, 0);

  rig.armL.position.set(-0.23, -0.03, 0.14);
  rig.armR.position.set(0.23, -0.03, 0.14);
  rig.forearmL.position.set(0, -0.32, 0);
  rig.forearmR.position.set(0, -0.32, 0);
  rig.handL.position.set(0, -0.31, 0);
  rig.handR.position.set(0, -0.31, 0);

  const hideMat = getCreatureMaterial('wet_sump_hide');
  const osteoMat = getCreatureMaterial('oxidized_copper');
  const toothMat = getCreatureMaterial('calcified_bone');

  // Sculpted wet pelvic abdomen & barrel thorax
  const abdomen = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.05, rx: 0.15, rz: 0.24, zOff: -0.08 },
      { y: 0.04, rx: 0.19, rz: 0.32, zOff: -0.04, spineGroove: 0.2 },
      { y: 0.12, rx: 0.16, rz: 0.22, zOff: 0.04 },
    ], 18),
    hideMat,
  );
  rig.pelvis.add(abdomen);

  const ribBarrel = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.14, rx: 0.18, rz: 0.22 },
      { y: 0.02, rx: 0.25, rz: 0.36, spineGroove: 0.22 },
      { y: 0.18, rx: 0.22, rz: 0.28, zOff: 0.04 },
    ], 20),
    hideMat,
  );
  rig.chest.add(ribBarrel);
  addVertebraeColumn(rig.spine, 5, 0.14, 0.0, -0.18, 1.35, osteoMat);

  for (let s = 0; s < 5; s++) {
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(0.052 - s * 0.005, 0.14, 6), osteoMat);
    ridge.position.set(0, 0.18 - s * 0.015, 0.20 - s * 0.15);
    ridge.rotation.x = -0.38;
    rig.spine.add(ridge);
  }

  // Sculpted sinuous swimming rudder tail (lofted, zero BoxGeometry)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.04, -0.32);
  const tailGeo = makeSculptedTorso([
    { y: 0, rx: 0.085, rz: 0.085, zOff: 0 },
    { y: 0.01, rx: 0.055, rz: 0.11, zOff: -0.26 },
    { y: 0.02, rx: 0.032, rz: 0.13, zOff: -0.52 },
    { y: 0.01, rx: 0.012, rz: 0.06, zOff: -0.74 },
  ], 12);
  tailGeo.rotateX(Math.PI * 0.02);
  const tailMesh = new THREE.Mesh(tailGeo, hideMat);
  tailPivot.add(tailMesh);
  tailPivot.userData.animMode = 'pendulum';
  rig.pelvis.add(tailPivot);
  rig.extras.push(tailPivot);

  // Blind scarred skull with recessed acoustic sensory pits & sculpted snout/jaw
  addSculptedLimb(rig.neck, 0.11, 0.12, 0.095, 0.20, hideMat, undefined, 0.4, 12).position.set(0, 0.08, 0.04);
  const skull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.165,
      height: 0.13,
      depth: 0.26,
      browFlare: 0.028,
      cheekFlare: 0.024,
      eyeDepth: 0.044,
      eyeSpread: 0.48,
      eyeY: 0.22,
      jawWidth: 0.72,
      snoutLen: 0.42,
      asymmetricWarp: 0.03,
    }),
    hideMat,
  );
  skull.position.set(0, 0.02, 0.06);
  rig.head.add(skull);

  for (const sx of [-0.085, 0.085]) {
    const scar = new THREE.Mesh(
      makeSculptedTorso([
        { y: -0.015, rx: 0.012, rz: 0.012 },
        { y: 0, rx: 0.022, rz: 0.052 },
        { y: 0.015, rx: 0.010, rz: 0.010 },
      ], 8),
      osteoMat,
    );
    scar.position.set(sx, 0.055, 0.14);
    scar.rotation.z = sx < 0 ? 0.35 : -0.35;
    rig.head.add(scar);
  }

  const lowerJaw = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.085, rz: 0.15, zOff: 0.14 },
      { y: 0.025, rx: 0.072, rz: 0.13, zOff: 0.15 },
    ], 14),
    hideMat,
  );
  rig.jaw.add(lowerJaw);
  addJawTeethRow(rig.jaw, 7, toothMat, 0.068, 0.038, 0.25, 0.052, false);
  addJawTeethRow(rig.head, 7, toothMat, 0.072, -0.02, 0.26, 0.048, true);

  // Muscular webbed quadrupedal legs & forelimbs rooted at y = 0
  for (const [lim, dist, end, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
    [rig.legL, rig.shinL, rig.footL, -1],
    [rig.legR, rig.shinR, rig.footR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(lim, 0.082, 0.076, 0.054, 0.32, hideMat, hideMat, 0.34, 12);
    addSculptedLimb(dist, 0.052, 0.048, 0.038, 0.31, hideMat, osteoMat, 0.36, 12);
    end.add(
      makeArticulatedFoot(hideMat, toothMat, {
        width: 0.13,
        length: 0.22,
        height: 0.046,
        toes: 4,
        clawLen: 0.085,
        webbed: true,
      }),
    );
    end.rotation.y = side * 0.08;
  }

  return finalizeRigShadows(rig);
}

export function buildDeckJackal(): EntityRig {
  // L04 — 1.48m hunched asphalt concrete predator with sculpted muzzle, pinned ears & glowing tapetum eyes
  const rig = createEmptyRig('deck_jackal', 0.66);
  rig.spine.position.set(0, 0.06, 0.12);
  rig.chest.position.set(0, 0.16, 0.24);
  rig.neck.position.set(0, 0.14, 0.20);
  rig.head.position.set(0, 0.06, 0.14);
  rig.jaw.position.set(0, -0.04, 0.06);

  rig.legL.position.set(-0.17, 0.02, -0.18);
  rig.legR.position.set(0.17, 0.02, -0.18);
  rig.shinL.position.set(0, -0.34, -0.05);
  rig.shinR.position.set(0, -0.34, -0.05);
  rig.footL.position.set(0, -0.34, 0);
  rig.footR.position.set(0, -0.34, 0);

  rig.armL.position.set(-0.24, 0.04, 0.12);
  rig.armR.position.set(0.24, 0.04, 0.12);
  rig.forearmL.position.set(0, -0.38, 0);
  rig.forearmR.position.set(0, -0.38, 0);
  rig.handL.position.set(0, -0.35, 0);
  rig.handR.position.set(0, -0.35, 0);

  const hideMat = getCreatureMaterial('asphalt_keratin');
  const boneMat = getCreatureMaterial('calcified_bone');

  const waist = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.08, rx: 0.13, rz: 0.19, zOff: -0.04 },
      { y: 0.04, rx: 0.155, rz: 0.23, spineGroove: 0.22 },
      { y: 0.14, rx: 0.145, rz: 0.20, zOff: 0.06 },
    ], 16),
    hideMat,
  );
  rig.pelvis.add(waist);

  const lumbarBridge = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.135, rz: 0.17, zOff: -0.06 },
      { y: 0.08, rx: 0.15, rz: 0.19, zOff: 0.08, spineGroove: 0.22 },
      { y: 0.18, rx: 0.17, rz: 0.20, zOff: 0.18 },
    ], 16),
    hideMat,
  );
  rig.spine.add(lumbarBridge);

  const hunchShoulder = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.17, rz: 0.21, zOff: -0.04 },
      { y: 0.08, rx: 0.26, rz: 0.29, zOff: 0.02, spineGroove: 0.25 },
      { y: 0.22, rx: 0.21, rz: 0.22, zOff: 0.05 },
    ], 18),
    hideMat,
  );
  rig.chest.add(hunchShoulder);
  addVertebraeColumn(rig.spine, 6, 0.02, 0.045, -0.04, 0.95, boneMat);

  addSculptedLimb(rig.neck, 0.09, 0.095, 0.078, 0.20, hideMat, undefined, 0.4, 10).position.set(0, 0.08, 0.04);

  const skull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.145,
      height: 0.135,
      depth: 0.22,
      browFlare: 0.028,
      cheekFlare: 0.024,
      eyeDepth: 0.042,
      eyeSpread: 0.45,
      eyeY: 0.16,
      jawWidth: 0.65,
      snoutLen: 0.45,
      asymmetricWarp: 0.03,
    }),
    hideMat,
  );
  skull.position.z = 0.04;
  rig.head.add(skull);

  for (const sx of [-0.065, 0.065]) {
    const eye = makeEyeOrb(0.024, 0xf0be54, 0xc28a24, 0.72, true);
    eye.position.set(sx, 0.028, 0.17);
    rig.head.add(eye);

    const ear = new THREE.Mesh(
      makeSculptedLimb(0.038, 0.03, 0.008, 0.16, 0.28, 8),
      hideMat,
    );
    ear.position.set(sx * 1.45, 0.09, -0.02);
    ear.rotation.set(-0.95, 0, sx < 0 ? 0.35 : -0.35);
    rig.head.add(ear);
  }

  addJawTeethRow(rig.jaw, 5, boneMat, 0.054, 0.015, 0.21, 0.042, false);
  addJawTeethRow(rig.head, 5, boneMat, 0.056, -0.02, 0.22, 0.042, true);

  const tailStub = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0, rx: 0.04, rz: 0.04 },
      { y: 0.16, rx: 0.026, rz: 0.026, zOff: -0.04 },
      { y: 0.28, rx: 0.008, rz: 0.008, zOff: -0.08 },
    ], 8),
    hideMat,
  );
  tailStub.position.set(0, 0.06, -0.22);
  tailStub.rotation.x = -1.1;
  tailStub.userData.animMode = 'pendulum';
  rig.pelvis.add(tailStub);
  rig.extras.push(tailStub);

  for (const [lim, dist, end, lenA, lenB, side] of [
    [rig.armL, rig.forearmL, rig.handL, 0.38, 0.35, -1],
    [rig.armR, rig.forearmR, rig.handR, 0.38, 0.35, 1],
    [rig.legL, rig.shinL, rig.footL, 0.34, 0.34, -1],
    [rig.legR, rig.shinR, rig.footR, 0.34, 0.34, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number, number, number]>) {
    addSculptedLimb(lim, 0.072, 0.068, 0.046, lenA, hideMat, hideMat, 0.34, 12);
    addSculptedLimb(dist, 0.046, 0.042, 0.032, lenB, hideMat, hideMat, 0.36, 12);
    end.add(
      makeArticulatedFoot(hideMat, boneMat, {
        width: 0.10,
        length: 0.20,
        height: 0.044,
        toes: 4,
        clawLen: 0.105,
      }),
    );
    end.rotation.y = side * 0.05;
  }

  return finalizeRigShadows(rig);
}

export function buildShowroomMannequin(): EntityRig {
  // L05 — 1.94m cracked porcelain & charcoal blazer display mannequin with sculpted brass joints
  const rig = createEmptyRig('showroom_mannequin', 0.94);
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.30;
  rig.neck.position.y = 0.30;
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
  rig.handL.position.set(0, -0.32, 0);
  rig.handR.position.set(0, -0.32, 0);

  const skinMat = getCreatureMaterial('porcelain_cracked');
  const suitMat = getCreatureMaterial('wool_charcoal');
  const brassMat = getCreatureMaterial('brass_joint');
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xd4ccbc, roughness: 0.72 });

  const hips = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.08, rx: 0.16, rz: 0.11 },
      { y: 0.02, rx: 0.175, rz: 0.12 },
      { y: 0.10, rx: 0.15, rz: 0.105 },
    ], 18),
    suitMat,
  );
  rig.pelvis.add(hips);

  const blazerWaist = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.15, rz: 0.105 },
      { y: 0.15, rx: 0.165, rz: 0.115, spineGroove: 0.12 },
      { y: 0.32, rx: 0.195, rz: 0.13, spineGroove: 0.14 },
    ], 18),
    suitMat,
  );
  rig.spine.add(blazerWaist);

  const blazerChest = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.19, rz: 0.125 },
      { y: 0.14, rx: 0.24, rz: 0.145, zOff: 0.01, spineGroove: 0.15 },
      { y: 0.28, rx: 0.22, rz: 0.13, zOff: 0.005 },
      { y: 0.32, rx: 0.12, rz: 0.09 },
    ], 20),
    suitMat,
  );
  rig.chest.add(blazerChest);

  const shirtV = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.10, rx: 0.018, rz: 0.02 },
      { y: 0.04, rx: 0.068, rz: 0.032 },
      { y: 0.12, rx: 0.082, rz: 0.035 },
    ], 12),
    shirtMat,
  );
  shirtV.position.set(0, 0.19, 0.118);
  rig.chest.add(shirtV);

  const rivetTag = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.015, 10), brassMat);
  rivetTag.rotation.x = Math.PI / 2;
  rivetTag.position.set(0.08, 0.24, -0.135);
  rig.chest.add(rivetTag);

  // Exposed wooden-brass neck ball joint + blank cracked fiberglass skull with recessed shadow sockets & nasal bridge
  const neckBall = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), brassMat);
  neckBall.position.y = 0.03;
  rig.neck.add(neckBall);
  addSculptedLimb(rig.neck, 0.052, 0.054, 0.048, 0.14, skinMat, undefined, 0.5, 12).position.y = 0.14;

  const head = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.13,
      height: 0.185,
      depth: 0.145,
      browFlare: 0.018,
      cheekFlare: 0.016,
      eyeDepth: 0.032,
      eyeSpread: 0.40,
      eyeY: 0.14,
      jawWidth: 0.68,
      asymmetricWarp: 0.015,
    }),
    skinMat,
  );
  head.position.y = 0.065;
  rig.head.add(head);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.072, 6), skinMat);
  nose.rotation.x = Math.PI * 0.44;
  nose.position.set(0, 0.05, 0.142);
  rig.head.add(nose);

  for (const [leg, shin, foot] of [
    [rig.legL, rig.shinL, rig.footL],
    [rig.legR, rig.shinR, rig.footR],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group]>) {
    addSculptedLimb(leg, 0.082, 0.074, 0.058, 0.47, suitMat, brassMat, 0.35, 12);
    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), brassMat);
    kneeJoint.position.y = -0.47;
    leg.add(kneeJoint);
    addSculptedLimb(shin, 0.056, 0.054, 0.038, 0.47, skinMat, brassMat, 0.34, 12);
    foot.add(
      makeArticulatedFoot(skinMat, brassMat, {
        width: 0.088,
        length: 0.21,
        height: 0.042,
        toes: 3,
        clawLen: 0,
      }),
    );
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.060, 0.056, 0.046, 0.35, suitMat, brassMat, 0.35, 12);
    addSculptedLimb(fore, 0.042, 0.039, 0.029, 0.32, skinMat, brassMat, 0.36, 12);
    const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), brassMat);
    wristBall.position.y = -0.32;
    fore.add(wristBall);
    hand.add(
      makeArticulatedHand(skinMat, brassMat, {
        fingers: 4,
        palmW: 0.056,
        palmL: 0.072,
        fingerLen: 0.082,
        clawLen: 0,
        thumb: true,
        curl: 0.22,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

export function buildChlorineLeech(): EntityRig {
  // L07 — 1.68m bloated translucent amphibious waterpark drifter with sculpted lamprey maw, fins & webbed limbs
  const rig = createEmptyRig('chlorine_leech', 0.80);
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.28;
  rig.neck.position.y = 0.24;
  rig.head.position.y = 0.10;
  rig.legL.position.set(-0.14, 0, 0);
  rig.legR.position.set(0.14, 0, 0);
  rig.shinL.position.set(0, -0.40, 0);
  rig.shinR.position.set(0, -0.40, 0);
  rig.footL.position.set(0, -0.40, 0);
  rig.footR.position.set(0, -0.40, 0);
  rig.armL.position.set(-0.28, 0.22, 0.04);
  rig.armR.position.set(0.28, 0.22, 0.04);
  rig.forearmL.position.set(0, -0.34, 0);
  rig.forearmR.position.set(0, -0.34, 0);
  rig.handL.position.set(0, -0.35, 0);
  rig.handR.position.set(0, -0.35, 0);

  const skinMat = getCreatureMaterial('chlorine_mucous');
  const trunksMat = getCreatureMaterial('neon_trunks');
  const mawDark = new THREE.MeshBasicMaterial({ color: 0x2a0c12 });
  const fangMat = getCreatureMaterial('calcified_bone');

  const shorts = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.14, rx: 0.25, rz: 0.22 },
      { y: 0.0, rx: 0.24, rz: 0.21 },
      { y: 0.13, rx: 0.21, rz: 0.185 },
    ], 18),
    trunksMat,
  );
  rig.pelvis.add(shorts);

  const bloatedTorso = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.21, rz: 0.185 },
      { y: 0.12, rx: 0.30, rz: 0.27, zOff: 0.025, spineGroove: 0.16 },
      { y: 0.26, rx: 0.27, rz: 0.23, zOff: 0.015 },
      { y: 0.34, rx: 0.14, rz: 0.12 },
    ], 20),
    skinMat,
  );
  rig.chest.add(bloatedTorso);

  // Snapped whistle lanyard around chest
  const whistle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 10), trunksMat);
  whistle.rotation.z = Math.PI * 0.4;
  whistle.position.set(0.06, 0.18, 0.26);
  rig.chest.add(whistle);

  // Translucent dorsal fin spine blades
  for (let f = 0; f < 5; f++) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.19, 5), skinMat);
    fin.position.set(0, 0.26 - f * 0.085, -0.22);
    fin.rotation.x = -0.65;
    rig.chest.add(fin);
  }

  addSculptedLimb(rig.neck, 0.10, 0.11, 0.095, 0.14, skinMat, undefined, 0.45, 12).position.y = 0.12;
  const head = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.175,
      height: 0.175,
      depth: 0.195,
      browFlare: 0.024,
      cheekFlare: 0.028,
      eyeDepth: 0.036,
      eyeSpread: 0.44,
      eyeY: 0.22,
      jawWidth: 0.85,
      asymmetricWarp: 0.04,
    }),
    skinMat,
  );
  head.position.y = 0.04;
  rig.head.add(head);

  for (const sx of [-0.078, 0.078]) {
    const eye = makeEyeOrb(0.032, 0x9ab8bf, 0x1e4d57, 0.25, false);
    eye.position.set(sx, 0.065, 0.155);
    rig.head.add(eye);
  }

  // Lamprey circular maw & radial tooth hooks
  const mouthRim = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.024, 10, 16), skinMat);
  mouthRim.position.set(0, -0.05, 0.185);
  rig.head.add(mouthRim);
  const gullet = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.03, 0.05, 12), mawDark);
  gullet.rotation.x = Math.PI / 2;
  gullet.position.set(0, -0.05, 0.165);
  rig.head.add(gullet);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const hook = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.028, 5), fangMat);
    hook.position.set(Math.cos(a) * 0.048, -0.05 + Math.sin(a) * 0.048, 0.202);
    hook.rotation.x = -Math.PI * 0.35;
    rig.head.add(hook);
  }

  for (const [leg, shin, foot, side] of [
    [rig.legL, rig.shinL, rig.footL, -1],
    [rig.legR, rig.shinR, rig.footR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(leg, 0.082, 0.076, 0.058, 0.40, skinMat, skinMat, 0.34, 12);
    addSculptedLimb(shin, 0.058, 0.054, 0.038, 0.40, skinMat, skinMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(skinMat, fangMat, {
        width: 0.135,
        length: 0.24,
        height: 0.044,
        toes: 4,
        clawLen: 0.055,
        webbed: true,
      }),
    );
    endYawSafe(foot, side * 0.12);
  }

  for (const [arm, fore, hand, side] of [
    [rig.armL, rig.forearmL, rig.handL, -1],
    [rig.armR, rig.forearmR, rig.handR, 1],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, number]>) {
    addSculptedLimb(arm, 0.062, 0.054, 0.042, 0.34, skinMat, skinMat, 0.34, 12);
    addSculptedLimb(fore, 0.044, 0.038, 0.028, 0.35, skinMat, skinMat, 0.36, 12);
    hand.add(
      makeArticulatedHand(skinMat, fangMat, {
        fingers: 4,
        palmW: 0.072,
        palmL: 0.082,
        fingerLen: 0.10,
        clawLen: 0.06,
        thumb: true,
        curl: 0.3,
        side,
      }),
    );
  }

  return finalizeRigShadows(rig);
}

function endYawSafe(obj: THREE.Object3D, yaw: number): void {
  obj.rotation.y = yaw;
}

export function buildThirdRailWretch(): EntityRig {
  // L08 — 1.98m charred subway commuter fused with oxidized copper & glowing arc-filament teeth
  const rig = createEmptyRig('third_rail_wretch', 0.94);
  rig.spine.rotation.z = 0.11; // warped electrocution limp
  rig.spine.position.y = 0.08;
  rig.chest.position.y = 0.32;
  rig.neck.position.y = 0.32;
  rig.head.position.y = 0.12;
  rig.legL.position.set(-0.11, 0, 0);
  rig.legR.position.set(0.11, 0, 0);
  rig.shinL.position.set(0, -0.47, 0);
  rig.shinR.position.set(0, -0.47, 0);
  rig.footL.position.set(0, -0.47, 0);
  rig.footR.position.set(0, -0.47, 0);
  rig.armL.position.set(-0.24, 0.25, 0);
  rig.armR.position.set(0.24, 0.25, 0);
  rig.forearmL.position.set(0, -0.35, 0);
  rig.forearmR.position.set(0, -0.35, 0);
  rig.handL.position.set(0, -0.36, 0);
  rig.handR.position.set(0, -0.36, 0);

  const coatMat = getCreatureMaterial('scorched_wool');
  const skinMat = getCreatureMaterial('necrotic_ash');
  const copperMat = getCreatureMaterial('oxidized_copper');
  const arcMat = new THREE.MeshStandardMaterial({
    color: 0x8ef2ff,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  });

  const coatSkirt = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.26, rx: 0.23, rz: 0.17 },
      { y: -0.06, rx: 0.19, rz: 0.14 },
      { y: 0.12, rx: 0.17, rz: 0.125 },
    ], 18),
    coatMat,
  );
  rig.pelvis.add(coatSkirt);

  const spineCoat = new THREE.Mesh(
    makeSculptedTorso([
      { y: 0.0, rx: 0.165, rz: 0.125 },
      { y: 0.18, rx: 0.185, rz: 0.135, spineGroove: 0.16 },
      { y: 0.34, rx: 0.20, rz: 0.14 },
    ], 18),
    coatMat,
  );
  rig.spine.add(spineCoat);

  const chestCoat = new THREE.Mesh(
    makeSculptedTorso([
      { y: -0.02, rx: 0.195, rz: 0.135 },
      { y: 0.15, rx: 0.245, rz: 0.16, spineGroove: 0.18 },
      { y: 0.30, rx: 0.22, rz: 0.14 },
      { y: 0.35, rx: 0.12, rz: 0.09 },
    ], 20),
    coatMat,
  );
  rig.chest.add(chestCoat);

  // Coiled copper power cable wrapped violently around ribs & shoulder
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.024, 8, 18), copperMat);
  coil.rotation.set(Math.PI * 0.45, 0.32, 0);
  coil.position.y = 0.18;
  rig.chest.add(coil);

  addSculptedLimb(rig.neck, 0.056, 0.064, 0.052, 0.14, skinMat, copperMat, 0.45, 12).position.y = 0.13;
  const skull = new THREE.Mesh(
    makeSculptedSkull({
      width: 0.14,
      height: 0.185,
      depth: 0.155,
      browFlare: 0.024,
      cheekFlare: 0.022,
      eyeDepth: 0.042,
      eyeSpread: 0.42,
      eyeY: 0.15,
      jawWidth: 0.68,
      asymmetricWarp: 0.08,
    }),
    skinMat,
  );
  skull.position.y = 0.06;
  rig.head.add(skull);

  // Fused copper patina crust on right cheek & milky optical glass on left orbit
  const crust = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), copperMat);
  crust.scale.set(0.85, 1.1, 0.72);
  crust.position.set(0.068, 0.06, 0.095);
  rig.head.add(crust);

  const glassEye = makeEyeOrb(0.029, 0xbfd4dc, 0x38bdf8, 0.45, false);
  glassEye.position.set(-0.055, 0.08, 0.125);
  rig.head.add(glassEye);

  // Crooked jaw with cyan arcing filament teeth
  addJawTeethRow(rig.jaw, 5, arcMat, 0.048, 0.015, 0.13, 0.034, false);

  for (const [leg, shin, foot, isHeavy] of [
    [rig.legL, rig.shinL, rig.footL, false],
    [rig.legR, rig.shinR, rig.footR, true],
  ] as Array<[THREE.Group, THREE.Group, THREE.Group, boolean]>) {
    addSculptedLimb(leg, 0.080, 0.072, 0.058, 0.47, coatMat, copperMat, 0.34, 12);
    addSculptedLimb(shin, 0.056, 0.052, 0.040, 0.47, isHeavy ? copperMat : coatMat, copperMat, 0.35, 12);
    foot.add(
      makeArticulatedFoot(isHeavy ? copperMat : skinMat, copperMat, {
        width: 0.10,
        length: 0.22,
        height: 0.052,
        toes: 3,
        clawLen: isHeavy ? 0.04 : 0.02,
      }),
    );
  }

  // Left arm normal wool + scorched fingers; right arm fused sculpted copper conductor clamp tongs
  addSculptedLimb(rig.armL, 0.058, 0.054, 0.044, 0.35, coatMat, copperMat, 0.34, 12);
  addSculptedLimb(rig.forearmL, 0.042, 0.038, 0.030, 0.36, skinMat, copperMat, 0.36, 12);
  rig.handL.add(
    makeArticulatedHand(skinMat, copperMat, {
      fingers: 4,
      palmW: 0.064,
      palmL: 0.08,
      fingerLen: 0.095,
      clawLen: 0.05,
      thumb: true,
      curl: 0.32,
      side: -1,
    }),
  );

  addSculptedLimb(rig.armR, 0.060, 0.056, 0.044, 0.35, coatMat, copperMat, 0.34, 12);
  addSculptedLimb(rig.forearmR, 0.044, 0.042, 0.034, 0.36, copperMat, copperMat, 0.36, 12);
  const clampGeo = makeSculptedLimb(0.022, 0.026, 0.010, 0.18, 0.4, 8);
  const clampA = new THREE.Mesh(clampGeo, arcMat);
  clampA.position.set(-0.026, 0, 0.02);
  clampA.rotation.z = -0.18;
  const clampB = new THREE.Mesh(clampGeo, arcMat);
  clampB.position.set(0.026, 0, 0.02);
  clampB.rotation.z = 0.18;
  rig.handR.add(clampA, clampB);

  return finalizeRigShadows(rig);
}

export function buildEarlyEntity(kind: EntityKind): EntityRig | null {
  switch (kind) {
    case 'filament_strider':
      return buildFilamentStrider();
    case 'pipe_maw':
      return buildPipeMaw();
    case 'deck_jackal':
      return buildDeckJackal();
    case 'showroom_mannequin':
      return buildShowroomMannequin();
    case 'chlorine_leech':
      return buildChlorineLeech();
    case 'third_rail_wretch':
      return buildThirdRailWretch();
    default:
      return null;
  }
}
