export type BiomeId =
  | 'lobby'
  | 'warehouse'
  | 'pipes'
  | 'electrical'
  | 'office'
  | 'hotel'
  | 'darkness'
  | 'flooded'
  | 'cavern'
  | 'suburbs'
  | 'city'
  | 'poolrooms'
  | 'crimson'
  | 'carnival'
  | 'void';

export type ArchetypeId =
  | 'office_maze'
  | 'warehouse'
  | 'pipe_tunnels'
  | 'hotel'
  | 'poolrooms'
  | 'cavern'
  | 'night_city'
  | 'crimson_run'
  | 'void_liminal'
  | 'bunker'
  | 'test_room'
  | 'meadow';

export type EntityKind =
  | 'filament_strider'
  | 'pipe_maw'
  | 'deck_jackal'
  | 'showroom_mannequin'
  | 'chlorine_leech'
  | 'third_rail_wretch'
  | 'cryo_phantom'
  | 'slag_foreman'
  | 'paging_orderly'
  | 'terminal_attendant'
  | 'bark_stag'
  | 'ticket_jester'
  | 'sun_nomad'
  | 'midway_harvester'
  | 'borehole_colossus'
  | 'bathysphere_husk'
  | 'quartz_scavenger'
  | 'meridian_watchman'
  | 'basalt_hierophant'
  | 'specimen_27'
  | 'nave_warden'
  | 'architect_zero'
  | 'architect_sentinel';

export type EntityRarity = 'none' | 'rare' | 'regular' | 'extreme';
export type ThreatTier = 'low' | 'medium' | 'high';

export type JumpscareStyleId =
  | 'cable_snap_jaw'
  | 'quadruped_pounce'
  | 'jackal_maul'
  | 'weeping_neck_snap'
  | 'gill_suffocate'
  | 'voltage_arc_grasp'
  | 'cryo_surge_flicker'
  | 'foundry_crush'
  | 'clinical_grab'
  | 'mannequin_clip_grab'
  | 'antler_impale'
  | 'jester_jack_pop'
  | 'sand_shroud_peer'
  | 'carnival_hook_drag'
  | 'colossus_impact_slam'
  | 'diving_bell_slam'
  | 'prism_shriek'
  | 'void_pendulum_loom'
  | 'obsidian_idol_stare'
  | 'lab_breach_bite'
  | 'cathedral_descent'
  | 'architect_sovereign_claim'
  | 'marble_shard_spiral';

export type EntityBehaviorState =
  | 'idle'
  | 'patrol'
  | 'investigate'
  | 'stalk'
  | 'chase'
  | 'search'
  | 'return'
  | 'flee'
  | 'stunned'
  | 'windup'
  | 'attack';

export interface PlayerPresence {
  id: string;
  x: number;
  y: number;
  z: number;
  lookDirX: number;
  lookDirY: number;
  lookDirZ: number;
  flashlightOn: boolean;
  isCrouching: boolean;
  isSprinting: boolean;
  isHiding: boolean;
  lowHealth?: boolean;
}

export interface EntitySnapshot {
  id: number;
  kind: EntityKind;
  isBoss: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: EntityBehaviorState;
  animPhase: number;
  bossHp: number;
  defeated: boolean;
  targetPlayerId: string | null;
}

export interface EntityAudioCue {
  entityId: number;
  kind: EntityKind;
  cue: 'breathe' | 'footstep' | 'warning' | 'alert' | 'stun' | 'vocal' | 'telegraph' | 'attack_swing' | 'attack_whiff';
  x: number;
  y: number;
  z: number;
  distance: number;
  occluded?: boolean;
  speedRatio?: number;
}

export type LanguageCode = 'en' | 'sv';

export type ObjectiveKind =
  | 'exit_door'
  | 'collect_fuses'
  | 'escape_chase'
  | 'noclip_rift';

export type DifficultyMode = 'explorer' | 'survival' | 'nightmare';
export type GamePlayMode = 'story' | 'test';

export type QualityPreset = 'low' | 'medium' | 'high';

export interface LevelEntitySpawn {
  kind: EntityKind;
  count: number;
}

export interface LevelPalette {
  wallColor: number;
  floorColor: number;
  ceilingColor: number;
  fogColor: number;
  fogDensity: number;
  ambientColor: number;
  ambientIntensity: number;
  lightColor: number;
  lightIntensity: number;
  flickerChance: number;
  waterLevel: number; // 0 if dry, > 0 if flooded
  waterColor?: number;
}

