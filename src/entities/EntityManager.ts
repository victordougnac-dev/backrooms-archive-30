import * as THREE from 'three';
import { createEntityRig, stepEntityRigAnimation, type EntityRig } from './EntityModels.ts';
import { getEntityProfile, type EntityProfile } from './EntityProfiles.ts';
import type {
  BuiltLevelData,
  DifficultyMode,
  EntityAudioCue,
  EntityBehaviorState,
  EntityKind,
  EntitySnapshot,
  PlayerPresence,
  ThreatTier,
} from '../types.ts';

interface NoiseBeacon {
  x: number;
  z: number;
  radius: number;
  ttl: number;
}

interface NavGrid {
  dim: number;
  subStep: number;
  halfSpan: number;
  walkable: Uint8Array;
  clearancePenalty: Float32Array;
}

export interface EntityDamageEvent {
  damageEventId: string;
  targetId: string;
  entityId: number;
  entityKind: EntityKind;
  damageAmount: number;
  lethalStrike: boolean;
  threatTier: ThreatTier;
  slowFactor: number;
  slowDuration: number;
  staminaDrain: number;
  sanityLoss: number;
  batteryDrain: number;
  knockbackForce: number;
  attackerX: number;
  attackerZ: number;
}

interface EntityInstance {
  id: number;
  kind: EntityKind;
  profile: EntityProfile;
  isBoss: boolean;
  bossHp: number;
  bossMaxHp: number;
  defeated: boolean;
  rig: EntityRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  turnDelta: number;
  state: EntityBehaviorState;
  stunTimer: number;
  windupTimer: number;
  attackTimer: number;
  attackHitEvaluated: boolean;
  postAttackCd: number;
  targetPlayerId: string | null;
  investigateX: number;
  investigateZ: number;
  patrolTarget: { gx: number; gz: number } | null;
  path: Array<{ gx: number; gz: number }>;
  worldPath: Array<{ x: number; z: number }>;
  repathTimer: number;
  animPhase: number;
  prevStepHalf: number;
  elapsed: number;
  burnAccum: number;
  behaviorTimer: number;
  frozenByGaze: boolean;
  relocateTimer: number;
  idlePause: number;
  searchTimer: number;
  lostSightTimer: number;
  seenBehindTimer: number;
  blinkStepCd: number;
  breathCd: number;
  warningCd: number;
  vocalCd: number;
  alertCd: number;
  currentSpeed: number;
  lookTargetYaw: number;
  avoidSide: number;
  progressAnchorX: number;
  progressAnchorZ: number;
  progressTimer: number;
  stuckStrikes: number;
  recoveryTimer: number;
  recoveryYaw: number;
  tempBlockedSubCells: Map<number, number>;
  fleeTimer: number;
  fleeTargetX: number;
  fleeTargetZ: number;
  faceFlashAccum: number;
  fearedPlayers: Map<string, number>;
}

export interface EntityHitboxZones {
  head: { x: number; y: number; z: number; r: number };
  torso: { x: number; y: number; z: number; r: number };
  reachRadius: number;
}

function rayHitsSphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  sx: number,
  sy: number,
  sz: number,
  sr: number,
  maxDist: number,
): boolean {
  const lx = sx - ox;
  const ly = sy - oy;
  const lz = sz - oz;
  const proj = lx * dx + ly * dy + lz * dz;
  if (proj < 0.1 || proj > maxDist + sr) return false;
  const cx = ox + dx * proj - sx;
  const cy = oy + dy * proj - sy;
  const cz = oz + dz * proj - sz;
  return cx * cx + cy * cy + cz * cz <= sr * sr;
}

export interface EntityUpdateResult {
  nearestDistance: number;
  anyChasing: boolean;
  newlyAlerted: boolean;
  alertedKind: EntityKind | null;
  hitPlayer: boolean;
  hitPlayerIds: string[];
  damageEvents: EntityDamageEvent[];
  flashlightFlicker: number;
  flashlightScareEvents: Array<{ playerId: string; entityKind: EntityKind; entityName: string }>;
  nearbyScareableDist: number;
  nearbyScareableKind: EntityKind | null;
  hasBoss: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossDamaged: boolean;
  bossDefeated: boolean;
  audioCues: EntityAudioCue[];
}

function worldToGrid(x: number, z: number, gridSize: number, cellSize: number): { gx: number; gz: number } {
  const half = (gridSize * cellSize) / 2;
  return {
    gx: Math.max(0, Math.min(gridSize - 1, Math.floor((x + half) / cellSize))),
    gz: Math.max(0, Math.min(gridSize - 1, Math.floor((z + half) / cellSize))),
  };
}

