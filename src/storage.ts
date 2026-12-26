import { crazyGames } from './crazygames.ts';
import type {
  AudioMixerSettings,
  GameSettings,
  KeyBindAction,
  KeyBindings,
  LevelCheckpointState,
  SaveData,
  SaveSlotRecord,
} from './types.ts';

const SAVE_KEY = 'backrooms_archive_100_save_v1';
const LEGACY_SLOTS_KEY = 'backrooms_archive_100_slots_v2';
const SOLO_SLOTS_KEY = 'backrooms_archive_100_solo_slots_v3';
const PARTY_SLOTS_KEY = 'backrooms_archive_100_party_slots_v3';
const MIGRATED_V3_KEY = 'backrooms_archive_100_migrated_v3';
const SLOTS_CORRUPT_BACKUP_KEY = 'backrooms_archive_100_slots_v2_corrupt_backup';
const SETTINGS_KEY = 'backrooms_archive_100_settings_v1';

// In-memory storage mirror for headless Node tests or sandboxed frames where localStorage is restricted
const memoryStorage = new Map<string, string>();

function storageGet(key: string): string | null {
  try {
    const cgVal = crazyGames.getDataItem(key);
    if (cgVal !== null) return cgVal;
  } catch {
    // fall through
  }
  return memoryStorage.get(key) ?? null;
}

function storageSet(key: string, value: string): boolean {
  memoryStorage.set(key, value);
  try {
    crazyGames.setDataItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_AUDIO_MIXER: AudioMixerSettings = {
  master: 0.75,
  ambient: 0.85,
  music: 0.72,
  horror: 0.85,
  entity: 0.9,
  sfx: 0.86,
  ui: 0.75,
};

export const DEFAULT_KEYBINDS: KeyBindings = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  interact: 'KeyE',
  flashlight: 'KeyF',
  almondWater: 'KeyQ',
  medkit: 'Digit2',
  battery: 'Digit3',
  emf: 'KeyG',
  minimap: 'KeyM',
  ping: 'KeyT',
};

export const KEYBIND_LABELS: Record<KeyBindAction, { label: string; hint: string }> = {
  moveForward: { label: 'MOVE FORWARD', hint: 'Walk forward through corridors' },
  moveBackward: { label: 'MOVE BACKWARD', hint: 'Step backward carefully' },
  moveLeft: { label: 'STRAFE LEFT', hint: 'Sidestep left' },
  moveRight: { label: 'STRAFE RIGHT', hint: 'Sidestep right' },
  sprint: { label: 'SPRINT', hint: 'Hold to run faster (drains stamina in Story Mode)' },
  crouch: { label: 'CROUCH', hint: 'Hold to sneak silently and reduce visibility' },
  interact: { label: 'INTERACT / PICKUP', hint: 'Open doors, collect items, press consoles, revive allies' },
  flashlight: { label: 'FLASHLIGHT TOGGLE', hint: 'Toggle light (Right Mouse Button also toggles)' },
  almondWater: { label: 'DRINK ALMOND WATER', hint: 'Restore sanity & stamina' },
  medkit: { label: 'USE MEDKIT', hint: 'Restore +1 Health' },
  battery: { label: 'RELOAD BATTERY', hint: 'Load spare cell (+65% flashlight charge)' },
  emf: { label: 'TOGGLE EMF RADAR', hint: 'Show or hide anomaly signal telemetry' },
  minimap: { label: 'TOGGLE FLOOR MAP', hint: 'Show or hide explored sector map' },
  ping: { label: 'SQUAD RADIO PING', hint: 'Mark your location or call for help in Co-op' },
};

export const DEFAULT_SETTINGS: GameSettings = {
  language: 'en',
  sensitivity: 1.0,
  fov: 76,
  volume: 0.75,
  muted: false,
  menuAmbienceVolume: 0.75,
  menuAmbienceMuted: false,
  audioMixer: { ...DEFAULT_AUDIO_MIXER },
  keybinds: { ...DEFAULT_KEYBINDS },
  vhsFilter: true,
  quality: 'high',
  showMinimap: false,
  showEmf: false,
  invertY: false,
};

export function normalizeAudioMixer(raw?: Partial<AudioMixerSettings>, legacyVolume = 0.75, legacyMenuVol = 0.75): AudioMixerSettings {
  const clamp = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb;
  return {
    master: clamp(raw?.master, clamp(legacyVolume, DEFAULT_AUDIO_MIXER.master)),
    ambient: clamp(raw?.ambient, DEFAULT_AUDIO_MIXER.ambient),
    music: clamp(raw?.music, clamp(legacyMenuVol, DEFAULT_AUDIO_MIXER.music)),
    horror: clamp(raw?.horror, DEFAULT_AUDIO_MIXER.horror ?? 0.85),
    entity: clamp(raw?.entity, DEFAULT_AUDIO_MIXER.entity),
    sfx: clamp(raw?.sfx, DEFAULT_AUDIO_MIXER.sfx),
    ui: clamp(raw?.ui, DEFAULT_AUDIO_MIXER.ui),
  };
}

export function normalizeKeyBindings(raw?: Partial<KeyBindings>): KeyBindings {
  const out: KeyBindings = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(DEFAULT_KEYBINDS) as KeyBindAction[]) {
    const val = raw[k];
    if (typeof val === 'string' && val.trim().length > 0 && val !== 'Escape') {
      out[k] = val;
    }
  }
  return out;
}