export interface LevelDefinition {
  id: number; // -2 prologue, -1 test room, 0..30 campaign
  code: string;
  name: string;
  survivalClass: string;
  biome: BiomeId;
  archetype: ArchetypeId;
  objective: ObjectiveKind;
  requiredFuses: number;
  gridSize: number; // odd number, e.g. 19, 23, 27
  cellSize: number; // meters per tile
  wallHeight: number;
  sanityDrain: number; // per second base
  entities: LevelEntitySpawn[];
  palette: LevelPalette;
  description: string;
  loreNoteTitle: string;
  loreNoteText: string;
}

export type SuitColorId = 'yellow' | 'blue' | 'red' | 'green' | 'orange' | 'white';

export interface SuitColorSpec {
  id: SuitColorId;
  label: string;
  mainHex: number;
  seamHex: number;
  trimHex: number;
  ledHex: number;
  cssHex: string;
}

export const SUIT_COLOR_CATALOG: Record<SuitColorId, SuitColorSpec> = {
  yellow: {
    id: 'yellow',
    label: 'Hazmat Yellow',
    mainHex: 0xd4a428,
    seamHex: 0x8f6b18,
    trimHex: 0x26292e,
    ledHex: 0xffd24a,
    cssHex: '#d4a428',
  },
  blue: {
    id: 'blue',
    label: 'Decontam Blue',
    mainHex: 0x2f6ba8,
    seamHex: 0x1d4773,
    trimHex: 0x1d232b,
    ledHex: 0x55b4ff,
    cssHex: '#2f6ba8',
  },
  red: {
    id: 'red',
    label: 'Containment Red',
    mainHex: 0xa83636,
    seamHex: 0x6e2020,
    trimHex: 0x241d1e,
    ledHex: 0xff5a5a,
    cssHex: '#a83636',
  },
  green: {
    id: 'green',
    label: 'Field Green',
    mainHex: 0x3b8750,
    seamHex: 0x235933,
    trimHex: 0x1d2621,
    ledHex: 0x60df86,
    cssHex: '#3b8750',
  },
  orange: {
    id: 'orange',
    label: 'Rescue Orange',
    mainHex: 0xd16826,
    seamHex: 0x874014,
    trimHex: 0x26211e,
    ledHex: 0xff944a,
    cssHex: '#d16826',
  },
  white: {
    id: 'white',
    label: 'Tyvek White',
    mainHex: 0xc8cdd4,
    seamHex: 0x7e8792,
    trimHex: 0x25282e,
    ledHex: 0xdbe9ff,
    cssHex: '#c8cdd4',
  },
};

export type RemoteAnimState = 'idle' | 'walk' | 'run' | 'crouch' | 'crouch_walk' | 'interact' | 'downed';

export interface CoopPlayerState {
  id: string;
  name: string;
  avatarUrl?: string;
  suitColor: SuitColorId;
  slotIndex: number;
  isHost: boolean;
  connected: boolean;
  ready?: boolean;
  downed: boolean;
  dead?: boolean;
  killedBy?: EntityKind;
  health: number;
  maxHealth: number;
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
  lastSeq: number;
}

export interface CoopSharedDoorState {
  id: string;
  x: number;
  y: number;
  z: number;
  baseYaw: number;
  open: boolean;
  locked: boolean;
}

export interface CoopSyncConsoleState {
  id: string;
  x: number;
  y: number;
  z: number;
  label: string;
  activated: boolean;
  holdUntilMs: number;
  holderId: string | null;
}

export type SurfaceMaterial =
  | 'carpet'
  | 'concrete'
  | 'metal'
  | 'tile'
  | 'water'
  | 'wet'
  | 'wood'
  | 'grass'
  | 'gravel';

export type DoorMaterial =
  | 'wood'
  | 'heavy_metal'
  | 'industrial'
  | 'elevator'
  | 'mechanical'
  | 'damaged'
  | 'locked'
  | 'electronic';

export type ObjectInteractionAudio =
  | 'valve_wheel'
  | 'breaker_fuse'
  | 'console_button'
  | 'switch_flip'
  | 'elevator_call'
  | 'cabinet_drawer'
  | 'collect_item'
  | 'collect_note'
  | 'medkit_heal'
  | 'almond_drink'
  | 'battery_swap'
  | 'portal_noclip'
  | 'revive_stabilize';

export type CinematicEffectKind =
  | 'sub_drone_swell'
  | 'metallic_resonance'
  | 'reverse_shimmer'
  | 'electrical_brownout'
  | 'distant_slam'
  | 'dissonant_whisper'
  | 'objective_discovery';

export interface AudioMixerSettings {
  master: number;
  ambient: number;
  music: number;
  horror?: number;
  entity: number;
  sfx: number;
  ui: number;
}

