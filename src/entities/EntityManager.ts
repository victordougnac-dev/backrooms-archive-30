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
} from '../types.ts';

interface NoiseBeacon {
  x: number;
  z: number;
  radius: number;
  ttl: number;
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
  targetPlayerId: string | null;
  investigateX: number;
  investigateZ: number;
  patrolTarget: { gx: number; gz: number } | null;
  path: Array<{ gx: number; gz: number }>;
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
  flashlightFlicker: number;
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
  private root: THREE.Group | null = null;
  private hitCooldowns = new Map<string, number>();
  private noiseBeacons: NoiseBeacon[] = [];
  private nextId = 1;

  spawnForLevel(data: BuiltLevelData, parentRoot: THREE.Group): void {
    this.clear();
    this.levelData = data;
    this.root = parentRoot;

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
        targetPlayerId: null,
        investigateX: safePos.x,
        investigateZ: safePos.z,
        patrolTarget: null,
        path: [],
        repathTimer: Math.random() * 0.4,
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
        ent.state === 'chase' ? 1.0 : ent.state === 'idle' ? 0 : 0.6,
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
    }
  }

  clear(): void {
    if (this.root) {
      for (const e of this.entities) {
        this.root.remove(e.rig.root);
      }
    }
    this.entities = [];
    this.levelData = null;
    this.hitCooldowns.clear();
    this.noiseBeacons = [];
    this.nextId = 1;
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

  private computePath(start: { gx: number; gz: number }, goal: { gx: number; gz: number }): Array<{ gx: number; gz: number }> {
    if (!this.levelData) return [];
    const n = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const grid = this.levelData.grid;
    const floorH = this.levelData.floorH;
    if (start.gx === goal.gx && start.gz === goal.gz) return [];

    // Closed facility doors block path traversal unless the goal itself sits on the doorway
    let closedDoorCells: Set<number> | null = null;
    if (this.levelData.sharedDoors) {
      for (const sd of this.levelData.sharedDoors) {
        if (sd.open) continue;
        if (!closedDoorCells) closedDoorCells = new Set<number>();
        const g = worldToGrid(sd.x, sd.z, n, cs);
        closedDoorCells.add(g.gz * n + g.gx);
      }
    }

    const visited = new Uint8Array(n * n);
    const parent = new Int32Array(n * n).fill(-1);
    const queue: number[] = [];
    const startIdx = start.gz * n + start.gx;
    const goalIdx = goal.gz * n + goal.gx;

    visited[startIdx] = 1;
    queue.push(startIdx);

    let found = false;
    let head = 0;
    while (head < queue.length && head < 820) {
      const cur = queue[head++];
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const cx = cur % n;
      const cz = Math.floor(cur / n);
      const ch = floorH[cz][cx];
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx <= 0 || nx >= n - 1 || nz <= 0 || nz >= n - 1) continue;
        const t = grid[nz][nx];
        if (t === 1 || t === 2) continue;
        if (Math.abs(floorH[nz][nx] - ch) > 1.25) continue;
        const nIdx = nz * n + nx;
        if (closedDoorCells && closedDoorCells.has(nIdx) && nIdx !== goalIdx) continue;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        queue.push(nIdx);
      }
    }

    if (!found) return [];
    const result: Array<{ gx: number; gz: number }> = [];
    let trace = goalIdx;
    while (trace !== -1 && trace !== startIdx) {
      result.push({ gx: trace % n, gz: Math.floor(trace / n) });
      trace = parent[trace];
    }
    result.reverse();
    return result;
  }

  private findCoverPeekCell(
    ent: EntityInstance,
    target: PlayerPresence,
    players: PlayerPresence[],
    minDist: number,
    maxDist: number,
    requireOutOfFrustum: boolean,
  ): { gx: number; gz: number; x: number; z: number; path: Array<{ gx: number; gz: number }> } | null {
    if (!this.levelData) return null;
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const grid = this.levelData.grid;
    const cpY = target.y ?? this.levelData.sampleFloorHeight(target.x, target.z);
    const entGrid = worldToGrid(ent.x, ent.z, gs, cs);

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
      const path = this.computePath(entGrid, { gx: cand.gx, gz: cand.gz });
      if (path.length > 0) {
        return { gx: cand.gx, gz: cand.gz, x: cand.x, z: cand.z, path };
      }
    }
    return null;
  }

  entityCollides(px: number, pz: number, floorY: number, r = 0.36, height = 2.0): boolean {
    if (!this.levelData) return true;
    const gs = this.levelData.gridSize;
    const cs = this.levelData.cellSize;
    const half = (gs * cs) / 2;

    if (this.levelData.sharedDoors) {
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

  /** Full up-to-4-player synchronized entity AI, spatial audio cues, and procedural skeletal kinematics */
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
        flashlightFlicker: 0,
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
    let bossDamaged = false;
    const audioCues: EntityAudioCue[] = [];

    const localListener = clampedPlayers[0];

    for (const ent of this.entities) {
      if (ent.defeated) continue;
      const prof = ent.profile;
      ent.elapsed += dt;
      ent.breathCd -= dt;
      ent.warningCd -= dt;
      ent.vocalCd -= dt;
      if (ent.alertCd > 0) ent.alertCd -= dt;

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
        }

        if (p.isHiding && dist > 1.5) continue;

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

      // 1. Flashlight stun / Boss Chest-Core Damage (head/core accuracy + crossed teammate beams burn faster!)
      if (burnBeamCount > 0 && ent.state !== 'stunned' && prof.flashlightBurnSec > 0) {
        const avgZoneMult = burnIntensity / burnBeamCount;
        const focusMult = (1 + Math.max(0, burnBeamCount - 1) * 0.65) * avgZoneMult;
        ent.burnAccum += dt * focusMult;
        if (ent.burnAccum >= prof.flashlightBurnSec) {
          ent.state = 'stunned';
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

      if (ent.state === 'stunned') {
        ent.stunTimer -= dt;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'stunned', ent.elapsed, 0, 0, false);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        if (ent.stunTimer <= 0) {
          ent.state = 'patrol';
          ent.currentSpeed = 0;
        }
        continue;
      }

      // 2. Weeping-Angel Freeze (Showroom Mannequin: frozen if ANY player observes it!)
      if (prof.gazeFreeze && !ent.isBoss) {
        ent.frozenByGaze = anyObservingGaze;
        if (anyObservingGaze) {
          ent.rig.root.position.set(ent.x, entY, ent.z);
          ent.rig.root.rotation.y = ent.yaw;
          stepEntityRigAnimation(ent.rig, ent.animPhase, ent.state, ent.elapsed, 0, 0, true);
          continue;
        }
      } else {
        ent.frozenByGaze = false;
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
            ent.idlePause = 0;
            ent.state = 'patrol';
          }
        } else if (ent.relocateTimer <= 0 && anyObservingGaze) {
          ent.relocateTimer = 2.5;
        }
      }

      // 5. State Machine Transitions (patrol / idle / investigate / stalk / chase / search / return)
      if (bestTargetPlayer) {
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

      // 6. Pathfinding
      ent.repathTimer -= dt;
      if (ent.repathTimer <= 0) {
        ent.repathTimer = ent.state === 'chase' ? 0.38 : ent.state === 'stalk' ? 0.55 : 0.95;
        const entGrid = worldToGrid(ent.x, ent.z, gs, cs);
        const chasedPlayer = clampedPlayers.find((p) => p.id === ent.targetPlayerId) ?? closestPlayer;
        if (ent.state === 'chase') {
          ent.path = this.computePath(entGrid, worldToGrid(chasedPlayer.x, chasedPlayer.z, gs, cs));
        } else if (ent.state === 'investigate' || ent.state === 'search' || ent.state === 'stalk') {
          ent.path = this.computePath(entGrid, worldToGrid(ent.investigateX, ent.investigateZ, gs, cs));
        } else {
          if (
            !ent.patrolTarget ||
            (entGrid.gx === ent.patrolTarget.gx && entGrid.gz === ent.patrolTarget.gz) ||
            ent.path.length === 0
          ) {
            const cells = this.levelData.walkableCells;
            if (cells.length > 0) {
              // Aquatic/amphibious entities prefer wading tiles; others bias toward wall corners/doorways instead of center tiles
              const waterPool = prof.waterBoundBias ? cells.filter((c) => this.levelData!.grid[c.gz][c.gx] === 3) : [];
              const cornerPool = waterPool.length > 0
                ? waterPool
                : cells.filter((c) => {
                    const g = this.levelData!.grid;
                    return (
                      g[c.gz + 1]?.[c.gx] === 1 ||
                      g[c.gz - 1]?.[c.gx] === 1 ||
                      g[c.gz]?.[c.gx + 1] === 1 ||
                      g[c.gz]?.[c.gx - 1] === 1
                    );
                  });
              const pool = cornerPool.length > 0 && Math.random() < 0.72 ? cornerPool : cells;
              ent.patrolTarget = pool[Math.floor(Math.random() * pool.length)];
              if (ent.state === 'return') ent.state = 'patrol';
              if (Math.random() < 0.38) ent.idlePause = 0.9 + Math.random() * 1.6;
            }
          }
          if (ent.patrolTarget) ent.path = this.computePath(entGrid, ent.patrolTarget);
        }
      }

      // Compute reactive head-track angle toward active threat/sound stimulus relative to body yaw
      const activeTarget = clampedPlayers.find((p) => p.id === ent.targetPlayerId) ?? closestPlayer;
      const focusX = ent.state === 'investigate' || ent.state === 'search' ? ent.investigateX : activeTarget.x;
      const focusZ = ent.state === 'investigate' || ent.state === 'search' ? ent.investigateZ : activeTarget.z;
      const rawLookDiff = normalizeAngle(Math.atan2(focusX - ent.x, focusZ - ent.z) - ent.yaw);
      ent.lookTargetYaw = ent.state === 'patrol' || ent.state === 'idle' ? rawLookDiff * 0.25 : rawLookDiff;

      // 7. Idle / Search scanning pause
      if ((ent.state === 'patrol' || ent.state === 'idle') && ent.idlePause > 0) {
        ent.idlePause -= dt;
        ent.state = 'idle';
        ent.currentSpeed = 0;
        const dyaw = Math.sin(ent.elapsed * 1.1) * 0.35 * dt;
        ent.yaw = normalizeAngle(ent.yaw + dyaw);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'idle', ent.elapsed, 0, dyaw, false, ent.lookTargetYaw);
        continue;
      } else if (ent.state === 'idle') {
        ent.state = 'patrol';
      }

      // 8. Steering & Grounded Movement (matching entity profile speeds & turn rate!)
      const targetY = activeTarget.y ?? this.levelData.sampleFloorHeight(activeTarget.x, activeTarget.z);
      let moveX = activeTarget.x;
      let moveZ = activeTarget.z;

      const directTargetLos = this.hasLineOfSight(ent.x, ent.z, activeTarget.x, activeTarget.z);
      if (ent.state === 'chase' && Math.abs(targetY - entY) <= 1.25 && directTargetLos) {
        moveX = activeTarget.x;
        moveZ = activeTarget.z;
      } else if (ent.path.length > 0) {
        const wp = gridToWorld(ent.path[0].gx, ent.path[0].gz, gs, cs);
        moveX = wp.x;
        moveZ = wp.z;
        if (Math.hypot(moveX - ent.x, moveZ - ent.z) < 0.42) ent.path.shift();
      } else if (ent.state === 'search') {
        // Scanning in place toward sound/doorway
        const dyaw = Math.sin(ent.elapsed * 2.4) * 1.1 * dt;
        ent.yaw = normalizeAngle(ent.yaw + dyaw);
        ent.rig.root.position.set(ent.x, entY, ent.z);
        ent.rig.root.rotation.y = ent.yaw;
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'search', ent.elapsed, 0.05, dyaw, false, ent.lookTargetYaw);
        continue;
      } else {
        stepEntityRigAnimation(ent.rig, ent.animPhase, 'idle', ent.elapsed, 0, 0, false, ent.lookTargetYaw);
        continue;
      }

      const mdx = moveX - ent.x;
      const mdz = moveZ - ent.z;
      const mlen = Math.hypot(mdx, mdz);

      let desiredSpeed =
        ent.state === 'chase'
          ? prof.chaseSpeed
          : ent.state === 'stalk'
            ? prof.stalkSpeed * (ent.seenBehindTimer > 0 ? 1.42 : 1.05)
            : ent.state === 'investigate'
              ? prof.stalkSpeed
              : prof.patrolSpeed;
      if (prof.darknessSurge && !closestPlayer.flashlightOn) desiredSpeed *= 1.18;
      if (prof.lightShy && anyDirectLight && ent.state !== 'chase') desiredSpeed *= 0.72;
      if (this.levelData.definition.objective === 'escape_chase') desiredSpeed = Math.max(desiredSpeed, 3.6);
      if (ent.isBoss && ent.bossHp <= 1) desiredSpeed *= 1.16;

      if (mlen > 0.04) {
        const targetYaw = Math.atan2(mdx, mdz);
        const diff = normalizeAngle(targetYaw - ent.yaw);
        const maxTurn = prof.turnRate * dt;
        const deltaYaw = Math.max(-maxTurn, Math.min(maxTurn, diff));
        ent.yaw = normalizeAngle(ent.yaw + deltaYaw);
        ent.turnDelta = deltaYaw / Math.max(0.001, dt);

        // Slow heavy brutes forward speed smoothly on sharp turns & maintain camera standoff so models never clip inside view
        const alignFactor = Math.max(0.35, Math.cos(diff * 0.5));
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
          (flatPlayerDist < minCamStandoff || (prof.gait === 'quadruped' && snoutDist < 0.84)) &&
          (closestPlayer.x - ent.x) * uxFace + (closestPlayer.z - ent.z) * uzFace > -0.15;
        const actualSpeed = approachingInsideCamera ? 0 : desiredSpeed * alignFactor * speedMult;
        ent.currentSpeed = actualSpeed;

        if (actualSpeed > 0.001) {
          const step = Math.min(mlen, actualSpeed * dt);
          const ux = Math.sin(ent.yaw);
          const uz = Math.cos(ent.yaw);

          const nx = ent.x + ux * step;
          if (!this.entityCollides(nx, ent.z, entY, prof.colliderRadius, prof.colliderHeight)) {
            ent.x = nx;
          }
          const nz = ent.z + uz * step;
          if (!this.entityCollides(ent.x, nz, entY, prof.colliderRadius, prof.colliderHeight)) {
            ent.z = nz;
          }
        }
      } else {
        ent.currentSpeed = 0;
        ent.turnDelta = 0;
      }

      // Stride cadence tied strictly to real ground displacement -> ZERO foot sliding!
      const strideFactor = prof.gait === 'quadruped' ? 2.8 : 2.35;
      ent.animPhase += Math.max(0.4, ent.currentSpeed) * strideFactor * dt;

      // Synced footstep audio pulse at each foot strike half-cycle
      const stepHalf = Math.floor(ent.animPhase / Math.PI);
      const speedRatio = ent.currentSpeed / Math.max(0.5, prof.chaseSpeed);
      if (stepHalf !== ent.prevStepHalf) {
        ent.prevStepHalf = stepHalf;
        if (closestDist < 22 && ent.currentSpeed > 0.45) {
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
        ent.state,
        ent.elapsed,
        speedRatio,
        ent.turnDelta,
        false,
        ent.lookTargetYaw,
      );

      // 9. Fair Attack / Contact Evaluation across all connected players (requires unobstructed LOS so closed doors protect players)
      for (const p of clampedPlayers) {
        if (p.isHiding) continue;
        const pY = p.y ?? this.levelData.sampleFloorHeight(p.x, p.z);
        if (
          Math.hypot(p.x - ent.x, p.z - ent.z) < hitboxes.reachRadius &&
          Math.abs(pY - newY) < 1.85 &&
          this.hasLineOfSight(ent.x, ent.z, p.x, p.z)
        ) {
          if (!this.hitCooldowns.has(p.id) && difficulty !== 'explorer') {
            this.hitCooldowns.set(p.id, 2.2);
            hitPlayerIds.push(p.id);
            ent.state = 'stunned';
            ent.stunTimer = 1.5;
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
      flashlightFlicker,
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