export function findKeyBindConflict(
  binds: KeyBindings,
  targetAction: KeyBindAction,
  candidateCode: string,
): KeyBindAction | null {
  for (const act of Object.keys(DEFAULT_KEYBINDS) as KeyBindAction[]) {
    if (act === targetAction) continue;
    if (binds[act] === candidateCode) {
      return act;
    }
  }
  return null;
}

export function formatKeyCodeLabel(code: string): string {
  if (!code) return 'UNBOUND';
  if (code === 'MouseLeft') return 'LMB';
  if (code === 'MouseRight') return 'RMB';
  if (code === 'MouseMiddle') return 'MMB';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code === 'Space') return 'SPACE';
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5).toUpperCase();
  return code.toUpperCase();
}

export function createDefaultSave(): SaveData {
  return {
    currentLevel: 1,
    highestUnlocked: 1,
    completedLevels: [],
    discoveredNotes: [],
    collectedRelics: [],
    playMode: 'story',
    difficulty: 'survival',
    unlockAllExplorer: true,
    inventory: {
      almondWater: 2,
      batteries: 2,
      medkits: 1,
    },
    totalDeaths: 0,
    totalEscapes: 0,
    bestRunSeconds: null,
    playerName: 'Operative',
    suitColor: 'yellow',
  };
}

export function sanitizeSaveData(parsed?: Partial<SaveData> | null): SaveData {
  const base = createDefaultSave();
  if (!parsed || typeof parsed !== 'object') return base;
  const playMode = parsed.playMode ?? (parsed.difficulty === 'explorer' ? 'test' : 'story');
  return {
    ...base,
    ...parsed,
    activeSlotId: typeof parsed.activeSlotId === 'string' ? parsed.activeSlotId : undefined,
    playMode,
    difficulty: playMode === 'test' ? 'explorer' : 'survival',
    currentLevel: typeof parsed.currentLevel === 'number' && Number.isFinite(parsed.currentLevel) ? parsed.currentLevel : base.currentLevel,
    highestUnlocked: typeof parsed.highestUnlocked === 'number' && Number.isFinite(parsed.highestUnlocked) ? parsed.highestUnlocked : base.highestUnlocked,
    playerName:
      typeof parsed.playerName === 'string' && parsed.playerName.trim()
        ? parsed.playerName.trim().slice(0, 18)
        : base.playerName,
    suitColor: parsed.suitColor ?? base.suitColor,
    inventory: {
      almondWater:
        typeof parsed.inventory?.almondWater === 'number' && Number.isFinite(parsed.inventory.almondWater)
          ? Math.max(0, parsed.inventory.almondWater)
          : base.inventory.almondWater,
      batteries:
        typeof parsed.inventory?.batteries === 'number' && Number.isFinite(parsed.inventory.batteries)
          ? Math.max(0, parsed.inventory.batteries)
          : base.inventory.batteries,
      medkits:
        typeof parsed.inventory?.medkits === 'number' && Number.isFinite(parsed.inventory.medkits)
          ? Math.max(0, parsed.inventory.medkits)
          : base.inventory.medkits,
    },
    completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels.filter((n) => typeof n === 'number') : [],
    discoveredNotes: Array.isArray(parsed.discoveredNotes) ? parsed.discoveredNotes.filter((n) => typeof n === 'number') : [],
    collectedRelics: Array.isArray(parsed.collectedRelics) ? parsed.collectedRelics.filter((s) => typeof s === 'string') : [],
  };
}

