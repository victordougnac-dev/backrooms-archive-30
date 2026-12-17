import * as THREE from 'three';
import { createEntityRig, type EntityRig } from '../entities/EntityModels.ts';
import { getEntityProfile } from '../entities/EntityProfiles.ts';
import type { EntityKind, JumpscareStyleId } from '../types.ts';

type ApproachMode =
  | 'slam_down'
  | 'pounce_up'
  | 'side_whip_left'
  | 'side_whip_right'
  | 'snap_cut'
  | 'float_loom'
  | 'crush_drop'
  | 'spiral_lock';

interface JumpscareChoreography {
  approach: ApproachMode;
  targetDist: number;
  snoutPadding: number;
  keyColor: number;
  rimColor: number;
  fillColor: number;
  keyIntensity: number;
  rimIntensity: number;
  strobeHz: number;
  fovPush: number;
  camPitchBias: number;
  camRollAmp: number;
  camShakeAmp: number;
  jawMax: number;
  jawRate: number;
  headTiltBias: number;
  armReachPose: 'claws_frame' | 'overhead_smash' | 'choke_grab' | 'wing_spread' | 'antler_ram';
}

const CHOREOGRAPHY_BY_STYLE: Record<JumpscareStyleId, JumpscareChoreography> = {
  cable_snap_jaw: {
    approach: 'slam_down',
    targetDist: 0.44,
    snoutPadding: 0.14,
    keyColor: 0xffdfbd,
    rimColor: 0xf6a96c,
    fillColor: 0x4b3d2b,
    keyIntensity: 6.4,
    rimIntensity: 7.2,
    strobeHz: 14,
    fovPush: 7.5,
    camPitchBias: 0.12,
    camRollAmp: 0.08,
    camShakeAmp: 0.042,
    jawMax: 0.72,
    jawRate: 24,
    headTiltBias: -0.22,
    armReachPose: 'claws_frame',
  },
  quadruped_pounce: {
    approach: 'pounce_up',
    targetDist: 0.46,
    snoutPadding: 0.24,
    keyColor: 0xffe0c4,
    rimColor: 0xd97757,
    fillColor: 0x2d3a36,
    keyIntensity: 6.8,
    rimIntensity: 6.4,
    strobeHz: 10,
    fovPush: 8.5,
    camPitchBias: -0.14,
    camRollAmp: 0.09,
    camShakeAmp: 0.052,
    jawMax: 0.85,
    jawRate: 34,
    headTiltBias: 0.10,
    armReachPose: 'claws_frame',
  },
  jackal_maul: {
    approach: 'pounce_up',
    targetDist: 0.45,
    snoutPadding: 0.22,
    keyColor: 0xdbeafe,
    rimColor: 0xe2e8f0,
    fillColor: 0x334155,
    keyIntensity: 6.6,
    rimIntensity: 7.0,
    strobeHz: 18,
    fovPush: 9.0,
    camPitchBias: -0.10,
    camRollAmp: 0.12,
    camShakeAmp: 0.056,
    jawMax: 0.86,
    jawRate: 38,
    headTiltBias: -0.16,
    armReachPose: 'claws_frame',
  },
  weeping_neck_snap: {
    approach: 'snap_cut',
    targetDist: 0.42,
    snoutPadding: 0.12,
    keyColor: 0xfff3d6,
    rimColor: 0xe5d3b3,
    fillColor: 0x2b241d,
    keyIntensity: 7.2,
    rimIntensity: 6.5,
    strobeHz: 0,
    fovPush: 10.5,
    camPitchBias: 0.04,
    camRollAmp: 0.24,
    camShakeAmp: 0.032,
    jawMax: 0.30,
    jawRate: 8,
    headTiltBias: 0.44,
    armReachPose: 'choke_grab',
  },
  gill_suffocate: {
    approach: 'pounce_up',
    targetDist: 0.45,
    snoutPadding: 0.16,
    keyColor: 0xa7f3d0,
    rimColor: 0x5eead4,
    fillColor: 0x164e63,
    keyIntensity: 6.0,
    rimIntensity: 7.4,
    strobeHz: 12,
    fovPush: 7.0,
    camPitchBias: -0.08,
    camRollAmp: 0.11,
    camShakeAmp: 0.045,
    jawMax: 0.78,
    jawRate: 22,
    headTiltBias: 0.14,
    armReachPose: 'claws_frame',
  },
  voltage_arc_grasp: {
    approach: 'side_whip_left',
    targetDist: 0.44,
    snoutPadding: 0.14,
    keyColor: 0xbae6fd,
    rimColor: 0x38bdf8,
    fillColor: 0x1e293b,
    keyIntensity: 7.4,
    rimIntensity: 8.2,
    strobeHz: 34,
    fovPush: 8.0,
    camPitchBias: 0.02,
    camRollAmp: 0.10,
    camShakeAmp: 0.062,
    jawMax: 0.64,
    jawRate: 28,
    headTiltBias: -0.18,
    armReachPose: 'choke_grab',
  },
  cryo_surge_flicker: {
    approach: 'snap_cut',
    targetDist: 0.44,
    snoutPadding: 0.16,
    keyColor: 0xe0f2fe,
    rimColor: 0x60a5fa,
    fillColor: 0x0f172a,
    keyIntensity: 8.0,
    rimIntensity: 8.8,
    strobeHz: 38,
    fovPush: 9.5,
    camPitchBias: 0.06,
    camRollAmp: 0.14,
    camShakeAmp: 0.058,
    jawMax: 0.74,
    jawRate: 30,
    headTiltBias: 0.15,
    armReachPose: 'claws_frame',
  },
  foundry_crush: {
    approach: 'crush_drop',
    targetDist: 0.48,
    snoutPadding: 0.18,
    keyColor: 0xfdba74,
    rimColor: 0xf97316,
    fillColor: 0x451a03,
    keyIntensity: 7.2,
    rimIntensity: 8.0,
    strobeHz: 8,
    fovPush: 9.2,
    camPitchBias: -0.22,
    camRollAmp: 0.08,
    camShakeAmp: 0.068,
    jawMax: 0.42,
    jawRate: 14,
    headTiltBias: 0.04,
    armReachPose: 'overhead_smash',
  },
  clinical_grab: {
    approach: 'side_whip_right',
    targetDist: 0.43,
    snoutPadding: 0.12,
    keyColor: 0xecfeff,
    rimColor: 0x99f6e4,
    fillColor: 0x1e293b,
    keyIntensity: 7.0,
    rimIntensity: 6.2,
    strobeHz: 22,
    fovPush: 6.5,
    camPitchBias: 0.08,
    camRollAmp: 0.20,
    camShakeAmp: 0.036,
    jawMax: 0.36,
    jawRate: 18,
    headTiltBias: -0.28,
    armReachPose: 'choke_grab',
  },
  mannequin_clip_grab: {
    approach: 'snap_cut',
    targetDist: 0.43,
    snoutPadding: 0.12,
    keyColor: 0xfef3c7,
    rimColor: 0xfbbf24,
    fillColor: 0x1f2937,
    keyIntensity: 6.8,
    rimIntensity: 6.6,
    strobeHz: 0,
    fovPush: 7.5,
    camPitchBias: 0.02,
    camRollAmp: 0.18,
    camShakeAmp: 0.028,
    jawMax: 0.24,
    jawRate: 6,
    headTiltBias: -0.38,
    armReachPose: 'choke_grab',
  },
  antler_impale: {
    approach: 'slam_down',
    targetDist: 0.50,
    snoutPadding: 0.24,
    keyColor: 0xfef08a,
    rimColor: 0xd97706,
    fillColor: 0x272017,
    keyIntensity: 6.4,
    rimIntensity: 7.2,
    strobeHz: 11,
    fovPush: 8.8,
    camPitchBias: 0.10,
    camRollAmp: 0.11,
    camShakeAmp: 0.055,
    jawMax: 0.55,
    jawRate: 18,
    headTiltBias: 0.12,
    armReachPose: 'antler_ram',
  },
  jester_jack_pop: {
    approach: 'side_whip_left',
    targetDist: 0.43,
    snoutPadding: 0.14,
    keyColor: 0xfbcfe8,
    rimColor: 0x22d3ee,
    fillColor: 0x3b0764,
    keyIntensity: 7.2,
    rimIntensity: 7.8,
    strobeHz: 28,
    fovPush: 8.4,
    camPitchBias: 0.04,
    camRollAmp: 0.19,
    camShakeAmp: 0.046,
    jawMax: 0.68,
    jawRate: 26,
    headTiltBias: 0.34,
    armReachPose: 'claws_frame',
  },
  sand_shroud_peer: {
    approach: 'float_loom',
    targetDist: 0.45,
    snoutPadding: 0.15,
    keyColor: 0xfde68a,
    rimColor: 0xf59e0b,
    fillColor: 0x451a03,
    keyIntensity: 6.6,
    rimIntensity: 7.2,
    strobeHz: 6,
    fovPush: 6.8,
    camPitchBias: 0.05,
    camRollAmp: 0.08,
    camShakeAmp: 0.036,
    jawMax: 0.45,
    jawRate: 14,
    headTiltBias: -0.14,
    armReachPose: 'wing_spread',
  },
  carnival_hook_drag: {
    approach: 'side_whip_right',
    targetDist: 0.45,
    snoutPadding: 0.15,
    keyColor: 0xfecaca,
    rimColor: 0xfb7185,
    fillColor: 0x4c0519,
    keyIntensity: 6.9,
    rimIntensity: 7.5,
    strobeHz: 20,
    fovPush: 8.2,
    camPitchBias: -0.05,
    camRollAmp: 0.16,
    camShakeAmp: 0.048,
    jawMax: 0.66,
    jawRate: 24,
    headTiltBias: 0.28,
    armReachPose: 'claws_frame',
  },
  colossus_impact_slam: {
    approach: 'crush_drop',
    targetDist: 0.54,
    snoutPadding: 0.24,
    keyColor: 0xffedd5,
    rimColor: 0xea580c,
    fillColor: 0x29150b,
    keyIntensity: 7.8,
    rimIntensity: 8.5,
    strobeHz: 9,
    fovPush: 10.5,
    camPitchBias: -0.24,
    camRollAmp: 0.10,
    camShakeAmp: 0.075,
    jawMax: 0.72,
    jawRate: 16,
    headTiltBias: 0.05,
    armReachPose: 'overhead_smash',
  },
  diving_bell_slam: {
    approach: 'crush_drop',
    targetDist: 0.48,
    snoutPadding: 0.20,
    keyColor: 0xd9f99d,
    rimColor: 0x84cc16,
    fillColor: 0x0f2e24,
    keyIntensity: 6.5,
    rimIntensity: 7.4,
    strobeHz: 11,
    fovPush: 8.4,
    camPitchBias: -0.14,
    camRollAmp: 0.12,
    camShakeAmp: 0.058,
    jawMax: 0.32,
    jawRate: 10,
    headTiltBias: -0.12,
    armReachPose: 'overhead_smash',
  },
  prism_shriek: {
    approach: 'spiral_lock',
    targetDist: 0.44,
    snoutPadding: 0.16,
    keyColor: 0xf3e8ff,
    rimColor: 0xc084fc,
    fillColor: 0x2e1065,
    keyIntensity: 7.2,
    rimIntensity: 8.2,
    strobeHz: 24,
    fovPush: 7.6,
    camPitchBias: 0.08,
    camRollAmp: 0.13,
    camShakeAmp: 0.044,
    jawMax: 0.60,
    jawRate: 26,
    headTiltBias: -0.24,
    armReachPose: 'claws_frame',
  },
  void_pendulum_loom: {
    approach: 'float_loom',
    targetDist: 0.50,
    snoutPadding: 0.18,
    keyColor: 0xfca5a5,
    rimColor: 0xef4444,
    fillColor: 0x3b0808,
    keyIntensity: 7.0,
    rimIntensity: 8.4,
    strobeHz: 15,
    fovPush: 8.6,
    camPitchBias: 0.10,
    camRollAmp: 0.11,
    camShakeAmp: 0.046,
    jawMax: 0.48,
    jawRate: 14,
    headTiltBias: 0.0,
    armReachPose: 'wing_spread',
  },
  obsidian_idol_stare: {
    approach: 'float_loom',
    targetDist: 0.47,
    snoutPadding: 0.18,
    keyColor: 0xfde047,
    rimColor: 0xd97706,
    fillColor: 0x1c1917,
    keyIntensity: 6.8,
    rimIntensity: 7.6,
    strobeHz: 7,
    fovPush: 7.8,
    camPitchBias: 0.08,
    camRollAmp: 0.07,
    camShakeAmp: 0.042,
    jawMax: 0.40,
    jawRate: 12,
    headTiltBias: 0.0,
    armReachPose: 'overhead_smash',
  },
  lab_breach_bite: {
    approach: 'pounce_up',
    targetDist: 0.43,
    snoutPadding: 0.16,
    keyColor: 0xecfccb,
    rimColor: 0xa3e635,
    fillColor: 0x262626,
    keyIntensity: 7.3,
    rimIntensity: 7.6,
    strobeHz: 32,
    fovPush: 9.2,
    camPitchBias: -0.06,
    camRollAmp: 0.15,
    camShakeAmp: 0.056,
    jawMax: 0.84,
    jawRate: 36,
    headTiltBias: -0.22,
    armReachPose: 'claws_frame',
  },
  cathedral_descent: {
    approach: 'slam_down',
    targetDist: 0.52,
    snoutPadding: 0.22,
    keyColor: 0xfde68a,
    rimColor: 0xdc2626,
    fillColor: 0x2e1065,
    keyIntensity: 7.4,
    rimIntensity: 8.6,
    strobeHz: 14,
    fovPush: 9.8,
    camPitchBias: 0.18,
    camRollAmp: 0.10,
    camShakeAmp: 0.054,
    jawMax: 0.52,
    jawRate: 18,
    headTiltBias: 0.04,
    armReachPose: 'wing_spread',
  },
  architect_sovereign_claim: {
    approach: 'spiral_lock',
    targetDist: 0.54,
    snoutPadding: 0.24,
    keyColor: 0xffe4b5,
    rimColor: 0xff9e6d,
    fillColor: 0x271c15,
    keyIntensity: 8.2,
    rimIntensity: 9.0,
    strobeHz: 16,
    fovPush: 11.0,
    camPitchBias: 0.12,
    camRollAmp: 0.08,
    camShakeAmp: 0.052,
    jawMax: 0.58,
    jawRate: 16,
    headTiltBias: 0.0,
    armReachPose: 'wing_spread',
  },
  marble_shard_spiral: {
    approach: 'spiral_lock',
    targetDist: 0.45,
    snoutPadding: 0.16,
    keyColor: 0xf8fafc,
    rimColor: 0xfbbf24,
    fillColor: 0x1e293b,
    keyIntensity: 7.6,
    rimIntensity: 7.8,
    strobeHz: 22,
    fovPush: 8.8,
    camPitchBias: 0.04,
    camRollAmp: 0.16,
    camShakeAmp: 0.048,
    jawMax: 0.44,
    jawRate: 20,
    headTiltBias: 0.18,
    armReachPose: 'wing_spread',
  },
};

