import type {
  CoopPlayerState,
  CoopSharedDoorState,
  CoopSyncConsoleState,
  EntityKind,
  EntitySnapshot,
  GamePlayMode,
  LevelCheckpointState,
  PickupEntity,
  RemoteAnimState,
  SuitColorId,
} from '../types.ts';
import type { CoopPacketEnvelope, CoopTransport } from './CoopTransport.ts';

export const MAX_COOP_PLAYERS = 4;

export type RadioPingKind = 'follow' | 'objective' | 'danger' | 'need_help';
export type EndingEventStage = 'bliss_enter_house' | 'epilogue_unease' | 'epilogue_reveal' | 'victory_open';

export interface CoopDamageMeta {
  dead?: boolean;
  killedBy?: EntityKind;
  lethalStrike?: boolean;
  slowFactor?: number;
  slowDuration?: number;
  staminaDrain?: number;
  sanityLoss?: number;
  batteryDrain?: number;
  knockbackForce?: number;
  attackerX?: number;
  attackerZ?: number;
}

export interface PendingTransitionState {
  completedLevelId: number;
  destinationLevelId: number;
  elapsed: number;
}

export interface CoopPingEvent {
  fromId: string;
  fromName: string;
  suitColor: SuitColorId;
  kind: RadioPingKind;
  x: number;
  y: number;
  z: number;
}

/**
 * Deterministic 32-bit FNV-1a hash yielding a normalized [0, 1) seed for
 * repeatable per-player locomotion biomechanics individuality across clients.
 */