export function loadSaveData(): SaveData {
  try {
    const raw = storageGet(SAVE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return sanitizeSaveData(parsed);
  } catch {
    return createDefaultSave();
  }
}

export function writeSaveData(data: SaveData): void {
  storageSet(SAVE_KEY, JSON.stringify(data));
}

function sanitizeCheckpoint(raw?: Partial<LevelCheckpointState> | null): LevelCheckpointState | null {
  if (!raw || typeof raw !== 'object' || typeof raw.levelId !== 'number') return null;
  return {
    levelId: raw.levelId,
    levelSeed: typeof raw.levelSeed === 'number' && Number.isFinite(raw.levelSeed) ? raw.levelSeed : 42,
    playerX: typeof raw.playerX === 'number' && Number.isFinite(raw.playerX) ? raw.playerX : 0,
    playerY: typeof raw.playerY === 'number' && Number.isFinite(raw.playerY) ? raw.playerY : 0,
    playerZ: typeof raw.playerZ === 'number' && Number.isFinite(raw.playerZ) ? raw.playerZ : 0,
    playerYaw: typeof raw.playerYaw === 'number' && Number.isFinite(raw.playerYaw) ? raw.playerYaw : 0,
    health: typeof raw.health === 'number' && Number.isFinite(raw.health) ? Math.max(1, raw.health) : 3,
    stamina: typeof raw.stamina === 'number' && Number.isFinite(raw.stamina) ? Math.max(0, Math.min(100, raw.stamina)) : 100,
    sanity: typeof raw.sanity === 'number' && Number.isFinite(raw.sanity) ? Math.max(0, Math.min(100, raw.sanity)) : 100,
    battery: typeof raw.battery === 'number' && Number.isFinite(raw.battery) ? Math.max(0, Math.min(100, raw.battery)) : 100,
    flashlightOn: Boolean(raw.flashlightOn),
    collectedIds: Array.isArray(raw.collectedIds) ? raw.collectedIds.filter((s) => typeof s === 'string') : [],
    fusesCollected: typeof raw.fusesCollected === 'number' && Number.isFinite(raw.fusesCollected) ? Math.max(0, raw.fusesCollected) : 0,
    valveActivated: Boolean(raw.valveActivated),
    doors: Array.isArray(raw.doors) ? raw.doors : [],
    consoles: Array.isArray(raw.consoles) ? raw.consoles : [],
    consolesUnlocked: Boolean(raw.consolesUnlocked),
  };
}

function resolveSaveCategory(raw?: Partial<SaveSlotRecord> | null): 'solo' | 'party' {
  if (raw?.saveCategory === 'party' || raw?.sessionMode === 'multiplayer') return 'party';
  return 'solo';
}

function sanitizeSaveSlot(raw?: Partial<SaveSlotRecord> | null, forceCategory?: 'solo' | 'party'): SaveSlotRecord | null {
  if (!raw || typeof raw !== 'object' || typeof raw.slotId !== 'string' || !raw.slotId.trim()) return null;
  const cat = forceCategory ?? resolveSaveCategory(raw);
  const cleanSave = sanitizeSaveData(raw.saveData);
  cleanSave.activeSlotId = raw.slotId;
  return {
    slotId: raw.slotId,
    slotName:
      typeof raw.slotName === 'string' && raw.slotName.trim()
        ? raw.slotName.trim().slice(0, 32)
        : cat === 'party'
          ? 'Party Game'
          : 'Solo Game',
    saveCategory: cat,
    sessionMode: cat === 'party' ? 'multiplayer' : 'singleplayer',
    hostName:
      typeof raw.hostName === 'string' && raw.hostName.trim()
        ? raw.hostName.trim().slice(0, 18)
        : cleanSave.playerName ?? 'Operative',
    partyMembers: Array.isArray(raw.partyMembers)
      ? raw.partyMembers.filter((m) => typeof m === 'string' && m.trim()).slice(0, 8)
      : [cleanSave.playerName ?? 'Operative'],
    partyRoomCode: cat === 'party' && typeof raw.partyRoomCode === 'string' ? raw.partyRoomCode : undefined,
    backendSyncedAt: typeof raw.backendSyncedAt === 'number' && Number.isFinite(raw.backendSyncedAt) ? raw.backendSyncedAt : undefined,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    lastPlayedAt: typeof raw.lastPlayedAt === 'number' && Number.isFinite(raw.lastPlayedAt) ? raw.lastPlayedAt : Date.now(),
    saveData: cleanSave,
    checkpoint: sanitizeCheckpoint(raw.checkpoint),
  };
}

export interface SaveSlotsLoadResult {
  slots: SaveSlotRecord[];
  corrupted: boolean;
}

function parseBucket(key: string, forceCategory: 'solo' | 'party'): { slots: SaveSlotRecord[]; corrupted: boolean } {
  const raw = storageGet(key);
  if (!raw) return { slots: [], corrupted: false };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const clean = parsed
        .map((item) => sanitizeSaveSlot(item as Partial<SaveSlotRecord>, forceCategory))
        .filter((item): item is SaveSlotRecord => item !== null)
        .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
      return { slots: clean, corrupted: false };
    }
    storageSet(SLOTS_CORRUPT_BACKUP_KEY, raw);
    return { slots: [], corrupted: true };
  } catch {
    storageSet(SLOTS_CORRUPT_BACKUP_KEY, raw);
    return { slots: [], corrupted: true };
  }
}

