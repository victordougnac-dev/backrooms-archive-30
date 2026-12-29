import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SoundEngine } from '../audio/SoundEngine.ts';
import { getLevelAcousticProfile } from '../audio/LevelAcoustics.ts';
import { crazyGames } from '../crazygames.ts';
import { EntityManager } from '../entities/EntityManager.ts';
import { getEntityProfile } from '../entities/EntityProfiles.ts';
import { getLevelDefinition } from '../levels/levelsData.ts';
import type {
  CoopPlayerState,
  EntityKind,
  GamePlayMode,
  GameSettings,
  InventoryState,
  LevelCheckpointState,
  LevelDefinition,
  PickupEntity,
  PlayerPresence,
  RemoteAnimState,
  SaveData,
  SuitColorId,
  SurfaceMaterial,
} from '../types.ts';
import { FaceJumpscareController } from './FaceJumpscare.ts';
import { resolveDevicePerformanceProfile, type DevicePerformanceProfile } from './DeviceProfile.ts';
import { SUIT_COLOR_CATALOG as SUIT_CATALOG } from '../types.ts';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel } from '../storage.ts';
import { buildLevelScene, type BuiltSceneResult } from '../world/LevelBuilder.ts';
import {
  buildBlissPrizeScene,
  buildMenuLostFootageScene,
  buildPrologueScene,
  type BlissController,
  type PrologueController,
} from '../world/PrologueLevel.ts';
import { clearBiomeMaterialCache, getIndoorEnvironmentMap, setTextureBudget } from '../world/TextureFactory.ts';
import {
  animateHazmatAvatar,
  applySuitColor,
  createHazmatAvatar,
  disposeHazmatAvatar,
  type HazmatAvatarRig,
} from './HazmatAvatar.ts';
import {
  CoopSessionManager,
  MAX_COOP_PLAYERS,
  computePlayerAnimSeed,
  type PendingTransitionState,
  type RadioPingKind,
} from '../net/CoopSessionManager.ts';
import {
  BroadcastCoopTransport,
  CompositeCoopTransport,
  WebRTCPeerBridge,
  WebSocketCoopTransport,
  resolveDefaultCoopRelayUrl,
  type CoopNetworkStatus,
  type CoopTransport,
} from '../net/CoopTransport.ts';
import { AutoCrossplayTransport } from '../net/AutoCrossplayTransport.ts';
import { PlayerController } from './PlayerController.ts';
import { PlayerViewModel } from './PlayerViewModel.ts';
import { NoclipCutscene, type CutsceneStateSnapshot } from './NoclipCutscene.ts';
import {
  INTRO_CORRIDOR_SKIP_TARGET_SEC,
  INTRO_CUTOFF_LEVEL0_SEC,
  INTRO_TOTAL_DURATION_SEC,
  IntroSyncController,
  type IntroSceneId,
  type IntroSyncSnapshot,
} from './IntroSyncController.ts';

export type GameModeState = 'menu' | 'playing' | 'paused' | 'transition' | 'dead' | 'victory';