export type KeyBindAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'crouch'
  | 'interact'
  | 'flashlight'
  | 'almondWater'
  | 'medkit'
  | 'battery'
  | 'emf'
  | 'minimap'
  | 'ping';

export type KeyBindings = Record<KeyBindAction, string>;

export interface GameSettings {
  language: LanguageCode;
  sensitivity: number;
  fov: number;
  volume: number;
  muted?: boolean;
  menuAmbienceVolume?: number;
  menuAmbienceMuted?: boolean;
  audioMixer?: AudioMixerSettings;
  keybinds?: KeyBindings;
  vhsFilter: boolean;
  quality: QualityPreset;
  qualityAutoDetected?: boolean;
  showMinimap: boolean;
  showEmf: boolean;
  invertY: boolean;
}

export interface InventoryState {
  almondWater: number;
  batteries: number;
  medkits: number;
}

export interface LevelCheckpointState {
  levelId: number;
  levelSeed: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  health: number;
  stamina: number;
  sanity: number;
  battery: number;
  flashlightOn: boolean;
  collectedIds: string[];
  fusesCollected: number;
  valveActivated: boolean;
  doors: CoopSharedDoorState[];
  consoles: CoopSyncConsoleState[];
  consolesUnlocked: boolean;
}

export interface SaveData {
  activeSlotId?: string;
  currentLevel: number;
  highestUnlocked: number;
  completedLevels: number[];
  discoveredNotes: number[];
  collectedRelics: string[];
  playMode: GamePlayMode;
  difficulty: DifficultyMode;
  unlockAllExplorer: boolean;
  inventory: InventoryState;
  totalDeaths: number;
  totalEscapes: number;
  bestRunSeconds: number | null;
  playerName?: string;
  suitColor?: SuitColorId;
}

export interface SaveSlotRecord {
  slotId: string;
  slotName: string;
  saveCategory?: 'solo' | 'party';
  sessionMode: 'singleplayer' | 'multiplayer';
  hostName: string;
  partyMembers: string[];
  partyRoomCode?: string;
  backendSyncedAt?: number;
  createdAt: number;
  lastPlayedAt: number;
  saveData: SaveData;
  checkpoint: LevelCheckpointState | null;
}

export type TileType = 0 | 1 | 2 | 3;
// 0 = floor, 1 = wall, 2 = pillar/crate obstacle, 3 = recessed pool/water basin (walkable slow)

export interface AngledWall {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  bottomY: number;
  height: number;
  thickness: number;
  color?: number;
}

export interface CustomPillar {
  gx: number;
  gz: number;
  x: number;
  z: number;
  bottomY: number;
  height: number;
  radius: number;
  shape: 'round' | 'octagon' | 'square' | 'taper';
  color?: number;
}

export interface PickupEntity {
  id: string;
  kind: 'almond_water' | 'battery' | 'medkit' | 'fuse' | 'lore_note' | 'relic';
  x: number;
  y: number;
  z: number;
  collected: boolean;
  label?: string;
  noteTitle?: string;
  noteText?: string;
}

export interface HidingSpot {
  x: number;
  y?: number;
  z: number;
  radius: number;
}

export interface WarpDoor {
  fromX: number;
  fromY?: number;
  fromZ: number;
  toX: number;
  toY?: number;
  toZ: number;
  label: string;
}

export interface SecretZone {
  x: number;
  y?: number;
  z: number;
  label: string;
  found: boolean;
}

export interface PumpValve {
  x: number;
  y?: number;
  z: number;
  activated: boolean;
}

export interface StairFlight {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  hStart: number;
  hEnd: number;
  axis: 'x' | 'z';
  steps: number;
}

export interface SolidBoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface BuiltLevelData {
  definition: LevelDefinition;
  grid: TileType[][];
  floorH: number[][];
  ceilH: number[][];
  angledWalls: AngledWall[];
  customPillars: CustomPillar[];
  stairFlights?: StairFlight[];
  solidBoxes?: SolidBoxCollider[];
  sampleFloorHeight: (x: number, z: number) => number;
  sampleCeilHeight: (x: number, z: number) => number;
  gridSize: number;
  cellSize: number;
  spawnPos: { x: number; y?: number; z: number; yaw: number };
  exitPos: { x: number; y?: number; z: number };
  pickups: PickupEntity[];
  hidingSpots: HidingSpot[];
  warpDoors: WarpDoor[];
  sharedDoors?: CoopSharedDoorState[];
  coopConsoles?: CoopSyncConsoleState[];
  secretZones: SecretZone[];
  pumpValve: PumpValve | null;
  entitySpawns: Array<{ kind: EntityKind; x: number; y?: number; z: number; isBoss?: boolean }>;
  walkableCells: Array<{ gx: number; gz: number }>;
}