function ensureLegacyMigration(): { corrupted: boolean } {
  if (storageGet(MIGRATED_V3_KEY) === '1') {
    return { corrupted: false };
  }
  const hasSoloAlready = storageGet(SOLO_SLOTS_KEY) !== null;
  const hasPartyAlready = storageGet(PARTY_SLOTS_KEY) !== null;
  if (hasSoloAlready || hasPartyAlready) {
    storageSet(MIGRATED_V3_KEY, '1');
    return { corrupted: false };
  }

  let corrupted = false;
  const soloMigrated: SaveSlotRecord[] = [];
  const partyMigrated: SaveSlotRecord[] = [];

  const legacySlotsRaw = storageGet(LEGACY_SLOTS_KEY);
  if (legacySlotsRaw) {
    try {
      const parsed = JSON.parse(legacySlotsRaw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const clean = sanitizeSaveSlot(item as Partial<SaveSlotRecord>);
          if (!clean) continue;
          if (clean.saveCategory === 'party') {
            partyMigrated.push(clean);
          } else {
            soloMigrated.push(clean);
          }
        }
      } else {
        storageSet(SLOTS_CORRUPT_BACKUP_KEY, legacySlotsRaw);
        corrupted = true;
      }
    } catch {
      storageSet(SLOTS_CORRUPT_BACKUP_KEY, legacySlotsRaw);
      corrupted = true;
    }
  }

  // Safely migrate legacy v1 save into Solo Games if no Solo save slots existed yet
  if (soloMigrated.length === 0) {
    const legacyV1Raw = storageGet(SAVE_KEY);
    if (legacyV1Raw) {
      try {
        const legacy = sanitizeSaveData(JSON.parse(legacyV1Raw) as Partial<SaveData>);
        const hasProgress =
          legacy.highestUnlocked > 1 ||
          legacy.currentLevel > 1 ||
          legacy.completedLevels.length > 0 ||
          legacy.discoveredNotes.length > 0 ||
          legacy.collectedRelics.length > 0 ||
          legacy.totalEscapes > 0 ||
          legacy.totalDeaths > 0;
        if (hasProgress) {
          const now = Date.now();
          const migratedId = 'solo_legacy_1';
          legacy.activeSlotId = migratedId;
          soloMigrated.push({
            slotId: migratedId,
            slotName: 'Solo Game 1',
            saveCategory: 'solo',
            sessionMode: 'singleplayer',
            hostName: legacy.playerName ?? 'Operative',
            partyMembers: [legacy.playerName ?? 'Operative'],
            createdAt: now,
            lastPlayedAt: now,
            saveData: legacy,
            checkpoint: null,
          });
        }
      } catch {
        // Ignore corrupt legacy fallback without throwing
      }
    }
  }

  if (soloMigrated.length > 0) {
    storageSet(SOLO_SLOTS_KEY, JSON.stringify(soloMigrated.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, 16)));
  }
  if (partyMigrated.length > 0) {
    storageSet(PARTY_SLOTS_KEY, JSON.stringify(partyMigrated.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, 16)));
  }
  storageSet(MIGRATED_V3_KEY, '1');
  return { corrupted };
}