export interface HudSnapshot {
  level: LevelDefinition;
  playMode: GamePlayMode;
  health: number;
  maxHealth: number;
  stamina: number;
  staminaExhausted: boolean;
  sanity: number;
  battery: number;
  flashlightOn: boolean;
  isCrouching: boolean;
  isHiding: boolean;
  fusesCollected: number;
  fusesRequired: number;
  valveRequired: boolean;
  valveActivated: boolean;
  inventory: InventoryState;
  emfValue: number; // 0..1
  emfDanger: boolean;
  exitAngleRad: number; // relative to player look
  exitDistance: number;
  promptText: string | null;
  damageFlash: number;
  sanityGlitch: number;
  glitchIntensity: number;
  elapsedSeconds: number;
  hasBoss: boolean;
  bossHp: number;
  bossMaxHp: number;
  relicsCollected: number;
  relicsTotal: number;
  cutscene: CutsceneStateSnapshot;
  prologueStage: 'intro' | 'breakfast' | 'go_outside' | 'road_freeze' | 'home_explore' | 'level0_landing' | null;
  cutsceneBlurPx: number;
  introScene?: IntroSceneId;
  introSkipped?: boolean;
  introSkipVotes?: number;
  introSkipRequired?: number;
  coopPlayers?: CoopPlayerState[];
  coopRoomCode?: string;
  coopConsolesTotal?: number;
  coopConsolesActive?: number;
  coopConsolesUnlocked?: boolean;
  localDowned?: boolean;
  pointerLocked?: boolean;
  onboardingHint?: string | null;
  tacticalTip?: string | null;
  targetHint?: {
    kind: 'breaker' | 'drainer' | 'console' | 'boss' | 'exit';
    label: string;
    distance: number;
    angleRad: number;
  } | null;
  runStats?: {
    floorStreak: number;
    entitiesScared: number;
    runSeconds: number;
    secretsFound: number;
    lastFloorReward: string;
  };
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onLoreCollected: (title: string, text: string, levelId: number) => void;
  onLevelComplete: (completedId: number, levelTime: number) => void;
  onVictoryTriggered?: (elapsedRunSec: number) => void;
  onPlayerDeath: (levelId: number, killerKind?: EntityKind) => void;
  onPauseRequested: () => void;
  onPartyResumedRequested?: () => void;
  onHudWalkthroughStart?: () => void;
  onNotification: (msg: string) => void;
  onSaveChanged: () => void;
  onCoopStateChanged?: () => void;
  onCoopTransitionSync?: (state: PendingTransitionState | null) => void;
  onReturnToLobbyRequested?: () => void;
}

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private keyBounce: THREE.DirectionalLight;
  private flashlight: THREE.SpotLight;
  private flashlightTarget: THREE.Object3D;
  private camFillLight: THREE.PointLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private sound = new SoundEngine();
  private entities = new EntityManager();
  private player = new PlayerController();
  private viewModel = new PlayerViewModel();
  private faceJumpscare = new FaceJumpscareController();
  private noclipCutscene = new NoclipCutscene();
  private introSync = new IntroSyncController();
  private coop: CoopSessionManager;
  private coopTransport: CompositeCoopTransport | null = null;
  private webrtcBridge: WebRTCPeerBridge | null = null;
  private autoCrossplay: AutoCrossplayTransport | null = null;
  private remoteAvatars = new Map<string, HazmatAvatarRig>();
  private cleanupPlatformListener: (() => void) | null = null;

  private built: BuiltSceneResult | null = null;
  private prologue: PrologueController | null = null;
  private bliss: BlissController | null = null;
  private prologueLockTriggered = false;
  private epilogueHomeActive = false;
  private epilogueUneaseTriggered = false;
  private epilogueRevealTriggered = false;
  private epilogueCompleted = false;
  private scene8LandingActive = false;
  private noclipLandingAudioPlayed = false;
  private introPlayerIds: string[] = ['local'];
  private pendingPostCutsceneLevel: number | null = null;
  private exploredGrid: Uint8Array | null = null;
  private mode: GameModeState = 'menu';

  private settings: GameSettings;
  private save: SaveData;
  private callbacks: EngineCallbacks;

  private fusesCollected = 0;
  private currentLevelSeed = 42;
  private levelElapsed = 0;
  private activePlayElapsed = 0;
  private autoSaveAccum = 0;
  private runElapsed = 0;
  private floorStreak = 0;
  private runEntitiesScared = 0;
  private runSecretsFound = 0;
  private lastFloorRewardMsg = '';
  private readonly awardedTimeMilestones = new Set<number>();
  private stuckHintShown = false;
  private pendingFallTutorial = false;
  private walkthroughPaused = false;
  private flashlightScareTipShown = false;
  private flashlightScareToastCd = 0;
  private scareableHintGrace = 0;
  private readonly chosenLightIdx: number[] = [];
  private readonly chosenLightDist: number[] = [];
  private totalMovedOnLevel = 0;
  private adAudioPaused = false;
  private damageFlash = 0;
  private glitchBurst = 0;
  private nextGlitchTimer = 14;
  private ambientEventTimer = 10;
  private acousticsTimer = 0.25;
  private menuOrbitTime = 0;
  private menuEnterActive = false;
  private menuEnterTimer = 0;
  private lastTime = performance.now();
  private lastDt = 0.016;
  private prevX = 0;
  private prevZ = 0;
  private localSpeed = 0;
  private localDowned = false;
  private localDead = false;
  private downedBleedoutTimer = 0;
  private downedByKind: EntityKind = 'filament_strider';
  private pendingDeathTimer = 0;
  private pendingDeathLevelId = 0;
  private pendingDeathKillerKind: EntityKind | undefined = undefined;
  private handledDamageEvents = new Set<string>();
  private manualInteractPulse = 0;
  private rafId = 0;
  private cleanupInput: (() => void) | null = null;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private dustParticles: THREE.Points | null = null;
  private dustSpeedY = 0.04;
  private dustDriftX = 0.05;
  private isSoftwareGpu = false;
  private deviceProfile!: DevicePerformanceProfile;
  private dynamicDprScale = 1.0;
  private lastAppliedPr = 0;
  private playerDt = 0.016;
  private backgroundPaused = false;
  private adaptiveShadowTrimmed = false;
  private slowRenderStreak = 0;
  private fastRenderStreak = 0;
  private lastSoftRenderTime = 0;

  // Reusable per-frame scratch pools (zero GC pressure in 60+ fps loops)
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVecD = new THREE.Vector3();
  private readonly tmpVecE = new THREE.Vector3();
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly tmpPresences: PlayerPresence[] = [];
  private readonly tmpMateSpots: Array<{ x: number; y: number; z: number; downed?: boolean }> = [];
  private readonly tmpActiveIds = new Set<string>();
  private readonly tmpStaleIds: string[] = [];
  private pooledLevelLights: THREE.PointLight[] = [];
  private minimapTimer = 0;
  private webglContextLost = false;

  constructor(
    canvas: HTMLCanvasElement,
    settings: GameSettings,
    save: SaveData,
    callbacks: EngineCallbacks,
  ) {
    this.settings = settings;
    this.save = save;
    this.callbacks = callbacks;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.webglContextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.webglContextLost = false;
      this.lastTime = performance.now();
    });

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.quality !== 'low' && !crazyGames.isMobileOrTablet(),
      powerPreference: 'high-performance',
    });
    this.renderer.debug.checkShaderErrors = false;
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
    const profile = resolveDevicePerformanceProfile(rendererName);
    this.deviceProfile = profile;
    const isSoftwareGpu = profile.isSoftwareGpu;
    this.isSoftwareGpu = isSoftwareGpu;
    if (settings.qualityAutoDetected !== false) {
      settings.quality = profile.recommendedQuality;
      settings.qualityAutoDetected = true;
    }
    setTextureBudget(profile.texSize, profile.maxAnisotropy);

    const initPr = this.getTargetPixelRatio(settings.quality);
    this.lastAppliedPr = initPr;
    this.renderer.setPixelRatio(initPr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const allowShadows = profile.enableShadows && settings.quality === 'high';
    this.renderer.shadowMap.enabled = allowShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    // Skip expensive per-pixel PMREM IBL sampling on mobile, tablet, Chromebook, and software GPUs
    if (!isSoftwareGpu && !profile.isTouchFormFactor && !profile.isChromebook) {
      this.scene.environment = getIndoorEnvironmentMap();
      this.scene.environmentIntensity = 0.68;
    }
    this.scene.add(this.noclipCutscene.group);
    this.camera = new THREE.PerspectiveCamera(
      settings.fov,
      window.innerWidth / window.innerHeight,
      0.06,
      Math.round(175 * profile.farMultiplier),
    );
    this.camera.add(this.viewModel.root);
    this.camera.add(this.faceJumpscare.root);
    this.viewModel.root.visible = false;

    this.camFillLight = new THREE.PointLight(0xf6ebd6, 0.20, 5.5, 1.9);
    this.camFillLight.position.set(0.08, -0.04, 0.12);
    if (!isSoftwareGpu && !profile.isTouchFormFactor && !profile.isChromebook) {
      this.camera.add(this.camFillLight);
    }

    // Fixed-count pooled ceiling PointLights so Three.js NUM_POINT_LIGHTS never changes mid-walk (zero shader recompile stalls!)
    const poolSize = Math.max(2, profile.pointLightBudget);
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xfff1cc, 0, 24, 1.15);
      pl.visible = true;
      this.scene.add(pl);
      this.pooledLevelLights.push(pl);
    }

    // Subtle indirect room-bounce directional fill (keeps shadowed crevices rich while preserving silhouette readability)
    this.keyBounce = new THREE.DirectionalLight(0xf3efe4, profile.isTouchFormFactor ? 0.34 : 0.22);
    this.keyBounce.position.set(14, 24, 10);
    this.scene.add(this.keyBounce, this.keyBounce.target);

    if (!isSoftwareGpu && !profile.isTouchFormFactor && !profile.isChromebook) {
      const fillBounce = new THREE.DirectionalLight(0xbcc9d8, 0.14);
      fillBounce.position.set(-16, -8, -14);

      const rimBounce = new THREE.DirectionalLight(0xd4cec2, 0.10);
      rimBounce.position.set(0, 6, -18);

      this.scene.add(fillBounce, rimBounce);
    }

    // Handheld warm-tungsten flashlight anchored cleanly to the first-person viewmodel lens
    this.flashlight = new THREE.SpotLight(0xf7edd8, 3.6, 42, Math.PI * 0.22, 0.84, 1.15);
    this.flashlight.castShadow = allowShadows;
    this.flashlight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    this.flashlight.shadow.camera.near = 0.20;
    this.flashlight.shadow.camera.far = 36;
    this.flashlight.shadow.bias = -0.0005;
    this.flashlight.shadow.normalBias = 0.022;
    this.flashlightTarget = new THREE.Object3D();
    this.scene.add(this.camera);
    this.scene.add(this.flashlight);
    this.scene.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // GTA 6 / RAGE-style Filmic Post-Processing Stack (halated fluorescent bloom + crisp luma sharpen + warm/cool S-curve)
    const CinematicShader = {
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, window.innerWidth), 1 / Math.max(1, window.innerHeight)) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
          vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
          vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
          vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
          // Crisp micro-sharpening preserving fine carpet, wallpaper & architectural detail without edge halos
          vec3 sharp = clamp(c.rgb * 1.16 - (n + s + e + w) * 0.04, 0.0, 4.0);
          // Subtle natural highlight/shadow balance
          float lum = dot(sharp, vec3(0.2126, 0.7152, 0.0722));
          vec3 coolShad = vec3(0.98, 0.99, 1.02);
          vec3 warmHigh = vec3(1.02, 1.01, 0.98);
          sharp *= mix(coolShad, warmHigh, smoothstep(0.18, 0.78, lum));
          float d = length(vUv - 0.5) * 1.414;
          float vig = mix(1.0, 0.93, smoothstep(0.65, 1.38, d));
          gl_FragColor = vec4(sharp * vig, c.a);
        }
      `,
    };

    try {
      if (!isSoftwareGpu && profile.enableComposer) {
        this.composer = new EffectComposer(this.renderer);
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setSize(window.innerWidth, window.innerHeight);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        if (profile.enableBloom) {
          this.bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.11,
            0.34,
            0.90,
          );
          this.composer.addPass(this.bloomPass);
        }
        this.gradePass = new ShaderPass(CinematicShader);
        this.composer.addPass(this.gradePass);
        this.composer.addPass(new OutputPass());
      } else {
        this.composer = null;
      }
    } catch {
      this.composer = null;
    }

    this.sound.setVolume(settings.volume);
    this.sound.setMuted(Boolean(settings.muted));
    this.sound.setMenuAmbienceVolume(settings.menuAmbienceVolume ?? 0.75);
    this.sound.setMenuAmbienceMuted(Boolean(settings.menuAmbienceMuted));
    if (settings.audioMixer) {
      this.sound.setMixer(settings.audioMixer);
    }
    this.cleanupPlatformListener = crazyGames.onPlatformSettingsChange((ps) => {
      this.sound.setPlatformMuted(ps.muteAudio || this.adAudioPaused);
    });
    const onFirstMenuGesture = () => {
      if (this.mode === 'menu') {
        this.sound.startMenuAmbience();
      }
      window.removeEventListener('pointerdown', onFirstMenuGesture);
      window.removeEventListener('keydown', onFirstMenuGesture);
    };
    window.addEventListener('pointerdown', onFirstMenuGesture, { passive: true });
    window.addEventListener('keydown', onFirstMenuGesture, { passive: true });
    document.addEventListener('visibilitychange', () => {
      this.sound.setFocusPaused(document.hidden);
    });
    window.addEventListener('blur', () => this.sound.setFocusPaused(true));
    window.addEventListener('focus', () => this.sound.setFocusPaused(document.hidden));

    let peerToken = '';
    try {
      const wn = typeof window !== 'undefined' ? window.name || '' : '';
      if (wn.startsWith('backrooms_peer:')) {
        peerToken = wn.slice('backrooms_peer:'.length);
      }
      if (!peerToken) {
        peerToken = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        if (typeof window !== 'undefined') {
          window.name = `backrooms_peer:${peerToken}`;
        }
      }
    } catch {
      peerToken = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }

    this.coop = new CoopSessionManager(peerToken, {
      onRosterChanged: () => {
        const ids = this.coop.getConnectedPlayers().map((p) => p.id);
        this.setIntroPlayers(ids.length > 0 ? ids : ['local']);
        this.syncCrazyGamesRoomState();
        this.callbacks.onCoopStateChanged?.();
      },
      onWorldTransition: (lvlId, levelSeed, playMode, options) => {
        this.save.playMode = playMode;
        this.save.difficulty = playMode === 'test' ? 'explorer' : 'survival';
        const cp = options?.savedCheckpoint ?? this.coop.consumeSavedCheckpoint();
        const shouldFall = Boolean(options?.playFallCutscene) && !cp;
        this.startLevel(lvlId, lvlId > 0 && !cp, shouldFall, levelSeed, cp);
        this.coop.markLocalLevelReady(lvlId);
        this.callbacks.onCoopTransitionSync?.(null);
        if (this.coop.isPartyPaused()) {
          this.setMode('paused');
          this.callbacks.onPauseRequested();
        }
        this.callbacks.onCoopStateChanged?.();
      },
      onPendingTransition: (state) => {
        this.callbacks.onCoopTransitionSync?.(state);
      },
      onPickupCollected: (pickupId, collectorId, kind, sharedFuses) => {
        if (!this.built) return;
        const p = this.built.data.pickups.find((x) => x.id === pickupId);
        if (p && !p.collected) {
          p.collected = true;
          const obj = this.built.root.getObjectByName(`pickup_${p.id}`);
          if (obj) obj.visible = false;
        }
        if (kind === 'fuse') {
          this.fusesCollected = sharedFuses;
          if (p) this.entities.notifyNoiseEvent(p.x, p.z, 26);
          const req = this.built.data.definition.requiredFuses;
          if (this.fusesCollected >= req && (!this.entities.getBossStatus().hasBoss || this.entities.getBossStatus().defeated)) {
            this.unlockLevelExitVisuals();
            this.sound.playCinematicEffect('objective_discovery');
          }
        }
        if (collectorId === this.coop.localId && p) {
          this.applyLocalPickupReward(p);
        } else if (p) {
          this.sound.playObjectInteraction(
            kind === 'fuse' ? 'breaker_fuse' : kind === 'lore_note' ? 'collect_note' : 'collect_item',
            p.x,
            p.z,
            p.y,
            this.isPositionOccluded(p.x, p.z),
          );
          const sender = this.coop.getAllPlayers().find((pl) => pl.id === collectorId);
          this.callbacks.onNotification(`${sender?.name ?? 'Teammate'} secured ${this.formatPickupName(p.kind)}`);
        }
      },
      onDoorChanged: (door) => {
        if (!this.built?.data.sharedDoors) return;
        const localDoor = this.built.data.sharedDoors.find((d) => d.id === door.id);
        if (localDoor) {
          const changed = localDoor.open !== door.open;
          localDoor.open = door.open;
          const def = this.built.data.definition;
          const doorMat = getLevelAcousticProfile(def.id, def.biome).doorMaterial;
          this.sound.playDoorInteraction(
            doorMat,
            door.open ? 'open' : 'close',
            localDoor.x,
            localDoor.z,
            localDoor.y,
            this.isPositionOccluded(localDoor.x, localDoor.z),
          );
          if (changed) {
            this.entities.notifyNoiseEvent(localDoor.x, localDoor.z, 22);
            this.callbacks.onSaveChanged();
          }
        }
      },
      onValveActivated: (byId) => {
        if (!this.built?.data.pumpValve) return;
        const valve = this.built.data.pumpValve;
        valve.activated = true;
        if (this.built.waterMesh) this.built.waterMesh.position.y = -2.4;
        this.built.data.definition.palette.waterLevel = 0;
        const vObj = this.built.root.getObjectByName('pumpValveObj');
        if (vObj) vObj.rotation.y += Math.PI * 0.5;
        this.sound.playObjectInteraction(
          'valve_wheel',
          valve.x,
          valve.z,
          valve.y,
          this.isPositionOccluded(valve.x, valve.z),
        );
        this.entities.notifyNoiseEvent(valve.x, valve.z, 28);
        const sender = this.coop.getAllPlayers().find((pl) => pl.id === byId);
        this.callbacks.onNotification(`${sender?.name ?? 'Teammate'} activated the system valve!`);
        this.callbacks.onSaveChanged();
      },
      onConsolesChanged: (consoles, unlocked) => {
        if (this.built?.data.coopConsoles) {
          for (const c of consoles) {
            const loc = this.built.data.coopConsoles.find((x) => x.id === c.id);
            if (loc) {
              const newlyPressed = !loc.activated && c.activated;
              Object.assign(loc, c);
              if (newlyPressed) {
                this.sound.playObjectInteraction(
                  'console_button',
                  loc.x,
                  loc.z,
                  loc.y,
                  this.isPositionOccluded(loc.x, loc.z),
                );
                this.entities.notifyNoiseEvent(loc.x, loc.z, 24);
              }
            }
            const led = this.built.root.getObjectByName(`coopConsoleLed_${c.id}`) as THREE.Mesh | undefined;
            if (led && led.material instanceof THREE.MeshBasicMaterial) {
              led.material.color.setHex(unlocked ? 0x34d399 : c.activated ? 0x38bdf8 : 0xf59e0b);
            }
          }
        }
        if (unlocked) {
          this.sound.playCinematicEffect('objective_discovery');
          this.callbacks.onNotification('CO-OP SYNC TERMINALS OVERRIDDEN!');
          if (this.fusesCollected >= (this.built?.data.definition.requiredFuses ?? 0)) {
            this.unlockLevelExitVisuals();
          }
        }
        this.callbacks.onSaveChanged();
      },
      onEntitySnapshots: (snaps) => {
        if (this.coop.isActive() && !this.coop.isHost()) {
          this.entities.applySnapshots(snaps, this.lastDt);
        }
      },
      onPlayerDamaged: (targetId, health, downed, damageEventId, entityKind, meta) => {
        const kind = entityKind ?? 'filament_strider';
        const prof = getEntityProfile(kind);
        if (targetId !== this.coop.localId) {
          const mate = this.coop.getAllPlayers().find((pl) => pl.id === targetId);
          if (meta?.dead) {
            this.callbacks.onNotification(`${mate?.name ?? 'Teammate'} was killed by ${prof.name}!`);
          } else if (downed) {
            this.callbacks.onNotification(`${mate?.name ?? 'Teammate'} is down — revive with [E]!`);
          }
          return;
        }
        if (this.save.playMode === 'test' || this.localDead) return;
        const prevHp = this.player.health;
        this.player.health = health;
        const evtId = damageEventId ?? `net-${Date.now()}-${health}`;
        const isFreshEvent = Boolean(!damageEventId || !this.handledDamageEvents.has(evtId));

        if (isFreshEvent && meta) {
          this.player.applyEntityImpact({
            slowFactor: meta.slowFactor,
            slowDuration: meta.slowDuration,
            staminaDrain: meta.staminaDrain,
            sanityLoss: meta.sanityLoss,
            batteryDrain: meta.batteryDrain,
            knockbackForce: meta.knockbackForce,
            fromX: meta.attackerX,
            fromZ: meta.attackerZ,
          });
        }

        const isDead = Boolean(meta?.dead) || (health <= 0 && !downed);
        if (isDead) {
          if (this.pendingDeathTimer <= 0) {
            this.localDead = true;
            this.localDowned = false;
            this.downedBleedoutTimer = 0;
            this.pendingDeathTimer = prof.combat.jumpscareDuration;
            this.pendingDeathLevelId = this.built?.data.definition.id ?? this.save.currentLevel;
            this.pendingDeathKillerKind = kind;
            this.triggerDeathJumpscare(evtId, kind);
          }
        } else if (downed && !this.localDowned) {
          this.handledDamageEvents.add(evtId);
          this.localDowned = true;
          this.downedBleedoutTimer = 18.0;
          this.downedByKind = kind;
          this.damageFlash = 0.92;
          this.glitchBurst = 0.72;
          this.sound.playDamageHit(prof.combat.threatTier);
          this.sound.playStaticGlitch(0.55);
          this.callbacks.onNotification(`CRITICAL (${prof.name}) — Wait for a teammate to revive [E]!`);
        } else if (health < prevHp && !downed && isFreshEvent) {
          this.handledDamageEvents.add(evtId);
          this.player.adrenalineTimer = 1.65;
          this.damageFlash = 0.85;
          this.glitchBurst = 0.58;
          this.sound.playDamageHit(prof.combat.threatTier);
          this.sound.playStaticGlitch(0.42);
          this.callbacks.onNotification(`${prof.name} struck you! (${this.player.health}/${this.player.maxHealth} HP)`);
        }
      },
      onPlayerRevived: (targetId, byId) => {
        const healer = this.coop.getAllPlayers().find((p) => p.id === byId);
        if (targetId === this.coop.localId) {
          this.localDowned = false;
          this.localDead = false;
          this.downedBleedoutTimer = 0;
          this.player.health = Math.max(2, Math.floor(this.player.maxHealth * 0.6));
          this.sound.playObjectInteraction('revive_stabilize');
          this.callbacks.onNotification(`${healer?.name ?? 'Teammate'} stabilized you!`);
        }
      },
      onPlayerRespawned: (targetId, ax, ay, az, yaw, health) => {
        if (targetId !== this.coop.localId || !this.built) return;
        const slotIdx = this.coop.getLocalState()?.slotIndex ?? 0;
        const safe = this.findSafeSpawnNearGroup(ax, ay, az, this.built.data, slotIdx);
        this.localDead = false;
        this.localDowned = false;
        this.downedBleedoutTimer = 0;
        this.pendingDeathTimer = 0;
        this.pendingDeathKillerKind = undefined;
        this.faceJumpscare.clear();
        this.player.resetForLevel(safe.x, safe.z, yaw, this.player.maxHealth, false, safe.y);
        this.player.health = health;
        this.prevX = safe.x;
        this.prevZ = safe.z;
        this.setMode('playing');
        this.callbacks.onCoopStateChanged?.();
        this.callbacks.onNotification('Redeployed near your squad!');
      },
      onRadioPing: (ping) => {
        if (crazyGames.isChatDisabled()) return;
        this.sound.playRadioPing(ping.x, ping.z, ping.kind);
        const pingLabel =
          ping.kind === 'danger'
            ? 'CONTACT AHEAD!'
            : ping.kind === 'need_help'
              ? 'NEED ASSISTANCE!'
              : ping.kind === 'objective'
                ? 'OBJECTIVE MARKED HERE'
                : 'REGROUP ON ME';
        this.callbacks.onNotification(`[RADIO] ${ping.fromName}: ${pingLabel}`);
      },
      onRemoteStepAudio: (_id, rx, rz, sprinting) => {
        const fy = this.built?.data.sampleFloorHeight(rx, rz) ?? 0;
        const surf = this.getSurfaceMaterialAt(rx, rz, fy);
        this.sound.playRemoteFootstep(rx, rz, sprinting, surf, fy, this.isPositionOccluded(rx, rz));
      },
      onRemoteFlashlightAudio: (_id, rx, rz) => {
        this.sound.playRemoteFlashlight(rx, rz, undefined, this.isPositionOccluded(rx, rz));
      },
      onEndingEvent: (stage, elapsedRunSec) => {
        if (stage === 'bliss_enter_house' && this.bliss && !this.prologueLockTriggered) {
          this.prologueLockTriggered = true;
          this.noclipLandingAudioPlayed = false;
          this.pendingPostCutsceneLevel = -2;
          this.noclipCutscene.start(
            this.player.x,
            this.player.currentFloorY,
            this.player.z,
            this.player.yaw,
            'la_road',
          );
          this.sound.playNoclipFallCutscene();
        } else if (stage === 'epilogue_unease' && this.prologue && !this.epilogueUneaseTriggered) {
          this.epilogueHomeActive = true;
          this.epilogueUneaseTriggered = true;
          this.sound.setEndingSoundStage('unease_buzz');
          this.prologue.setEpilogueStage('unease', this.levelElapsed);
        } else if (stage === 'epilogue_reveal' && this.prologue && !this.epilogueRevealTriggered) {
          this.epilogueHomeActive = true;
          this.epilogueRevealTriggered = true;
          this.sound.setEndingSoundStage('reveal_sting');
          this.prologue.setEpilogueStage('reveal', this.levelElapsed);
        } else if (stage === 'victory_open' && !this.epilogueCompleted) {
          this.epilogueCompleted = true;
          this.setMode('victory');
          this.callbacks.onVictoryTriggered?.(elapsedRunSec ?? this.runElapsed);
        }
      },
      onReturnToLobby: () => {
        this.loadLevelPreview(0);
        this.setMode('menu');
        this.syncCrazyGamesRoomState();
        this.callbacks.onReturnToLobbyRequested?.();
        this.callbacks.onCoopStateChanged?.();
      },
      onPartyPauseChanged: (paused, _byId, byName) => {
        if (paused) {
          if (this.mode === 'playing') {
            this.setMode('paused');
            this.callbacks.onPauseRequested();
          }
          this.callbacks.onNotification(`Game paused for everybody by ${byName || 'Squad'}.`);
        } else {
          if (this.mode === 'paused') {
            this.setMode('playing');
            this.callbacks.onPartyResumedRequested?.();
          }
          this.callbacks.onNotification('Squad resumed the game.');
        }
        this.callbacks.onCoopStateChanged?.();
      },
      onHostMigrated: (_newHostId, localBecameHost) => {
        if (localBecameHost) {
          this.callbacks.onNotification('Previous host left — you are now the authoritative Host.');
        }
        this.syncCrazyGamesRoomState();
      },
      onStatusMessage: (msg) => this.callbacks.onNotification(msg),
    });

    const bc = new BroadcastCoopTransport();
    const relayUrl = resolveDefaultCoopRelayUrl();
    const wsTr = relayUrl && typeof WebSocket !== 'undefined' ? new WebSocketCoopTransport(relayUrl) : null;
    if (typeof WebSocket !== 'undefined') {
      this.autoCrossplay = new AutoCrossplayTransport();
    }
    if (typeof RTCPeerConnection !== 'undefined') {
      this.webrtcBridge = new WebRTCPeerBridge();
    }
    const transports: CoopTransport[] = [bc];
    if (wsTr) transports.push(wsTr);
    if (this.autoCrossplay) transports.push(this.autoCrossplay);
    if (this.webrtcBridge) transports.push(this.webrtcBridge);
    if (wsTr && this.autoCrossplay) {
      const autoRef = this.autoCrossplay;
      autoRef.setSuppressed(wsTr.getNetworkStatus().wsConnected);
      wsTr.onStatusChange((st) => {
        autoRef.setSuppressed(st.wsConnected);
      });
    }
    this.coopTransport = new CompositeCoopTransport(...transports);
    this.coop.attachTransport(this.coopTransport);
    this.coopTransport.onStatusChange(() => {
      this.callbacks.onCoopStateChanged?.();
    });

    this.cleanupInput = this.player.attach(
      canvas,
      () => this.settings,
      () => this.mode === 'playing' && !this.walkthroughPaused,
      () => {
        if (this.mode === 'playing' && !this.walkthroughPaused) {
          this.setMode('paused');
          this.callbacks.onPauseRequested();
        }
      },
      (code) => {
        if (!this.walkthroughPaused) this.handleActionKey(code);
      },
    );

    window.addEventListener('resize', this.onResize);
    window.setTimeout(() => {
      if (!this.built && this.mode === 'menu' && !this.menuEnterActive) {
        this.loadLevelPreview(0);
      }
    }, 0);
    this.startLoop();
  }

  private syncCrazyGamesRoomState(): void {
    if (!this.coop.isActive()) {
      crazyGames.leftRoom();
      return;
    }
    const code = this.coop.getRoomCode();
    if (!code) {
      crazyGames.leftRoom();
      return;
    }
    const count = this.coop.getConnectedPlayers().length;
    const isJoinable = count < MAX_COOP_PLAYERS;
    crazyGames.updateRoomState({
      roomId: code,
      isJoinable,
      inviteParams: isJoinable ? { room: code } : undefined,
    });
  }

  returnCoopToLobby(): boolean {
    if (!this.coop.isActive() || !this.coop.isHost()) return false;
    return this.coop.returnToLobby();
  }

  setMinimapCanvas(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
  }

  createCoopRoom(name: string, suitColor: SuitColorId, levelId = 0): string {
    this.save.playerName = name.trim().slice(0, 18) || 'Operative';
    this.save.suitColor = suitColor;
    this.callbacks.onSaveChanged();
    const safeLevel = levelId === -2 ? 0 : levelId;
    const code = this.coop.createRoom(
      this.save.playerName,
      suitColor,
      undefined,
      safeLevel,
      this.save.playMode,
      crazyGames.getAvatarUrl() ?? undefined,
    );
    this.syncCrazyGamesRoomState();
    return code;
  }

  restoreHostSavedLobby(
    levelId: number,
    checkpoint: LevelCheckpointState | null,
    levelSeed?: number,
    partySaveId?: string,
  ): void {
    this.coop.restoreSavedLobbyState(checkpoint, levelSeed, partySaveId);
    if (checkpoint) {
      this.save.currentLevel = checkpoint.levelId;
    } else if (levelId >= 0) {
      this.save.currentLevel = levelId;
    }
  }

  getCoopTransport(): CoopTransport | null {
    return this.coopTransport;
  }

  setCoopPartySaveId(saveId: string): void {
    this.coop.setPartySaveId(saveId);
  }

  getCoopPartySaveId(): string {
    return this.coop.getPartySaveId();
  }

  getCurrentLevelSeed(): number {
    return this.currentLevelSeed;
  }

  async joinCoopRoom(roomCode: string, name: string, suitColor: SuitColorId): Promise<{ ok: boolean; reason?: string }> {
    this.save.playerName = name.trim().slice(0, 18) || 'Operative';
    this.save.suitColor = suitColor;
    const res = await this.coop.joinRoom(
      roomCode,
      this.save.playerName,
      suitColor,
      6500,
      crazyGames.getAvatarUrl() ?? undefined,
    );
    if (res.ok) {
      this.syncCrazyGamesRoomState();
    } else {
      crazyGames.leftRoom();
    }
    return res;
  }

  leaveCoopRoom(): void {
    this.coop.leaveRoom(true);
    this.clearRemoteAvatars();
    crazyGames.leftRoom();
  }

  setCoopProfile(name: string, suitColor: SuitColorId): void {
    this.save.playerName = name.trim().slice(0, 18) || 'Operative';
    this.save.suitColor = suitColor;
    this.viewModel.setHazmatMode((this.built?.data.definition.id ?? 0) >= -1, suitColor);
    this.coop.updateLocalProfile(this.save.playerName, suitColor, crazyGames.getAvatarUrl() ?? undefined);
    this.callbacks.onSaveChanged();
  }

  private coopStartInProgress = false;

  validateCoopStart(): { ok: boolean; reason?: string } {
    return this.coop.canStartGame();
  }

  startCoopRun(
    levelId: number,
    playMode: GamePlayMode,
    opts?: { preserveSavedCheckpoint?: boolean; levelSeed?: number },
  ): { ok: boolean; reason?: string } {
    if (this.coopStartInProgress) return { ok: false, reason: 'START_IN_PROGRESS' };
    const check = this.coop.canStartGame();
    if (!check.ok) return check;
    this.coopStartInProgress = true;
    this.save.playMode = playMode;
    this.save.difficulty = playMode === 'test' ? 'explorer' : 'survival';
    const safeLevel = levelId === -2 ? 0 : levelId;
    this.coop.startOrTransitionLevel(safeLevel, playMode, opts?.levelSeed, {
      preserveSavedCheckpoint: opts?.preserveSavedCheckpoint,
    });
    this.syncCrazyGamesRoomState();
    this.coopStartInProgress = false;
    return { ok: true };
  }

  toggleCoopReady(): boolean {
    return this.coop.toggleLocalReady();
  }

  setCoopReady(ready: boolean): void {
    this.coop.setLocalReady(ready);
  }

  getCoopNetworkStatus(): CoopNetworkStatus {
    return (
      this.coopTransport?.getNetworkStatus() ?? {
        mode: 'offline',
        wsUrl: null,
        wsConnected: false,
        webrtcPeers: 0,
        label: 'TRANSPORT OFFLINE',
      }
    );
  }

  setPartyPaused(paused: boolean): void {
    this.coop.setPartyPaused(paused);
  }

  getCoopState() {
    const pauseInfo = this.coop.getPartyPauseInfo();
    return {
      active: this.coop.isActive(),
      inLobby: this.coop.isInLobby(),
      isHost: this.coop.isHost(),
      roomCode: this.coop.getRoomCode(),
      hostId: this.coop.getHostId(),
      localId: this.coop.localId,
      partySaveId: this.coop.getPartySaveId(),
      players: this.coop.getAllPlayers(),
      allReady: this.coop.areAllPlayersReady(),
      startInProgress: this.coopStartInProgress,
      partyPaused: pauseInfo.paused,
      partyPausedById: pauseInfo.byId,
      partyPausedByName: pauseInfo.byName,
      webrtcPeerCount: this.webrtcBridge?.getConnectedPeerCount() ?? 0,
      networkStatus: this.getCoopNetworkStatus(),
    };
  }

  getCoopPendingTransition(): PendingTransitionState | null {
    return this.coop.getPendingTransition();
  }

  sendCoopRadioPing(kind: RadioPingKind): void {
    if (this.coop.isActive() && !crazyGames.isChatDisabled()) {
      this.coop.sendRadioPing(kind);
    }
  }

  advanceCoopOrSoloNextLevel(nextLevelId: number): void {
    if (this.coop.isActive()) {
      if (this.coop.isHost()) {
        this.coop.startOrTransitionLevel(nextLevelId, this.save.playMode);
      } else {
        this.coop.requestGroupExit();
        this.callbacks.onNotification('Waiting for Host to advance squad...');
      }
      return;
    }
    this.startLevel(nextLevelId, true, false);
  }

  async createWebRTCOffer(slotHint = 'guest1'): Promise<string> {
    if (!this.webrtcBridge) throw new Error('WebRTC unavailable');
    return this.webrtcBridge.createOfferToken(this.coop.getRoomCode(), slotHint);
  }

  async acceptWebRTCOffer(offerToken: string): Promise<{ roomCode: string; answerToken: string }> {
    if (!this.webrtcBridge) throw new Error('WebRTC unavailable');
    return this.webrtcBridge.acceptOfferCreateAnswerToken('host', offerToken);
  }

  async completeWebRTCAnswer(slotHint: string, answerToken: string): Promise<void> {
    if (!this.webrtcBridge) throw new Error('WebRTC unavailable');
    await this.webrtcBridge.completeHostWithAnswerToken(slotHint, answerToken);
  }

  setBackgroundRenderPaused(paused: boolean): void {
    this.backgroundPaused = paused;
  }

  private getTargetPixelRatio(quality: GameSettings['quality'] = this.settings.quality): number {
    if (this.isSoftwareGpu) return this.deviceProfile?.maxDpr ?? 0.65;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const qualCap = quality === 'high' ? 1.85 : quality === 'medium' ? 1.45 : 1.0;
    const cap = Math.min(qualCap, this.deviceProfile?.maxDpr ?? qualCap);
    return Math.max(0.55, Math.min(dpr, cap) * this.dynamicDprScale);
  }

  private applyRendererPixelRatio(): void {
    const pr = this.getTargetPixelRatio(this.settings.quality);
    if (Math.abs(pr - this.lastAppliedPr) < 0.04) return;
    this.lastAppliedPr = pr;
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass?.setSize(window.innerWidth, window.innerHeight);
  }

  updateSettings(next: GameSettings): void {
    this.settings = next;
    this.sound.setVolume(next.volume);
    this.sound.setMuted(Boolean(next.muted));
    this.sound.setMenuAmbienceVolume(next.menuAmbienceVolume ?? 0.75);
    this.sound.setMenuAmbienceMuted(Boolean(next.menuAmbienceMuted));
    if (next.audioMixer) {
      this.sound.setMixer(next.audioMixer);
    }
    this.camera.fov = next.fov;
    this.camera.updateProjectionMatrix();
    this.adaptiveShadowTrimmed = false;
    this.dynamicDprScale = 1.0;
    this.lastAppliedPr = 0;
    this.slowRenderStreak = 0;
    this.fastRenderStreak = 0;
    const pr = this.getTargetPixelRatio(next.quality);
    this.lastAppliedPr = pr;
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass?.setSize(window.innerWidth, window.innerHeight);
    if (this.gradePass?.uniforms?.uTexel) {
      this.gradePass.uniforms.uTexel.value.set(1 / Math.max(1, window.innerWidth), 1 / Math.max(1, window.innerHeight));
    }
    const enableShadows = !this.isSoftwareGpu && this.deviceProfile.enableShadows && Boolean(this.composer) && next.quality === 'high';
    this.renderer.shadowMap.enabled = enableShadows;
    this.flashlight.castShadow = enableShadows;
  }

  updateSaveRef(save: SaveData): void {
    this.save = save;
  }

  getPlayerController(): PlayerController {
    return this.player;
  }

  getSoundEngine(): SoundEngine {
    return this.sound;
  }

  setAdAudioPaused(paused: boolean): void {
    this.adAudioPaused = paused;
    this.sound.setPlatformMuted(paused || crazyGames.isPlatformMuted());
  }

  getActiveLevelId(): number {
    return this.built?.data.definition.id ?? this.save.currentLevel;
  }

  requestCoopRespawn(): void {
    this.coop.requestRespawnNearSquad();
  }

  grantAdRewardRevive(): void {
    if (!this.built) return;
    this.localDowned = false;
    this.localDead = false;
    this.downedBleedoutTimer = 0;
    this.pendingDeathTimer = 0;
    this.pendingDeathKillerKind = undefined;
    this.faceJumpscare.clear();
    this.player.health = Math.max(this.player.maxHealth, 3);
    this.player.stamina = 100;
    this.player.isExhausted = false;
    this.player.sanity = Math.max(this.player.sanity, 75);
    this.player.battery = Math.max(this.player.battery, 85);
    this.player.flashlightOn = true;
    this.player.adrenalineTimer = 6.0;
    this.damageFlash = 0;
    this.viewModel.root.visible = true;
    this.setMode('playing');
    this.sound.playPickup('item');
    this.callbacks.onNotification('EMERGENCY REVIVE GRANTED — FULL HEALTH & 85% BATTERY RESTORED!');
    this.callbacks.onSaveChanged();
  }

  grantAdRewardSupply(): void {
    this.save.inventory.medkits += 1;
    this.save.inventory.batteries += 1;
    this.save.inventory.almondWater += 1;
    this.player.battery = Math.min(100, this.player.battery + 50);
    this.player.sanity = Math.min(100, this.player.sanity + 25);
    this.sound.playPickup('item');
    this.callbacks.onNotification('SUPPLY DROP DELIVERED — +1 MEDKIT, +1 BATTERY, +1 ALMOND WATER');
    this.callbacks.onSaveChanged();
  }

  private triggerDeathJumpscare(damageEventId: string, entityKind: EntityKind): void {
    if (this.handledDamageEvents.has(damageEventId)) return;
    this.handledDamageEvents.add(damageEventId);
    if (this.handledDamageEvents.size > 160) {
      const oldest = this.handledDamageEvents.values().next().value;
      if (oldest) this.handledDamageEvents.delete(oldest);
    }
    this.damageFlash = 0.72;
    this.glitchBurst = 0.20;
    this.viewModel.root.visible = false;
    this.faceJumpscare.trigger(damageEventId, entityKind);
    this.sound.playDeathJumpscareAudio(entityKind);
  }

  setWalkthroughPaused(paused: boolean): void {
    this.walkthroughPaused = paused;
    if (paused) {
      this.player.clearInput();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      crazyGames.gameplayStop();
    } else if (this.mode === 'playing') {
      crazyGames.gameplayStart();
    }
  }

  isWalkthroughPaused(): boolean {
    return this.walkthroughPaused;
  }

  refreshMinimap(): void {
    if (this.built && this.minimapCanvas) {
      this.markExplored(this.player.x, this.player.z);
      this.drawMinimap(this.minimapCanvas);
    }
  }

  setMode(mode: GameModeState): void {
    this.mode = mode;
    if (mode !== 'playing') {
      this.walkthroughPaused = false;
      this.faceJumpscare.clear();
      this.pendingDeathTimer = 0;
    }
    if (mode === 'playing') {
      this.sound.ensureContext();
      const inPassivePrologue =
        Boolean(this.built && this.built.data.definition.id === -2 && this.prologue?.isIntroActive());
      if (this.built) {
        if (this.built.data.definition.id !== -2) {
          this.sound.startLevelSoundscape(this.built.data.definition.id, this.built.data.definition.biome);
        } else if (this.epilogueHomeActive) {
          this.sound.setEndingSoundStage(
            this.epilogueRevealTriggered ? 'reveal_sting' : this.epilogueUneaseTriggered ? 'unease_buzz' : 'calm_home',
          );
        }
        crazyGames.setGameContext({
          level: this.built.data.definition.id,
          levelName: this.built.data.definition.name,
          multiplayer: this.coop.isActive(),
          partySize: this.coop.isActive() ? this.coop.getConnectedPlayers().length : 1,
        });
      }
      if (inPassivePrologue) {
        crazyGames.gameplayStop();
      } else {
        crazyGames.gameplayStart();
      }
    } else {
      if (mode === 'menu') {
        this.sound.startMenuAmbience();
        crazyGames.clearGameContext();
      } else if (mode === 'victory') {
        this.sound.setEndingSoundStage('victory_credits');
      } else if (mode === 'dead') {
        this.sound.stopAmbience();
      }
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      crazyGames.gameplayStop();
    }
  }

  getMode(): GameModeState {
    return this.mode;
  }

  private bindFixedPointLightPool(usePool: boolean): void {
    if (!this.built) return;
    for (const pl of this.pooledLevelLights) {
      pl.intensity = 0;
    }
    for (const fl of this.built.flickerLights) {
      if (usePool) {
        fl.light.visible = false;
      } else {
        fl.light.visible = fl.baseIntensity > 0.01;
      }
    }
  }

  loadLevelPreview(_levelId: number): void {
    this.menuEnterActive = false;
    this.menuEnterTimer = 0;
    this.prologue = null;
    this.bliss = null;
    this.prologueLockTriggered = false;
    this.epilogueHomeActive = false;
    this.epilogueUneaseTriggered = false;
    this.epilogueRevealTriggered = false;
    this.epilogueCompleted = false;
    this.scene8LandingActive = false;
    this.pendingPostCutsceneLevel = null;
    this.pendingFallTutorial = false;
    this.walkthroughPaused = false;
    this.noclipCutscene.skip();
    this.player.flashlightOn = false;
    this.viewModel.setHazmatMode(false);
    crazyGames.clearGameContext();
    if (this.mode !== 'menu' || this.built?.root.name !== 'menuLostFootageCorridor') {
      const def = getLevelDefinition(0);
      this.disposeCurrentLevel();
      this.built = buildMenuLostFootageScene(def, this.settings.quality);
      this.bindFixedPointLightPool(true);
      this.scene.add(this.built.root);
      this.scene.background = new THREE.Color(0x1b170b);
      this.scene.fog = new THREE.FogExp2(0x1b170b, 0.025);
      this.rebuildAmbientParticles(def);
      this.menuOrbitTime = 0;
    }
    this.setMode('menu');
    this.lastTime = performance.now();
  }

  triggerMenuEnterTransition(): void {
    this.menuEnterActive = true;
    this.menuEnterTimer = 0;
  }

  resetMenuTransition(): void {
    this.menuEnterActive = false;
    this.menuEnterTimer = 0;
  }

  startLevel(
    levelId: number,
    keepStats: boolean,
    withCutscene = true,
    seedOverride?: number,
    savedCheckpoint?: LevelCheckpointState | null,
  ): void {
    const def = getLevelDefinition(levelId);
    this.disposeCurrentLevel();

    this.prologue = null;
    this.bliss = null;
    this.prologueLockTriggered = false;
    this.epilogueHomeActive = false;
    this.epilogueUneaseTriggered = false;
    this.epilogueRevealTriggered = false;
    this.epilogueCompleted = false;
    this.scene8LandingActive = false;
    this.pendingPostCutsceneLevel = null;
    this.localDowned = false;
    this.localDead = false;
    this.downedBleedoutTimer = 0;
    this.pendingDeathTimer = 0;
    this.pendingDeathKillerKind = undefined;
    this.stuckHintShown = false;
    this.scareableHintGrace = 0;
    this.flashlightScareToastCd = 0;
    if (levelId === 0 && !keepStats) {
      this.flashlightScareTipShown = false;
    }
    this.totalMovedOnLevel = 0;
    this.autoSaveAccum = 0;

    const effectiveSeed =
      seedOverride ??
      (savedCheckpoint?.levelId === levelId ? savedCheckpoint.levelSeed : undefined) ??
      (this.coop.isActive() ? this.coop.getLevelInfo().levelSeed : Date.now() & 0xffff);
    this.currentLevelSeed = effectiveSeed;

    if (levelId === -4) {
      this.bliss = buildBlissPrizeScene(def);
      this.built = this.bliss.built;
    } else if (levelId === -2) {
      this.prologue = buildPrologueScene(def);
      this.built = this.prologue.built;
    } else {
      this.built = buildLevelScene(def, this.settings.quality, effectiveSeed);
    }

    this.bindFixedPointLightPool(levelId >= -1);
    this.scene.add(this.built.root);
    this.camera.far = levelId === -2 ? 520 : Math.round(175 * this.deviceProfile.farMultiplier);
    this.camera.updateProjectionMatrix();
    const initFogColor = levelId === -2 && withCutscene ? 0x765c6f : def.palette.fogColor;
    const initFogDensity = levelId === -2 && withCutscene ? 0.0022 : def.palette.fogDensity;
    this.scene.background = new THREE.Color(initFogColor);
    this.scene.fog = new THREE.FogExp2(initFogColor, initFogDensity);
    if (levelId >= 0) {
      this.rebuildAmbientParticles(def);
    }

    this.exploredGrid = new Uint8Array(def.gridSize * def.gridSize);
    this.fusesCollected = 0;
    this.levelElapsed = 0;
    this.activePlayElapsed = 0;
    this.damageFlash = 0;

    if (this.coop.isActive()) {
      this.coop.bindLevelObjects(this.built.data.sharedDoors ?? [], this.built.data.coopConsoles ?? [], false);
      const collected = this.coop.getCollectedIds();
      for (const p of this.built.data.pickups) {
        if (collected.has(p.id)) {
          p.collected = true;
          const obj = this.built.root.getObjectByName(`pickup_${p.id}`);
          if (obj) obj.visible = false;
        }
      }
      this.fusesCollected = this.coop.getSharedFusesCollected();
      if (this.coop.isValveActivated() && this.built.data.pumpValve) {
        this.built.data.pumpValve.activated = true;
        if (this.built.waterMesh) this.built.waterMesh.position.y = -2.4;
      }
    }

    const isTestMode = this.save.playMode === 'test';
    const maxHealth = isTestMode ? 5 : 3;

    const spawnY = this.built.data.spawnPos.y ?? 0;
    const slotOff = this.coop.isActive() ? ((this.coop.getLocalState()?.slotIndex ?? 0) - 1.5) * 0.45 : 0;
    this.player.resetForLevel(
      this.built.data.spawnPos.x + slotOff,
      this.built.data.spawnPos.z + Math.abs(slotOff) * 0.25,
      this.built.data.spawnPos.yaw,
      maxHealth,
      keepStats,
      spawnY,
    );
    this.prevX = this.player.x;
    this.prevZ = this.player.z;
    this.localDowned = false;
    this.pendingDeathTimer = 0;
    this.faceJumpscare.clear();
    this.handledDamageEvents.clear();
    this.viewModel.setHazmatMode(levelId >= -1, this.save.suitColor ?? 'yellow');

    if (levelId === -2 || levelId === -4) {
      this.player.flashlightOn = false;
    }

    this.entities.spawnForLevel(this.built.data, this.built.root);
    if (savedCheckpoint && savedCheckpoint.levelId === levelId) {
      this.applyCheckpoint(savedCheckpoint);
    }
    this.setMode('playing');
    if (levelId >= 0) {
      this.save.currentLevel = levelId;
      this.callbacks.onSaveChanged();
    }

    const preferLowShaft = this.settings.quality === 'low' || this.deviceProfile.isTouchFormFactor || this.isSoftwareGpu;
    this.walkthroughPaused = false;
    this.pendingFallTutorial = levelId === 0 && withCutscene && !savedCheckpoint && this.save.playMode !== 'test';
    if (levelId === -2 && this.prologue) {
      if (withCutscene) {
        this.introSync.reset(this.introPlayerIds);
        this.sound.startIntroNightAmbience();
        this.prologue.updateAtIntroTime(0, 0, 0);
      } else {
        this.prologue.skipIntro();
        this.introSync.forceFinish();
        this.sound.setEndingSoundStage('calm_home');
      }
      this.noclipCutscene.skip();
      this.sound.stopFallAudio(false);
    } else if (levelId === -4) {
      this.sound.setEndingSoundStage('bliss');
      this.noclipCutscene.skip();
      this.sound.stopFallAudio(false);
    } else if (withCutscene && levelId >= 0) {
      this.noclipLandingAudioPlayed = false;
      this.noclipCutscene.start(
        this.player.x,
        spawnY,
        this.player.z,
        this.player.yaw,
        'ny_city',
        preferLowShaft,
      );
      this.sound.playNoclipFallCutscene();
    } else {
      this.noclipCutscene.skip();
      this.sound.stopFallAudio(false);
    }
    if (!this.isSoftwareGpu && levelId >= 0) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // ignore compile hint failure
      }
    }
    this.lastTime = performance.now();
    this.slowRenderStreak = 0;

    const objMsg =
      levelId === -4
        ? 'Prize Realm reached — walk up the green hill and step inside the house'
        : levelId === -2
          ? 'Oakridge Residence // 22:14 — Returning home late after evening study'
          : savedCheckpoint && savedCheckpoint.levelId === levelId
            ? `Resumed Saved Sector (${this.fusesCollected}/${def.requiredFuses} objectives)`
            : isTestMode
              ? 'Test Mode Active — Immortal & Exit Unlocked'
              : def.requiredFuses > 0
                ? `Find ${def.requiredFuses} Breakers to unlock the Exit`
                : def.objective === 'escape_chase'
                  ? 'RUN! Reach the Exit Gate!'
                  : 'Locate the Exit Threshold';
    if (!(levelId === -2 && withCutscene)) {
      this.callbacks.onNotification(`${def.code}: ${def.name} — ${objMsg}`);
    }
  }

  captureCheckpoint(): LevelCheckpointState | null {
    if (!this.built) return null;
    const def = this.built.data.definition;
    if (def.id < 0) return null;
    const collectedIds = this.built.data.pickups.filter((p) => p.collected).map((p) => p.id);
    const doors = (this.built.data.sharedDoors ?? []).map((d) => ({ ...d }));
    const consoles = (this.built.data.coopConsoles ?? []).map((c) => ({ ...c }));
    const consolesUnlocked = this.coop.isActive()
      ? this.coop.areConsolesUnlocked()
      : consoles.length === 0 || consoles.some((c) => c.activated);
    return {
      levelId: def.id,
      levelSeed: this.currentLevelSeed,
      fusesCollected: this.fusesCollected,
      collectedIds,
      valveActivated: Boolean(this.built.data.pumpValve?.activated),
      doors,
      consoles,
      consolesUnlocked,
      playerX: this.player.x,
      playerY: this.player.currentFloorY,
      playerZ: this.player.z,
      playerYaw: this.player.yaw,
      health: this.player.health,
      sanity: this.player.sanity,
      battery: this.player.battery,
      stamina: this.player.stamina,
      flashlightOn: this.player.flashlightOn,
    };
  }

  private applyCheckpoint(cp: LevelCheckpointState): void {
    if (!this.built || this.built.data.definition.id !== cp.levelId) return;
    const pickedSet = new Set(cp.collectedIds);
    for (const p of this.built.data.pickups) {
      if (pickedSet.has(p.id)) {
        p.collected = true;
        const obj = this.built.root.getObjectByName(`pickup_${p.id}`);
        if (obj) obj.visible = false;
      }
    }
    this.fusesCollected = Math.max(this.fusesCollected, cp.fusesCollected);

    if (cp.valveActivated && this.built.data.pumpValve) {
      this.built.data.pumpValve.activated = true;
      if (this.built.waterMesh) this.built.waterMesh.position.y = -2.4;
      this.built.data.definition.palette.waterLevel = 0;
      const vObj = this.built.root.getObjectByName('pumpValveObj');
      if (vObj) vObj.rotation.y += Math.PI * 0.5;
    }

    if (cp.doors.length > 0 && this.built.data.sharedDoors) {
      const byId = new Map(cp.doors.map((d) => [d.id, d]));
      for (const sd of this.built.data.sharedDoors) {
        const savedDoor = byId.get(sd.id);
        if (savedDoor) {
          sd.open = savedDoor.open;
          const pivot = this.built.root.getObjectByName(`sharedDoor_${sd.id}`);
          if (pivot) pivot.rotation.y = sd.open ? 1.48 : 0;
        }
      }
    }

    if (cp.consoles.length > 0 && this.built.data.coopConsoles) {
      const byId = new Map(cp.consoles.map((c) => [c.id, c]));
      const allAct = cp.consolesUnlocked || cp.consoles.every((c) => c.activated);
      for (const cc of this.built.data.coopConsoles) {
        const savedC = byId.get(cc.id);
        if (savedC) {
          cc.activated = savedC.activated;
          const led = this.built.root.getObjectByName(`coopConsoleLed_${cc.id}`) as THREE.Mesh | undefined;
          if (led && led.material instanceof THREE.MeshBasicMaterial) {
            led.material.color.setHex(allAct ? 0x34d399 : cc.activated ? 0x38bdf8 : 0xf59e0b);
          }
        }
      }
    }

    const req = this.built.data.definition.requiredFuses;
    const consolesReady = this.coop.isActive()
      ? this.coop.areConsolesUnlocked()
      : !(this.built.data.coopConsoles?.length) || this.built.data.coopConsoles.some((c) => c.activated);
    if (this.fusesCollected >= req && consolesReady) {
      this.unlockLevelExitVisuals();
    }

    // Restore pose safely near active group anchor (multi-ring obstacle/wall/elevation check)
    const slotIdx = this.coop.isActive() ? (this.coop.getLocalState()?.slotIndex ?? 0) : 0;
    const safeSpawn = this.findSafeSpawnNearGroup(cp.playerX, cp.playerY, cp.playerZ, this.built.data, slotIdx);
    this.player.x = safeSpawn.x;
    this.player.z = safeSpawn.z;
    this.player.yaw = cp.playerYaw;
    this.player.snapGroundHeight(safeSpawn.y);

    if (!this.coop.isActive()) {
      this.player.health = Math.max(1, Math.min(this.player.maxHealth, cp.health));
      this.player.sanity = Math.max(0, Math.min(100, cp.sanity));
      this.player.battery = Math.max(0, Math.min(100, cp.battery));
      this.player.stamina = Math.max(25, Math.min(100, cp.stamina));
      this.player.flashlightOn = cp.flashlightOn;
    }
    this.prevX = this.player.x;
    this.prevZ = this.player.z;
  }

  private findSafeSpawnNearGroup(
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    data: BuiltSceneResult['data'],
    slotIdx: number,
  ): { x: number; y: number; z: number } {
    const radii = slotIdx === 0 ? [0, 0.85, 1.5, 2.2] : [0.85, 1.5, 2.2, 0];
    const angleBase = slotIdx * 1.45;
    for (const r of radii) {
      const steps = r === 0 ? 1 : 8;
      for (let i = 0; i < steps; i++) {
        const ang = angleBase + (i * Math.PI * 2) / steps;
        const cx = anchorX + Math.cos(ang) * r;
        const cz = anchorZ + Math.sin(ang) * r;
        if (this.player.isBlocked(cx, cz, data, 0.36)) continue;
        if (r > 0.1 && this.player.isBlocked((anchorX + cx) * 0.5, (anchorZ + cz) * 0.5, data, 0.24)) continue;
        const floorY = data.sampleFloorHeight(cx, cz);
        if (Math.abs(floorY - anchorY) > 1.2) continue;
        return { x: cx, y: floorY, z: cz };
      }
    }
    const sp = data.spawnPos;
    return { x: sp.x, y: data.sampleFloorHeight(sp.x, sp.z), z: sp.z };
  }

  private getSurfaceMaterialAt(x: number, z: number, floorY: number): SurfaceMaterial {
    if (!this.built) return 'concrete';
    const data = this.built.data;
    const def = data.definition;
    if (def.id === -4) return 'grass';
    if (def.id === -2) return floorY < 0.25 ? 'concrete' : 'wood';

    const gs = data.gridSize;
    const cs = data.cellSize;
    const half = (gs * cs) / 2;
    const gx = Math.max(0, Math.min(gs - 1, Math.floor((x + half) / cs)));
    const gz = Math.max(0, Math.min(gs - 1, Math.floor((z + half) / cs)));
    const tile = data.grid[gz]?.[gx] ?? 0;

    if (tile === 3 || (def.palette.waterLevel > 0 && floorY < def.palette.waterLevel + 0.08)) {
      return 'water';
    }
    if (def.palette.waterLevel > 0 && floorY < def.palette.waterLevel + 0.32) {
      return 'wet';
    }
    const biome = def.biome;
    if (biome === 'electrical' || biome === 'warehouse' || biome === 'pipes') {
      return 'metal';
    }
    if (biome === 'poolrooms' || def.id === 12 || def.id === 27) {
      return 'tile';
    }
    if (biome === 'cavern' || biome === 'suburbs') {
      return 'gravel';
    }
    if (biome === 'hotel') {
      return 'wood';
    }
    if (biome === 'lobby' || biome === 'office' || biome === 'carnival') {
      return 'carpet';
    }
    return 'concrete';
  }

  private isPositionOccluded(wx: number, wz: number): boolean {
    if (!this.built) return false;
    const data = this.built.data;
    if (data.definition.id < 0) return false;
    const dx = wx - this.player.x;
    const dz = wz - this.player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) return false;
    const cs = data.cellSize;
    const gs = data.gridSize;
    const half = (gs * cs) / 2;
    const steps = Math.min(28, Math.max(3, Math.floor(dist / (cs * 0.42))));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = this.player.x + dx * t;
      const sz = this.player.z + dz * t;
      const gx = Math.max(0, Math.min(gs - 1, Math.floor((sx + half) / cs)));
      const gz = Math.max(0, Math.min(gs - 1, Math.floor((sz + half) / cs)));
      const cell = data.grid[gz]?.[gx] ?? 1;
      if (cell === 1) return true;
      if (data.sharedDoors) {
        for (const sd of data.sharedDoors) {
          if (!sd.open && Math.hypot(sd.x - sx, sd.z - sz) < 1.05) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private sampleRoomOpenness(px: number, pz: number): number {
    if (!this.built) return 4;
    const data = this.built.data;
    if (data.definition.id === -4) return 24;
    if (data.definition.id === -2) return 4.5;
    const gs = data.gridSize;
    const cs = data.cellSize;
    const half = (gs * cs) / 2;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let total = 0;
    for (const [dx, dz] of dirs) {
      let dist = cs * 0.5;
      for (let step = 1; step <= 6; step++) {
        const sx = px + dx * step * cs;
        const sz = pz + dz * step * cs;
        const gx = Math.floor((sx + half) / cs);
        const gz = Math.floor((sz + half) / cs);
        if (gx < 0 || gz < 0 || gx >= gs || gz >= gs || data.grid[gz]?.[gx] === 1) {
          break;
        }
        dist += cs;
      }
      total += dist;
    }
    return total / dirs.length;
  }

  private transitionPrologueToLevel(levelId: number): void {
    const def = getLevelDefinition(levelId);
    this.disposeCurrentLevel();
    this.prologue = null;
    this.bliss = null;
    this.prologueLockTriggered = false;
    this.pendingPostCutsceneLevel = null;

    if (levelId === -2) {
      this.prologue = buildPrologueScene(def);
      this.prologue.skipIntro();
      this.introSync.forceFinish();
      this.scene8LandingActive = false;
      this.built = this.prologue.built;
      this.currentLevelSeed = 42;
    } else {
      const seed = Date.now() & 0xffff;
      this.currentLevelSeed = seed;
      this.built = buildLevelScene(def, this.settings.quality, seed);
    }

    this.bindFixedPointLightPool(levelId >= 0);
    this.scene.add(this.built.root);
    this.camera.far = levelId === -2 ? 520 : Math.round(175 * this.deviceProfile.farMultiplier);
    this.camera.updateProjectionMatrix();
    this.scene.background = new THREE.Color(def.palette.fogColor);
    this.scene.fog = new THREE.FogExp2(def.palette.fogColor, def.palette.fogDensity);
    if (levelId >= 0) {
      this.rebuildAmbientParticles(def);
    }

    this.exploredGrid = new Uint8Array(def.gridSize * def.gridSize);
    this.fusesCollected = 0;
    this.levelElapsed = 0;
    this.activePlayElapsed = 0;
    this.damageFlash = 0;
    this.stuckHintShown = false;
    this.walkthroughPaused = false;
    this.pendingFallTutorial = levelId === 0 && this.save.playMode !== 'test';
    this.totalMovedOnLevel = 0;

    const spawnY = this.built.data.spawnPos.y ?? 0;
    this.player.resetForLevel(
      this.built.data.spawnPos.x,
      this.built.data.spawnPos.z,
      this.built.data.spawnPos.yaw,
      this.save.playMode === 'test' ? 5 : 3,
      true,
      spawnY,
    );
    this.player.flashlightOn = false;
    this.entities.spawnForLevel(this.built.data, this.built.root);

    if (levelId >= 0) {
      this.save.currentLevel = levelId;
      if (this.save.highestUnlocked < levelId) {
        this.save.highestUnlocked = levelId;
      }
      this.callbacks.onSaveChanged();
    }
    this.sound.startLevelSoundscape(def.id, def.biome);
    this.setMode('playing');

    this.noclipCutscene.setSpawnTarget(
      this.built.data.spawnPos.x,
      spawnY,
      this.built.data.spawnPos.z,
      this.built.data.spawnPos.yaw,
    );

    this.callbacks.onNotification(
      levelId === -2
        ? `${def.code}: Back home in Oakridge Residence Apt 1B — you escaped the Backrooms.`
        : `${def.code}: ${def.name} — Only the 60 Hz fluorescent hum remains.`,
    );
  }

  skipCutscene(): void {
    if (this.prologue?.isIntroActive()) {
      if (!this.introSync.canSkipToCorridor()) {
        // Already inside the corridor/fall sequence — player must watch the fall animation into Backrooms
        return;
      }
      const voteRes = this.introSync.toggleSkipVote('local');
      if (voteRes.unanimousSkip) {
        this.prologue.skipToCorridorFall();
        const mix = this.prologue.getAudioWeights();
        this.sound.setIntroAudioMix(mix.exterior, mix.indoor, mix.buzz);
        this.sound.playIntroFoley('bulb_flicker');
        this.scene8LandingActive = false;
        this.camera.fov = this.settings.fov;
        this.camera.updateProjectionMatrix();
        this.prologue.updateIntroCamera(this.camera, this.settings.fov);
      } else {
        this.callbacks.onNotification(`Skip vote ready (${voteRes.votes}/${voteRes.required}) — waiting for teammates`);
      }
      return;
    }
    // Never skip past active Scene 8 landing or NoclipCutscene fall animation into the Backrooms
  }

  setIntroPlayers(playerIds: string[]): void {
    this.introPlayerIds = playerIds.length > 0 ? playerIds.slice(0, 4) : ['local'];
    this.introSync.setPlayers(this.introPlayerIds);
  }

  voteIntroSkip(playerId: string): { unanimousSkip: boolean; votes: number; required: number } {
    if (!this.introSync.canSkipToCorridor()) {
      return { unanimousSkip: false, votes: 0, required: this.introPlayerIds.length };
    }
    const res = this.introSync.toggleSkipVote(playerId);
    if (res.unanimousSkip && this.prologue?.isIntroActive()) {
      this.prologue.skipToCorridorFall();
      const mix = this.prologue.getAudioWeights();
      this.sound.setIntroAudioMix(mix.exterior, mix.indoor, mix.buzz);
      this.sound.playIntroFoley('bulb_flicker');
      this.scene8LandingActive = false;
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
      this.prologue.updateIntroCamera(this.camera, this.settings.fov);
    }
    return res;
  }

  getIntroSyncSnapshot(): IntroSyncSnapshot {
    return this.introSync.getSnapshot();
  }

  applyIntroSyncSnapshot(snap: IntroSyncSnapshot): void {
    this.introPlayerIds = snap.playerIds.length > 0 ? snap.playerIds.slice(0, 4) : ['local'];
    this.introSync.applySnapshot(snap);
    if (snap.elapsedSec >= INTRO_CORRIDOR_SKIP_TARGET_SEC && !snap.skippedOrFinished && this.prologue?.isIntroActive()) {
      this.prologue.updateAtIntroTime(snap.elapsedSec, 0.016, snap.elapsedSec);
    }
    if (snap.skippedOrFinished && this.prologue?.isIntroActive()) {
      this.prologue.skipIntro();
      this.scene8LandingActive = false;
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
      this.transitionPrologueToLevel(0);
    }
  }

  resetRunTimer(): void {
    this.runElapsed = 0;
    this.floorStreak = 0;
    this.runEntitiesScared = 0;
    this.runSecretsFound = 0;
    this.lastFloorRewardMsg = '';
    this.awardedTimeMilestones.clear();
  }

  getRunElapsed(): number {
    return this.runElapsed;
  }

  getRunProgress(): {
    floorStreak: number;
    entitiesScared: number;
    runSeconds: number;
    secretsFound: number;
    lastFloorReward: string;
  } {
    return {
      floorStreak: this.floorStreak,
      entitiesScared: this.runEntitiesScared,
      runSeconds: this.runElapsed,
      secretsFound: this.runSecretsFound,
      lastFloorReward: this.lastFloorRewardMsg,
    };
  }

  toggleFlashlight(): void {
    const res = this.player.toggleFlashlight();
    if (res.changed) {
      this.sound.playFlashlightClick(res.on);
    } else if (res.depleted) {
      if (this.save.inventory.batteries > 0) {
        this.useBatteryItem();
      } else {
        this.sound.playFlashlightClick(false);
        this.callbacks.onNotification('Flashlight battery depleted!');
      }
    }
  }

  handleActionKey(code: string): void {
    if (this.mode !== 'playing') return;
    const binds = this.settings.keybinds ?? DEFAULT_KEYBINDS;

    if (this.prologue?.isIntroActive()) {
      if (code === 'Space' || code === 'Enter' || code === binds.interact || code === 'KeyE') {
        this.skipCutscene();
      }
      return;
    }
    if (this.noclipCutscene.isActive() || this.prologueLockTriggered) {
      if (code === 'Space' || code === 'Enter' || code === binds.interact || code === 'KeyE') {
        this.skipCutscene();
      }
      return;
    }

    // Both F / custom flashlight key AND Right Mouse Button cleanly toggle the unified flashlight state
    if (code === binds.flashlight || code === 'MouseRight') {
      this.toggleFlashlight();
    } else if (code === binds.almondWater || (binds.almondWater === 'KeyQ' && code === 'Digit1')) {
      this.useAlmondWater();
    } else if (code === binds.medkit) {
      this.useMedkit();
    } else if (code === binds.battery) {
      this.useBatteryItem();
    } else if (code === binds.interact) {
      this.manualInteractPulse = 0.28;
      this.tryInteract(true);
    } else if (code === binds.ping) {
      if (this.localDowned) {
        this.sendCoopRadioPing('need_help');
      } else {
        this.sendCoopRadioPing('objective');
      }
    } else if (code === binds.emf) {
      this.settings.showEmf = !this.settings.showEmf;
      this.callbacks.onNotification(`EMF Anomaly Tracker: ${this.settings.showEmf ? 'ON' : 'OFF'}`);
    } else if (code === binds.minimap) {
      this.settings.showMinimap = !this.settings.showMinimap;
    }
  }

  useAlmondWater(): void {
    if (this.save.inventory.almondWater <= 0) {
      this.callbacks.onNotification('No Almond Water remaining.');
      return;
    }
    this.save.inventory.almondWater -= 1;
    this.player.sanity = Math.min(100, this.player.sanity + 48);
    this.player.stamina = Math.min(100, this.player.stamina + 55);
    this.player.isExhausted = false;
    this.sound.playObjectInteraction('almond_drink');
    this.callbacks.onNotification('Drank Almond Water (+Sanity, +Stamina)');
    this.callbacks.onSaveChanged();
  }

  useMedkit(): void {
    if (this.save.inventory.medkits <= 0) {
      this.callbacks.onNotification('No Medkits remaining.');
      return;
    }
    if (this.player.health >= this.player.maxHealth) {
      this.callbacks.onNotification('Health is already full.');
      return;
    }
    this.save.inventory.medkits -= 1;
    this.player.health = Math.min(this.player.maxHealth, this.player.health + 1);
    this.sound.playObjectInteraction('medkit_heal');
    this.callbacks.onNotification('Applied Medkit (+1 Health)');
    this.callbacks.onSaveChanged();
  }

  useBatteryItem(): void {
    if (this.save.inventory.batteries <= 0) {
      this.callbacks.onNotification('No Spare Batteries remaining.');
      return;
    }
    if (this.player.battery >= 100) {
      this.callbacks.onNotification('Flashlight battery is already full.');
      return;
    }
    this.save.inventory.batteries -= 1;
    this.player.rechargeBattery(65, true);
    this.sound.playObjectInteraction('battery_swap');
    this.callbacks.onNotification('Loaded Fresh Battery (+65%)');
    this.callbacks.onSaveChanged();
  }

  private clearRemoteAvatars(): void {
    for (const rig of this.remoteAvatars.values()) {
      this.scene.remove(rig.root);
      disposeHazmatAvatar(rig);
    }
    this.remoteAvatars.clear();
  }

  private disposeCurrentLevel(): void {
    this.entities.clear();
    this.prologue = null;
    this.clearRemoteAvatars();
    if (this.dustParticles) {
      this.scene.remove(this.dustParticles);
      this.dustParticles.geometry.dispose();
      const dm = this.dustParticles.material;
      if (dm instanceof THREE.Material) dm.dispose();
      this.dustParticles = null;
    }
    if (this.built) {
      const disposedMats = new Set<THREE.Material>();
      this.built.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && !m.userData?.sharedCached && !disposedMats.has(m)) {
              disposedMats.add(m);
              const std = m as THREE.MeshStandardMaterial;
              std.map?.dispose?.();
              std.normalMap?.dispose?.();
              std.roughnessMap?.dispose?.();
              std.alphaMap?.dispose?.();
              m.dispose();
            }
          }
        }
      });
      this.scene.remove(this.built.root);
      this.built = null;
    }
  }

  private dustSpriteTex: THREE.CanvasTexture | null = null;

  private getDustSpriteTexture(): THREE.CanvasTexture | null {
    if (this.dustSpriteTex) return this.dustSpriteTex;
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 252, 236, 1.0)');
    grad.addColorStop(0.32, 'rgba(246, 238, 208, 0.55)');
    grad.addColorStop(0.70, 'rgba(220, 210, 175, 0.14)');
    grad.addColorStop(1, 'rgba(220, 210, 175, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.dustSpriteTex = tex;
    return tex;
  }

  private rebuildAmbientParticles(def: LevelDefinition): void {
    if (this.dustParticles) {
      this.scene.remove(this.dustParticles);
      this.dustParticles.geometry.dispose();
      if (this.dustParticles.material instanceof THREE.Material) this.dustParticles.material.dispose();
      this.dustParticles = null;
    }
    const qualCount = this.settings.quality === 'low' ? 60 : this.settings.quality === 'medium' ? 115 : 165;
    const count = Math.min(qualCount, this.deviceProfile?.particleCount ?? qualCount);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = Math.random() * 4.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 20;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const col =
      def.id === 17
        ? 0xdff4ff
        : def.id === 11 || def.id === 25
          ? 0xf59e0b
          : def.id === 18
            ? 0xe3c088
            : def.biome === 'poolrooms' || def.biome === 'flooded' || def.id === 15
              ? 0x99e0eb
              : def.id >= 28
                ? 0xc4b5fd
                : 0xe8dec0;
    const size = def.id === 17 ? 0.044 : 0.028;
    const opacity = def.id === 17 ? 0.45 : def.id === 11 || def.id === 25 ? 0.36 : 0.28;
    this.dustSpeedY = def.id === 17 ? -0.32 : def.id === 11 || def.id === 25 ? 0.22 : 0.028;
    this.dustDriftX = def.id === 17 || def.id === 18 ? 0.45 : 0.04;

    const spriteTex = this.getDustSpriteTexture();
    const mat = new THREE.PointsMaterial({
      ...(spriteTex ? { map: spriteTex } : {}),
      color: col,
      size,
      transparent: true,
      opacity,
      alphaTest: 0.01,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.dustParticles = pts;
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    const pr = this.getTargetPixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass?.setSize(window.innerWidth, window.innerHeight);
    if (this.gradePass?.uniforms?.uTexel) {
      this.gradePass.uniforms.uTexel.value.set(1 / Math.max(1, window.innerWidth), 1 / Math.max(1, window.innerHeight));
    }
  };

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.webglContextLost || (typeof document !== 'undefined' && document.hidden)) {
        this.lastTime = now;
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      if (this.backgroundPaused && this.mode === 'menu' && !this.menuEnterActive) {
        if (this.coop.isActive() && now - this.lastSoftRenderTime >= 66) {
          this.coop.tick(0.066);
          this.lastSoftRenderTime = now;
        }
        this.lastTime = now;
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      const largeViewport = window.innerWidth * window.innerHeight > 700000;
      const softInterval = this.prologue?.isIntroActive()
        ? 90
        : this.mode === 'menu' && !this.menuEnterActive
          ? 240
          : this.mode === 'playing'
            ? (largeViewport ? 96 : 76)
            : 150;
      if (this.isSoftwareGpu && now - this.lastSoftRenderTime < softInterval) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
      this.playerDt = Math.min(0.25, rawDt);
      const dt = Math.min(this.isSoftwareGpu ? 0.14 : 0.11, rawDt);
      this.lastTime = now;
      this.step(dt, now * 0.001);
      const rStart = performance.now();
      if (!this.isSoftwareGpu && this.composer && this.settings.quality !== 'low') {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      const rMs = performance.now() - rStart;
      // Smooth dynamic resolution & shadow trimming on sustained GPU bottlenecks
      if (!this.isSoftwareGpu && this.mode === 'playing' && this.levelElapsed > 1.8) {
        const slowThreshold = this.deviceProfile.isTouchFormFactor ? 26 : 33;
        const slowStreakCap = this.deviceProfile.isTouchFormFactor ? 28 : 44;
        if (rMs > slowThreshold) {
          this.slowRenderStreak += 1;
          this.fastRenderStreak = 0;
          if (this.slowRenderStreak >= 22 && !this.adaptiveShadowTrimmed && this.renderer.shadowMap.enabled) {
            this.adaptiveShadowTrimmed = true;
            this.renderer.shadowMap.enabled = false;
            this.flashlight.castShadow = false;
          } else if (this.slowRenderStreak >= slowStreakCap && this.dynamicDprScale > this.deviceProfile.minDynamicScale) {
            this.slowRenderStreak = 0;
            this.dynamicDprScale = Math.max(this.deviceProfile.minDynamicScale, this.dynamicDprScale - 0.08);
            this.applyRendererPixelRatio();
          }
        } else {
          this.slowRenderStreak = 0;
          if (rMs < 11) {
            this.fastRenderStreak += 1;
            if (this.fastRenderStreak >= 180) {
              this.fastRenderStreak = 0;
              if (this.dynamicDprScale < 1.0) {
                this.dynamicDprScale = Math.min(1.0, this.dynamicDprScale + 0.05);
                this.applyRendererPixelRatio();
              } else if (this.adaptiveShadowTrimmed && this.settings.quality === 'high' && this.deviceProfile.enableShadows) {
                this.adaptiveShadowTrimmed = false;
                this.renderer.shadowMap.enabled = true;
                this.flashlight.castShadow = true;
              }
            }
          } else {
            this.fastRenderStreak = 0;
          }
        }
      } else {
        this.slowRenderStreak = 0;
        this.fastRenderStreak = 0;
      }
      this.lastSoftRenderTime = performance.now();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private step(dt: number, elapsedSec: number): void {
    this.lastDt = dt;
    if (!this.built) return;

    const maxLightDistSq = this.prologue
      ? 196
      : this.settings.quality === 'low'
        ? 484
        : this.settings.quality === 'medium'
          ? 784
          : 1024;
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    const usePooledLights = !this.prologue && !this.bliss && this.pooledLevelLights.length > 0;

    if (usePooledLights) {
      const poolLen = this.pooledLevelLights.length;
      const chosenIdx = this.chosenLightIdx;
      const chosenDist = this.chosenLightDist;
      chosenIdx.length = 0;
      chosenDist.length = 0;
      let worstSlot = 0;
      let worstDist = -1;
      for (let i = 0; i < this.built.flickerLights.length; i++) {
        const fl = this.built.flickerLights[i];
        if (fl.baseIntensity <= 0.01) continue;
        const dSq = (fl.light.position.x - camX) ** 2 + (fl.light.position.z - camZ) ** 2;
        if (dSq > maxLightDistSq) continue;
        if (chosenIdx.length < poolLen) {
          chosenIdx.push(i);
          chosenDist.push(dSq);
          if (dSq > worstDist) {
            worstDist = dSq;
            worstSlot = chosenIdx.length - 1;
          }
        } else if (dSq < worstDist) {
          chosenIdx[worstSlot] = i;
          chosenDist[worstSlot] = dSq;
          worstDist = -1;
          for (let j = 0; j < poolLen; j++) {
            if (chosenDist[j] > worstDist) {
              worstDist = chosenDist[j];
              worstSlot = j;
            }
          }
        }
      }
      for (let k = 0; k < poolLen; k++) {
        const pl = this.pooledLevelLights[k];
        if (k < chosenIdx.length) {
          const fl = this.built.flickerLights[chosenIdx[k]];
          const wave = Math.sin(elapsedSec * 22 + fl.phase) * Math.cos(elapsedSec * 9.3 + fl.phase);
          const isDim = wave > 1 - fl.flickerChance * 1.1 && Math.random() < 0.35;
          const factor = isDim ? 0.08 + Math.random() * 0.35 : 1.0;
          pl.position.copy(fl.light.position);
          pl.color.copy(fl.light.color);
          pl.distance = fl.light.distance;
          pl.decay = fl.light.decay;
          pl.intensity = fl.baseIntensity * factor;
          if (fl.emissiveMesh && fl.emissiveMesh.material instanceof THREE.MeshStandardMaterial) {
            fl.emissiveMesh.material.emissiveIntensity = isDim ? 0.12 : 1.05;
          }
        } else {
          pl.intensity = 0;
        }
      }
    } else {
      for (const fl of this.built.flickerLights) {
        const dSq = (fl.light.position.x - camX) ** 2 + (fl.light.position.z - camZ) ** 2;
        if (fl.baseIntensity <= 0.01 || dSq > maxLightDistSq) {
          fl.light.intensity = 0;
          continue;
        }
        const wave = Math.sin(elapsedSec * 22 + fl.phase) * Math.cos(elapsedSec * 9.3 + fl.phase);
        const isDim = wave > 1 - fl.flickerChance * 1.1 && Math.random() < 0.35;
        const factor = isDim ? 0.08 + Math.random() * 0.35 : 1.0;
        fl.light.intensity = fl.baseIntensity * factor;
        if (fl.emissiveMesh && fl.emissiveMesh.material instanceof THREE.MeshStandardMaterial) {
          fl.emissiveMesh.material.emissiveIntensity = isDim ? 0.12 : 1.05;
        }
      }
    }

    if (this.coop.isActive()) {
      this.coop.tick(dt);
      if (this.mode === 'playing' || this.mode === 'paused') {
        this.syncRemoteAvatarsAndDoors(this.coop.isPartyPaused() ? 0 : dt, elapsedSec);
      }
    } else if (this.mode === 'playing' && this.built.data.sharedDoors?.length) {
      this.animateSharedDoors(dt);
    }

    if (this.built.waterMesh) {
      const drained = this.built.data.pumpValve?.activated || this.built.data.definition.palette.waterLevel <= 0;
      const baseWaterOffset = drained && this.built.data.pumpValve ? -2.4 : 0;
      this.built.waterMesh.position.y = baseWaterOffset + Math.sin(elapsedSec * 1.1) * 0.008;
      const wMat = this.built.waterMesh.material as THREE.MeshStandardMaterial;
      if (wMat?.bumpMap) {
        wMat.bumpMap.offset.x = (elapsedSec * 0.018) % 1;
        wMat.bumpMap.offset.y = (elapsedSec * 0.012) % 1;
      }
    }

    // Subtle Living World Animations (hanging cables, exhaust fans, curtains, intermittent water drips & beacons)
    for (let i = 0; i < this.built.animatedProps.length; i++) {
      const ap = this.built.animatedProps[i];
      const ph = ap.phase ?? 0;
      const spd = ap.speed ?? 1;
      if (ap.kind === 'cable') {
        ap.mesh.rotation.z = Math.sin(elapsedSec * spd + ph) * 0.042;
        ap.mesh.rotation.x = Math.cos(elapsedSec * spd * 0.72 + ph) * 0.024;
      } else if (ap.kind === 'fan') {
        ap.mesh.rotation.y += dt * spd;
      } else if (ap.kind === 'curtain') {
        ap.mesh.rotation.z = Math.sin(elapsedSec * spd + ph) * 0.026;
      } else if (ap.kind === 'beacon') {
        const pulse = 0.75 + 0.25 * Math.sin(elapsedSec * spd * 2.5 + ph);
        ap.mesh.scale.setScalar(pulse);
      } else if (ap.kind === 'drip' && ap.groundY !== undefined) {
        const period = 3.2 / spd;
        const cycleT = ((elapsedSec + ph) % period) / period;
        if (cycleT < 0.35) {
          // Droplet swelling slowly at ceiling pipe before falling
          ap.mesh.position.y = ap.baseY;
          const s = 0.35 + (cycleT / 0.35) * 0.7;
          ap.mesh.scale.set(0.85 * s, 1.3 * s, 0.85 * s);
          ap.mesh.visible = true;
        } else if (cycleT < 0.58) {
          const f = (cycleT - 0.35) / 0.23;
          ap.mesh.position.y = ap.baseY - (ap.baseY - ap.groundY) * (f * f);
          ap.mesh.scale.set(0.75, 1.55, 0.75);
          ap.mesh.visible = true;
          ap.mesh.userData.drippedCycle = false;
        } else {
          ap.mesh.visible = false;
          if (!ap.mesh.userData.drippedCycle && this.mode === 'playing') {
            ap.mesh.userData.drippedCycle = true;
            const dSq =
              (ap.mesh.position.x - camX) ** 2 + (ap.mesh.position.z - camZ) ** 2;
            if (dSq < 280) {
              this.sound.playPositionalAmbientDetail(
                'water_drip',
                ap.mesh.position.x,
                ap.mesh.position.z,
                ap.groundY,
              );
            }
          }
        }
      }
    }

    if (this.dustParticles && (this.mode === 'playing' || this.mode === 'menu')) {
      const posAttr = this.dustParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const baseFloor = this.mode === 'menu' ? 0 : this.player.currentFloorY;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += this.dustDriftX * dt + Math.sin(elapsedSec * 0.6 + i) * 0.008 * dt;
        arr[i + 1] += this.dustSpeedY * dt + Math.cos(elapsedSec * 0.5 + i * 0.3) * 0.01 * dt;
        arr[i + 2] += Math.cos(elapsedSec * 0.4 + i) * 0.015 * dt;

        if (arr[i] - camX > 10) arr[i] -= 20;
        else if (arr[i] - camX < -10) arr[i] += 20;
        if (arr[i + 2] - camZ > 10) arr[i + 2] -= 20;
        else if (arr[i + 2] - camZ < -10) arr[i + 2] += 20;
        if (arr[i + 1] - baseFloor > 4.4) arr[i + 1] -= 4.2;
        else if (arr[i + 1] - baseFloor < 0.1) arr[i + 1] += 4.2;
      }
      posAttr.needsUpdate = true;
    }

    if (this.mode === 'menu') {
      this.viewModel.root.visible = false;
      this.menuOrbitTime += dt;
      if (this.menuEnterActive) {
        this.menuEnterTimer = Math.min(0.65, this.menuEnterTimer + dt);
      }
      const enterFrac = this.menuEnterActive ? Math.min(1, this.menuEnterTimer / 0.55) : 0;
      const enterEase = enterFrac * enterFrac * (3 - 2 * enterFrac);

      // Calm, sharp first-person standing eye composition drifting gently down the endless yellow corridor
      const driftCycle = Math.sin(this.menuOrbitTime * 0.11);
      const camX = 0.24 + Math.sin(this.menuOrbitTime * 0.14) * 0.08 - enterEase * 0.14;
      const camY = 1.62 + Math.sin(this.menuOrbitTime * 0.32) * 0.014;
      const camZ = 3.2 - (driftCycle * 0.5 + 0.5) * 2.2 - enterEase * 3.6;
      const yaw = 0.025 + Math.sin(this.menuOrbitTime * 0.09) * 0.032 * (1 - enterEase);
      const pitch = -0.016 + Math.cos(this.menuOrbitTime * 0.18) * 0.006;

      this.camera.position.set(camX, camY, camZ);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(pitch, yaw, 0);
      const targetFov = 56 - enterEase * 4;
      if (Math.abs(this.camera.fov - targetFov) > 0.12) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }

      // Easy-to-miss distant shadow presence crossing silently past far side bay (never in center corridor, zero jumpscares)
      const distantShadow = this.built.root.getObjectByName('menuDistantShadow');
      const floorShadow = this.built.root.getObjectByName('menuFloorShadow');
      const phase22 = this.menuOrbitTime % 22.0;
      const anomalyWindow = phase22 >= 9.5 && phase22 <= 12.6;
      if (distantShadow) {
        if (anomalyWindow) {
          const ap = (phase22 - 9.5) / 3.1;
          const arc = Math.sin(ap * Math.PI);
          distantShadow.visible = true;
          distantShadow.position.set(-5.7 + arc * 0.72, 0.96, -26.8);
        } else {
          distantShadow.visible = false;
        }
      }
      if (floorShadow) {
        if (anomalyWindow) {
          const ap = (phase22 - 9.5) / 3.1;
          floorShadow.visible = true;
          floorShadow.position.set(-3.1 + ap * 1.4, 0.012, -26.5);
        } else {
          floorShadow.visible = false;
        }
      }

      this.updateFlashlightTransform(0.08, 0);
      return;
    }

    if ((this.mode === 'paused' || this.mode === 'dead') && this.coop.isActive()) {
      const partyFrozen = this.coop.isPartyPaused();
      const lookDir = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation);
      this.coop.pushLocalTransform({
        x: this.player.x,
        y: this.player.currentFloorY,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        lookDirX: lookDir.x,
        lookDirY: lookDir.y,
        lookDirZ: lookDir.z,
        anim: this.localDowned || this.localDead ? 'downed' : this.player.isCrouching ? 'crouch' : 'idle',
        speed: 0,
        velX: 0,
        velZ: 0,
        animSeed: computePlayerAnimSeed(this.coop.localId),
        flashlightOn: this.localDead ? false : this.player.flashlightOn,
        isCrouching: this.player.isCrouching,
        isSprinting: false,
        isHiding: this.player.isHiding || this.localDead,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        downed: this.localDowned,
      });
      if (!partyFrozen) {
        if (this.coop.isHost()) {
          const effectiveDifficulty = this.save.playMode === 'test' ? 'explorer' : this.save.difficulty;
          const presences: PlayerPresence[] = [
            {
              id: this.coop.localId,
              x: this.player.x,
              y: this.player.currentFloorY,
              z: this.player.z,
              lookDirX: lookDir.x,
              lookDirY: lookDir.y,
              lookDirZ: lookDir.z,
              flashlightOn: this.localDead ? false : this.player.flashlightOn,
              isCrouching: this.player.isCrouching,
              isSprinting: false,
              isHiding: this.player.isHiding || this.localDowned || this.localDead,
              lowHealth: this.player.health <= 1,
            },
          ];
          for (const r of this.coop.getRemoteRenderStates()) {
            const rs = r.state;
            presences.push({
              id: rs.id,
              x: r.renderX,
              y: r.renderY,
              z: r.renderZ,
              lookDirX: rs.lookDirX,
              lookDirY: rs.lookDirY,
              lookDirZ: rs.lookDirZ,
              flashlightOn: rs.flashlightOn,
              isCrouching: rs.isCrouching,
              isSprinting: rs.isSprinting,
              isHiding: rs.isHiding || rs.downed || Boolean(rs.dead),
              lowHealth: rs.health <= 1,
            });
          }
          const entRes = this.entities.updateMultiPlayer(dt, presences, effectiveDifficulty);
          this.coop.broadcastWorldSnapshot(this.entities.getSnapshots());
          for (const ev of entRes.damageEvents) {
            if (ev.targetId !== this.coop.localId) {
              this.coop.applyHostEntityDamage(ev.targetId, ev.damageAmount, ev.damageEventId, ev.entityKind, {
                lethalStrike: ev.lethalStrike,
                slowFactor: ev.slowFactor,
                slowDuration: ev.slowDuration,
                staminaDrain: ev.staminaDrain,
                sanityLoss: ev.sanityLoss,
                batteryDrain: ev.batteryDrain,
                knockbackForce: ev.knockbackForce,
                attackerX: ev.attackerX,
                attackerZ: ev.attackerZ,
              });
            }
          }
        } else {
          const snaps = this.entities.getSnapshots();
          if (snaps.length > 0) this.entities.applySnapshots(snaps, dt);
        }
      }
      return;
    }

    if (this.mode !== 'playing' || this.coop.isPartyPaused()) return;

    if (this.pendingDeathTimer > 0) {
      this.pendingDeathTimer -= dt;
      this.damageFlash = Math.max(0.42, this.damageFlash - dt * 0.45);
      this.viewModel.root.visible = false;
      const j = this.faceJumpscare.update(dt);
      const basePitch = this.player.pitch;
      const baseYaw = this.player.yaw;
      this.camera.rotation.set(basePitch + j.camPitchOffset, baseYaw + j.camYawOffset, j.camRollOffset, 'YXZ');
      this.camera.fov = this.settings.fov + j.fovOffset;
      this.camera.updateProjectionMatrix();

      if (this.coop.isActive()) {
        if (this.coop.isHost()) {
          const effectiveDifficulty = this.save.playMode === 'test' ? 'explorer' : this.save.difficulty;
          const remPresences: PlayerPresence[] = [
            {
              id: this.coop.localId,
              x: this.player.x,
              y: this.player.currentFloorY,
              z: this.player.z,
              lookDirX: 0,
              lookDirY: 0,
              lookDirZ: -1,
              flashlightOn: false,
              isCrouching: true,
              isSprinting: false,
              isHiding: true,
              lowHealth: true,
            },
          ];
          for (const r of this.coop.getRemoteRenderStates()) {
            const rs = r.state;
            remPresences.push({
              id: rs.id,
              x: r.renderX,
              y: r.renderY,
              z: r.renderZ,
              lookDirX: rs.lookDirX,
              lookDirY: rs.lookDirY,
              lookDirZ: rs.lookDirZ,
              flashlightOn: rs.flashlightOn,
              isCrouching: rs.isCrouching,
              isSprinting: rs.isSprinting,
              isHiding: rs.isHiding || rs.downed || Boolean(rs.dead),
              lowHealth: rs.health <= 1,
            });
          }
          const rRes = this.entities.updateMultiPlayer(dt, remPresences, effectiveDifficulty);
          this.coop.broadcastWorldSnapshot(this.entities.getSnapshots());
          for (const ev of rRes.damageEvents) {
            if (ev.targetId !== this.coop.localId) {
              this.coop.applyHostEntityDamage(ev.targetId, ev.damageAmount, ev.damageEventId, ev.entityKind, {
                lethalStrike: ev.lethalStrike,
                slowFactor: ev.slowFactor,
                slowDuration: ev.slowDuration,
                staminaDrain: ev.staminaDrain,
                sanityLoss: ev.sanityLoss,
                batteryDrain: ev.batteryDrain,
                knockbackForce: ev.knockbackForce,
                attackerX: ev.attackerX,
                attackerZ: ev.attackerZ,
              });
            }
          }
        } else {
          const snaps = this.entities.getSnapshots();
          if (snaps.length > 0) this.entities.applySnapshots(snaps, dt);
        }
      }

      if (this.pendingDeathTimer <= 0) {
        this.pendingDeathTimer = 0;
        this.faceJumpscare.clear();
        this.save.totalDeaths += 1;
        this.callbacks.onSaveChanged();
        this.setMode('dead');
        this.callbacks.onPlayerDeath(this.pendingDeathLevelId, this.pendingDeathKillerKind);
      }
      return;
    }

    if (this.scene8LandingActive && this.built) {
      this.levelElapsed += dt;
      const step = this.introSync.step(dt);
      const dur = Math.max(0.1, INTRO_TOTAL_DURATION_SEC - INTRO_CUTOFF_LEVEL0_SEC);
      const p = THREE.MathUtils.clamp((step.elapsedSec - INTRO_CUTOFF_LEVEL0_SEC) / dur, 0, 1);
      const easeP = 1 - Math.pow(1 - p, 2.2);
      const groundY = this.built.data.spawnPos.y ?? 0;
      const eyeY = groundY + 0.42 + easeP * 1.24;
      const pitch = THREE.MathUtils.lerp(-0.44, 0.02, easeP);
      const roll = 0.16 * (1 - easeP);
      this.camera.position.set(this.player.x, eyeY, this.player.z);
      this.camera.rotation.set(pitch, this.player.yaw, roll, 'YXZ');
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
      this.viewModel.root.visible = true;
      this.viewModel.update(dt, {
        moved: false,
        sprinting: false,
        crouching: p < 0.78,
        exhausted: false,
        yawDelta: 0,
        pitchDelta: 0,
        strafeInput: 0,
        forwardInput: 0,
        flashlightOn: this.player.flashlightOn,
        flickerThreat: 0,
        battery: this.player.battery,
        bobPhase: 0,
        elapsedSec,
        fallFactor: 0,
        landingBrace: Math.max(0, 1 - p * 1.45),
      });
      this.updateFlashlightTransform(0, 0);
      if (step.finished) {
        this.scene8LandingActive = false;
      }
      const skipState = this.introSync.getSkipVoteStatus();
      this.callbacks.onHudUpdate({
        level: this.built.data.definition,
        playMode: this.save.playMode,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        stamina: this.player.stamina,
        staminaExhausted: false,
        sanity: this.player.sanity,
        battery: this.player.battery,
        flashlightOn: this.player.flashlightOn,
        isCrouching: p < 0.78,
        isHiding: false,
        fusesCollected: this.fusesCollected,
        fusesRequired: this.built.data.definition.requiredFuses,
        valveRequired: false,
        valveActivated: false,
        inventory: { ...this.save.inventory },
        emfValue: 0,
        emfDanger: false,
        exitAngleRad: 0,
        exitDistance: 0,
        promptText: null,
        damageFlash: 0,
        sanityGlitch: 0,
        glitchIntensity: 0,
        elapsedSeconds: this.levelElapsed,
        hasBoss: false,
        bossHp: 0,
        bossMaxHp: 0,
        relicsCollected: this.save.collectedRelics.length,
        relicsTotal: 5,
        cutscene: {
          active: false,
          progress: 1,
          phase: 'ground_recovery',
          filmFlashAlpha: 0,
          glitchPulse: 0,
          blurFactor: 0,
          variant: 'ny_city',
          fallFactor: 0,
          landingBrace: 0,
          velocityFrac: 0,
          stratumIndex: 6,
        },
        prologueStage: 'level0_landing',
        cutsceneBlurPx: 0,
        introScene: 8,
        introSkipped: this.introSync.wasSkippedByVote(),
        introSkipVotes: skipState.votes,
        introSkipRequired: skipState.required,
      });
      return;
    }

    if (this.noclipCutscene.isActive()) {
      const cut = this.noclipCutscene.update(dt, this.camera, this.settings.fov);
      if (this.pendingPostCutsceneLevel !== null && cut.phase === 'ground_recovery') {
        this.transitionPrologueToLevel(this.pendingPostCutsceneLevel);
      }
      if (!cut.active && this.pendingPostCutsceneLevel !== null) {
        const nextPost = this.pendingPostCutsceneLevel;
        this.sound.stopFallAudio(false);
        this.startLevel(nextPost, true, false);
        if (nextPost === -2) {
          this.epilogueHomeActive = true;
          this.prologue?.setEpilogueStage('calm', 0);
          this.callbacks.onNotification('Oakridge Residence — You are finally home.');
        }
        return;
      }
      if (cut.phase === 'ground_recovery') {
        if (!this.noclipLandingAudioPlayed) {
          this.noclipLandingAudioPlayed = true;
          this.sound.stopFallAudio(true);
        }
      } else {
        this.sound.updateFallAudio(cut.velocityFrac, cut.stratumIndex, elapsedSec);
      }

      this.viewModel.root.visible = true;
      this.viewModel.update(dt, {
        moved: false,
        sprinting: false,
        crouching: cut.phase === 'ground_recovery',
        exhausted: false,
        yawDelta: 0,
        pitchDelta: 0,
        strafeInput: 0,
        forwardInput: 0,
        flashlightOn: cut.phase === 'ground_recovery' ? this.player.flashlightOn : false,
        flickerThreat: cut.glitchPulse,
        battery: this.player.battery,
        bobPhase: 0,
        elapsedSec,
        fallFactor: cut.fallFactor,
        landingBrace: cut.landingBrace,
      });
      this.updateFlashlightTransform(cut.phase === 'ground_recovery' ? 0.85 : 0, cut.glitchPulse);
      this.callbacks.onHudUpdate({
        level: this.built.data.definition,
        playMode: this.save.playMode,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        stamina: this.player.stamina,
        staminaExhausted: this.player.isExhausted,
        sanity: this.player.sanity,
        battery: this.player.battery,
        flashlightOn: this.player.flashlightOn,
        isCrouching: false,
        isHiding: false,
        fusesCollected: this.fusesCollected,
        fusesRequired: this.built.data.definition.requiredFuses,
        valveRequired: Boolean(this.built.data.pumpValve),
        valveActivated: Boolean(this.built.data.pumpValve?.activated),
        inventory: { ...this.save.inventory },
        emfValue: 0,
        emfDanger: false,
        exitAngleRad: 0,
        exitDistance: 0,
        promptText: null,
        damageFlash: 0,
        sanityGlitch: 0,
        glitchIntensity: cut.glitchPulse,
        elapsedSeconds: 0,
        hasBoss: false,
        bossHp: 0,
        bossMaxHp: 0,
        relicsCollected: this.save.collectedRelics.length,
        relicsTotal: 5,
        cutscene: cut,
        prologueStage: this.prologueLockTriggered ? 'road_freeze' : null,
        cutsceneBlurPx: Number((cut.blurFactor * 9.5).toFixed(2)),
        coopPlayers: this.coop.isActive() ? this.coop.getConnectedPlayers() : undefined,
        coopRoomCode: this.coop.isActive() ? this.coop.getRoomCode() : undefined,
      });
      return;
    }

    // Story Mode Oakridge Residence Intro (`id === -2`) & Return Home Free Explore
    if (this.prologue) {
      this.levelElapsed += dt;

      if (this.prologue.isIntroActive()) {
        const step = this.introSync.step(dt);
        this.prologue.updateAtIntroTime(step.elapsedSec, dt, elapsedSec);
        const mix = this.prologue.getAudioWeights();
        this.sound.setIntroAudioMix(mix.exterior, mix.indoor, mix.buzz);

        const fogMix = this.prologue.getExteriorFogMix();
        const extCol = this.tmpColorA.setHex(0x765c6f);
        const intCol = this.tmpColorB.setHex(this.built.data.definition.palette.fogColor);
        extCol.lerp(intCol, fogMix);
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.copy(extCol);
        }
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.copy(extCol);
          this.scene.fog.density = 0.0022 + (this.built.data.definition.palette.fogDensity - 0.0022) * fogMix;
        }

        for (const ev of step.newlyFired) {
          if (ev === 'main_door_open' || ev === 'apt_unlock') {
            this.sound.playIntroFoley('door_unlock');
            this.sound.playIntroFoley('door_creak');
          } else if (ev === 'main_door_close' || ev === 'apt_door_close') {
            this.sound.playIntroFoley('door_close');
          } else if (ev === 'kitchen_sip') {
            this.sound.playIntroFoley('cup_sip');
          } else if (ev === 'first_flicker' || ev === 'hallway_wrong') {
            this.sound.playIntroFoley('bulb_flicker');
          } else if (ev === 'distant_thud') {
            this.sound.playIntroFoley('distant_thud');
          } else if (ev === 'floor_crack') {
            this.sound.playIntroFoley('floor_crack');
            this.sound.startFallAudioSequence();
          }
        }

        const fallState = this.prologue.getFirstPersonFallState();
        if (fallState.velocityFrac > 0.01) {
          this.sound.updateFallAudio(fallState.velocityFrac, fallState.stratumIndex, elapsedSec);
        }

        if (step.enteredLevel0) {
          this.sound.stopFallAudio(true);
          this.transitionPrologueToLevel(0);
          this.scene8LandingActive = true;
          const spawnY = this.built?.data.spawnPos.y ?? 0;
          this.camera.position.set(this.player.x, spawnY + 0.42, this.player.z);
          this.camera.rotation.set(-0.44, this.player.yaw, 0.16, 'YXZ');
          this.camera.fov = this.settings.fov;
          this.camera.updateProjectionMatrix();
          return;
        }

        this.prologue.updateIntroCamera(this.camera, this.settings.fov);
        this.viewModel.root.visible = fallState.active;
        if (fallState.active) {
          this.viewModel.setHazmatMode(false);
          this.viewModel.update(dt, {
            moved: fallState.velocityFrac <= 0.01,
            sprinting: false,
            crouching: false,
            exhausted: false,
            yawDelta: 0,
            pitchDelta: 0,
            strafeInput: 0,
            forwardInput: 0,
            flashlightOn: false,
            flickerThreat: 0,
            battery: 100,
            bobPhase: elapsedSec * 5.2,
            elapsedSec,
            fallFactor: fallState.fallFactor,
            landingBrace: fallState.landingBrace,
          });
        }
        this.updateFlashlightTransform(0, 0);
        const skipState = this.introSync.getSkipVoteStatus();
        this.callbacks.onHudUpdate({
          level: this.built.data.definition,
          playMode: this.save.playMode,
          health: this.player.health,
          maxHealth: this.player.maxHealth,
          stamina: this.player.stamina,
          staminaExhausted: false,
          sanity: 100,
          battery: 100,
          flashlightOn: false,
          isCrouching: false,
          isHiding: false,
          fusesCollected: 0,
          fusesRequired: 1,
          valveRequired: false,
          valveActivated: false,
          inventory: { ...this.save.inventory },
          emfValue: 0,
          emfDanger: false,
          exitAngleRad: 0,
          exitDistance: 0,
          promptText: null,
          damageFlash: 0,
          sanityGlitch: 0,
          glitchIntensity: 0,
          elapsedSeconds: step.elapsedSec,
          hasBoss: false,
          bossHp: 0,
          bossMaxHp: 0,
          relicsCollected: this.save.collectedRelics.length,
          relicsTotal: 5,
          cutscene: {
            active: false,
            progress: 1,
            phase: 'ground_recovery',
            filmFlashAlpha: 0,
            glitchPulse: 0,
            blurFactor: 0,
            variant: 'ny_city',
            fallFactor: 0,
            landingBrace: 0,
            velocityFrac: 0,
            stratumIndex: 6,
          },
          prologueStage: 'intro',
          cutsceneBlurPx: 0,
          introScene: step.scene,
          introSkipped: this.introSync.wasSkippedByVote(),
          introSkipVotes: skipState.votes,
          introSkipRequired: skipState.required,
        });
        return;
      }

      // Free Exploration mode (Return Home from Bliss Hills -> Epilogue Reality Reveal -> Credits)
      this.prologue.updateDynamic(dt, elapsedSec, this.player.x, this.player.currentFloorY, this.player.z);
      const moveRes = this.player.update(
        this.playerDt,
        this.built.data,
        this.camera,
        this.settings.fov,
        this.save.playMode === 'test',
        this.settings.keybinds,
      );
      if (moveRes.moved) {
        this.sound.playFootstep(
          this.player.isSprinting,
          this.player.currentFloorY < 0.25 ? 'concrete' : 'wood',
          this.player.isCrouching,
        );
      }
      if (moveRes.becameExhausted) {
        this.sound.playExhaustedBreath();
      }
      if (this.coop.isActive()) {
        const lookDir = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation).normalize();
        const vel = this.player.getVelocityXZ();
        const spd = Math.hypot(vel.vx, vel.vz);
        this.coop.pushLocalTransform({
          x: this.player.x,
          y: this.player.currentFloorY,
          z: this.player.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          lookDirX: lookDir.x,
          lookDirY: lookDir.y,
          lookDirZ: lookDir.z,
          anim: this.player.isCrouching ? (spd > 0.25 ? 'crouch_walk' : 'crouch') : spd > 4.6 ? 'run' : spd > 0.25 ? 'walk' : 'idle',
          speed: spd,
          velX: vel.vx,
          velZ: vel.vz,
          animSeed: computePlayerAnimSeed(this.coop.localId),
          flashlightOn: this.player.flashlightOn,
          isCrouching: this.player.isCrouching,
          isSprinting: this.player.isSprinting,
          isHiding: false,
          health: this.player.health,
          maxHealth: this.player.maxHealth,
          downed: false,
        });
        if (this.coop.isHost()) {
          this.coop.broadcastWorldSnapshot([]);
        }
      }
      this.viewModel.root.visible = true;
      this.viewModel.update(dt, {
        moved: moveRes.moved,
        sprinting: this.player.isSprinting,
        crouching: this.player.isCrouching,
        exhausted: this.player.isExhausted,
        yawDelta: this.player.lastYawDelta,
        pitchDelta: this.player.lastPitchDelta,
        strafeInput: this.player.lastStrafeInput,
        forwardInput: this.player.lastForwardInput,
        flashlightOn: this.player.flashlightOn,
        flickerThreat: this.epilogueRevealTriggered ? 0.65 : this.epilogueUneaseTriggered ? 0.22 : 0,
        battery: this.player.battery,
        bobPhase: this.player.currentBobPhase,
        elapsedSec,
      });
      this.updateFlashlightTransform(this.player.flashlightOn ? 0.9 : 0, 0);

      let epiloguePrompt: string | null = null;
      let epilogueGlitch = 0;
      if (this.epilogueHomeActive) {
        const isHostOrSolo = !this.coop.isActive() || this.coop.isHost();
        if (this.levelElapsed < 8.5) {
          this.prologue.setEpilogueStage('calm', elapsedSec);
          if (this.levelElapsed < 4.5) {
            epiloguePrompt = 'You made it back to Oakridge Residence. Everything looks normal...';
          }
        } else if (this.levelElapsed < 12.2) {
          if (isHostOrSolo && !this.epilogueUneaseTriggered) {
            this.epilogueUneaseTriggered = true;
            this.coop.broadcastEndingEvent('epilogue_unease');
            this.sound.setEndingSoundStage('unease_buzz');
          }
          this.prologue.setEpilogueStage('unease', elapsedSec);
          epilogueGlitch = 0.2;
          epiloguePrompt = 'Wait... did the hallway light just start buzzing?';
        } else if (this.levelElapsed < 14.9) {
          if (isHostOrSolo && !this.epilogueRevealTriggered) {
            this.epilogueRevealTriggered = true;
            this.coop.broadcastEndingEvent('epilogue_reveal');
            this.sound.setEndingSoundStage('reveal_sting');
          }
          this.prologue.setEpilogueStage('reveal', elapsedSec);
          epilogueGlitch = 0.72;
          epiloguePrompt = 'Something followed you out of the yellow rooms.';
        } else if (isHostOrSolo && !this.epilogueCompleted) {
          this.epilogueCompleted = true;
          this.setMode('victory');
          this.coop.broadcastEndingEvent('victory_open', this.runElapsed);
          this.callbacks.onVictoryTriggered?.(this.runElapsed);
          return;
        }
      }

      const promptText = epiloguePrompt ?? this.tryInteract(false);
      this.callbacks.onHudUpdate({
        level: this.built.data.definition,
        playMode: this.save.playMode,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        stamina: this.player.stamina,
        staminaExhausted: this.player.isExhausted,
        sanity: 100,
        battery: this.player.battery,
        flashlightOn: this.player.flashlightOn,
        isCrouching: this.player.isCrouching,
        isHiding: false,
        fusesCollected: 1,
        fusesRequired: 1,
        valveRequired: false,
        valveActivated: false,
        inventory: { ...this.save.inventory },
        emfValue: this.epilogueRevealTriggered ? 0.92 : this.epilogueUneaseTriggered ? 0.42 : 0,
        emfDanger: this.epilogueRevealTriggered,
        exitAngleRad: 0,
        exitDistance: 0,
        promptText,
        damageFlash: 0,
        sanityGlitch: 0,
        glitchIntensity: epilogueGlitch,
        elapsedSeconds: this.levelElapsed,
        hasBoss: false,
        bossHp: 0,
        bossMaxHp: 0,
        relicsCollected: this.save.collectedRelics.length,
        relicsTotal: 5,
        cutscene: { active: false, progress: 1, phase: 'ground_recovery', filmFlashAlpha: 0, glitchPulse: 0, blurFactor: 0, variant: 'la_road', fallFactor: 0, landingBrace: 0, velocityFrac: 0, stratumIndex: 6 },
        prologueStage: 'home_explore',
        cutsceneBlurPx: 0,
      });
      return;
    }

    // Playable Windows XP "Bliss" Prize Realm (`id === -4`)
    if (this.bliss) {
      this.levelElapsed += dt;
      this.bliss.updateDynamic(dt, elapsedSec, this.player.x, this.player.currentFloorY, this.player.z);

      if (!this.prologueLockTriggered) {
        const moveRes = this.player.update(
          this.playerDt,
          this.built.data,
          this.camera,
          this.settings.fov,
          this.save.playMode === 'test',
          this.settings.keybinds,
        );
        if (moveRes.moved) {
          this.sound.playFootstep(this.player.isSprinting, 'grass', this.player.isCrouching);
        }
        if (moveRes.becameExhausted) {
          this.sound.playExhaustedBreath();
        }
        if (this.coop.isActive()) {
          const lookDir = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation).normalize();
          const vel = this.player.getVelocityXZ();
          const spd = Math.hypot(vel.vx, vel.vz);
          this.coop.pushLocalTransform({
            x: this.player.x,
            y: this.player.currentFloorY,
            z: this.player.z,
            yaw: this.player.yaw,
            pitch: this.player.pitch,
            lookDirX: lookDir.x,
            lookDirY: lookDir.y,
            lookDirZ: lookDir.z,
            anim: this.player.isCrouching ? (spd > 0.25 ? 'crouch_walk' : 'crouch') : spd > 4.6 ? 'run' : spd > 0.25 ? 'walk' : 'idle',
            speed: spd,
            velX: vel.vx,
            velZ: vel.vz,
            animSeed: computePlayerAnimSeed(this.coop.localId),
            flashlightOn: this.player.flashlightOn,
            isCrouching: this.player.isCrouching,
            isSprinting: this.player.isSprinting,
            isHiding: false,
            health: this.player.health,
            maxHealth: this.player.maxHealth,
            downed: false,
          });
          if (this.coop.isHost()) {
            this.coop.broadcastWorldSnapshot([]);
          }
        }
        this.viewModel.root.visible = true;
        this.viewModel.update(dt, {
          moved: moveRes.moved,
          sprinting: this.player.isSprinting,
          crouching: this.player.isCrouching,
          exhausted: this.player.isExhausted,
          yawDelta: this.player.lastYawDelta,
          pitchDelta: this.player.lastPitchDelta,
          strafeInput: this.player.lastStrafeInput,
          forwardInput: this.player.lastForwardInput,
          flashlightOn: this.player.flashlightOn,
          flickerThreat: 0,
          battery: this.player.battery,
          bobPhase: this.player.currentBobPhase,
          elapsedSec,
        });
        this.updateFlashlightTransform(this.player.flashlightOn ? 0.9 : 0, 0);

        if (this.bliss.enteredHouse && (!this.coop.isActive() || this.coop.isHost())) {
          this.prologueLockTriggered = true;
          this.noclipLandingAudioPlayed = false;
          this.pendingPostCutsceneLevel = -2;
          this.coop.broadcastEndingEvent('bliss_enter_house');
          this.noclipCutscene.start(
            this.player.x,
            this.player.currentFloorY,
            this.player.z,
            this.player.yaw,
            'la_road',
          );
          this.sound.playNoclipFallCutscene();
        }
      }

      const ex = this.bliss.houseDoorPos.x - this.player.x;
      const ez = this.bliss.houseDoorPos.z - this.player.z;
      let relAngle = Math.atan2(-ex, -ez) - this.player.yaw;
      while (relAngle > Math.PI) relAngle -= Math.PI * 2;
      while (relAngle < -Math.PI) relAngle += Math.PI * 2;
      const houseDist = Math.hypot(ex, ez);

      this.callbacks.onHudUpdate({
        level: this.built.data.definition,
        playMode: this.save.playMode,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        stamina: this.player.stamina,
        staminaExhausted: this.player.isExhausted,
        sanity: 100,
        battery: this.player.battery,
        flashlightOn: this.player.flashlightOn,
        isCrouching: this.player.isCrouching,
        isHiding: false,
        fusesCollected: 0,
        fusesRequired: 0,
        valveRequired: false,
        valveActivated: false,
        inventory: { ...this.save.inventory },
        emfValue: 0,
        emfDanger: false,
        exitAngleRad: relAngle,
        exitDistance: houseDist,
        promptText: houseDist < 3.6 ? 'Walk through the open front door to return home' : null,
        damageFlash: 0,
        sanityGlitch: 0,
        glitchIntensity: this.prologueLockTriggered ? 0.55 : 0,
        elapsedSeconds: this.levelElapsed,
        hasBoss: false,
        bossHp: 0,
        bossMaxHp: 0,
        relicsCollected: this.save.collectedRelics.length,
        relicsTotal: 5,
        cutscene: { active: false, progress: 1, phase: 'ground_recovery', filmFlashAlpha: 0, glitchPulse: 0, blurFactor: 0, variant: 'la_road', fallFactor: 0, landingBrace: 0, velocityFrac: 0, stratumIndex: 6 },
        prologueStage: this.prologueLockTriggered ? 'road_freeze' : null,
        cutsceneBlurPx: 0,
        coopPlayers: this.coop.isActive() ? this.coop.getConnectedPlayers() : undefined,
      });
      return;
    }

    if (this.walkthroughPaused) {
      this.viewModel.root.visible = !this.localDowned;
      this.updateFlashlightTransform(this.player.flashlightOn ? 0.9 : 0, 0);
      if (this.coop.isActive()) {
        this.coop.tick(dt);
        this.syncRemoteAvatarsAndDoors(0, elapsedSec);
        const lookDir = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation);
        this.coop.pushLocalTransform({
          x: this.player.x,
          y: this.player.currentFloorY,
          z: this.player.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          lookDirX: lookDir.x,
          lookDirY: lookDir.y,
          lookDirZ: lookDir.z,
          anim: this.player.isCrouching ? 'crouch' : 'idle',
          speed: 0,
          velX: 0,
          velZ: 0,
          animSeed: computePlayerAnimSeed(this.coop.localId),
          flashlightOn: this.player.flashlightOn,
          isCrouching: this.player.isCrouching,
          isSprinting: false,
          isHiding: true,
          health: this.player.health,
          maxHealth: this.player.maxHealth,
          downed: this.localDowned,
        });
      }
      return;
    }

    this.viewModel.root.visible = !this.localDowned;

    this.levelElapsed += dt;
    this.activePlayElapsed += dt;
    this.runElapsed += dt;
    this.autoSaveAccum += dt;
    if (this.autoSaveAccum >= 8.0 && this.built.data.definition.id >= 0) {
      this.autoSaveAccum = 0;
      this.callbacks.onSaveChanged();
    }
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.4);
    this.manualInteractPulse = Math.max(0, this.manualInteractPulse - dt);

    // Update Player (if downed in co-op, immobilize movement while allowing camera look & teammate rescue!)
    let moveRes = { moved: false, wetFloor: false, steppedWaterSlow: false, becameExhausted: false };
    if (this.localDowned) {
      this.camera.position.set(this.player.x, this.player.currentFloorY + 0.45, this.player.z);
      this.camera.rotation.set(this.player.pitch, this.player.yaw, 0.14, 'YXZ');
      this.localSpeed = 0;
    } else {
      moveRes = this.player.update(
        this.playerDt,
        this.built.data,
        this.camera,
        this.settings.fov,
        this.save.playMode === 'test',
        this.settings.keybinds,
      );
      const sep = this.entities.resolvePlayerSeparation(this.player.x, this.player.currentFloorY, this.player.z, 0.36);
      if (sep.x !== this.player.x || sep.z !== this.player.z) {
        const sdx = sep.x - this.player.x;
        const sdz = sep.z - this.player.z;
        this.player.x = sep.x;
        this.player.z = sep.z;
        this.camera.position.x += sdx;
        this.camera.position.z += sdz;
      }
      if (this.coop.isActive()) {
        const remotes = this.coop.getRemoteRenderStates();
        this.tmpMateSpots.length = 0;
        for (let i = 0; i < remotes.length; i++) {
          const r = remotes[i];
          this.tmpMateSpots.push({
            x: r.renderX,
            y: r.renderY,
            z: r.renderZ,
            downed: r.state.downed,
          });
        }
        if (this.tmpMateSpots.length > 0) {
          const preX = this.player.x;
          const preZ = this.player.z;
          this.player.applyTeammateSeparation(this.tmpMateSpots, this.built.data, 0.72);
          this.camera.position.x += this.player.x - preX;
          this.camera.position.z += this.player.z - preZ;
        }
      }
      const disp = Math.hypot(this.player.x - this.prevX, this.player.z - this.prevZ);
      this.localSpeed = this.playerDt > 0.0001 ? disp / this.playerDt : 0;
      this.prevX = this.player.x;
      this.prevZ = this.player.z;
      if (moveRes.moved) {
        const surf = this.getSurfaceMaterialAt(this.player.x, this.player.z, this.player.currentFloorY);
        this.sound.playFootstep(this.player.isSprinting, surf, this.player.isCrouching);
      }
      if (moveRes.becameExhausted) {
        this.sound.playExhaustedBreath();
      }
    }

    // Update Explored Minimap cells
    this.markExplored(this.player.x, this.player.z);

    // Flashlight battery drain: 1% every 5 seconds while ON (plus 1% on toggle-on)
    if (this.player.stepFlashlightDrain(dt)) {
      if (this.save.inventory.batteries > 0) {
        this.useBatteryItem();
      } else {
        this.sound.playFlashlightClick(false);
        this.callbacks.onNotification('Flashlight battery exhausted.');
      }
    }

    const lookDir = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation);
    this.sound.updateListener(this.player.x, this.player.z, lookDir.x, lookDir.z, this.camera.position.y);

    // Push local transform & animation to Co-op mesh (`20 Hz` throttled cleanly)
    if (this.coop.isActive()) {
      const anim: RemoteAnimState = this.localDowned
        ? 'downed'
        : this.manualInteractPulse > 0
          ? 'interact'
          : this.player.isCrouching
            ? (moveRes.moved ? 'crouch_walk' : 'crouch')
            : moveRes.moved
              ? (this.player.isSprinting ? 'run' : 'walk')
              : 'idle';
      const vel = this.localDowned ? { vx: 0, vz: 0 } : this.player.getVelocityXZ();
      this.coop.pushLocalTransform({
        x: this.player.x,
        y: this.player.currentFloorY,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        lookDirX: lookDir.x,
        lookDirY: lookDir.y,
        lookDirZ: lookDir.z,
        anim,
        speed: this.localSpeed,
        velX: vel.vx,
        velZ: vel.vz,
        animSeed: computePlayerAnimSeed(this.coop.localId),
        flashlightOn: this.player.flashlightOn,
        isCrouching: this.player.isCrouching,
        isSprinting: this.player.isSprinting,
        isHiding: this.player.isHiding,
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        downed: this.localDowned,
      });
    }

    // Authoritative Entity AI update (Solo OR Co-op Host runs AI across up to 4 connected players; clients interpolate Host snapshots!)
    const effectiveDifficulty = this.save.playMode === 'test' ? 'explorer' : this.save.difficulty;
    const isClientOnly = this.coop.isActive() && !this.coop.isHost();

    let entRes: ReturnType<EntityManager['updateMultiPlayer']>;
    if (!isClientOnly) {
      this.tmpPresences.length = 0;
      this.tmpPresences.push({
        id: this.coop.isActive() ? this.coop.localId : 'local',
        x: this.player.x,
        y: this.player.currentFloorY,
        z: this.player.z,
        lookDirX: lookDir.x,
        lookDirY: lookDir.y,
        lookDirZ: lookDir.z,
        flashlightOn: this.player.flashlightOn,
        isCrouching: this.player.isCrouching,
        isSprinting: this.player.isSprinting,
        isHiding: this.player.isHiding || this.localDowned || this.localDead,
        lowHealth: this.player.health <= 1,
      });
      if (this.coop.isActive()) {
        for (const r of this.coop.getRemoteRenderStates()) {
          const rs = r.state;
          this.tmpPresences.push({
            id: rs.id,
            x: r.renderX,
            y: r.renderY,
            z: r.renderZ,
            lookDirX: rs.lookDirX,
            lookDirY: rs.lookDirY,
            lookDirZ: rs.lookDirZ,
            flashlightOn: rs.flashlightOn,
            isCrouching: rs.isCrouching,
            isSprinting: rs.isSprinting,
            isHiding: rs.isHiding || rs.downed || Boolean(rs.dead),
            lowHealth: rs.health <= 1,
          });
        }
      }
      entRes = this.entities.updateMultiPlayer(dt, this.tmpPresences, effectiveDifficulty);
      if (this.coop.isActive()) {
        this.coop.broadcastWorldSnapshot(this.entities.getSnapshots());
        for (const ev of entRes.damageEvents) {
          if (ev.targetId !== this.coop.localId) {
            this.coop.applyHostEntityDamage(ev.targetId, ev.damageAmount, ev.damageEventId, ev.entityKind, {
              lethalStrike: ev.lethalStrike,
              slowFactor: ev.slowFactor,
              slowDuration: ev.slowDuration,
              staminaDrain: ev.staminaDrain,
              sanityLoss: ev.sanityLoss,
              batteryDrain: ev.batteryDrain,
              knockbackForce: ev.knockbackForce,
              attackerX: ev.attackerX,
              attackerZ: ev.attackerZ,
            });
          }
        }
      }
    } else {
      // Client smooth visual entity state + proximity flicker estimation from latest host snapshots
      const snaps = this.entities.getSnapshots();
      if (snaps.length > 0) this.entities.applySnapshots(snaps, dt);
      let near = 999;
      let nearScareDist = 999;
      let anyCh = false;
      for (const s of snaps) {
        if (s.defeated) continue;
        if (s.state === 'chase') anyCh = true;
        const d = Math.hypot(s.x - this.player.x, s.z - this.player.z);
        if (d < near) near = d;
        if (s.state !== 'flee' && s.state !== 'stunned' && s.kind !== 'architect_zero' && d < nearScareDist) {
          nearScareDist = d;
        }
      }
      const bStat = this.entities.getBossStatus();
      entRes = {
        nearestDistance: near,
        anyChasing: anyCh,
        newlyAlerted: false,
        alertedKind: null,
        hitPlayer: false,
        hitPlayerIds: [],
        damageEvents: [],
        flashlightFlicker: near < 14 ? Math.max(0, 1 - near / 14) : 0,
        flashlightScareEvents: [],
        nearbyScareableDist: nearScareDist,
        nearbyScareableKind: null,
        hasBoss: bStat.hasBoss,
        bossHp: bStat.hp,
        bossMaxHp: bStat.maxHp,
        bossDamaged: false,
        bossDefeated: bStat.defeated,
        audioCues: [],
      };
    }

    if (this.flashlightScareToastCd > 0) {
      this.flashlightScareToastCd = Math.max(0, this.flashlightScareToastCd - dt);
    }
    const localPlayerId = this.coop.isActive() ? this.coop.localId : 'local';
    for (const ev of entRes.flashlightScareEvents) {
      if (ev.playerId === localPlayerId) {
        this.runEntitiesScared += 1;
        if (this.flashlightScareToastCd <= 0) {
          this.flashlightScareToastCd = 4.2;
          this.scareableHintGrace = 0;
          const scareMsg =
            this.settings.language === 'sv'
              ? `FICKLAMPAN SKRÄMDE ${ev.entityName.toUpperCase()} — Den flyr!`
              : `FLASHLIGHT SCARED ${ev.entityName.toUpperCase()} — It's fleeing!`;
          this.callbacks.onNotification(scareMsg);
        }
      }
    }

    if (this.built.data.definition.id >= 0 && this.save.playMode === 'story') {
      const milestones = [
        { sec: 300, item: 'almondWater' as const, en: '5-MIN SURVIVOR! +1 Almond Water', sv: '5 MIN ÖVERLEVD! +1 Almond Water' },
        { sec: 600, item: 'batteries' as const, en: '10-MIN VETERAN! +1 Battery Cell', sv: '10 MIN VETERAN! +1 Batteri' },
        { sec: 900, item: 'medkits' as const, en: '15-MIN ARCHIVE LEGEND! +1 Medkit', sv: '15 MIN LEGEND! +1 Medkit' },
      ];
      for (const ms of milestones) {
        if (this.runElapsed >= ms.sec && !this.awardedTimeMilestones.has(ms.sec)) {
          this.awardedTimeMilestones.add(ms.sec);
          this.save.inventory[ms.item] += 1;
          this.sound.playCinematicEffect('objective_discovery');
          crazyGames.happytime();
          this.callbacks.onNotification(this.settings.language === 'sv' ? ms.sv : ms.en);
          this.callbacks.onSaveChanged();
        }
      }
    }

    for (const cue of entRes.audioCues) {
      if (cue.cue !== 'alert') {
        this.sound.playEntityCue(cue);
      }
    }

    this.acousticsTimer -= dt;
    if (this.acousticsTimer <= 0) {
      this.acousticsTimer = 0.36;
      const openDist = this.sampleRoomOpenness(this.player.x, this.player.z);
      const localCeil = this.built.data.sampleCeilHeight(this.player.x, this.player.z);
      this.sound.updateRoomAcoustics(openDist, localCeil - this.player.currentFloorY);
    }

    this.ambientEventTimer -= dt;
    if (this.ambientEventTimer <= 0) {
      const def = this.built.data.definition;
      const lvlId = def.id;
      const biome = def.biome;
      const acousticProf = getLevelAcousticProfile(lvlId, biome);
      this.ambientEventTimer = acousticProf.quiet ? 20 + Math.random() * 18 : 11 + Math.random() * 12;

      // Pick either a real 3D physical anchor (HVAC, leaky pipe, ballast) or a rear-corridor unconfirmed sound spot
      const anchors = (this.built.ambientSoundAnchors ?? []).filter(
        (a) => Math.hypot(a.x - this.player.x, a.z - this.player.z) <= 26,
      );
      if (anchors.length > 0 && Math.random() < 0.62) {
        const anchor = anchors[Math.floor(Math.random() * anchors.length)];
        this.sound.playPositionalAmbientDetail(
          anchor.kind,
          anchor.x,
          anchor.z,
          anchor.y,
          this.isPositionOccluded(anchor.x, anchor.z),
        );
      } else {
        // Synthesize positional cue behind or obliquely down an unseen adjacent hall (13-22m away)
        const rearBiasAngle = this.player.yaw + Math.PI + (Math.random() - 0.5) * Math.PI * 0.9;
        const dist = 13 + Math.random() * 9;
        const sx = this.player.x - Math.sin(rearBiasAngle) * dist;
        const sz = this.player.z - Math.cos(rearBiasAngle) * dist;
        const sy = this.player.currentFloorY + (Math.random() < 0.5 ? 2.4 : 0.4);
        const occluded = this.isPositionOccluded(sx, sz);

        const r = Math.random();
        if (r < 0.14 && lvlId >= 0 && lvlId !== 28) {
          const fxKind =
            acousticProf.foundationType === 'industrial_machinery' || biome === 'pipes'
              ? Math.random() < 0.55
                ? 'metallic_resonance'
                : 'distant_slam'
              : acousticProf.quiet
                ? 'dissonant_whisper'
                : 'sub_drone_swell';
          this.sound.playCinematicEffect(fxKind, sx, sz, sy, occluded);
        } else if (acousticProf.quiet) {
          if (r < 0.36) this.sound.playAtmosphericEvent('footstep', sx, sz, this.player.currentFloorY, occluded);
          else if (r < 0.68) this.sound.playPositionalAmbientDetail('unexplained_knock', sx, sz, sy, occluded);
          else {
            const pick = acousticProf.eventWeights[Math.floor(Math.random() * acousticProf.eventWeights.length)];
            this.sound.playPositionalAmbientDetail(pick, sx, sz, sy, occluded);
          }
        } else if (lvlId === 4 || lvlId === 21 || lvlId === 24 || lvlId === 27 || biome === 'crimson') {
          this.sound.playAtmosphericEvent(Math.random() < 0.5 ? 'alarm' : 'clang', sx, sz, sy, occluded);
        } else if (lvlId === 5 || lvlId === 12 || lvlId === 14 || lvlId === 19) {
          this.sound.playAtmosphericEvent(Math.random() < 0.58 ? 'chime' : 'footstep', sx, sz, sy, occluded);
        } else if (lvlId === 20 || lvlId === 23 || lvlId === 25 || lvlId === 26 || lvlId === 29 || lvlId === 30) {
          this.sound.playAtmosphericEvent(Math.random() < 0.65 ? 'tremor' : 'clang', sx, sz, sy, occluded);
        } else {
          const pick = acousticProf.eventWeights[Math.floor(Math.random() * acousticProf.eventWeights.length)];
          this.sound.playPositionalAmbientDetail(pick, sx, sz, sy, occluded);
        }
      }
    }

    if (this.built.data.definition.id === 25) {
      this.camera.position.y += Math.sin(elapsedSec * 1.1) * 0.035;
    }

    if (entRes.newlyAlerted) {
      const alertCue = entRes.audioCues.find((c) => c.cue === 'alert');
      if (alertCue) {
        this.sound.playEntityAlert(alertCue.kind, alertCue.x, alertCue.z, alertCue.occluded ?? false, alertCue.y);
      } else {
        this.sound.playEntityAlert(entRes.alertedKind ?? undefined);
      }
    }

    if (entRes.bossDamaged) {
      this.sound.playCinematicEffect('metallic_resonance');
      if (entRes.bossDefeated) {
        this.sound.playCinematicEffect('objective_discovery');
        this.callbacks.onNotification('The presence at the threshold has dissolved.');
        if (this.fusesCollected >= this.built.data.definition.requiredFuses) {
          this.unlockLevelExitVisuals();
        }
      } else {
        this.callbacks.onNotification(`The figure recoils from the beam (${entRes.bossHp}/${entRes.bossMaxHp}).`);
      }
    }

    // Level 30 dynamic atmospheric lighting reacting to player Z movement
    if (this.built.data.definition.id === 30 && this.scene.fog instanceof THREE.FogExp2) {
      const halfSpan = (this.built.data.gridSize * this.built.data.cellSize) / 2;
      const t = Math.max(0, Math.min(1, (this.player.z + halfSpan) / (halfSpan * 2)));
      const colA = this.tmpColorA.setHex(t < 0.5 ? 0xb4bac2 : 0x2b1812);
      const colB = this.tmpColorB.setHex(t < 0.5 ? 0x2b1812 : 0x160a1c);
      const lerpT = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      colA.lerp(colB, lerpT);
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.copy(colA);
      } else {
        this.scene.background = colA.clone();
      }
      this.scene.fog.color.copy(colA);
    }

    this.glitchBurst = Math.max(0, this.glitchBurst - dt * 2.8);
    this.nextGlitchTimer -= dt;
    if (this.nextGlitchTimer <= 0) {
      this.nextGlitchTimer = 14 + Math.random() * 16;
      this.glitchBurst = 0.65 + Math.random() * 0.35;
      this.sound.playStaticGlitch(0.45);
    }

    // Downed co-op bleedout check (triggers entity death jumpscare cleanly if unrevived)
    if (this.localDowned && !this.localDead && this.pendingDeathTimer <= 0 && this.downedBleedoutTimer > 0) {
      this.downedBleedoutTimer -= dt;
      if (this.downedBleedoutTimer <= 0) {
        const downProf = getEntityProfile(this.downedByKind);
        const bleedEvId = `bleedout-${Math.round(this.levelElapsed * 1000)}`;
        this.localDead = true;
        this.localDowned = false;
        this.downedBleedoutTimer = 0;
        this.pendingDeathTimer = downProf.combat.jumpscareDuration;
        this.pendingDeathLevelId = this.built.data.definition.id;
        this.pendingDeathKillerKind = this.downedByKind;
        this.coop.reportHealthChange(0, false, true, this.downedByKind);
        this.triggerDeathJumpscare(bleedEvId, this.downedByKind);
      }
    }

    const localKey = this.coop.isActive() ? this.coop.localId : 'local';
    const localWoundEv = entRes.damageEvents.find((ev) => ev.targetId === localKey);
    const localHit =
      this.save.playMode !== 'test' &&
      !this.localDowned &&
      !this.localDead &&
      (Boolean(localWoundEv) || (this.coop.isActive() ? entRes.hitPlayerIds.includes(this.coop.localId) : entRes.hitPlayer));

    if (localHit) {
      const evtKind = localWoundEv?.entityKind ?? 'filament_strider';
      const prof = getEntityProfile(evtKind);
      const evtId = localWoundEv?.damageEventId ?? `local-dmg-${Math.round(this.levelElapsed * 1000)}-${this.player.health}`;
      if (!this.handledDamageEvents.has(evtId)) {
        const dmgAmt = localWoundEv?.damageAmount ?? prof.combat.damage;
        const lethal = Boolean(localWoundEv?.lethalStrike ?? prof.combat.lethalStrike);

        this.player.applyEntityImpact({
          slowFactor: localWoundEv?.slowFactor ?? prof.combat.slowFactor,
          slowDuration: localWoundEv?.slowDuration ?? prof.combat.slowDuration,
          staminaDrain: localWoundEv?.staminaDrain ?? prof.combat.staminaDrain,
          sanityLoss: localWoundEv?.sanityLoss ?? prof.combat.sanityLoss,
          batteryDrain: localWoundEv?.batteryDrain ?? prof.combat.batteryDrain,
          knockbackForce: localWoundEv?.knockbackForce ?? prof.combat.knockbackForce,
          fromX: localWoundEv?.attackerX,
          fromZ: localWoundEv?.attackerZ,
        });

        this.player.health = lethal ? 0 : Math.max(0, this.player.health - dmgAmt);
        if (this.player.health <= 0) {
          const aliveTeammates = this.coop.isActive()
            ? this.coop.getConnectedPlayers().filter((pl) => pl.id !== this.coop.localId && !pl.downed && !pl.dead).length
            : 0;
          if (!lethal && aliveTeammates > 0) {
            this.handledDamageEvents.add(evtId);
            this.localDowned = true;
            this.downedBleedoutTimer = 18.0;
            this.downedByKind = evtKind;
            this.damageFlash = 0.92;
            this.glitchBurst = 0.72;
            this.sound.playDamageHit(prof.combat.threatTier);
            this.sound.playStaticGlitch(0.55);
            this.coop.reportHealthChange(0, true, false, evtKind);
            this.callbacks.onNotification(`CRITICAL (${prof.name}) — Wait for a teammate to stabilize you [E] or press [T] for Help!`);
          } else {
            this.localDead = true;
            this.localDowned = false;
            this.downedBleedoutTimer = 0;
            this.pendingDeathTimer = prof.combat.jumpscareDuration;
            this.pendingDeathLevelId = this.built.data.definition.id;
            this.pendingDeathKillerKind = evtKind;
            this.coop.reportHealthChange(0, false, true, evtKind);
            this.triggerDeathJumpscare(evtId, evtKind);
          }
        } else {
          this.handledDamageEvents.add(evtId);
          this.player.adrenalineTimer = 1.65;
          this.damageFlash = 0.85;
          this.glitchBurst = 0.58;
          this.sound.playDamageHit(prof.combat.threatTier);
          this.sound.playStaticGlitch(0.42);
          this.coop.reportHealthChange(this.player.health, false);
          this.callbacks.onNotification(`${prof.name} struck you! (${this.player.health}/${this.player.maxHealth} HP)`);
        }
      }
    }

    // Sanity update (no sanity death / drain in Test Mode)
    const darkPenalty = this.player.flashlightOn ? 0 : 1.1;
    const dangerPenalty = entRes.nearestDistance < 10 ? (10 - entRes.nearestDistance) * 0.45 : 0;
    const totalDrain =
      this.save.playMode === 'test'
        ? 0
        : (this.built.data.definition.sanityDrain + darkPenalty + dangerPenalty) *
          (this.save.difficulty === 'explorer' ? 0.35 : this.save.difficulty === 'nightmare' ? 1.35 : 1.0);
    this.player.sanity = Math.max(0, this.player.sanity - totalDrain * dt);

    const jsRes = this.faceJumpscare.update(dt);
    if (jsRes.active) {
      this.camera.rotation.x += jsRes.camPitchOffset;
      this.camera.rotation.y += jsRes.camYawOffset;
      this.camera.rotation.z += jsRes.camRollOffset;
      this.camera.fov = this.settings.fov + jsRes.fovOffset;
      this.camera.updateProjectionMatrix();
    }

    const sanityGlitch = Math.max(0, (55 - this.player.sanity) / 55);
    const proxGlitch = entRes.nearestDistance < 11 ? (11 - entRes.nearestDistance) / 11 : 0;
    const glitchIntensity = Math.min(1, Math.max(this.glitchBurst, proxGlitch * 0.82, sanityGlitch * 0.65, jsRes.vignetteStrength * 0.92));
    if (glitchIntensity > 0.16) {
      this.camera.rotation.z += Math.sin(elapsedSec * 2.1) * glitchIntensity * 0.004;
    }

    // Dynamic 4-layer psychological tension, smooth heartbeat pulse & acoustic swells
    this.sound.updateDynamicAtmosphere(dt, {
      nearEntityDist: entRes.nearestDistance,
      sawEntityDist: entRes.flashlightFlicker > 0.25 ? entRes.nearestDistance : 99,
      inChase: entRes.anyChasing,
      sanity: this.player.sanity,
      levelId: this.built.data.definition.id,
      flashlightOn: this.player.flashlightOn,
      isMoving: this.localSpeed > 0.35,
    });

    // Viewmodel arms/flashlight & beam update
    const flickerThreat = Math.max(entRes.flashlightFlicker, this.glitchBurst * 0.6);
    this.viewModel.update(dt, {
      moved: moveRes.moved,
      sprinting: this.player.isSprinting,
      crouching: this.player.isCrouching,
      exhausted: this.player.isExhausted,
      yawDelta: this.player.lastYawDelta,
      pitchDelta: this.player.lastPitchDelta,
      strafeInput: this.player.lastStrafeInput,
      forwardInput: this.player.lastForwardInput,
      flashlightOn: this.player.flashlightOn,
      flickerThreat,
      battery: this.player.battery,
      bobPhase: this.player.currentBobPhase,
      elapsedSec,
    });

    this.updateFlashlightTransform(this.player.flashlightOn ? 1.0 : 0, flickerThreat);

    this.totalMovedOnLevel += this.localSpeed * dt;
    const consoles = this.built.data.coopConsoles ?? [];
    let activeConsoles = 0;
    for (let i = 0; i < consoles.length; i++) {
      if (consoles[i].activated) activeConsoles += 1;
    }
    const consolesReady = this.coop.isActive() ? this.coop.areConsolesUnlocked() : consoles.length === 0 || activeConsoles > 0;
    const valvePending = Boolean(this.built.data.pumpValve && !this.built.data.pumpValve.activated);
    const fusesPending = this.fusesCollected < this.built.data.definition.requiredFuses;

    const binds = this.settings.keybinds ?? DEFAULT_KEYBINDS;
    const keyInteract = formatKeyCodeLabel(binds.interact);
    const keyFlash = formatKeyCodeLabel(binds.flashlight);
    const keySprint = formatKeyCodeLabel(binds.sprint);
    const keyPing = formatKeyCodeLabel(binds.ping);
    const keyEmf = formatKeyCodeLabel(binds.emf);
    const keyMap = formatKeyCodeLabel(binds.minimap);

    if (
      !this.stuckHintShown &&
      this.save.playMode !== 'test' &&
      this.built.data.definition.id >= 0 &&
      this.activePlayElapsed >= 55 &&
      (fusesPending || valvePending || !consolesReady)
    ) {
      this.stuckHintShown = true;
      this.callbacks.onNotification(`Hint: Press [${keyEmf}] for EMF Signal Bearing or [${keyMap}] to check explored corridors.`);
    }

    let onboardingHint: string | null = null;
    if (
      (this.built.data.definition.id === 0 || this.built.data.definition.id === -1) &&
      this.activePlayElapsed < 20 &&
      this.totalMovedOnLevel < 4.5
    ) {
      const moveKeys = `${formatKeyCodeLabel(binds.moveForward)}/${formatKeyCodeLabel(binds.moveLeft)}/${formatKeyCodeLabel(binds.moveBackward)}/${formatKeyCodeLabel(binds.moveRight)}`;
      onboardingHint =
        this.coop.isActive() && !crazyGames.isChatDisabled()
          ? `[${moveKeys}] Move · [${keyFlash} / RMB] Flashlight (Scare ≤2.5m) · [${keyInteract}] Interact · [${keyPing}] Ping`
          : `[${moveKeys}] Move · [${keySprint}] Sprint · [${keyFlash} / RMB] Flashlight (Scare ≤2.5m) · [${keyInteract}] Interact`;
    }

    let tacticalTip: string | null = null;
    if (this.built.data.definition.id >= 0 && entRes.nearbyScareableDist <= 9.0) {
      this.scareableHintGrace = 2.0;
      if (!this.flashlightScareTipShown && this.flashlightScareToastCd <= 0) {
        this.flashlightScareTipShown = true;
        const touchDevice = this.deviceProfile.isTouchFormFactor;
        const flashLabel = touchDevice ? 'LIGHT' : `${keyFlash} / RMB`;
        this.callbacks.onNotification(
          this.settings.language === 'sv'
            ? `TIPS: Lys med ficklampan [${flashLabel}] i varelsens ansikte (≤2,5m) för att skrämma iväg den!`
            : `TIP: Shine Flashlight [${flashLabel}] in an Entity's face (≤2.5m) to scare it away!`,
        );
      }
    } else if (this.scareableHintGrace > 0) {
      this.scareableHintGrace = Math.max(0, this.scareableHintGrace - dt);
    }

    if (this.built.data.definition.id >= 0 && this.scareableHintGrace > 0 && this.flashlightScareToastCd <= 0) {
      const isSv = this.settings.language === 'sv';
      if (!this.player.flashlightOn && this.player.battery > 1) {
        tacticalTip = isSv
          ? `VARELSE NÄRA — Tänd ficklampan [${keyFlash} / RMB] & lys i ansiktet (≤2,5m) för att skrämma den!`
          : `ENTITY NEARBY — Turn ON Flashlight [${keyFlash} / RMB] & shine in its face (≤2.5m) to scare it!`;
      } else {
        tacticalTip = isSv
          ? 'SIKTA FICKLAMPAN MOT VARELSENS ANSIKTE (≤2,5m) FÖR ATT SKRÄMMA IVÄG DEN!'
          : 'SHINE FLASHLIGHT IN ENTITY FACE (≤2.5m) TO SCARE IT AWAY!';
      }
    } else if (
      this.built.data.definition.id === 0 &&
      this.save.playMode !== 'test' &&
      this.activePlayElapsed >= 0.3 &&
      this.activePlayElapsed < 18.0 &&
      this.totalMovedOnLevel < 12.0 &&
      !this.flashlightScareTipShown
    ) {
      tacticalTip =
        this.settings.language === 'sv'
          ? `TIPS: Lys med ficklampan [${keyFlash} / RMB] i en varelses ansikte (≤2,5m) för att skrämma iväg den!`
          : `TIP: Shine Flashlight [${keyFlash} / RMB] in an entity's face (≤2.5m) to scare it away!`;
    }

    const promptText = this.tryInteract(false);

    // EMF calculations
    const ex = this.built.data.exitPos.x - this.player.x;
    const ez = this.built.data.exitPos.z - this.player.z;
    const exitDistance = Math.hypot(ex, ez);
    const angleToExit = Math.atan2(-ex, -ez);
    let relAngle = angleToExit - this.player.yaw;
    while (relAngle > Math.PI) relAngle -= Math.PI * 2;
    while (relAngle < -Math.PI) relAngle += Math.PI * 2;

    const emfDanger = entRes.nearestDistance < 11;
    const emfValue = emfDanger
      ? Math.max(0.25, 1 - entRes.nearestDistance / 11)
      : Math.max(0.08, 1 - exitDistance / (this.built.data.gridSize * this.built.data.cellSize * 0.9));

    if (this.settings.showEmf) {
      this.sound.playEmfPing(emfValue, emfDanger);
    }

    if (this.settings.showMinimap && this.minimapCanvas) {
      this.minimapTimer += dt;
      if (this.minimapTimer >= 0.10) {
        this.minimapTimer = 0;
        this.drawMinimap(this.minimapCanvas);
      }
    }

    let targetHint: HudSnapshot['targetHint'] = null;
    if (this.built.data.definition.id >= 0) {
      const isSv = this.settings.language === 'sv';
      const relBearing = (tx: number, tz: number) => {
        const a = Math.atan2(-(tx - this.player.x), -(tz - this.player.z));
        let rel = a - this.player.yaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        return rel;
      };
      if (fusesPending) {
        let bestDist = Infinity;
        let bestX = this.built.data.exitPos.x;
        let bestZ = this.built.data.exitPos.z;
        for (const p of this.built.data.pickups) {
          if (p.collected || p.kind !== 'fuse') continue;
          const d = Math.hypot(p.x - this.player.x, p.z - this.player.z);
          if (d < bestDist) {
            bestDist = d;
            bestX = p.x;
            bestZ = p.z;
          }
        }
        if (bestDist < Infinity) {
          targetHint = {
            kind: 'breaker',
            label: isSv ? 'NÄSTA BREAKER / NYCKEL' : 'NEXT BREAKER / KEY',
            distance: bestDist,
            angleRad: relBearing(bestX, bestZ),
          };
        }
      } else if (valvePending && this.built.data.pumpValve) {
        const pv = this.built.data.pumpValve;
        targetHint = {
          kind: 'drainer',
          label: isSv ? 'DRAINER / VATTENVENTIL' : 'DRAINER / VALVE',
          distance: Math.hypot(pv.x - this.player.x, pv.z - this.player.z),
          angleRad: relBearing(pv.x, pv.z),
        };
      } else if (!consolesReady) {
        let bestDist = Infinity;
        let bestX = this.built.data.exitPos.x;
        let bestZ = this.built.data.exitPos.z;
        for (const cc of consoles) {
          if (cc.activated) continue;
          const d = Math.hypot(cc.x - this.player.x, cc.z - this.player.z);
          if (d < bestDist) {
            bestDist = d;
            bestX = cc.x;
            bestZ = cc.z;
          }
        }
        if (bestDist < Infinity) {
          targetHint = {
            kind: 'console',
            label: isSv ? 'SYNK-KONSOL' : 'SYNC CONSOLE',
            distance: bestDist,
            angleRad: relBearing(bestX, bestZ),
          };
        }
      } else if (entRes.hasBoss && !entRes.bossDefeated) {
        targetHint = {
          kind: 'boss',
          label: isSv ? 'BLÄNDA ARCHITECT' : 'FLASH THE ARCHITECT',
          distance: exitDistance,
          angleRad: relAngle,
        };
      } else {
        targetHint = {
          kind: 'exit',
          label: isSv ? 'GRÖN EXIT ÖPPEN!' : 'GREEN EXIT OPEN!',
          distance: exitDistance,
          angleRad: relAngle,
        };
      }
    }

    this.callbacks.onHudUpdate({
      level: this.built.data.definition,
      playMode: this.save.playMode,
      health: this.player.health,
      maxHealth: this.player.maxHealth,
      stamina: this.player.stamina,
      staminaExhausted: this.player.isExhausted,
      sanity: this.player.sanity,
      battery: this.player.battery,
      flashlightOn: this.player.flashlightOn,
      isCrouching: this.player.isCrouching,
      isHiding: this.player.isHiding,
      fusesCollected: this.fusesCollected,
      fusesRequired: this.built.data.definition.requiredFuses,
      valveRequired: Boolean(this.built.data.pumpValve),
      valveActivated: Boolean(this.built.data.pumpValve?.activated),
      inventory: { ...this.save.inventory },
      emfValue,
      emfDanger,
      exitAngleRad: relAngle,
      exitDistance,
      promptText,
      damageFlash: this.damageFlash,
      sanityGlitch,
      glitchIntensity,
      elapsedSeconds: this.levelElapsed,
      hasBoss: entRes.hasBoss,
      bossHp: entRes.bossHp,
      bossMaxHp: entRes.bossMaxHp,
      relicsCollected: this.save.collectedRelics.length,
      relicsTotal: 5,
      cutscene: { active: false, progress: 1, phase: 'ground_recovery', filmFlashAlpha: 0, glitchPulse: 0, blurFactor: 0, variant: 'ny_city', fallFactor: 0, landingBrace: 0, velocityFrac: 0, stratumIndex: 6 },
      prologueStage: null,
      cutsceneBlurPx: 0,
      coopPlayers: this.coop.isActive() ? this.coop.getConnectedPlayers() : undefined,
      coopRoomCode: this.coop.isActive() ? this.coop.getRoomCode() : undefined,
      coopConsolesTotal: consoles.length,
      coopConsolesActive: activeConsoles,
      coopConsolesUnlocked: consolesReady,
      localDowned: this.localDowned,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      onboardingHint,
      tacticalTip,
      targetHint,
      runStats: this.getRunProgress(),
    });

    if (this.pendingFallTutorial && this.mode === 'playing') {
      this.pendingFallTutorial = false;
      this.setWalkthroughPaused(true);
      this.callbacks.onHudWalkthroughStart?.();
    }
  }

  private updateFlashlightTransform(onFactor: number, flickerThreat: number): void {
    const forward = this.tmpVecA.set(0, 0, -1).applyEuler(this.camera.rotation);
    const right = this.tmpVecB.set(1, 0, 0).applyEuler(this.camera.rotation);
    const up = this.tmpVecC.set(0, 1, 0).applyEuler(this.camera.rotation);

    if (this.viewModel.root.visible) {
      this.camera.updateMatrixWorld(true);
      const beamPos = this.tmpVecD;
      const beamDir = this.tmpVecE;
      this.viewModel.getBeamWorldPose(beamPos, beamDir);
      this.flashlight.position.copy(beamPos);
      // Blend toward camera center look axis so aiming remains crisp while casting natural hand-held shadows
      const aimDir = beamDir.lerp(forward, 0.42).normalize();
      this.flashlightTarget.position.copy(beamPos).addScaledVector(aimDir, 10);
    } else {
      // Slight right-hand grip offset reveals realistic oblique 3D shadows across furniture, ribs & doorways
      this.flashlight.position
        .copy(this.camera.position)
        .addScaledVector(right, 0.13)
        .addScaledVector(up, -0.10)
        .addScaledVector(forward, 0.06);
      this.flashlightTarget.position.copy(this.camera.position).addScaledVector(forward, 10);
    }
    this.flashlightTarget.updateMatrixWorld();

    if (onFactor <= 0) {
      this.flashlight.intensity = 0;
      this.flashlight.visible = false;
      return;
    }
    this.flashlight.visible = true;
    const lowBatFlicker =
      this.player.battery < 18 && Math.random() < 0.14 ? 0.25 : 1.0;
    const threatFlicker =
      flickerThreat > 0.1 && Math.random() < flickerThreat * 0.45
        ? 0.15 + Math.random() * 0.5
        : 1.0;
    this.flashlight.intensity = 3.6 * lowBatFlicker * threatFlicker;
  }

  private syncRemoteAvatarsAndDoors(dt: number, elapsedSec: number): void {
    if (!this.built) return;
    this.animateSharedDoors(dt);

    const remotes = this.coop.getRemoteRenderStates();
    this.tmpActiveIds.clear();
    for (let i = 0; i < remotes.length; i++) {
      this.tmpActiveIds.add(remotes[i].state.id);
    }

    this.tmpStaleIds.length = 0;
    for (const id of this.remoteAvatars.keys()) {
      if (!this.tmpActiveIds.has(id)) {
        this.tmpStaleIds.push(id);
      }
    }
    for (let i = 0; i < this.tmpStaleIds.length; i++) {
      const id = this.tmpStaleIds[i];
      const rig = this.remoteAvatars.get(id);
      if (rig) {
        this.scene.remove(rig.root);
        disposeHazmatAvatar(rig);
      }
      this.remoteAvatars.delete(id);
    }

    for (const rem of remotes) {
      const s = rem.state;
      let rig = this.remoteAvatars.get(s.id);
      if (!rig) {
        rig = createHazmatAvatar(s.suitColor);
        this.scene.add(rig.root);
        this.remoteAvatars.set(s.id, rig);
      } else if (rig.suitColor !== s.suitColor) {
        applySuitColor(rig, s.suitColor);
      }
      rig.root.position.set(rem.renderX, rem.renderY, rem.renderZ);
      rig.root.rotation.y = rem.renderYaw + Math.PI;
      const cameraDist = this.camera.position.distanceTo(rig.root.position);
      animateHazmatAvatar(
        rig,
        dt,
        s.anim,
        rem.renderSpeed,
        rem.renderPitch,
        rem.turnDeltaYaw,
        s.flashlightOn,
        elapsedSec,
        {
          velX: rem.renderVelX,
          velZ: rem.renderVelZ,
          facingYaw: rem.renderYaw,
          accelX: rem.renderAccelX,
          accelZ: rem.renderAccelZ,
          animSeed: s.animSeed,
          cameraDist,
        },
      );
    }
  }

  private animateSharedDoors(dt: number): void {
    if (!this.built?.data.sharedDoors) return;
    for (const door of this.built.data.sharedDoors) {
      const pivot = this.built.root.getObjectByName(`sharedDoor_${door.id}`);
      if (pivot) {
        const targetRot = door.open ? 1.48 : 0;
        pivot.rotation.y += (targetRot - pivot.rotation.y) * Math.min(1, dt * 8.5);
      }
    }
  }

  private unlockLevelExitVisuals(): void {
    if (!this.built) return;
    this.built.exitLight.color.setHex(0x6fb88a);
    this.built.exitBeaconMat.color.setHex(0x4d8263);
    this.built.exitBeaconMat.emissive.setHex(0x1f3a2a);
    const portal = this.built.root.getObjectByName('exitPortalPlane') as THREE.Mesh | undefined;
    if (portal && portal.material instanceof THREE.MeshStandardMaterial) {
      portal.material.color.setHex(0x28382f);
      portal.material.emissive.setHex(0x14261c);
    }
  }

  private tryInteract(manualPress: boolean): string | null {
    if (!this.built) return null;
    const def = this.built.data.definition;
    const pY = this.player.currentFloorY;
    const binds = this.settings.keybinds ?? DEFAULT_KEYBINDS;
    const kUse = formatKeyCodeLabel(binds.interact);
    const kPing = formatKeyCodeLabel(binds.ping);
    const kFlash = formatKeyCodeLabel(binds.flashlight);

    // Oakridge Residence Return Home free exploration (`id === -2`)
    if (this.prologue) {
      return null;
    }

    if (this.localDowned) {
      return `DOWNED — Waiting for teammate rescue [${kPing} to ping]`;
    }

    // Revive downed teammate nearby
    if (this.coop.isActive()) {
      for (const rem of this.coop.getRemoteRenderStates()) {
        if (!rem.state.downed) continue;
        const d = Math.hypot(rem.renderX - this.player.x, rem.renderZ - this.player.z);
        if (d < 2.4 && Math.abs(pY - rem.renderY) < 2.2) {
          if (manualPress) {
            this.coop.requestReviveTeammate(rem.state.id);
            this.sound.playObjectInteraction('revive_stabilize');
            this.callbacks.onNotification(`Stabilized ${rem.state.name}!`);
            return null;
          }
          return `[${kUse}] Stabilize & Revive ${rem.state.name}`;
        }
      }
    }

    // Secret Zone discovery
    for (const sz of this.built.data.secretZones) {
      const dY = Math.abs(pY - (sz.y ?? pY));
      if (!sz.found && Math.hypot(sz.x - this.player.x, sz.z - this.player.z) < 2.4 && dY < 2.2) {
        sz.found = true;
        this.runSecretsFound += 1;
        this.sound.playCinematicEffect('objective_discovery');
        if (this.runSecretsFound % 2 === 1) {
          this.save.inventory.almondWater += 1;
          this.callbacks.onNotification(`SECRET DISCOVERED: ${sz.label}! (+1 Almond Water)`);
        } else {
          this.save.inventory.batteries += 1;
          this.callbacks.onNotification(`SECRET DISCOVERED: ${sz.label}! (+1 Battery Cell)`);
        }
        this.callbacks.onSaveChanged();
      }
    }

    // Shared Interactive Hinged Facility Doors
    if (this.built.data.sharedDoors) {
      for (const sd of this.built.data.sharedDoors) {
        const dd = Math.hypot(sd.x - this.player.x, sd.z - this.player.z);
        if (dd < 2.25 && Math.abs(pY - sd.y) < 2.2) {
          if (manualPress) {
            if (this.coop.isActive()) {
              this.coop.requestDoorToggle(sd.id);
            } else {
              sd.open = !sd.open;
              const doorMat = getLevelAcousticProfile(def.id, def.biome).doorMaterial;
              this.sound.playDoorInteraction(doorMat, sd.open ? 'open' : 'close', sd.x, sd.z, sd.y);
              this.entities.notifyNoiseEvent(sd.x, sd.z, 22);
              this.callbacks.onSaveChanged();
            }
            return null;
          }
          return `[${kUse}] ${sd.open ? 'Close' : 'Open'} Security Door`;
        }
      }
    }

    // Cooperative Twin-Sync Consoles (solo auto-overrides on 1 console; 2–4P syncs across consoles!)
    if (this.built.data.coopConsoles && this.built.data.coopConsoles.length > 0) {
      const consolesDone = this.coop.isActive()
        ? this.coop.areConsolesUnlocked()
        : this.built.data.coopConsoles.some((c) => c.activated);
      if (!consolesDone) {
        for (const cc of this.built.data.coopConsoles) {
          if (cc.activated) continue;
          const cd = Math.hypot(cc.x - this.player.x, cc.z - this.player.z);
          if (cd < 2.3 && Math.abs(pY - cc.y) < 2.2) {
            if (manualPress) {
              if (this.coop.isActive()) {
                this.coop.requestConsolePress(cc.id);
                this.sound.playObjectInteraction('console_button', cc.x, cc.z, cc.y);
              } else {
                cc.activated = true;
                for (const other of this.built.data.coopConsoles) other.activated = true;
                const led = this.built.root.getObjectByName(`coopConsoleLed_${cc.id}`) as THREE.Mesh | undefined;
                if (led && led.material instanceof THREE.MeshBasicMaterial) led.material.color.setHex(0x34d399);
                this.sound.playObjectInteraction('console_button', cc.x, cc.z, cc.y);
                this.entities.notifyNoiseEvent(cc.x, cc.z, 24);
                this.callbacks.onNotification('Sync Console activated!');
                if (this.fusesCollected >= def.requiredFuses) {
                  this.unlockLevelExitVisuals();
                  this.sound.playCinematicEffect('objective_discovery');
                }
                this.callbacks.onSaveChanged();
              }
              return null;
            }
            return `[${kUse}] Activate ${cc.label}`;
          }
        }
      }
    }

    // Pump Valve / Lab Power / Temple Mechanism interaction
    const valve = this.built.data.pumpValve;
    if (valve && !valve.activated) {
      const vd = Math.hypot(valve.x - this.player.x, valve.z - this.player.z);
      if (vd < 2.4 && Math.abs(pY - (valve.y ?? pY)) < 2.2) {
        if (manualPress) {
          if (this.coop.isActive()) {
            this.coop.requestValveActivate();
            return null;
          }
          valve.activated = true;
          this.sound.playObjectInteraction('valve_wheel', valve.x, valve.z, valve.y);
          this.entities.notifyNoiseEvent(valve.x, valve.z, 28);
          if (this.built.waterMesh) {
            this.built.waterMesh.position.y = -2.4;
          }
          this.built.data.definition.palette.waterLevel = 0;
          const vObj = this.built.root.getObjectByName('pumpValveObj');
          if (vObj) vObj.rotation.y += Math.PI * 0.5;
          const actMsg =
            def.id === 27
              ? 'MAIN POWER RESTORED! Laboratory lockdown seals lifted.'
              : def.id === 26
                ? 'TEMPLE MECHANISM TRIGGERED! Ancient water channels drained.'
                : 'PUMP SYSTEM ACTIVATED! Water drained from tunnels.';
          this.callbacks.onNotification(actMsg);
          this.callbacks.onSaveChanged();
          return null;
        }
        return def.id === 27
          ? `[${kUse}] Restore Main Lab Backup Power`
          : def.id === 26
            ? `[${kUse}] Activate Ancient Temple Mechanism`
            : `[${kUse}] Activate Drainage Pump Valve`;
      }
    }

    // Warp Doors
    for (const wd of this.built.data.warpDoors) {
      if (Math.hypot(wd.fromX - this.player.x, wd.fromZ - this.player.z) < 2.1 && Math.abs(pY - (wd.fromY ?? pY)) < 2.2) {
        if (manualPress) {
          this.player.x = wd.toX;
          this.player.z = wd.toZ;
          this.player.snapGroundHeight(wd.toY ?? this.built.data.sampleFloorHeight(wd.toX, wd.toZ));
          this.sound.playNoclipExit();
          this.callbacks.onNotification(wd.label);
          return null;
        }
        return `[${kUse}] Open Door (${wd.label})`;
      }
    }

    // Check pickups (routed through Host when Co-op active to prevent duplicated pickups!)
    let nearestPrompt: string | null = null;
    for (const p of this.built.data.pickups) {
      if (p.collected) continue;
      if (Math.abs(p.y - pY) > 2.4) continue;
      const d = Math.hypot(p.x - this.player.x, p.z - this.player.z);
      if (d < 1.35 || (manualPress && d < 2.45)) {
        this.collectPickup(p);
      } else if (d < 2.55) {
        nearestPrompt = `[${kUse}] ${p.label ? p.label : 'Pick up ' + this.formatPickupName(p.kind)}`;
      }
    }

    // Check Exit Threshold (Test Mode skips mandatory tasks/boss checks)
    const exitDist = Math.hypot(
      this.built.data.exitPos.x - this.player.x,
      this.built.data.exitPos.z - this.player.z,
    );
    const exitDY = Math.abs((this.built.data.exitPos.y ?? pY) - pY);
    const bossStatus = this.entities.getBossStatus();
    const isTestMode = this.save.playMode === 'test';
    const consolesReady = this.coop.isActive()
      ? this.coop.areConsolesUnlocked()
      : !(this.built.data.coopConsoles?.length) || this.built.data.coopConsoles.some((c) => c.activated);
    const unlocked =
      isTestMode ||
      (this.fusesCollected >= def.requiredFuses && consolesReady && (!bossStatus.hasBoss || bossStatus.defeated));

    if (exitDist < 2.45 && exitDY < 2.4) {
      if (!unlocked) {
        if (this.fusesCollected < def.requiredFuses) {
          const left = def.requiredFuses - this.fusesCollected;
          return `EXIT LOCKED — Need ${left} more Key/Relic(s)`;
        }
        if (!consolesReady) {
          return 'EXIT LOCKED — Synchronize Twin Security Consoles!';
        }
        return `LAST DOOR SEALED — Shine Flashlight [${kFlash}] on The Architect to banish it!`;
      }
      if (exitDist < 1.25 || manualPress) {
        if (this.coop.isActive() && !this.coop.isHost()) {
          if (manualPress) {
            this.coop.requestGroupExit();
            this.callbacks.onNotification('Signaling squad Host to enter Exit Threshold!');
          }
          return `[${kUse}] Signal Host to Exit Level Together`;
        }
        this.sound.playNoclipExit();
        this.setMode('transition');
        if (def.id >= 0 && this.save.playMode === 'story') {
          this.floorStreak += 1;
          const bonusParts: string[] = [];
          if (this.player.health < this.player.maxHealth) {
            this.player.health = Math.min(this.player.maxHealth, this.player.health + 1);
            bonusParts.push('+1 HP');
          }
          if (this.floorStreak % 3 === 0) {
            this.save.inventory.medkits += 1;
            bonusParts.push('+1 Medkit');
          } else if (this.save.inventory.almondWater < 2) {
            this.save.inventory.almondWater += 1;
            bonusParts.push('+1 Almond Water');
          } else if (this.save.inventory.batteries < 2) {
            this.save.inventory.batteries += 1;
            bonusParts.push('+1 Battery');
          }
          this.lastFloorRewardMsg = bonusParts.join(' · ');
          if (def.id === 0 || (def.id > 0 && def.id % 3 === 0)) {
            crazyGames.happytime();
          }
        }
        if (this.coop.isActive() && this.coop.isHost() && def.id >= 0) {
          const destId = def.id >= 30 ? -4 : def.id + 1;
          this.coop.setPendingTransition({
            completedLevelId: def.id,
            destinationLevelId: destId,
            elapsed: this.levelElapsed,
          });
        }
        this.callbacks.onLevelComplete(def.id, this.levelElapsed);
        return null;
      }
      return def.id === 30 ? `[${kUse}] Step Into The Last Door` : `[${kUse}] Enter Green EXIT Door`;
    }

    if (this.player.isHiding && !nearestPrompt) {
      return 'HIDING IN ALCOVE — Entities cannot see you';
    }

    return nearestPrompt;
  }

  private formatPickupName(kind: PickupEntity['kind']): string {
    switch (kind) {
      case 'almond_water':
        return 'Almond Water';
      case 'battery':
        return 'Battery Cell';
      case 'medkit':
        return 'Medkit';
      case 'fuse':
        return 'Breaker / Key';
      case 'relic':
        return 'Hidden Anomaly Relic';
      case 'lore_note':
        return 'Document';
    }
  }

  private collectPickup(p: PickupEntity): void {
    if (!this.built || p.collected) return;
    if (this.coop.isActive()) {
      this.coop.requestPickup(p);
      return;
    }
    p.collected = true;
    const obj = this.built.root.getObjectByName(`pickup_${p.id}`);
    if (obj) obj.visible = false;
    this.applyLocalPickupReward(p, true);
  }

  private applyLocalPickupReward(p: PickupEntity, countLocalFuse = false): void {
    if (!this.built) return;
    const binds = this.settings.keybinds ?? DEFAULT_KEYBINDS;
    if (p.kind === 'almond_water') {
      this.save.inventory.almondWater += 1;
      this.sound.playPickup('item');
      this.callbacks.onNotification(`+1 Almond Water ([${formatKeyCodeLabel(binds.almondWater)}] to drink)`);
    } else if (p.kind === 'battery') {
      this.save.inventory.batteries += 1;
      this.player.rechargeBattery(30, false);
      this.sound.playPickup('item');
      this.callbacks.onNotification('+1 Battery Cell (+30% charge)');
    } else if (p.kind === 'medkit') {
      this.save.inventory.medkits += 1;
      this.sound.playPickup('item');
      this.callbacks.onNotification(`+1 Medkit ([${formatKeyCodeLabel(binds.medkit)}] to heal)`);
    } else if (p.kind === 'relic') {
      const key = p.label ?? `Relic Level ${this.built.data.definition.id}`;
      if (!this.save.collectedRelics.includes(key)) {
        this.save.collectedRelics.push(key);
      }
      this.sound.playNoclipExit();
      this.callbacks.onNotification(
        `${key} FOUND! (${this.save.collectedRelics.length}/5 Hidden Relics for Secret Ending)`,
      );
    } else if (p.kind === 'fuse') {
      if (countLocalFuse) {
        this.fusesCollected += 1;
      }
      this.sound.playPickup('fuse');
      this.entities.notifyNoiseEvent(p.x, p.z, 26);
      const req = this.built.data.definition.requiredFuses;
      const lbl = p.label ?? 'Objective';
      const bossStatus = this.entities.getBossStatus();
      if (this.fusesCollected >= req && (!bossStatus.hasBoss || bossStatus.defeated)) {
        this.unlockLevelExitVisuals();
        this.callbacks.onNotification(
          this.settings.language === 'sv'
            ? 'GRÖN EXIT ÖPPEN! Följ målpilen mot utgången!'
            : 'GREEN EXIT UNLOCKED! Follow the Green Arrow to escape!',
        );
      } else if (this.fusesCollected >= req && bossStatus.hasBoss && !bossStatus.defeated) {
        this.callbacks.onNotification(
          `${lbl} (${this.fusesCollected}/${req}) — Now banish The Architect with your Flashlight [${formatKeyCodeLabel(binds.flashlight)}]!`,
        );
      } else {
        this.callbacks.onNotification(`${lbl} (${this.fusesCollected}/${req})`);
      }
    } else if (p.kind === 'lore_note') {
      this.sound.playPickup('note');
      const def = this.built.data.definition;
      if (!this.save.discoveredNotes.includes(def.id)) {
        this.save.discoveredNotes.push(def.id);
      }
      this.callbacks.onLoreCollected(p.noteTitle ?? def.loreNoteTitle, p.noteText ?? def.loreNoteText, def.id);
    }

    this.callbacks.onSaveChanged();
  }

  private markExplored(wx: number, wz: number): void {
    if (!this.built || !this.exploredGrid) return;
    const n = this.built.data.gridSize;
    const cs = this.built.data.cellSize;
    const half = (n * cs) / 2;
    const gx = Math.floor((wx + half) / cs);
    const gz = Math.floor((wz + half) / cs);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const cx = gx + dx;
        const cz = gz + dz;
        if (cx >= 0 && cx < n && cz >= 0 && cz < n) {
          this.exploredGrid[cz * n + cx] = 1;
        }
      }
    }
  }

  private drawMinimap(canvas: HTMLCanvasElement): void {
    if (!this.built || !this.exploredGrid) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const n = this.built.data.gridSize;
    const cs = this.built.data.cellSize;
    const half = (n * cs) / 2;
    const tilePx = w / n;

    ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
    ctx.fillRect(0, 0, w, h);

    for (let gz = 0; gz < n; gz++) {
      for (let gx = 0; gx < n; gx++) {
        if (!this.exploredGrid[gz * n + gx]) continue;
        const t = this.built.data.grid[gz][gx];
        if (t === 1) {
          ctx.fillStyle = '#3e4652';
        } else if (t === 2) {
          ctx.fillStyle = '#6b5c42';
        } else if (t === 3) {
          ctx.fillStyle = '#1b5f73';
        } else {
          ctx.fillStyle = '#181e26';
        }
        ctx.fillRect(gx * tilePx, gz * tilePx, Math.ceil(tilePx), Math.ceil(tilePx));
      }
    }

    // Draw uncollected fuses
    for (const p of this.built.data.pickups) {
      if (p.collected || p.kind !== 'fuse') continue;
      const fx = ((p.x + half) / (n * cs)) * w;
      const fz = ((p.z + half) / (n * cs)) * h;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(fx, fz, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw unactivated Drainer Pump Valve
    const pv = this.built.data.pumpValve;
    if (pv && !pv.activated) {
      const vx = ((pv.x + half) / (n * cs)) * w;
      const vz = ((pv.z + half) / (n * cs)) * h;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(vx - 3, vz - 3, 6, 6);
    }

    // Draw unactivated Co-op Consoles
    for (const cc of this.built.data.coopConsoles ?? []) {
      if (cc.activated) continue;
      const cx = ((cc.x + half) / (n * cs)) * w;
      const cz = ((cc.z + half) / (n * cs)) * h;
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(cx, cz, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Exit beacon
    const ex = ((this.built.data.exitPos.x + half) / (n * cs)) * w;
    const ez = ((this.built.data.exitPos.z + half) / (n * cs)) * h;
    ctx.fillStyle = this.fusesCollected >= this.built.data.definition.requiredFuses ? '#34d399' : '#f97316';
    ctx.beginPath();
    ctx.arc(ex, ez, 4, 0, Math.PI * 2);
    ctx.fill();

    // Draw connected Co-op Teammates with suit colors
    if (this.coop.isActive()) {
      for (const rem of this.coop.getRemoteRenderStates()) {
        const rx = ((rem.renderX + half) / (n * cs)) * w;
        const rz = ((rem.renderZ + half) / (n * cs)) * h;
        ctx.fillStyle = SUIT_CATALOG[rem.state.suitColor]?.cssHex ?? '#60a5fa';
        ctx.beginPath();
        ctx.arc(rx, rz, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw Local Player arrow
    const px = ((this.player.x + half) / (n * cs)) * w;
    const pz = ((this.player.z + half) / (n * cs)) * h;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-this.player.yaw);
    ctx.fillStyle = SUIT_CATALOG[this.save.suitColor ?? 'yellow']?.cssHex ?? '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3.5, 4);
    ctx.lineTo(-3.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.cleanupPlatformListener?.();
    this.cleanupInput?.();
    this.coop.leaveRoom(true);
    this.coopTransport?.close();
    this.disposeCurrentLevel();
    clearBiomeMaterialCache();
    this.sound.stopAmbience();
    this.envRenderTarget?.dispose();
    this.bloomPass?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
