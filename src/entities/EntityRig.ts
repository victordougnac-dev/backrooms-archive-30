import * as THREE from 'three';
import type { EntityProfile } from './EntityProfiles.ts';
import type { EntityBehaviorState, EntityKind } from '../types.ts';

export interface EntityRig {
  kind: EntityKind;
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Group;
  armL: THREE.Group;
  forearmL: THREE.Group;
  handL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  footL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  footR: THREE.Group;
  extras: THREE.Object3D[];
  basePelvisY: number;
  headYawSmoothed?: number;
}

export function createEmptyRig(kind: EntityKind, pelvisY = 0.96): EntityRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = pelvisY;
  root.add(pelvis);

  const spine = new THREE.Group();
  spine.position.y = 0.12;
  pelvis.add(spine);

  const chest = new THREE.Group();
  chest.position.y = 0.34;
  spine.add(chest);

  const neck = new THREE.Group();
  neck.position.y = 0.32;
  chest.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.14;
  neck.add(head);

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, 0.05);
  head.add(jaw);

  const armL = new THREE.Group();
  armL.position.set(-0.24, 0.25, 0);
  chest.add(armL);

  const forearmL = new THREE.Group();
  forearmL.position.set(0, -0.36, 0);
  armL.add(forearmL);

  const handL = new THREE.Group();
  handL.position.set(0, -0.34, 0);
  forearmL.add(handL);

  const armR = new THREE.Group();
  armR.position.set(0.24, 0.25, 0);
  chest.add(armR);

  const forearmR = new THREE.Group();
  forearmR.position.set(0, -0.36, 0);
  armR.add(forearmR);

  const handR = new THREE.Group();
  handR.position.set(0, -0.34, 0);
  forearmR.add(handR);

  const legL = new THREE.Group();
  legL.position.set(-0.12, 0, 0);
  pelvis.add(legL);

  const shinL = new THREE.Group();
  shinL.position.set(0, -0.46, 0);
  legL.add(shinL);

  const footL = new THREE.Group();
  footL.position.set(0, -0.46, 0);
  shinL.add(footL);

  const legR = new THREE.Group();
  legR.position.set(0.12, 0, 0);
  pelvis.add(legR);

  const shinR = new THREE.Group();
  shinR.position.set(0, -0.46, 0);
  legR.add(shinR);

  const footR = new THREE.Group();
  footR.position.set(0, -0.46, 0);
  shinR.add(footR);

  return {
    kind,
    root,
    pelvis,
    spine,
    chest,
    neck,
    head,
    jaw,
    armL,
    forearmL,
    handL,
    armR,
    forearmR,
    handR,
    legL,
    shinL,
    footL,
    legR,
    shinR,
    footR,
    extras: [],
    basePelvisY: pelvisY,
    headYawSmoothed: 0,
  };
}

export function finalizeRigShadows(rig: EntityRig): EntityRig {
  rig.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return rig;
}