export function loadSoloSaveSlots(): SaveSlotRecord[] {
  ensureLegacyMigration();
  return parseBucket(SOLO_SLOTS_KEY, 'solo').slots;
}

export function loadPartySaveSlots(): SaveSlotRecord[] {
  ensureLegacyMigration();
  return parseBucket(PARTY_SLOTS_KEY, 'party').slots;
}

export function writeSoloSaveSlots(slots: SaveSlotRecord[]): void {
  const clean = slots
    .map((s) => sanitizeSaveSlot(s, 'solo'))
    .filter((s): s is SaveSlotRecord => s !== null)
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, 16);
  storageSet(SOLO_SLOTS_KEY, JSON.stringify(clean));
  storageSet(MIGRATED_V3_KEY, '1');
}

export function writePartySaveSlots(slots: SaveSlotRecord[]): void {
  const clean = slots
    .map((s) => sanitizeSaveSlot(s, 'party'))
    .filter((s): s is SaveSlotRecord => s !== null)
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, 16);
  storageSet(PARTY_SLOTS_KEY, JSON.stringify(clean));
  storageSet(MIGRATED_V3_KEY, '1');
}

export function loadSaveSlotsResult(): SaveSlotsLoadResult {
  const mig = ensureLegacyMigration();
  const soloRes = parseBucket(SOLO_SLOTS_KEY, 'solo');
  const partyRes = parseBucket(PARTY_SLOTS_KEY, 'party');
  const merged = [...soloRes.slots, ...partyRes.slots].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  return {
    slots: merged,
    corrupted: mig.corrupted || soloRes.corrupted || partyRes.corrupted,
  };
}

export function loadSaveSlots(): SaveSlotRecord[] {
  return loadSaveSlotsResult().slots;
}

export function writeSaveSlots(slots: SaveSlotRecord[]): void {
  const solo = slots.filter((s) => resolveSaveCategory(s) === 'solo');
  const party = slots.filter((s) => resolveSaveCategory(s) === 'party');
  writeSoloSaveSlots(solo);
  writePartySaveSlots(party);
}

export function getSaveSlotById(slotId: string): SaveSlotRecord | null {
  return loadSaveSlots().find((s) => s.slotId === slotId) ?? null;
}

function generateUniqueSlotId(cat: 'solo' | 'party'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const ts = Date.now().toString(36);
  return `${cat}_${ts}_${rand}`;
}

export function createNewSoloSaveSlot(opts: {
  slotName?: string;
  hostName: string;
  suitColor?: SaveData['suitColor'];
  playMode?: SaveData['playMode'];
  initialLevel?: number;
  carryMetaFrom?: SaveData;
}): SaveSlotRecord {
  const existingSolo = loadSoloSaveSlots();
  const nextIndex = existingSolo.length + 1;
  const slotId = generateUniqueSlotId('solo');
  const cleanHost = opts.hostName.trim().slice(0, 18) || 'Operative';
  const base = createDefaultSave();
  base.activeSlotId = slotId;
  base.playerName = cleanHost;
  base.suitColor = opts.suitColor ?? opts.carryMetaFrom?.suitColor ?? 'yellow';
  base.playMode = opts.playMode ?? 'story';
  base.difficulty = base.playMode === 'test' ? 'explorer' : 'survival';
  base.unlockAllExplorer = true;
  base.currentLevel = opts.initialLevel ?? 0;
  base.highestUnlocked = Math.max(1, opts.initialLevel ?? 1, opts.carryMetaFrom?.highestUnlocked ?? 1);
  if (opts.carryMetaFrom) {
    base.completedLevels = [...opts.carryMetaFrom.completedLevels];
    base.discoveredNotes = [...opts.carryMetaFrom.discoveredNotes];
    base.collectedRelics = [...opts.carryMetaFrom.collectedRelics];
    base.totalEscapes = opts.carryMetaFrom.totalEscapes;
  }

  const now = Date.now();
  const record: SaveSlotRecord = {
    slotId,
    slotName: opts.slotName?.trim().slice(0, 32) || `Solo Game ${nextIndex}`,
    saveCategory: 'solo',
    sessionMode: 'singleplayer',
    hostName: cleanHost,
    partyMembers: [cleanHost],
    createdAt: now,
    lastPlayedAt: now,
    saveData: base,
    checkpoint: null,
  };
  writeSoloSaveSlots([record, ...existingSolo]);
  writeSaveData(base);
  return record;
}

