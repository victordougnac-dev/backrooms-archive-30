import { crazyGames } from '../crazygames.ts';
import { getEntityProfile } from '../entities/EntityProfiles.ts';
import { detectDeviceFormFactor } from '../game/DeviceProfile.ts';
import type { GameEngine, HudSnapshot } from '../game/GameEngine.ts';
import { HazmatShowcaseController } from '../game/HazmatShowcase.ts';
import { formatQuestSteps, formatQuestText, getUiStrings } from '../i18n.ts';
import { renderWalkthroughVisualSvg } from './WalkthroughArt.ts';
import { buildWalkthroughSteps, type WalkthroughStepSpec } from './WalkthroughSteps.ts';
import { LEVELS_DATA, getLevelDefinition } from '../levels/levelsData.ts';
import { isValidPartyCode, normalizePartyCode, type PendingTransitionState } from '../net/CoopSessionManager.ts';
import { loadAuthoritativePartyState, saveAuthoritativePartyState } from '../net/PartySaveBackend.ts';
import {
  createDefaultSave,
  createNewPartySaveSlot,
  createNewSoloSaveSlot,
  DEFAULT_AUDIO_MIXER,
  DEFAULT_KEYBINDS,
  deleteSaveSlot,
  findKeyBindConflict,
  formatKeyCodeLabel,
  KEYBIND_LABELS,
  loadPartySaveSlots,
  loadSaveSlotsResult,
  loadSoloSaveSlots,
  normalizeAudioMixer,
  normalizeKeyBindings,
  renameSaveSlot,
  upsertSaveSlot,
  writeSaveData,
  writeSettings,
} from '../storage.ts';
import type {
  EntityKind,
  GameSettings,
  KeyBindAction,
  QualityPreset,
  SaveData,
  SaveSlotRecord,
  SuitColorId,
} from '../types.ts';
import { SUIT_COLOR_CATALOG } from '../types.ts';

type ActiveOverlay =
  | 'title'
  | 'resume'
  | 'play'
  | 'connecting_party'
  | 'join_party'
  | 'coop'
  | 'hud'
  | 'atlas'
  | 'settings'
  | 'controls'
  | 'pause'
  | 'transition'
  | 'dead'
  | 'victory';

export class GameUI {
  private root: HTMLElement;
  private engine: GameEngine;
  private settings: GameSettings;
  private save: SaveData;

  private overlay: ActiveOverlay = 'title';
  private returnToAfterModal: 'title' | 'play' | 'pause' | 'resume' | 'coop' = 'title';
  private settingsTab: 'audio' | 'graphics' | 'controls' | 'archive' = 'audio';
  private confirmResetSave = false;
  private atlasFilter = 'all';
  private atlasSearch = '';
  private selectedCoopStartLevel = 0;
  private joinCodeDraft = '';
  private joinErrorMsg = '';
  private joinPending = false;
  private joinAttemptSeq = 0;
  private coopLobbyError = '';
  private inviteFeedbackMsg = '';
  private inviteFeedbackTimer = 0;
  private instantLaunched = false;
  private touchEnabled = crazyGames.isMobileOrTablet();
  private autoPausedByPortrait = false;
  private portraitBlocked = false;

  private pendingSaveHostSlot: SaveSlotRecord | null = null;
  private resumeCategoryTab: 'solo' | 'party' = 'solo';
  private pendingDeleteSlotId: string | null = null;
  private editingRenameSlotId: string | null = null;
  private listeningBindAction: KeyBindAction | null = null;
  private bindConflictMsg = '';
  private cleanupKeybindCapture: (() => void) | null = null;
  private hazmatShowcase = new HazmatShowcaseController();
  private lastQuestSig = '';
  private lastQuestRenderedSig = '';
  private lastQuestBoxClass = '';
  private lastSquadSig = '';
  private lastDamageOpacity = '';
  private lastSanityOpacity = '';
  private lastGlitchOpacity = '';
  private lastGlitchTearing = false;
  private lastBreathWidth = '';
  private lastEmfBarClasses: string[] = [];
  private lastEmfArrowRot = '';

  // Persistent DOM elements for high-FPS HUD updates
  private vhsLayer!: HTMLDivElement;
  private grainLayer!: HTMLDivElement;
  private glitchLayer!: HTMLDivElement;
  private vhsCorners!: HTMLDivElement;
  private damageVig!: HTMLDivElement;
  private sanityVig!: HTMLDivElement;
  private hudLayer!: HTMLDivElement;
  private modalHost!: HTMLDivElement;
  private loreHost!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  private toastTimer = 0;

  // Cached HUD element refs
  private recTimeEl!: HTMLSpanElement;
  private camTelemetryEl!: HTMLDivElement;
  private camConditionEl!: HTMLDivElement;
  private levelTitleEl!: HTMLDivElement;
  private levelMetaEl!: HTMLDivElement;
  private objectiveEl!: HTMLDivElement;
  private questBoxEl!: HTMLDivElement;
  private questKickerEl!: HTMLDivElement;
  private questTextEl!: HTMLDivElement;
  private questStepsEl!: HTMLDivElement;
  private targetCompassEl!: HTMLDivElement;
  private targetArrowEl!: HTMLSpanElement;
  private targetLabelEl!: HTMLSpanElement;
  private targetDistEl!: HTMLSpanElement;
  private hudGuideBtn!: HTMLButtonElement;
  private lastTargetCompassClass = '';
  private squadHudEl!: HTMLDivElement;
  private tacticalTipEl!: HTMLDivElement;
  private pointerHintEl!: HTMLDivElement;
  private emfPanelEl!: HTMLDivElement;
  private emfStatusEl!: HTMLSpanElement;
  private emfBars!: HTMLDivElement[];
  private emfArrowEl!: HTMLSpanElement;
  private emfDistEl!: HTMLSpanElement;
  private emfKeySpanEl!: HTMLSpanElement;
  private cellKeySpanEl!: HTMLSpanElement;
  private controlsStripEl!: HTMLDivElement;
  private keyAlmondEl!: HTMLSpanElement;
  private keyMedkitEl!: HTMLSpanElement;
  private keyBatteryEl!: HTMLSpanElement;
  private minimapWrapEl!: HTMLDivElement;
  private minimapCanvas!: HTMLCanvasElement;
  private promptEl!: HTMLDivElement;
  private almondCountEl!: HTMLSpanElement;
  private medkitCountEl!: HTMLSpanElement;
  private batteryCountEl!: HTMLSpanElement;
  private almondLabelEl!: HTMLSpanElement;
  private medkitLabelEl!: HTMLSpanElement;
  private batteryLabelEl!: HTMLSpanElement;
  private slotAlmondBtn!: HTMLButtonElement;
  private slotMedkitBtn!: HTMLButtonElement;
  private slotBatteryBtn!: HTMLButtonElement;
  private breathMeterEl!: HTMLDivElement;
  private breathLblEl!: HTMLSpanElement;
  private breathValEl!: HTMLSpanElement;
  private breathFillEl!: HTMLDivElement;
  private filmOverlayEl!: HTMLDivElement;
  private filmKickerEl!: HTMLDivElement;
  private filmSubEl!: HTMLDivElement;
  private filmSkipEl!: HTMLDivElement;
  private nostalgicEl!: HTMLDivElement;
  private laKickerEl!: HTMLDivElement;
  private laBodyEl!: HTMLDivElement;
  private laSkipEl!: HTMLDivElement;
  private touchLayer!: HTMLDivElement;
  private touchPadEl!: HTMLDivElement;
  private touchSprintBtn!: HTMLButtonElement;
  private touchCrouchBtn!: HTMLButtonElement;
  private touchLightBtn!: HTMLButtonElement;
  private touchUseBtn!: HTMLButtonElement;
  private touchEmfBtn!: HTMLButtonElement;
  private touchMapBtn!: HTMLButtonElement;
  private touchPingBtn!: HTMLButtonElement;
  private touchSkipBtn!: HTMLButtonElement;
  private touchCutsceneBarEl!: HTMLDivElement;
  private portraitGateEl!: HTMLDivElement;
  private walkthroughLayer!: HTMLDivElement;
  private wtSpotlightEl!: HTMLDivElement;
  private wtDimFallbackEl!: HTMLDivElement;
  private wtCardEl!: HTMLDivElement;
  private wtKickerEl!: HTMLDivElement;
  private wtTitleEl!: HTMLDivElement;
  private wtBodyEl!: HTMLDivElement;
  private wtVisualsEl!: HTMLDivElement;
  private wtControlsEl!: HTMLDivElement;
  private wtSkipBtn!: HTMLButtonElement;
  private wtNextBtn!: HTMLButtonElement;
  private wtHintEl!: HTMLDivElement;
  private wtActive = false;
  private wtSteps: WalkthroughStepSpec[] = [];
  private wtIndex = 0;
  private wtForcePanel: 'emf' | 'minimap' | 'both' | null = null;

  private pendingNextLevelId = 1;
  private lastClearedTime = 0;
  private overlayOpenedAt = 0;