export function computePlayerAnimSeed(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

export interface SmoothedRemotePlayer {
  state: CoopPlayerState;
  renderX: number;
  renderY: number;
  renderZ: number;
  renderYaw: number;
  renderPitch: number;
  renderSpeed: number;
  renderVelX: number;
  renderVelZ: number;
  renderAccelX: number;
  renderAccelZ: number;
  lastUpdateMs: number;
  prevRenderYaw: number;
  turnDeltaYaw: number;
}

export interface CoopSessionCallbacks {
  onRosterChanged?: () => void;
  onWorldTransition?: (
    levelId: number,
    levelSeed: number,
    playMode: GamePlayMode,
    options?: { playFallCutscene?: boolean; savedCheckpoint?: LevelCheckpointState | null },
  ) => void;
  onPendingTransition?: (state: PendingTransitionState | null) => void;
  onAllPlayersLevelLoaded?: (levelId: number) => void;
  onPickupCollected?: (pickupId: string, collectorId: string, kind: PickupEntity['kind'], sharedFusesTotal: number) => void;
  onDoorChanged?: (door: CoopSharedDoorState) => void;
  onValveActivated?: (activatorId: string) => void;
  onConsolesChanged?: (consoles: CoopSyncConsoleState[], unlocked: boolean) => void;
  onEntitySnapshots?: (snaps: EntitySnapshot[]) => void;
  onPlayerRevived?: (targetId: string, byId: string) => void;
  onPlayerRespawned?: (targetId: string, anchorX: number, anchorY: number, anchorZ: number, yaw: number, health: number) => void;
  onPlayerDamaged?: (
    targetId: string,
    health: number,
    downed: boolean,
    damageEventId?: string,
    entityKind?: EntityKind,
    meta?: CoopDamageMeta,
  ) => void;
  onRadioPing?: (ping: CoopPingEvent) => void;
  onRemoteStepAudio?: (playerId: string, x: number, z: number, sprinting: boolean) => void;
  onRemoteFlashlightAudio?: (playerId: string, x: number, z: number) => void;
  onEndingEvent?: (stage: EndingEventStage, elapsedRunSec?: number) => void;
  onReturnToLobby?: () => void;
  onPartyPauseChanged?: (paused: boolean, byId: string | null, byName: string) => void;
  onHostMigrated?: (newHostId: string, localBecameHost: boolean) => void;
  onStatusMessage?: (msg: string) => void;
}

function normAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function normalizePartyCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  try {
    if (trimmed.includes('://') || trimmed.includes('?')) {
      const u = new URL(trimmed.startsWith('?') ? `https://dummy.local/${trimmed}` : trimmed);
      const czy = u.searchParams.get('czy_invite_params');
      if (czy) {
        const inner = new URLSearchParams(czy);
        const r = inner.get('room') || inner.get('roomId') || inner.get('roomName');
        if (r) return r.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      }
      const direct = u.searchParams.get('room') || u.searchParams.get('roomId') || u.searchParams.get('roomName');
      if (direct) return direct.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    }
  } catch {
    // fallback to regex
  }
  const match = /[?&]room=([A-Za-z0-9]{4,10})/i.exec(trimmed);
  const extracted = match ? match[1] : trimmed;
  return extracted.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function isValidPartyCode(code: string): boolean {
  return /^[A-Z0-9]{4,8}$/.test(code);
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

type PacketPayload =
  | { kind: 'join_req'; player: CoopPlayerState }
  | { kind: 'join_ack'; accepted: true; snapshot: FullRoomSnapshot }
  | { kind: 'join_reject'; reason: 'ROOM_FULL' | 'BAD_ROOM' | 'ROOM_CLOSED' | 'TRANSPORT_UNAVAILABLE' }
  | { kind: 'profile_update'; id: string; name: string; suitColor: SuitColorId; avatarUrl?: string }
  | { kind: 'ready_toggle'; id: string; ready: boolean }
  | { kind: 'roster_sync'; rosterVersion: number; players: CoopPlayerState[]; hostId: string; inLobby: boolean }
  | { kind: 'client_state'; player: CoopPlayerState; seq: number }
  | { kind: 'world_snapshot'; seq: number; players: CoopPlayerState[]; entities: EntitySnapshot[]; hostHeartbeat: number }
  | { kind: 'pickup_req'; pickupId: string; pickupKind: PickupEntity['kind']; x: number; z: number }
  | { kind: 'pickup_ok'; pickupId: string; collectorId: string; pickupKind: PickupEntity['kind']; fusesCollected: number }
  | { kind: 'door_req'; doorId: string }
  | { kind: 'door_ok'; door: CoopSharedDoorState }
  | { kind: 'valve_req' }
  | { kind: 'valve_ok'; byId: string }
  | { kind: 'console_req'; consoleId: string }
  | { kind: 'consoles_ok'; consoles: CoopSyncConsoleState[]; unlocked: boolean }
  | {
      kind: 'level_transition';
      levelId: number;
      levelSeed: number;
      playMode: GamePlayMode;
      resetObjects: boolean;
      playFallCutscene?: boolean;
      savedCheckpoint?: LevelCheckpointState | null;
    }
  | { kind: 'level_complete_sync'; transition: PendingTransitionState | null }
  | { kind: 'level_loaded'; levelId: number }
  | { kind: 'level_all_ready'; levelId: number }
  | { kind: 'return_to_lobby' }
  | { kind: 'party_pause_req'; paused: boolean }
  | { kind: 'party_pause_sync'; paused: boolean; byId: string | null; byName: string }
  | { kind: 'exit_req' }
  | { kind: 'downed_report'; health: number; downed: boolean; meta?: CoopDamageMeta }
  | { kind: 'revive_req'; targetId: string }
  | { kind: 'revive_ok'; targetId: string; byId: string }
  | { kind: 'respawn_req' }
  | { kind: 'respawn_ok'; targetId: string; x: number; y: number; z: number; yaw: number; health: number; maxHealth: number }
  | { kind: 'damage_sync'; targetId: string; health: number; downed: boolean; damageEventId?: string; entityKind?: EntityKind; meta?: CoopDamageMeta }
  | { kind: 'radio_ping'; ping: CoopPingEvent }
  | { kind: 'ending_event'; stage: EndingEventStage; elapsedRunSec?: number }
  | { kind: 'host_ping' }
  | { kind: 'client_ping' }
  | { kind: 'peer_leave'; reason: 'graceful' | 'timeout' };

interface FullRoomSnapshot {
  roomCode: string;
  hostId: string;
  rosterVersion: number;
  inLobby: boolean;
  levelId: number;
  levelSeed: number;
  playMode: GamePlayMode;
  partySaveId?: string;
  players: CoopPlayerState[];
  collectedIds: string[];
  fusesCollected: number;
  valveActivated: boolean;
  doors: CoopSharedDoorState[];
  consoles: CoopSyncConsoleState[];
  consolesUnlocked: boolean;
  entities: EntitySnapshot[];
  savedCheckpoint?: LevelCheckpointState | null;
  pendingTransition?: PendingTransitionState | null;
  partyPaused?: boolean;
  partyPausedById?: string | null;
  partyPausedByName?: string;
}

export class CoopSessionManager {
  private transport: CoopTransport | null = null;
  private unsub: (() => void) | null = null;
  private callbacks: CoopSessionCallbacks;

  readonly localId: string;
  private roomCode = '';
  private hostId = '';
  private partySaveId = '';
  private active = false;
  private inLobby = false;
  private levelId = 0;
  private levelSeed = 42;
  private playMode: GamePlayMode = 'story';

  private players = new Map<string, CoopPlayerState>();
  private remotes = new Map<string, SmoothedRemotePlayer>();
  private collectedIds = new Set<string>();
  private fusesCollected = 0;
  private valveActivated = false;
  private doors = new Map<string, CoopSharedDoorState>();
  private lastDoorToggleMs = new Map<string, number>();
  private consoles = new Map<string, CoopSyncConsoleState>();
  private consolesUnlocked = false;
  private lastEntities: EntitySnapshot[] = [];
  private savedCheckpoint: LevelCheckpointState | null = null;
  private pendingTransition: PendingTransitionState | null = null;
  private readyLevelLoadedIds = new Set<string>();
  private partyPaused = false;
  private partyPausedById: string | null = null;
  private partyPausedByName = '';

  private nextSeq = 1;
  private rosterVersion = 0;
  private lastAppliedRosterVersion = -1;
  private lastSendStateMs = 0;
  private lastSnapshotSendMs = 0;
  private lastHostHeartbeatMs = 0;
  private lastLobbyPingMs = 0;
  private lastClientPingMs = 0;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private lastSeenPeerMs = new Map<string, number>();
  private lastSentAnim: RemoteAnimState = 'idle';
  private lastSentFlash = false;
  private prevFlashByPeer = new Map<string, boolean>();
  private prevStepPhaseByPeer = new Map<string, number>();

  private joinWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingJoinResolve: ((res: { ok: boolean; reason?: string }) => void) | null = null;

  constructor(localId: string, callbacks: CoopSessionCallbacks = {}) {
    this.localId = localId;
    this.callbacks = callbacks;
  }

  attachTransport(transport: CoopTransport): void {
    this.unsub?.();
    this.transport = transport;
    this.unsub = transport.subscribe((env) => this.handleEnvelope(env));
  }

  isActive(): boolean {
    return this.active;
  }

  isInLobby(): boolean {
    return this.active && this.inLobby;
  }

  isHost(): boolean {
    return this.active && this.hostId === this.localId;
  }

  isPartyPaused(): boolean {
    return this.active && !this.inLobby && this.partyPaused;
  }

  getPartyPauseInfo(): { paused: boolean; byId: string | null; byName: string } {
    return {
      paused: this.isPartyPaused(),
      byId: this.partyPaused ? this.partyPausedById : null,
      byName: this.partyPaused ? this.partyPausedByName : '',
    };
  }

  setPartyPaused(paused: boolean): void {
    if (!this.active || this.inLobby) return;
    if (this.isHost()) {
      this.applyHostPartyPause(paused, this.localId);
    } else {
      this.send({ kind: 'party_pause_req', paused }, 'reliable');
    }
  }

  private applyHostPartyPause(paused: boolean, requesterId: string): void {
    if (!this.active || !this.isHost() || this.inLobby) return;
    const requesterName = this.players.get(requesterId)?.name ?? 'Squad';
    const nextPaused = Boolean(paused);
    const nextById = nextPaused ? requesterId : null;
    const nextByName = nextPaused ? requesterName : '';
    if (this.partyPaused === nextPaused && this.partyPausedById === nextById) return;
    this.partyPaused = nextPaused;
    this.partyPausedById = nextById;
    this.partyPausedByName = nextByName;
    this.send(
      {
        kind: 'party_pause_sync',
        paused: this.partyPaused,
        byId: this.partyPausedById,
        byName: this.partyPausedByName,
      },
      'reliable',
    );
    this.callbacks.onPartyPauseChanged?.(this.partyPaused, this.partyPausedById, this.partyPausedByName);
    this.callbacks.onRosterChanged?.();
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getHostId(): string {
    return this.hostId;
  }

  getPlayerCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  getAllPlayers(): CoopPlayerState[] {
    return Array.from(this.players.values()).sort((a, b) => a.slotIndex - b.slotIndex);
  }

  getConnectedPlayers(): CoopPlayerState[] {
    return this.getAllPlayers().filter((p) => p.connected);
  }

  getRemoteRenderStates(): SmoothedRemotePlayer[] {
    return Array.from(this.remotes.values()).filter((r) => r.state.connected);
  }

  getLocalState(): CoopPlayerState | undefined {
    return this.players.get(this.localId);
  }

  getCollectedIds(): Set<string> {
    return this.collectedIds;
  }

  getSharedFusesCollected(): number {
    return this.fusesCollected;
  }

  isValveActivated(): boolean {
    return this.valveActivated;
  }

  getSharedDoors(): CoopSharedDoorState[] {
    return Array.from(this.doors.values());
  }

  getSharedDoor(id: string): CoopSharedDoorState | undefined {
    return this.doors.get(id);
  }

  getCoopConsoles(): CoopSyncConsoleState[] {
    return Array.from(this.consoles.values());
  }

  areConsolesUnlocked(): boolean {
    return this.consoles.size === 0 || this.consolesUnlocked;
  }

  getLevelInfo(): { levelId: number; levelSeed: number; playMode: GamePlayMode } {
    return { levelId: this.levelId, levelSeed: this.levelSeed, playMode: this.playMode };
  }

  private recentlyClosedRooms = new Map<string, number>();

  canStartGame(): { ok: boolean; reason?: string } {
    if (!this.active || !this.transport) {
      return { ok: false, reason: 'NO_ACTIVE_SESSION' };
    }
    if (!this.isHost()) {
      return { ok: false, reason: 'NOT_HOST' };
    }
    const connected = this.getConnectedPlayers();
    if (connected.length < 1 || connected.length > MAX_COOP_PLAYERS) {
      return { ok: false, reason: 'INVALID_PLAYER_COUNT' };
    }
    return { ok: true };
  }

  /** Creates a new Co-op room hosted by this peer (slot 0, max 4 players). */
  createRoom(
    name: string,
    suitColor: SuitColorId,
    roomCodeOverride?: string,
    initialLevelId = 0,
    playMode: GamePlayMode = 'story',
    avatarUrl?: string,
  ): string {
    const code = (roomCodeOverride || generateRoomCode()).toUpperCase();
    this.resetInternalState();
    this.recentlyClosedRooms.delete(code);
    this.roomCode = code;
    this.hostId = this.localId;
    this.active = true;
    this.inLobby = true;
    this.levelId = initialLevelId;
    this.levelSeed = (Date.now() & 0xffff) || 42;
    this.playMode = playMode;
    this.lastHostHeartbeatMs = Date.now();
    this.lastLobbyPingMs = Date.now();

    const hostPlayer = this.makeBlankPlayer(this.localId, name, suitColor, 0, true, avatarUrl);
    this.players.set(this.localId, hostPlayer);
    this.lastSeenPeerMs.set(this.localId, Date.now());
    this.transport?.setActiveRoom?.(code, this.localId);
    this.ensureKeepaliveTimer();
    this.callbacks.onRosterChanged?.();
    return code;
  }

  /** Attempts to join an existing room (supports reconnect & blocks 5th joiner cleanly). */
  joinRoom(
    rawCode: string,
    name: string,
    suitColor: SuitColorId,
    timeoutMs = 6500,
    avatarUrl?: string,
  ): Promise<{ ok: boolean; reason?: string }> {
    const code = normalizePartyCode(rawCode);
    if (!this.transport) {
      return Promise.resolve({ ok: false, reason: 'TRANSPORT_UNAVAILABLE' });
    }
    if (!isValidPartyCode(code)) {
      return Promise.resolve({ ok: false, reason: 'INVALID_CODE' });
    }
    this.resetInternalState();
    this.roomCode = code;
    this.active = true;
    this.inLobby = true;
    this.lastHostHeartbeatMs = Date.now();
    this.lastClientPingMs = Date.now();
    this.transport.setActiveRoom?.(code, this.localId);
    this.ensureKeepaliveTimer();

    const reqPlayer = this.makeBlankPlayer(this.localId, name, suitColor, -1, false, avatarUrl);
    this.players.set(this.localId, reqPlayer);

    return new Promise((resolve) => {
      this.pendingJoinResolve = resolve;
      this.joinWaitTimer = setTimeout(() => {
        if (this.pendingJoinResolve) {
          this.pendingJoinResolve = null;
          this.leaveRoom(false);
          resolve({ ok: false, reason: 'TIMEOUT' });
        }
      }, timeoutMs);

      this.send({ kind: 'join_req', player: reqPlayer }, 'reliable');
      for (const delay of [350, 1000, 2200, 4000]) {
        if (delay >= timeoutMs) break;
        setTimeout(() => {
          if (this.pendingJoinResolve === resolve && this.active && this.roomCode === code) {
            this.send({ kind: 'join_req', player: reqPlayer }, 'reliable');
          }
        }, delay);
      }
    });
  }

  /** Leaves current session gracefully and triggers deterministic host migration if host left. */
  leaveRoom(notifyPeers = true): void {
    const prevCode = this.roomCode;
    const wasSoloHost = this.isHost() && this.getConnectedPlayers().length <= 1;
    if (this.joinWaitTimer) {
      clearTimeout(this.joinWaitTimer);
      this.joinWaitTimer = null;
    }
    this.pendingJoinResolve = null;
    if (notifyPeers && this.active && this.transport) {
      this.send({ kind: 'peer_leave', reason: 'graceful' }, 'reliable');
    }
    if (wasSoloHost && prevCode) {
      this.recentlyClosedRooms.set(prevCode, Date.now());
    }
    this.resetInternalState();
    this.callbacks.onRosterChanged?.();
  }

  /** Updates suit color or callsign across all connected peers without mutating suit geometry. */
  updateLocalProfile(name: string, suitColor: SuitColorId, avatarUrl?: string): void {
    const cleanName = name.trim().slice(0, 18) || 'Operative';
    const me = this.players.get(this.localId);
    if (me) {
      me.name = cleanName;
      me.suitColor = suitColor;
      if (avatarUrl !== undefined) me.avatarUrl = avatarUrl;
    }
    if (this.active) {
      this.send(
        {
          kind: 'profile_update',
          id: this.localId,
          name: cleanName,
          suitColor,
          avatarUrl: avatarUrl ?? me?.avatarUrl,
        },
        'reliable',
      );
      if (this.isHost()) {
        this.broadcastRoster();
      }
    }
    this.callbacks.onRosterChanged?.();
  }

  setLocalReady(ready: boolean): void {
    const me = this.players.get(this.localId);
    if (!me) return;
    me.ready = me.isHost ? true : ready;
    if (this.active) {
      this.send({ kind: 'ready_toggle', id: this.localId, ready: Boolean(me.ready) }, 'reliable');
      if (this.isHost()) {
        this.rosterVersion += 1;
        this.broadcastRoster();
      }
    }
    this.callbacks.onRosterChanged?.();
  }

  toggleLocalReady(): boolean {
    const me = this.players.get(this.localId);
    if (!me) return false;
    const next = me.isHost ? true : !me.ready;
    this.setLocalReady(next);
    return next;
  }

  areAllPlayersReady(): boolean {
    const connected = this.getConnectedPlayers();
    return connected.length > 0 && connected.every((p) => p.isHost || Boolean(p.ready));
  }

  setPartySaveId(saveId: string): void {
    this.partySaveId = saveId.trim();
  }

  getPartySaveId(): string {
    return this.partySaveId;
  }

  getTransport(): CoopTransport | null {
    return this.transport;
  }

  /**
   * Restores a saved checkpoint onto a newly opened Host lobby before party members
   * join so late joiners receive exact saved progress in join_ack and level_transition.
   */
  restoreSavedLobbyState(checkpoint: LevelCheckpointState | null, levelSeed?: number, partySaveId?: string): void {
    if (!this.active || !this.isHost()) return;
    if (partySaveId !== undefined) this.partySaveId = partySaveId.trim();
    if (levelSeed !== undefined) this.levelSeed = levelSeed;
    this.savedCheckpoint = checkpoint ? { ...checkpoint } : null;
    if (checkpoint) {
      this.levelId = checkpoint.levelId;
      this.collectedIds = new Set(checkpoint.collectedIds);
      this.fusesCollected = checkpoint.fusesCollected;
      this.valveActivated = checkpoint.valveActivated;
      this.doors.clear();
      for (const d of checkpoint.doors) this.doors.set(d.id, { ...d });
      this.consoles.clear();
      for (const c of checkpoint.consoles) this.consoles.set(c.id, { ...c });
      const vals = Array.from(this.consoles.values());
      this.consolesUnlocked = vals.length === 0 || vals.every((c) => c.activated);
    }
  }

  getSavedCheckpoint(): LevelCheckpointState | null {
    return this.savedCheckpoint;
  }

  consumeSavedCheckpoint(): LevelCheckpointState | null {
    const cp = this.savedCheckpoint;
    this.savedCheckpoint = null;
    return cp;
  }

  /** Host starts match or transitions all 1–4 connected players cleanly to target level. */
  startOrTransitionLevel(
    levelId: number,
    playMode: GamePlayMode,
    levelSeed?: number,
    opts?: { playFallCutscene?: boolean; preserveSavedCheckpoint?: boolean },
  ): void {
    if (!this.active || !this.isHost()) return;
    // Multiplayer never enters the singleplayer LA apartment prologue (-2):
    // new co-op runs drop players straight into the Backrooms falling sequence -> target sector.
    const safeLevelId = levelId === -2 ? 0 : levelId;
    const preserveCp =
      Boolean(opts?.preserveSavedCheckpoint) &&
      this.savedCheckpoint !== null &&
      this.savedCheckpoint.levelId === safeLevelId;
    const playFallCutscene =
      opts?.playFallCutscene ?? (safeLevelId <= 0 && !preserveCp);

    this.inLobby = false;
    this.pendingTransition = null;
    this.levelId = safeLevelId;
    this.playMode = playMode;
    this.levelSeed = levelSeed ?? ((Date.now() & 0xffff) || 42);
    this.readyLevelLoadedIds.clear();
    this.readyLevelLoadedIds.add(this.localId);

    const checkpointToApply = preserveCp ? this.savedCheckpoint : null;
    if (!preserveCp) {
      this.savedCheckpoint = null;
      this.resetLevelSharedObjects();
    }

    for (const p of this.players.values()) {
      p.ready = true;
      p.downed = false;
      p.dead = false;
      p.killedBy = undefined;
      p.health = playMode === 'test' ? 5 : 3;
      p.maxHealth = playMode === 'test' ? 5 : 3;
    }

    this.send(
      {
        kind: 'level_transition',
        levelId: this.levelId,
        levelSeed: this.levelSeed,
        playMode: this.playMode,
        resetObjects: !preserveCp,
        playFallCutscene,
        savedCheckpoint: checkpointToApply,
      },
      'reliable',
    );
    this.callbacks.onRosterChanged?.();
    this.callbacks.onWorldTransition?.(this.levelId, this.levelSeed, this.playMode, {
      playFallCutscene,
      savedCheckpoint: checkpointToApply,
    });

    if (this.getConnectedPlayers().length <= 1) {
      this.callbacks.onAllPlayersLevelLoaded?.(this.levelId);
    }
  }

  getPendingTransition(): PendingTransitionState | null {
    return this.pendingTransition ? { ...this.pendingTransition } : null;
  }

  setPendingTransition(state: PendingTransitionState | null): void {
    if (!this.active || !this.isHost()) return;
    this.pendingTransition = state ? { ...state } : null;
    this.send({ kind: 'level_complete_sync', transition: this.pendingTransition }, 'reliable');
  }

  /**
   * Returns all connected squad members back into the shared Private Party Lobby
   * without closing or recreating the room (preserves CrazyGames room & party membership).
   */
  returnToLobby(): boolean {
    if (!this.active || !this.isHost()) return false;
    this.inLobby = true;
    this.partyPaused = false;
    this.partyPausedById = null;
    this.partyPausedByName = '';
    this.pendingTransition = null;
    this.savedCheckpoint = null;
    this.readyLevelLoadedIds.clear();
    this.resetLevelSharedObjects();
    for (const p of this.players.values()) {
      p.downed = false;
      p.dead = false;
      p.killedBy = undefined;
      p.ready = true;
      p.health = this.playMode === 'test' ? 5 : 3;
      p.maxHealth = this.playMode === 'test' ? 5 : 3;
    }
    this.rosterVersion += 1;
    this.send({ kind: 'return_to_lobby' }, 'reliable');
    this.broadcastRoster();
    this.callbacks.onRosterChanged?.();
    this.callbacks.onReturnToLobby?.();
    return true;
  }

  /** Called by GameEngine on each peer once level geometry & start spawn are built cleanly. */
  markLocalLevelReady(levelId: number): void {
    if (!this.active || levelId !== this.levelId) return;
    if (this.isHost()) {
      this.readyLevelLoadedIds.add(this.localId);
      const allReady = this.getConnectedPlayers().every((p) => this.readyLevelLoadedIds.has(p.id));
      if (allReady) {
        this.send({ kind: 'level_all_ready', levelId: this.levelId }, 'reliable');
        this.callbacks.onAllPlayersLevelLoaded?.(this.levelId);
      }
    } else {
      this.send({ kind: 'level_loaded', levelId }, 'reliable', this.hostId);
    }
  }

  /** Registers level doors & co-op consoles immediately after level geometry builds cleanly on host/clients. */
  bindLevelObjects(doors: CoopSharedDoorState[], consoles: CoopSyncConsoleState[], requireReset = true): void {
    if (requireReset) {
      this.doors.clear();
      this.consoles.clear();
    }
    for (const d of doors) {
      if (!this.doors.has(d.id)) this.doors.set(d.id, { ...d });
    }
    for (const c of consoles) {
      if (!this.consoles.has(c.id)) this.consoles.set(c.id, { ...c });
    }
    if (!this.consolesUnlocked || requireReset || this.consoles.size > 0) {
      const vals = Array.from(this.consoles.values());
      this.consolesUnlocked = vals.length === 0 || vals.every((c) => c.activated);
    }
  }

  /** Sends local transform/animation at 20 Hz (immediate on discrete state change). */
  pushLocalTransform(input: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    lookDirX: number;
    lookDirY: number;
    lookDirZ: number;
    anim: RemoteAnimState;
    speed: number;
    velX?: number;
    velZ?: number;
    animSeed?: number;
    flashlightOn: boolean;
    isCrouching: boolean;
    isSprinting: boolean;
    isHiding: boolean;
    health: number;
    maxHealth: number;
    downed: boolean;
  }): void {
    if (!this.active || this.inLobby) return;
    const me = this.players.get(this.localId);
    if (!me) return;

    Object.assign(me, input);
    if (me.animSeed === undefined) {
      me.animSeed = computePlayerAnimSeed(me.id);
    }
    me.lastSeq = this.nextSeq++;

    const now = Date.now();
    const stateFlip = input.anim !== this.lastSentAnim || input.flashlightOn !== this.lastSentFlash;
    if (!stateFlip && now - this.lastSendStateMs < 50) return;

    this.lastSendStateMs = now;
    this.lastSentAnim = input.anim;
    this.lastSentFlash = input.flashlightOn;
    if (!this.isHost()) {
      this.send({ kind: 'client_state', player: { ...me }, seq: me.lastSeq }, 'fast');
    }
  }

  /** Host broadcasts world + entity snapshot at ~15 Hz when teammates are connected. */
  broadcastWorldSnapshot(entities: EntitySnapshot[], nowMs = Date.now()): void {
    if (!this.active || !this.isHost() || this.inLobby) return;
    this.lastEntities = entities;
    if (this.getPlayerCount() <= 1) return;
    if (nowMs - this.lastSnapshotSendMs < 66) return;
    this.lastSnapshotSendMs = nowMs;
    this.lastHostHeartbeatMs = nowMs;
    this.send(
      {
        kind: 'world_snapshot',
        seq: this.nextSeq++,
        players: this.getConnectedPlayers().map((p) => ({ ...p })),
        entities,
        hostHeartbeat: nowMs,
      },
      'fast',
    );
  }

  /** Requests authoritative pickup collection (never double-counted!). */
  requestPickup(pickup: PickupEntity): void {
    if (!this.active) return;
    if (this.collectedIds.has(pickup.id)) return;
    if (this.isHost()) {
      this.applyHostPickup(this.localId, pickup.id, pickup.kind);
    } else {
      this.send({ kind: 'pickup_req', pickupId: pickup.id, pickupKind: pickup.kind, x: pickup.x, z: pickup.z }, 'reliable');
    }
  }

  requestDoorToggle(doorId: string): void {
    if (!this.active) return;
    if (this.isHost()) {
      this.applyHostDoorToggle(doorId);
    } else {
      this.send({ kind: 'door_req', doorId }, 'reliable');
    }
  }

  requestValveActivate(): void {
    if (!this.active || this.valveActivated) return;
    if (this.isHost()) {
      this.applyHostValveActivate(this.localId);
    } else {
      this.send({ kind: 'valve_req' }, 'reliable');
    }
  }

  requestConsolePress(consoleId: string): void {
    if (!this.active) return;
    if (this.isHost()) {
      this.applyHostConsolePress(this.localId, consoleId);
    } else {
      this.send({ kind: 'console_req', consoleId }, 'reliable');
    }
  }

  requestGroupExit(): void {
    if (!this.active) return;
    if (this.isHost()) {
      // Handled via caller startOrTransitionLevel
    } else {
      this.send({ kind: 'exit_req' }, 'reliable');
    }
  }

  reportHealthChange(health: number, downed: boolean, dead = false, killedBy?: EntityKind): void {
    if (!this.active) return;
    const me = this.players.get(this.localId);
    if (me) {
      me.health = health;
      me.downed = downed;
      me.dead = dead;
      me.killedBy = killedBy;
    }
    const meta: CoopDamageMeta = { dead, killedBy };
    if (this.isHost()) {
      this.send({ kind: 'damage_sync', targetId: this.localId, health, downed, meta }, 'reliable');
    } else {
      this.send({ kind: 'downed_report', health, downed, meta }, 'reliable');
    }
  }

  requestReviveTeammate(targetId: string): void {
    if (!this.active) return;
    if (this.isHost()) {
      this.applyHostRevive(targetId, this.localId);
    } else {
      this.send({ kind: 'revive_req', targetId }, 'reliable');
    }
  }

  requestRespawnNearSquad(): void {
    if (!this.active) return;
    if (this.isHost()) {
      this.applyHostRespawn(this.localId);
    } else {
      this.send({ kind: 'respawn_req' }, 'reliable');
    }
  }

  sendRadioPing(kind: RadioPingKind): void {
    if (!this.active) return;
    const me = this.players.get(this.localId);
    if (!me) return;
    const ping: CoopPingEvent = {
      fromId: this.localId,
      fromName: me.name,
      suitColor: me.suitColor,
      kind,
      x: me.x,
      y: me.y,
      z: me.z,
    };
    this.send({ kind: 'radio_ping', ping }, 'reliable');
    this.callbacks.onRadioPing?.(ping);
  }

  broadcastEndingEvent(stage: EndingEventStage, elapsedRunSec?: number): void {
    if (!this.active || !this.isHost()) return;
    this.send({ kind: 'ending_event', stage, elapsedRunSec }, 'reliable');
  }

  /** Host applies damage to any connected player (e.g. from authoritative EntityManager AI hits). */
  applyHostEntityDamage(
    targetPlayerId: string,
    amount = 1,
    damageEventId?: string,
    entityKind?: EntityKind,
    meta?: CoopDamageMeta,
  ): void {
    if (!this.active || !this.isHost()) return;
    const p = this.players.get(targetPlayerId);
    if (!p || !p.connected || p.dead) return;
    if (p.downed && !meta?.lethalStrike) return;

    if (meta?.lethalStrike) {
      p.health = 0;
      p.downed = false;
      p.dead = true;
      p.killedBy = entityKind;
    } else {
      p.health = Math.max(0, p.health - amount);
      if (p.health <= 0) {
        const aliveOthers = this.getConnectedPlayers().filter((x) => x.id !== targetPlayerId && !x.downed && !x.dead).length;
        if (aliveOthers > 0) {
          p.downed = true;
          p.dead = false;
        } else {
          p.downed = false;
          p.dead = true;
          p.killedBy = entityKind;
        }
      }
    }

    const outMeta: CoopDamageMeta = {
      ...meta,
      dead: Boolean(p.dead),
      killedBy: p.killedBy,
    };
    this.send(
      { kind: 'damage_sync', targetId: targetPlayerId, health: p.health, downed: p.downed, damageEventId, entityKind, meta: outMeta },
      'reliable',
    );
    this.callbacks.onPlayerDamaged?.(targetPlayerId, p.health, p.downed, damageEventId, entityKind, outMeta);
  }

  /** Periodic tick: remote interpolation, teammate spatial footstep triggers, & host heartbeat timeout detection. */
  tick(dt: number, nowMs = Date.now()): void {
    if (!this.active) return;

    this.sendHeartbeatTick(nowMs);

    // 1. Check for stale/disconnected peers + deterministic Host Migration!
    // Generous lobby tolerances prevent false timeouts when background browser tabs throttle timers;
    // real disconnects still drop immediately via WebSocket close / graceful peer_leave packets.
    const hostTimeoutMs = this.inLobby ? 65000 : 12000;
    const clientTimeoutMs = this.inLobby ? 80000 : 16000;
    if (!this.isHost()) {
      if (this.pendingJoinResolve === null && nowMs - this.lastHostHeartbeatMs > hostTimeoutMs && this.getConnectedPlayers().length > 1) {
        this.players.delete(this.hostId);
        this.remotes.delete(this.hostId);
        this.readyLevelLoadedIds.delete(this.hostId);
        this.lastSeenPeerMs.delete(this.hostId);
        this.electDeterministicHost();
      }
    } else {
      // Host detects unresponsive client and frees its slot immediately (zero reservation)
      const timedOutIds: string[] = [];
      for (const p of this.players.values()) {
        if (p.id === this.localId || !p.connected) continue;
        const seen = this.lastSeenPeerMs.get(p.id) ?? nowMs;
        if (nowMs - seen > clientTimeoutMs) {
          timedOutIds.push(p.id);
        }
      }
      if (timedOutIds.length > 0) {
        for (const id of timedOutIds) {
          const dropped = this.players.get(id);
          this.players.delete(id);
          this.remotes.delete(id);
          this.readyLevelLoadedIds.delete(id);
          this.lastSeenPeerMs.delete(id);
          if (dropped) {
            this.callbacks.onStatusMessage?.(`${dropped.name} timed out — slot opened`);
          }
        }
        if (this.partyPaused && this.partyPausedById && timedOutIds.includes(this.partyPausedById)) {
          this.applyHostPartyPause(false, this.localId);
        }
        this.rosterVersion += 1;
        this.broadcastRoster();
        this.callbacks.onRosterChanged?.();
      }
    }

    // 2. Smoothly interpolate remote players toward latest received targets + damped velocity prediction
    const alpha = 1 - Math.exp(-dt * 18);
    const velAlpha = 1 - Math.exp(-dt * 14);
    const accelDecay = Math.exp(-dt * 8.5);
    const safeDt = Math.max(0.008, dt);
    for (const r of this.remotes.values()) {
      const s = r.state;
      if (!s.connected) continue;

      const targetVx = typeof s.velX === 'number' ? s.velX : 0;
      const targetVz = typeof s.velZ === 'number' ? s.velZ : 0;
      const prevVx = r.renderVelX;
      const prevVz = r.renderVelZ;
      r.renderVelX += (targetVx - r.renderVelX) * velAlpha;
      r.renderVelZ += (targetVz - r.renderVelZ) * velAlpha;

      const rawAx = Math.max(-16, Math.min(16, (r.renderVelX - prevVx) / safeDt));
      const rawAz = Math.max(-16, Math.min(16, (r.renderVelZ - prevVz) / safeDt));
      r.renderAccelX = r.renderAccelX * accelDecay + rawAx * (1 - accelDecay);
      r.renderAccelZ = r.renderAccelZ * accelDecay + rawAz * (1 - accelDecay);

      const rawAgeSec = Math.max(0, (nowMs - r.lastUpdateMs) * 0.001);
      const sincePacketSec = Math.min(0.11, rawAgeSec);
      const stalenessAtten = rawAgeSec > 0.14 ? Math.max(0, 1 - (rawAgeSec - 0.14) * 3.2) : 1;
      const usePred = !s.downed && !s.isHiding && s.speed > 0.08 ? 0.65 * stalenessAtten : 0;
      const goalX = s.x + targetVx * sincePacketSec * usePred;
      const goalZ = s.z + targetVz * sincePacketSec * usePred;

      const distJump = Math.hypot(goalX - r.renderX, goalZ - r.renderZ);
      if (distJump > 8.5) {
        r.renderX = s.x;
        r.renderY = s.y;
        r.renderZ = s.z;
        r.renderYaw = s.yaw;
        r.renderVelX = targetVx;
        r.renderVelZ = targetVz;
        r.renderAccelX = 0;
        r.renderAccelZ = 0;
      } else {
        const posAlpha = distJump > 2.0 ? 1 - Math.exp(-dt * 24) : alpha;
        r.renderX += (goalX - r.renderX) * posAlpha;
        r.renderY += (s.y - r.renderY) * posAlpha;
        r.renderZ += (goalZ - r.renderZ) * posAlpha;
        const dYaw = normAngle(s.yaw - r.renderYaw);
        r.renderYaw = normAngle(r.renderYaw + dYaw * posAlpha);
      }
      r.renderPitch += (s.pitch - r.renderPitch) * alpha;
      r.renderSpeed += (s.speed - r.renderSpeed) * alpha;
      const instTurnRate = normAngle(r.renderYaw - r.prevRenderYaw) / safeDt;
      r.turnDeltaYaw += (instTurnRate - r.turnDeltaYaw) * Math.min(1, dt * 14);
      r.prevRenderYaw = r.renderYaw;

      // Trigger spatial footsteps for moving remote teammates
      if ((s.anim === 'walk' || s.anim === 'run' || s.anim === 'crouch_walk') && r.renderSpeed > 0.6) {
        const prev = this.prevStepPhaseByPeer.get(s.id) ?? 0;
        const next = prev + Math.max(1.2, r.renderSpeed * 2.4) * dt;
        if (Math.floor(next / Math.PI) !== Math.floor(prev / Math.PI)) {
          this.callbacks.onRemoteStepAudio?.(s.id, r.renderX, r.renderZ, s.anim === 'run');
        }
        this.prevStepPhaseByPeer.set(s.id, next);
      }

      const prevFlash = this.prevFlashByPeer.get(s.id);
      if (prevFlash !== undefined && prevFlash !== s.flashlightOn) {
        this.callbacks.onRemoteFlashlightAudio?.(s.id, r.renderX, r.renderZ);
      }
      this.prevFlashByPeer.set(s.id, s.flashlightOn);
    }

    // Expire un-synced timed holds cleanly on consoles
    if (this.isHost() && this.consoles.size >= 2 && !this.consolesUnlocked && this.getConnectedPlayers().length >= 2) {
      let changed = false;
      for (const c of this.consoles.values()) {
        if (c.activated && c.holdUntilMs > 0 && nowMs > c.holdUntilMs) {
          c.activated = false;
          c.holderId = null;
          changed = true;
        }
      }
      if (changed) {
        this.send(
          { kind: 'consoles_ok', consoles: this.getCoopConsoles(), unlocked: this.consolesUnlocked },
          'reliable',
        );
        this.callbacks.onConsolesChanged?.(this.getCoopConsoles(), this.consolesUnlocked);
      }
    }
  }

  private applyHostPickup(collectorId: string, pickupId: string, pickupKind: PickupEntity['kind']): void {
    // Idempotent shared protection: fuse / valve / relic / lore_note never double-counts!
    if (pickupKind === 'fuse' || pickupKind === 'lore_note' || pickupKind === 'relic') {
      if (this.collectedIds.has(pickupId)) return;
      this.collectedIds.add(pickupId);
      if (pickupKind === 'fuse') {
        this.fusesCollected += 1;
      }
    } else {
      // Consumables also tracked once per spawned pickup ID so 2 players cannot double-loot 1 medkit
      if (this.collectedIds.has(pickupId)) return;
      this.collectedIds.add(pickupId);
    }

    this.send(
      {
        kind: 'pickup_ok',
        pickupId,
        collectorId,
        pickupKind,
        fusesCollected: this.fusesCollected,
      },
      'reliable',
    );
    this.callbacks.onPickupCollected?.(pickupId, collectorId, pickupKind, this.fusesCollected);
  }

  private applyHostDoorToggle(doorId: string): void {
    const door = this.doors.get(doorId);
    if (!door || door.locked) return;
    const now = Date.now();
    const prev = this.lastDoorToggleMs.get(doorId) ?? 0;
    if (now - prev < 220) return; // Prevent simultaneous toggle race
    this.lastDoorToggleMs.set(doorId, now);

    door.open = !door.open;
    const copy = { ...door };
    this.send({ kind: 'door_ok', door: copy }, 'reliable');
    this.callbacks.onDoorChanged?.(copy);
  }

  private applyHostValveActivate(byId: string): void {
    if (this.valveActivated) return;
    this.valveActivated = true;
    this.send({ kind: 'valve_ok', byId }, 'reliable');
    this.callbacks.onValveActivated?.(byId);
  }

  private applyHostConsolePress(byId: string, consoleId: string): void {
    if (this.consolesUnlocked) return;
    const target = this.consoles.get(consoleId);
    if (!target) return;

    const now = Date.now();
    target.activated = true;
    target.holderId = byId;
    target.holdUntilMs = now + 5500;

    const teamCount = this.getConnectedPlayers().length;
    if (teamCount <= 1) {
      // Solo safety: 1 terminal completes circuit immediately so 1 player can never soft-lock
      this.consolesUnlocked = true;
      for (const c of this.consoles.values()) {
        c.activated = true;
        c.holdUntilMs = 0;
      }
    } else {
      const allActive = Array.from(this.consoles.values()).every((c) => c.activated);
      if (allActive) {
        this.consolesUnlocked = true;
        for (const c of this.consoles.values()) {
          c.holdUntilMs = 0;
        }
      }
    }

    const list = this.getCoopConsoles();
    this.send({ kind: 'consoles_ok', consoles: list, unlocked: this.consolesUnlocked }, 'reliable');
    this.callbacks.onConsolesChanged?.(list, this.consolesUnlocked);
  }

  private applyHostRevive(targetId: string, byId: string): void {
    const target = this.players.get(targetId);
    if (!target || !target.downed) return;
    target.downed = false;
    target.dead = false;
    target.killedBy = undefined;
    target.health = Math.max(2, Math.floor(target.maxHealth * 0.6));
    this.send({ kind: 'revive_ok', targetId, byId }, 'reliable');
    this.callbacks.onPlayerRevived?.(targetId, byId);
  }

  private applyHostRespawn(targetId: string): void {
    const target = this.players.get(targetId);
    if (!target || !target.connected) return;
    const alive = this.getConnectedPlayers().filter((x) => !x.downed && !x.dead);
    if (alive.length === 0) return;
    const anchor = alive.find((x) => x.id === this.hostId) ?? alive[0];
    const maxHp = this.playMode === 'test' ? 5 : 3;
    target.downed = false;
    target.dead = false;
    target.killedBy = undefined;
    target.health = maxHp;
    target.maxHealth = maxHp;
    this.send(
      {
        kind: 'respawn_ok',
        targetId,
        x: anchor.x,
        y: anchor.y,
        z: anchor.z,
        yaw: anchor.yaw,
        health: target.health,
        maxHealth: target.maxHealth,
      },
      'reliable',
    );
    this.callbacks.onPlayerRespawned?.(targetId, anchor.x, anchor.y, anchor.z, anchor.yaw, target.health);
    this.callbacks.onRosterChanged?.();
  }

  private handleEnvelope(env: CoopPacketEnvelope): void {
    if (env.senderId === this.localId) return;
    if (env.targetId && env.targetId !== this.localId) return;
    const rawPayload = env.payload as PacketPayload;
    if (!rawPayload || typeof rawPayload !== 'object' || !('kind' in rawPayload)) return;

    if (!this.active && rawPayload.kind === 'join_req' && this.transport) {
      const closedAt = this.recentlyClosedRooms.get(env.roomCode);
      if (closedAt && Date.now() - closedAt < 60_000) {
        this.transport.send({
          roomCode: env.roomCode,
          senderId: this.localId,
          targetId: env.senderId,
          channel: 'reliable',
          payload: { kind: 'join_reject', reason: 'ROOM_CLOSED' },
        });
      }
      return;
    }
    if (!this.active || env.roomCode !== this.roomCode) return;

    this.lastSeenPeerMs.set(env.senderId, Date.now());
    const p = rawPayload;

    switch (p.kind) {
      case 'join_req': {
        if (!this.isHost()) return;
        const existing = this.players.get(p.player.id);
        if (existing && existing.connected) {
          // Idempotent duplicate join handshake from an already connected member
          existing.name = p.player.name;
          existing.suitColor = p.player.suitColor;
          this.lastSeenPeerMs.set(existing.id, Date.now());
          this.rosterVersion += 1;
          this.send(
            { kind: 'join_ack', accepted: true, snapshot: this.makeFullSnapshot() },
            'reliable',
            p.player.id,
          );
          this.broadcastRoster();
          this.callbacks.onRosterChanged?.();
          return;
        }
        if (existing && !existing.connected) {
          // Returning disconnected players receive no reservation and follow open-slot capacity rules
          this.players.delete(existing.id);
          this.remotes.delete(existing.id);
          this.readyLevelLoadedIds.delete(existing.id);
        }

        const connectedCount = this.getPlayerCount();
        if (connectedCount >= MAX_COOP_PLAYERS) {
          this.send({ kind: 'join_reject', reason: 'ROOM_FULL' }, 'reliable', p.player.id);
          return;
        }

        const usedSlots = new Set<number>();
        for (const x of this.players.values()) {
          if (x.connected && x.slotIndex >= 0) usedSlots.add(x.slotIndex);
        }
        let slot = 0;
        while (usedSlots.has(slot) && slot < MAX_COOP_PLAYERS) slot++;
        if (slot >= MAX_COOP_PLAYERS) {
          this.send({ kind: 'join_reject', reason: 'ROOM_FULL' }, 'reliable', p.player.id);
          return;
        }
        // Evict any disconnected placeholder previously holding this recycled slot
        for (const [oldId, oldPlayer] of this.players.entries()) {
          if (!oldPlayer.connected) {
            this.players.delete(oldId);
            this.remotes.delete(oldId);
          }
        }

        const maxHp = this.playMode === 'test' ? 5 : 3;
        const joined: CoopPlayerState = {
          ...p.player,
          slotIndex: slot,
          isHost: false,
          connected: true,
          ready: !this.inLobby,
          downed: false,
          health: maxHp,
          maxHealth: maxHp,
        };
        this.players.set(joined.id, joined);
        this.lastSeenPeerMs.set(joined.id, Date.now());
        this.ensureRemoteRecord(joined);
        this.rosterVersion += 1;

        this.send(
          { kind: 'join_ack', accepted: true, snapshot: this.makeFullSnapshot() },
          'reliable',
          joined.id,
        );
        this.broadcastRoster();
        this.callbacks.onRosterChanged?.();
        this.callbacks.onStatusMessage?.(
          this.inLobby ? `${joined.name} joined the squad` : `${joined.name} deployed mid-run`,
        );
        break;
      }

      case 'join_ack': {
        this.clearJoinWait();
        this.applyFullSnapshot(p.snapshot);
        this.lastHostHeartbeatMs = Date.now();
        this.callbacks.onRosterChanged?.();
        if (!p.snapshot.inLobby) {
          this.callbacks.onWorldTransition?.(this.levelId, this.levelSeed, this.playMode, {
            playFallCutscene: false,
            savedCheckpoint: p.snapshot.savedCheckpoint ?? null,
          });
          if (p.snapshot.pendingTransition) {
            this.callbacks.onPendingTransition?.({ ...p.snapshot.pendingTransition });
          }
        }
        const resolve = this.pendingJoinResolve;
        this.pendingJoinResolve = null;
        resolve?.({ ok: true });
        break;
      }

      case 'join_reject': {
        this.clearJoinWait();
        const resolve = this.pendingJoinResolve;
        this.pendingJoinResolve = null;
        this.leaveRoom(false);
        resolve?.({ ok: false, reason: p.reason });
        break;
      }

      case 'profile_update': {
        const target = this.players.get(p.id);
        if (target) {
          target.name = p.name;
          target.suitColor = p.suitColor;
          if (p.avatarUrl !== undefined) target.avatarUrl = p.avatarUrl;
        }
        if (this.isHost()) {
          this.rosterVersion += 1;
          this.broadcastRoster();
        }
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'ready_toggle': {
        const target = this.players.get(p.id);
        if (target) {
          target.ready = target.isHost ? true : Boolean(p.ready);
        }
        if (this.isHost()) {
          this.rosterVersion += 1;
          this.broadcastRoster();
        }
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'roster_sync': {
        if (this.isHost() && p.hostId !== this.localId) {
          // Deterministic tie-breaker: higher rosterVersion wins, or lexicographically smaller hostId on equal version
          const incomingWins =
            p.rosterVersion > this.rosterVersion ||
            (p.rosterVersion === this.rosterVersion && p.hostId.localeCompare(this.localId) < 0);
          if (!incomingWins) break;
        }
        if (p.rosterVersion < this.lastAppliedRosterVersion) break;
        this.lastAppliedRosterVersion = p.rosterVersion;
        this.rosterVersion = Math.max(this.rosterVersion, p.rosterVersion);
        this.hostId = p.hostId;
        this.inLobby = p.inLobby;
        this.lastHostHeartbeatMs = Date.now();
        const myPrev = this.players.get(this.localId);
        const incomingIds = new Set(p.players.map((x) => x.id));
        for (const existingId of Array.from(this.players.keys())) {
          if (existingId !== this.localId && !incomingIds.has(existingId)) {
            this.players.delete(existingId);
            this.remotes.delete(existingId);
          }
        }
        let remoteMarkedMeDisconnected = false;
        for (const ps of p.players) {
          if (ps.id === this.localId) {
            if (!ps.connected) remoteMarkedMeDisconnected = true;
            this.players.set(ps.id, { ...ps, connected: true });
          } else {
            this.players.set(ps.id, ps);
            this.ensureRemoteRecord(ps);
          }
        }
        if (!incomingIds.has(this.localId) && myPrev) {
          myPrev.connected = true;
          this.players.set(this.localId, myPrev);
          remoteMarkedMeDisconnected = true;
        }
        if (remoteMarkedMeDisconnected && !this.isHost()) {
          const me = this.players.get(this.localId);
          if (me) this.send({ kind: 'join_req', player: me }, 'reliable');
        }
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'client_state': {
        if (!this.isHost()) return;
        const target = this.players.get(p.player.id);
        if (target && p.seq >= target.lastSeq) {
          Object.assign(target, p.player);
          target.connected = true;
          this.ensureRemoteRecord(target);
        }
        break;
      }

      case 'world_snapshot': {
        if (this.isHost()) return;
        this.lastHostHeartbeatMs = Date.now();
        for (const ps of p.players) {
          if (ps.id === this.localId) {
            const me = this.players.get(this.localId);
            if (me) {
              me.downed = ps.downed;
              me.health = ps.health;
              me.slotIndex = ps.slotIndex;
              me.isHost = ps.isHost;
            }
          } else {
            this.players.set(ps.id, ps);
            this.ensureRemoteRecord(ps);
          }
        }
        if (p.entities.length > 0) {
          this.lastEntities = p.entities;
          this.callbacks.onEntitySnapshots?.(p.entities);
        }
        break;
      }

      case 'pickup_req': {
        if (!this.isHost()) return;
        this.applyHostPickup(env.senderId, p.pickupId, p.pickupKind);
        break;
      }

      case 'pickup_ok': {
        if (this.isHost()) return;
        this.collectedIds.add(p.pickupId);
        this.fusesCollected = p.fusesCollected;
        this.callbacks.onPickupCollected?.(p.pickupId, p.collectorId, p.pickupKind, p.fusesCollected);
        break;
      }

      case 'door_req': {
        if (!this.isHost()) return;
        this.applyHostDoorToggle(p.doorId);
        break;
      }

      case 'door_ok': {
        if (this.isHost()) return;
        this.doors.set(p.door.id, p.door);
        this.callbacks.onDoorChanged?.(p.door);
        break;
      }

      case 'valve_req': {
        if (!this.isHost()) return;
        this.applyHostValveActivate(env.senderId);
        break;
      }

      case 'valve_ok': {
        if (this.isHost()) return;
        this.valveActivated = true;
        this.callbacks.onValveActivated?.(p.byId);
        break;
      }

      case 'console_req': {
        if (!this.isHost()) return;
        this.applyHostConsolePress(env.senderId, p.consoleId);
        break;
      }

      case 'consoles_ok': {
        if (this.isHost()) return;
        for (const c of p.consoles) this.consoles.set(c.id, c);
        this.consolesUnlocked = p.unlocked;
        this.callbacks.onConsolesChanged?.(p.consoles, p.unlocked);
        break;
      }

      case 'level_transition': {
        if (this.isHost()) return;
        this.inLobby = false;
        this.partyPaused = false;
        this.partyPausedById = null;
        this.partyPausedByName = '';
        this.pendingTransition = null;
        this.levelId = p.levelId;
        this.levelSeed = p.levelSeed;
        this.playMode = p.playMode;
        this.readyLevelLoadedIds.clear();
        if (p.savedCheckpoint && p.savedCheckpoint.levelId === p.levelId) {
          this.restoreSavedCheckpointData(p.savedCheckpoint);
        } else {
          this.savedCheckpoint = null;
          if (p.resetObjects) {
            this.resetLevelSharedObjects();
          }
        }
        for (const pl of this.players.values()) {
          pl.downed = false;
          pl.dead = false;
          pl.killedBy = undefined;
          pl.health = this.playMode === 'test' ? 5 : 3;
          pl.maxHealth = this.playMode === 'test' ? 5 : 3;
        }
        this.callbacks.onRosterChanged?.();
        this.callbacks.onWorldTransition?.(this.levelId, this.levelSeed, this.playMode, {
          playFallCutscene: p.playFallCutscene,
          savedCheckpoint: p.savedCheckpoint ?? null,
        });
        break;
      }

      case 'level_complete_sync': {
        if (this.isHost()) return;
        this.pendingTransition = p.transition ? { ...p.transition } : null;
        this.callbacks.onPendingTransition?.(this.pendingTransition);
        break;
      }

      case 'level_loaded': {
        if (!this.isHost()) return;
        if (p.levelId !== this.levelId) return;
        this.readyLevelLoadedIds.add(env.senderId);
        const allReady = this.getConnectedPlayers().every((pl) => this.readyLevelLoadedIds.has(pl.id));
        if (allReady) {
          this.send({ kind: 'level_all_ready', levelId: this.levelId }, 'reliable');
          this.callbacks.onAllPlayersLevelLoaded?.(this.levelId);
        }
        break;
      }

      case 'level_all_ready': {
        if (this.isHost()) return;
        if (p.levelId === this.levelId) {
          this.callbacks.onAllPlayersLevelLoaded?.(p.levelId);
        }
        break;
      }

      case 'return_to_lobby': {
        if (this.isHost()) return;
        this.inLobby = true;
        this.partyPaused = false;
        this.partyPausedById = null;
        this.partyPausedByName = '';
        this.pendingTransition = null;
        this.savedCheckpoint = null;
        this.readyLevelLoadedIds.clear();
        this.resetLevelSharedObjects();
        for (const pl of this.players.values()) {
          pl.downed = false;
          pl.dead = false;
          pl.killedBy = undefined;
          pl.ready = true;
        }
        this.callbacks.onRosterChanged?.();
        this.callbacks.onReturnToLobby?.();
        break;
      }

      case 'party_pause_req': {
        if (!this.isHost()) return;
        this.applyHostPartyPause(p.paused, env.senderId);
        break;
      }

      case 'party_pause_sync': {
        if (this.isHost()) return;
        this.partyPaused = Boolean(p.paused);
        this.partyPausedById = this.partyPaused ? p.byId : null;
        this.partyPausedByName = this.partyPaused ? p.byName : '';
        this.callbacks.onPartyPauseChanged?.(this.partyPaused, this.partyPausedById, this.partyPausedByName);
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'exit_req': {
        if (!this.isHost()) return;
        // Signal UI/engine on host that a teammate reached unlocked threshold
        this.callbacks.onStatusMessage?.('A teammate triggered the Exit Threshold!');
        break;
      }

      case 'downed_report': {
        if (!this.isHost()) return;
        const sender = this.players.get(env.senderId);
        if (sender) {
          sender.health = p.health;
          sender.downed = p.downed;
          if (p.meta?.dead !== undefined) sender.dead = p.meta.dead;
          if (p.meta?.killedBy !== undefined) sender.killedBy = p.meta.killedBy;
          this.send(
            { kind: 'damage_sync', targetId: sender.id, health: sender.health, downed: sender.downed, meta: p.meta },
            'reliable',
          );
          this.callbacks.onRosterChanged?.();
        }
        break;
      }

      case 'revive_req': {
        if (!this.isHost()) return;
        this.applyHostRevive(p.targetId, env.senderId);
        break;
      }

      case 'revive_ok': {
        if (this.isHost()) return;
        const target = this.players.get(p.targetId);
        if (target) {
          target.downed = false;
          target.dead = false;
          target.killedBy = undefined;
          target.health = Math.max(2, Math.floor(target.maxHealth * 0.6));
        }
        this.callbacks.onPlayerRevived?.(p.targetId, p.byId);
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'respawn_req': {
        if (!this.isHost()) return;
        this.applyHostRespawn(env.senderId);
        break;
      }

      case 'respawn_ok': {
        if (this.isHost()) return;
        const target = this.players.get(p.targetId);
        if (target) {
          target.downed = false;
          target.dead = false;
          target.killedBy = undefined;
          target.health = p.health;
          target.maxHealth = p.maxHealth;
        }
        this.callbacks.onPlayerRespawned?.(p.targetId, p.x, p.y, p.z, p.yaw, p.health);
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'damage_sync': {
        const target = this.players.get(p.targetId);
        if (target) {
          target.health = p.health;
          target.downed = p.downed;
          if (p.meta?.dead !== undefined) target.dead = p.meta.dead;
          if (p.meta?.killedBy !== undefined) target.killedBy = p.meta.killedBy;
        }
        this.callbacks.onPlayerDamaged?.(p.targetId, p.health, p.downed, p.damageEventId, p.entityKind, p.meta);
        this.callbacks.onRosterChanged?.();
        break;
      }

      case 'radio_ping': {
        this.callbacks.onRadioPing?.(p.ping);
        break;
      }

      case 'ending_event': {
        if (!this.isHost()) {
          this.callbacks.onEndingEvent?.(p.stage, p.elapsedRunSec);
        }
        break;
      }

      case 'host_ping': {
        if (env.senderId === this.hostId) {
          this.lastHostHeartbeatMs = Date.now();
        }
        break;
      }

      case 'client_ping': {
        // lastSeenPeerMs already updated at handleEnvelope entry
        break;
      }

      case 'peer_leave': {
        const left = this.players.get(env.senderId);
        if (left) {
          this.players.delete(env.senderId);
          this.remotes.delete(env.senderId);
          this.readyLevelLoadedIds.delete(env.senderId);
          this.lastSeenPeerMs.delete(env.senderId);
          this.callbacks.onStatusMessage?.(`${left.name} left — slot opened`);
        }
        if (env.senderId === this.hostId) {
          this.electDeterministicHost();
        } else if (this.isHost()) {
          if (this.partyPaused && this.partyPausedById === env.senderId) {
            this.applyHostPartyPause(false, this.localId);
          }
          this.rosterVersion += 1;
          this.broadcastRoster();
        }
        this.callbacks.onRosterChanged?.();
        break;
      }
    }
  }

  private electDeterministicHost(): void {
    const alive = this.getConnectedPlayers().sort((a, b) => a.slotIndex - b.slotIndex || a.id.localeCompare(b.id));
    if (alive.length === 0) return;
    const newHost = alive[0];
    this.hostId = newHost.id;
    this.lastHostHeartbeatMs = Date.now();
    for (const p of this.players.values()) {
      p.isHost = p.id === this.hostId;
      if (p.isHost) p.ready = true;
    }
    const localBecameHost = this.hostId === this.localId;
    if (localBecameHost) {
      if (this.partyPaused && (!this.partyPausedById || !this.players.has(this.partyPausedById))) {
        this.applyHostPartyPause(false, this.localId);
      }
      this.rosterVersion += 1;
      this.broadcastRoster();
    }
    this.callbacks.onHostMigrated?.(this.hostId, localBecameHost);
    this.callbacks.onStatusMessage?.(
      localBecameHost ? 'Host left — you are now session Host' : `Host migrated to ${newHost.name}`,
    );
    this.callbacks.onRosterChanged?.();
  }

  private ensureRemoteRecord(s: CoopPlayerState): void {
    if (s.id === this.localId) return;
    const now = Date.now();
    if (s.animSeed === undefined) {
      s.animSeed = computePlayerAnimSeed(s.id);
    }
    const existing = this.remotes.get(s.id);
    if (!existing) {
      this.remotes.set(s.id, {
        state: { ...s },
        renderX: s.x,
        renderY: s.y,
        renderZ: s.z,
        renderYaw: s.yaw,
        renderPitch: s.pitch,
        renderSpeed: s.speed,
        renderVelX: s.velX ?? 0,
        renderVelZ: s.velZ ?? 0,
        renderAccelX: 0,
        renderAccelZ: 0,
        lastUpdateMs: now,
        prevRenderYaw: s.yaw,
        turnDeltaYaw: 0,
      });
    } else {
      Object.assign(existing.state, s);
      existing.lastUpdateMs = now;
    }
  }

  private broadcastRoster(): void {
    this.send(
      {
        kind: 'roster_sync',
        rosterVersion: this.rosterVersion,
        players: this.getAllPlayers(),
        hostId: this.hostId,
        inLobby: this.inLobby,
      },
      'reliable',
    );
  }

  private makeFullSnapshot(): FullRoomSnapshot {
    const alive = this.getConnectedPlayers();
    const anchor =
      alive.find((p) => p.id === this.hostId && !p.downed) ??
      alive.find((p) => !p.downed) ??
      this.players.get(this.hostId) ??
      this.players.get(this.localId);
    const defaultMaxHp = this.playMode === 'test' ? 5 : 3;
    let cp: LevelCheckpointState | null = this.savedCheckpoint ? { ...this.savedCheckpoint } : null;
    if (!this.inLobby) {
      cp = {
        levelId: this.levelId,
        levelSeed: this.levelSeed,
        playerX: anchor?.x ?? cp?.playerX ?? 0,
        playerY: anchor?.y ?? cp?.playerY ?? 0,
        playerZ: anchor?.z ?? cp?.playerZ ?? 0,
        playerYaw: anchor?.yaw ?? cp?.playerYaw ?? 0,
        health: defaultMaxHp,
        stamina: 100,
        sanity: 100,
        battery: 100,
        flashlightOn: true,
        collectedIds: Array.from(this.collectedIds),
        fusesCollected: this.fusesCollected,
        valveActivated: this.valveActivated,
        doors: this.getSharedDoors(),
        consoles: this.getCoopConsoles(),
        consolesUnlocked: this.consolesUnlocked,
      };
    }
    return {
      roomCode: this.roomCode,
      hostId: this.hostId,
      rosterVersion: this.rosterVersion,
      inLobby: this.inLobby,
      levelId: this.levelId,
      levelSeed: this.levelSeed,
      playMode: this.playMode,
      partySaveId: this.partySaveId || undefined,
      players: this.getAllPlayers(),
      collectedIds: Array.from(this.collectedIds),
      fusesCollected: this.fusesCollected,
      valveActivated: this.valveActivated,
      doors: this.getSharedDoors(),
      consoles: this.getCoopConsoles(),
      consolesUnlocked: this.consolesUnlocked,
      entities: this.lastEntities,
      savedCheckpoint: cp,
      pendingTransition: this.pendingTransition ? { ...this.pendingTransition } : null,
      partyPaused: this.partyPaused,
      partyPausedById: this.partyPausedById,
      partyPausedByName: this.partyPausedByName,
    };
  }

  private restoreSavedCheckpointData(cp: LevelCheckpointState): void {
    this.savedCheckpoint = { ...cp };
    this.collectedIds = new Set(cp.collectedIds);
    this.fusesCollected = cp.fusesCollected;
    this.valveActivated = cp.valveActivated;
    this.doors.clear();
    for (const d of cp.doors) this.doors.set(d.id, { ...d });
    this.consoles.clear();
    for (const c of cp.consoles) this.consoles.set(c.id, { ...c });
    const vals = Array.from(this.consoles.values());
    this.consolesUnlocked = vals.length === 0 || vals.every((c) => c.activated);
  }

  private applyFullSnapshot(snap: FullRoomSnapshot): void {
    this.roomCode = snap.roomCode;
    if (snap.partySaveId) this.partySaveId = snap.partySaveId;
    this.rosterVersion = Math.max(this.rosterVersion, snap.rosterVersion);
    this.levelId = snap.levelId;
    this.levelSeed = snap.levelSeed;
    this.playMode = snap.playMode;
    this.savedCheckpoint = snap.savedCheckpoint ? { ...snap.savedCheckpoint } : null;
    this.pendingTransition = snap.pendingTransition ? { ...snap.pendingTransition } : null;
    this.partyPaused = Boolean(snap.partyPaused);
    this.partyPausedById = this.partyPaused ? (snap.partyPausedById ?? null) : null;
    this.partyPausedByName = this.partyPaused ? (snap.partyPausedByName ?? '') : '';
    if (snap.rosterVersion >= this.lastAppliedRosterVersion) {
      this.hostId = snap.hostId;
      this.inLobby = snap.inLobby;
      this.lastAppliedRosterVersion = snap.rosterVersion;
      this.players.clear();
      this.remotes.clear();
      for (const p of snap.players) {
        this.players.set(p.id, p);
        if (p.id !== this.localId) this.ensureRemoteRecord(p);
      }
    }
    this.collectedIds = new Set(snap.collectedIds);
    this.fusesCollected = snap.fusesCollected;
    this.valveActivated = snap.valveActivated;
    this.doors.clear();
    for (const d of snap.doors) this.doors.set(d.id, d);
    this.consoles.clear();
    for (const c of snap.consoles) this.consoles.set(c.id, c);
    this.consolesUnlocked = snap.consolesUnlocked;
    this.lastEntities = snap.entities;
  }

  private resetLevelSharedObjects(): void {
    this.collectedIds.clear();
    this.fusesCollected = 0;
    this.valveActivated = false;
    this.doors.clear();
    this.lastDoorToggleMs.clear();
    this.consoles.clear();
    this.consolesUnlocked = true;
    this.lastEntities = [];
  }

  private resetInternalState(): void {
    this.clearKeepaliveTimer();
    this.transport?.setActiveRoom?.('', this.localId);
    this.active = false;
    this.inLobby = false;
    this.partyPaused = false;
    this.partyPausedById = null;
    this.partyPausedByName = '';
    this.roomCode = '';
    this.hostId = '';
    this.partySaveId = '';
    this.rosterVersion = 0;
    this.lastAppliedRosterVersion = -1;
    this.savedCheckpoint = null;
    this.pendingTransition = null;
    this.readyLevelLoadedIds.clear();
    this.players.clear();
    this.remotes.clear();
    this.lastSeenPeerMs.clear();
    this.prevFlashByPeer.clear();
    this.prevStepPhaseByPeer.clear();
    this.resetLevelSharedObjects();
  }

  private ensureKeepaliveTimer(): void {
    if (typeof window === 'undefined' || this.keepaliveTimer) return;
    this.keepaliveTimer = setInterval(() => {
      if (!this.active) {
        this.clearKeepaliveTimer();
        return;
      }
      this.sendHeartbeatTick(Date.now());
    }, 1000);
  }

  private clearKeepaliveTimer(): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  private sendHeartbeatTick(nowMs: number): void {
    if (!this.active || !this.transport) return;
    if (this.isHost()) {
      this.lastHostHeartbeatMs = nowMs;
      if (nowMs - this.lastLobbyPingMs >= 1000 && (this.inLobby || nowMs - this.lastSnapshotSendMs >= 900)) {
        this.lastLobbyPingMs = nowMs;
        this.send({ kind: 'host_ping' }, this.inLobby ? 'reliable' : 'fast');
      }
    } else if (nowMs - this.lastClientPingMs >= 2000 && (this.inLobby || nowMs - this.lastSendStateMs >= 1800)) {
      this.lastClientPingMs = nowMs;
      this.send({ kind: 'client_ping' }, this.inLobby ? 'reliable' : 'fast');
    }
  }

  private clearJoinWait(): void {
    if (this.joinWaitTimer) {
      clearTimeout(this.joinWaitTimer);
      this.joinWaitTimer = null;
    }
  }

  private makeBlankPlayer(
    id: string,
    name: string,
    suitColor: SuitColorId,
    slotIndex: number,
    isHost: boolean,
    avatarUrl?: string,
  ): CoopPlayerState {
    return {
      id,
      name: name.trim().slice(0, 18) || 'Operative',
      avatarUrl,
      suitColor,
      slotIndex,
      isHost,
      connected: true,
      ready: isHost,
      downed: false,
      health: 3,
      maxHealth: 3,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      lookDirX: 0,
      lookDirY: 0,
      lookDirZ: -1,
      anim: 'idle',
      speed: 0,
      velX: 0,
      velZ: 0,
      animSeed: computePlayerAnimSeed(id),
      flashlightOn: false,
      isCrouching: false,
      isSprinting: false,
      isHiding: false,
      lastSeq: 0,
    };
  }

  private send(payload: PacketPayload, channel: 'fast' | 'reliable', targetId?: string): void {
    if (!this.transport || !this.roomCode) return;
    this.transport.send({
      roomCode: this.roomCode,
      senderId: this.localId,
      targetId,
      channel,
      payload,
    });
  }
}