export function createNewPartySaveSlot(opts: {
  slotName?: string;
  hostName: string;
  suitColor?: SaveData['suitColor'];
  playMode?: SaveData['playMode'];
  partyMembers?: string[];
  partyRoomCode?: string;
  initialLevel?: number;
  carryMetaFrom?: SaveData;
}): SaveSlotRecord {
  const existingParty = loadPartySaveSlots();
  const nextIndex = existingParty.length + 1;
  const slotId = generateUniqueSlotId('party');
  const cleanHost = opts.hostName.trim().slice(0, 18) || 'Operative';
  const base = createDefaultSave();
  base.activeSlotId = slotId;
  base.playerName = cleanHost;
  base.suitColor = opts.suitColor ?? opts.carryMetaFrom?.suitColor ?? 'yellow';
  base.playMode = opts.playMode ?? 'story';
  base.difficulty = base.playMode === 'test' ? 'explorer' : 'survival';
  base.unlockAllExplorer = true;
  base.currentLevel = Math.max(0, opts.initialLevel ?? 0);
  base.highestUnlocked = Math.max(1, base.currentLevel, opts.carryMetaFrom?.highestUnlocked ?? 1);
  if (opts.carryMetaFrom) {
    base.discoveredNotes = [...opts.carryMetaFrom.discoveredNotes];
    base.collectedRelics = [...opts.carryMetaFrom.collectedRelics];
  }

  const now = Date.now();
  const record: SaveSlotRecord = {
    slotId,
    slotName: opts.slotName?.trim().slice(0, 32) || `Party Game ${nextIndex}`,
    saveCategory: 'party',
    sessionMode: 'multiplayer',
    hostName: cleanHost,
    partyMembers:
      opts.partyMembers && opts.partyMembers.length > 0
        ? Array.from(new Set(opts.partyMembers)).slice(0, 8)
        : [cleanHost],
    partyRoomCode: opts.partyRoomCode,
    createdAt: now,
    lastPlayedAt: now,
    saveData: base,
    checkpoint: null,
  };
  writePartySaveSlots([record, ...existingParty]);
  return record;
}

export function createNewSaveSlot(opts: {
  slotName?: string;
  sessionMode: 'singleplayer' | 'multiplayer';
  hostName: string;
  suitColor?: SaveData['suitColor'];
  playMode?: SaveData['playMode'];
  partyMembers?: string[];
  partyRoomCode?: string;
  initialLevel?: number;
  carryMetaFrom?: SaveData;
}): SaveSlotRecord {
  if (opts.sessionMode === 'multiplayer') {
    return createNewPartySaveSlot(opts);
  }
  return createNewSoloSaveSlot(opts);
}

export function upsertSaveSlot(record: SaveSlotRecord): SaveSlotRecord {
  const existingSolo = loadSoloSaveSlots();
  const existingParty = loadPartySaveSlots();
  const foundInSolo = existingSolo.find((s) => s.slotId === record.slotId);
  const foundInParty = existingParty.find((s) => s.slotId === record.slotId);
  // Category is strictly immutable once created so Solo and Party progression NEVER cross-contaminate!
  const category: 'solo' | 'party' = foundInSolo
    ? 'solo'
    : foundInParty
      ? 'party'
      : resolveSaveCategory(record);

  const clean = sanitizeSaveSlot(
    {
      ...record,
      saveCategory: category,
      sessionMode: category === 'party' ? 'multiplayer' : 'singleplayer',
      lastPlayedAt: record.lastPlayedAt || Date.now(),
    },
    category,
  )!;

  if (category === 'party') {
    const nextParty = existingParty.filter((s) => s.slotId !== clean.slotId);
    nextParty.unshift(clean);
    writePartySaveSlots(nextParty);
  } else {
    const nextSolo = existingSolo.filter((s) => s.slotId !== clean.slotId);
    nextSolo.unshift(clean);
    writeSoloSaveSlots(nextSolo);
    writeSaveData(clean.saveData);
  }
  return clean;
}