interface CachedRigEntry {
  rig: EntityRig;
  headOffsetY: number;
  headOffsetZ: number;
}

export class FaceJumpscareController {
  readonly root: THREE.Group;
  private stage: THREE.Group;
  private keyLight: THREE.SpotLight;
  private rimLight: THREE.PointLight;
  private fillLight: THREE.PointLight;

  private rigCache = new Map<EntityKind, CachedRigEntry>();
  private activeRigEntry: CachedRigEntry | null = null;
  private activeKind: EntityKind = 'filament_strider';
  private activeChoreo: JumpscareChoreography = CHOREOGRAPHY_BY_STYLE.cable_snap_jaw;

  private active = false;
  private elapsed = 0;
  private duration = 1.15;
  private currentDamageEventId: string | null = null;
  private seedTilt = 1;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'DeathJumpscareStage';
    this.root.visible = false;

    this.stage = new THREE.Group();
    this.root.add(this.stage);

    // Focused camera-space dramatic illumination for actual 3D creature sculpts
    this.keyLight = new THREE.SpotLight(0xffe0c4, 6.8, 3.5, Math.PI * 0.48, 0.52, 1.0);
    this.keyLight.position.set(0.28, 0.22, 0.22);
    this.keyLight.target.position.set(0, 0, -0.5);
    this.root.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.PointLight(0xf6a96c, 7.2, 2.8, 1.0);
    this.rimLight.position.set(-0.32, 0.26, -0.82);
    this.root.add(this.rimLight);