  constructor(
    root: HTMLElement,
    engine: GameEngine,
    settings: GameSettings,
    save: SaveData,
  ) {
    this.root = root;
    this.engine = engine;
    this.settings = settings;
    this.save = save;

    this.buildStaticShell();
    this.syncAutoTouchMode();
    this.engine.setMinimapCanvas(this.minimapCanvas);
    const qs = typeof window !== 'undefined' ? window.location.search : '';
    const hasPlatformLaunchHint =
      qs.includes('instantJoin=true') || qs.includes('czy_invite=true') || /[?&](?:room|roomId|roomName)=/i.test(qs);
    if (hasPlatformLaunchHint) {
      this.setOverlayMode('connecting_party');
      this.modalHost.innerHTML = `
        <div class="screen-backdrop interactive">
          <div class="menu-shell" style="max-width:480px;">
            <div class="menu-kicker">M.E.G. TERMINAL // CRAZYGAMES UPLINK</div>
            <h2 class="menu-title" style="font-size:26px;">INITIALIZING SESSION</h2>
            <p class="menu-subtitle">Preparing private multiplayer room...</p>
          </div>
        </div>
      `;
    } else {
      this.showTitle();
    }

    const onViewportChange = () => {
      this.syncAutoTouchMode();
      if (this.wtActive) this.positionWalkthroughSpotlight();
    };
    window.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', () => {
      this.syncAutoTouchMode();
      window.setTimeout(() => {
        this.syncAutoTouchMode();
        if (this.wtActive) this.positionWalkthroughSpotlight();
        window.dispatchEvent(new Event('resize'));
      }, 160);
      window.setTimeout(() => {
        if (this.wtActive) this.positionWalkthroughSpotlight();
        window.dispatchEvent(new Event('resize'));
      }, 340);
    });
    window.addEventListener(
      'touchstart',
      () => {
        this.engine.getSoundEngine().ensureContext();
        if (!this.touchEnabled) this.syncAutoTouchMode();
      },
      { passive: true },
    );
    window.setTimeout(() => this.syncAutoTouchMode(), 1500);

    window.addEventListener('keydown', (e) => {
      if (this.wtActive && !e.repeat) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          this.advanceWalkthroughStep();
          return;
        }
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          e.stopPropagation();
          this.finishWalkthrough();
          return;
        }
      }
      if ((e.code !== 'Escape' && e.code !== 'KeyP') || e.repeat) return;
      if (this.listeningBindAction) {
        if (e.code === 'Escape') {
          e.preventDefault();
          this.cancelKeybindCapture();
          this.showSettings();
        }
        return;
      }
      if (performance.now() - this.overlayOpenedAt < 180) return;
      if (this.overlay === 'pause') {
        e.preventDefault();
        const coop = this.engine.getCoopState();
        if (coop.partyPaused) {
          const connected = coop.players.filter((p) => p.connected).length;
          if (connected <= 1) {
            this.engine.getSoundEngine().playUiClick(true);
            this.engine.setPartyPaused(false);
          }
          return;
        }
        this.engine.getSoundEngine().playUiClick(true);
        this.setOverlayMode('hud');
        this.engine.setMode('playing');
      } else if (e.code !== 'Escape') {
        return;
      } else if (this.overlay === 'controls') {
        e.preventDefault();
        this.showSettings();
      } else if (this.overlay === 'settings') {
        e.preventDefault();
        this.confirmResetSave = false;
        if (this.returnToAfterModal === 'pause') this.showPause();
        else if (this.returnToAfterModal === 'play') this.showPlayScreen();
        else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
        else this.showTitle();
      } else if (this.overlay === 'atlas') {
        e.preventDefault();
        if (this.returnToAfterModal === 'pause') this.showPause();
        else if (this.returnToAfterModal === 'play') this.showPlayScreen();
        else this.showTitle();
      } else if (this.overlay === 'join_party') {
        e.preventDefault();
        if (this.returnToAfterModal === 'play') this.showPlayScreen();
        else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
        else this.showTitle();
      } else if (this.overlay === 'coop') {
        e.preventDefault();
        this.pendingSaveHostSlot = null;
        if (this.returnToAfterModal === 'play') this.showPlayScreen();
        else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
        else this.showTitle();
      } else if (this.overlay === 'play' || this.overlay === 'resume') {
        e.preventDefault();
        this.showTitle();
      }
    });
  }

  private buildStaticShell(): void {
    this.root.innerHTML = '';
    const t = getUiStrings(this.settings.language);

    this.vhsLayer = document.createElement('div');
    this.vhsLayer.className = 'vhs-overlay';
    this.vhsLayer.classList.toggle('hidden', !this.settings.vhsFilter);

    this.grainLayer = document.createElement('div');
    this.grainLayer.className = 'analog-grain';
    this.grainLayer.classList.toggle('hidden', !this.settings.vhsFilter);

    this.glitchLayer = document.createElement('div');
    this.glitchLayer.className = 'glitch-layer';

    this.vhsCorners = document.createElement('div');
    this.vhsCorners.className = 'vhs-corners';

    this.damageVig = document.createElement('div');
    this.damageVig.className = 'damage-vignette';

    this.sanityVig = document.createElement('div');
    this.sanityVig.className = 'sanity-vignette';

    this.nostalgicEl = document.createElement('div');
    this.nostalgicEl.className = 'nostalgic-monologue hidden';
    this.nostalgicEl.innerHTML = `
      <div class="nostalgic-kicker" id="la-kicker">${t.laKicker}</div>
      <div class="nostalgic-body" id="la-body">${t.laMonologue}</div>
      <div class="nostalgic-skip" id="la-skip">${t.laSkipHint}</div>
    `;

    this.filmOverlayEl = document.createElement('div');
    this.filmOverlayEl.className = 'film-cutscene-overlay hidden';
    this.filmOverlayEl.innerHTML = `
      <div class="film-scratches"></div>
      <div class="film-caption">
        <div class="film-caption-kicker" id="film-kicker">${t.cutsceneKicker}</div>
        <div class="film-caption-sub" id="film-sub">${t.cutsceneSubFall}</div>
        <div class="film-skip-hint" id="film-skip">${t.cutsceneSkip}</div>
      </div>
    `;
    this.filmOverlayEl.addEventListener('click', () => this.engine.skipCutscene());

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast-banner hidden';

    // HUD Container — bottom-right stays unobstructed for human arm & tactical flashlight
    this.hudLayer = document.createElement('div');
    this.hudLayer.className = 'hud-layer hidden';
    this.hudLayer.innerHTML = `
      <div class="hud-top">
        <div class="cam-block">
          <div class="rec-row">
            <span class="rec-dot"></span>
            <span>PLAY ►</span>
            <span id="hud-rec-time">00:00</span>
          </div>
          <div class="hud-level-title" id="hud-level-title">LEVEL 0 — The Lobby</div>
          <div class="hud-level-meta" id="hud-level-meta">TAPE SP</div>
          <div class="hud-objective" id="hud-objective"></div>
          <div class="coop-squad-hud hidden" id="hud-coop-squad"></div>
        </div>
        <div class="hud-top-right">
          <div class="hud-telemetry-row">
            <button class="hud-guide-btn interactive" id="btn-hud-guide" type="button">? GUIDE</button>
            <div class="cam-telemetry" id="hud-cam-telemetry">CELL 100% • ${t.signalOk}</div>
          </div>
          <div class="quest-corner" id="hud-quest-box">
            <div class="quest-kicker" id="hud-quest-kicker">${t.questCornerTitle}</div>
            <div class="quest-text" id="hud-quest-text">Explore the complex</div>
            <div class="quest-steps hidden" id="hud-quest-steps"></div>
            <div class="target-compass hidden" id="hud-target-compass">
              <span class="target-arrow" id="hud-target-arrow">↑</span>
              <span class="target-lbl" id="hud-target-lbl">NEXT BREAKER</span>
              <span class="target-dist" id="hud-target-dist">--m</span>
            </div>
          </div>
          <div class="emf-panel" id="hud-emf-panel">
            <div class="emf-header">
              <span id="hud-emf-key">EMF [G]</span>
              <span id="hud-emf-status">${t.emfNominal}</span>
            </div>
            <div class="emf-bars" id="hud-emf-bars">
              <div class="emf-bar"></div>
              <div class="emf-bar"></div>
              <div class="emf-bar"></div>
              <div class="emf-bar"></div>
              <div class="emf-bar"></div>
            </div>
            <div class="emf-bearing">
              <span>SIGNAL: <span id="hud-emf-arrow">↑</span></span>
              <span id="hud-emf-dist">--m</span>
            </div>
          </div>
          <div class="minimap-box" id="hud-minimap-wrap">
            <canvas id="minimap-canvas" width="108" height="108"></canvas>
          </div>
        </div>
      </div>

      <div class="reticle"></div>
      <div class="hud-tactical-tip hidden" id="hud-tactical-tip"></div>
      <div class="hud-center-prompt hidden" id="hud-prompt"></div>
      <div class="pointer-hint hidden" id="hud-pointer-hint">Click viewport to lock mouse · [Esc] Unlock</div>

      <div class="hud-bottom">
        <div class="hud-bottom-left">
          <div class="vitals-panel" id="hud-vitals-panel">
            <div class="cam-condition" id="hud-cam-condition"></div>
            <div class="breath-meter" id="hud-breath-meter">
              <div class="breath-label"><span id="hud-breath-lbl">${t.breathLbl}</span><span id="hud-breath-val">100%</span></div>
              <div class="breath-track"><div class="breath-fill" id="hud-breath-fill" style="width:100%"></div></div>
            </div>
            <div class="health-pips" id="hud-health-pips"></div>
            <div class="stat-row">
              <div class="stat-label"><span>BREATH</span><span id="hud-stamina-val">100%</span></div>
              <div class="stat-track"><div class="stat-fill fill-stamina" id="hud-stamina-bar" style="width:100%"></div></div>
            </div>
            <div class="stat-row">
              <div class="stat-label"><span>MIND</span><span id="hud-sanity-val">100%</span></div>
              <div class="stat-track"><div class="stat-fill fill-sanity" id="hud-sanity-bar" style="width:100%"></div></div>
            </div>
            <div class="stat-row">
              <div class="stat-label"><span id="hud-cell-key">CELL [F / RMB]</span><span id="hud-battery-val">100%</span></div>
              <div class="stat-track"><div class="stat-fill fill-battery" id="hud-battery-bar" style="width:100%"></div></div>
            </div>
          </div>

          <div class="inventory-panel">
            <div class="item-slots interactive">
              <button class="item-slot" id="slot-almond" type="button">
                <span class="item-key" id="key-almond">[Q]</span> <span id="hud-almond-lbl">${t.itemAlmond}</span> <span id="hud-almond-count">0</span>
              </button>
              <button class="item-slot" id="slot-medkit" type="button">
                <span class="item-key" id="key-medkit">[2]</span> <span id="hud-medkit-lbl">${t.itemMedkit}</span> <span id="hud-medkit-count">0</span>
              </button>
              <button class="item-slot" id="slot-battery" type="button">
                <span class="item-key" id="key-battery">[3]</span> <span id="hud-battery-lbl">${t.itemCell}</span> <span id="hud-battery-count">0</span>
              </button>
            </div>
            <div class="controls-strip hidden" aria-hidden="true">
              <span id="hud-controls-strip"></span>
            </div>
          </div>
        </div>
      </div>
    `;

    this.touchLayer = document.createElement('div');
    this.touchLayer.className = 'touch-controls hidden';
    this.touchLayer.innerHTML = `
      <div class="touch-top-bar">
        <button class="touch-btn touch-btn-menu" id="t-pause" type="button">${t.touchMenu}</button>
      </div>
      <div class="touch-cutscene-bar hidden" id="touch-cutscene-bar">
        <button class="touch-btn touch-btn-primary touch-btn-skip" id="t-skip-cutscene" type="button">SKIP INTRO >></button>
      </div>
      <div class="touch-pad-left" id="touch-pad-left">
        <div class="touch-pad-ring"></div>
        <div class="touch-stick" id="touch-stick"></div>
      </div>
      <div class="touch-actions">
        <button class="touch-btn touch-btn-secondary" id="t-ping" type="button">PING</button>
        <button class="touch-btn touch-btn-secondary" id="t-emf" type="button">EMF</button>
        <button class="touch-btn touch-btn-secondary" id="t-map" type="button">MAP</button>
        <button class="touch-btn touch-btn-secondary" id="t-crouch" type="button">CROUCH</button>
        <button class="touch-btn touch-btn-secondary touch-btn-sprint" id="t-sprint" type="button">RUN</button>
        <button class="touch-btn touch-btn-secondary" id="t-light" type="button">${t.touchLight}</button>
        <button class="touch-btn touch-btn-primary touch-btn-use" id="t-use" type="button">${t.touchUse}</button>
      </div>
    `;

    this.portraitGateEl = document.createElement('div');
    this.portraitGateEl.className = 'mobile-portrait-gate hidden interactive';
    this.portraitGateEl.innerHTML = `
      <div class="portrait-gate-card">
        <div class="rotate-phone-glyph" aria-hidden="true">
          <div class="rotate-phone-screen"></div>
        </div>
        <div class="menu-kicker">M.E.G. FIELD DEVICE // ORIENTATION LOCK</div>
        <h2 class="portrait-gate-title">ROTATE TO LANDSCAPE</h2>
        <p class="portrait-gate-sub">
          Turn your phone sideways to play. Mobile Backrooms playback requires horizontal landscape orientation.
        </p>
        <button class="btn btn-primary portrait-gate-btn" id="btn-mobile-landscape-fs" type="button">
          <span>LOCK LANDSCAPE ORIENTATION</span>
          <span class="btn-tag">↻</span>
        </button>
      </div>
    `;

    this.walkthroughLayer = document.createElement('div');
    this.walkthroughLayer.id = 'hud-walkthrough';
    this.walkthroughLayer.className = 'walkthrough-overlay hidden';
    this.walkthroughLayer.setAttribute('role', 'dialog');
    this.walkthroughLayer.setAttribute('aria-modal', 'true');
    this.walkthroughLayer.innerHTML = `
      <div class="wt-dim-fallback hidden" id="wt-dim-fallback"></div>
      <div class="wt-spotlight hidden" id="wt-spotlight"></div>
      <div class="wt-card" id="wt-card">
        <div class="wt-kicker" id="wt-kicker"></div>
        <h3 class="wt-title" id="wt-title"></h3>
        <p class="wt-body" id="wt-body"></p>
        <div class="wt-visuals hidden" id="wt-visuals"></div>
        <div class="wt-controls" id="wt-controls"></div>
        <div class="wt-footer">
          <button class="btn btn-ghost wt-skip-btn" id="btn-wt-skip" type="button"></button>
          <span class="wt-hint" id="wt-hint"></span>
          <button class="btn btn-primary wt-next-btn" id="btn-wt-next" type="button"></button>
        </div>
      </div>
    `;
    this.wtSpotlightEl = this.walkthroughLayer.querySelector('#wt-spotlight') as HTMLDivElement;
    this.wtDimFallbackEl = this.walkthroughLayer.querySelector('#wt-dim-fallback') as HTMLDivElement;
    this.wtCardEl = this.walkthroughLayer.querySelector('#wt-card') as HTMLDivElement;
    this.wtKickerEl = this.walkthroughLayer.querySelector('#wt-kicker') as HTMLDivElement;
    this.wtTitleEl = this.walkthroughLayer.querySelector('#wt-title') as HTMLDivElement;
    this.wtBodyEl = this.walkthroughLayer.querySelector('#wt-body') as HTMLDivElement;
    this.wtVisualsEl = this.walkthroughLayer.querySelector('#wt-visuals') as HTMLDivElement;
    this.wtControlsEl = this.walkthroughLayer.querySelector('#wt-controls') as HTMLDivElement;
    this.wtSkipBtn = this.walkthroughLayer.querySelector('#btn-wt-skip') as HTMLButtonElement;
    this.wtNextBtn = this.walkthroughLayer.querySelector('#btn-wt-next') as HTMLButtonElement;
    this.wtHintEl = this.walkthroughLayer.querySelector('#wt-hint') as HTMLDivElement;

    this.modalHost = document.createElement('div');
    this.loreHost = document.createElement('div');

    const attachUiAudio = (host: HTMLElement) => {
      let lastHovered: EventTarget | null = null;
      host.addEventListener('pointerover', (e) => {
        const target = (e.target as HTMLElement | null)?.closest('button, .chip, .diff-btn, .settings-tab, .suit-swatch, .quiet-link');
        if (!target || target === lastHovered) return;
        lastHovered = target;
        this.engine.getSoundEngine().playUiHover();
      });
      host.addEventListener('pointerout', (e) => {
        if (!(e.relatedTarget as HTMLElement | null)?.closest('button, .chip, .diff-btn, .settings-tab, .suit-swatch, .quiet-link')) {
          lastHovered = null;
        }
      });
      host.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest('button');
        if (!btn || (btn as HTMLButtonElement).disabled) return;
        const snd = this.engine.getSoundEngine();
        const isPrimary = btn.classList.contains('btn-primary') || btn.classList.contains('horror-btn');
        snd.playUiClick(isPrimary);
        if (
          this.overlay === 'title' ||
          this.overlay === 'resume' ||
          this.overlay === 'play' ||
          this.overlay === 'coop' ||
          this.overlay === 'atlas' ||
          this.overlay === 'settings' ||
          this.overlay === 'controls'
        ) {
          snd.startMenuAmbience();
        }
      });
    };
    attachUiAudio(this.modalHost);
    attachUiAudio(this.loreHost);

    this.root.append(
      this.vhsLayer,
      this.grainLayer,
      this.glitchLayer,
      this.vhsCorners,
      this.damageVig,
      this.sanityVig,
      this.hudLayer,
      this.nostalgicEl,
      this.filmOverlayEl,
      this.touchLayer,
      this.walkthroughLayer,
      this.toastEl,
      this.modalHost,
      this.loreHost,
      this.portraitGateEl,
    );

    // Bind refs
    this.recTimeEl = this.hudLayer.querySelector('#hud-rec-time')!;
    this.camTelemetryEl = this.hudLayer.querySelector('#hud-cam-telemetry')!;
    this.camConditionEl = this.hudLayer.querySelector('#hud-cam-condition')!;
    this.levelTitleEl = this.hudLayer.querySelector('#hud-level-title')!;
    this.levelMetaEl = this.hudLayer.querySelector('#hud-level-meta')!;
    this.objectiveEl = this.hudLayer.querySelector('#hud-objective')!;
    this.questBoxEl = this.hudLayer.querySelector('#hud-quest-box')!;
    this.questKickerEl = this.hudLayer.querySelector('#hud-quest-kicker')!;
    this.questTextEl = this.hudLayer.querySelector('#hud-quest-text')!;
    this.questStepsEl = this.hudLayer.querySelector('#hud-quest-steps')!;
    this.targetCompassEl = this.hudLayer.querySelector('#hud-target-compass')!;
    this.targetArrowEl = this.hudLayer.querySelector('#hud-target-arrow')!;
    this.targetLabelEl = this.hudLayer.querySelector('#hud-target-lbl')!;
    this.targetDistEl = this.hudLayer.querySelector('#hud-target-dist')!;
    this.hudGuideBtn = this.hudLayer.querySelector('#btn-hud-guide')!;
    this.squadHudEl = this.hudLayer.querySelector('#hud-coop-squad')!;
    this.tacticalTipEl = this.hudLayer.querySelector('#hud-tactical-tip')!;
    this.pointerHintEl = this.hudLayer.querySelector('#hud-pointer-hint')!;
    this.emfPanelEl = this.hudLayer.querySelector('#hud-emf-panel')!;
    this.emfStatusEl = this.hudLayer.querySelector('#hud-emf-status')!;
    this.emfBars = Array.from(this.hudLayer.querySelectorAll('#hud-emf-bars .emf-bar'));
    this.emfArrowEl = this.hudLayer.querySelector('#hud-emf-arrow')!;
    this.emfDistEl = this.hudLayer.querySelector('#hud-emf-dist')!;
    this.emfKeySpanEl = this.hudLayer.querySelector('#hud-emf-key')!;
    this.cellKeySpanEl = this.hudLayer.querySelector('#hud-cell-key')!;
    this.controlsStripEl = this.hudLayer.querySelector('#hud-controls-strip')!;
    this.keyAlmondEl = this.hudLayer.querySelector('#key-almond')!;
    this.keyMedkitEl = this.hudLayer.querySelector('#key-medkit')!;
    this.keyBatteryEl = this.hudLayer.querySelector('#key-battery')!;
    this.minimapWrapEl = this.hudLayer.querySelector('#hud-minimap-wrap')!;
    this.minimapCanvas = this.hudLayer.querySelector('#minimap-canvas')!;
    this.promptEl = this.hudLayer.querySelector('#hud-prompt')!;
    this.almondCountEl = this.hudLayer.querySelector('#hud-almond-count')!;
    this.medkitCountEl = this.hudLayer.querySelector('#hud-medkit-count')!;
    this.batteryCountEl = this.hudLayer.querySelector('#hud-battery-count')!;
    this.almondLabelEl = this.hudLayer.querySelector('#hud-almond-lbl')!;
    this.medkitLabelEl = this.hudLayer.querySelector('#hud-medkit-lbl')!;
    this.batteryLabelEl = this.hudLayer.querySelector('#hud-battery-lbl')!;
    this.slotAlmondBtn = this.hudLayer.querySelector('#slot-almond')!;
    this.slotMedkitBtn = this.hudLayer.querySelector('#slot-medkit')!;
    this.slotBatteryBtn = this.hudLayer.querySelector('#slot-battery')!;
    this.breathMeterEl = this.hudLayer.querySelector('#hud-breath-meter')!;
    this.breathLblEl = this.hudLayer.querySelector('#hud-breath-lbl')!;
    this.breathValEl = this.hudLayer.querySelector('#hud-breath-val')!;
    this.breathFillEl = this.hudLayer.querySelector('#hud-breath-fill')!;
    this.filmKickerEl = this.filmOverlayEl.querySelector('#film-kicker')!;
    this.filmSubEl = this.filmOverlayEl.querySelector('#film-sub')!;
    this.filmSkipEl = this.filmOverlayEl.querySelector('#film-skip')!;
    this.laKickerEl = this.nostalgicEl.querySelector('#la-kicker')!;
    this.laBodyEl = this.nostalgicEl.querySelector('#la-body')!;
    this.laSkipEl = this.nostalgicEl.querySelector('#la-skip')!;
    this.laSkipEl.style.pointerEvents = 'auto';
    this.laSkipEl.style.cursor = 'pointer';
    this.laSkipEl.addEventListener('click', () => this.engine.skipCutscene());

    this.syncHudKeyLabels();

    this.touchPadEl = this.touchLayer.querySelector('#touch-pad-left')!;
    this.touchSprintBtn = this.touchLayer.querySelector('#t-sprint')!;
    this.touchCrouchBtn = this.touchLayer.querySelector('#t-crouch')!;
    this.touchLightBtn = this.touchLayer.querySelector('#t-light')!;
    this.touchUseBtn = this.touchLayer.querySelector('#t-use')!;
    this.touchEmfBtn = this.touchLayer.querySelector('#t-emf')!;
    this.touchMapBtn = this.touchLayer.querySelector('#t-map')!;
    this.touchPingBtn = this.touchLayer.querySelector('#t-ping')!;
    this.touchSkipBtn = this.touchLayer.querySelector('#t-skip-cutscene')!;
    this.touchCutsceneBarEl = this.touchLayer.querySelector('#touch-cutscene-bar')!;

    this.setupTouchEvents();
  }

  private syncAutoTouchMode(): void {
    const form = detectDeviceFormFactor();
    const detected = crazyGames.isMobileOrTablet() || form.isTouchFormFactor;
    if (detected !== this.touchEnabled) {
      this.touchEnabled = detected;
      if (!detected) {
        const ctrl = this.engine.getPlayerController();
        ctrl.setTouchMove(0, 0);
        ctrl.setTouchSprint(false);
        ctrl.setTouchCrouch(false);
      }
    }

    const wasPortraitBlocked = this.portraitBlocked;
    const needsLandscape = this.touchEnabled && crazyGames.isLandscapeRequiredPortrait();
    this.portraitBlocked = needsLandscape;
    this.root.classList.toggle('is-mobile-device', this.touchEnabled);
    this.root.classList.toggle('is-tablet-device', this.touchEnabled && form.isTablet);
    this.root.classList.toggle('is-mobile-portrait-blocked', needsLandscape);
    this.portraitGateEl.classList.toggle('hidden', !needsLandscape);

    if (needsLandscape) {
      const ctrl = this.engine.getPlayerController();
      ctrl.setTouchMove(0, 0);
      ctrl.setTouchSprint(false);
      const stickEl = this.touchLayer?.querySelector('#touch-stick') as HTMLDivElement | null;
      if (stickEl) stickEl.style.transform = 'translate(0px, 0px)';
      this.touchPadEl?.classList.remove('is-engaged');
      if (this.engine.getMode() === 'playing') {
        this.autoPausedByPortrait = true;
        this.engine.setMode('paused');
      }
    } else if (this.autoPausedByPortrait) {
      this.autoPausedByPortrait = false;
      if (this.overlay === 'hud' && this.loreHost.innerHTML === '') {
        this.engine.setMode('playing');
      }
    }

    if (wasPortraitBlocked !== needsLandscape) {
      window.dispatchEvent(new Event('resize'));
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 180);
    }

    this.touchLayer.classList.toggle('hidden', !this.touchEnabled || needsLandscape || this.overlay !== 'hud');
  }

  refreshPlatformDeviceState(): void {
    this.syncAutoTouchMode();
  }

  syncCloudState(nextSettings: GameSettings, nextSave: SaveData): void {
    Object.assign(this.settings, nextSettings);
    if (nextSave.highestUnlocked > this.save.highestUnlocked) {
      this.save.highestUnlocked = nextSave.highestUnlocked;
    }
    for (const lvl of nextSave.completedLevels) {
      if (!this.save.completedLevels.includes(lvl)) {
        this.save.completedLevels.push(lvl);
      }
    }
    for (const note of nextSave.discoveredNotes) {
      if (!this.save.discoveredNotes.includes(note)) {
        this.save.discoveredNotes.push(note);
      }
    }
    for (const rel of nextSave.collectedRelics) {
      if (!this.save.collectedRelics.includes(rel)) {
        this.save.collectedRelics.push(rel);
      }
    }
    if (nextSave.playerName && (!this.save.playerName || this.save.playerName === 'Operative')) {
      this.save.playerName = nextSave.playerName;
    }
    if (nextSave.activeSlotId && !this.save.activeSlotId) {
      this.save.activeSlotId = nextSave.activeSlotId;
      this.save.currentLevel = nextSave.currentLevel;
    }
    this.engine.updateSettings(this.settings);
    this.engine.updateSaveRef(this.save);
    if (this.overlay === 'play') this.showPlayScreen();
    else if (this.overlay === 'coop') this.showCoopLobby();
  }

  handleReturnToLobby(): void {
    this.pendingSaveHostSlot = null;
    this.coopLobbyError = '';
    const coop = this.engine.getCoopState();
    if (!coop.active) {
      this.showTitle();
      return;
    }
    this.showNotification('Squad returned to Private Party Lobby.');
    this.showCoopLobby();
  }

  handlePartyResumed(): void {
    if (this.overlay === 'pause') {
      this.setOverlayMode('hud');
    }
  }

  private setupTouchEvents(): void {
    const pad = this.touchPadEl;
    const stick = this.touchLayer.querySelector('#touch-stick') as HTMLDivElement;
    let activePointerId: number | null = null;
    let activeTouchId: number | null = null;
    let anchorX = 0;
    let anchorY = 0;

    const setAnchorFromClient = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const padCx = rect.left + rect.width / 2;
      const padCy = rect.top + rect.height / 2;
      const offX = clientX - padCx;
      const offY = clientY - padCy;
      const maxOff = rect.width * 0.16;
      const offDist = Math.hypot(offX, offY);
      if (offDist > maxOff && offDist > 0.001) {
        anchorX = padCx + (offX / offDist) * maxOff;
        anchorY = padCy + (offY / offDist) * maxOff;
      } else {
        anchorX = clientX;
        anchorY = clientY;
      }
      pad.classList.add('is-engaged');
    };

    const updateStickFromClient = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      if (rect.width <= 0) return;
      const cx = anchorX || rect.left + rect.width / 2;
      const cy = anchorY || rect.top + rect.height / 2;
      const maxR = rect.width * 0.42;
      const rawDx = clientX - cx;
      const rawDy = clientY - cy;
      const d = Math.hypot(rawDx, rawDy);
      const rawNorm = d / maxR;
      const deadzone = 0.08;
      if (rawNorm <= deadzone || d <= 0.001) {
        stick.style.transform = `translate(${rawDx}px, ${rawDy}px)`;
        this.engine.getPlayerController().setTouchMove(0, 0);
      } else {
        const ux = rawDx / d;
        const uy = rawDy / d;
        const visR = Math.min(d, maxR);
        stick.style.transform = `translate(${ux * visR}px, ${uy * visR}px)`;
        // Full 1.0 unit vector (ux, -uy) regardless of drag radius; sprinting is controlled solely via RUN toggle
        this.engine.getPlayerController().setTouchMove(ux, -uy);
      }
    };

    let padWindowAttached = false;
    const attachPadWindowListeners = () => {
      if (padWindowAttached) return;
      padWindowAttached = true;
      window.addEventListener('touchmove', onPadTouchMove, { passive: false });
      window.addEventListener('touchend', onPadTouchEnd, { passive: false });
      window.addEventListener('touchcancel', onPadTouchEnd, { passive: false });
    };
    const detachPadWindowListeners = () => {
      if (!padWindowAttached) return;
      padWindowAttached = false;
      window.removeEventListener('touchmove', onPadTouchMove);
      window.removeEventListener('touchend', onPadTouchEnd);
      window.removeEventListener('touchcancel', onPadTouchEnd);
    };

    const clearStick = () => {
      activePointerId = null;
      activeTouchId = null;
      anchorX = 0;
      anchorY = 0;
      detachPadWindowListeners();
      pad.classList.remove('is-engaged');
      stick.style.transform = 'translate(0px, 0px)';
      this.engine.getPlayerController().setTouchMove(0, 0);
    };

    // Native TouchEvents keep left-stick tracking isolated across multi-touch look on iOS/Android WebViews
    pad.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        if (activeTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        e.preventDefault();
        e.stopPropagation();
        this.engine.getSoundEngine().ensureContext();
        activeTouchId = touch.identifier;
        activePointerId = null;
        attachPadWindowListeners();
        setAnchorFromClient(touch.clientX, touch.clientY);
        updateStickFromClient(touch.clientX, touch.clientY);
      },
      { passive: false },
    );

    const onPadTouchMove = (e: TouchEvent) => {
      if (activeTouchId === null) return;
      const touch = Array.from(e.changedTouches).find((t) => t.identifier === activeTouchId);
      if (!touch) return;
      e.preventDefault();
      updateStickFromClient(touch.clientX, touch.clientY);
    };

    const onPadTouchEnd = (e: TouchEvent) => {
      if (activeTouchId === null) return;
      if (Array.from(e.changedTouches).some((t) => t.identifier === activeTouchId)) {
        e.preventDefault();
        clearStick();
      }
    };

    window.addEventListener('blur', clearStick);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearStick();
    });

    // Non-touch PointerEvent fallback (mouse/pen testing)
    pad.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      this.engine.getSoundEngine().ensureContext();
      activePointerId = e.pointerId;
      activeTouchId = null;
      setAnchorFromClient(e.clientX, e.clientY);
      try {
        pad.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore pointer capture restriction in nested iframes
      }
      updateStickFromClient(e.clientX, e.clientY);
    });

    pad.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || activePointerId !== e.pointerId) return;
      e.preventDefault();
      updateStickFromClient(e.clientX, e.clientY);
    });

    const resetPointerStick = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || activePointerId !== e.pointerId) return;
      clearStick();
    };
    pad.addEventListener('pointerup', resetPointerStick);
    pad.addEventListener('pointercancel', resetPointerStick);
    pad.addEventListener('lostpointercapture', resetPointerStick);

    // Open-area touch-drag camera look on game canvas (works simultaneously with left stick)
    const gameCanvas = document.getElementById('game-canvas');
    let lookTouchId: number | null = null;
    let lastLookX = 0;
    let lastLookY = 0;
    gameCanvas?.addEventListener(
      'touchstart',
      (e) => {
        this.engine.getSoundEngine().ensureContext();
        if (!this.touchEnabled) this.syncAutoTouchMode();
        if (!this.touchEnabled || this.portraitBlocked || this.overlay !== 'hud' || lookTouchId !== null) return;
        const leftDeadMargin = Math.min(132, window.innerWidth * 0.22);
        for (const t of Array.from(e.changedTouches)) {
          if (t.clientX >= leftDeadMargin) {
            lookTouchId = t.identifier;
            lastLookX = t.clientX;
            lastLookY = t.clientY;
            break;
          }
        }
      },
      { passive: true },
    );
    gameCanvas?.addEventListener(
      'touchmove',
      (e) => {
        if (!this.touchEnabled || this.portraitBlocked || this.overlay !== 'hud' || lookTouchId === null) return;
        const touch = Array.from(e.changedTouches).find((t) => t.identifier === lookTouchId);
        if (!touch) return;
        const dx = touch.clientX - lastLookX;
        const dy = touch.clientY - lastLookY;
        lastLookX = touch.clientX;
        lastLookY = touch.clientY;
        this.engine.getPlayerController().applyLookDelta(
          dx * 1.55,
          dy * 1.3 * (this.settings.invertY ? -1 : 1),
          this.settings.sensitivity,
        );
      },
      { passive: true },
    );
    const resetLookTouch = (e: TouchEvent) => {
      if (Array.from(e.changedTouches).some((t) => t.identifier === lookTouchId)) {
        lookTouchId = null;
      }
    };
    gameCanvas?.addEventListener('touchend', resetLookTouch, { passive: true });
    gameCanvas?.addEventListener('touchcancel', resetLookTouch, { passive: true });

    // Order-safe single-fire tap binding (Android WebView fires pointerdown BEFORE touchstart).
    const hasPointerEvents = typeof window !== 'undefined' && 'PointerEvent' in window;
    const bindMobileTap = (el: HTMLElement | null, fn: () => void) => {
      if (!el) return;
      let lastTouchTs = 0;
      let pendingPointerTouches = 0;

      if (hasPointerEvents) {
        el.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'touch' || e.pointerType === 'pen') {
            e.preventDefault();
            e.stopPropagation();
            lastTouchTs = performance.now();
            pendingPointerTouches += 1;
            this.engine.getSoundEngine().ensureContext();
            fn();
          }
        });
        const clearPendingPointer = (e: PointerEvent) => {
          if (e.pointerType === 'touch' || e.pointerType === 'pen') {
            pendingPointerTouches = 0;
          }
        };
        el.addEventListener('pointerup', clearPendingPointer);
        el.addEventListener('pointercancel', clearPendingPointer);
      }

      el.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          lastTouchTs = performance.now();
          if (pendingPointerTouches > 0) {
            pendingPointerTouches = Math.max(
              0,
              pendingPointerTouches - Math.max(1, e.changedTouches.length),
            );
            return;
          }
          this.engine.getSoundEngine().ensureContext();
          fn();
        },
        { passive: false },
      );

      el.addEventListener('click', (e) => {
        if (performance.now() - lastTouchTs < 500) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        this.engine.getSoundEngine().ensureContext();
        fn();
      });
    };

    bindMobileTap(this.touchUseBtn, () => {
      const binds = normalizeKeyBindings(this.settings.keybinds);
      this.engine.handleActionKey(binds.interact);
    });
    bindMobileTap(this.touchSprintBtn, () => {
      const ctrl = this.engine.getPlayerController();
      ctrl.setTouchSprint(!ctrl.getTouchStates().sprint);
    });
    bindMobileTap(this.touchCrouchBtn, () => {
      const ctrl = this.engine.getPlayerController();
      ctrl.setTouchCrouch(!ctrl.getTouchStates().crouch);
    });
    bindMobileTap(this.touchLightBtn, () => {
      const binds = normalizeKeyBindings(this.settings.keybinds);
      this.engine.handleActionKey(binds.flashlight);
    });
    bindMobileTap(this.touchEmfBtn, () => {
      const binds = normalizeKeyBindings(this.settings.keybinds);
      this.engine.handleActionKey(binds.emf);
    });
    bindMobileTap(this.touchMapBtn, () => {
      const binds = normalizeKeyBindings(this.settings.keybinds);
      this.engine.handleActionKey(binds.minimap);
    });
    bindMobileTap(this.touchPingBtn, () => {
      const binds = normalizeKeyBindings(this.settings.keybinds);
      this.engine.handleActionKey(binds.ping);
    });
    bindMobileTap(this.touchSkipBtn, () => {
      this.engine.skipCutscene();
    });
    bindMobileTap(this.touchLayer.querySelector('#t-pause'), () => {
      this.engine.setMode('paused');
      this.showPause();
    });
    bindMobileTap(this.slotAlmondBtn, () => this.engine.useAlmondWater());
    bindMobileTap(this.slotMedkitBtn, () => this.engine.useMedkit());
    bindMobileTap(this.slotBatteryBtn, () => this.engine.useBatteryItem());
    bindMobileTap(this.portraitGateEl.querySelector('#btn-mobile-landscape-fs'), () => {
      void crazyGames.tryLockLandscapeFullscreen();
      window.setTimeout(() => this.syncAutoTouchMode(), 180);
    });
    bindMobileTap(this.wtNextBtn, () => this.advanceWalkthroughStep());
    bindMobileTap(this.wtSkipBtn, () => this.finishWalkthrough());
    bindMobileTap(this.hudGuideBtn, () => this.startPostFallWalkthrough());
  }

  showNotification(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3400);
  }

  private setText(el: HTMLElement | null, text: string): void {
    if (el && el.textContent !== text) el.textContent = text;
  }

  updateHud(hud: HudSnapshot): void {
    if (this.overlay !== 'hud') return;
    const t = getUiStrings(this.settings.language);

    const mins = String(Math.floor(hud.elapsedSeconds / 60)).padStart(2, '0');
    const secs = String(Math.floor(hud.elapsedSeconds % 60)).padStart(2, '0');
    const corrupt = hud.glitchIntensity > 0.55 && Math.random() < 0.45;
    this.setText(this.recTimeEl, corrupt ? `--:-- // ERR` : `${mins}:${secs}`);

    this.setText(this.levelTitleEl, `${hud.level.code} — ${hud.level.name}`);
    this.setText(
      this.levelMetaEl,
      hud.isHiding
        ? t.concealed
        : hud.isCrouching
          ? t.crouching
          : hud.coopRoomCode
            ? `PARTY ${hud.coopRoomCode}`
            : '',
    );
    this.setText(
      this.camTelemetryEl,
      `CELL ${hud.flashlightOn ? `${Math.round(hud.battery)}%` : 'OFF'}${hud.glitchIntensity > 0.35 ? ` • ${t.signalGlitch}` : ''}`,
    );

    // Always-visible corner Quest / Objective indicator + connected task checklist (hidden if user clicked Skip during intro)
    const hideSkippedIntroText =
      (hud.prologueStage === 'intro' || hud.prologueStage === 'level0_landing') && Boolean(hud.introSkipped);
    const adaptMobileText = (raw: string): string => {
      if (!this.touchEnabled) return raw;
      return raw
        .replace(/Press \[E\] to /gi, 'Tap USE to ')
        .replace(/Press \[E\]/gi, 'Tap USE')
        .replace(/\[E\]/g, '[USE]')
        .replace(/\[F\s*\/\s*(?:RMB|HÖGERKLICK)\]/gi, '[LIGHT]')
        .replace(/\[F\]/g, '[LIGHT]')
        .replace(/\[T\]/g, '[PING]')
        .replace(/\[G\]/g, '[EMF]')
        .replace(/\[M\]/g, '[MAP]')
        .replace(/\[Q\]/g, '[ALMOND]')
        .replace(/\[2\]/g, '[MEDKIT]')
        .replace(/\[3\]/g, '[CELL]')
        .replace(/\[SPACE \/ CLICK\]/gi, 'TAP');
    };

    const q = formatQuestText(hud, this.settings.language);
    const checklist = formatQuestSteps(hud, this.settings.language);
    const questSig = `${q.label}|${checklist.steps.map((s) => `${s.label}:${s.done}`).join(',')}`;
    const questChanged = Boolean(this.lastQuestSig) && this.lastQuestSig !== questSig;
    this.lastQuestSig = questSig;

    this.setText(this.questKickerEl, t.questCornerTitle);
    const nextQuestClass =
      'quest-corner' +
      (checklist.tone === 'ready' ? ' ready' : checklist.tone === 'boss' ? ' boss' : '') +
      (questChanged ? ' updated' : '') +
      (hideSkippedIntroText ? ' hidden' : '');
    if (nextQuestClass !== this.lastQuestBoxClass) {
      this.lastQuestBoxClass = nextQuestClass;
      this.questBoxEl.className = nextQuestClass;
    }
    const questRenderSig = `${questSig}|${hideSkippedIntroText}|${this.touchEnabled}|${this.settings.language}`;
    if (questRenderSig !== this.lastQuestRenderedSig) {
      this.lastQuestRenderedSig = questRenderSig;
      this.setText(this.questTextEl, adaptMobileText(q.label));
      if (checklist.steps.length > 0 && !hideSkippedIntroText) {
        this.questStepsEl.classList.remove('hidden');
        this.questStepsEl.innerHTML = checklist.steps
          .map((st) => `<div class="quest-step-item ${st.done ? 'done' : ''}">${st.done ? '✓' : '○'} ${adaptMobileText(st.label)}</div>`)
          .join('');
      } else {
        this.questStepsEl.classList.add('hidden');
        this.questStepsEl.innerHTML = '';
      }
    }
    if (hud.targetHint && !hideSkippedIntroText && !hud.cutscene?.active) {
      const nextCompCls =
        'target-compass' +
        (hud.targetHint.kind === 'exit'
          ? ' is-exit'
          : hud.targetHint.kind === 'drainer'
            ? ' is-drainer'
            : hud.targetHint.kind === 'boss'
              ? ' is-boss'
              : '');
      if (nextCompCls !== this.lastTargetCompassClass) {
        this.lastTargetCompassClass = nextCompCls;
        this.targetCompassEl.className = nextCompCls;
      }
      const tDeg = Math.round((hud.targetHint.angleRad * 180) / Math.PI);
      const tRot = `rotate(${tDeg}deg)`;
      if (this.targetArrowEl.style.transform !== tRot) {
        this.targetArrowEl.style.transform = tRot;
      }
      this.setText(this.targetLabelEl, hud.targetHint.label);
      this.setText(this.targetDistEl, `${Math.max(0, Math.round(hud.targetHint.distance))}m`);
    } else if (this.lastTargetCompassClass !== 'target-compass hidden') {
      this.lastTargetCompassClass = 'target-compass hidden';
      this.targetCompassEl.className = 'target-compass hidden';
    }
    this.hudGuideBtn.classList.toggle('hidden', Boolean(hud.cutscene?.active) || hideSkippedIntroText || hud.prologueStage !== null);
    this.setText(this.objectiveEl, '');

    this.setText(this.almondLabelEl, t.itemAlmond);
    this.setText(this.medkitLabelEl, t.itemMedkit);
    this.setText(this.batteryLabelEl, t.itemCell);

    // Glitch tear FX (diff-cached to avoid unnecessary per-frame style mutations)
    const nextGlitchOpacity = Math.min(0.85, hud.glitchIntensity * 0.9).toFixed(3);
    if (nextGlitchOpacity !== this.lastGlitchOpacity) {
      this.lastGlitchOpacity = nextGlitchOpacity;
      this.glitchLayer.style.opacity = nextGlitchOpacity;
    }
    const nextGlitchTearing = hud.glitchIntensity > 0.16;
    if (nextGlitchTearing !== this.lastGlitchTearing) {
      this.lastGlitchTearing = nextGlitchTearing;
      this.glitchLayer.classList.toggle('tearing', nextGlitchTearing);
    }

    // Optional toggles (Minimap defaults ON for clarity; EMF/Minimap revealed during walkthrough)
    const showEmfPanel = Boolean(this.settings.showEmf) || this.wtForcePanel === 'emf' || this.wtForcePanel === 'both';
    const showMapPanel = Boolean(this.settings.showMinimap) || this.wtForcePanel === 'minimap' || this.wtForcePanel === 'both';
    this.emfPanelEl.classList.toggle('hidden', !showEmfPanel);
    this.minimapWrapEl.classList.toggle('hidden', !showMapPanel);

    if (showEmfPanel) {
      this.setText(this.emfStatusEl, hud.emfDanger ? t.emfInterference : t.emfNominal);
      const nextColor = hud.emfDanger ? 'var(--accent-danger)' : 'var(--text-muted)';
      if (this.emfStatusEl.style.color !== nextColor) {
        this.emfStatusEl.style.color = nextColor;
      }
      const activeBars = Math.round(hud.emfValue * 5);
      for (let i = 0; i < this.emfBars.length; i++) {
        const nextBarClass =
          i < activeBars
            ? hud.emfDanger
              ? 'emf-bar active-danger'
              : 'emf-bar active-safe'
            : 'emf-bar';
        if (this.lastEmfBarClasses[i] !== nextBarClass) {
          this.lastEmfBarClasses[i] = nextBarClass;
          this.emfBars[i].className = nextBarClass;
        }
      }

      const deg = Math.round((hud.exitAngleRad * 180) / Math.PI);
      const rotStr = `rotate(${deg}deg)`;
      if (this.emfArrowEl.style.display !== 'inline-block') {
        this.emfArrowEl.style.display = 'inline-block';
      }
      if (this.lastEmfArrowRot !== rotStr) {
        this.lastEmfArrowRot = rotStr;
        this.emfArrowEl.style.transform = rotStr;
      }
      this.setText(this.emfDistEl, `${Math.round(hud.exitDistance)}m`);
    }

    // Prompt
    if (hud.promptText) {
      this.setText(this.promptEl, adaptMobileText(hud.promptText));
      this.promptEl.classList.remove('hidden');
    } else {
      this.promptEl.classList.add('hidden');
    }

    // Cutscene film overlay, optical screen blur & HUD dimming during multi-perspective fall
    const inCutscene = Boolean(hud.cutscene?.active);
    this.filmOverlayEl.classList.toggle('hidden', !inCutscene);
    this.hudLayer.classList.toggle('hidden', inCutscene && hud.cutscene.phase !== 'ground_recovery');
    const gameCanvas = document.getElementById('game-canvas') as HTMLElement | null;
    if (gameCanvas) {
      const nextFilter = !this.touchEnabled && hud.cutsceneBlurPx > 0.15 ? `blur(${hud.cutsceneBlurPx}px)` : '';
      if (gameCanvas.style.filter !== nextFilter) {
        gameCanvas.style.filter = nextFilter;
      }
    }
    if (inCutscene) {
      this.filmOverlayEl.style.opacity = String(Math.max(0.25, hud.cutscene.filmFlashAlpha));
      this.setText(this.filmKickerEl, `${t.cutsceneKicker} // ${hud.level.code}`);
      this.setText(
        this.filmSubEl,
        hud.cutscene.phase === 'noclip_breach'
          ? hud.cutscene.variant === 'la_road'
            ? t.cutsceneSubRoadFreeze
            : t.cutsceneSubCityFall
          : hud.cutscene.phase === 'reality_descent'
            ? t.cutsceneSubMemories
            : t.cutsceneSubWake,
      );
      this.filmSkipEl.classList.add('hidden');
      this.setText(this.filmSkipEl, t.cutsceneSkip);
    }

    // Subtle cinematic intro captions for Scenes 1–8 (`intro` & `level0_landing`), omitted if skipped directly to collapsing corridor
    const inResidentialIntro = hud.prologueStage === 'intro' || hud.prologueStage === 'level0_landing';
    this.nostalgicEl.classList.toggle('hidden', !inResidentialIntro || Boolean(hud.introSkipped));
    if (inResidentialIntro && !hud.introSkipped) {
      const s = hud.introScene ?? 1;
      const kickers: Record<number, string> = {
        1: 'LOS ANGELES // LATE EVENING — OAKRIDGE',
        2: 'OAKRIDGE RESIDENCE // MAIN LOBBY',
        3: 'APARTMENT 1B // ENTRYWAY',
        4: 'APARTMENT 1B // KITCHEN & LIVING ROOM',
        5: 'APARTMENT 1B // 22:18',
        6: 'CONNECTING HALLWAY // 60 HZ',
        7: 'CONNECTING HALLWAY // BREACH',
        8: 'LEVEL 0 // THE LOBBY',
      };
      const captions: Record<number, string> = {
        1: 'Late evening over Los Angeles—the river gleaming beneath the skyline down toward quiet Oakridge Street.',
        2: 'Front door clicks open. Mailboxes along the wall, dim lobby sconces, apartment 1B down the hall.',
        3: 'Familiar walls, dropped keys, coat on the rack. Finally home after a long evening on campus.',
        4: 'Tap water from the sink, a warm lamp in the living room, textbooks still waiting on the table.',
        5: 'A brief dip in the living room bulb... and a muffled thud somewhere down the dark hall.',
        6: 'The hallway light came on by itself. The bathroom door sits cracked open. The hall looks longer than before.',
        7: 'Soft hardwood splinters underfoot—falling straight through the floor toward humming yellow light.',
        8: 'The street and apartment are gone. Damp yellow carpet and endless 60 Hz fluorescent lights.',
      };
      this.setText(this.laKickerEl, kickers[s] ?? t.laKicker);
      this.setText(this.laBodyEl, captions[s] ?? t.laMonologue);
      const canSkipToCorridor = hud.prologueStage === 'intro' && hud.elapsedSeconds < 122.0;
      const req = hud.introSkipRequired ?? 1;
      const votes = hud.introSkipVotes ?? 0;
      this.laSkipEl.classList.toggle('hidden', !canSkipToCorridor || this.touchEnabled);
      this.setText(
        this.laSkipEl,
        req > 1 ? `[SPACE / CLICK] SKIP (${votes}/${req})` : t.laSkipHint,
      );
    }

    // Finite stamina breath gauge (subtle strip when actively exerted or exhausted)
    const showBreath = hud.stamina < 98.5 || hud.staminaExhausted;
    this.breathMeterEl.classList.toggle('visible', showBreath);
    this.breathMeterEl.classList.toggle('exhausted', hud.staminaExhausted);
    if (showBreath) {
      this.setText(this.breathLblEl, t.breathLbl);
      this.setText(this.breathValEl, `${Math.round(hud.stamina)}%`);
      const nextWidth = `${Math.max(0, Math.min(100, hud.stamina)).toFixed(1)}%`;
      if (nextWidth !== this.lastBreathWidth) {
        this.lastBreathWidth = nextWidth;
        this.breathFillEl.style.width = nextWidth;
      }
    }

    // Organic physiological warnings + Cooperative Console status
    const warnings: string[] = [];
    if ((hud.coopConsolesTotal ?? 0) > 0 && !hud.coopConsolesUnlocked) {
      warnings.push(`SYNC CONSOLES (${hud.coopConsolesActive ?? 0}/${hud.coopConsolesTotal})`);
    }
    if (hud.localDowned) warnings.push(this.touchEnabled ? 'DOWNED — NEED REVIVE [PING]' : 'DOWNED — NEED REVIVE [E]');
    if (hud.health < hud.maxHealth) warnings.push(hud.health <= 1 ? t.criticalTrauma : t.injured);
    if (hud.staminaExhausted) warnings.push(t.exhausted);
    else if (hud.stamina < 30) warnings.push(t.winded);
    if (hud.sanity < 45) warnings.push(t.disoriented);
    if (hud.battery < 18 && hud.flashlightOn) warnings.push(t.lowCell);
    this.setText(this.camConditionEl, warnings.join(' • '));

    // Squad Co-Op HUD Roster (only mutate DOM when squad state changes)
    const hasSquad = Boolean(hud.coopPlayers && hud.coopPlayers.length > 0 && hud.coopRoomCode);
    this.squadHudEl.classList.toggle('hidden', !hasSquad);
    if (hasSquad && hud.coopPlayers) {
      const chatAllowed = !crazyGames.isChatDisabled();
      const pingHint = chatAllowed ? (this.touchEnabled ? ' · TAP PING' : ' · [T] PING') : '';
      const squadSig = `${hud.coopRoomCode}|${pingHint}|${hud.coopPlayers
        .map((p) => `${p.id}:${p.name}:${p.suitColor}:${p.health}/${p.maxHealth}:${Boolean(p.downed)}:${Boolean(p.dead)}:${Boolean(p.isHost)}`)
        .join(',')}`;
      if (squadSig !== this.lastSquadSig) {
        this.lastSquadSig = squadSig;
        this.squadHudEl.innerHTML =
          `<div style="font-family:var(--font-mono);font-size:10px;opacity:0.75;margin-bottom:2px;">SQUAD ${hud.coopRoomCode} (${hud.coopPlayers.length}/4)${pingHint}</div>` +
          hud.coopPlayers
            .map((p) => {
              const spec = SUIT_COLOR_CATALOG[p.suitColor] ?? SUIT_COLOR_CATALOG.yellow;
              const hpStr = p.dead ? 'DEAD' : p.downed ? 'DOWN' : `${p.health}/${p.maxHealth}HP`;
              const isOut = Boolean(p.downed || p.dead);
              return `<div class="coop-hud-member ${isOut ? 'downed' : ''}" style="border-left-color:${spec.cssHex};">
                <span>${this.escapeHtml(p.name)}${p.isHost ? ' ★' : ''}</span>
                <span style="opacity:${p.dead ? '0.92;color:#f87171' : '0.8'};">${hpStr}</span>
              </div>`;
            })
            .join('');
      }
    } else if (this.lastSquadSig) {
      this.lastSquadSig = '';
    }

    const passiveCutscene =
      hud.prologueStage === 'intro' ||
      hud.prologueStage === 'level0_landing' ||
      Boolean(hud.cutscene?.active);

    if (this.touchEnabled) {
      const canSkipCutsceneNow =
        (hud.prologueStage === 'intro' && hud.elapsedSeconds < 122.0) || inCutscene;
      this.touchCutsceneBarEl.classList.toggle('hidden', !passiveCutscene || !canSkipCutsceneNow);
      if (canSkipCutsceneNow) {
        const req = hud.introSkipRequired ?? 1;
        const votes = hud.introSkipVotes ?? 0;
        this.setText(
          this.touchSkipBtn,
          req > 1 && hud.prologueStage === 'intro' ? `SKIP (${votes}/${req}) >>` : 'SKIP >>',
        );
      }

      this.touchLayer.classList.toggle('touch-in-cutscene', passiveCutscene);
      if (passiveCutscene) {
        const ctrl = this.engine.getPlayerController();
        ctrl.setTouchMove(0, 0);
        ctrl.setTouchSprint(false);
      } else {
        const touchStates = this.engine.getPlayerController().getTouchStates();
        this.touchSprintBtn.classList.toggle('is-active', touchStates.sprint);
        this.setText(this.touchSprintBtn, touchStates.sprint ? 'RUN ON' : 'RUN');
        this.touchCrouchBtn.classList.toggle('is-active', hud.isCrouching);
        this.setText(this.touchCrouchBtn, hud.isCrouching ? 'CROUCH ON' : 'CROUCH');
        this.touchLightBtn.classList.toggle('is-active', hud.flashlightOn);
        this.setText(
          this.touchLightBtn,
          hud.flashlightOn ? `LIGHT ${Math.round(hud.battery)}%` : 'LIGHT',
        );
        this.touchEmfBtn.classList.toggle('is-active', Boolean(this.settings.showEmf));
        this.touchMapBtn.classList.toggle('is-active', Boolean(this.settings.showMinimap));
        this.touchPingBtn.classList.toggle('hidden', !hasSquad || crazyGames.isChatDisabled());
        this.touchPingBtn.classList.toggle('is-alert', Boolean(hud.localDowned));
        this.setText(this.touchPingBtn, hud.localDowned ? 'SOS PING' : 'PING');

        const pLower = (hud.promptText ?? '').toLowerCase();
        let useLbl: string = t.touchUse;
        if (pLower.includes('revive')) useLbl = 'REVIVE';
        else if (pLower.includes('exit') || pLower.includes('escape')) useLbl = 'EXIT';
        else if (pLower.includes('door') || pLower.includes('gate') || pLower.includes('open')) useLbl = 'OPEN';
        else if (pLower.includes('fuse') || pLower.includes('almond') || pLower.includes('medkit') || pLower.includes('battery') || pLower.includes('key') || pLower.includes('pick') || pLower.includes('collect') || pLower.includes('valve')) useLbl = 'TAKE';
        else if (pLower.includes('console') || pLower.includes('breaker') || pLower.includes('switch')) useLbl = 'SYNC';
        else if (pLower.includes('hide') || pLower.includes('locker')) useLbl = 'HIDE';
        else if (pLower.includes('note') || pLower.includes('read')) useLbl = 'READ';
        this.setText(this.touchUseBtn, useLbl);
        this.touchUseBtn.classList.toggle('is-prompt-ready', Boolean(hud.promptText));
      }
    }

    const showTacticalTip =
      this.overlay === 'hud' &&
      hud.prologueStage !== 'intro' &&
      hud.prologueStage !== 'level0_landing' &&
      !hud.cutscene.active &&
      Boolean(hud.tacticalTip);
    if (showTacticalTip && hud.tacticalTip) {
      this.setText(this.tacticalTipEl, adaptMobileText(hud.tacticalTip));
    }
    this.tacticalTipEl.classList.toggle('hidden', !showTacticalTip);

    const showPointerHint =
      this.overlay === 'hud' &&
      !this.touchEnabled &&
      hud.prologueStage !== 'intro' &&
      hud.prologueStage !== 'level0_landing' &&
      !hud.cutscene.active &&
      (Boolean(hud.onboardingHint) || !hud.pointerLocked);
    if (showPointerHint) {
      this.setText(
        this.pointerHintEl,
        hud.onboardingHint ?? 'Click viewport to lock mouse · [Esc] Pause & Settings',
      );
    }
    this.pointerHintEl.classList.toggle('hidden', !showPointerHint);

    this.setText(this.almondCountEl, String(hud.inventory.almondWater));
    this.setText(this.medkitCountEl, String(hud.inventory.medkits));
    this.setText(this.batteryCountEl, String(hud.inventory.batteries));
    this.slotAlmondBtn.classList.toggle(
      'is-needed',
      this.touchEnabled && hud.inventory.almondWater > 0 && (hud.sanity < 45 || hud.staminaExhausted),
    );
    this.slotMedkitBtn.classList.toggle(
      'is-needed',
      this.touchEnabled && hud.inventory.medkits > 0 && hud.health < hud.maxHealth,
    );
    this.slotBatteryBtn.classList.toggle(
      'is-needed',
      this.touchEnabled && hud.inventory.batteries > 0 && hud.battery < 22,
    );

    const nextDmg = (hud.damageFlash * 0.78).toFixed(3);
    if (nextDmg !== this.lastDamageOpacity) {
      this.lastDamageOpacity = nextDmg;
      this.damageVig.style.opacity = nextDmg;
    }
    const nextSanity = Math.max(hud.sanityGlitch * 0.85, hud.glitchIntensity * 0.45).toFixed(3);
    if (nextSanity !== this.lastSanityOpacity) {
      this.lastSanityOpacity = nextSanity;
      this.sanityVig.style.opacity = nextSanity;
    }
  }

  showLorePopup(title: string, text: string): void {
    const t = getUiStrings(this.settings.language);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.engine.setMode('paused');
    this.loreHost.innerHTML = `
      <div class="lore-modal interactive">
        <div class="lore-card">
          <div class="menu-kicker">${title}</div>
          <p>${text}</p>
          <button class="btn btn-primary" id="btn-close-lore" type="button">
            <span>${t.storeArchiveBtn}</span>
            <span class="btn-tag">[CLICK]</span>
          </button>
        </div>
      </div>
    `;
    this.loreHost.querySelector('#btn-close-lore')?.addEventListener('click', () => {
      this.loreHost.innerHTML = '';
      this.engine.setMode('playing');
    });
  }

  private setOverlayMode(next: ActiveOverlay): void {
    if (next !== 'settings') {
      this.cancelKeybindCapture();
    }
    if (next !== 'coop' && next !== 'join_party') {
      this.hazmatShowcase.detachAndDispose();
    }
    this.overlay = next;
    this.overlayOpenedAt = performance.now();
    const isHud = next === 'hud';
    this.hudLayer.classList.toggle('hidden', !isHud);
    if (!isHud) {
      if (this.wtActive) {
        this.finishWalkthrough(false);
      }
      this.filmOverlayEl.classList.add('hidden');
      this.nostalgicEl.classList.add('hidden');
      const ctrl = this.engine.getPlayerController();
      ctrl.setTouchMove(0, 0);
      ctrl.setTouchSprint(false);
      const gameCanvas = document.getElementById('game-canvas') as HTMLElement | null;
      if (gameCanvas) gameCanvas.style.filter = '';
    }
    const pauseBgRender =
      next === 'coop' ||
      next === 'join_party' ||
      next === 'play' ||
      next === 'resume' ||
      next === 'atlas' ||
      next === 'settings' ||
      next === 'controls';
    this.engine.setBackgroundRenderPaused(pauseBgRender);
    this.syncAutoTouchMode();
    if (isHud) {
      this.modalHost.innerHTML = '';
      this.syncHudKeyLabels();
    }
  }

  private cancelKeybindCapture(): void {
    this.cleanupKeybindCapture?.();
    this.cleanupKeybindCapture = null;
    this.listeningBindAction = null;
  }

  private syncHudKeyLabels(): void {
    const binds = normalizeKeyBindings(this.settings.keybinds);
    const kMove = `${formatKeyCodeLabel(binds.moveForward)}${formatKeyCodeLabel(binds.moveLeft)}${formatKeyCodeLabel(binds.moveBackward)}${formatKeyCodeLabel(binds.moveRight)}`;
    const kSprint = formatKeyCodeLabel(binds.sprint);
    const kFlash = formatKeyCodeLabel(binds.flashlight);
    const kUse = formatKeyCodeLabel(binds.interact);
    const kCrouch = formatKeyCodeLabel(binds.crouch);
    const kEmf = formatKeyCodeLabel(binds.emf);
    const kMap = formatKeyCodeLabel(binds.minimap);
    const kDrink = formatKeyCodeLabel(binds.almondWater);
    const kMed = formatKeyCodeLabel(binds.medkit);
    const kBat = formatKeyCodeLabel(binds.battery);

    if (this.emfKeySpanEl) this.emfKeySpanEl.textContent = `EMF [${kEmf}]`;
    if (this.cellKeySpanEl) this.cellKeySpanEl.textContent = `CELL [${kFlash} / RMB]`;
    if (this.keyAlmondEl) this.keyAlmondEl.textContent = `[${kDrink}]`;
    if (this.keyMedkitEl) this.keyMedkitEl.textContent = `[${kMed}]`;
    if (this.keyBatteryEl) this.keyBatteryEl.textContent = `[${kBat}]`;
    if (this.controlsStripEl) {
      this.controlsStripEl.textContent = `[${kMove}] Move · [${kSprint}] Run · [${kFlash} / RMB] Light · [${kUse}] Use · [${kCrouch}] Crouch · [${kEmf}] EMF · [${kMap}] Map · [Esc] Menu`;
    }
  }

  /**
   * Persists active SaveData AND synchronizes only the matching Solo OR Party SaveSlotRecord
   * without cross-contaminating Solo and Party progression.
   * Party progression is also persisted authoritatively on the multiplayer backend.
   */
  persistActiveSave(): void {
    const coop = this.engine.getCoopState();
    // Guests joining a friend's party follow the host's authoritative save without overwriting their own saves.
    if (coop.active && !coop.isHost) {
      return;
    }

    const activeId = (coop.active && coop.partySaveId) ? coop.partySaveId : this.save.activeSlotId;
    if (!activeId) {
      if (!coop.active) {
        writeSaveData(this.save);
        try {
          crazyGames.setDataItem('backrooms_archive_100_solo_v3', JSON.stringify(this.save));
        } catch {
          // ignore
        }
      }
      return;
    }

    const soloHit = loadSoloSaveSlots().find((s) => s.slotId === activeId);
    const partyHit = loadPartySaveSlots().find((s) => s.slotId === activeId);
    const existing = coop.active ? partyHit : (soloHit ?? partyHit);
    if (!existing) {
      if (!coop.active) writeSaveData(this.save);
      return;
    }

    const isParty = (existing.saveCategory ?? (existing.sessionMode === 'multiplayer' ? 'party' : 'solo')) === 'party';
    // Prevent Solo state from writing to a Party slot or vice versa
    if (coop.active && !isParty) return;

    const activeLvl = this.engine.getActiveLevelId();
    const cp = activeLvl >= 0 ? this.engine.captureCheckpoint() : null;
    const members = isParty && coop.active
      ? coop.players.filter((p) => p.connected).map((p) => p.name)
      : existing.partyMembers;

    const nextSave: SaveData = {
      ...this.save,
      activeSlotId: existing.slotId,
      currentLevel: activeLvl >= 0 ? activeLvl : this.save.currentLevel,
      highestUnlocked: Math.max(existing.saveData.highestUnlocked, this.save.highestUnlocked),
      completedLevels: [...this.save.completedLevels],
      discoveredNotes: [...this.save.discoveredNotes],
      collectedRelics: [...this.save.collectedRelics],
      inventory: { ...this.save.inventory },
      playerName: this.save.playerName ?? existing.hostName,
      suitColor: this.save.suitColor ?? existing.saveData.suitColor ?? 'yellow',
    };

    const now = Date.now();
    const updatedRecord = upsertSaveSlot({
      ...existing,
      saveCategory: isParty ? 'party' : 'solo',
      sessionMode: isParty ? 'multiplayer' : 'singleplayer',
      hostName: this.save.playerName ?? existing.hostName,
      partyMembers: members,
      partyRoomCode: isParty ? (coop.active ? coop.roomCode : existing.partyRoomCode) : undefined,
      saveData: nextSave,
      checkpoint: cp ?? existing.checkpoint,
      lastPlayedAt: now,
    });

    if (isParty) {
      void saveAuthoritativePartyState(
        {
          saveId: updatedRecord.slotId,
          partyCode: updatedRecord.partyRoomCode,
          title: updatedRecord.slotName,
          levelId: updatedRecord.saveData.currentLevel,
          levelSeed: updatedRecord.checkpoint?.levelSeed ?? this.engine.getCurrentLevelSeed(),
          playMode: updatedRecord.saveData.playMode,
          elapsedSec: this.engine.getRunElapsed(),
          checkpoint: updatedRecord.checkpoint ?? null,
          updatedAt: now,
        },
        this.engine.getCoopTransport(),
      );
    } else {
      writeSaveData(nextSave);
      try {
        crazyGames.setDataItem(
          'backrooms_archive_100_solo_v3',
          JSON.stringify({
            ...nextSave,
            soloSlots: loadSoloSaveSlots().slice(0, 6),
          }),
        );
      } catch {
        // ignore
      }
    }
  }

  private applySaveSlotToActive(slot: SaveSlotRecord): void {
    const src = slot.saveData;
    const nextSave = createDefaultSave();
    nextSave.activeSlotId = slot.slotId;
    nextSave.playMode = src.playMode;
    nextSave.difficulty = src.difficulty;
    nextSave.currentLevel = src.currentLevel;
    nextSave.highestUnlocked = Math.max(src.highestUnlocked, src.currentLevel);
    nextSave.unlockAllExplorer = this.save.unlockAllExplorer || src.playMode === 'test';
    nextSave.completedLevels = [...src.completedLevels];
    nextSave.discoveredNotes = [...src.discoveredNotes];
    nextSave.collectedRelics = [...src.collectedRelics];
    nextSave.inventory = { ...src.inventory };
    nextSave.totalDeaths = src.totalDeaths;
    nextSave.totalEscapes = src.totalEscapes;
    nextSave.bestRunSeconds = src.bestRunSeconds;
    nextSave.playerName = this.save.playerName || src.playerName || slot.hostName;
    nextSave.suitColor = this.save.suitColor || src.suitColor || 'yellow';

    this.save = nextSave;
    writeSaveData(this.save);
    this.engine.updateSaveRef(this.save);
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private safeAvatarUrl(url?: string | null): string | null {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (/^https:\/\/[a-z0-9.-]+/i.test(trimmed)) return trimmed;
    return null;
  }

  showTitle(): void {
    this.pendingSaveHostSlot = null;
    this.setOverlayMode('title');
    this.engine.loadLevelPreview(0);
    this.engine.resetMenuTransition();

    this.modalHost.innerHTML = `
      <div class="horror-title-backdrop interactive" id="title-backdrop">
        <div class="horror-rec-badge">
          <span class="rec-dot"></span>
          <span>LEVEL 00 // 00:00:00:00</span>
        </div>

        <div class="title-stage">
          <div class="title-serial">M.E.G. ARCHIVE // RECOVERED TAPE</div>
          <h1 class="scary-title">THE BACKROOMS</h1>
          <div class="title-rule"></div>
          <p class="horror-subtitle">600 million square miles of randomly segmented empty rooms.</p>

          <nav class="horror-menu-btns" aria-label="Main Menu">
            <button class="horror-btn" id="btn-main-start" type="button">
              <span class="horror-btn-label">START</span>
            </button>

            <button class="horror-btn" id="btn-main-party" type="button">
              <span class="horror-btn-label">PARTY</span>
            </button>
          </nav>
          <div style="margin-top:14px;display:flex;gap:14px;flex-wrap:wrap;">
            <button class="quiet-link" id="btn-main-hub" type="button">SAVED GAMES & SETTINGS</button>
          </div>
        </div>

        <div class="title-corner-stamp">ARCHIVE EDITION</div>
      </div>
    `;

    let navigating = false;
    this.modalHost.querySelector('#btn-main-start')?.addEventListener('click', () => {
      if (navigating) return;
      navigating = true;
      this.engine.triggerMenuEnterTransition();
      window.requestAnimationFrame(() => {
        if (this.overlay !== 'title') return;
        if (this.engine.getCoopState().active) {
          this.engine.leaveCoopRoom();
        }
        const soloSlots = loadSoloSaveSlots();
        const latestSolo =
          soloSlots.find((s) => s.slotId === this.save.activeSlotId) ?? soloSlots[0] ?? null;
        if (latestSolo) {
          this.applySaveSlotToActive(latestSolo);
          this.save.playMode = latestSolo.saveData.playMode;
          this.save.difficulty = latestSolo.saveData.difficulty;
          this.engine.resetRunTimer();
          this.setOverlayMode('hud');
          const targetLvl = Math.max(0, Math.min(30, latestSolo.saveData.currentLevel));
          const cp =
            latestSolo.checkpoint && latestSolo.checkpoint.levelId === targetLvl
              ? latestSolo.checkpoint
              : null;
          this.engine.startLevel(targetLvl, false, false, cp?.levelSeed, cp);
          return;
        }
        this.save.playMode = 'story';
        this.save.difficulty = 'survival';
        const newSlot = createNewSoloSaveSlot({
          hostName: this.save.playerName ?? 'Operative',
          suitColor: this.save.suitColor ?? 'yellow',
          playMode: 'story',
          initialLevel: 0,
          carryMetaFrom: this.save,
        });
        this.applySaveSlotToActive(newSlot);
        this.engine.resetRunTimer();
        this.setOverlayMode('hud');
        this.engine.startLevel(0, false, true);
      });
    });

    this.modalHost.querySelector('#btn-main-party')?.addEventListener('click', () => {
      if (navigating) return;
      navigating = true;
      this.returnToAfterModal = 'title';
      this.pendingSaveHostSlot = null;
      this.selectedCoopStartLevel = 0;
      this.showCoopLobby();
    });

    this.modalHost.querySelector('#btn-main-hub')?.addEventListener('click', () => {
      if (navigating) return;
      navigating = true;
      this.returnToAfterModal = 'title';
      this.showPlayScreen();
    });
  }

  showResumeScreen(): void {
    this.setOverlayMode('resume');
    this.engine.loadLevelPreview(0);

    const { corrupted } = loadSaveSlotsResult();
    const soloSlots = loadSoloSaveSlots();
    const partySlots = loadPartySaveSlots();
    const isPartyTab = this.resumeCategoryTab === 'party';
    const activeSlots = isPartyTab ? partySlots : soloSlots;

    const renderCard = (slot: SaveSlotRecord) => {
      const sData = slot.saveData;
      const lvlNum = Math.max(0, Math.min(30, sData.currentLevel));
      const def = getLevelDefinition(lvlNum);
      const dtStr = new Date(slot.lastPlayedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const partyCount =
        isPartyTab && slot.partyMembers.length > 1 ? ` · ${slot.partyMembers.length} players` : '';
      const isEditing = this.editingRenameSlotId === slot.slotId;
      const isConfirmDel = this.pendingDeleteSlotId === slot.slotId;

      return `
        <div class="save-slot-card save-slot-row ${isPartyTab ? 'is-multiplayer' : ''}" data-slot-id="${slot.slotId}">
          <div class="save-row-main">
            <div class="save-slot-title-wrap">
              ${
                isEditing
                  ? `<input class="coop-input rename-slot-inp" data-rename-inp="${slot.slotId}" type="text" maxlength="28" value="${this.escapeHtml(slot.slotName)}" style="width:190px;padding:4px 8px;font-size:12px;" />
                     <button class="btn btn-sm btn-primary" data-act="save-rename" data-id="${slot.slotId}" type="button">SAVE</button>`
                  : `<span class="save-slot-title">${this.escapeHtml(slot.slotName)}</span>`
              }
            </div>
            <div class="save-slot-meta">
              <span><strong>Level ${lvlNum}</strong> — ${this.escapeHtml(def.name)}${partyCount} · ${dtStr}</span>
            </div>
          </div>
          <div class="save-slot-actions">
            ${
              isPartyTab
                ? `<button class="btn btn-sm btn-primary" data-act="resume-party" data-id="${slot.slotId}" type="button">
                    <span>PLAY PARTY</span>
                    <span class="btn-tag">LVL ${lvlNum}</span>
                  </button>`
                : `<button class="btn btn-sm btn-primary" data-act="resume-solo" data-id="${slot.slotId}" type="button">
                    <span>PLAY</span>
                    <span class="btn-tag">LVL ${lvlNum}</span>
                  </button>`
            }
            ${
              !isEditing
                ? `<button class="btn btn-sm" data-act="rename" data-id="${slot.slotId}" type="button">RENAME</button>`
                : ''
            }
            <button class="btn btn-sm btn-danger" data-act="delete" data-id="${slot.slotId}" type="button">
              ${isConfirmDel ? 'CONFIRM?' : 'DELETE'}
            </button>
          </div>
        </div>
      `;
    };

    const cardsHtml =
      activeSlots.length === 0
        ? `<div class="side-dossier" style="text-align:center; padding:22px;">
            <div style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted);">
              ${isPartyTab ? 'No Party saves yet.' : 'No Solo saves yet.'}
            </div>
          </div>`
        : activeSlots.map(renderCard).join('');

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:720px;">
          <div class="menu-header-bar">
            <div>
              <h2 class="menu-title">SAVED GAMES</h2>
            </div>
            <button class="btn btn-sm" id="btn-resume-back" type="button">← BACK</button>
          </div>

          <div class="save-tabs-bar">
            <div class="save-tabs" role="tablist" aria-label="Save Categories">
              <button class="save-tab ${!isPartyTab ? 'active' : ''}" id="tab-solo-games" type="button" role="tab" aria-selected="${!isPartyTab}">
                SOLO (${soloSlots.length})
              </button>
              <button class="save-tab party-tab ${isPartyTab ? 'active' : ''}" id="tab-party-games" type="button" role="tab" aria-selected="${isPartyTab}">
                PARTY (${partySlots.length})
              </button>
            </div>
            ${
              isPartyTab
                ? `<button class="btn btn-sm btn-primary" id="btn-new-party-slot" type="button">+ NEW PARTY</button>`
                : `<button class="btn btn-sm btn-primary" id="btn-new-solo-slot" type="button">+ NEW SOLO</button>`
            }
          </div>

          ${
            corrupted
              ? `<div class="keybind-conflict-banner" style="margin-bottom:10px;">
                  Recovered a corrupted save safely.
                </div>`
              : ''
          }

          <div class="save-slots-list">${cardsHtml}</div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-resume-back')?.addEventListener('click', () => {
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showPlayScreen();
    });

    this.modalHost.querySelector('#tab-solo-games')?.addEventListener('click', () => {
      this.resumeCategoryTab = 'solo';
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showResumeScreen();
    });

    this.modalHost.querySelector('#tab-party-games')?.addEventListener('click', () => {
      this.resumeCategoryTab = 'party';
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showResumeScreen();
    });

    this.modalHost.querySelector('#btn-new-solo-slot')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.pendingSaveHostSlot = null;
      const newSlot = createNewSoloSaveSlot({
        hostName: this.save.playerName ?? 'Operative',
        suitColor: this.save.suitColor ?? 'yellow',
        playMode: 'story',
        initialLevel: 0,
        carryMetaFrom: this.save,
      });
      this.applySaveSlotToActive(newSlot);
      this.save.playMode = 'story';
      this.save.difficulty = 'survival';
      this.engine.resetRunTimer();
      this.setOverlayMode('hud');
      this.engine.startLevel(0, false, true);
    });

    this.modalHost.querySelector('#btn-new-party-slot')?.addEventListener('click', () => {
      this.pendingSaveHostSlot = null;
      this.selectedCoopStartLevel = 0;
      this.returnToAfterModal = 'resume';
      const code = this.engine.createCoopRoom(
        this.save.playerName ?? 'Operative',
        this.save.suitColor ?? 'yellow',
        0,
      );
      this.showNotification(`Created new Party Lobby (${code})`);
      this.showCoopLobby();
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        const id = btn.dataset.id ?? '';
        const slot = activeSlots.find((s) => s.slotId === id);
        if (!slot) return;

        if (act === 'resume-solo') {
          this.pendingDeleteSlotId = null;
          this.editingRenameSlotId = null;
          this.pendingSaveHostSlot = null;
          if (this.engine.getCoopState().active) {
            this.engine.leaveCoopRoom();
          }
          this.applySaveSlotToActive(slot);
          this.save.playMode = slot.saveData.playMode;
          this.save.difficulty = slot.saveData.difficulty;
          this.engine.resetRunTimer();
          this.setOverlayMode('hud');

          const targetLvl = Math.max(0, Math.min(30, slot.saveData.currentLevel));
          const cp = slot.checkpoint && slot.checkpoint.levelId === targetLvl ? slot.checkpoint : null;
          this.engine.startLevel(targetLvl, false, false, cp?.levelSeed, cp);
          this.showNotification(`Resumed ${slot.slotName} (Level ${targetLvl})`);
          return;
        }

        if (act === 'resume-party') {
          void (async () => {
            this.pendingDeleteSlotId = null;
            this.editingRenameSlotId = null;
            let resolvedSlot = slot;
            const backendRec = await loadAuthoritativePartyState(
              slot.slotId,
              slot.partyRoomCode,
              this.engine.getCoopTransport(),
            );
            if (backendRec && backendRec.updatedAt >= slot.lastPlayedAt) {
              const mergedSave: SaveData = {
                ...slot.saveData,
                currentLevel: backendRec.levelId,
                highestUnlocked: Math.max(slot.saveData.highestUnlocked, backendRec.levelId),
                playMode: backendRec.playMode ?? slot.saveData.playMode,
              };
              resolvedSlot = upsertSaveSlot({
                ...slot,
                saveCategory: 'party',
                sessionMode: 'multiplayer',
                saveData: mergedSave,
                checkpoint: backendRec.checkpoint ?? slot.checkpoint,
                lastPlayedAt: backendRec.updatedAt,
              });
            }

            this.applySaveSlotToActive(resolvedSlot);
            const targetLvl = Math.max(0, Math.min(30, resolvedSlot.saveData.currentLevel));
            const cp =
              resolvedSlot.checkpoint && resolvedSlot.checkpoint.levelId === targetLvl
                ? resolvedSlot.checkpoint
                : null;
            this.selectedCoopStartLevel = targetLvl;
            this.pendingSaveHostSlot = resolvedSlot;
            this.returnToAfterModal = 'resume';
            const code = this.engine.createCoopRoom(
              this.save.playerName ?? resolvedSlot.hostName,
              this.save.suitColor ?? resolvedSlot.saveData.suitColor ?? 'yellow',
              targetLvl,
            );
            this.engine.restoreHostSavedLobby(targetLvl, cp, cp?.levelSeed, resolvedSlot.slotId);
            this.showNotification(`Resumed ${resolvedSlot.slotName} (Level ${targetLvl}) — Invite friends with Code ${code}`);
            this.showCoopLobby();
          })();
          return;
        }

        if (act === 'rename') {
          this.editingRenameSlotId = slot.slotId;
          this.pendingDeleteSlotId = null;
          this.showResumeScreen();
          const inp = this.modalHost.querySelector(`[data-rename-inp="${slot.slotId}"]`) as HTMLInputElement | null;
          inp?.focus();
          return;
        }

        if (act === 'save-rename') {
          const inp = this.modalHost.querySelector(`[data-rename-inp="${slot.slotId}"]`) as HTMLInputElement | null;
          if (inp) {
            renameSaveSlot(slot.slotId, inp.value);
          }
          this.editingRenameSlotId = null;
          this.showResumeScreen();
          return;
        }

        if (act === 'delete') {
          if (this.pendingDeleteSlotId !== slot.slotId) {
            this.pendingDeleteSlotId = slot.slotId;
            this.showResumeScreen();
            return;
          }
          deleteSaveSlot(slot.slotId);
          if (this.save.activeSlotId === slot.slotId) {
            this.save.activeSlotId = undefined;
            writeSaveData(this.save);
          }
          this.pendingDeleteSlotId = null;
          this.showNotification(`Deleted save "${slot.slotName}"`);
          this.showResumeScreen();
        }
      });
    });
  }

  showPlayScreen(): void {
    this.setOverlayMode('play');
    this.engine.loadLevelPreview(0);

    const t = getUiStrings(this.settings.language);
    this.save.playMode = 'story';
    this.save.difficulty = 'survival';
    const soloSlots = loadSoloSaveSlots();
    const partySlots = loadPartySaveSlots();
    const latestSolo = soloSlots.find((s) => s.slotId === this.save.activeSlotId) ?? soloSlots[0] ?? null;
    const canContinueSolo = Boolean(latestSolo);
    const resumeLevel = latestSolo ? Math.max(0, Math.min(30, latestSolo.saveData.currentLevel)) : 0;
    const myColor: SuitColorId = this.save.suitColor ?? 'yellow';
    const mySpec = SUIT_COLOR_CATALOG[myColor] ?? SUIT_COLOR_CATALOG.yellow;
    const myName = this.save.playerName ?? 'Operative';
    const coop = this.engine.getCoopState();

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:780px;">
          <div class="menu-header-bar">
            <div>
              <h2 class="menu-title">SAVED GAMES & SETTINGS</h2>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="btn btn-sm" id="btn-play-settings" type="button">SETTINGS</button>
              <button class="btn btn-sm" id="btn-play-back" type="button">
                <span>← ${t.backBtn}</span>
              </button>
            </div>
          </div>

          <div class="play-hub-grid">
            <div class="play-pillar">
              <div>
                <h3 class="play-pillar-title">SOLO</h3>
              </div>

              <div class="btn-stack">
                ${
                  canContinueSolo
                    ? `<button class="btn btn-primary" id="btn-sp-continue" type="button">
                        <span>CONTINUE</span>
                        <span class="btn-tag">LVL ${resumeLevel}</span>
                      </button>`
                    : ''
                }
                <button class="btn ${!canContinueSolo ? 'btn-primary' : ''}" id="btn-sp-new" type="button">
                  <span>NEW SOLO GAME</span>
                  <span class="btn-tag">LVL 0</span>
                </button>
                <button class="btn" id="btn-sp-saves" type="button">
                  <span>SOLO SAVES (${soloSlots.length})</span>
                  <span class="btn-tag">OPEN</span>
                </button>
                <button class="btn" id="btn-sp-prologue" type="button">
                  <span>CINEMATIC STORY INTRO</span>
                  <span class="btn-tag">OAKRIDGE</span>
                </button>
              </div>
            </div>

            <div class="play-pillar">
              <div>
                <h3 class="play-pillar-title">PARTY (1–4)</h3>
              </div>

              <div class="hazmat-preview-box">
                ${
                  this.safeAvatarUrl(crazyGames.getAvatarUrl())
                    ? `<img class="cg-avatar" src="${this.escapeHtml(this.safeAvatarUrl(crazyGames.getAvatarUrl())!)}" alt="" />`
                    : ''
                }
                <span class="suit-dot" style="width:14px;height:14px;background:${mySpec.cssHex};"></span>
                <div style="font-family:var(--font-mono);font-size:11px;line-height:1.45;">
                  <div style="color:#dfd6bc;">${this.escapeHtml(myName)}</div>
                  <div style="color:${mySpec.cssHex};font-size:11px;opacity:0.86;">${mySpec.label.toUpperCase()}</div>
                </div>
              </div>

              <div class="btn-stack">
                ${
                  coop.active
                    ? `<button class="btn btn-primary" id="btn-mp-lobby" type="button">
                        <span>RETURN TO PARTY (${coop.roomCode})</span>
                        <span class="btn-tag">${coop.players.filter((p) => p.connected).length}/4</span>
                      </button>`
                    : `<button class="btn btn-primary" id="btn-mp-create-party" type="button">
                        <span>CREATE PARTY</span>
                        <span class="btn-tag">HOST</span>
                      </button>
                      ${
                        partySlots.length > 0
                          ? `<button class="btn" id="btn-mp-party-saves" type="button">
                              <span>PARTY SAVES (${partySlots.length})</span>
                              <span class="btn-tag">OPEN</span>
                            </button>`
                          : ''
                      }
                      <button class="btn" id="btn-mp-join-party" type="button">
                        <span>JOIN PARTY</span>
                        <span class="btn-tag">CODE</span>
                      </button>`
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-play-back')?.addEventListener('click', () => {
      this.showTitle();
    });

    this.modalHost.querySelector('#btn-play-settings')?.addEventListener('click', () => {
      this.returnToAfterModal = 'play';
      this.showSettings();
    });

    this.modalHost.querySelector('#btn-sp-saves')?.addEventListener('click', () => {
      this.resumeCategoryTab = 'solo';
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showResumeScreen();
    });

    this.modalHost.querySelector('#btn-mp-party-saves')?.addEventListener('click', () => {
      this.resumeCategoryTab = 'party';
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showResumeScreen();
    });

    this.modalHost.querySelector('#btn-sp-continue')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.pendingSaveHostSlot = null;
      const latest = loadSoloSaveSlots().find((s) => s.slotId === this.save.activeSlotId) ?? loadSoloSaveSlots()[0];
      if (latest) {
        this.applySaveSlotToActive(latest);
        this.save.playMode = latest.saveData.playMode;
        this.save.difficulty = latest.saveData.difficulty;
        const targetLvl = Math.max(0, Math.min(30, latest.saveData.currentLevel));
        const cp = latest.checkpoint && latest.checkpoint.levelId === targetLvl ? latest.checkpoint : null;
        this.engine.resetRunTimer();
        this.setOverlayMode('hud');
        this.engine.startLevel(targetLvl, false, false, cp?.levelSeed, cp);
        this.showNotification(`Resumed ${latest.slotName}`);
      }
    });

    this.modalHost.querySelector('#btn-sp-new')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.pendingSaveHostSlot = null;
      this.save.playMode = 'story';
      this.save.difficulty = 'survival';
      const newSlot = createNewSoloSaveSlot({
        hostName: this.save.playerName ?? 'Operative',
        suitColor: this.save.suitColor ?? 'yellow',
        playMode: 'story',
        initialLevel: 0,
        carryMetaFrom: this.save,
      });
      this.applySaveSlotToActive(newSlot);
      this.engine.resetRunTimer();
      this.setOverlayMode('hud');
      this.engine.startLevel(0, false, true);
    });

    this.modalHost.querySelector('#btn-sp-prologue')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.pendingSaveHostSlot = null;
      this.save.playMode = 'story';
      this.save.difficulty = 'survival';
      const newSlot = createNewSoloSaveSlot({
        hostName: this.save.playerName ?? 'Operative',
        suitColor: this.save.suitColor ?? 'yellow',
        playMode: 'story',
        initialLevel: 0,
        carryMetaFrom: this.save,
      });
      this.applySaveSlotToActive(newSlot);
      this.engine.resetRunTimer();
      this.setOverlayMode('hud');
      this.engine.startLevel(-2, false, true);
    });

    this.modalHost.querySelector('#btn-mp-lobby')?.addEventListener('click', () => {
      this.returnToAfterModal = 'play';
      this.showCoopLobby();
    });

    this.modalHost.querySelector('#btn-mp-create-party')?.addEventListener('click', () => {
      this.returnToAfterModal = 'play';
      this.pendingSaveHostSlot = null;
      this.selectedCoopStartLevel = 0;
      const code = this.engine.createCoopRoom(myName, myColor, 0);
      this.showNotification(`Party created — Code: ${code}`);
      this.showCoopLobby();
    });

    this.modalHost.querySelector('#btn-mp-join-party')?.addEventListener('click', () => {
      this.returnToAfterModal = 'play';
      this.joinErrorMsg = '';
      this.showJoinPartyModal();
    });
  }

  refreshCoopState(): void {
    const coop = this.engine.getCoopState();
    const pendingTransition = this.engine.getCoopPendingTransition();
    if (coop.active && !coop.inLobby) {
      if (pendingTransition) {
        if (this.overlay === 'connecting_party' || this.overlay === 'coop' || this.overlay === 'join_party') {
          this.handleCoopTransitionSync(pendingTransition);
          return;
        }
      } else if (this.overlay === 'coop' || this.overlay === 'transition' || this.overlay === 'connecting_party') {
        this.setOverlayMode('hud');
        return;
      }
    }
    if (this.overlay === 'pause') {
      this.showPause();
      return;
    }
    if (this.overlay === 'coop') {
      const focusedId = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
      if (focusedId === 'coop-name-inp' || focusedId === 'rtc-token-box') {
        return;
      }
      this.showCoopLobby();
    }
  }

  handleCoopTransitionSync(state: PendingTransitionState | null): void {
    if (!state) {
      if (this.overlay === 'transition' || this.overlay === 'connecting_party') {
        this.setOverlayMode('hud');
      }
      return;
    }
    this.engine.setMode('transition');
    this.pendingNextLevelId = state.destinationLevelId;
    this.showLevelComplete(state.completedLevelId, state.elapsed, state.destinationLevelId);
  }

  private formatJoinFailure(reason: string | undefined, code: string): string {
    if (reason === 'INVALID_CODE') {
      return 'Invalid Party Code or Invite Link — expected a 4 to 8 character room code.';
    }
    if (reason === 'ROOM_FULL') {
      return `Private lobby "${code}" is FULL (maximum 4/4 players reached).`;
    }
    if (reason === 'ROOM_CLOSED') {
      return `Private lobby "${code}" has closed or ended.`;
    }
    if (reason === 'TRANSPORT_UNAVAILABLE' || reason === 'BAD_ROOM') {
      return 'Multiplayer network transport is unavailable or offline in this browser.';
    }
    return `Unable to reach private lobby "${code}" — it may have expired, closed, or the Host is offline.`;
  }

  /**
   * Direct CrazyGames Instant Multiplayer entry (`SDK.game.isInstantMultiplayer === true`):
   * Places the user directly into a live, immediately joinable private lobby with default settings.
   */
  launchInstantMultiplayerLobby(): void {
    const current = this.engine.getCoopState();
    if (current.active && current.inLobby) {
      this.showCoopLobby();
      return;
    }
    if (current.active) {
      this.engine.leaveCoopRoom();
    }
    this.instantLaunched = true;
    this.returnToAfterModal = 'title';
    this.pendingSaveHostSlot = null;
    this.coopLobbyError = '';
    this.selectedCoopStartLevel = 0;

    const myName = crazyGames.getUsername()?.slice(0, 18) || this.save.playerName || 'Operative';
    const myColor: SuitColorId = this.save.suitColor ?? 'yellow';
    const code = this.engine.createCoopRoom(myName, myColor, 0);
    this.showNotification(`Instant Multiplayer ready — Private Lobby ${code} open (1/4)`);
    this.showCoopLobby();
  }

  /**
   * Triggered by CrazyGames `addJoinRoomListener` when a player already in-game
   * accepts a friend invitation or clicks Join on a CrazyGames friend.
   */
  handlePlatformJoinRoom(inviteParams: Record<string, string>): void {
    const raw =
      inviteParams?.room ||
      inviteParams?.roomId ||
      inviteParams?.roomName ||
      '';
    const clean = normalizePartyCode(raw);
    if (!clean || !isValidPartyCode(clean)) {
      this.joinErrorMsg = this.formatJoinFailure('INVALID_CODE', raw);
      this.returnToAfterModal = 'play';
      this.showJoinPartyModal();
      return;
    }
    void this.handleInviteLaunch(clean);
  }

  private showJoiningScreen(roomCode: string, seq: number): void {
    this.setOverlayMode('connecting_party');
    this.engine.loadLevelPreview(0);

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:560px;">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">M.E.G. SQUAD UPLINK // INVITATION LINK</div>
              <h2 class="menu-title">CONNECTING TO LOBBY</h2>
            </div>
          </div>

          <div class="coop-card" style="gap:14px;">
            <div class="lobby-status-strip">
              <span><span class="net-dot"></span>SIGNALING INVITE CHANNEL</span>
              <span style="color:var(--accent-amber);">PARTY ${this.escapeHtml(roomCode)}</span>
            </div>
            <div style="font-family:var(--font-mono);font-size:12px;line-height:1.6;color:#d6ceba;">
              Establishing connection to private Backrooms lobby <strong>${this.escapeHtml(roomCode)}</strong> and synchronizing host session state...
            </div>
            <button class="btn btn-sm" id="btn-joining-cancel" type="button">CANCEL & RETURN TO MULTIPLAYER</button>
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-joining-cancel')?.addEventListener('click', () => {
      if (this.joinAttemptSeq === seq) {
        this.joinAttemptSeq += 1;
        this.joinPending = false;
        this.engine.leaveCoopRoom();
        this.joinErrorMsg = 'Connection cancelled.';
        this.returnToAfterModal = 'play';
        this.showJoinPartyModal();
      }
    });
  }

  async handleInviteLaunch(roomCode: string): Promise<void> {
    const clean = normalizePartyCode(roomCode);
    this.joinCodeDraft = clean || roomCode.trim().toUpperCase();
    if (!isValidPartyCode(clean)) {
      this.engine.loadLevelPreview(0);
      this.joinErrorMsg = this.formatJoinFailure('INVALID_CODE', roomCode);
      this.returnToAfterModal = 'play';
      this.showJoinPartyModal();
      return;
    }

    const current = this.engine.getCoopState();
    if (current.active && current.roomCode === clean) {
      this.joinErrorMsg = '';
      this.showNotification(`Already connected to Party ${clean}`);
      if (!current.inLobby) this.setOverlayMode('hud');
      else this.showCoopLobby();
      return;
    }
    if (current.active) {
      this.engine.leaveCoopRoom();
    }

    const seq = ++this.joinAttemptSeq;
    this.joinPending = true;
    this.joinErrorMsg = '';
    this.returnToAfterModal = 'play';
    this.showJoiningScreen(clean, seq);

    const playerName = crazyGames.getUsername()?.slice(0, 18) || this.save.playerName || 'Operative';
    const res = await this.engine.joinCoopRoom(
      clean,
      playerName,
      this.save.suitColor ?? 'blue',
    );
    if (seq !== this.joinAttemptSeq) return;
    this.joinPending = false;

    if (res.ok) {
      this.joinErrorMsg = '';
      this.coopLobbyError = '';
      this.showNotification(`Joined party ${clean}`);
      if (!this.engine.getCoopState().inLobby) {
        const pending = this.engine.getCoopPendingTransition();
        if (pending) {
          this.handleCoopTransitionSync(pending);
        } else {
          this.setOverlayMode('hud');
        }
      } else {
        this.showCoopLobby();
      }
    } else {
      this.joinErrorMsg = this.formatJoinFailure(res.reason, clean);
      this.showJoinPartyModal();
    }
  }

  showJoinPartyModal(): void {
    this.setOverlayMode('join_party');

    const myColor: SuitColorId = this.save.suitColor ?? 'yellow';
    const myName = this.save.playerName ?? 'Operative';
    const swatches = Object.values(SUIT_COLOR_CATALOG);

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:620px;">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">M.E.G. SQUAD UPLINK // MAX 4 OPERATIVES</div>
              <h2 class="menu-title">JOIN PARTY</h2>
            </div>
            <button class="btn btn-sm" id="btn-join-back" type="button">← BACK</button>
          </div>

          <div class="coop-card">
            <label style="font-family:var(--font-mono);font-size:10px;opacity:0.78;" for="join-code-inp">PARTY CODE OR INVITE LINK</label>
            <input
              class="coop-input"
              id="join-code-inp"
              type="text"
              maxlength="140"
              placeholder="ENTER PARTY CODE (E.G. BK7429) OR PASTE ?room= LINK"
              value="${this.joinCodeDraft}"
              style="font-size:14px; letter-spacing:0.16em; text-transform:uppercase;"
              autocomplete="off"
            />

            ${
              this.joinErrorMsg
                ? `<div class="party-error-box" id="join-err-banner">${this.joinErrorMsg}</div>`
                : '<div class="party-error-box hidden" id="join-err-banner"></div>'
            }

            <label style="font-family:var(--font-mono);font-size:10px;opacity:0.78;" for="join-name-inp">YOUR CALLSIGN</label>
            <input class="coop-input" id="join-name-inp" type="text" maxlength="18" value="${myName}" />

            <label style="font-family:var(--font-mono);font-size:10px;opacity:0.78;">HAZMAT SUIT PREVIEW & COLOR</label>
            <div class="hazmat-showcase-wrap">
              <div class="hazmat-showcase-stage compact" id="join-hazmat-showcase" aria-label="Automatic 360-Degree 3D Hazmat Suit Preview"></div>
              <div class="hazmat-showcase-badge">360° AUTO-ROTATION // LIVE IN-GAME MODEL</div>
            </div>
            <div class="suit-swatch-row">
              ${swatches
                .map(
                  (sw) => `<button class="suit-swatch ${sw.id === myColor ? 'active' : ''}" data-join-suit="${sw.id}" type="button">
                    <span class="suit-dot" style="background:${sw.cssHex};"></span>
                    <span>${sw.id.toUpperCase()}</span>
                  </button>`,
                )
                .join('')}
            </div>

            <div class="btn-stack" style="margin-top:6px;">
              <button class="btn btn-primary" id="btn-join-submit" type="button" ${this.joinPending ? 'disabled' : ''}>
                <span>${this.joinPending ? 'CONNECTING TO PARTY...' : 'JOIN PARTY'}</span>
                <span class="btn-tag">${this.joinPending ? 'WAIT' : 'CONNECT'}</span>
              </button>
            </div>

            <details style="font-family:var(--font-mono);font-size:10px;opacity:0.84;margin-top:4px;">
              <summary style="cursor:pointer;">Manual WebRTC Fallback Token (Only if auto-crossplay is blocked)</summary>
              <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
                <textarea class="coop-input" id="join-rtc-token-box" rows="2" placeholder="Paste Host Offer token here..."></textarea>
                <button class="btn btn-sm" id="btn-join-rtc-accept" type="button">ACCEPT OFFER → GENERATE ANSWER TOKEN</button>
              </div>
            </details>
          </div>
        </div>
      </div>
    `;

    const joinStageEl = this.modalHost.querySelector('#join-hazmat-showcase') as HTMLElement | null;
    if (joinStageEl) {
      this.hazmatShowcase.attachTo(joinStageEl, myColor);
    }

    const codeInp = this.modalHost.querySelector('#join-code-inp') as HTMLInputElement;
    const nameInp = this.modalHost.querySelector('#join-name-inp') as HTMLInputElement;
    const errBox = this.modalHost.querySelector('#join-err-banner') as HTMLDivElement;

    window.setTimeout(() => codeInp?.focus(), 40);

    codeInp?.addEventListener('input', () => {
      const cleaned = normalizePartyCode(codeInp.value);
      this.joinCodeDraft = cleaned || codeInp.value.trim().toUpperCase();
      if (this.joinErrorMsg) {
        this.joinErrorMsg = '';
        errBox?.classList.add('hidden');
      }
    });

    nameInp?.addEventListener('change', () => {
      this.engine.setCoopProfile(nameInp.value, this.save.suitColor ?? 'yellow');
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-join-suit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextColor = btn.dataset.joinSuit as SuitColorId;
        this.hazmatShowcase.setSuitColor(nextColor);
        this.modalHost.querySelectorAll<HTMLButtonElement>('[data-join-suit]').forEach((b) => {
          b.classList.toggle('active', b.dataset.joinSuit === nextColor);
        });
        this.engine.setCoopProfile(nameInp?.value ?? myName, nextColor);
      });
    });

    const submitJoin = async () => {
      if (this.joinPending) return;
      const normalized = normalizePartyCode(codeInp?.value ?? this.joinCodeDraft);
      this.joinCodeDraft = normalized;
      if (codeInp) codeInp.value = normalized;
      if (!isValidPartyCode(normalized)) {
        this.joinErrorMsg = this.formatJoinFailure('INVALID_CODE', normalized);
        this.showJoinPartyModal();
        return;
      }

      this.joinPending = true;
      this.joinErrorMsg = '';
      this.showJoinPartyModal();

      const res = await this.engine.joinCoopRoom(
        normalized,
        nameInp?.value ?? myName,
        this.save.suitColor ?? 'yellow',
      );
      this.joinPending = false;
      if (this.overlay !== 'join_party' && this.overlay !== 'transition') return;

      if (res.ok) {
        this.joinErrorMsg = '';
        this.showNotification(`Connected to Party ${normalized}`);
        if (!this.engine.getCoopState().inLobby) {
          const pending = this.engine.getCoopPendingTransition();
          if (pending) {
            this.handleCoopTransitionSync(pending);
          } else {
            this.setOverlayMode('hud');
          }
        } else {
          this.showCoopLobby();
        }
      } else {
        this.joinErrorMsg = this.formatJoinFailure(res.reason, normalized);
        this.showJoinPartyModal();
      }
    };

    this.modalHost.querySelector('#btn-join-submit')?.addEventListener('click', () => {
      void submitJoin();
    });
    codeInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void submitJoin();
      }
    });

    const rtcInp = this.modalHost.querySelector('#join-rtc-token-box') as HTMLTextAreaElement;
    this.modalHost.querySelector('#btn-join-rtc-accept')?.addEventListener('click', async () => {
      try {
        const res = await this.engine.acceptWebRTCOffer(rtcInp?.value ?? '');
        if (rtcInp) rtcInp.value = res.answerToken;
        this.joinCodeDraft = res.roomCode;
        if (codeInp) codeInp.value = res.roomCode;
        this.showNotification(`Answer created for ${res.roomCode} — send back to Host, then click JOIN PARTY!`);
      } catch {
        this.joinErrorMsg = 'Invalid WebRTC Offer token. Copy the full token string from Host.';
        this.showJoinPartyModal();
      }
    });

    this.modalHost.querySelector('#btn-join-back')?.addEventListener('click', () => {
      this.joinPending = false;
      this.joinErrorMsg = '';
      if (this.returnToAfterModal === 'play') this.showPlayScreen();
      else this.showTitle();
    });
  }

  private async shareOrCopyInviteLink(roomCode: string): Promise<string> {
    const showFeedback = (msg: string) => {
      this.inviteFeedbackMsg = msg;
      window.clearTimeout(this.inviteFeedbackTimer);
      this.inviteFeedbackTimer = window.setTimeout(() => {
        this.inviteFeedbackMsg = '';
        if (this.overlay === 'coop') {
          const fb = this.modalHost.querySelector('#coop-invite-feedback');
          fb?.classList.add('hidden');
        }
      }, 4500);
      const fb = this.modalHost.querySelector('#coop-invite-feedback');
      if (fb) {
        fb.textContent = msg;
        fb.classList.remove('hidden');
      }
    };

    let url = crazyGames.getCachedInviteUrl(roomCode);
    try {
      url = await crazyGames.createInviteUrlAsync(roomCode);
    } catch {
      url = crazyGames.createInviteUrl(roomCode);
    }

    const inp = this.modalHost.querySelector('#coop-invite-url-inp') as HTMLInputElement | null;
    if (inp) {
      inp.value = url;
    }

    let copiedSync = false;
    if (inp) {
      try {
        inp.focus();
        inp.select();
        copiedSync = document.execCommand?.('copy') ?? false;
        inp.blur();
      } catch {
        copiedSync = false;
      }
    }

    showFeedback(
      copiedSync
        ? `INVITE LINK READY & COPIED FOR PARTY ${roomCode}`
        : `INVITE LINK READY FOR PARTY ${roomCode}`,
    );
    this.showNotification(`Invite link ready for Party ${roomCode}`);

    const withTimeout = <T,>(p: Promise<T>, ms = 350): Promise<T | null> =>
      Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]).catch(() => null);

    const navShare = (navigator as { share?: (d: { title: string; text: string; url: string }) => Promise<void> }).share;
    let sharedOrAsyncCopied = copiedSync;
    if (typeof navShare === 'function') {
      const shared = await withTimeout(
        navShare({
          title: 'The Backrooms — Join My Private Lobby',
          text: `Enter Party Code ${roomCode} to explore the Backrooms together.`,
          url,
        }).then(() => true),
        600,
      );
      if (shared) sharedOrAsyncCopied = true;
    }
    if (!sharedOrAsyncCopied && navigator.clipboard?.writeText) {
      const ok = await withTimeout(navigator.clipboard.writeText(url).then(() => true), 350);
      if (ok) sharedOrAsyncCopied = true;
    }
    if (sharedOrAsyncCopied && this.overlay === 'coop') {
      showFeedback(`INVITE LINK READY & COPIED FOR PARTY ${roomCode}`);
    }
    return url;
  }

  showCoopLobby(): void {
    this.setOverlayMode('coop');
    const coop = this.engine.getCoopState();
    const myColor: SuitColorId = this.save.suitColor ?? 'yellow';
    const mySpec = SUIT_COLOR_CATALOG[myColor] ?? SUIT_COLOR_CATALOG.yellow;
    const myName = this.save.playerName ?? 'Operative';
    const swatches = Object.values(SUIT_COLOR_CATALOG);
    const localPlayer = coop.players.find((p) => p.id === coop.localId);
    const connectedList = coop.players.filter((p) => p.connected);
    const readyCount = connectedList.filter((p) => p.isHost || Boolean(p.ready)).length;
    const net = coop.networkStatus;
    const inviteUrl = coop.active && coop.roomCode ? crazyGames.getCachedInviteUrl(coop.roomCode) : '';

    const myAvatar = this.safeAvatarUrl(crazyGames.getAvatarUrl());
    const slotRows = [0, 1, 2, 3].map((slotIdx) => {
      if (!coop.active) {
        if (slotIdx === 0) {
          return `<div class="coop-slot" id="coop-preview-slot-0">
            <span style="display:flex;align-items:center;gap:8px;min-width:0;">
              ${myAvatar ? `<img class="cg-avatar-sm" src="${this.escapeHtml(myAvatar)}" alt="" />` : ''}
              <span class="suit-dot" id="coop-preview-dot-0" style="background:${mySpec.cssHex};"></span>
              <strong id="coop-preview-name-0" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${this.escapeHtml(myName)} (YOU)</strong>
            </span>
            <span class="ready-pill is-ready">YOU</span>
          </div>`;
        }
        return `<div class="coop-slot empty"><span>SLOT ${slotIdx + 1}</span><span>OPEN</span></div>`;
      }
      const member = connectedList.find((p) => p.slotIndex === slotIdx);
      if (!member) {
        return `<div class="coop-slot empty"><span>SLOT ${slotIdx + 1}</span><span>OPEN</span></div>`;
      }
      const spec = SUIT_COLOR_CATALOG[member.suitColor] ?? SUIT_COLOR_CATALOG.yellow;
      const isMe = member.id === coop.localId;
      const isMemberReady = member.isHost || Boolean(member.ready);
      const av = this.safeAvatarUrl(member.avatarUrl ?? (isMe ? myAvatar : null));
      return `<div class="coop-slot">
        <span style="display:flex;align-items:center;gap:8px;min-width:0;">
          ${av ? `<img class="cg-avatar-sm" src="${this.escapeHtml(av)}" alt="" />` : ''}
          <span class="suit-dot" style="background:${spec.cssHex};"></span>
          <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${this.escapeHtml(member.name)}${isMe ? ' (YOU)' : ''}</strong>
        </span>
        <span class="ready-pill ${isMemberReady ? 'is-ready' : 'not-ready'}">${
          member.isHost ? 'HOST ★' : isMemberReady ? 'READY' : 'WAITING'
        }</span>
      </div>`;
    });

    this.save.playMode = 'story';
    this.save.difficulty = 'survival';
    const resumedSlot = this.pendingSaveHostSlot;
    const resumedDef = resumedSlot ? getLevelDefinition(Math.max(0, Math.min(30, resumedSlot.saveData.currentLevel))) : null;
    const displayCount = coop.active ? connectedList.length : 1;

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:860px;">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">${this.instantLaunched ? 'INSTANT MULTIPLAYER' : 'CO-OP // MAX 4 PLAYERS'}</div>
              <h2 class="menu-title">PARTY${coop.active && coop.roomCode ? ` // ${coop.roomCode}` : ''}</h2>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="btn btn-sm" id="btn-coop-settings" type="button">SETTINGS</button>
              <button class="btn btn-sm" id="btn-coop-back" type="button">← BACK</button>
            </div>
          </div>

          ${
            resumedSlot && resumedDef
              ? `<div class="resume-party-banner" style="margin-bottom:12px;">
                  <span>
                    <strong>SAVED PARTY:</strong> ${this.escapeHtml(resumedSlot.slotName)} (${resumedDef.code})
                  </span>
                  <button class="btn btn-sm" id="btn-coop-clear-resume" type="button">NEW RUN</button>
                </div>`
              : ''
          }

          <div class="coop-grid">
            <div class="coop-card">
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-amber);">YOUR CHARACTER</div>
              <input class="coop-input" id="coop-name-inp" type="text" maxlength="18" value="${this.escapeHtml(myName)}" aria-label="Callsign" />

              <div class="hazmat-showcase-wrap">
                <div class="hazmat-showcase-stage" id="hazmat-showcase-stage" aria-label="3D Hazmat Suit"></div>
                <div class="hazmat-showcase-meta">
                  <div id="coop-suit-title" style="color:${mySpec.cssHex};font-weight:700;">${mySpec.label.toUpperCase()}</div>
                </div>
              </div>

              <div class="suit-swatch-row">
                ${swatches
                  .map(
                    (sw) => `<button class="suit-swatch ${sw.id === myColor ? 'active' : ''}" data-suit="${sw.id}" type="button">
                      <span class="suit-dot" style="background:${sw.cssHex};"></span>
                      <span>${sw.id.toUpperCase()}</span>
                    </button>`,
                  )
                  .join('')}
              </div>
            </div>

            <div class="coop-card">
              <div class="lobby-status-strip">
                <span id="coop-lobby-status">PLAYERS (${displayCount}/4)</span>
                <span title="${net.label}" style="color:${net.wsConnected || net.webrtcPeers > 0 ? '#6ee7b7' : net.mode === 'connecting_ws' ? '#fbbf24' : '#e5c678'};"><span class="net-dot ${net.wsConnected || net.webrtcPeers > 0 ? 'online' : 'fallback'}"></span>${net.wsConnected || net.webrtcPeers > 0 ? 'CROSSPLAY ONLINE' : net.mode === 'connecting_ws' ? 'CONNECTING...' : 'LOCAL / P2P'}</span>
              </div>

              <div class="coop-roster">
                ${slotRows.join('')}
              </div>

              ${
                coop.active
                  ? `<div class="coop-room-badge">
                      <div>
                        <div style="font-size:11px;opacity:0.78;letter-spacing:0.12em;">CODE</div>
                        <div class="party-code-display" id="coop-room-code-txt">${coop.roomCode}</div>
                      </div>
                      <div style="display:flex;flex-wrap:wrap;gap:6px;">
                        <button class="btn btn-sm btn-primary" id="btn-coop-copy" type="button">INVITE FRIENDS</button>
                        <button class="btn btn-sm" id="btn-coop-copy-code" type="button">COPY CODE</button>
                        <button class="btn btn-sm btn-danger" id="btn-coop-leave" type="button">LEAVE</button>
                      </div>
                    </div>
                    <div class="invite-link-row">
                      <input class="coop-input invite-link-inp" id="coop-invite-url-inp" type="text" readonly value="${this.escapeHtml(inviteUrl)}" aria-label="Invitation Link" />
                      <button class="btn btn-sm" id="btn-coop-copy-link-inline" type="button">COPY LINK</button>
                    </div>
                    <div class="party-success-box ${this.inviteFeedbackMsg ? '' : 'hidden'}" id="coop-invite-feedback">${this.escapeHtml(this.inviteFeedbackMsg)}</div>`
                  : `<div style="display:flex;flex-direction:column;gap:8px;">
                      <button class="btn btn-primary" id="btn-coop-create" type="button">
                        <span>CREATE PARTY</span>
                        <span class="btn-tag">1–4</span>
                      </button>
                      ${
                        loadPartySaveSlots().length > 0
                          ? `<button class="btn" id="btn-coop-open-party-saves" type="button">
                              <span>SAVED PARTIES (${loadPartySaveSlots().length})</span>
                              <span class="btn-tag">LOAD</span>
                            </button>`
                          : ''
                      }
                      <button class="btn" id="btn-coop-open-join" type="button">
                        <span>JOIN WITH CODE</span>
                        <span class="btn-tag">JOIN</span>
                      </button>
                    </div>`
              }

              <div class="cg-friends-box hidden" id="coop-friends-box"></div>

              ${
                this.coopLobbyError
                  ? `<div class="party-error-box" id="coop-err-banner">${this.escapeHtml(this.coopLobbyError)}</div>`
                  : '<div class="party-error-box hidden" id="coop-err-banner"></div>'
              }

              ${
                coop.active && coop.isHost
                  ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
                      <button class="btn btn-primary" id="btn-coop-deploy" type="button" ${coop.startInProgress ? 'disabled' : ''}>
                        <span>${
                          coop.startInProgress
                            ? 'STARTING...'
                            : resumedSlot
                              ? `CONTINUE (${connectedList.length}/4)`
                              : `START GAME (${readyCount}/${connectedList.length})`
                        }</span>
                        <span class="btn-tag">PLAY</span>
                      </button>
                    </div>`
                  : coop.active
                    ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
                        <button class="btn ${localPlayer?.ready ? '' : 'btn-primary'}" id="btn-coop-ready" type="button">
                          <span>${localPlayer?.ready ? 'READY ✓' : 'READY'}</span>
                          <span class="btn-tag">${localPlayer?.ready ? 'READY' : 'WAIT'}</span>
                        </button>
                      </div>`
                    : ''
              }

              <details style="font-family:var(--font-mono);font-size:11px;opacity:0.78;margin-top:2px;">
                <summary style="cursor:pointer;">Connection Help (WebRTC P2P)</summary>
                <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;">
                  <div style="display:flex;flex-wrap:wrap;gap:6px;">
                    <button class="btn btn-sm" id="btn-rtc-offer" type="button">1. OFFER</button>
                    <button class="btn btn-sm" id="btn-rtc-accept" type="button">2. ANSWER</button>
                    <button class="btn btn-sm" id="btn-rtc-complete" type="button">3. LINK</button>
                  </div>
                  <textarea class="coop-input" id="rtc-token-box" rows="2" placeholder="WebRTC token..."></textarea>
                </div>
              </details>
            </div>
          </div>
        </div>
      </div>
    `;

    const friendsBox = this.modalHost.querySelector('#coop-friends-box') as HTMLElement | null;
    if (friendsBox && crazyGames.isSdkReady()) {
      void crazyGames.listFriends(8).then((friends) => {
        if (this.overlay !== 'coop' || !friendsBox.isConnected || friends.length === 0) return;
        friendsBox.classList.remove('hidden');
        friendsBox.innerHTML = `
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-amber);margin-bottom:4px;">CRAZYGAMES FRIENDS</div>
          <div class="cg-friends-list">
            ${friends
              .map((fr) => {
                const fav = this.safeAvatarUrl(fr.profilePictureUrl);
                return `<div class="cg-friend-row">
                  <span style="display:flex;align-items:center;gap:6px;min-width:0;">
                    ${fav ? `<img class="cg-avatar-sm" src="${this.escapeHtml(fav)}" alt="" />` : ''}
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${this.escapeHtml(fr.username)}</span>
                  </span>
                  <button class="btn btn-sm" data-invite-friend="1" type="button">INVITE</button>
                </div>`;
              })
              .join('')}
          </div>
        `;
        friendsBox.querySelectorAll<HTMLButtonElement>('[data-invite-friend]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const cur = this.engine.getCoopState();
            const activeCode =
              cur.active && cur.roomCode
                ? cur.roomCode
                : this.engine.createCoopRoom(myName, this.save.suitColor ?? 'yellow', this.selectedCoopStartLevel);
            void this.shareOrCopyInviteLink(activeCode).then(() => {
              if (!cur.active) this.showCoopLobby();
            });
          });
        });
      });
    }

    const coopStageEl = this.modalHost.querySelector('#hazmat-showcase-stage') as HTMLElement | null;
    if (coopStageEl) {
      this.hazmatShowcase.attachTo(coopStageEl, myColor);
    }

    if (coop.active && coop.roomCode) {
      const codeForLink = coop.roomCode;
      void crazyGames.createInviteUrlAsync(codeForLink).then((resolvedUrl) => {
        if (this.overlay !== 'coop') return;
        const inp = this.modalHost.querySelector('#coop-invite-url-inp') as HTMLInputElement | null;
        if (inp && resolvedUrl && this.engine.getCoopState().roomCode === codeForLink) {
          inp.value = resolvedUrl;
        }
      });
    }

    const nameInp = this.modalHost.querySelector('#coop-name-inp') as HTMLInputElement;
    nameInp?.addEventListener('change', () => {
      const nextName = nameInp.value.trim().slice(0, 18) || 'Operative';
      const slot0Name = this.modalHost.querySelector('#coop-preview-name-0');
      if (slot0Name) slot0Name.textContent = `${nextName} (YOU)`;
      this.engine.setCoopProfile(nextName, this.save.suitColor ?? 'yellow');
    });

    this.modalHost.querySelector('#btn-coop-clear-resume')?.addEventListener('click', () => {
      this.pendingSaveHostSlot = null;
      this.engine.restoreHostSavedLobby(0, null);
      this.selectedCoopStartLevel = 0;
      this.showCoopLobby();
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-suit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextColor = btn.dataset.suit as SuitColorId;
        this.hazmatShowcase.setSuitColor(nextColor);
        const nextSpec = SUIT_COLOR_CATALOG[nextColor];
        const titleEl = this.modalHost.querySelector('#coop-suit-title') as HTMLElement | null;
        if (titleEl && nextSpec) {
          titleEl.textContent = nextSpec.label.toUpperCase();
          titleEl.style.color = nextSpec.cssHex;
        }
        const slot0Dot = this.modalHost.querySelector('#coop-preview-dot-0') as HTMLElement | null;
        if (slot0Dot && nextSpec) {
          slot0Dot.style.background = nextSpec.cssHex;
        }
        this.modalHost.querySelectorAll<HTMLButtonElement>('[data-suit]').forEach((b) => {
          b.classList.toggle('active', b.dataset.suit === nextColor);
        });
        this.engine.setCoopProfile(nameInp?.value ?? myName, nextColor);
      });
    });

    this.modalHost.querySelector('#btn-coop-create')?.addEventListener('click', () => {
      this.pendingSaveHostSlot = null;
      this.coopLobbyError = '';
      this.inviteFeedbackMsg = '';
      this.engine.createCoopRoom(nameInp?.value ?? myName, this.save.suitColor ?? 'yellow', this.selectedCoopStartLevel);
      this.showCoopLobby();
    });

    this.modalHost.querySelector('#btn-coop-open-party-saves')?.addEventListener('click', () => {
      this.resumeCategoryTab = 'party';
      this.pendingDeleteSlotId = null;
      this.editingRenameSlotId = null;
      this.showResumeScreen();
    });

    this.modalHost.querySelector('#btn-coop-open-join')?.addEventListener('click', () => {
      this.joinErrorMsg = '';
      this.showJoinPartyModal();
    });

    this.modalHost.querySelector('#btn-coop-copy-code')?.addEventListener('click', () => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(coop.roomCode);
      }
      this.inviteFeedbackMsg = `PARTY CODE COPIED: ${coop.roomCode}`;
      const fb = this.modalHost.querySelector('#coop-invite-feedback');
      if (fb) {
        fb.textContent = this.inviteFeedbackMsg;
        fb.classList.remove('hidden');
      }
      this.showNotification(`Party Code copied: ${coop.roomCode}`);
    });

    this.modalHost.querySelector('#btn-coop-copy')?.addEventListener('click', () => {
      void this.shareOrCopyInviteLink(coop.roomCode);
    });

    this.modalHost.querySelector('#btn-coop-copy-link-inline')?.addEventListener('click', () => {
      void this.shareOrCopyInviteLink(coop.roomCode);
    });

    this.modalHost.querySelector('#btn-coop-leave')?.addEventListener('click', () => {
      this.pendingSaveHostSlot = null;
      this.coopLobbyError = '';
      this.inviteFeedbackMsg = '';
      this.instantLaunched = false;
      this.engine.leaveCoopRoom();
      this.showNotification('Left private lobby.');
      if (this.returnToAfterModal === 'play') this.showPlayScreen();
      else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
      else this.showTitle();
    });

    this.modalHost.querySelector('#btn-coop-ready')?.addEventListener('click', () => {
      const nowReady = this.engine.toggleCoopReady();
      this.showNotification(nowReady ? 'Marked READY!' : 'Marked NOT READY');
      this.showCoopLobby();
    });

    this.modalHost.querySelector('#btn-coop-settings')?.addEventListener('click', () => {
      this.returnToAfterModal = 'coop';
      this.showSettings();
    });

    this.modalHost.querySelector('#btn-coop-deploy')?.addEventListener('click', () => {
      if (this.engine.getCoopState().startInProgress) return;
      const check = this.engine.validateCoopStart();
      if (!check.ok) {
        this.coopLobbyError =
          check.reason === 'NOT_HOST'
            ? 'Only the Lobby Host can launch the session.'
            : 'Lobby session is invalid or disconnected. Create or rejoin a lobby first.';
        this.showCoopLobby();
        return;
      }
      this.coopLobbyError = '';
      const mode = 'story';
      const activeCoop = this.engine.getCoopState();
      const memberNames = activeCoop.players.filter((p) => p.connected).map((p) => p.name);

      if (this.pendingSaveHostSlot) {
        const slot = this.pendingSaveHostSlot;
        this.pendingSaveHostSlot = null;
        this.applySaveSlotToActive(slot);
        this.save.playMode = mode;
        this.save.difficulty = 'survival';
        const now = Date.now();
        const savedParty = upsertSaveSlot({
          ...slot,
          saveCategory: 'party',
          sessionMode: 'multiplayer',
          partyMembers: memberNames,
          partyRoomCode: activeCoop.roomCode,
          lastPlayedAt: now,
        });
        this.engine.setCoopPartySaveId(savedParty.slotId);
        this.engine.updateSaveRef(this.save);
        void saveAuthoritativePartyState(
          {
            saveId: savedParty.slotId,
            partyCode: activeCoop.roomCode,
            title: savedParty.slotName,
            levelId: savedParty.saveData.currentLevel,
            levelSeed: savedParty.checkpoint?.levelSeed ?? this.engine.getCurrentLevelSeed(),
            playMode: mode,
            elapsedSec: 0,
            checkpoint: savedParty.checkpoint ?? null,
            updatedAt: now,
          },
          this.engine.getCoopTransport(),
        );
        this.engine.resetRunTimer();
        this.setOverlayMode('hud');
        this.engine.startCoopRun(slot.saveData.currentLevel, mode, {
          preserveSavedCheckpoint: Boolean(slot.checkpoint && slot.checkpoint.levelId === slot.saveData.currentLevel),
          levelSeed: slot.checkpoint?.levelSeed,
        });
        return;
      }

      const startLvl = 0;
      const newSlot = createNewPartySaveSlot({
        hostName: this.save.playerName ?? 'Operative',
        suitColor: this.save.suitColor ?? 'yellow',
        playMode: mode,
        partyMembers: memberNames,
        partyRoomCode: activeCoop.roomCode,
        initialLevel: startLvl,
        carryMetaFrom: this.save,
      });
      this.applySaveSlotToActive(newSlot);
      this.engine.setCoopPartySaveId(newSlot.slotId);
      this.save.playMode = mode;
      this.save.difficulty = 'survival';
      this.engine.resetRunTimer();
      this.setOverlayMode('hud');
      this.engine.startCoopRun(startLvl, mode);
      void saveAuthoritativePartyState(
        {
          saveId: newSlot.slotId,
          partyCode: activeCoop.roomCode,
          title: newSlot.slotName,
          levelId: startLvl,
          levelSeed: this.engine.getCurrentLevelSeed(),
          playMode: mode,
          elapsedSec: 0,
          checkpoint: null,
          updatedAt: Date.now(),
        },
        this.engine.getCoopTransport(),
      );
    });

    // Optional manual cross-device WebRTC P2P relay buttons
    const rtcBox = this.modalHost.querySelector('#rtc-token-box') as HTMLTextAreaElement;
    this.modalHost.querySelector('#btn-rtc-offer')?.addEventListener('click', async () => {
      try {
        if (!this.engine.getCoopState().active) {
          this.engine.createCoopRoom(nameInp?.value ?? myName, this.save.suitColor ?? 'yellow', this.selectedCoopStartLevel);
        }
        const offer = await this.engine.createWebRTCOffer(`peer_${Date.now()}`);
        if (rtcBox) rtcBox.value = offer;
        this.showNotification('WebRTC Offer generated — send to friend!');
      } catch {
        this.showNotification('WebRTC offer creation failed');
      }
    });
    this.modalHost.querySelector('#btn-rtc-accept')?.addEventListener('click', async () => {
      try {
        const res = await this.engine.acceptWebRTCOffer(rtcBox?.value ?? '');
        if (rtcBox) rtcBox.value = res.answerToken;
        this.joinCodeDraft = res.roomCode;
        this.showNotification('Answer token created — send back to Host, then join!');
      } catch {
        this.showNotification('Invalid Offer token');
      }
    });
    this.modalHost.querySelector('#btn-rtc-complete')?.addEventListener('click', async () => {
      try {
        await this.engine.completeWebRTCAnswer('peer', rtcBox?.value ?? '');
        this.showNotification('WebRTC P2P channel linked!');
      } catch {
        this.showNotification('Invalid Answer token');
      }
    });

    this.modalHost.querySelector('#btn-coop-back')?.addEventListener('click', () => {
      this.pendingSaveHostSlot = null;
      this.coopLobbyError = '';
      if (this.returnToAfterModal === 'play') this.showPlayScreen();
      else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
      else this.showTitle();
    });
  }

  showAtlas(): void {
    this.setOverlayMode('atlas');
    const t = getUiStrings(this.settings.language);

    const matchesFilter = (lvl: (typeof LEVELS_DATA)[number]) => {
      if (this.atlasFilter === 'office') return lvl.biome === 'lobby' || lvl.biome === 'office';
      if (this.atlasFilter === 'pool') return lvl.biome === 'poolrooms' || lvl.biome === 'flooded';
      if (this.atlasFilter === 'crimson') return lvl.biome === 'crimson' || lvl.biome === 'carnival';
      if (this.atlasFilter === 'dark') return lvl.biome === 'darkness' || lvl.biome === 'void';
      if (this.atlasFilter === 'industrial') return lvl.biome === 'warehouse' || lvl.biome === 'pipes' || lvl.biome === 'electrical';
      return true;
    };

    const q = this.atlasSearch.trim().toLowerCase();
    const filtered = LEVELS_DATA.filter((lvl) => {
      if (!matchesFilter(lvl)) return false;
      if (!q) return true;
      return (
        lvl.name.toLowerCase().includes(q) ||
        lvl.code.toLowerCase().includes(q) ||
        String(lvl.id) === q ||
        lvl.biome.toLowerCase().includes(q)
      );
    });

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">${t.atlasKicker}</div>
              <h2 class="menu-title">${t.atlasTitle}</h2>
            </div>
            <button class="btn btn-sm" id="btn-atlas-back" type="button">← ${t.backBtn}</button>
          </div>

          <div class="atlas-toolbar">
            <input class="atlas-search" id="atlas-search" type="text" placeholder="${t.atlasSearchPh}" value="${this.atlasSearch}" />
          </div>

          <div class="filter-chips">
            <button class="chip ${this.atlasFilter === 'all' ? 'active' : ''}" data-filter="all" type="button">${t.filterAll}</button>
            <button class="chip ${this.atlasFilter === 'office' ? 'active' : ''}" data-filter="office" type="button">${t.filterOffice}</button>
            <button class="chip ${this.atlasFilter === 'industrial' ? 'active' : ''}" data-filter="industrial" type="button">${t.filterIndustrial}</button>
            <button class="chip ${this.atlasFilter === 'pool' ? 'active' : ''}" data-filter="pool" type="button">${t.filterPool}</button>
            <button class="chip ${this.atlasFilter === 'crimson' ? 'active' : ''}" data-filter="crimson" type="button">${t.filterCrimson}</button>
            <button class="chip ${this.atlasFilter === 'dark' ? 'active' : ''}" data-filter="dark" type="button">${t.filterDark}</button>
          </div>

          <div class="atlas-grid" id="atlas-grid">
            ${filtered
              .map((lvl) => {
                const unlocked = this.save.unlockAllExplorer || lvl.id <= this.save.highestUnlocked;
                const cleared = this.save.completedLevels.includes(lvl.id);
                const noted = this.save.discoveredNotes.includes(lvl.id);
                return `
                  <div class="level-card ${unlocked ? '' : 'locked'}">
                    <div>
                      <div class="level-card-top">
                        <span>${lvl.code}</span>
                        <span>${lvl.survivalClass}</span>
                      </div>
                      <div class="level-card-name">${lvl.name}</div>
                      <div class="level-card-desc">${lvl.description}</div>
                    </div>
                    <div class="level-card-foot">
                      <span class="btn-tag">${cleared ? t.statusCleared : unlocked ? t.statusOpen : t.statusLocked}${noted ? ' • LOG' : ''}</span>
                      ${
                        unlocked
                          ? `<button class="btn btn-sm btn-primary deploy-btn" data-id="${lvl.id}" type="button">${t.deployBtn}</button>`
                          : `<span class="btn-tag">${t.reachLevel} ${lvl.id}</span>`
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;

    const searchInput = this.modalHost.querySelector('#atlas-search') as HTMLInputElement;
    searchInput?.addEventListener('input', () => {
      this.atlasSearch = searchInput.value;
      this.showAtlas();
      const refocused = this.modalHost.querySelector('#atlas-search') as HTMLInputElement;
      if (refocused) {
        refocused.focus();
        refocused.setSelectionRange(refocused.value.length, refocused.value.length);
      }
    });

    this.modalHost.querySelector('#btn-atlas-back')?.addEventListener('click', () => {
      if (this.returnToAfterModal === 'pause') this.showPause();
      else if (this.returnToAfterModal === 'play') this.showPlayScreen();
      else this.showTitle();
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.atlasFilter = chip.dataset.filter ?? 'all';
        this.showAtlas();
      });
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('.deploy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        this.setOverlayMode('hud');
        this.engine.startLevel(id, false);
      });
    });
  }

  private startKeybindCapture(action: KeyBindAction): void {
    this.cancelKeybindCapture();
    this.listeningBindAction = action;
    this.bindConflictMsg = '';
    this.showSettings();

    const attachAfterClick = window.setTimeout(() => {
      if (this.overlay !== 'settings' || this.listeningBindAction !== action) return;

      const handleCaptured = (nextCode: string | null) => {
        if (!nextCode) return;
        const binds = normalizeKeyBindings(this.settings.keybinds);
        const conflict = findKeyBindConflict(binds, action, nextCode);
        if (conflict) {
          this.bindConflictMsg = `Conflict: ${formatKeyCodeLabel(nextCode)} is already bound to "${KEYBIND_LABELS[conflict].label}".`;
          this.cancelKeybindCapture();
          this.showSettings();
          return;
        }
        binds[action] = nextCode;
        this.settings.keybinds = binds;
        this.bindConflictMsg = '';
        this.cancelKeybindCapture();
        writeSettings(this.settings);
        this.engine.updateSettings(this.settings);
        this.syncHudKeyLabels();
        this.showNotification(`Bound "${KEYBIND_LABELS[action].label}" to ${formatKeyCodeLabel(nextCode)}`);
        this.showSettings();
      };

      const onKey = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          this.cancelKeybindCapture();
          this.showSettings();
          return;
        }
        if (e.code === 'MetaLeft' || e.code === 'MetaRight') return;
        handleCaptured(e.code);
      };

      const onMouse = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const code =
          e.button === 0 ? 'MouseLeft' : e.button === 1 ? 'MouseMiddle' : e.button === 2 ? 'MouseRight' : null;
        handleCaptured(code);
      };

      const onCtx = (e: MouseEvent) => {
        e.preventDefault();
      };

      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
      window.addEventListener('contextmenu', onCtx, true);

      this.cleanupKeybindCapture = () => {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('mousedown', onMouse, true);
        window.removeEventListener('contextmenu', onCtx, true);
      };
    }, 30);

    this.cleanupKeybindCapture = () => {
      window.clearTimeout(attachAfterClick);
    };
  }

  showSettings(): void {
    this.setOverlayMode('settings');
    const t = getUiStrings(this.settings.language);
    const tab = this.settingsTab;
    const mixer = normalizeAudioMixer(this.settings.audioMixer);
    this.settings.audioMixer = mixer;
    const binds = normalizeKeyBindings(this.settings.keybinds);
    this.settings.keybinds = binds;

    const menuAmbVol = this.settings.menuAmbienceVolume ?? 0.75;
    const audioHtml = `
      <div class="setting-row">
        <div>
          <label for="set-vol">${t.setVol} (<span id="val-vol">${Math.round(mixer.master * 100)}%</span>)</label>
          <div class="setting-hint">Overall master gain feeding all channels with soft peak limiting.</div>
        </div>
        <input id="set-vol" type="range" min="0" max="1" step="0.05" value="${mixer.master}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-ambient">AMBIENT SOUNDSCAPE (<span id="val-mix-ambient">${Math.round(mixer.ambient * 100)}%</span>)</label>
          <div class="setting-hint">Fluorescent hum, vents, distant building groans, and spatial anomalies.</div>
        </div>
        <input id="set-mix-ambient" type="range" min="0" max="1" step="0.05" value="${mixer.ambient}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-music">MENU & SCORE MUSIC (<span id="val-mix-music">${Math.round(mixer.music * 100)}%</span>)</label>
          <div class="setting-hint">Background atmospheric drone and ending soundtrack.</div>
        </div>
        <input id="set-mix-music" type="range" min="0" max="1" step="0.05" value="${mixer.music}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-horror">HORROR FX & TENSION PULSES (<span id="val-mix-horror">${Math.round((mixer.horror ?? 0.85) * 100)}%</span>)</label>
          <div class="setting-hint">Dynamic tension swells, cinematic sub-drones, electrical brownouts, and heartbeat pulses.</div>
        </div>
        <input id="set-mix-horror" type="range" min="0" max="1" step="0.05" value="${mixer.horror ?? 0.85}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-entity">ENTITIES & CREATURE CUES (<span id="val-mix-entity">${Math.round(mixer.entity * 100)}%</span>)</label>
          <div class="setting-hint">Entity footsteps, alerts, static glitches, and proximity heartbeat.</div>
        </div>
        <input id="set-mix-entity" type="range" min="0" max="1" step="0.05" value="${mixer.entity}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-sfx">MOVEMENT, DOORS & WORLD SFX (<span id="val-mix-sfx">${Math.round(mixer.sfx * 100)}%</span>)</label>
          <div class="setting-hint">Surface footsteps (carpet/concrete/metal/water), flashlight clicks, doors, and pickups.</div>
        </div>
        <input id="set-mix-sfx" type="range" min="0" max="1" step="0.05" value="${mixer.sfx}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mix-ui">INTERFACE SOUNDS (<span id="val-mix-ui">${Math.round(mixer.ui * 100)}%</span>)</label>
          <div class="setting-hint">Subtle terminal hover & button clicks.</div>
        </div>
        <input id="set-mix-ui" type="range" min="0" max="1" step="0.05" value="${mixer.ui}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-menu-amb-vol">MENU AMBIENCE VOLUME (<span id="val-menu-amb-vol">${Math.round(menuAmbVol * 100)}%</span>)</label>
          <div class="setting-hint">Additional menu background drone scale on title & setup overlays.</div>
        </div>
        <input id="set-menu-amb-vol" type="range" min="0" max="1" step="0.05" value="${menuAmbVol}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-menu-amb-mute">MUTE MENU AMBIENCE</label>
          <div class="setting-hint">Silences main menu background drone while keeping quiet hover & click feedback.</div>
        </div>
        <input id="set-menu-amb-mute" type="checkbox" ${this.settings.menuAmbienceMuted ? 'checked' : ''} />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-mute">MUTE ALL AUDIO</label>
          <div class="setting-hint">Silences ambience, entities, and interface ticks completely.</div>
        </div>
        <input id="set-mute" type="checkbox" ${this.settings.muted ? 'checked' : ''} />
      </div>
      <div style="display:flex;justify-content:flex-end;padding-top:4px;">
        <button class="btn btn-sm" id="btn-reset-audio" type="button">RESET AUDIO MIXER</button>
      </div>
    `;

    const graphicsHtml = `
      <div class="setting-row">
        <div>
          <label for="set-qual">${t.setQual}</label>
          <div class="setting-hint">Controls shadows, resolution scaling, and atmospheric dust particles.</div>
        </div>
        <select id="set-qual">
          <option value="low" ${this.settings.quality === 'low' ? 'selected' : ''}>${t.qualLow}</option>
          <option value="medium" ${this.settings.quality === 'medium' ? 'selected' : ''}>${t.qualMed}</option>
          <option value="high" ${this.settings.quality === 'high' ? 'selected' : ''}>${t.qualHigh}</option>
        </select>
      </div>
      <div class="setting-row">
        <div>
          <label for="set-fov">${t.setFov} (<span id="val-fov">${this.settings.fov}°</span>)</label>
          <div class="setting-hint">Optical lens field of view (60° tight camcorder – 100° wide).</div>
        </div>
        <input id="set-fov" type="range" min="60" max="100" step="1" value="${this.settings.fov}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-vhs">${t.setVhs}</label>
          <div class="setting-hint">Subtle peripheral vignette & analog tape grain (keeps center razor-sharp).</div>
        </div>
        <input id="set-vhs" type="checkbox" ${this.settings.vhsFilter ? 'checked' : ''} />
      </div>
    `;

    const keybindRowsHtml = (Object.keys(DEFAULT_KEYBINDS) as KeyBindAction[]).map((act) => {
      const listening = this.listeningBindAction === act;
      const code = binds[act];
      return `
        <div class="keybind-row ${listening ? 'is-listening' : ''}">
          <span class="keybind-lbl">${KEYBIND_LABELS[act].label}</span>
          <button class="btn btn-sm keybind-btn" data-bind-act="${act}" type="button">
            ${listening ? 'PRESS KEY / MOUSE...' : formatKeyCodeLabel(code)}
          </button>
        </div>
      `;
    }).join('');

    const controlsHtml = `
      <div class="setting-row">
        <div>
          <label for="set-sens">${t.setSens} (<span id="val-sens">${this.settings.sensitivity.toFixed(1)}</span>)</label>
          <div class="setting-hint">Pointer look responsiveness in first-person exploration.</div>
        </div>
        <input id="set-sens" type="range" min="0.3" max="2.5" step="0.1" value="${this.settings.sensitivity}" />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-invert">${t.setInvert}</label>
          <div class="setting-hint">Flip vertical pitch camera input.</div>
        </div>
        <input id="set-invert" type="checkbox" ${this.settings.invertY ? 'checked' : ''} />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-minimap">TACTICAL FLOOR RADAR [${formatKeyCodeLabel(binds.minimap)}]</label>
          <div class="setting-hint">Optional corner navigation map of explored Backrooms sectors.</div>
        </div>
        <input id="set-minimap" type="checkbox" ${this.settings.showMinimap ? 'checked' : ''} />
      </div>
      <div class="setting-row">
        <div>
          <label for="set-emf">EMF SIGNAL DETECTOR [${formatKeyCodeLabel(binds.emf)}]</label>
          <div class="setting-hint">Displays anomaly proximity bars and exit direction telemetry.</div>
        </div>
        <input id="set-emf" type="checkbox" ${this.settings.showEmf ? 'checked' : ''} />
      </div>

      <div class="keybind-section-title">KEYBINDINGS & MOUSE CONTROLS</div>
      <div class="setting-hint" style="margin-bottom:6px;">
        Click any action below and press any keyboard key or mouse button. Flashlight works on both [${formatKeyCodeLabel(binds.flashlight)}] and [RMB] Right-Click.
      </div>
      ${this.bindConflictMsg ? `<div class="keybind-conflict-banner" id="keybind-conflict-msg">${this.escapeHtml(this.bindConflictMsg)}</div>` : ''}
      <div class="keybind-grid">${keybindRowsHtml}</div>
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding-top:6px;">
        <button class="btn btn-sm" id="btn-open-manual" type="button">
          <span>${t.controlsBtn}</span>
          <span class="btn-tag">MANUAL</span>
        </button>
        <button class="btn btn-sm" id="btn-reset-binds" type="button">RESET DEFAULT KEYBINDS</button>
      </div>
    `;

    const archiveHtml = `
      <div class="setting-row">
        <div>
          <label for="set-lang">${t.setLanguage}</label>
          <div class="setting-hint">Interface language for M.E.G. archive terminals and objectives.</div>
        </div>
        <select id="set-lang">
          <option value="en" ${this.settings.language === 'en' ? 'selected' : ''}>${t.langEn}</option>
          <option value="sv" ${this.settings.language === 'sv' ? 'selected' : ''}>${t.langSv}</option>
        </select>
      </div>
      <div class="setting-row">
        <div>
          <label>ARCHIVE PROGRESS RESET</label>
          <div class="setting-hint">Erase unlocked levels, collected notes, and relics from local storage.</div>
        </div>
        <button class="btn btn-sm btn-danger" id="btn-reset-save" type="button">
          ${this.confirmResetSave ? 'CONFIRM ERASE ARCHIVE' : 'CLEAR SAVE DATA'}
        </button>
      </div>
    `;

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:740px;">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">${t.settingsKicker}</div>
              <h2 class="menu-title">${t.settingsTitle}</h2>
            </div>
            <button class="btn btn-sm btn-primary" id="btn-set-done" type="button">
              <span>${t.saveReturn}</span>
            </button>
          </div>

          <div class="settings-tabs">
            <button class="settings-tab ${tab === 'audio' ? 'active' : ''}" data-settab="audio" type="button">AUDIO MIXER</button>
            <button class="settings-tab ${tab === 'graphics' ? 'active' : ''}" data-settab="graphics" type="button">GRAPHICS & DISPLAY</button>
            <button class="settings-tab ${tab === 'controls' ? 'active' : ''}" data-settab="controls" type="button">CONTROLS & KEYBINDS</button>
            <button class="settings-tab ${tab === 'archive' ? 'active' : ''}" data-settab="archive" type="button">LANGUAGE & ARCHIVE</button>
          </div>

          <div class="settings-list">
            ${tab === 'audio' ? audioHtml : tab === 'graphics' ? graphicsHtml : tab === 'controls' ? controlsHtml : archiveHtml}
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-settab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        this.confirmResetSave = false;
        this.cancelKeybindCapture();
        this.bindConflictMsg = '';
        this.settingsTab = (tabBtn.dataset.settab as typeof this.settingsTab) ?? 'audio';
        this.showSettings();
      });
    });

    const bindRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const inp = this.modalHost.querySelector(id) as HTMLInputElement;
      const out = this.modalHost.querySelector(valId);
      inp?.addEventListener('input', () => {
        const v = Number(inp.value);
        if (out) out.textContent = fmt(v);
        apply(v);
        this.engine.updateSettings(this.settings);
        writeSettings(this.settings);
      });
    };

    bindRange('#set-sens', '#val-sens', (v) => v.toFixed(1), (v) => { this.settings.sensitivity = v; });
    bindRange('#set-fov', '#val-fov', (v) => `${v}°`, (v) => { this.settings.fov = v; });
    bindRange('#set-vol', '#val-vol', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.settings.volume = v;
      mixer.master = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-ambient', '#val-mix-ambient', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.ambient = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-music', '#val-mix-music', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.music = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-horror', '#val-mix-horror', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.horror = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-entity', '#val-mix-entity', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.entity = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-sfx', '#val-mix-sfx', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.sfx = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-mix-ui', '#val-mix-ui', (v) => `${Math.round(v * 100)}%`, (v) => {
      mixer.ui = v;
      this.settings.audioMixer = { ...mixer };
    });
    bindRange('#set-menu-amb-vol', '#val-menu-amb-vol', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.menuAmbienceVolume = v; });

    this.modalHost.querySelector('#btn-reset-audio')?.addEventListener('click', () => {
      this.settings.audioMixer = { ...DEFAULT_AUDIO_MIXER };
      this.settings.volume = DEFAULT_AUDIO_MIXER.master;
      this.settings.menuAmbienceVolume = 0.75;
      this.settings.muted = false;
      this.settings.menuAmbienceMuted = false;
      this.engine.updateSettings(this.settings);
      writeSettings(this.settings);
      this.showNotification('Audio Mixer reset to defaults.');
      this.showSettings();
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-bind-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.bindAct as KeyBindAction;
        if (!act) return;
        this.startKeybindCapture(act);
      });
    });

    this.modalHost.querySelector('#btn-reset-binds')?.addEventListener('click', () => {
      this.cancelKeybindCapture();
      this.bindConflictMsg = '';
      this.settings.keybinds = { ...DEFAULT_KEYBINDS };
      writeSettings(this.settings);
      this.engine.updateSettings(this.settings);
      this.syncHudKeyLabels();
      this.showNotification('Keybindings reset to defaults.');
      this.showSettings();
    });

    const menuAmbMuteEl = this.modalHost.querySelector('#set-menu-amb-mute') as HTMLInputElement;
    menuAmbMuteEl?.addEventListener('change', () => {
      this.settings.menuAmbienceMuted = menuAmbMuteEl.checked;
      this.engine.updateSettings(this.settings);
      writeSettings(this.settings);
    });

    const muteEl = this.modalHost.querySelector('#set-mute') as HTMLInputElement;
    muteEl?.addEventListener('change', () => {
      this.settings.muted = muteEl.checked;
      this.engine.updateSettings(this.settings);
      writeSettings(this.settings);
    });

    const qualEl = this.modalHost.querySelector('#set-qual') as HTMLSelectElement;
    qualEl?.addEventListener('change', () => {
      this.settings.quality = qualEl.value as QualityPreset;
      this.settings.qualityAutoDetected = false;
      this.engine.updateSettings(this.settings);
      writeSettings(this.settings);
    });

    const vhsEl = this.modalHost.querySelector('#set-vhs') as HTMLInputElement;
    vhsEl?.addEventListener('change', () => {
      this.settings.vhsFilter = vhsEl.checked;
      this.vhsLayer.classList.toggle('hidden', !this.settings.vhsFilter);
      this.grainLayer.classList.toggle('hidden', !this.settings.vhsFilter);
      writeSettings(this.settings);
    });

    const invEl = this.modalHost.querySelector('#set-invert') as HTMLInputElement;
    invEl?.addEventListener('change', () => {
      this.settings.invertY = invEl.checked;
      writeSettings(this.settings);
    });

    const mapEl = this.modalHost.querySelector('#set-minimap') as HTMLInputElement;
    mapEl?.addEventListener('change', () => {
      this.settings.showMinimap = mapEl.checked;
      this.minimapWrapEl.classList.toggle('hidden', !this.settings.showMinimap);
      writeSettings(this.settings);
    });

    const emfEl = this.modalHost.querySelector('#set-emf') as HTMLInputElement;
    emfEl?.addEventListener('change', () => {
      this.settings.showEmf = emfEl.checked;
      this.emfPanelEl.classList.toggle('hidden', !this.settings.showEmf);
      writeSettings(this.settings);
    });

    const langEl = this.modalHost.querySelector('#set-lang') as HTMLSelectElement;
    langEl?.addEventListener('change', () => {
      this.settings.language = langEl.value === 'sv' ? 'sv' : 'en';
      this.engine.updateSettings(this.settings);
      writeSettings(this.settings);
      this.showSettings();
    });

    this.modalHost.querySelector('#btn-open-manual')?.addEventListener('click', () => {
      this.showControls();
    });

    this.modalHost.querySelector('#btn-reset-save')?.addEventListener('click', () => {
      if (!this.confirmResetSave) {
        this.confirmResetSave = true;
        this.showSettings();
        return;
      }
      this.confirmResetSave = false;
      const fresh = createDefaultSave();
      fresh.playerName = this.save.playerName;
      fresh.suitColor = this.save.suitColor;
      this.save = fresh;
      writeSaveData(this.save);
      this.engine.updateSaveRef(this.save);
      this.showNotification('Archive save erased.');
      this.showSettings();
    });

    this.modalHost.querySelector('#btn-set-done')?.addEventListener('click', () => {
      this.confirmResetSave = false;
      this.cancelKeybindCapture();
      this.bindConflictMsg = '';
      if (this.returnToAfterModal === 'pause') this.showPause();
      else if (this.returnToAfterModal === 'play') this.showPlayScreen();
      else if (this.returnToAfterModal === 'resume') this.showResumeScreen();
      else if (this.returnToAfterModal === 'coop') this.showCoopLobby();
      else this.showTitle();
    });
  }

  showControls(): void {
    this.setOverlayMode('controls');
    const t = getUiStrings(this.settings.language);
    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:680px;">
          <div class="menu-header-bar">
            <div>
              <div class="menu-kicker">${t.manualKicker}</div>
              <h2 class="menu-title">${t.manualTitle}</h2>
            </div>
            <button class="btn btn-sm btn-primary" id="btn-ctrl-back" type="button">← ${t.returnBtn}</button>
          </div>
          <div class="settings-list" style="font-family:var(--font-mono); font-size:12px; line-height:1.7;">
            ${t.manualItems.map((line) => `<div>${line}</div>`).join('')}
          </div>
        </div>
      </div>
    `;
    this.modalHost.querySelector('#btn-ctrl-back')?.addEventListener('click', () => {
      this.showSettings();
    });
  }

  showPause(): void {
    this.persistActiveSave();
    this.setOverlayMode('pause');
    const t = getUiStrings(this.settings.language);
    const activeId = this.engine.getActiveLevelId();
    const def = getLevelDefinition(activeId);
    const coop = this.engine.getCoopState();
    const canHostReset = !coop.active || coop.isHost;
    const connectedCount = coop.players.filter((p) => p.connected).length;
    const isPartyFrozen = Boolean(coop.active && coop.partyPaused);
    const pausedBy = this.escapeHtml(coop.partyPausedByName || 'Squad');

    this.modalHost.innerHTML = `
      <div class="pause-backdrop interactive">
        <div class="pause-panel">
          <div class="menu-kicker">${isPartyFrozen ? `SQUAD FROZEN // ${def.code}` : `TAPE PAUSED // ${def.code}`}</div>
          <h2 class="pause-title">${isPartyFrozen ? 'PAUSED FOR ALL' : 'PAUSED'}</h2>
          <div class="pause-sector">${def.name.toUpperCase()}</div>
          ${
            coop.active
              ? `<div class="pause-coop-pill">
                  <span class="rec-dot"></span>
                  <span>${
                    isPartyFrozen
                      ? `FROZEN FOR EVERYBODY BY ${pausedBy} (${connectedCount}/4) — PARTY ${coop.roomCode}`
                      : `CO-OP LIVE (${connectedCount}/4) — PARTY ${coop.roomCode}`
                  }</span>
                </div>`
              : ''
          }
          <div class="btn-stack">
            ${
              !isPartyFrozen
                ? `<button class="btn btn-primary" id="btn-resume" type="button">
                    <span>${t.resumeBtn}</span>
                    <span class="btn-tag">PLAY ►</span>
                  </button>`
                : ''
            }
            ${
              coop.active
                ? `<button class="btn ${isPartyFrozen ? 'btn-primary' : ''}" id="btn-pause-everybody" type="button">
                    <span>${isPartyFrozen ? 'RESUME GAME FOR EVERYBODY' : 'PAUSE GAME FOR EVERYBODY'}</span>
                    <span class="btn-tag">${isPartyFrozen ? 'UNFREEZE ALL' : 'FREEZE ALL'}</span>
                  </button>`
                : ''
            }
            ${
              coop.active && connectedCount < 4
                ? `<button class="btn" id="btn-pause-invite" type="button">
                    <span>INVITE FRIENDS</span>
                    <span class="btn-tag">OPEN SLOT (${connectedCount}/4)</span>
                  </button>`
                : ''
            }
            ${
              coop.active && coop.isHost
                ? `<button class="btn" id="btn-pause-lobby" type="button">
                    <span>RETURN TO PARTY LOBBY</span>
                    <span class="btn-tag">KEEP SQUAD</span>
                  </button>`
                : ''
            }
            ${
              !coop.active && activeId >= 0 && this.save.playMode === 'story' && crazyGames.isSdkReady()
                ? `<button class="btn" id="btn-pause-reward-ad" type="button">
                    <span>EMERGENCY SUPPLY DROP (WATCH AD)</span>
                    <span class="btn-tag">+KIT / +BAT</span>
                  </button>`
                : ''
            }
            <button class="btn" id="btn-pause-guide" type="button">
              <span>${this.settings.language === 'sv' ? 'VISUELL GUIDE & KONTROLLER' : 'VISUAL GUIDE & CONTROLS'}</span>
              <span class="btn-tag">? HELP</span>
            </button>
            <button class="btn" id="btn-pause-settings" type="button">
              <span>SETTINGS</span>
              <span class="btn-tag">${t.configTag}</span>
            </button>
            <button class="btn" id="btn-quit-menu" type="button">
              <span>${coop.active ? 'LEAVE PARTY & MENU' : t.quitMenuBtn}</span>
              <span class="btn-tag">EJECT</span>
            </button>
          </div>
          <div id="coop-invite-feedback" class="lobby-feedback hidden" style="margin-top:10px;"></div>

          <div class="pause-secondary-links">
            ${canHostReset ? `<button class="quiet-link" id="btn-restart-lvl" type="button">${t.restartBtn}</button>` : ''}
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-resume')?.addEventListener('click', () => {
      this.setOverlayMode('hud');
      this.engine.setMode('playing');
    });
    this.modalHost.querySelector('#btn-pause-guide')?.addEventListener('click', () => {
      this.setOverlayMode('hud');
      this.engine.setMode('playing');
      this.startPostFallWalkthrough();
    });
    this.modalHost.querySelector('#btn-pause-everybody')?.addEventListener('click', () => {
      const nextPaused = !this.engine.getCoopState().partyPaused;
      this.engine.setPartyPaused(nextPaused);
      if (!nextPaused) {
        this.setOverlayMode('hud');
      }
    });
    this.modalHost.querySelector('#btn-pause-invite')?.addEventListener('click', () => {
      void this.shareOrCopyInviteLink(coop.roomCode);
    });
    this.modalHost.querySelector('#btn-pause-lobby')?.addEventListener('click', () => {
      this.persistActiveSave();
      this.engine.returnCoopToLobby();
    });
    this.modalHost.querySelector('#btn-pause-reward-ad')?.addEventListener('click', () => {
      let granted = false;
      crazyGames.requestRewardedAd(
        () => this.engine.setAdAudioPaused(true),
        () => {
          granted = true;
          this.engine.grantAdRewardSupply();
        },
        (err) => {
          this.engine.setAdAudioPaused(false);
          if (granted) {
            this.setOverlayMode('hud');
            this.engine.setMode('playing');
          } else if (err) {
            this.showNotification('Supply ad unavailable right now — continue exploring!');
          }
        },
      );
    });
    this.modalHost.querySelector('#btn-restart-lvl')?.addEventListener('click', () => {
      this.setOverlayMode('hud');
      if (coop.active) {
        this.engine.advanceCoopOrSoloNextLevel(activeId);
      } else {
        this.engine.startLevel(activeId, false);
      }
    });
    this.modalHost.querySelector('#btn-pause-settings')?.addEventListener('click', () => {
      this.returnToAfterModal = 'pause';
      this.showSettings();
    });
    this.modalHost.querySelector('#btn-quit-menu')?.addEventListener('click', () => {
      this.persistActiveSave();
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.showTitle();
    });
  }

  showLevelComplete(completedId: number, elapsed: number, destinationLevelIdOverride?: number): void {
    this.lastClearedTime = elapsed;
    const t = getUiStrings(this.settings.language);

    if (completedId === -1) {
      this.setOverlayMode('transition');
      this.modalHost.innerHTML = `
        <div class="screen-backdrop interactive">
          <div class="menu-shell" style="max-width:560px;">
            <div class="menu-kicker">${t.sandboxComplete}</div>
            <h2 class="menu-title" style="font-size:30px;">${t.testRoomCleared}</h2>
            <p class="menu-subtitle">${t.testRoomClearedBody(elapsed.toFixed(1))}</p>
            <div class="btn-stack">
              <button class="btn btn-primary" id="btn-replay-test" type="button">
                <span>${t.replayTestBtn}</span>
                <span class="btn-tag">${t.testHereTag}</span>
              </button>
              <button class="btn" id="btn-test-to-lvl0" type="button">
                <span>${t.storyStartBtn}</span>
                <span class="btn-tag">${t.storyStartTag}</span>
              </button>
              <button class="btn" id="btn-test-to-menu" type="button">
                <span>${t.quitMenuBtn}</span>
                <span class="btn-tag">MENU</span>
              </button>
            </div>
          </div>
        </div>
      `;
      this.modalHost.querySelector('#btn-replay-test')?.addEventListener('click', () => {
        this.setOverlayMode('hud');
        this.engine.startLevel(-1, false);
      });
      this.modalHost.querySelector('#btn-test-to-lvl0')?.addEventListener('click', () => {
        this.save.playMode = 'story';
        this.save.difficulty = 'survival';
        writeSaveData(this.save);
        this.engine.updateSaveRef(this.save);
        this.setOverlayMode('hud');
        this.engine.startLevel(-2, false);
      });
      this.modalHost.querySelector('#btn-test-to-menu')?.addEventListener('click', () => {
        this.showTitle();
      });
      return;
    }

    if (!this.save.completedLevels.includes(completedId)) {
      this.save.completedLevels.push(completedId);
    }

    const coop = this.engine.getCoopState();
    const isClientWaiting = coop.active && !coop.isHost;

    if (completedId >= 30 && !isClientWaiting) {
      this.save.totalEscapes += 1;
      const runTotal = this.engine.getRunElapsed();
      if (this.save.bestRunSeconds === null || runTotal < this.save.bestRunSeconds) {
        this.save.bestRunSeconds = Math.round(runTotal);
      }
      this.persistActiveSave();
      crazyGames.happytime();
      this.setOverlayMode('hud');
      this.engine.advanceCoopOrSoloNextLevel(-4);
      return;
    }

    this.pendingNextLevelId = destinationLevelIdOverride ?? (completedId >= 30 ? -4 : completedId + 1);
    if (this.pendingNextLevelId >= 0) {
      this.save.highestUnlocked = Math.max(this.save.highestUnlocked, this.pendingNextLevelId);
      this.save.currentLevel = this.pendingNextLevelId;
    }
    this.persistActiveSave();

    const clearedDef = getLevelDefinition(completedId);
    const nextDef = getLevelDefinition(this.pendingNextLevelId);
    const run = this.engine.getRunProgress();
    const runMins = String(Math.floor(run.runSeconds / 60)).padStart(2, '0');
    const runSecs = String(Math.floor(run.runSeconds % 60)).padStart(2, '0');
    const goalPct = Math.min(100, Math.max(4, Math.round((run.runSeconds / 900) * 100)));
    const nextGoalLabel =
      run.runSeconds < 300
        ? 'NEXT REWARD AT 05:00 (+ALMOND WATER)'
        : run.runSeconds < 600
          ? 'NEXT REWARD AT 10:00 (+BATTERY CELL)'
          : run.runSeconds < 900
            ? 'FINAL GOAL AT 15:00 (+MEDKIT & LEGEND BADGE)'
            : '15:00 ARCHIVE LEGEND UNLOCKED!';

    this.setOverlayMode('transition');
    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:600px;">
          <div class="menu-kicker">${t.noclipKicker} // ${clearedDef.code} · STREAK ${Math.max(1, run.floorStreak)}</div>
          <h2 class="menu-title" style="font-size:28px;">${t.levelSurvived(clearedDef.name)}</h2>
          <div class="stats-grid" style="margin:12px 0;">
            <div class="stat-box">
              <div class="stat-box-val">${this.lastClearedTime.toFixed(1)}s</div>
              <div class="stat-box-lbl">${t.clearTimeLbl}</div>
            </div>
            <div class="stat-box">
              <div class="stat-box-val">${this.save.completedLevels.filter((id) => id <= 30).length} / 31</div>
              <div class="stat-box-lbl">${t.archiveCompletionLbl}</div>
            </div>
            <div class="stat-box">
              <div class="stat-box-val">${run.entitiesScared}</div>
              <div class="stat-box-lbl">SCARED</div>
            </div>
          </div>
          <div class="retention-box">
            <div class="retention-row">
              <span>15-MIN SURVIVOR GOAL</span>
              <span>${runMins}:${runSecs} / 15:00 (${goalPct}%)</span>
            </div>
            <div class="retention-track"><div class="retention-fill" style="width:${goalPct}%"></div></div>
            <div class="retention-reward-pill">
              ${run.lastFloorReward ? `SUPPLY BONUS KEPT: ${this.escapeHtml(run.lastFloorReward)} · ` : ''}100% FLASHLIGHT NEXT FLOOR · ${nextGoalLabel}
            </div>
          </div>
          <div class="side-dossier" style="margin-bottom:14px;">
            <div class="dossier-heading">${t.approachingLbl} ${nextDef.code}: ${nextDef.name.toUpperCase()}</div>
            <div style="font-size:13px; color:var(--text-muted); line-height:1.45;">${nextDef.description}</div>
            <div style="font-family:var(--font-mono); font-size:12px; color:var(--accent-amber);">${t.threatClassLbl}: ${nextDef.survivalClass}</div>
          </div>
          <button class="btn btn-primary" id="btn-next-level" type="button" ${isClientWaiting ? 'disabled style="opacity:0.65; cursor:wait;"' : ''}>
            <span>${isClientWaiting ? 'WAITING FOR HOST TO DESCEND...' : t.enterNextBtn(nextDef.code, nextDef.name)}</span>
            <span class="btn-tag">${isClientWaiting ? 'CO-OP SYNC' : t.descendTag}</span>
          </button>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-next-level')?.addEventListener('click', () => {
      if (isClientWaiting) return;
      const proceed = () => {
        this.engine.setAdAudioPaused(false);
        this.setOverlayMode('hud');
        this.engine.advanceCoopOrSoloNextLevel(this.pendingNextLevelId);
      };
      if (this.pendingNextLevelId % 5 === 0) {
        crazyGames.requestMidgameAd(
          () => this.engine.setAdAudioPaused(true),
          proceed,
        );
      } else {
        proceed();
      }
    });
  }

  showDeath(levelId: number, killerKind?: EntityKind): void {
    this.setOverlayMode('dead');
    const t = getUiStrings(this.settings.language);
    const def = getLevelDefinition(levelId);
    const coop = this.engine.getCoopState();
    const canHostControl = !coop.active || coop.isHost;
    const killerProf = killerKind ? getEntityProfile(killerKind) : null;
    const aliveOthers = coop.active
      ? coop.players.filter((pl) => pl.connected && pl.id !== coop.localId && !pl.downed && !pl.dead).length
      : 0;
    const squadStillActive = coop.active && aliveOthers > 0;
    const causeLine = killerProf ? `${killerProf.combat.deathCauseLabel}.` : '';
    const counterTip = killerProf?.gazeFreeze
      ? 'HOW TO COUNTER: Keep looking directly at it while walking backward—it only moves when unseen!'
      : killerProf?.blindToLight
        ? 'HOW TO COUNTER: This creature hunts footsteps & splashes—Crouch quietly and use Lockers to hide!'
        : 'HOW TO COUNTER: Turn ON Flashlight [F / LIGHT] & aim straight in its face (≤2.5m) to scare it off, or hide in a Metal Locker!';

    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive" style="background:radial-gradient(circle at center, rgba(36, 6, 6, 0.72) 0%, rgba(4, 2, 2, 0.94) 100%);">
        <div class="menu-shell" style="max-width:540px; border-color:rgba(143, 40, 40, 0.56);">
          <div class="menu-kicker" style="color:#c44545;">${t.signalLostKicker} // ${def.code}${killerProf ? ` · ${killerProf.name.toUpperCase()}` : ''}</div>
          <h2 class="menu-title" style="color:#e6d4ca;">${t.tapeTerminated}</h2>
          <p class="menu-subtitle">${causeLine ? `<strong>${this.escapeHtml(causeLine)}</strong> ` : ''}${t.deathBody(def.code, def.name)}</p>
          <div class="retention-reward-pill" style="margin-bottom:12px; color:#fde68a; border-color:rgba(245,158,11,0.45); background:rgba(245,158,11,0.12);">${counterTip}</div>
          <div class="btn-stack">
            ${
              !coop.active && levelId >= 0 && this.save.playMode === 'story' && crazyGames.isSdkReady()
                ? `<button class="btn btn-primary" id="btn-death-reward-ad" type="button">
                    <span>SECOND CHANCE REVIVE (WATCH AD)</span>
                    <span class="btn-tag">KEEP PROGRESS</span>
                  </button>`
                : ''
            }
            ${
              squadStillActive
                ? `<button class="btn btn-primary" id="btn-respawn-coop" type="button">
                    <span>REJOIN SQUAD (RESPAWN NEAR TEAM)</span>
                    <span class="btn-tag">${aliveOthers} ALIVE</span>
                  </button>`
                : `<button class="btn btn-danger" id="btn-retry-lvl" type="button" ${canHostControl ? '' : 'disabled style="opacity:0.65;cursor:wait;"'}>
                    <span>${canHostControl ? t.retryBtn(def.code) : 'WAITING FOR HOST TO RETRY OR RETURN...'}</span>
                    <span class="btn-tag">${canHostControl ? t.respawnTag : 'CO-OP'}</span>
                  </button>`
            }
            ${
              coop.active && coop.isHost && !squadStillActive
                ? `<button class="btn" id="btn-dead-lobby" type="button">
                    <span>RETURN TO PARTY LOBBY</span>
                    <span class="btn-tag">KEEP SQUAD</span>
                  </button>`
                : ''
            }
            <button class="btn" id="btn-dead-menu" type="button">
              <span>${coop.active ? 'LEAVE PARTY & MENU' : t.quitMenuBtn}</span>
              <span class="btn-tag">MENU</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-death-reward-ad')?.addEventListener('click', () => {
      let revived = false;
      crazyGames.requestRewardedAd(
        () => this.engine.setAdAudioPaused(true),
        () => {
          revived = true;
          this.engine.grantAdRewardRevive();
        },
        (err) => {
          this.engine.setAdAudioPaused(false);
          if (revived) {
            this.setOverlayMode('hud');
          } else if (err) {
            this.showNotification('Rewarded ad unavailable right now — use Retry Sector below.');
          }
        },
      );
    });
    this.modalHost.querySelector('#btn-respawn-coop')?.addEventListener('click', () => {
      this.setOverlayMode('hud');
      this.engine.requestCoopRespawn();
    });
    this.modalHost.querySelector('#btn-retry-lvl')?.addEventListener('click', () => {
      if (!canHostControl) return;
      const runRetry = () => {
        this.engine.setAdAudioPaused(false);
        this.setOverlayMode('hud');
        if (this.engine.getCoopState().active) {
          this.engine.advanceCoopOrSoloNextLevel(levelId);
        } else {
          this.engine.startLevel(levelId, false);
        }
      };
      crazyGames.requestMidgameAd(() => this.engine.setAdAudioPaused(true), runRetry);
    });
    this.modalHost.querySelector('#btn-dead-lobby')?.addEventListener('click', () => {
      this.engine.returnCoopToLobby();
    });
    this.modalHost.querySelector('#btn-dead-menu')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.showTitle();
    });
  }

  showVictory(stage: 'cinematic' | 'choice_walk' | 'choice_inspect' | 'secret' | 'credits' = 'cinematic', elapsedRunSec?: number): void {
    if (typeof elapsedRunSec === 'number' && Number.isFinite(elapsedRunSec)) {
      this.lastClearedTime = elapsedRunSec;
    }
    this.setOverlayMode('victory');
    const t = getUiStrings(this.settings.language);
    const relicsFound = this.save.collectedRelics.length;
    const secretUnlocked = relicsFound >= 2 || this.save.discoveredNotes.length >= 10;

    if (stage === 'cinematic') {
      this.modalHost.innerHTML = `
        <div class="screen-backdrop interactive" style="background:linear-gradient(180deg, rgba(14,20,26,0.92) 0%, rgba(72,62,46,0.88) 55%, rgba(14,18,14,0.95) 100%);">
          <div class="menu-shell" style="max-width:680px; border-color:rgba(168, 149, 107, 0.45); background:rgba(10,12,15,0.92);">
            <div class="menu-kicker" style="color:var(--accent-amber);">${t.victoryKicker}</div>
            <h2 class="menu-title" style="font-size:32px;">${t.victoryTitle}</h2>
            <p class="menu-subtitle" style="color:#d8d5cc; line-height:1.65;">${t.victoryBody}</p>
            <div class="dossier-heading" style="margin-top:14px;">${t.finalChoiceHeading}</div>
            <div class="btn-stack">
              <button class="btn btn-primary" id="btn-end-walk" type="button">
                <span>${t.endingABtn}</span>
                <span class="btn-tag">BASELINE</span>
              </button>
              <button class="btn" id="btn-end-inspect" type="button">
                <span>${t.endingBBtn}</span>
                <span class="btn-tag">ANOMALY</span>
              </button>
              <button class="btn" id="btn-end-secret" type="button" ${secretUnlocked ? '' : 'disabled style="opacity:0.55;cursor:not-allowed;"'}>
                <span>${t.endingSecretBtn(relicsFound, 5)}</span>
                <span class="btn-tag">${secretUnlocked ? 'UNLOCKED' : 'NEED 2+'}</span>
              </button>
            </div>
          </div>
        </div>
      `;
      this.modalHost.querySelector('#btn-end-walk')?.addEventListener('click', () => this.showVictory('choice_walk'));
      this.modalHost.querySelector('#btn-end-inspect')?.addEventListener('click', () => this.showVictory('choice_inspect'));
      if (secretUnlocked) {
        this.modalHost.querySelector('#btn-end-secret')?.addEventListener('click', () => this.showVictory('secret'));
      }
      return;
    }

    if (stage !== 'credits') {
      const title =
        stage === 'secret'
          ? 'TRUE SECRET ENDING: PROJECT LIMINAL OVERRIDE'
          : stage === 'choice_inspect'
            ? 'ENDING B: THE DOOR THAT FOLLOWED YOU HOME'
            : 'ENDING A: SUNLIGHT & STATIC';
      const body =
        stage === 'secret'
          ? `Using the <strong>${relicsFound} Hidden Anomaly Relics</strong> recovered from Secret Sanctums across the deepest Backrooms, you unlock the sealed M.E.G. Root Core. The truth appears on screen: Levels 0 through 30 — and even this sunlit meadow — were simulated containment layers built to test whether consciousness can outrun infinity. The override collapses the yellow doorway into dust.`
          : stage === 'choice_inspect'
            ? 'You walk toward the lone wooden frame in the grass. As your hand touches the brass doorknob, the meadow breeze cools, damp beige carpet bleeds over the wildflowers beneath your boots, and the 60-hertz fluorescent buzz returns. Some doors were never meant to open from the inside.'
            : 'You unclip the humming M.E.G. recorder and leave it in the dew-wet grass. Walking steadily toward the distant hills, the air smells cleanly of pine and rain — yet every few hundred paces, the wind still carries the faint echo of flickering fluorescent tubes behind you.';

      this.modalHost.innerHTML = `
        <div class="screen-backdrop interactive">
          <div class="menu-shell" style="max-width:650px; border-color:rgba(52, 211, 153, 0.6);">
            <div class="menu-kicker" style="color:${stage === 'secret' ? '#38bdf8' : 'var(--accent-emerald)'};">${t.epilogueKicker}</div>
            <h2 class="menu-title" style="font-size:30px;">${title}</h2>
            <p class="menu-subtitle" style="color:#eceae0; line-height:1.65;">${body}</p>
            <div class="stats-grid" style="margin-bottom:20px;">
              <div class="stat-box">
                <div class="stat-box-val">${this.save.completedLevels.filter((id) => id <= 30).length} / 31</div>
                <div class="stat-box-lbl">${t.statCleared}</div>
              </div>
              <div class="stat-box">
                <div class="stat-box-val">${relicsFound} / 5</div>
                <div class="stat-box-lbl">${t.statRelics}</div>
              </div>
            </div>
            <button class="btn btn-primary" id="btn-show-credits" type="button">
              <span>${t.creditsBtn}</span>
              <span class="btn-tag">CREDITS</span>
            </button>
          </div>
        </div>
      `;
      this.modalHost.querySelector('#btn-show-credits')?.addEventListener('click', () => this.showVictory('credits'));
      return;
    }

    const coop = this.engine.getCoopState();
    const canReplay = !coop.active || coop.isHost;
    this.modalHost.innerHTML = `
      <div class="screen-backdrop interactive">
        <div class="menu-shell" style="max-width:640px; border-color:rgba(232, 185, 84, 0.55);">
          <div class="menu-kicker">THE BACKROOMS // CREDITS</div>
          <h2 class="menu-title" style="font-size:32px;">${t.creditsTitle}</h2>
          <div class="side-dossier" style="margin:14px 0; font-family:var(--font-mono); font-size:12px; line-height:1.7;">
            <div><strong>CAMPAIGN:</strong> Levels 0–30 (The Lobby → Poolrooms → Red Factory → Underwater Lab → White Infinity → Black Cathedral → The Last Room)</div>
            <div><strong>FINAL BOSS:</strong> The Architect of the Threshold</div>
            <div><strong>ENTITIES:</strong> Howler • Smiler • Skin-Stealer • Partygoer • Shadow Lurker • Hound • Faceling</div>
            <div><strong>STATS:</strong> Clear Time ${this.lastClearedTime.toFixed(1)}s • Logs ${this.save.discoveredNotes.filter((id) => id <= 30).length}/31 • Hidden Relics ${relicsFound}/5</div>
          </div>
          <div class="btn-stack">
            ${
              canReplay
                ? `<button class="btn btn-primary" id="btn-vic-replay30" type="button">
                    <span>${t.creditsReplay30}</span>
                    <span class="btn-tag">REPLAY</span>
                  </button>
                  <button class="btn" id="btn-vic-newrun" type="button">
                    <span>${t.creditsNewRun}</span>
                    <span class="btn-tag">NEW RUN</span>
                  </button>`
                : ''
            }
            ${
              coop.active && coop.isHost
                ? `<button class="btn" id="btn-vic-lobby" type="button">
                    <span>RETURN TO PARTY LOBBY</span>
                    <span class="btn-tag">KEEP SQUAD</span>
                  </button>`
                : ''
            }
            <button class="btn" id="btn-vic-menu" type="button">
              <span>${coop.active ? 'LEAVE PARTY & MENU' : t.quitMenuBtn}</span>
              <span class="btn-tag">MENU</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('#btn-vic-replay30')?.addEventListener('click', () => {
      this.setOverlayMode('hud');
      if (coop.active && coop.isHost) {
        this.engine.advanceCoopOrSoloNextLevel(30);
      } else {
        this.engine.startLevel(30, false);
      }
    });
    this.modalHost.querySelector('#btn-vic-newrun')?.addEventListener('click', () => {
      this.engine.resetRunTimer();
      this.setOverlayMode('hud');
      if (coop.active && coop.isHost) {
        this.engine.advanceCoopOrSoloNextLevel(0);
      } else {
        this.engine.startLevel(-2, false);
      }
    });
    this.modalHost.querySelector('#btn-vic-lobby')?.addEventListener('click', () => {
      this.engine.returnCoopToLobby();
    });
    this.modalHost.querySelector('#btn-vic-menu')?.addEventListener('click', () => {
      if (this.engine.getCoopState().active) {
        this.engine.leaveCoopRoom();
      }
      this.showTitle();
    });
  }

  startPostFallWalkthrough(): void {
    if (this.overlay !== 'hud') {
      this.setOverlayMode('hud');
    }
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    const ctrl = this.engine.getPlayerController();
    ctrl.setTouchMove(0, 0);
    ctrl.setTouchSprint(false);
    ctrl.setTouchCrouch(false);
    this.syncAutoTouchMode();

    const binds = normalizeKeyBindings(this.settings.keybinds);
    this.wtSteps = buildWalkthroughSteps({
      lang: this.settings.language,
      touch: this.touchEnabled,
      binds,
      isCoop: this.engine.getCoopState().active,
    });
    if (this.wtSteps.length === 0) {
      this.engine.setWalkthroughPaused(false);
      return;
    }

    this.wtIndex = 0;
    this.wtActive = true;
    this.walkthroughLayer.classList.remove('hidden');
    this.engine.setWalkthroughPaused(true);
    this.renderWalkthroughStep();
  }

  private renderWalkthroughStep(): void {
    if (!this.wtActive) return;
    const step = this.wtSteps[this.wtIndex];
    if (!step) {
      this.finishWalkthrough(true);
      return;
    }

    const t = getUiStrings(this.settings.language);
    const isSv = this.settings.language === 'sv';
    this.wtForcePanel = step.forceShowPanel ?? null;

    const showEmf = Boolean(this.settings.showEmf) || this.wtForcePanel === 'emf' || this.wtForcePanel === 'both';
    const showMap = Boolean(this.settings.showMinimap) || this.wtForcePanel === 'minimap' || this.wtForcePanel === 'both';
    this.emfPanelEl.classList.toggle('hidden', !showEmf);
    this.minimapWrapEl.classList.toggle('hidden', !showMap);

    if (this.wtForcePanel === 'emf' || this.wtForcePanel === 'both') {
      this.setText(this.emfStatusEl, t.emfNominal);
      this.emfStatusEl.style.color = 'var(--text-muted)';
      for (let i = 0; i < this.emfBars.length; i++) {
        this.emfBars[i].className = i < 3 ? 'emf-bar active-safe' : 'emf-bar';
      }
      this.emfArrowEl.style.display = 'inline-block';
      if (!this.emfDistEl.textContent || this.emfDistEl.textContent === '--m') {
        this.setText(this.emfDistEl, '24m');
      }
    }
    if (this.wtForcePanel === 'minimap' || this.wtForcePanel === 'both' || this.settings.showMinimap) {
      this.engine.refreshMinimap();
    }

    this.setText(this.wtKickerEl, step.kicker);
    this.setText(this.wtTitleEl, step.title);
    this.setText(this.wtBodyEl, step.body);

    if (step.visuals && step.visuals.length > 0) {
      this.wtVisualsEl.classList.remove('hidden');
      this.wtVisualsEl.innerHTML = step.visuals
        .map(
          (v) => `
          <div class="wt-vis-card">
            ${renderWalkthroughVisualSvg(v.kind)}
            <div class="wt-vis-lbl">${this.escapeHtml(v.label)}</div>
            <div class="wt-vis-cap">${this.escapeHtml(v.caption)}</div>
          </div>`,
        )
        .join('');
    } else {
      this.wtVisualsEl.classList.add('hidden');
      this.wtVisualsEl.innerHTML = '';
    }

    this.wtControlsEl.replaceChildren();
    for (const item of step.controls) {
      const pill = document.createElement('span');
      pill.className = 'wt-control-pill';
      pill.textContent = item;
      this.wtControlsEl.appendChild(pill);
    }

    const isLast = this.wtIndex >= this.wtSteps.length - 1;
    this.setText(this.wtSkipBtn, isSv ? 'HOPPA ÖVER' : 'SKIP');
    this.setText(
      this.wtNextBtn,
      isLast ? (isSv ? 'BÖRJA SPELA ►' : 'START PLAYING ►') : (isSv ? 'NÄSTA ►' : 'NEXT ►'),
    );
    this.setText(
      this.wtHintEl,
      this.touchEnabled
        ? isSv
          ? 'Tryck NÄSTA för nästa steg'
          : 'Tap NEXT to continue'
        : isSv
          ? 'Tryck [SPACE] eller NÄSTA'
          : 'Press [SPACE] or NEXT',
    );

    this.positionWalkthroughSpotlight();
    window.requestAnimationFrame(() => {
      if (this.wtActive) this.positionWalkthroughSpotlight();
    });
  }

  private positionWalkthroughSpotlight(): void {
    if (!this.wtActive) return;
    const step = this.wtSteps[this.wtIndex];
    if (!step) return;

    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    const cardRect = this.wtCardEl.getBoundingClientRect();
    const cardW = Math.max(240, Math.round(cardRect.width || Math.min(440, vw - 24)));
    const cardH = Math.max(150, Math.round(cardRect.height || 230));

    const selector =
      this.touchEnabled && step.touchTargetSelector ? step.touchTargetSelector : step.targetSelector;
    const target = selector ? (document.querySelector(selector) as HTMLElement | null) : null;
    const rect = target ? target.getBoundingClientRect() : null;
    const hasBox = Boolean(
      rect &&
        rect.width > 4 &&
        rect.height > 4 &&
        !target!.classList.contains('hidden') &&
        getComputedStyle(target!).display !== 'none',
    );

    if (!hasBox || !rect) {
      this.wtSpotlightEl.classList.add('hidden');
      this.wtDimFallbackEl.classList.remove('hidden');
      const left = Math.max(10, Math.min(vw - cardW - 10, Math.round((vw - cardW) * 0.5)));
      const top = Math.max(10, Math.min(vh - cardH - 10, Math.round((vh - cardH) * 0.5)));
      this.wtCardEl.style.left = `${left}px`;
      this.wtCardEl.style.top = `${top}px`;
      return;
    }

    const pad = 6;
    const boxLeft = Math.max(4, Math.floor(rect.left - pad));
    const boxTop = Math.max(4, Math.floor(rect.top - pad));
    const boxRight = Math.min(vw - 4, Math.ceil(rect.right + pad));
    const boxBottom = Math.min(vh - 4, Math.ceil(rect.bottom + pad));
    const boxW = Math.max(12, boxRight - boxLeft);
    const boxH = Math.max(12, boxBottom - boxTop);

    this.wtDimFallbackEl.classList.add('hidden');
    this.wtSpotlightEl.classList.remove('hidden');
    this.wtSpotlightEl.style.left = `${boxLeft}px`;
    this.wtSpotlightEl.style.top = `${boxTop}px`;
    this.wtSpotlightEl.style.width = `${boxW}px`;
    this.wtSpotlightEl.style.height = `${boxH}px`;

    const gap = 14;
    const boxCenterX = (boxLeft + boxRight) * 0.5;
    const boxCenterY = (boxTop + boxBottom) * 0.5;
    const spaceBelow = vh - boxBottom - gap - 10;
    const spaceAbove = boxTop - gap - 10;
    const spaceLeft = boxLeft - gap - 10;
    const spaceRight = vw - boxRight - gap - 10;

    let cardLeft: number;
    let cardTop: number;

    if (boxCenterY < vh * 0.48 && spaceBelow >= cardH) {
      cardTop = boxBottom + gap;
      cardLeft = Math.round(boxCenterX - cardW * 0.5);
    } else if (spaceAbove >= cardH) {
      cardTop = boxTop - gap - cardH;
      cardLeft = Math.round(boxCenterX - cardW * 0.5);
    } else if (spaceLeft >= cardW) {
      cardLeft = boxLeft - gap - cardW;
      cardTop = Math.round(boxCenterY - cardH * 0.5);
    } else if (spaceRight >= cardW) {
      cardLeft = boxRight + gap;
      cardTop = Math.round(boxCenterY - cardH * 0.5);
    } else if (spaceLeft >= spaceRight) {
      cardLeft = 10;
      cardTop = Math.round((vh - cardH) * 0.5);
    } else {
      cardLeft = vw - cardW - 10;
      cardTop = Math.round((vh - cardH) * 0.5);
    }

    cardLeft = Math.max(10, Math.min(vw - cardW - 10, cardLeft));
    cardTop = Math.max(10, Math.min(vh - cardH - 10, cardTop));
    this.wtCardEl.style.left = `${cardLeft}px`;
    this.wtCardEl.style.top = `${cardTop}px`;
  }

  private advanceWalkthroughStep(): void {
    if (!this.wtActive) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (this.wtIndex + 1 < this.wtSteps.length) {
      this.engine.getSoundEngine().playUiClick(true);
      this.wtIndex += 1;
      this.renderWalkthroughStep();
      return;
    }
    this.finishWalkthrough(true);
  }

  private finishWalkthrough(resumeGameplay = true): void {
    if (!this.wtActive) return;
    this.wtActive = false;
    this.wtForcePanel = null;
    this.walkthroughLayer.classList.add('hidden');
    this.wtSpotlightEl.classList.add('hidden');
    this.wtDimFallbackEl.classList.add('hidden');
    this.emfPanelEl.classList.toggle('hidden', !this.settings.showEmf);
    this.minimapWrapEl.classList.toggle('hidden', !this.settings.showMinimap);
    if (resumeGameplay) {
      this.engine.getSoundEngine().playUiClick(true);
      this.engine.setWalkthroughPaused(false);
    }
  }
}