export function renameSaveSlot(slotId: string, nextName: string): SaveSlotRecord | null {
  const solo = loadSoloSaveSlots();
  const soloHit = solo.find((s) => s.slotId === slotId);
  if (soloHit) {
    soloHit.slotName = nextName.trim().slice(0, 32) || soloHit.slotName;
    writeSoloSaveSlots(solo);
    return soloHit;
  }
  const party = loadPartySaveSlots();
  const partyHit = party.find((s) => s.slotId === slotId);
  if (partyHit) {
    partyHit.slotName = nextName.trim().slice(0, 32) || partyHit.slotName;
    writePartySaveSlots(party);
    return partyHit;
  }
  return null;
}

export function deleteSaveSlot(slotId: string): boolean {
  const solo = loadSoloSaveSlots();
  const filteredSolo = solo.filter((s) => s.slotId !== slotId);
  if (filteredSolo.length !== solo.length) {
    writeSoloSaveSlots(filteredSolo);
    return true;
  }
  const party = loadPartySaveSlots();
  const filteredParty = party.filter((s) => s.slotId !== slotId);
  if (filteredParty.length !== party.length) {
    writePartySaveSlots(filteredParty);
    return true;
  }
  return false;
}

export function migrateLocalToSdkData(): { hasCloudData: boolean } {
  if (!crazyGames.isDataModuleAvailable()) {
    return { hasCloudData: false };
  }
  const keysToSync = [SAVE_KEY, SOLO_SLOTS_KEY, PARTY_SLOTS_KEY, MIGRATED_V3_KEY, SETTINGS_KEY];
  let hasCloudData = false;
  for (const k of keysToSync) {
    const cloudVal = crazyGames.getRawSdkDataItem(k);
    if (cloudVal !== null) {
      hasCloudData = true;
      memoryStorage.set(k, cloudVal);
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(k, cloudVal);
      } catch {
        // ignore
      }
    } else if (typeof localStorage !== 'undefined') {
      try {
        const localVal = localStorage.getItem(k);
        if (localVal !== null) {
          crazyGames.setDataItem(k, localVal);
        }
      } catch {
        // ignore
      }
    }
  }
  return { hasCloudData };
}

export function clearAllSaveSlotsForTesting(): void {
  memoryStorage.clear();
  for (const k of [SAVE_KEY, LEGACY_SLOTS_KEY, SOLO_SLOTS_KEY, PARTY_SLOTS_KEY, MIGRATED_V3_KEY]) {
    crazyGames.removeDataItem(k);
  }
}

export function loadSettings(): GameSettings {
  try {
    const raw = storageGet(SETTINGS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        qualityAutoDetected: true,
        audioMixer: { ...DEFAULT_AUDIO_MIXER },
        keybinds: { ...DEFAULT_KEYBINDS },
      };
    }
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const legacyVol = typeof parsed.volume === 'number' ? parsed.volume : DEFAULT_SETTINGS.volume;
    const legacyMenuVol =
      typeof parsed.menuAmbienceVolume === 'number'
        ? Math.max(0, Math.min(1, parsed.menuAmbienceVolume))
        : DEFAULT_SETTINGS.menuAmbienceVolume!;
    const mixer = normalizeAudioMixer(parsed.audioMixer, legacyVol, legacyMenuVol);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      qualityAutoDetected: parsed.qualityAutoDetected ?? !parsed.quality,
      volume: mixer.master,
      language: parsed.language === 'sv' ? 'sv' : 'en',
      muted: Boolean(parsed.muted),
      menuAmbienceVolume: mixer.music,
      menuAmbienceMuted: Boolean(parsed.menuAmbienceMuted),
      audioMixer: mixer,
      keybinds: normalizeKeyBindings(parsed.keybinds),
    };
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      qualityAutoDetected: true,
      audioMixer: { ...DEFAULT_AUDIO_MIXER },
      keybinds: { ...DEFAULT_KEYBINDS },
    };
  }
}

export function writeSettings(settings: GameSettings): void {
  const mixer = normalizeAudioMixer(settings.audioMixer, settings.volume, settings.menuAmbienceVolume);
  const toSave: GameSettings = {
    ...settings,
    volume: mixer.master,
    menuAmbienceVolume: mixer.music,
    audioMixer: mixer,
    keybinds: normalizeKeyBindings(settings.keybinds),
  };
  storageSet(SETTINGS_KEY, JSON.stringify(toSave));
}