    this.fillLight = new THREE.PointLight(0x4b3d2b, 3.4, 2.4, 1.0);
    this.fillLight.position.set(-0.22, -0.18, -0.08);
    this.root.add(this.fillLight);
  }

  private getOrCreateRig(kind: EntityKind): CachedRigEntry {
    const cached = this.rigCache.get(kind);
    if (cached) return cached;

    const rig = createEntityRig(kind);
    rig.root.rotation.set(0, 0, 0);
    rig.root.position.set(0, 0, 0);
    rig.root.updateMatrixWorld(true);

    // Disable heavy shadow casters inside ultra-close camera stage so lighting never self-occludes face details
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });

    const headWorld = new THREE.Vector3();
    rig.head.getWorldPosition(headWorld);

    const entry: CachedRigEntry = {
      rig,
      headOffsetY: headWorld.y,
      headOffsetZ: headWorld.z,
    };
    this.rigCache.set(kind, entry);
    return entry;
  }

  isActive(): boolean {
    return this.active;
  }

  getActiveDamageEventId(): string | null {
    return this.currentDamageEventId;
  }

  getActiveEntityKind(): EntityKind {
    return this.activeKind;
  }

  trigger(damageEventId: string, kind: EntityKind = 'filament_strider'): void {
    const profile = getEntityProfile(kind);
    const choreo = CHOREOGRAPHY_BY_STYLE[profile.combat.jumpscareStyle] ?? CHOREOGRAPHY_BY_STYLE.cable_snap_jaw;

    this.activeKind = kind;
    this.activeChoreo = choreo;
    this.duration = profile.combat.jumpscareDuration;
    this.currentDamageEventId = damageEventId;
    this.active = true;
    this.elapsed = 0;
    this.seedTilt = (damageEventId.length % 2 === 0 ? 1 : -1);

    // Detach previous creature model from stage cleanly without disposing cached geometry
    if (this.activeRigEntry) {
      this.stage.remove(this.activeRigEntry.rig.root);
    }
    const entry = this.getOrCreateRig(kind);
    this.activeRigEntry = entry;
    this.stage.add(entry.rig.root);

    // Reset rig bone transforms before choreography frame 0
    const { rig } = entry;
    rig.pelvis.position.y = rig.basePelvisY;
    rig.spine.rotation.set(0, 0, 0);
    rig.chest.rotation.set(0, 0, 0);
    rig.neck.rotation.set(0, 0, 0);
    rig.head.rotation.set(0, 0, 0);
    rig.jaw.rotation.set(0.18, 0, 0);
    rig.armL.rotation.set(0, 0, 0.15);
    rig.armR.rotation.set(0, 0, -0.15);
    rig.forearmL.rotation.set(-0.25, 0, 0);
    rig.forearmR.rotation.set(-0.25, 0, 0);
    rig.root.rotation.set(0, 0, 0);

    this.keyLight.color.setHex(choreo.keyColor);
    this.rimLight.color.setHex(choreo.rimColor);
    this.fillLight.color.setHex(choreo.fillColor);

    this.root.visible = true;
    this.applyPoseAtProgress(0);
  }

  clear(): void {
    this.active = false;
    this.elapsed = 0;
    this.root.visible = false;
    if (this.activeRigEntry) {
      this.stage.remove(this.activeRigEntry.rig.root);
    }
  }

  private applyPoseAtProgress(p: number): {
    camPitchOffset: number;
    camYawOffset: number;
    camRollOffset: number;
    fovOffset: number;
    vignetteStrength: number;
  } {
    const entry = this.activeRigEntry;
    const ch = this.activeChoreo;
    if (!entry) {
      return { camPitchOffset: 0, camYawOffset: 0, camRollOffset: 0, fovOffset: 0, vignetteStrength: 0 };
    }

    const { rig, headOffsetY, headOffsetZ } = entry;
    const t = this.elapsed;

    // Safe close-up distance guarantees snout/antlers remain cleanly beyond camera near plane (0.06m)
    const minSafeZDist = Math.max(0.32, ch.targetDist);
    const farDist = minSafeZDist + 0.72;
    const closeDist = minSafeZDist + ch.snoutPadding * 0.25;

    let zHeadDist = closeDist;
    let xHeadOff = 0;
    let yHeadOff = -0.04;
    let envImpact = 1;

    if (p < 0.16) {
      const k = ch.approach === 'snap_cut' ? 1 : 1 - Math.pow(1 - p / 0.16, 3);
      zHeadDist = THREE.MathUtils.lerp(farDist, closeDist, k);
      envImpact = k;
      if (ch.approach === 'slam_down' || ch.approach === 'crush_drop') {
        yHeadOff = THREE.MathUtils.lerp(0.36, -0.04, k);
      } else if (ch.approach === 'pounce_up') {
        yHeadOff = THREE.MathUtils.lerp(-0.48, -0.02, k);
      } else if (ch.approach === 'side_whip_left') {
        xHeadOff = THREE.MathUtils.lerp(-0.46, 0.0, k);
      } else if (ch.approach === 'side_whip_right') {
        xHeadOff = THREE.MathUtils.lerp(0.46, 0.0, k);
      } else if (ch.approach === 'float_loom') {
        const slowK = 1 - Math.pow(1 - p / 0.16, 2);
        zHeadDist = THREE.MathUtils.lerp(farDist + 0.25, closeDist, slowK);
        yHeadOff = THREE.MathUtils.lerp(0.18, -0.03, slowK);
      }
    } else if (p < 0.85) {
      const holdP = (p - 0.16) / 0.69;
      zHeadDist = closeDist - holdP * 0.035 + Math.sin(t * 28) * 0.012;
      xHeadOff = Math.sin(t * 36) * 0.012;
      yHeadOff = -0.035 + Math.cos(t * 26) * 0.010;
      envImpact = 1.0 - holdP * 0.25;
    } else {
      const endP = (p - 0.85) / 0.15;
      zHeadDist = closeDist - 0.035 - endP * 0.03;
      envImpact = 0.75 * (1 - endP * 0.4);
    }

    // Clamp strictly outside near-clip plane even under tremor/lunge
    const finalHeadZ = -Math.max(0.28 + ch.snoutPadding, zHeadDist);
    // Align creature's +Z-facing head directly onto (xHeadOff, yHeadOff, finalHeadZ)
    rig.root.position.set(xHeadOff, yHeadOff - headOffsetY, finalHeadZ - headOffsetZ);
    rig.root.rotation.set(0, 0, 0);

    // Creature head/jaw expression
    const rigid = ch.approach === 'snap_cut' && ch.strobeHz === 0;
    const headPitch = rigid ? -0.08 : -0.10 + Math.sin(t * 22) * 0.06;
    const headYaw = rigid ? Math.sin(Math.floor(t * 6)) * 0.08 : Math.cos(t * 19) * 0.07;
    const headRoll = rigid
      ? ch.headTiltBias * this.seedTilt
      : ch.headTiltBias * this.seedTilt + Math.sin(t * 17) * 0.09;
    rig.head.rotation.set(headPitch, headYaw, headRoll);
    rig.jaw.rotation.x = Math.min(0.92, ch.jawMax * (0.65 + Math.abs(Math.sin(t * ch.jawRate)) * 0.45));

    // Distinct limb & torso threat framing
    const strikePulse = Math.sin(t * 18);
    if (ch.armReachPose === 'overhead_smash') {
      const smashK = Math.min(1, p * 4.2);
      rig.spine.rotation.set(THREE.MathUtils.lerp(-0.22, 0.32, smashK), 0, 0);
      rig.armL.rotation.set(THREE.MathUtils.lerp(-2.2, -1.05, smashK), -0.12, 0.25);
      rig.armR.rotation.set(THREE.MathUtils.lerp(-2.2, -1.05, smashK), 0.12, -0.25);
      rig.forearmL.rotation.x = -0.35;
      rig.forearmR.rotation.x = -0.35;
    } else if (ch.armReachPose === 'choke_grab') {
      rig.spine.rotation.set(0.18, 0, 0);
      rig.armL.rotation.set(-1.42 + strikePulse * 0.08, -0.28, 0.18);
      rig.armR.rotation.set(-1.42 - strikePulse * 0.08, 0.28, -0.18);
      rig.forearmL.rotation.x = -0.45;
      rig.forearmR.rotation.x = -0.45;
    } else if (ch.armReachPose === 'wing_spread') {
      rig.spine.rotation.set(0.14, Math.sin(t * 4) * 0.06, 0);
      rig.armL.rotation.set(-1.12, -0.48, 0.72 + strikePulse * 0.12);
      rig.armR.rotation.set(-1.12, 0.48, -0.72 - strikePulse * 0.12);
      rig.forearmL.rotation.x = -0.28;
      rig.forearmR.rotation.x = -0.28;
    } else if (ch.armReachPose === 'antler_ram') {
      rig.spine.rotation.set(0.36, 0, Math.sin(t * 24) * 0.06);
      rig.armL.rotation.set(-1.25, -0.22, 0.35);
      rig.armR.rotation.set(-1.25, 0.22, -0.35);
    } else {
      // claws_frame
      rig.spine.rotation.set(0.22, strikePulse * 0.06, 0);
      rig.armL.rotation.set(-1.34 + strikePulse * 0.16, -0.24, 0.28);
      rig.armR.rotation.set(-1.34 - strikePulse * 0.16, 0.24, -0.28);
      rig.forearmL.rotation.x = -0.48;
      rig.forearmR.rotation.x = -0.48;
    }

    // Spin/animate creature appendages cleanly (astrolabes, shards, filaments, gills)
    for (let i = 0; i < rig.extras.length; i++) {
      const ex = rig.extras[i];
      const mode = ex.userData.animMode as string | undefined;
      if (mode === 'spin_y') ex.rotation.y = t * 5.2 * (i % 2 === 0 ? 1 : -1);
      else if (mode === 'spin_z') ex.rotation.z = t * 4.8 * (i % 2 === 0 ? 1 : -1);
      else if (mode === 'wing_L') ex.rotation.y = 0.3 + Math.sin(t * 9 + i) * 0.35;
      else if (mode === 'wing_R') ex.rotation.y = -0.3 - Math.sin(t * 9 + i) * 0.35;
      else if (mode === 'tendril') ex.rotation.x = 0.2 + Math.sin(t * 14 + i) * 0.3;
    }

    // Horror lighting pulse synced cleanly to keyLight target
    this.keyLight.target.position.set(xHeadOff, yHeadOff, finalHeadZ);
    this.keyLight.target.updateMatrixWorld();
    const strobe = ch.strobeHz > 0 ? 0.72 + Math.abs(Math.sin(t * ch.strobeHz)) * 0.55 : 1.0;
    this.keyLight.intensity = ch.keyIntensity * strobe;
    this.rimLight.intensity = ch.rimIntensity * strobe;
    this.fillLight.intensity = 3.2 * (0.8 + 0.2 * strobe);

    // Controlled, dramatic cinematic camera reaction without excessive blur or distortion
    const pitchReact =
      ch.camPitchBias * Math.sin(Math.min(1, p * 4) * Math.PI * 0.5) +
      Math.sin(t * 42) * ch.camShakeAmp * envImpact;
    const yawReact = Math.cos(t * 36) * ch.camShakeAmp * 0.85 * envImpact;
    const rollReact =
      (ch.camRollAmp * this.seedTilt * Math.min(1, p * 3.5)) +
      Math.sin(t * 31) * ch.camShakeAmp * 1.1 * envImpact;
    const fovPunch = ch.fovPush * (1 - p * 0.35) * Math.min(1, p * 8);

    return {
      camPitchOffset: pitchReact,
      camYawOffset: yawReact,
      camRollOffset: rollReact,
      fovOffset: fovPunch,
      vignetteStrength: Math.min(1, 0.45 + envImpact * 0.55),
    };
  }

  update(dt: number): {
    active: boolean;
    camPitchOffset: number;
    camYawOffset: number;
    camRollOffset: number;
    fovOffset: number;
    vignetteStrength: number;
  } {
    if (!this.active) {
      return {
        active: false,
        camPitchOffset: 0,
        camYawOffset: 0,
        camRollOffset: 0,
        fovOffset: 0,
        vignetteStrength: 0,
      };
    }

    this.elapsed += dt;
    const p = this.elapsed / Math.max(0.1, this.duration);
    if (p >= 1) {
      this.clear();
      return {
        active: false,
        camPitchOffset: 0,
        camYawOffset: 0,
        camRollOffset: 0,
        fovOffset: 0,
        vignetteStrength: 0,
      };
    }

    const res = this.applyPoseAtProgress(p);
    return { active: true, ...res };
  }
}