function gridToWorld(gx: number, gz: number, gridSize: number, cellSize: number): { x: number; z: number } {
  const half = (gridSize * cellSize) / 2;
  return {
    x: gx * cellSize + cellSize * 0.5 - half,
    z: gz * cellSize + cellSize * 0.5 - half,
  };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class EntityManager {
  private entities: EntityInstance[] = [];
  private levelData: BuiltLevelData | null = null;
  private navGrid: NavGrid | null = null;
  private root: THREE.Group | null = null;
  private hitCooldowns = new Map<string, number>();
  private noiseBeacons: NoiseBeacon[] = [];
  private cachedWaterCells: Array<{ gx: number; gz: number }> = [];
  private cachedCornerCells: Array<{ gx: number; gz: number }> = [];
  private nextId = 1;
  private nextDamageSeq = 1;
  private astarGScore = new Float32Array(0);
  private astarClosed = new Uint8Array(0);
  private astarParent = new Int32Array(0);

  spawnForLevel(data: BuiltLevelData, parentRoot: THREE.Group): void {
    this.clear();
    this.levelData = data;
    this.root = parentRoot;
    this.navGrid = this.buildNavGrid(data);
    this.cachedWaterCells = data.walkableCells.filter((c) => data.grid[c.gz][c.gx] === 3);
    this.cachedCornerCells = data.walkableCells.filter(
      (c) =>
        data.grid[c.gz + 1]?.[c.gx] === 1 ||
        data.grid[c.gz - 1]?.[c.gx] === 1 ||
        data.grid[c.gz]?.[c.gx + 1] === 1 ||
        data.grid[c.gz]?.[c.gx - 1] === 1,
    );

    for (const sp of data.entitySpawns) {
      const isBoss = Boolean(sp.isBoss);
      const profile = getEntityProfile(sp.kind);
      const rig = createEntityRig(sp.kind);
      const floorY = sp.y ?? data.sampleFloorHeight(sp.x, sp.z);
      const safePos = this.findSafeNear(sp.x, sp.z, floorY, profile.colliderRadius, profile.colliderHeight);
      const yaw = Math.random() * Math.PI * 2;
      rig.root.position.set(safePos.x, safePos.y, safePos.z);
      rig.root.rotation.y = yaw;
      parentRoot.add(rig.root);

      this.entities.push({
        id: this.nextId++,
        kind: sp.kind,
        profile,
        isBoss,
        bossHp: isBoss ? 3 : 0,
        bossMaxHp: isBoss ? 3 : 0,
        defeated: false,
        rig,
        x: safePos.x,
        y: safePos.y,
        z: safePos.z,
        yaw,
        turnDelta: 0,
        state: data.definition.objective === 'escape_chase' ? 'chase' : 'patrol',
        stunTimer: 0,
        windupTimer: 0,
        attackTimer: 0,
        attackHitEvaluated: false,
        postAttackCd: 0,
        targetPlayerId: null,
        investigateX: safePos.x,
        investigateZ: safePos.z,
        patrolTarget: null,
        path: [],
        worldPath: [],
        repathTimer: Math.random() * 0.35,
        animPhase: Math.random() * Math.PI * 2,
        prevStepHalf: 0,
        elapsed: Math.random() * 10,
        burnAccum: 0,
        behaviorTimer: Math.random() * 4,
        frozenByGaze: false,
        relocateTimer: 6.5 + Math.random() * 7.5,
        idlePause: Math.random() * 1.4,
        searchTimer: 0,
        lostSightTimer: 0,
        seenBehindTimer: 0,
        blinkStepCd: 0,
        breathCd: 1.5 + Math.random() * 3.0,
        warningCd: 2.0 + Math.random() * 3.0,
        vocalCd: 1.2 + Math.random() * 2.5,
        alertCd: 0,
        currentSpeed: 0,
        lookTargetYaw: 0,
        avoidSide: (this.nextId % 2 === 0 ? 1 : -1),
        progressAnchorX: safePos.x,
        progressAnchorZ: safePos.z,
        progressTimer: 0,
        stuckStrikes: 0,
        recoveryTimer: 0,
        recoveryYaw: yaw,
        tempBlockedSubCells: new Map<number, number>(),
        fleeTimer: 0,
        fleeTargetX: safePos.x,
        fleeTargetZ: safePos.z,
        faceFlashAccum: 0,
        fearedPlayers: new Map<string, number>(),
      });
    }
  }

  private findSafeNear(x: number, z: number, y: number, r: number, h: number): { x: number; y: number; z: number } {
    if (!this.levelData || !this.entityCollides(x, z, y, r, h)) return { x, y, z };
    for (const c of this.levelData.walkableCells) {
      const wp = gridToWorld(c.gx, c.gz, this.levelData.gridSize, this.levelData.cellSize);
      const wy = this.levelData.sampleFloorHeight(wp.x, wp.z);
      if (Math.abs(wy - y) < 1.2 && !this.entityCollides(wp.x, wp.z, wy, r, h)) {
        return { x: wp.x, y: wy, z: wp.z };
      }
    }
    return { x, y, z };
  }

  notifyNoiseEvent(x: number, z: number, radius = 26): void {
    this.noiseBeacons.push({ x, z, radius, ttl: 7.5 });
  }

  getSnapshots(): EntitySnapshot[] {
    return this.entities.map((e) => ({
      id: e.id,
      kind: e.kind,
      isBoss: e.isBoss,
      x: e.x,
      y: e.y,
      z: e.z,
      yaw: e.yaw,
      state: e.state,
      animPhase: e.animPhase,
      bossHp: e.bossHp,
      defeated: e.defeated,
      targetPlayerId: e.targetPlayerId,
    }));
  }

  applySnapshots(snaps: EntitySnapshot[], dt = 0.05): void {
    const alpha = Math.min(1, 1 - Math.exp(-Math.max(0.001, dt) * 14));
    for (const s of snaps) {
      const ent = this.entities.find((e) => e.id === s.id);
      if (!ent) continue;
      ent.elapsed += dt;
      const dist = Math.hypot(s.x - ent.x, s.z - ent.z);
      ent.turnDelta = normalizeAngle(s.yaw - ent.yaw);
      if (dist > 7.5 || dt >= 0.4) {
        ent.x = s.x;
        ent.y = s.y;
        ent.z = s.z;
        ent.yaw = s.yaw;
      } else {
        ent.x += (s.x - ent.x) * alpha;
        ent.y += (s.y - ent.y) * alpha;
        ent.z += (s.z - ent.z) * alpha;
        ent.yaw = normalizeAngle(ent.yaw + ent.turnDelta * alpha);
      }
      ent.state = s.state;
      ent.animPhase = s.animPhase;
      ent.bossHp = s.bossHp;
      ent.defeated = s.defeated;
      ent.targetPlayerId = s.targetPlayerId;
      ent.rig.root.visible = !s.defeated;
      ent.rig.root.position.set(ent.x, ent.y, ent.z);
      ent.rig.root.rotation.y = ent.yaw;
      stepEntityRigAnimation(
        ent.rig,
        ent.animPhase,
        ent.state,
        ent.elapsed,
        ent.state === 'chase' || ent.state === 'flee' ? 1.0 : ent.state === 'idle' ? 0 : 0.6,
        ent.turnDelta,
        ent.frozenByGaze,
        ent.lookTargetYaw,
      );
    }
  }

  computeEntityHitboxes(ent: EntityInstance): EntityHitboxZones {
    const h = ent.profile.colliderHeight;
    const r = ent.profile.colliderRadius;
    const fx = Math.sin(ent.yaw);
    const fz = Math.cos(ent.yaw);
    const forwardShift = ent.profile.gait === 'quadruped' ? r * 0.9 : r * 0.25;
    const crouchShift = ent.state === 'stalk' ? -0.18 : 0;
    return {
      head: {
        x: ent.x + fx * forwardShift,
        y: ent.y + h * 0.85 + crouchShift,
        z: ent.z + fz * forwardShift,
        r: Math.max(0.26, r * 0.72),
      },
      torso: {
        x: ent.x + fx * (forwardShift * 0.3),
        y: ent.y + h * 0.52 + crouchShift * 0.5,
        z: ent.z + fz * (forwardShift * 0.3),
        r: Math.max(0.34, r * 1.05),
      },
      reachRadius: ent.profile.hitReach,
    };
  }

  getEntityCount(): number {
    return this.entities.length;
  }

  getBossStatus(): { hasBoss: boolean; hp: number; maxHp: number; defeated: boolean } {
    const boss = this.entities.find((e) => e.isBoss);
    if (!boss) return { hasBoss: false, hp: 0, maxHp: 0, defeated: false };
    return { hasBoss: true, hp: boss.bossHp, maxHp: boss.bossMaxHp, defeated: boss.defeated };
  }

  damageBoss(): boolean {
    const boss = this.entities.find((e) => e.isBoss && !e.defeated);
    if (!boss) return false;
    boss.bossHp = Math.max(0, boss.bossHp - 1);
    boss.state = 'stunned';
    boss.stunTimer = 2.6;
    if (boss.bossHp <= 0) {
      boss.defeated = true;
      boss.rig.root.visible = false;
    } else {
      this.relocateBossOnHit(boss);
    }
    return true;
  }

  private relocateBossOnHit(boss: EntityInstance): void {
    if (!this.levelData) return;
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const cands = this.levelData.walkableCells.filter((c) => {
      const wp = gridToWorld(c.gx, c.gz, gs, cs);
      const wy = this.levelData!.sampleFloorHeight(wp.x, wp.z);
      const d = Math.hypot(wp.x - boss.x, wp.z - boss.z);
      return d > 8 && d < 22 && !this.entityCollides(wp.x, wp.z, wy, boss.profile.colliderRadius, boss.profile.colliderHeight);
    });
    if (cands.length > 0) {
      const pick = cands[Math.floor(Math.random() * cands.length)];
      const wp = gridToWorld(pick.gx, pick.gz, gs, cs);
      boss.x = wp.x;
      boss.z = wp.z;
      boss.y = this.levelData.sampleFloorHeight(wp.x, wp.z);
      boss.rig.root.position.set(boss.x, boss.y, boss.z);
      boss.path = [];
      boss.worldPath = [];
    }
  }

  private pickFleeDestination(
    ent: EntityInstance,
    fromPlayer: PlayerPresence,
  ): { x: number; z: number; worldPath: Array<{ x: number; z: number }> } {
    if (!this.levelData) {
      const ang = Math.atan2(ent.x - fromPlayer.x, ent.z - fromPlayer.z);
      return { x: ent.x + Math.sin(ang) * 8, z: ent.z + Math.cos(ang) * 8, worldPath: [] };
    }
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const awayDx = ent.x - fromPlayer.x;
    const awayDz = ent.z - fromPlayer.z;
    const awayLen = Math.hypot(awayDx, awayDz);
    const ux = awayLen > 0.05 ? awayDx / awayLen : -Math.sin(ent.yaw);
    const uz = awayLen > 0.05 ? awayDz / awayLen : -Math.cos(ent.yaw);

    const scored: Array<{ x: number; z: number; score: number }> = [];
    for (const c of this.levelData.walkableCells) {
      const wp = gridToWorld(c.gx, c.gz, gs, cs);
      const wy = this.levelData.sampleFloorHeight(wp.x, wp.z);
      if (Math.abs(wy - ent.y) > 2.4) continue;
      if (this.entityCollides(wp.x, wp.z, wy, ent.profile.colliderRadius, ent.profile.colliderHeight)) continue;
      const distFromBlinder = Math.hypot(wp.x - fromPlayer.x, wp.z - fromPlayer.z);
      const distFromEnt = Math.hypot(wp.x - ent.x, wp.z - ent.z);
      if (distFromEnt < 2.2) continue;
      const dirDot = ((wp.x - ent.x) * ux + (wp.z - ent.z) * uz) / Math.max(0.5, distFromEnt);
      const idealDistScore = distFromBlinder <= 26 ? distFromBlinder : 26 - (distFromBlinder - 26) * 0.4;
      const score = idealDistScore + dirDot * 8.0;
      scored.push({ x: wp.x, z: wp.z, score });
    }
    scored.sort((a, b) => b.score - a.score);

    const maxTries = Math.min(3, scored.length);
    for (let i = 0; i < maxTries; i++) {
      const cand = scored[i];
      const worldPath = this.computeWorldPath(
        ent.x,
        ent.z,
        cand.x,
        cand.z,
        ent.profile.colliderRadius,
        ent.tempBlockedSubCells,
      );
      if (worldPath.length > 0) {
        return { x: cand.x, z: cand.z, worldPath };
      }
    }

    if (scored.length > 0) {
      return { x: scored[0].x, z: scored[0].z, worldPath: [] };
    }
    return { x: ent.x + ux * 8, z: ent.z + uz * 8, worldPath: [] };
  }

  clear(): void {
    if (this.root) {
      for (const e of this.entities) {
        this.root.remove(e.rig.root);
      }
    }
    this.entities = [];
    this.levelData = null;
    this.navGrid = null;
    this.hitCooldowns.clear();
    this.noiseBeacons = [];
    this.nextId = 1;
    this.nextDamageSeq = 1;
  }

  private buildNavGrid(data: BuiltLevelData): NavGrid {
    const subPerTile = data.cellSize > 4.2 ? 6 : 5;
    const dim = data.gridSize * subPerTile;
    const subStep = data.cellSize / subPerTile;
    const halfSpan = (data.gridSize * data.cellSize) * 0.5;
    const walkable = new Uint8Array(dim * dim);
    const clearancePenalty = new Float32Array(dim * dim);

    const prevLevelData = this.levelData;
    this.levelData = data;
    try {
      for (let sz = 0; sz < dim; sz++) {
        const gz = Math.floor(sz / subPerTile);
        const wz = (sz + 0.5) * subStep - halfSpan;
        for (let sx = 0; sx < dim; sx++) {
          const gx = Math.floor(sx / subPerTile);
          const tile = data.grid[gz]?.[gx];
          if (tile === 1 || tile === 2) continue;
          const wx = (sx + 0.5) * subStep - halfSpan;
          const fy = data.sampleFloorHeight(wx, wz);
          if (!this.entityCollides(wx, wz, fy, 0.34, 1.85, true)) {
            walkable[sz * dim + sx] = 1;
          }
        }
      }
    } finally {
      this.levelData = prevLevelData;
    }

    for (let sz = 0; sz < dim; sz++) {
      for (let sx = 0; sx < dim; sx++) {
        const idx = sz * dim + sx;
        if (!walkable[idx]) continue;
        let penalty = 0;
        if (
          sx <= 0 ||
          sx >= dim - 1 ||
          sz <= 0 ||
          sz >= dim - 1 ||
          !walkable[idx - 1] ||
          !walkable[idx + 1] ||
          !walkable[idx - dim] ||
          !walkable[idx + dim]
        ) {
          penalty += 1.65;
        } else if (
          !walkable[idx - dim - 1] ||
          !walkable[idx - dim + 1] ||
          !walkable[idx + dim - 1] ||
          !walkable[idx + dim + 1]
        ) {
          penalty += 0.65;
        }
        clearancePenalty[idx] = penalty;
      }
    }

    return { dim, subStep, halfSpan, walkable, clearancePenalty };
  }

  private worldToSub(x: number, z: number, nav: NavGrid): { sx: number; sz: number } {
    return {
      sx: Math.max(0, Math.min(nav.dim - 1, Math.floor((x + nav.halfSpan) / nav.subStep))),
      sz: Math.max(0, Math.min(nav.dim - 1, Math.floor((z + nav.halfSpan) / nav.subStep))),
    };
  }

  private subToWorld(sx: number, sz: number, nav: NavGrid): { x: number; z: number } {
    return {
      x: (sx + 0.5) * nav.subStep - nav.halfSpan,
      z: (sz + 0.5) * nav.subStep - nav.halfSpan,
    };
  }

  private nearestWalkableSub(sx: number, sz: number, nav: NavGrid, maxRad = 4): { sx: number; sz: number } | null {
    if (nav.walkable[sz * nav.dim + sx]) return { sx, sz };
    for (let rad = 1; rad <= maxRad; rad++) {
      let best: { sx: number; sz: number; dSq: number } | null = null;
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
          const nx = sx + dx;
          const nz = sz + dz;
          if (nx < 0 || nx >= nav.dim || nz < 0 || nz >= nav.dim) continue;
          if (!nav.walkable[nz * nav.dim + nx]) continue;
          const dSq = dx * dx + dz * dz;
          if (!best || dSq < best.dSq) best = { sx: nx, sz: nz, dSq };
        }
      }
      if (best) return { sx: best.sx, sz: best.sz };
    }
    return null;
  }

  /**
   * Swept-capsule corridor clearance check at body height against walls, furniture, poles,
   * crates, angled walls, floor continuity, and optionally closed doors.
   */
  segmentClearForRadius(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    radius: number,
    checkClosedDoors = true,
  ): boolean {
    if (!this.levelData) return false;
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 0.08) return true;
    const stepLen = Math.max(0.24, radius * 0.65);
    const steps = Math.max(2, Math.ceil(dist / stepLen));
    let prevY = this.levelData.sampleFloorHeight(ax, az);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const fy = this.levelData.sampleFloorHeight(px, pz);
      if (Math.abs(fy - prevY) > 0.95) return false;
      prevY = fy;
      if (this.entityCollides(px, pz, fy, radius, 1.85, !checkClosedDoors)) return false;
    }
    return true;
  }

  hasLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    if (!this.levelData) return false;
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.5) return true;

    const midY = (this.levelData.sampleFloorHeight(ax, az) + this.levelData.sampleFloorHeight(bx, bz)) * 0.5 + 1.1;
    const ccw = (p1x: number, p1z: number, p2x: number, p2z: number, p3x: number, p3z: number) =>
      (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x);

    // Closed facility doors block entity vision & flashlight line-of-sight (warp doors exempt)
    if (this.levelData.sharedDoors) {
      const halfW = Math.min(1.55, this.levelData.cellSize * 0.62) * 0.5 + 0.06;
      for (const sd of this.levelData.sharedDoors) {
        if (sd.open) continue;
        if (midY - 1.1 < sd.y - 0.5 || midY - 1.1 > sd.y + 2.35) continue;
        const ux = Math.cos(sd.baseYaw) * halfW;
        const uz = -Math.sin(sd.baseYaw) * halfW;
        const x1 = sd.x - ux;
        const z1 = sd.z - uz;
        const x2 = sd.x + ux;
        const z2 = sd.z + uz;
        if (ccw(ax, az, x1, z1, x2, z2) !== ccw(bx, bz, x1, z1, x2, z2) && ccw(ax, az, bx, bz, x1, z1) !== ccw(ax, az, bx, bz, x2, z2)) {
          return false;
        }
      }
    }

    if (this.levelData.solidBoxes) {
      for (const b of this.levelData.solidBoxes) {
        if (b.maxY - b.minY < 1.1 || midY < b.minY || midY > b.maxY) continue;
        let tmin = 0;
        let tmax = 1;
        const eps = 1e-6;
        if (Math.abs(dx) < eps) {
          if (ax < b.minX || ax > b.maxX) continue;
        } else {
          const inv = 1 / dx;
          let t1 = (b.minX - ax) * inv;
          let t2 = (b.maxX - ax) * inv;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }
        if (Math.abs(dz) < eps) {
          if (az < b.minZ || az > b.maxZ) continue;
        } else {
          const inv = 1 / dz;
          let t1 = (b.minZ - az) * inv;
          let t2 = (b.maxZ - az) * inv;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }
        if (tmin < tmax) return false;
      }
    }
    for (const cp of this.levelData.customPillars) {
      if (midY - 1.1 < cp.bottomY || midY - 1.1 > cp.bottomY + cp.height) continue;
      const lenSq = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((cp.x - ax) * dx + (cp.z - az) * dz) / Math.max(0.0001, lenSq)));
      const cx = ax + dx * t;
      const cz = az + dz * t;
      const r = cp.radius * 0.88;
      if ((cx - cp.x) ** 2 + (cz - cp.z) ** 2 < r * r) return false;
    }
    for (const aw of this.levelData.angledWalls) {
      if (midY - 1.1 < aw.bottomY - 0.5 || midY - 1.1 > aw.bottomY + aw.height) continue;
      if (
        ccw(ax, az, aw.x1, aw.z1, aw.x2, aw.z2) !== ccw(bx, bz, aw.x1, aw.z1, aw.x2, aw.z2) &&
        ccw(ax, az, bx, bz, aw.x1, aw.z1) !== ccw(ax, az, bx, bz, aw.x2, aw.z2)
      ) {
        return false;
      }
    }

    const steps = Math.ceil(dist / (this.levelData.cellSize * 0.35));
    const halfGrid = (this.levelData.gridSize * this.levelData.cellSize) * 0.5;
    const cs = this.levelData.cellSize;
    const gs = this.levelData.gridSize;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const gx = Math.max(0, Math.min(gs - 1, Math.floor((ax + dx * t + halfGrid) / cs)));
      const gz = Math.max(0, Math.min(gs - 1, Math.floor((az + dz * t + halfGrid) / cs)));
      const tile = this.levelData.grid[gz]?.[gx];
      if (tile === 1 || tile === 2) return false;
    }
    return true;
  }

  private closedDoorBlocksAt(wx: number, wz: number, floorY: number, r = 0.32): boolean {
    if (!this.levelData?.sharedDoors) return false;
    const halfW = Math.min(1.55, this.levelData.cellSize * 0.62) * 0.5;
    for (const sd of this.levelData.sharedDoors) {
      if (sd.open) continue;
      if (floorY + 1.8 < sd.y || floorY > sd.y + 2.25) continue;
      const ux = Math.cos(sd.baseYaw) * halfW;
      const uz = -Math.sin(sd.baseYaw) * halfW;
      const x1 = sd.x - ux;
      const z1 = sd.z - uz;
      const abx = ux * 2;
      const abz = uz * 2;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 0.001) continue;
      const t = Math.max(0, Math.min(1, ((wx - x1) * abx + (wz - z1) * abz) / lenSq));
      const cx = x1 + t * abx;
      const cz = z1 + t * abz;
      const hitR = r + 0.08;
      if ((wx - cx) ** 2 + (wz - cz) ** 2 < hitR * hitR) return true;
    }
    return false;
  }

  /**
   * Obstacle-aware octile A* on fine sub-cell NavGrid with dynamic door blocking,
   * temporary stuck-region avoidance, and capsule-width string-pull path smoothing.
   */
  private computeWorldPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    radius: number,
    tempBlocked?: Map<number, number>,
  ): Array<{ x: number; z: number }> {
    if (!this.levelData || !this.navGrid) return [];
    const nav = this.navGrid;
    const rawStart = this.worldToSub(startX, startZ, nav);
    const rawGoal = this.worldToSub(goalX, goalZ, nav);
    const start = this.nearestWalkableSub(rawStart.sx, rawStart.sz, nav, 5);
    const goal = this.nearestWalkableSub(rawGoal.sx, rawGoal.sz, nav, 5);
    if (!start || !goal) return [];
    if (start.sx === goal.sx && start.sz === goal.sz) {
      return [{ x: goalX, z: goalZ }];
    }

    // Fast path: if straight capsule sweep is completely clear, return single direct point
    if (this.segmentClearForRadius(startX, startZ, goalX, goalZ, radius + 0.04, true)) {
      return [{ x: goalX, z: goalZ }];
    }

    const dim = nav.dim;
    const total = dim * dim;
    const startIdx = start.sz * dim + start.sx;
    const goalIdx = goal.sz * dim + goal.sx;

    if (this.astarGScore.length < total) {
      this.astarGScore = new Float32Array(total);
      this.astarClosed = new Uint8Array(total);
      this.astarParent = new Int32Array(total);
    }
    const gScore = this.astarGScore;
    const closed = this.astarClosed;
    const parent = this.astarParent;
    gScore.fill(1e9, 0, total);
    closed.fill(0, 0, total);
    parent.fill(-1, 0, total);

    const heapIdx: number[] = [];
    const heapF: number[] = [];
    const pushHeap = (idx: number, f: number) => {
      let i = heapIdx.length;
      heapIdx.push(idx);
      heapF.push(f);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapIdx[i] = heapIdx[p];
        heapF[i] = heapF[p];
        i = p;
      }
      heapIdx[i] = idx;
      heapF[i] = f;
    };
    const popHeap = (): number => {
      const top = heapIdx[0];
      const lastI = heapIdx.pop()!;
      const lastF = heapF.pop()!;
      if (heapIdx.length > 0) {
        let i = 0;
        const len = heapIdx.length;
        while (true) {
          let best = i;
          let bestF = lastF;
          const l = i * 2 + 1;
          const r = l + 1;
          if (l < len && heapF[l] < bestF) {
            best = l;
            bestF = heapF[l];
          }
          if (r < len && heapF[r] < bestF) {
            best = r;
          }
          if (best === i) break;
          heapIdx[i] = heapIdx[best];
          heapF[i] = heapF[best];
          i = best;
        }
        heapIdx[i] = lastI;
        heapF[i] = lastF;
      }
      return top;
    };

    const octile = (ax: number, az: number, bx: number, bz: number) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return Math.max(dx, dz) + 0.41421356 * Math.min(dx, dz);
    };

    gScore[startIdx] = 0;
    pushHeap(startIdx, octile(start.sx, start.sz, goal.sx, goal.sz));

    let bestClosestIdx = startIdx;
    let bestClosestH = octile(start.sx, start.sz, goal.sx, goal.sz);
    let found = false;
    let expanded = 0;
    const maxExpand = 3600;
    const hasClosedDoors = (this.levelData.sharedDoors?.some((d) => !d.open)) ?? false;

    const dirs: ReadonlyArray<[number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.41421356],
      [-1, 1, 1.41421356],
      [1, -1, 1.41421356],
      [-1, -1, 1.41421356],
    ];

    while (heapIdx.length > 0 && expanded < maxExpand) {
      const cur = popHeap();
      if (closed[cur]) continue;
      closed[cur] = 1;
      expanded++;

      if (cur === goalIdx) {
        found = true;
        break;
      }

      const cx = cur % dim;
      const cz = Math.floor(cur / dim);
      const curW = this.subToWorld(cx, cz, nav);
      const curY = this.levelData.sampleFloorHeight(curW.x, curW.z);

      for (const [dx, dz, stepCost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx <= 0 || nx >= dim - 1 || nz <= 0 || nz >= dim - 1) continue;
        const nIdx = nz * dim + nx;
        if (closed[nIdx] || !nav.walkable[nIdx]) continue;
        if (dx !== 0 && dz !== 0) {
          // Strict corner-cutting prevention across furniture/poles/walls
          if (!nav.walkable[cz * dim + nx] || !nav.walkable[nz * dim + cx]) continue;
        }
        if (tempBlocked && tempBlocked.has(nIdx) && nIdx !== goalIdx) continue;

        const nW = this.subToWorld(nx, nz, nav);
        const nY = this.levelData.sampleFloorHeight(nW.x, nW.z);
        if (Math.abs(nY - curY) > 0.92) continue;
        if (hasClosedDoors && nIdx !== goalIdx && this.closedDoorBlocksAt(nW.x, nW.z, nY, 0.30)) continue;

        const tentG = gScore[cur] + stepCost + nav.clearancePenalty[nIdx];
        if (tentG < gScore[nIdx]) {
          gScore[nIdx] = tentG;
          parent[nIdx] = cur;
          const h = octile(nx, nz, goal.sx, goal.sz);
          if (h < bestClosestH) {
            bestClosestH = h;
            bestClosestIdx = nIdx;
          }
          pushHeap(nIdx, tentG + h * 1.15);
        }
      }
    }

    const endIdx = found ? goalIdx : bestClosestIdx;
    if (endIdx === startIdx) return [];

    const rawPts: Array<{ x: number; z: number }> = [];
    let trace = endIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tx = trace % dim;
      const tz = Math.floor(trace / dim);
      rawPts.push(this.subToWorld(tx, tz, nav));
      trace = parent[trace];
    }
    rawPts.reverse();
    if (found && rawPts.length > 0) {
      const gp = this.subToWorld(goal.sx, goal.sz, nav);
      if (this.segmentClearForRadius(gp.x, gp.z, goalX, goalZ, radius * 0.9, true)) {
        rawPts[rawPts.length - 1] = { x: goalX, z: goalZ };
      }
    }

    // String-pull smoothing: jump ahead along obstacle-free capsule corridors
    if (rawPts.length <= 2) return rawPts;
    const smoothed: Array<{ x: number; z: number }> = [];
    let anchorX = startX;
    let anchorZ = startZ;
    let i = 0;
    while (i < rawPts.length) {
      let furthest = i;
      const maxLook = Math.min(rawPts.length - 1, i + 12);
      for (let j = maxLook; j > i; j--) {
        if (this.segmentClearForRadius(anchorX, anchorZ, rawPts[j].x, rawPts[j].z, radius + 0.05, true)) {
          furthest = j;
          break;
        }
      }
      smoothed.push(rawPts[furthest]);
      anchorX = rawPts[furthest].x;
      anchorZ = rawPts[furthest].z;
      i = furthest + 1;
    }
    return smoothed;
  }

  /**
   * Local multi-whisker dynamic obstacle avoidance + entity-entity separation steering.
   * Prevents NPCs from clipping/getting hung on doorframes, chair legs, tables, poles, or each other.
   */
  private steerAroundObstacles(
    ent: EntityInstance,
    targetX: number,
    targetZ: number,
    distToTarget: number,
  ): { yaw: number; blockedAhead: boolean } {
    if (!this.levelData) return { yaw: ent.yaw, blockedAhead: false };
    const prof = ent.profile;
    const r = prof.colliderRadius;
    const h = prof.colliderHeight;
    const baseYaw = Math.atan2(targetX - ent.x, targetZ - ent.z);

    // Candidate steering offsets around desired heading (symmetric, weighted by avoidSide consistency)
    const side = ent.avoidSide >= 0 ? 1 : -1;
    const offsets = [
      0,
      0.34 * side,
      -0.34 * side,
      0.68 * side,
      -0.68 * side,
      1.06 * side,
      -1.06 * side,
      1.48 * side,
      -1.48 * side,
      1.98 * side,
      -1.98 * side,
    ];
    const maxFeeler = Math.min(1.65, Math.max(0.55, distToTarget));
    const feelerDists = maxFeeler > 1.05 ? [0.46, 0.92, maxFeeler] : [0.44, maxFeeler];

    let bestScore = -1e9;
    let bestYaw = baseYaw;
    let zeroOffsetBlocked = false;

    for (let oi = 0; oi < offsets.length; oi++) {
      const off = offsets[oi];
      const candYaw = normalizeAngle(baseYaw + off);
      const ux = Math.sin(candYaw);
      const uz = Math.cos(candYaw);

      let clearFrac = 1.0;
      let hitAny = false;
      for (let fi = 0; fi < feelerDists.length; fi++) {
        const fd = feelerDists[fi];
        const px = ent.x + ux * fd;
        const pz = ent.z + uz * fd;
        const fy = this.levelData.sampleFloorHeight(px, pz);
        if (Math.abs(fy - ent.y) > 0.95 || this.entityCollides(px, pz, fy, r, h)) {
          hitAny = true;
          clearFrac = fi === 0 ? 0.0 : feelerDists[fi - 1] / maxFeeler;
          break;
        }
        // Soft separation from other active entities
        for (const other of this.entities) {
          if (other === ent || other.defeated) continue;
          const minSep = r + other.profile.colliderRadius + 0.16;
          if ((px - other.x) ** 2 + (pz - other.z) ** 2 < minSep * minSep) {
            clearFrac = Math.min(clearFrac, Math.max(0.2, fd / maxFeeler - 0.25));
          }
        }
      }

      if (oi === 0) zeroOffsetBlocked = hitAny;

      const goalAlign = Math.cos(off);
      const turnContinuity = Math.cos(normalizeAngle(candYaw - ent.yaw)) * 0.22;
      const sideBias = off * side > 0 ? 0.08 : 0;
      const penalty = hitAny && clearFrac < 0.35 ? -2.4 : 0;
      const score = clearFrac * 1.95 + goalAlign * 1.35 + turnContinuity + sideBias + penalty;
      if (score > bestScore) {
        bestScore = score;
        bestYaw = candYaw;
      }
    }

    if (zeroOffsetBlocked) {
      const turnDiff = normalizeAngle(bestYaw - baseYaw);
      if (Math.abs(turnDiff) > 0.12) {
        ent.avoidSide = turnDiff >= 0 ? 1 : -1;
      }
    }
    return { yaw: bestYaw, blockedAhead: zeroOffsetBlocked };
  }

  /** Picks the widest clear escape bearing around an entity when pinned in a corner or chair pocket. */
  private findBestEscapeYaw(ent: EntityInstance): number {
    if (!this.levelData) return normalizeAngle(ent.yaw + Math.PI * 0.75);
    const r = ent.profile.colliderRadius;
    const h = ent.profile.colliderHeight;
    let bestYaw = normalizeAngle(ent.yaw + Math.PI * 0.75 * ent.avoidSide);
    let bestClear = -1;
    const probes = 12;
    for (let i = 0; i < probes; i++) {
      const ang = -Math.PI + (i / probes) * Math.PI * 2;
      const ux = Math.sin(ang);
      const uz = Math.cos(ang);
      let clearDist = 0;
      for (const d of [0.42, 0.85, 1.35, 1.85]) {
        const px = ent.x + ux * d;
        const pz = ent.z + uz * d;
        const fy = this.levelData.sampleFloorHeight(px, pz);
        if (Math.abs(fy - ent.y) > 0.95 || this.entityCollides(px, pz, fy, r, h)) break;
        clearDist = d;
      }
      const turnAwayBias = Math.abs(normalizeAngle(ang - ent.yaw)) > 0.85 ? 0.2 : 0;
      if (clearDist + turnAwayBias > bestClear) {
        bestClear = clearDist + turnAwayBias;
        bestYaw = ang;
      }
    }
    return bestYaw;
  }

  private findCoverPeekCell(
    ent: EntityInstance,
    target: PlayerPresence,
    players: PlayerPresence[],
    minDist: number,
    maxDist: number,
    requireOutOfFrustum: boolean,
  ): { gx: number; gz: number; x: number; z: number; path: Array<{ gx: number; gz: number }>; worldPath: Array<{ x: number; z: number }> } | null {
    if (!this.levelData) return null;
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const grid = this.levelData.grid;
    const cpY = target.y ?? this.levelData.sampleFloorHeight(target.x, target.z);

    const candidates: Array<{ gx: number; gz: number; x: number; z: number; score: number }> = [];
    for (const c of this.levelData.walkableCells) {
      const wp = gridToWorld(c.gx, c.gz, gs, cs);
      const ch = this.levelData.sampleFloorHeight(wp.x, wp.z);
      if (Math.abs(ch - cpY) > 1.25) continue;
      const cd = Math.hypot(wp.x - target.x, wp.z - target.z);
      if (cd < minDist || cd > maxDist) continue;
      if (this.entityCollides(wp.x, wp.z, ch, ent.profile.colliderRadius, ent.profile.colliderHeight)) continue;

      if (requireOutOfFrustum) {
        let seenOpen = false;
        for (const p of players) {
          const fl = Math.hypot(p.lookDirX, p.lookDirZ) || 1;
          const pd = Math.hypot(wp.x - p.x, wp.z - p.z) || 1;
          const cDot = ((wp.x - p.x) / pd) * (p.lookDirX / fl) + ((wp.z - p.z) / pd) * (p.lookDirZ / fl);
          if (p.lookDirY >= -0.26 && cDot > 0.28 && this.hasLineOfSight(wp.x, wp.z, p.x, p.z)) {
            seenOpen = true;
            break;
          }
        }
        if (seenOpen) continue;
      }

      // Count adjacent structural walls so stalkers hug corners, pillars, and doorways instead of empty room centers
      let wallAdj = 0;
      for (const [ox, oz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nt = grid[c.gz + oz]?.[c.gx + ox];
        if (nt === 1 || nt === 2) wallAdj++;
      }
      const stepDist = Math.hypot(wp.x - ent.x, wp.z - ent.z);
      const losFromTarget = this.hasLineOfSight(wp.x, wp.z, target.x, target.z);
      const score = (wallAdj > 0 ? 3.2 : 0) + (losFromTarget ? -1.4 : 1.8) - Math.abs(cd - (minDist + maxDist) * 0.45) * 0.25 - stepDist * 0.14;
      candidates.push({ gx: c.gx, gz: c.gz, x: wp.x, z: wp.z, score });
    }

    candidates.sort((a, b) => b.score - a.score);
    const limit = Math.min(8, candidates.length);
    for (let i = 0; i < limit; i++) {
      const cand = candidates[i];
      const worldPath = this.computeWorldPath(ent.x, ent.z, cand.x, cand.z, ent.profile.colliderRadius, ent.tempBlockedSubCells);
      if (worldPath.length > 0) {
        const path = worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
        return { gx: cand.gx, gz: cand.gz, x: cand.x, z: cand.z, path, worldPath };
      }
    }
    return null;
  }

  entityCollides(px: number, pz: number, floorY: number, r = 0.36, height = 2.0, ignoreDoors = false): boolean {
    if (!this.levelData) return true;
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const half = (gs * cs) / 2;

    if (!ignoreDoors && this.levelData.sharedDoors) {
      const halfW = Math.min(1.55, cs * 0.62) * 0.5;
      for (const sd of this.levelData.sharedDoors) {
        if (sd.open) continue;
        if (floorY + height < sd.y || floorY > sd.y + 2.25) continue;
        const ux = Math.cos(sd.baseYaw) * halfW;
        const uz = -Math.sin(sd.baseYaw) * halfW;
        const x1 = sd.x - ux;
        const z1 = sd.z - uz;
        const abx = ux * 2;
        const abz = uz * 2;
        const lenSq = abx * abx + abz * abz;
        if (lenSq < 0.001) continue;
        const t = Math.max(0, Math.min(1, ((px - x1) * abx + (pz - z1) * abz) / lenSq));
        const cx = x1 + t * abx;
        const cz = z1 + t * abz;
        const hitR = r + 0.08;
        if ((px - cx) ** 2 + (pz - cz) ** 2 < hitR * hitR) return true;
      }
    }

    for (const aw of this.levelData.angledWalls) {
      if (floorY + height < aw.bottomY || floorY > aw.bottomY + aw.height) continue;
      const abx = aw.x2 - aw.x1;
      const abz = aw.z2 - aw.z1;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 0.001) continue;
      const t = Math.max(0, Math.min(1, ((px - aw.x1) * abx + (pz - aw.z1) * abz) / lenSq));
      const cx = aw.x1 + t * abx;
      const cz = aw.z1 + t * abz;
      const hitR = r + aw.thickness * 0.5;
      if ((px - cx) ** 2 + (pz - cz) ** 2 < hitR * hitR) return true;
    }

    if (this.levelData.solidBoxes) {
      const eMinY = floorY + 0.14;
      const eMaxY = floorY + height;
      for (const b of this.levelData.solidBoxes) {
        if (eMaxY < b.minY || eMinY > b.maxY) continue;
        const cx = Math.max(b.minX, Math.min(px, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pz, b.maxZ));
        if ((px - cx) ** 2 + (pz - cz) ** 2 < r * r) return true;
      }
    }

    for (const cp of this.levelData.customPillars) {
      if (floorY + height < cp.bottomY || floorY > cp.bottomY + cp.height) continue;
      const hitR = r + cp.radius * 0.92;
      if ((px - cp.x) ** 2 + (pz - cp.z) ** 2 < hitR * hitR) return true;
    }

    const minGx = Math.floor((px - r + half) / cs);
    const maxGx = Math.floor((px + r + half) / cs);
    const minGz = Math.floor((pz - r + half) / cs);
    const maxGz = Math.floor((pz + r + half) / cs);
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (gx < 0 || gx >= gs || gz < 0 || gz >= gs) return true;
        const tile = this.levelData.grid[gz][gx];
        if (tile === 1 || tile === 2) {
          const boxMinX = gx * cs - half;
          const boxMinZ = gz * cs - half;
          const shrink = tile === 2 ? cs * 0.2 : 0;
          const closestX = Math.max(boxMinX + shrink, Math.min(px, boxMinX + cs - shrink));
          const closestZ = Math.max(boxMinZ + shrink, Math.min(pz, boxMinZ + cs - shrink));
          if ((px - closestX) ** 2 + (pz - closestZ) ** 2 < r * r) return true;
        }
      }
    }
    return false;
  }

  /** Single-player convenience wrapper routing cleanly into updateMultiPlayer */
  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerLookDir: THREE.Vector3,
    flashlightOn: boolean,
    isCrouching: boolean,
    isSprinting: boolean,
    isHiding: boolean,
    difficulty: DifficultyMode,
    lowHealth = false,
  ): EntityUpdateResult {
    const floorY = this.levelData ? this.levelData.sampleFloorHeight(playerX, playerZ) : 0;
    return this.updateMultiPlayer(
      dt,
      [
        {
          id: 'local',
          x: playerX,
          y: floorY,
          z: playerZ,
          lookDirX: playerLookDir.x,
          lookDirY: playerLookDir.y,
          lookDirZ: playerLookDir.z,
          flashlightOn,
          isCrouching,
          isSprinting,
          isHiding,
          lowHealth,
        },
      ],
      difficulty,
    );
  }

  /** Full up-to-4-player synchronized entity AI, obstacle-aware navigation, spatial cues, and grab kinematics */
  updateMultiPlayer(dt: number, players: PlayerPresence[], difficulty: DifficultyMode): EntityUpdateResult {
    const clampedPlayers = players.slice(0, 4);
    const bossStatus = this.getBossStatus();
    if (!this.levelData || this.entities.length === 0 || clampedPlayers.length === 0) {
      return {
        nearestDistance: 999,
        anyChasing: false,
        newlyAlerted: false,
        alertedKind: null,
        hitPlayer: false,
        hitPlayerIds: [],
        damageEvents: [],
        flashlightFlicker: 0,
        flashlightScareEvents: [],
        nearbyScareableDist: 999,
        nearbyScareableKind: null,
        hasBoss: bossStatus.hasBoss,
        bossHp: bossStatus.hp,
        bossMaxHp: bossStatus.maxHp,
        bossDamaged: false,
        bossDefeated: bossStatus.defeated,
        audioCues: [],
      };
    }

    // Decay hit cooldowns and acoustic beacons without per-frame array reallocations
    for (const [pid, cd] of this.hitCooldowns.entries()) {
      const rem = cd - dt;
      if (rem <= 0) this.hitCooldowns.delete(pid);
      else this.hitCooldowns.set(pid, rem);
    }
    for (let bi = this.noiseBeacons.length - 1; bi >= 0; bi--) {
      this.noiseBeacons[bi].ttl -= dt;
      if (this.noiseBeacons[bi].ttl <= 0) {
        this.noiseBeacons.splice(bi, 1);
      }
    }

    // Precompute player isolation (stragglers >12m from any ally trigger stealth/horror predation)
    const teamIsolated = new Uint8Array(clampedPlayers.length);
    if (clampedPlayers.length >= 2) {
      for (let i = 0; i < clampedPlayers.length; i++) {
        let minAlly = 999;
        for (let j = 0; j < clampedPlayers.length; j++) {
          if (i === j) continue;
          const d = Math.hypot(clampedPlayers[i].x - clampedPlayers[j].x, clampedPlayers[i].z - clampedPlayers[j].z);
          if (d < minAlly) minAlly = d;
        }
        if (minAlly > 12.0) teamIsolated[i] = 1;
      }
    }

    const cs = this.levelData.cellSize;
    const gs = this.levelData.gridSize;
    const speedMult =
      (difficulty === 'explorer' ? 0.72 : difficulty === 'nightmare' ? 1.24 : 1.0) *
      (1 + Math.min(0.24, Math.max(0, this.levelData.definition.id) * 0.008));

    let nearestDistance = 999;
    let anyChasing = false;
    let newlyAlerted = false;
    let alertedKind: EntityKind | null = null;
    const hitPlayerIds: string[] = [];
    const damageEvents: EntityDamageEvent[] = [];
    const flashlightScareEvents: Array<{ playerId: string; entityKind: EntityKind; entityName: string }> = [];
    let nearbyScareableDist = 999;
    let nearbyScareableKind: EntityKind | null = null;
    let bossDamaged = false;
    const audioCues: EntityAudioCue[] = [];

    const localListener = clampedPlayers[0];
    let repathsThisFrame = 0;

    for (const ent of this.entities) {
      if (ent.defeated) continue;
      const prof = ent.profile;
      ent.elapsed += dt;
      ent.breathCd -= dt;
      ent.warningCd -= dt;
      ent.vocalCd -= dt;
      if (ent.alertCd > 0) ent.alertCd -= dt;
      if (ent.postAttackCd > 0) ent.postAttackCd = Math.max(0, ent.postAttackCd - dt);
      if (ent.tempBlockedSubCells.size > 0) {
        for (const [k, ttl] of ent.tempBlockedSubCells.entries()) {
          const rem = ttl - dt;
          if (rem <= 0) ent.tempBlockedSubCells.delete(k);
          else ent.tempBlockedSubCells.set(k, rem);
        }
      }

      if (ent.fearedPlayers.size > 0) {
        for (const [fid, rem] of ent.fearedPlayers.entries()) {
          const nextRem = rem - dt;
          if (nextRem <= 0) ent.fearedPlayers.delete(fid);
          else ent.fearedPlayers.set(fid, nextRem);
        }
      }

      const entY = this.levelData.sampleFloorHeight(ent.x, ent.z);
      ent.y = entY;
      const hitboxes = this.computeEntityHitboxes(ent);
      const listenerOccluded = !this.hasLineOfSight(ent.x, ent.z, localListener.x, localListener.z);

      // Measure every player relative to this creature (closest distance, LOS, light-burn, gaze-lock, sound)
      let closestPlayer = clampedPlayers[0];
      let closestDist = 999;
      let anyObservingGaze = false;
      let burnBeamCount = 0;
      let burnIntensity = 0;
      let anyDirectLight = false;
      let faceFlashPlayer: PlayerPresence | null = null;
      let bestFaceFlashDist = 999;
      let bestTargetPlayer: PlayerPresence | null = null;
      let bestAggroScore = -1;
      let heardSource: { x: number; z: number; urgency: number } | null = null;

      for (let pi = 0; pi < clampedPlayers.length; pi++) {
        const p = clampedPlayers[pi];
        const pY = p.y ?? this.levelData.sampleFloorHeight(p.x, p.z);
        const dx = p.x - ent.x;
        const dz = p.z - ent.z;
        const dy = Math.abs(pY - entY);
        const dist = Math.hypot(dx, dz, dy);

        if (dist < closestDist) {
          closestDist = dist;
          closestPlayer = p;
        }
        if (dist < nearestDistance) nearestDistance = dist;

        const flatLookLen = Math.hypot(p.lookDirX, p.lookDirZ) || 1;
        const flatLookX = p.lookDirX / flatLookLen;
        const flatLookZ = p.lookDirZ / flatLookLen;
        const toEntX = (ent.x - p.x) / Math.max(0.1, dist);
        const toEntZ = (ent.z - p.z) / Math.max(0.1, dist);
        const lookDot = toEntX * flatLookX + toEntZ * flatLookZ;
        const lookingDown = p.lookDirY < -0.26;
        const los = this.hasLineOfSight(ent.x, ent.z, p.x, p.z);

        if (
          pi === 0 &&
          !ent.isBoss &&
          !prof.gazeFreeze &&
          ent.state !== 'flee' &&
          ent.state !== 'stunned' &&
          !p.isHiding &&
          !ent.fearedPlayers.has(p.id) &&
          los &&
          dist < 9.5 &&
          dy < 3.0 &&
          dist < nearbyScareableDist
        ) {
          nearbyScareableDist = dist;
          nearbyScareableKind = ent.kind;
        }

        // Gaze check across ALL connected players
        if (!p.isHiding && !lookingDown && los && lookDot > 0.36 && (p.flashlightOn || dist < 8.5)) {
          anyObservingGaze = true;
          if (!ent.isBoss && dist < 24 && lookDot > 0.25) {
            ent.seenBehindTimer = 8.0;
          }
        }

        // Anatomical multi-zone flashlight beam hit check (head weakpoint vs torso core vs extremities)
        const beamMax = ent.isBoss ? 14 : 12;
        if (p.flashlightOn && dist < beamMax && los) {
          const rayLen = Math.hypot(p.lookDirX, p.lookDirY, p.lookDirZ) || 1;
          const rdx = p.lookDirX / rayLen;
          const rdy = p.lookDirY / rayLen;
          const rdz = p.lookDirZ / rayLen;
          const eyeY = pY + (p.isCrouching ? 1.05 : 1.62);
          const headHit = rayHitsSphere(
            p.x, eyeY, p.z, rdx, rdy, rdz,
            hitboxes.head.x, hitboxes.head.y, hitboxes.head.z, hitboxes.head.r, beamMax,
          );
          const torsoHit = rayHitsSphere(
            p.x, eyeY, p.z, rdx, rdy, rdz,
            hitboxes.torso.x, hitboxes.torso.y, hitboxes.torso.z, hitboxes.torso.r, beamMax,
          );
          const aimDot = toEntX * p.lookDirX + toEntZ * p.lookDirZ;
          if (headHit || torsoHit || aimDot > 0.84) {
            anyDirectLight = true;
            if (prof.flashlightBurnSec > 0) {
              burnBeamCount += 1;
              if (headHit) burnIntensity += 1.45;
              else if (torsoHit) burnIntensity += (ent.isBoss || ent.kind === 'nave_warden' ? 1.35 : 1.05);
              else burnIntensity += 0.65;
            }
          }

          // Close-range (<= 2.5m) flashlight directly in the entity's face scares it away!
          const headFlatDist = Math.hypot(hitboxes.head.x - p.x, hitboxes.head.z - p.z);
          if (!ent.isBoss && !prof.gazeFreeze && !p.isHiding && Math.min(dist, headFlatDist) <= 2.55 && dy < 3.0) {
            const closeFaceHit =
              headHit ||
              rayHitsSphere(
                p.x, eyeY, p.z, rdx, rdy, rdz,
                hitboxes.head.x, hitboxes.head.y, hitboxes.head.z, Math.max(0.45, hitboxes.head.r * 1.65), 2.8,
              );
            const toHeadX = hitboxes.head.x - p.x;
            const toHeadY = hitboxes.head.y - eyeY;
            const toHeadZ = hitboxes.head.z - p.z;
            const toHeadLen = Math.hypot(toHeadX, toHeadY, toHeadZ) || 1;
            const headAimDot = (toHeadX * rdx + toHeadY * rdy + toHeadZ * rdz) / toHeadLen;
            const entFx = Math.sin(ent.yaw);
            const entFz = Math.cos(ent.yaw);
            const flatLenToP = Math.hypot(p.x - ent.x, p.z - ent.z) || 1;
            const faceDot = ((p.x - ent.x) * entFx + (p.z - ent.z) * entFz) / flatLenToP;
            const facingPlayer =
              faceDot > -0.15 ||
              ent.state === 'chase' ||
              ent.state === 'stalk' ||
              ent.state === 'windup' ||
              ent.state === 'attack';
            if ((closeFaceHit || headAimDot >= 0.84) && facingPlayer && dist < bestFaceFlashDist) {
              bestFaceFlashDist = dist;
              faceFlashPlayer = p;
            }
          }
        }

        if (p.isHiding && dist > 1.5) continue;
        if (ent.fearedPlayers.has(p.id)) continue;

        // Per-species sensory range evaluation + co-op isolation horror bonus
        let sightR = p.flashlightOn ? prof.sightRange : prof.darkSightRange;
        if (prof.bloodHound && p.lowHealth) sightR *= 1.45;
        if (teamIsolated[pi]) sightR *= 1.18;
        if (this.levelData.definition.objective === 'escape_chase') sightR = 999;

        const seesP = (dist <= sightR && dy < 4.5 && los) || this.levelData.definition.objective === 'escape_chase';
        const hearR = p.isSprinting
          ? prof.hearingSprintRange
          : p.isCrouching
            ? prof.hearingCrouchRange
            : prof.hearingWalkRange;
        const hearsP = dist <= hearR && dy < 4.5 && (!p.isCrouching || dist < prof.hearingCrouchRange);

        if (seesP) {
          let score = 200 - dist;
          if (ent.targetPlayerId === p.id) score += 8;
          if (p.lowHealth && prof.bloodHound) score += 16;
          if (teamIsolated[pi]) score += 22; // Stalking entities single out teammates who split up alone
          if (score > bestAggroScore) {
            bestAggroScore = score;
            bestTargetPlayer = p;
          }
        } else if (hearsP) {
          const urg = p.isSprinting ? 2 : 1;
          if (!heardSource || urg > heardSource.urgency) {
            heardSource = { x: p.x, z: p.z, urgency: urg };
          }
        }
      }

      // 0. Close-range (<= 2.5m) Flashlight in Monster Face -> Scared Flee & Temporary Chase Grace
      if (faceFlashPlayer && !ent.isBoss && !prof.gazeFreeze && ent.state !== 'stunned') {
        ent.faceFlashAccum += dt;
        if (ent.faceFlashAccum >= 0.12 && (ent.state !== 'flee' || ent.fleeTimer < 2.2)) {
          ent.faceFlashAccum = 0;
          ent.windupTimer = 0;
          ent.attackTimer = 0;
          ent.burnAccum = 0;
          ent.targetPlayerId = null;
          ent.lostSightTimer = 0;
          ent.fearedPlayers.set(faceFlashPlayer.id, 11.5 + Math.random() * 2.5);
          ent.state = 'flee';
          ent.fleeTimer = 4.4 + Math.random() * 1.8;
          const fleeDest = this.pickFleeDestination(ent, faceFlashPlayer);
          ent.fleeTargetX = fleeDest.x;
          ent.fleeTargetZ = fleeDest.z;
          ent.worldPath = fleeDest.worldPath;
          ent.path = fleeDest.worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
          ent.repathTimer = 0.65;
          ent.recoveryTimer = 0;
          flashlightScareEvents.push({
            playerId: faceFlashPlayer.id,
            entityKind: ent.kind,
            entityName: prof.name,
          });
          audioCues.push({
            entityId: ent.id,
            kind: ent.kind,
            cue: 'stun',
            x: ent.x,
            y: entY,
            z: ent.z,
            distance: closestDist,
            occluded: listenerOccluded,
          });
        }
      } else {
        ent.faceFlashAccum = Math.max(0, ent.faceFlashAccum - dt * 1.5);
      }

      // 1. Flashlight stun / Boss Chest-Core Damage (head/core accuracy + crossed teammate beams burn faster!)
      if (burnBeamCount > 0 && ent.state !== 'stunned' && ent.state !== 'flee' && prof.flashlightBurnSec > 0) {
        const avgZoneMult = burnIntensity / burnBeamCount;
        const focusMult = (1 + Math.max(0, burnBeamCount - 1) * 0.65) * avgZoneMult;
        ent.burnAccum += dt * focusMult;
        if (ent.burnAccum >= prof.flashlightBurnSec) {
          ent.state = 'stunned';
          ent.windupTimer = 0;
          ent.attackTimer = 0;
          ent.stunTimer = ent.isBoss ? 2.4 : 2.6;
          ent.burnAccum = 0;
          audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'stun', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          if (ent.isBoss) {
            ent.bossHp = Math.max(0, ent.bossHp - 1);
            bossDamaged = true;
            if (ent.bossHp <= 0) {
              ent.defeated = true;
              ent.rig.root.visible = false;
              continue;
            }
            this.relocateBossOnHit(ent);
          }
        }
      } else {
        ent.burnAccum = Math.max(0, ent.burnAccum - dt * 0.5);
      }

      // 2. Weeping-Angel Freeze (Showroom Mannequin: frozen if ANY player observes it, cancelling windup cleanly!)
      if (prof.gazeFreeze && !ent.isBoss) {
        ent.frozenByGaze = anyObservingGaze;
        if (anyObservingGaze) {
          ent.windupTimer = 0;
          ent.attackTimer = 0;
          if (ent.state === 'windup' || ent.state === 'attack') ent.state = 'stalk';
          ent.rig.root.position.set(ent.x, entY, ent.z);
          ent.rig.root.rotation.y = ent.yaw;
          stepEntityRigAnimation(ent.rig, ent.animPhase, ent.state, ent.elapsed, 0, 0, true);
          continue;
        }
      } else {
        ent.frozenByGaze = false;
      }

      if (ent.state === 'windup') {
        ent.windupTimer -= dt;
        const victim = clampedPlayers.find((p) => p.id === ent.targetPlayerId && !p.isHiding) ?? closestPlayer;
        const aimYaw = Math.atan2(victim.x - ent.x, victim.z - ent.z);
        const turnStep = normalizeAngle(aimYaw - ent.yaw);
        const maxTurn = Math.min(Math.abs(turnStep), prof.turnRate * 1.85 * dt) * Math.sign(turnStep);
        ent.yaw = normalizeAngle(ent.yaw + maxTurn);
        ent.lookTargetYaw = normalizeAngle(aimYaw - ent.yaw);
        ent.currentSpeed = 0;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'windup', ent.elapsed, 0, 0, false, ent.lookTargetYaw);

        if (ent.windupTimer <= 0) {
          ent.state = 'attack';
          ent.attackTimer = prof.combat.attackAnimDuration;
          ent.attackHitEvaluated = false;
          // Slight physical attack lunge forward bounded outside camera near plane
          const lungeStep = 0.36;
          const distToVictim = Math.hypot(victim.x - ent.x, victim.z - ent.z);
          const safeMin = Math.max(0.88, prof.colliderRadius + 0.44);
          if (distToVictim > safeMin + 0.08) {
            const actualStep = Math.min(lungeStep, distToVictim - safeMin);
            const lx = ent.x + Math.sin(ent.yaw) * actualStep;
            const lz = ent.z + Math.cos(ent.yaw) * actualStep;
            const ly = this.levelData.sampleFloorHeight(lx, lz);
            if (Math.abs(ly - entY) <= 0.95 && !this.entityCollides(lx, lz, ly, prof.colliderRadius, prof.colliderHeight)) {
              ent.x = lx;
              ent.z = lz;
              ent.y = ly;
            }
          }
        }
        continue;
      }

      if (ent.state === 'attack') {
        if (!ent.attackHitEvaluated) {
          ent.attackHitEvaluated = true;
          let struckAny = false;
          if (difficulty !== 'explorer') {
            const fx = Math.sin(ent.yaw);
            const fz = Math.cos(ent.yaw);
            for (const p of clampedPlayers) {
              if (p.isHiding || this.hitCooldowns.has(p.id)) continue;
              const pY = p.y ?? this.levelData.sampleFloorHeight(p.x, p.z);
              const dx = p.x - ent.x;
              const dz = p.z - ent.z;
              const d = Math.hypot(dx, dz);
              const dot = d > 0.05 ? (dx / d) * fx + (dz / d) * fz : 1;
              if (
                d <= prof.combat.strikeReach &&
                Math.abs(pY - entY) <= 1.85 &&
                dot >= prof.combat.strikeArcCos &&
                this.hasLineOfSight(ent.x, ent.z, p.x, p.z)
              ) {
                this.hitCooldowns.set(p.id, prof.combat.playerIFrameSec);
                hitPlayerIds.push(p.id);
                const damageEventId = `dmg-${this.nextDamageSeq++}-${ent.id}-${p.id}`;
                damageEvents.push({
                  damageEventId,
                  targetId: p.id,
                  entityId: ent.id,
                  entityKind: ent.kind,
                  damageAmount: prof.combat.damage,
                  lethalStrike: prof.combat.lethalStrike,
                  threatTier: prof.combat.threatTier,
                  slowFactor: prof.combat.slowFactor,
                  slowDuration: prof.combat.slowDuration,
                  staminaDrain: prof.combat.staminaDrain,
                  sanityLoss: prof.combat.sanityLoss,
                  batteryDrain: prof.combat.batteryDrain,
                  knockbackForce: prof.combat.knockbackForce,
                  attackerX: ent.x,
                  attackerZ: ent.z,
                });
                struckAny = true;
                ent.targetPlayerId = p.id;
                // Maintain clean standoff outside player camera near plane
                const safeMin = Math.max(0.88, prof.colliderRadius + 0.44);
                if (d < safeMin) {
                  const bx = d > 0.01 ? -dx / d : -fx;
                  const bz = d > 0.01 ? -dz / d : -fz;
                  const pushX = p.x + bx * safeMin;
                  const pushZ = p.z + bz * safeMin;
                  const pushY = this.levelData.sampleFloorHeight(pushX, pushZ);
                  if (!this.entityCollides(pushX, pushZ, pushY, prof.colliderRadius, prof.colliderHeight)) {
                    ent.x = pushX;
                    ent.z = pushZ;
                    ent.y = pushY;
                  }
                }
                break;
              }
            }
          }
          if (struckAny) {
            ent.postAttackCd = prof.combat.attackCooldown;
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'attack_swing', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          } else {
            ent.postAttackCd = Math.max(1.05, prof.combat.attackCooldown * 0.55);
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'attack_whiff', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        }

        ent.attackTimer -= dt;
        const victim = clampedPlayers.find((p) => p.id === ent.targetPlayerId) ?? closestPlayer;
        const aimYaw = Math.atan2(victim.x - ent.x, victim.z - ent.z);
        const turnStep = normalizeAngle(aimYaw - ent.yaw);
        const maxTurn = Math.min(Math.abs(turnStep), prof.turnRate * 1.2 * dt) * Math.sign(turnStep);
        ent.yaw = normalizeAngle(ent.yaw + maxTurn);
        ent.lookTargetYaw = normalizeAngle(aimYaw - ent.yaw);
        ent.currentSpeed = 0;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'attack', ent.elapsed, 0.25, 0, false, ent.lookTargetYaw);
        if (ent.attackTimer <= 0) {
          ent.state = bestTargetPlayer ? 'chase' : 'search';
          if (ent.state === 'search') ent.searchTimer = 4.2;
          ent.worldPath = [];
          ent.repathTimer = 0.05;
        }
        continue;
      }

      if (ent.state === 'stunned') {
        ent.stunTimer -= dt;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'stunned', ent.elapsed, 0, 0, false);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        if (ent.stunTimer <= 0) {
          ent.state = 'patrol';
          ent.currentSpeed = 0;
        }
        continue;
      }

      // 3. Path-Driven Cover/Doorway Stealth Stalking (physically routes via corridors when unobserved or player looks down — ZERO unfair warps!)
      if (ent.seenBehindTimer > 0) ent.seenBehindTimer = Math.max(0, ent.seenBehindTimer - dt);
      if (ent.blinkStepCd > 0) ent.blinkStepCd = Math.max(0, ent.blinkStepCd - dt);

      if (
        prof.lookAwayStalk &&
        !ent.isBoss &&
        !anyObservingGaze &&
        ent.seenBehindTimer > 0 &&
        ent.blinkStepCd <= 0 &&
        closestDist > 3.2 &&
        closestDist < 24 &&
        !closestPlayer.isHiding
      ) {
        const minCover = Math.max(2.6, closestDist - 6.0);
        const maxCover = Math.max(minCover + 1.2, closestDist - 1.3);
        const cover = this.findCoverPeekCell(ent, closestPlayer, clampedPlayers, minCover, maxCover, true);
        if (cover) {
          ent.investigateX = cover.x;
          ent.investigateZ = cover.z;
          ent.path = cover.path;
          ent.worldPath = cover.worldPath;
          ent.patrolTarget = { gx: cover.gx, gz: cover.gz };
          ent.blinkStepCd = 2.4;
          ent.seenBehindTimer = 0;
          ent.state = 'stalk';
          if (ent.vocalCd <= 0 && closestDist < 24) {
            ent.vocalCd = 2.6;
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'vocal', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        }
      }

      // 4. Cover-Corner Flank Patrol Routing (routes unseen through corridors toward doorway/corner cover instead of sitting idle in open rooms)
      if (!ent.isBoss && this.levelData.definition.objective !== 'escape_chase' && (ent.state === 'patrol' || ent.state === 'idle')) {
        ent.relocateTimer -= dt;
        if (ent.relocateTimer <= 0 && !anyObservingGaze && ent.blinkStepCd <= 0) {
          ent.relocateTimer = (prof.rarity === 'rare' ? 11.5 : 14.5) + Math.random() * 6.5;
          const coverPatrol = this.findCoverPeekCell(ent, closestPlayer, clampedPlayers, 10.5, 26.0, false);
          if (coverPatrol) {
            ent.patrolTarget = { gx: coverPatrol.gx, gz: coverPatrol.gz };
            ent.path = coverPatrol.path;
            ent.worldPath = coverPatrol.worldPath;
            ent.idlePause = 0;
            ent.state = 'patrol';
          }
        } else if (ent.relocateTimer <= 0 && anyObservingGaze) {
          ent.relocateTimer = 2.5;
        }
      }

      // 5. State Machine Transitions (patrol / idle / investigate / stalk / chase / search / return / flee)
      if (ent.state === 'flee') {
        ent.fleeTimer -= dt;
        if (bestTargetPlayer && ent.fleeTimer <= 2.8) {
          ent.lostSightTimer = 0;
          ent.targetPlayerId = bestTargetPlayer.id;
          ent.investigateX = bestTargetPlayer.x;
          ent.investigateZ = bestTargetPlayer.z;
          ent.state = 'chase';
          ent.worldPath = [];
          ent.repathTimer = 0.08;
        } else if (
          ent.fleeTimer <= 0 ||
          (Math.hypot(ent.fleeTargetX - ent.x, ent.fleeTargetZ - ent.z) < 1.0 && ent.worldPath.length === 0)
        ) {
          ent.state = 'patrol';
          ent.targetPlayerId = null;
          ent.patrolTarget = null;
          ent.worldPath = [];
          ent.repathTimer = 0.05;
          ent.idlePause = 0.35;
        }
      } else if (bestTargetPlayer) {
        ent.lostSightTimer = 0;
        ent.targetPlayerId = bestTargetPlayer.id;
        ent.investigateX = bestTargetPlayer.x;
        ent.investigateZ = bestTargetPlayer.z;
        if (ent.state !== 'chase') {
          ent.state = 'chase';
          if (ent.alertCd <= 0) {
            ent.alertCd = 2.2;
            if (!prof.gazeFreeze) {
              newlyAlerted = true;
              alertedKind = ent.kind;
            }
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'alert', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        }
      } else if (ent.state === 'chase' && this.levelData.definition.objective !== 'escape_chase') {
        ent.lostSightTimer += dt;
        if (ent.lostSightTimer > 1.6) {
          ent.state = 'search';
          ent.searchTimer = 4.8;
          ent.path = [];
          if (ent.vocalCd <= 0 && closestDist < 24) {
            ent.vocalCd = 3.0;
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'vocal', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        }
      } else if (ent.state === 'stalk') {
        if (anyObservingGaze && closestDist < 12) {
          // Player caught it moving toward a cover corner -> crouch-search / freeze check
          ent.state = 'search';
          ent.searchTimer = 2.4;
          ent.path = [];
        } else if (Math.hypot(ent.investigateX - ent.x, ent.investigateZ - ent.z) < 0.75 || ent.path.length === 0) {
          ent.state = 'search';
          ent.searchTimer = 3.2;
          ent.path = [];
        }
      } else if (ent.state === 'search') {
        ent.searchTimer -= dt;
        if (ent.searchTimer <= 0) {
          ent.state = 'return';
          ent.targetPlayerId = null;
          ent.path = [];
        }
      } else if (ent.state === 'patrol' || ent.state === 'idle' || ent.state === 'return') {
        // Check heard noises OR noise-beacon activations (switches/fuses/valves/doors)
        if (heardSource) {
          ent.state = 'investigate';
          ent.investigateX = heardSource.x;
          ent.investigateZ = heardSource.z;
          ent.path = [];
          if (ent.vocalCd <= 0 && closestDist < 26) {
            ent.vocalCd = 3.0;
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'vocal', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        } else if (prof.noiseBeaconSensitive && this.noiseBeacons.length > 0) {
          for (const b of this.noiseBeacons) {
            if (Math.hypot(b.x - ent.x, b.z - ent.z) <= b.radius) {
              ent.state = 'investigate';
              ent.investigateX = b.x;
              ent.investigateZ = b.z;
              ent.path = [];
              if (ent.vocalCd <= 0 && closestDist < 26) {
                ent.vocalCd = 3.2;
                audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'vocal', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
              }
              break;
            }
          }
        }
      } else if (ent.state === 'investigate') {
        if (Math.hypot(ent.investigateX - ent.x, ent.investigateZ - ent.z) < 1.15 || (ent.repathTimer > 0.2 && ent.path.length === 0)) {
          ent.state = 'search';
          ent.searchTimer = 3.5;
          if (ent.vocalCd <= 0 && closestDist < 24) {
            ent.vocalCd = 3.2;
            audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'vocal', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
          }
        }
      }

      if (ent.state === 'chase') anyChasing = true;

      // Ambient breathing & distant warning audio cues (spatially attenuated + wall/door occluded)
      if (ent.breathCd <= 0 && closestDist < 22) {
        ent.breathCd = (ent.state === 'chase' ? 1.4 : 2.9) + Math.random() * 1.4;
        audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'breathe', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
      }
      if (ent.warningCd <= 0 && closestDist < 24 && (ent.state === 'patrol' || ent.state === 'stalk' || ent.state === 'search')) {
        ent.warningCd = 4.6 + Math.random() * 3.0;
        audioCues.push({ entityId: ent.id, kind: ent.kind, cue: 'warning', x: ent.x, y: entY, z: ent.z, distance: closestDist, occluded: listenerOccluded });
      }

      // 6. Sub-cell Obstacle-Aware Pathfinding (navigates around chairs, tables, poles, furniture, doorframes & stuck regions)
      ent.repathTimer -= dt;
      if (ent.repathTimer <= 0 && repathsThisFrame >= 2 && ent.state !== 'chase' && ent.worldPath.length > 0) {
        ent.repathTimer = 0.07;
      } else if (ent.repathTimer <= 0) {
        repathsThisFrame += 1;
        ent.repathTimer = ent.state === 'chase' ? 0.34 : ent.state === 'flee' ? 0.65 : ent.state === 'stalk' ? 0.50 : 0.85;
        const entGrid = worldToGrid(ent.x, ent.z, gs, cs);
        const chasedPlayer = clampedPlayers.find((p) => p.id === ent.targetPlayerId) ?? closestPlayer;
        if (ent.state === 'flee') {
          ent.worldPath = this.computeWorldPath(
            ent.x,
            ent.z,
            ent.fleeTargetX,
            ent.fleeTargetZ,
            prof.colliderRadius,
            ent.tempBlockedSubCells,
          );
          ent.path = ent.worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
        } else if (ent.state === 'chase') {
          ent.worldPath = this.computeWorldPath(
            ent.x,
            ent.z,
            chasedPlayer.x,
            chasedPlayer.z,
            prof.colliderRadius,
            ent.tempBlockedSubCells,
          );
          ent.path = ent.worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
        } else if (ent.state === 'investigate' || ent.state === 'search' || ent.state === 'stalk') {
          ent.worldPath = this.computeWorldPath(
            ent.x,
            ent.z,
            ent.investigateX,
            ent.investigateZ,
            prof.colliderRadius,
            ent.tempBlockedSubCells,
          );
          ent.path = ent.worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
        } else {
          const targetWorld = ent.patrolTarget ? gridToWorld(ent.patrolTarget.gx, ent.patrolTarget.gz, gs, cs) : null;
          if (
            !ent.patrolTarget ||
            !targetWorld ||
            Math.hypot(ent.x - targetWorld.x, ent.z - targetWorld.z) < 0.72 ||
            ent.worldPath.length === 0
          ) {
            const cells = this.levelData.walkableCells;
            if (cells.length > 0) {
              // Aquatic/amphibious entities prefer wading tiles; others bias toward wall corners/doorways instead of center tiles
              const waterPool = prof.waterBoundBias ? this.cachedWaterCells : [];
              const cornerPool = waterPool.length > 0 ? waterPool : this.cachedCornerCells;
              const pool = cornerPool.length > 0 && Math.random() < 0.72 ? cornerPool : cells;
              for (let tryIdx = 0; tryIdx < 2; tryIdx++) {
                const cand = pool[Math.floor(Math.random() * pool.length)];
                const cW = gridToWorld(cand.gx, cand.gz, gs, cs);
                const cPath = this.computeWorldPath(ent.x, ent.z, cW.x, cW.z, prof.colliderRadius, ent.tempBlockedSubCells);
                if (cPath.length > 0) {
                  ent.patrolTarget = cand;
                  ent.worldPath = cPath;
                  ent.path = cPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
                  break;
                }
              }
              if (ent.state === 'return') ent.state = 'patrol';
              if (Math.random() < 0.38) ent.idlePause = 0.9 + Math.random() * 1.6;
            }
          } else if (targetWorld) {
            ent.worldPath = this.computeWorldPath(
              ent.x,
              ent.z,
              targetWorld.x,
              targetWorld.z,
              prof.colliderRadius,
              ent.tempBlockedSubCells,
            );
            ent.path = ent.worldPath.map((pt) => worldToGrid(pt.x, pt.z, gs, cs));
          }
          void entGrid;
        }
      }

      // Compute reactive head-track angle toward active threat/sound stimulus relative to body yaw
      const activeTarget = clampedPlayers.find((p) => p.id === ent.targetPlayerId) ?? closestPlayer;
      const focusX =
        ent.state === 'flee'
          ? ent.fleeTargetX
          : ent.state === 'investigate' || ent.state === 'search'
            ? ent.investigateX
            : activeTarget.x;
      const focusZ =
        ent.state === 'flee'
          ? ent.fleeTargetZ
          : ent.state === 'investigate' || ent.state === 'search'
            ? ent.investigateZ
            : activeTarget.z;
      const rawLookDiff = normalizeAngle(Math.atan2(focusX - ent.x, focusZ - ent.z) - ent.yaw);
      ent.lookTargetYaw = ent.state === 'patrol' || ent.state === 'idle' || ent.state === 'flee' ? rawLookDiff * 0.25 : rawLookDiff;

      // 7. Idle / Search scanning pause
      if ((ent.state === 'patrol' || ent.state === 'idle') && ent.idlePause > 0) {
        ent.idlePause -= dt;
        ent.state = 'idle';
        ent.currentSpeed = 0;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        const dyaw = Math.sin(ent.elapsed * 1.1) * 0.35 * dt;
        ent.yaw = normalizeAngle(ent.yaw + dyaw);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'idle', ent.elapsed, 0, dyaw, false, ent.lookTargetYaw);
        continue;
      } else if (ent.state === 'idle') {
        ent.state = 'patrol';
      }

      // 8. Steering, Dynamic Obstacle Avoidance, Stuck Detection & Grounded Movement
      const targetY = activeTarget.y ?? this.levelData.sampleFloorHeight(activeTarget.x, activeTarget.z);
      let moveX = activeTarget.x;
      let moveZ = activeTarget.z;

      const directTargetLos = this.hasLineOfSight(ent.x, ent.z, activeTarget.x, activeTarget.z);
      const directCapsuleClear =
        ent.state === 'chase' &&
        Math.abs(targetY - entY) <= 1.25 &&
        directTargetLos &&
        this.segmentClearForRadius(ent.x, ent.z, activeTarget.x, activeTarget.z, prof.colliderRadius + 0.05, true);

      if (directCapsuleClear) {
        moveX = activeTarget.x;
        moveZ = activeTarget.z;
      } else if (ent.worldPath.length > 0) {
        while (
          ent.worldPath.length > 1 &&
          Math.hypot(ent.worldPath[0].x - ent.x, ent.worldPath[0].z - ent.z) < 0.42
        ) {
          ent.worldPath.shift();
        }
        moveX = ent.worldPath[0].x;
        moveZ = ent.worldPath[0].z;
        if (Math.hypot(moveX - ent.x, moveZ - ent.z) < 0.34) {
          ent.worldPath.shift();
          if (ent.worldPath.length > 0) {
            moveX = ent.worldPath[0].x;
            moveZ = ent.worldPath[0].z;
          }
        }
      } else if (ent.state === 'flee') {
        moveX = ent.fleeTargetX;
        moveZ = ent.fleeTargetZ;
      } else if (ent.state === 'search') {
        // Scanning in place toward sound/doorway
        ent.currentSpeed = 0;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        const dyaw = Math.sin(ent.elapsed * 2.4) * 1.1 * dt;
        ent.yaw = normalizeAngle(ent.yaw + dyaw);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'search', ent.elapsed, 0.04, dyaw, false, ent.lookTargetYaw);
        continue;
      } else {
        ent.currentSpeed = 0;
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
        ent.repathTimer = Math.min(ent.repathTimer, 0.12);
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'idle', ent.elapsed, 0, 0, false, ent.lookTargetYaw);
        continue;
      }

      const mdx = moveX - ent.x;
      const mdz = moveZ - ent.z;
      const mlen = Math.hypot(mdx, mdz);

      let desiredSpeed =
        ent.state === 'flee'
          ? Math.max(prof.chaseSpeed * 1.06, prof.patrolSpeed * 1.55)
          : ent.state === 'chase'
            ? prof.chaseSpeed
            : ent.state === 'stalk'
              ? prof.stalkSpeed * (ent.seenBehindTimer > 0 ? 1.42 : 1.05)
              : ent.state === 'investigate'
                ? prof.stalkSpeed
                : prof.patrolSpeed;
      if (prof.darknessSurge && !closestPlayer.flashlightOn && ent.state !== 'flee') desiredSpeed *= 1.18;
      if (prof.lightShy && anyDirectLight && ent.state !== 'chase' && ent.state !== 'flee') desiredSpeed *= 0.72;
      if (this.levelData.definition.objective === 'escape_chase') desiredSpeed = Math.max(desiredSpeed, 3.6);
      if (ent.isBoss && ent.bossHp <= 1) desiredSpeed *= 1.16;

      const prevX = ent.x;
      const prevZ = ent.z;
      let attemptedMoveSpeed = 0;

      if (mlen > 0.04) {
        let targetYaw: number;
        if (ent.recoveryTimer > 0) {
          ent.recoveryTimer -= dt;
          targetYaw = ent.recoveryYaw;
        } else {
          const steered = this.steerAroundObstacles(ent, moveX, moveZ, mlen);
          targetYaw = steered.yaw;
        }

        const diff = normalizeAngle(targetYaw - ent.yaw);
        const turnMult = ent.state === 'flee' ? 1.85 : ent.recoveryTimer > 0 ? 1.55 : 1.15;
        const maxTurn = prof.turnRate * turnMult * dt;
        const deltaYaw = Math.max(-maxTurn, Math.min(maxTurn, diff));
        ent.yaw = normalizeAngle(ent.yaw + deltaYaw);
        ent.turnDelta = deltaYaw / Math.max(0.001, dt);

        // Smooth speed modulation on sharp turns; halt forward walk during sharp obstacle-recovery pivot
        const alignFactor = ent.recoveryTimer > 0 && Math.abs(diff) > 0.85
          ? 0.0
          : Math.max(0.28, Math.cos(diff * 0.55));
        const minCamStandoff =
          ent.kind === 'architect_zero'
            ? Math.max(1.22, prof.colliderRadius + 0.68)
            : Math.max(0.88, prof.colliderRadius + 0.46);
        const uxFace = Math.sin(ent.yaw);
        const uzFace = Math.cos(ent.yaw);
        const flatPlayerDist = Math.hypot(closestPlayer.x - ent.x, closestPlayer.z - ent.z);
        const snoutDist =
          prof.gait === 'quadruped'
            ? Math.hypot(closestPlayer.x - (ent.x + uxFace * 0.62), closestPlayer.z - (ent.z + uzFace * 0.62))
            : flatPlayerDist;
        const approachingInsideCamera =
          ent.state !== 'flee' &&
          (flatPlayerDist < minCamStandoff || (prof.gait === 'quadruped' && snoutDist < 0.84)) &&
          (closestPlayer.x - ent.x) * uxFace + (closestPlayer.z - ent.z) * uzFace > -0.15;
        const stepSpeed = approachingInsideCamera ? 0 : desiredSpeed * alignFactor * speedMult;
        attemptedMoveSpeed = approachingInsideCamera ? 0 : stepSpeed;

        if (stepSpeed > 0.001) {
          const step = Math.min(mlen, stepSpeed * dt);
          const ux = Math.sin(ent.yaw);
          const uz = Math.cos(ent.yaw);

          const nx = ent.x + ux * step;
          const nz = ent.z + uz * step;
          const nextFloorY = this.levelData.sampleFloorHeight(nx, nz);
          if (Math.abs(nextFloorY - entY) <= 0.95 && !this.entityCollides(nx, nz, nextFloorY, prof.colliderRadius, prof.colliderHeight)) {
            ent.x = nx;
            ent.z = nz;
          } else {
            // Try clean axis slides first, then rotated tangent slides so NPCs glide smoothly along walls/tables/poles
            let movedSlide = false;
            const fxOnly = this.levelData.sampleFloorHeight(nx, ent.z);
            if (Math.abs(fxOnly - entY) <= 0.95 && !this.entityCollides(nx, ent.z, fxOnly, prof.colliderRadius, prof.colliderHeight)) {
              ent.x = nx;
              movedSlide = true;
            }
            const fzOnly = this.levelData.sampleFloorHeight(ent.x, nz);
            if (Math.abs(fzOnly - entY) <= 0.95 && !this.entityCollides(ent.x, nz, fzOnly, prof.colliderRadius, prof.colliderHeight)) {
              ent.z = nz;
              movedSlide = true;
            }
            if (!movedSlide) {
              const s = ent.avoidSide >= 0 ? 1 : -1;
              for (const angOff of [0.58 * s, -0.58 * s, 1.05 * s, -1.05 * s]) {
                const syaw = ent.yaw + angOff;
                const sx = ent.x + Math.sin(syaw) * step * 0.72;
                const sz = ent.z + Math.cos(syaw) * step * 0.72;
                const sfy = this.levelData.sampleFloorHeight(sx, sz);
                if (Math.abs(sfy - entY) <= 0.95 && !this.entityCollides(sx, sz, sfy, prof.colliderRadius, prof.colliderHeight)) {
                  ent.x = sx;
                  ent.z = sz;
                  break;
                }
              }
            }
          }
        }
      } else {
        ent.turnDelta = 0;
      }

      // Compute true ground displacement speed -> ZERO foot sliding or walking-in-place against objects!
      const actualDisp = Math.hypot(ent.x - prevX, ent.z - prevZ);
      const actualSpeed = dt > 0.0001 ? actualDisp / dt : 0;
      ent.currentSpeed = actualSpeed;

      // Continuous Progress Monitor & Automatic Stuck Detection / Recovery
      if (attemptedMoveSpeed > 0.15) {
        ent.progressTimer += dt;
        if (ent.progressTimer >= 0.32) {
          const netMoved = Math.hypot(ent.x - ent.progressAnchorX, ent.z - ent.progressAnchorZ);
          const expectedMin = Math.max(0.08, attemptedMoveSpeed * ent.progressTimer * 0.22);
          ent.progressAnchorX = ent.x;
          ent.progressAnchorZ = ent.z;
          ent.progressTimer = 0;

          if (netMoved < expectedMin) {
            ent.stuckStrikes += 1;
            ent.currentSpeed = 0;
            // Mark jammed obstacle sub-cell ahead temporarily so A* routes cleanly around it
            if (this.navGrid) {
              const nav = this.navGrid;
              const blockAhead = this.worldToSub(ent.x + Math.sin(ent.yaw) * 0.58, ent.z + Math.cos(ent.yaw) * 0.58, nav);
              const bIdx = blockAhead.sz * nav.dim + blockAhead.sx;
              const selfSub = this.worldToSub(ent.x, ent.z, nav);
              if (blockAhead.sx !== selfSub.sx || blockAhead.sz !== selfSub.sz) {
                ent.tempBlockedSubCells.set(bIdx, 5.0);
              }
            }

            // Stop pushing, select open escape direction, flip avoidance preference, & force immediate repath
            ent.avoidSide = -ent.avoidSide;
            ent.recoveryYaw = this.findBestEscapeYaw(ent);
            ent.recoveryTimer = 0.45;
            ent.worldPath = [];
            ent.repathTimer = 0;

            if ((ent.state === 'patrol' || ent.state === 'return') && ent.stuckStrikes >= 3) {
              ent.patrolTarget = null;
              ent.stuckStrikes = 0;
            }
          } else if (netMoved >= expectedMin * 1.45) {
            ent.stuckStrikes = 0;
          }
        }
      } else {
        ent.progressAnchorX = ent.x;
        ent.progressAnchorZ = ent.z;
        ent.progressTimer = 0;
      }

      // Stride cadence locked strictly to true physical displacement
      const strideFactor = prof.gait === 'quadruped' ? 2.8 : 2.35;
      ent.animPhase += ent.currentSpeed * strideFactor * dt;

      // Synced footstep audio pulse at each foot strike half-cycle
      const stepHalf = Math.floor(ent.animPhase / Math.PI);
      const speedRatio = ent.currentSpeed / Math.max(0.5, prof.chaseSpeed);
      if (stepHalf !== ent.prevStepHalf) {
        ent.prevStepHalf = stepHalf;
        if (closestDist < 22 && ent.currentSpeed > 0.35) {
          audioCues.push({
            entityId: ent.id,
            kind: ent.kind,
            cue: 'footstep',
            x: ent.x,
            y: entY,
            z: ent.z,
            distance: closestDist,
            occluded: listenerOccluded,
            speedRatio,
          });
        }
      }

      const newY = this.levelData.sampleFloorHeight(ent.x, ent.z);
      ent.y = newY;
      ent.rig.root.position.set(ent.x, newY, ent.z);
      ent.rig.root.rotation.y = ent.yaw;
      stepEntityRigAnimation(
        ent.rig,
        ent.animPhase,
        ent.currentSpeed < 0.06 && ent.recoveryTimer <= 0 ? 'idle' : ent.state,
        ent.elapsed,
        speedRatio,
        ent.turnDelta,
        false,
        ent.lookTargetYaw,
      );

      // 9. Telegraphed Attack Initiation (physical contact alone never deals instant death)
      const canInitiateAttack =
        ent.postAttackCd <= 0 &&
        difficulty !== 'explorer' &&
        (ent.state === 'chase' ||
          ent.state === 'stalk' ||
          (prof.combat.proximityTriggered && (ent.state === 'patrol' || ent.state === 'investigate' || ent.state === 'search')));
      if (canInitiateAttack) {
        for (const p of clampedPlayers) {
          if (p.isHiding || this.hitCooldowns.has(p.id) || ent.fearedPlayers.has(p.id)) continue;
          const pY = p.y ?? this.levelData.sampleFloorHeight(p.x, p.z);
          if (
            Math.hypot(p.x - ent.x, p.z - ent.z) <= prof.combat.triggerRange &&
            Math.abs(pY - newY) <= 1.85 &&
            this.hasLineOfSight(ent.x, ent.z, p.x, p.z)
          ) {
            ent.state = 'windup';
            ent.windupTimer = prof.combat.windupDuration;
            ent.attackHitEvaluated = false;
            ent.targetPlayerId = p.id;
            ent.yaw = Math.atan2(p.x - ent.x, p.z - ent.z);
            ent.rig.root.position.set(ent.x, ent.y, ent.z);
            ent.rig.root.rotation.y = ent.yaw;
            stepEntityRigAnimation(ent.rig, ent.animPhase, 'windup', ent.elapsed, 0, 0, false, 0);
            audioCues.push({
              entityId: ent.id,
              kind: ent.kind,
              cue: 'telegraph',
              x: ent.x,
              y: ent.y,
              z: ent.z,
              distance: closestDist,
              occluded: listenerOccluded,
            });
            break;
          }
        }
      }
    }

    const latestBoss = this.getBossStatus();
    const flashlightFlicker = nearestDistance < 14 ? Math.max(0, 1 - nearestDistance / 14) : 0;

    return {
      nearestDistance,
      anyChasing,
      newlyAlerted,
      alertedKind,
      hitPlayer: hitPlayerIds.length > 0,
      hitPlayerIds,
      damageEvents,
      flashlightFlicker,
      flashlightScareEvents,
      nearbyScareableDist,
      nearbyScareableKind,
      hasBoss: bossStatus.hasBoss,
      bossHp: latestBoss.hp,
      bossMaxHp: latestBoss.maxHp,
      bossDamaged,
      bossDefeated: latestBoss.defeated,
      audioCues,
    };
  }

  /** Prevents the player capsule and near camera plane from clipping inside physical entity bodies or forward quadruped snouts. */
  resolvePlayerSeparation(x: number, y: number, z: number, playerRadius = 0.36): { x: number; z: number } {
    if (!this.levelData || this.entities.length === 0) return { x, z };
    let outX = x;
    let outZ = z;

    for (const ent of this.entities) {
      if (ent.defeated) continue;
      const prof = getEntityProfile(ent.kind);
      const entY = this.levelData.sampleFloorHeight(ent.x, ent.z);
      if (y > entY + prof.colliderHeight + 0.55 || y + 1.85 < entY - 0.35) continue;

      const bodyRadius =
        ent.kind === 'architect_zero'
          ? Math.max(0.76, prof.colliderRadius + 0.24)
          : Math.max(0.46, prof.colliderRadius + 0.08);
      const zones: Array<{ cx: number; cz: number; minSep: number }> = [
        { cx: ent.x, cz: ent.z, minSep: bodyRadius + playerRadius },
      ];
      if (prof.gait === 'quadruped') {
        zones.push({
          cx: ent.x + Math.sin(ent.yaw) * 0.62,
          cz: ent.z + Math.cos(ent.yaw) * 0.62,
          minSep: 0.44 + playerRadius,
        });
      }

      for (const zone of zones) {
        const dx = outX - zone.cx;
        const dz = outZ - zone.cz;
        const dist = Math.hypot(dx, dz);
        if (dist < zone.minSep) {
          const nx = dist > 0.0001 ? dx / dist : Math.sin(ent.yaw);
          const nz = dist > 0.0001 ? dz / dist : Math.cos(ent.yaw);
          const candX = zone.cx + nx * zone.minSep;
          const candZ = zone.cz + nz * zone.minSep;
          if (!this.entityCollides(candX, candZ, y, 0.34, 1.8)) {
            outX = candX;
            outZ = candZ;
          }
        }
      }
    }

    return { x: outX, z: outZ };
  }
}