export function animateEntityRig(
  rig: EntityRig,
  profile: EntityProfile,
  phase: number,
  state: EntityBehaviorState,
  elapsed: number,
  speedRatio: number,
  turnDelta: number,
  frozen = false,
  lookTargetYaw = 0,
): void {
  if (frozen) {
    // Weeping-Angel mannequin freeze — zero breathing or twitch
    return;
  }

  const isChase = state === 'chase';
  const isStalk = state === 'stalk';
  const isInvestigate = state === 'investigate';
  const isSearch = state === 'search';
  const isFlee = state === 'flee';
  const isStunned = state === 'stunned';
  const isWindup = state === 'windup';
  const isAttack = state === 'attack';
  const isIdle = state === 'idle';
  const isActive = isChase || isStalk || isFlee;
  const moveAmp = isIdle || speedRatio < 0.04 ? 0.02 : isSearch && speedRatio < 0.08 ? 0.04 : Math.min(1.18, Math.max(0.14, speedRatio));

  // Smooth reactive neck/head orientation toward stimuli / threats
  const clampedLook = Math.max(-0.78, Math.min(0.78, lookTargetYaw));
  rig.headYawSmoothed = (rig.headYawSmoothed ?? 0) + (clampedLook - (rig.headYawSmoothed ?? 0)) * 0.16;
  const targetLook = rig.headYawSmoothed;

  if (isWindup) {
    const quiver = Math.sin(elapsed * 32) * 0.04;
    if (profile.gait === 'quadruped') {
      rig.pelvis.position.y = rig.basePelvisY - 0.16;
      rig.spine.rotation.set(-0.18, 0, quiver * 0.6);
      rig.head.rotation.set(-0.28, targetLook * 0.7, quiver * 1.2);
      rig.jaw.rotation.x = 0.68 + Math.abs(quiver) * 2.5;
      rig.armL.rotation.set(-0.48, 0, 0.25);
      rig.armR.rotation.set(-0.48, 0, -0.25);
      rig.legL.rotation.x = -0.36;
      rig.legR.rotation.x = -0.36;
      rig.shinL.rotation.x = 0.62;
      rig.shinR.rotation.x = 0.62;
    } else if (profile.gait === 'heavy_biped') {
      rig.pelvis.position.y = rig.basePelvisY + 0.04;
      rig.spine.rotation.set(-0.26, quiver * 0.5, 0);
      rig.head.rotation.set(0.14, targetLook * 0.6, quiver);
      rig.jaw.rotation.x = 0.45;
      rig.armL.rotation.set(-2.38, -0.18, 0.22);
      rig.armR.rotation.set(-2.38, 0.18, -0.22);
      rig.forearmL.rotation.x = -0.45;
      rig.forearmR.rotation.x = -0.45;
    } else if (profile.gait === 'hover_pendulum' || profile.gait === 'architect_sovereign') {
      rig.pelvis.position.y = rig.basePelvisY + 0.18 + Math.sin(elapsed * 8) * 0.04;
      rig.spine.rotation.set(-0.20, 0, quiver * 0.5);
      rig.head.rotation.set(-0.08, targetLook * 0.75, 0.12 + quiver);
      rig.jaw.rotation.x = 0.42;
      rig.armL.rotation.set(-1.12, -0.45, 0.85);
      rig.armR.rotation.set(-1.12, 0.45, -0.85);
      rig.forearmL.rotation.x = -0.65;
      rig.forearmR.rotation.x = -0.65;
    } else {
      rig.pelvis.position.y = rig.basePelvisY - 0.10;
      rig.spine.rotation.set(-0.22, quiver * 0.8, 0);
      rig.head.rotation.set(-0.18, targetLook * 0.7, (profile.gait === 'mannequin' ? 0.36 : 0.14) + quiver);
      rig.jaw.rotation.x = 0.52;
      rig.armL.rotation.set(-1.72, -0.35, 0.42);
      rig.armR.rotation.set(-1.72, 0.35, -0.42);
      rig.forearmL.rotation.x = -0.82;
      rig.forearmR.rotation.x = -0.82;
    }
    return;
  }

  if (isAttack) {
    const lungePulse = Math.sin(elapsed * 22);
    const snap = Math.max(0, Math.sin(elapsed * 11));
    if (profile.gait === 'quadruped') {
      rig.pelvis.position.y = rig.basePelvisY + 0.08;
      rig.spine.rotation.set(0.38, lungePulse * 0.09, 0);
      rig.head.rotation.set(-0.22, targetLook * 0.35, lungePulse * 0.08);
      rig.jaw.rotation.x = 0.78 + Math.abs(lungePulse) * 0.24;
      rig.armL.rotation.set(-1.55 - snap * 0.22, -0.14, 0.18);
      rig.armR.rotation.set(-1.55 - snap * 0.22, 0.14, -0.18);
      rig.forearmL.rotation.x = -0.25;
      rig.forearmR.rotation.x = -0.25;
      rig.legL.rotation.x = 0.42;
      rig.legR.rotation.x = 0.42;
    } else if (profile.gait === 'heavy_biped') {
      rig.pelvis.position.y = rig.basePelvisY - 0.14;
      rig.spine.rotation.set(0.56 + snap * 0.12, lungePulse * 0.06, 0);
      rig.head.rotation.set(-0.24, targetLook * 0.3, lungePulse * 0.06);
      rig.jaw.rotation.x = 0.65;
      rig.armL.rotation.set(-0.82 + snap * 0.25, -0.12, 0.12);
      rig.armR.rotation.set(-0.82 + snap * 0.25, 0.12, -0.12);
      rig.forearmL.rotation.x = -0.24;
      rig.forearmR.rotation.x = -0.24;
      rig.legL.rotation.x = -0.28;
      rig.legR.rotation.x = 0.32;
    } else if (profile.gait === 'hover_pendulum' || profile.gait === 'architect_sovereign') {
      rig.pelvis.position.y = rig.basePelvisY - 0.06 + Math.sin(elapsed * 16) * 0.05;
      rig.spine.rotation.set(0.36, lungePulse * 0.06, 0);
      rig.head.rotation.set(-0.14, targetLook * 0.4, 0);
      rig.jaw.rotation.x = 0.68 + Math.abs(lungePulse) * 0.18;
      rig.armL.rotation.set(-1.42, 0.15, 0.12);
      rig.armR.rotation.set(-1.42, -0.15, -0.12);
      rig.forearmL.rotation.x = -0.20;
      rig.forearmR.rotation.x = -0.20;
    } else {
      rig.pelvis.position.y = rig.basePelvisY - 0.05;
      rig.spine.rotation.set(0.34 + snap * 0.14, lungePulse * 0.08, 0);
      rig.head.rotation.set(-0.16, targetLook * 0.45, lungePulse * 0.08);
      rig.jaw.rotation.x = 0.58 + Math.abs(lungePulse) * 0.22;
      rig.armL.rotation.set(-1.42 - snap * 0.18, -0.18, 0.14);
      rig.armR.rotation.set(-1.42 - snap * 0.18, 0.18, -0.14);
      rig.forearmL.rotation.x = -0.34;
      rig.forearmR.rotation.x = -0.34;
      rig.handL.rotation.set(0.24 + lungePulse * 0.18, 0, -0.12);
      rig.handR.rotation.set(0.24 - lungePulse * 0.18, 0, 0.12);
      rig.legL.rotation.x = -0.22;
      rig.legR.rotation.x = 0.26;
      rig.shinL.rotation.x = 0.28;
      rig.shinR.rotation.x = 0.18;
    }
    return;
  }

  if (isStunned) {
    const spasm = Math.sin(elapsed * 26);
    rig.pelvis.position.y = rig.basePelvisY - 0.16 + Math.abs(spasm) * 0.025;
    rig.spine.rotation.set(0.34, spasm * 0.16, Math.sin(elapsed * 19) * 0.14);
    rig.head.rotation.set(-0.38, spasm * 0.34, Math.cos(elapsed * 21) * 0.18);
    rig.armL.rotation.set(-1.05, 0.2, 0.45);
    rig.armR.rotation.set(-1.05, -0.2, -0.45);
    rig.forearmL.rotation.x = -0.85;
    rig.forearmR.rotation.x = -0.85;
    rig.handL.rotation.set(spasm * 0.25, 0, 0.22);
    rig.handR.rotation.set(-spasm * 0.25, 0, -0.22);
    return;
  }

  // Organic lung breathing (mannequins stay uncanny; constructs pulse subtly)
  const breathSpeed = profile.gait === 'heavy_biped' ? 1.45 : isChase || isFlee ? 3.9 : isStalk ? 2.2 : 1.7;
  const breathDepth = profile.kind === 'showroom_mannequin' ? 0 : isChase || isFlee ? 0.048 : isInvestigate ? 0.032 : 0.024;
  const b = Math.sin(elapsed * breathSpeed);
  rig.chest.scale.set(1 + b * breathDepth, 1, 1 + b * breathDepth * 1.15);

  const swing = Math.sin(phase);
  const swingOpp = Math.sin(phase + Math.PI);
  const kneeL = Math.max(0, Math.sin(phase + Math.PI * 0.5)) * 0.56 * moveAmp;
  const kneeR = Math.max(0, Math.sin(phase + Math.PI * 1.5)) * 0.56 * moveAmp;
  const turnBank = Math.max(-0.22, Math.min(0.22, turnDelta * 0.35));

  // Floor-grounded double-support hip compression: pelvis dips cleanly when legs scissor so stance foot meets ground
  const groundedDip = -Math.abs(Math.sin(phase)) * 0.042 * moveAmp;

  if (profile.gait === 'quadruped') {
    const stride = (isStalk ? 0.42 : isFlee ? 0.64 : 0.56) * moveAmp;
    const stalkDrop = isStalk ? -0.10 : isFlee ? -0.07 : isInvestigate ? -0.04 : 0;
    rig.pelvis.position.y = rig.basePelvisY + stalkDrop + groundedDip * 0.8;
    rig.spine.rotation.set(isChase ? 0.14 : isFlee ? 0.22 : isStalk ? 0.18 : 0.04, swing * 0.06 * moveAmp, turnBank);
    const headPitch = isFlee ? 0.18 : isChase ? -0.2 : isInvestigate ? 0.12 : 0.04;
    const headYaw = isSearch
      ? Math.sin(elapsed * 2.2) * 0.38
      : isFlee
        ? Math.sin(elapsed * 6.5) * 0.28
        : isInvestigate
          ? targetLook * 0.8 + Math.sin(elapsed * 2.8) * 0.12
          : Math.sin(elapsed * 1.3) * 0.14 + targetLook * 0.5 - turnBank * 0.5;
    const headRoll = isInvestigate ? 0.26 : isFlee ? Math.sin(elapsed * 9) * 0.12 : 0;
    rig.head.rotation.set(headPitch, headYaw, headRoll);
    // Diagonal quadruped trot: Front-Left syncs with Rear-Right
    rig.legL.rotation.x = swing * stride;
    rig.legR.rotation.x = swingOpp * stride;
    rig.shinL.rotation.x = kneeL * 0.65;
    rig.shinR.rotation.x = kneeR * 0.65;
    rig.footL.rotation.x = -(rig.legL.rotation.x + rig.shinL.rotation.x) * 0.65;
    rig.footR.rotation.x = -(rig.legR.rotation.x + rig.shinR.rotation.x) * 0.65;
    rig.armL.rotation.x = swingOpp * stride * 0.92;
    rig.armR.rotation.x = swing * stride * 0.92;
    rig.forearmL.rotation.x = -Math.max(0, -swingOpp) * 0.45 * moveAmp;
    rig.forearmR.rotation.x = -Math.max(0, -swing) * 0.45 * moveAmp;
    rig.handL.rotation.x = -(rig.armL.rotation.x + rig.forearmL.rotation.x) * 0.5;
    rig.handR.rotation.x = -(rig.armR.rotation.x + rig.forearmR.rotation.x) * 0.5;
    rig.jaw.rotation.x = isChase ? 0.28 + Math.abs(Math.sin(elapsed * 8)) * 0.18 : isFlee ? 0.14 : isInvestigate ? 0.1 : 0.04;
  } else if (profile.gait === 'hover_pendulum' || profile.gait === 'architect_sovereign') {
    const floatBob = Math.sin(elapsed * (isFlee ? 3.2 : 1.8)) * 0.075;
    rig.pelvis.position.y = rig.basePelvisY + (isStalk ? -0.14 : isFlee ? -0.1 : 0) + floatBob;
    rig.spine.rotation.set(isFlee ? 0.28 : isChase ? 0.24 : isStalk ? 0.16 : 0.06, Math.sin(elapsed * 0.85) * 0.08, turnBank * 0.8);
    rig.head.rotation.set(
      isFlee ? 0.22 : isInvestigate ? 0.08 : -0.06,
      (isSearch ? Math.sin(elapsed * 2.1) * 0.34 : isFlee ? Math.sin(elapsed * 6.0) * 0.26 : Math.sin(elapsed * 1.1) * 0.14) + targetLook * (isFlee ? 0.15 : 0.65),
      isInvestigate ? 0.18 : 0,
    );
    rig.legL.rotation.x = 0.16 + swing * 0.22 * moveAmp;
    rig.legR.rotation.x = 0.16 + swingOpp * 0.22 * moveAmp;
    rig.shinL.rotation.x = 0.18;
    rig.shinR.rotation.x = 0.18;
    rig.footL.rotation.x = 0.15;
    rig.footR.rotation.x = 0.15;
    rig.armL.rotation.set(isFlee ? -0.95 : isChase ? -0.78 + swingOpp * 0.35 : -0.22 + Math.sin(elapsed * 1.4) * 0.1, 0, isFlee ? 0.34 : 0.18);
    rig.armR.rotation.set(isFlee ? -0.95 : isChase ? -0.78 + swing * 0.35 : -0.22 - Math.sin(elapsed * 1.4) * 0.1, 0, isFlee ? -0.34 : -0.18);
    rig.forearmL.rotation.x = isFlee ? -0.95 : -0.38;
    rig.forearmR.rotation.x = isFlee ? -0.95 : -0.38;
    rig.handL.rotation.x = isChase ? -0.28 : 0.12;
    rig.handR.rotation.x = isChase ? -0.28 : 0.12;
  } else if (profile.gait === 'mannequin') {
    // Crisp quantized servo-tick stride planted cleanly on floor
    const qPhase = Math.floor(phase * 3.0) / 3.0;
    const qSwing = Math.sin(qPhase);
    rig.pelvis.position.y = rig.basePelvisY - Math.abs(Math.sin(qPhase)) * 0.03 * moveAmp;
    rig.spine.rotation.set(isChase ? 0.16 : isStalk ? 0.12 : 0.02, 0, turnBank * 0.4 + Math.sin(qPhase) * 0.035);
    const snapHead = Math.floor(elapsed * 1.8) % 5 === 0 ? 0.34 : isInvestigate ? 0.24 : 0.07;
    rig.head.rotation.set(0.05, Math.sin(qPhase * 0.5) * 0.12 + targetLook * 0.7, snapHead);
    rig.legL.rotation.x = qSwing * 0.46 * moveAmp;
    rig.legR.rotation.x = -qSwing * 0.46 * moveAmp;
    rig.shinL.rotation.x = Math.max(0, -qSwing) * 0.50 * moveAmp;
    rig.shinR.rotation.x = Math.max(0, qSwing) * 0.50 * moveAmp;
    rig.footL.rotation.x = -(rig.legL.rotation.x + rig.shinL.rotation.x) * 0.72;
    rig.footR.rotation.x = -(rig.legR.rotation.x + rig.shinR.rotation.x) * 0.72;
    rig.armL.rotation.set(isChase ? -0.88 : -qSwing * 0.32 * moveAmp, 0, 0.08);
    rig.armR.rotation.set(isChase ? -0.88 : qSwing * 0.32 * moveAmp, 0, -0.08);
    rig.forearmL.rotation.x = -0.35;
    rig.forearmR.rotation.x = -0.35;
    rig.handL.rotation.x = isChase ? -0.22 : 0;
    rig.handR.rotation.x = isChase ? -0.22 : 0;
  } else {
    // 'biped_stalker', 'heavy_biped', 'aquatic'
    const isHeavy = profile.gait === 'heavy_biped';
    const isAquatic = profile.gait === 'aquatic';
    const strideAmp = (isHeavy ? 0.44 : isAquatic ? 0.48 : isFlee ? 0.68 : isStalk ? 0.52 : 0.62) * moveAmp;
    const pitchForward = isFlee
      ? 0.28
      : isChase
        ? (isHeavy ? 0.24 : 0.34)
        : isStalk
          ? 0.40
          : isInvestigate
            ? 0.22
            : isAquatic
              ? 0.25
              : 0.10;
    const camoSink = profile.camoIdle && isIdle ? -0.32 : 0;
    const crouchDrop = isStalk ? -0.15 : isFlee ? -0.08 : isInvestigate ? -0.05 : 0;

    rig.pelvis.position.y = rig.basePelvisY + camoSink + crouchDrop + groundedDip * (isHeavy ? 1.1 : 0.9);

    const searchSweep = isSearch ? Math.sin(elapsed * 2.1) * 0.22 : 0;
    rig.spine.rotation.set(
      pitchForward + (camoSink < -0.1 ? 0.42 : 0),
      swing * (isHeavy ? 0.10 : 0.06) * moveAmp + searchSweep * 0.45,
      turnBank,
    );
    rig.chest.rotation.y = -swing * 0.08 * moveAmp + searchSweep * 0.55;
    rig.neck.rotation.set(-pitchForward * 0.55, targetLook * (isFlee ? 0.12 : 0.45), 0);
    rig.head.rotation.set(
      isFlee ? 0.22 : isIdle || isSearch ? Math.sin(elapsed * 0.9) * 0.08 : isInvestigate ? 0.10 : -0.05,
      (isFlee ? Math.sin(elapsed * 6.5) * 0.24 : isIdle || isSearch ? Math.sin(elapsed * 1.45) * 0.26 : -turnBank * 0.45) + targetLook * (isFlee ? 0.15 : 0.55),
      isFlee ? Math.sin(elapsed * 10) * 0.09 : isChase ? Math.sin(elapsed * 12) * 0.05 : isInvestigate ? 0.26 : Math.sin(elapsed * 0.7) * 0.06,
    );

    // Extra knee crouch during cover stalk so feet stay anchored cleanly at y = 0
    const stalkKneeBias = isStalk ? 0.34 : 0;
    rig.legL.rotation.x = swing * strideAmp - (isStalk ? 0.18 : 0);
    rig.legR.rotation.x = swingOpp * strideAmp - (isStalk ? 0.18 : 0);
    rig.shinL.rotation.x = kneeL + stalkKneeBias;
    rig.shinR.rotation.x = kneeR + stalkKneeBias;
    rig.footL.rotation.x = -(rig.legL.rotation.x + rig.shinL.rotation.x) * 0.72;
    rig.footR.rotation.x = -(rig.legR.rotation.x + rig.shinR.rotation.x) * 0.72;

    const armReach = isFlee ? -0.92 : isChase ? -0.82 : isStalk ? -0.44 : isInvestigate ? -0.28 : isAquatic ? -0.45 : -0.14;
    rig.armL.rotation.set(armReach + swingOpp * strideAmp * 0.68, 0, isFlee ? 0.34 : isHeavy ? 0.22 : isStalk ? 0.18 : 0.12);
    rig.armR.rotation.set(armReach + swing * strideAmp * 0.68, 0, isFlee ? -0.34 : isHeavy ? -0.22 : isStalk ? -0.18 : -0.12);
    rig.forearmL.rotation.x = isFlee ? -1.05 : isChase ? -0.58 : isStalk ? -0.78 : -0.34;
    rig.forearmR.rotation.x = isFlee ? -1.05 : isChase ? -0.58 : isStalk ? -0.78 : -0.34;
    rig.handL.rotation.set(isChase ? -0.32 : isStalk ? -0.18 : 0.05, 0, 0.08);
    rig.handR.rotation.set(isChase ? -0.32 : isStalk ? -0.18 : 0.05, 0, -0.08);
    rig.jaw.rotation.x = isChase ? 0.24 + Math.abs(Math.sin(elapsed * 9)) * 0.14 : isInvestigate ? 0.09 : 0.03;
  }

  // Animate creature-specific extras tagged with userData.animMode
  for (let i = 0; i < rig.extras.length; i++) {
    const ex = rig.extras[i];
    const mode = ex.userData.animMode as string | undefined;
    if (mode === 'spin_y') {
      ex.rotation.y = elapsed * (isActive ? 2.4 : 0.85) * ((i % 2 === 0 ? 1 : -1));
    } else if (mode === 'spin_z') {
      ex.rotation.z = elapsed * (isActive ? 2.1 : 0.7) * ((i % 2 === 0 ? 1 : -1));
    } else if (mode === 'pendulum') {
      ex.rotation.z = Math.sin(elapsed * 2.2 + i) * 0.24 + turnBank * 0.8;
      ex.rotation.x = Math.cos(elapsed * 1.8 + i) * 0.16;
    } else if (mode === 'wing_L') {
      ex.rotation.y = 0.25 + Math.sin(elapsed * (isActive ? 5.2 : 1.9) + i * 0.4) * 0.26;
    } else if (mode === 'wing_R') {
      ex.rotation.y = -0.25 - Math.sin(elapsed * (isActive ? 5.2 : 1.9) + i * 0.4) * 0.26;
    } else if (mode === 'tendril') {
      ex.rotation.x = 0.15 + Math.sin(elapsed * 3.1 + i * 1.1) * 0.18;
      ex.rotation.z = Math.cos(elapsed * 2.4 + i) * 0.12;
    } else if (mode === 'pulse') {
      const s = 1 + Math.sin(elapsed * (isActive ? 7.5 : 3.2) + i) * 0.16;
      ex.scale.set(s, s, s);
    }
  }
}
