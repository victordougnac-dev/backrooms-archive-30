import { getEntityProfile } from '../entities/EntityProfiles.ts';
import type {
  AudioMixerSettings,
  BiomeId,
  CinematicEffectKind,
  DoorMaterial,
  EntityAudioCue,
  EntityKind,
  JumpscareStyleId,
  ObjectInteractionAudio,
  SurfaceMaterial,
  ThreatTier,
} from '../types.ts';
import { getLevelAcousticProfile, type LevelAcousticProfile, type ReverbPreset } from './LevelAcoustics.ts';

interface TrackedAmbientVoice {
  x: number;
  z: number;
  gainNode: GainNode;
  stopAt: number;
  fadeOnApproach: boolean;
  faded: boolean;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private horrorBus: GainNode | null = null;
  private entityBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbWetGain: GainNode | null = null;

  private ambientGain: GainNode | null = null;
  private tensionLayerGain: GainNode | null = null;
  private ambientOsc1: OscillatorNode | null = null;
  private ambientOsc2: OscillatorNode | null = null;
  private musicPadOsc1: OscillatorNode | null = null;
  private musicPadOsc2: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;

  private mixer: AudioMixerSettings = {
    master: 0.75,
    ambient: 0.85,
    music: 0.72,
    horror: 0.85,
    entity: 0.9,
    sfx: 0.86,
    ui: 0.75,
  };
  private muted = false;
  private platformMuted = false;
  private focusPaused = false;
  private menuAmbienceMuted = false;

  private menuAmbienceBus: GainNode | null = null;
  private menuRumbleOsc: OscillatorNode | null = null;
  private menuCreakTimer: number | null = null;
  private lastStepTime = 0;
  private lastEmfTime = 0;
  private lastHeartTime = 0;
  private nextHeartInterval = 0.88;
  private smoothedTension = 0;
  private lastCinematicSwellAt = -100;
  private lastBrownoutAt = -100;
  private activeProfile: LevelAcousticProfile | null = null;

  private listenerX = 0;
  private listenerY = 1.65;
  private listenerZ = 0;
  private listenerFwdX = 0;
  private listenerFwdZ = -1;
  private listenerRightX = 1;
  private listenerRightZ = 0;
  private ambientLfo: OscillatorNode | null = null;
  private menuAmbienceActive = false;
  private lastUiHoverAt = 0;
  private entityNoiseBuf: AudioBuffer | null = null;
  private brownNoiseBuf: AudioBuffer | null = null;
  private impulseCache = new Map<ReverbPreset, AudioBuffer>();
  private currentReverbPreset: ReverbPreset = 'corridor';
  private baseReverbWet = 0.16;
  private lastAmbientEventKind = '';
  private trackedVoices: TrackedAmbientVoice[] = [];
  private activeVoiceCount = 0;
  private activeEventCooldowns = new Map<string, number>();

  private introWindGain: GainNode | null = null;
  private introFridgeGain: GainNode | null = null;
  private introBuzzGain: GainNode | null = null;
  private introNodes: AudioNode[] = [];
  private fallWindGain: GainNode | null = null;
  private fallWindFilter: BiquadFilterNode | null = null;
  private fallBuzzGain: GainNode | null = null;
  private fallBuzzPanner: StereoPannerNode | null = null;
  private fallNodes: AudioNode[] = [];
  private lastFallStratum = -1;

  updateListener(x: number, z: number, fwdX: number, fwdZ: number, y = 1.65): void {
    this.listenerX = x;
    this.listenerY = y;
    this.listenerZ = z;
    const fl = Math.hypot(fwdX, fwdZ) || 1;
    const ux = fwdX / fl;
    const uz = fwdZ / fl;
    this.listenerFwdX = ux;
    this.listenerFwdZ = uz;
    this.listenerRightX = -uz;
    this.listenerRightZ = ux;

    if (this.ctx && this.ctx.listener) {
      try {
        const t = this.ctx.currentTime;
        const l = this.ctx.listener;
        if (l.positionX) {
          l.positionX.setValueAtTime(x, t);
          l.positionY.setValueAtTime(y, t);
          l.positionZ.setValueAtTime(z, t);
          l.forwardX.setValueAtTime(ux, t);
          l.forwardY.setValueAtTime(0, t);
          l.forwardZ.setValueAtTime(uz, t);
          l.upX.setValueAtTime(0, t);
          l.upY.setValueAtTime(1, t);
          l.upZ.setValueAtTime(0, t);
        }
      } catch {
        // ignore older browsers
      }
    }

    // Fade uncanny distant sounds when the player approaches closely to investigate
    if (this.ctx && this.trackedVoices.length > 0) {
      const now = this.ctx.currentTime;
      for (let i = this.trackedVoices.length - 1; i >= 0; i--) {
        const tv = this.trackedVoices[i];
        if (now > tv.stopAt) {
          this.trackedVoices.splice(i, 1);
          continue;
        }
        if (tv.fadeOnApproach && !tv.faded) {
          const d = Math.hypot(tv.x - x, tv.z - z);
          if (d < 8.5) {
            tv.faded = true;
            try {
              tv.gainNode.gain.cancelScheduledValues(now);
              tv.gainNode.gain.setValueAtTime(Math.max(0.001, tv.gainNode.gain.value), now);
              tv.gainNode.gain.exponentialRampToValueAtTime(0.0005, now + 0.35);
            } catch {
              // ignore scheduled automation error
            }
          }
        }
      }
    }
  }

  private getEffectiveMasterGain(): number {
    return this.muted || this.platformMuted || this.focusPaused ? 0 : this.mixer.master;
  }

  setFocusPaused(paused: boolean): void {
    this.focusPaused = paused;
    if (!this.ctx) return;
    if (paused) {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
      if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        void this.ctx.suspend().catch(() => {});
      }
    } else {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), this.ctx.currentTime, 0.08);
      }
    }
  }

  ensureContext(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this.focusPaused) {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-15, this.ctx.currentTime);
    this.compressor.knee.setValueAtTime(14, this.ctx.currentTime);
    this.compressor.ratio.setValueAtTime(4.8, this.ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
    this.compressor.release.setValueAtTime(0.2, this.ctx.currentTime);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.getEffectiveMasterGain();

    this.ambientBus = this.ctx.createGain();
    this.ambientBus.gain.value = this.mixer.ambient;
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.mixer.music;
    this.horrorBus = this.ctx.createGain();
    this.horrorBus.gain.value = this.mixer.horror ?? 0.85;
    this.entityBus = this.ctx.createGain();
    this.entityBus.gain.value = this.mixer.entity;
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.mixer.sfx;
    this.uiBus = this.ctx.createGain();
    this.uiBus.gain.value = this.mixer.ui;

    this.ambientBus.connect(this.masterGain);
    this.musicBus.connect(this.masterGain);
    this.horrorBus.connect(this.masterGain);
    this.entityBus.connect(this.masterGain);
    this.sfxBus.connect(this.masterGain);
    this.uiBus.connect(this.masterGain);

    // Shared procedural room reverb bus across spatial ambient, sfx, horror, and entity audio
    if (typeof this.ctx.createConvolver === 'function') {
      this.reverbNode = this.ctx.createConvolver();
      this.reverbWetGain = this.ctx.createGain();
      this.reverbWetGain.gain.value = this.baseReverbWet;
      this.reverbNode.buffer = this.buildRoomImpulse(this.currentReverbPreset);
      this.reverbNode.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.masterGain);
    }

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);

    if (typeof document !== 'undefined') {
      const reviveAudio = () => {
        if (!this.ctx || this.focusPaused) return;
        const state = this.ctx.state as string;
        if (state === 'suspended' || state === 'interrupted') {
          void this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('touchend', reviveAudio, { passive: true });
      document.addEventListener('pointerdown', reviveAudio, { passive: true });
    }
  }

  private buildRoomImpulse(preset: ReverbPreset): AudioBuffer | null {
    const cached = this.impulseCache.get(preset);
    if (cached) return cached;
    if (!this.ctx) return null;
    const dur =
      preset === 'void'
        ? 3.1
        : preset === 'cavern'
          ? 2.55
          : preset === 'poolrooms'
            ? 2.15
            : preset === 'hall'
              ? 1.75
              : preset === 'hotel'
                ? 1.02
                : preset === 'office'
                  ? 0.82
                  : preset === 'house'
                    ? 0.45
                    : preset === 'meadow'
                      ? 0.55
                      : 0.56;
    const decay =
      preset === 'poolrooms'
        ? 2.05
        : preset === 'cavern' || preset === 'void'
          ? 1.85
          : preset === 'hall'
            ? 2.4
            : 3.45;
    const rate = this.ctx.sampleRate;
    const len = Math.max(1024, Math.floor(rate * dur));
    const buf = this.ctx.createBuffer(2, len, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      const damp = preset === 'poolrooms' ? 0.55 : preset === 'hotel' || preset === 'house' ? 0.22 : 0.34;
      let env = 1.0;
      const envDecay = Math.exp((-decay * 2.2) / len);
      for (let i = 0; i < len; i++) {
        const raw = (Math.random() * 2 - 1) * env;
        env *= envDecay;
        lp = lp + (raw - lp) * damp;
        data[i] = lp;
      }
    }
    this.impulseCache.set(preset, buf);
    return buf;
  }

  setMixer(next: AudioMixerSettings): void {
    this.mixer = { ...next, horror: next.horror ?? this.mixer.horror ?? 0.85 };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), now, 0.04);
    }
    if (this.ambientBus) this.ambientBus.gain.setTargetAtTime(this.mixer.ambient, now, 0.04);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.mixer.music, now, 0.04);
    if (this.horrorBus) this.horrorBus.gain.setTargetAtTime(this.mixer.horror ?? 0.85, now, 0.04);
    if (this.entityBus) this.entityBus.gain.setTargetAtTime(this.mixer.entity, now, 0.04);
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.mixer.sfx, now, 0.04);
    if (this.uiBus) this.uiBus.gain.setTargetAtTime(this.mixer.ui, now, 0.04);
    this.syncMenuAmbienceGain();
  }

  setVolume(vol: number): void {
    this.mixer.master = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), this.ctx.currentTime, 0.05);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), this.ctx.currentTime, 0.05);
    }
  }

  setPlatformMuted(muted: boolean): void {
    this.platformMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), this.ctx.currentTime, 0.05);
    }
  }

  private syncMenuAmbienceGain(): void {
    if (this.menuAmbienceBus && this.ctx) {
      const target = this.menuAmbienceMuted ? 0 : this.mixer.music;
      this.menuAmbienceBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  setMenuAmbienceVolume(vol: number): void {
    this.mixer.music = Math.max(0, Math.min(1, vol));
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.mixer.music, this.ctx.currentTime, 0.05);
    }
    this.syncMenuAmbienceGain();
  }

  setMenuAmbienceMuted(muted: boolean): void {
    this.menuAmbienceMuted = muted;
    this.syncMenuAmbienceGain();
  }

  startBiomeAmbience(biome: BiomeId): void {
    this.startLevelSoundscape(-1, biome);
  }

  private getBrownNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.brownNoiseBuf) return this.brownNoiseBuf;
    const bufferSize = this.ctx.sampleRate * 4;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.032 * white) / 1.032;
      lastOut = data[i];
    }
    this.brownNoiseBuf = noiseBuffer;
    return noiseBuffer;
  }

  startLevelSoundscape(levelId: number, biome: BiomeId): void {
    this.ensureContext();
    if (!this.ctx || !this.ambientBus || !this.musicBus) return;
    this.stopAmbience();

    const profile = getLevelAcousticProfile(levelId, biome);
    this.activeProfile = profile;
    this.currentReverbPreset = profile.reverbPreset;
    this.baseReverbWet = profile.reverbWet;

    if (this.reverbNode && this.reverbWetGain) {
      this.reverbNode.buffer = this.buildRoomImpulse(profile.reverbPreset);
      this.reverbWetGain.gain.setTargetAtTime(profile.reverbWet, this.ctx.currentTime, 0.25);
    }

    const now = this.ctx.currentTime;

    // Layer A: Environmental foundation gain
    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.setValueAtTime(0.001, now);
    this.ambientGain.gain.linearRampToValueAtTime(profile.ambientBaseGain, now + 1.2);
    this.ambientGain.connect(this.ambientBus);

    // Slow breathing room-tone modulation
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = profile.lfoHz;
    lfoGain.gain.value = profile.quiet ? 0.012 : 0.022;
    lfo.connect(lfoGain);
    lfoGain.connect(this.ambientGain.gain);
    lfo.start(now);
    this.ambientLfo = lfo;

    // Layer A.1: Level-tuned architectural electrical / mechanical / harmonic hum
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc1.type = profile.humTypeA;
    osc1.frequency.value = profile.humFreqA;
    osc2.type = profile.humTypeB;
    osc2.frequency.value = profile.humFreqB;
    oscGain.gain.value = profile.humGain;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = profile.humFilterHz;

    osc1.connect(lowpass);
    osc2.connect(lowpass);
    lowpass.connect(oscGain);
    oscGain.connect(this.ambientGain);
    osc1.start(now);
    osc2.start(now);
    this.ambientOsc1 = osc1;
    this.ambientOsc2 = osc2;

    // Layer A.2: Filtered HVAC / wind / acoustic air bed
    const noiseBuffer = this.getBrownNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = profile.airFreq;
      filter.Q.value = profile.airQ;

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.value = profile.airGain;

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.ambientGain);
      noise.start(now);
      this.noiseSource = noise;
    }

    // Layer C: Dynamic psychological tension bed (breathes up only when danger/darkness rises!)
    const padA = this.ctx.createOscillator();
    const padB = this.ctx.createOscillator();
    const padFilter = this.ctx.createBiquadFilter();
    const padGain = this.ctx.createGain();
    padA.type = 'sine';
    padB.type = 'sine';
    padA.frequency.value = profile.tensionBaseHz;
    padB.frequency.value = profile.tensionBaseHz * profile.tensionRatio;
    padFilter.type = 'lowpass';
    padFilter.frequency.value = levelId === -4 ? 420 : 185;

    const initialBed =
      levelId === -4 ? profile.tensionGain : profile.quiet ? 0.004 : profile.tensionGain * 0.55;
    padGain.gain.setValueAtTime(0.0005, now);
    padGain.gain.linearRampToValueAtTime(initialBed, now + 2.0);
    padA.connect(padFilter);
    padB.connect(padFilter);
    padFilter.connect(padGain);
    padGain.connect(this.musicBus);
    padA.start(now);
    padB.start(now);
    this.musicPadOsc1 = padA;
    this.musicPadOsc2 = padB;
    this.tensionLayerGain = padGain;
  }

  /** Smoothly adjusts room reverb wet/dry mix from real corridor/hall openness & ceiling height */
  updateRoomAcoustics(avgWallDist: number, ceilHeight: number): void {
    if (!this.ctx || !this.reverbWetGain) return;
    const spaceFactor = Math.max(0, Math.min(1, (avgWallDist - 2.2) / 14 + (ceilHeight - 3.0) / 14));
    const targetWet = Math.max(0.09, Math.min(0.46, this.baseReverbWet * (0.72 + spaceFactor * 0.72)));
    this.reverbWetGain.gain.setTargetAtTime(targetWet, this.ctx.currentTime, 0.35);
  }

  /**
   * Drives Layer C (psychological tension swells), dynamic ambience contrast, subtle unscripted
   * horror swells/brownouts, and the smoothed variable-BPM heartbeat pulse engine.
   */
  updateDynamicAtmosphere(
    dt: number,
    params: {
      nearEntityDist: number;
      sawEntityDist: number;
      inChase: boolean;
      sanity: number;
      levelId: number;
      flashlightOn: boolean;
      isMoving: boolean;
    },
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;

    const targetFromDist = params.nearEntityDist < 14 ? 1 - params.nearEntityDist / 14 : 0;
    const targetFromSight = params.sawEntityDist < 22 ? (1 - params.sawEntityDist / 22) * 0.65 : 0;
    const targetFromSanity = params.sanity < 45 ? ((45 - params.sanity) / 45) * 0.55 : 0;
    const chaseFloor = params.inChase ? 0.78 : 0;
    const rawUrgency = Math.max(targetFromDist, targetFromSight, targetFromSanity, chaseFloor);

    // Fast rise on threat, slow natural fade-out (~3s) when threat disappears
    const rate = rawUrgency > this.smoothedTension ? 3.2 : 0.36;
    this.smoothedTension += (rawUrgency - this.smoothedTension) * Math.min(1, dt * rate);

    const now = this.ctx.currentTime;
    const prof = this.activeProfile;
    if (this.tensionLayerGain && prof && prof.levelId !== -4 && prof.levelId !== -2) {
      const base = prof.quiet ? 0.004 : prof.tensionGain * 0.55;
      const peak = prof.levelId >= 29 ? 0.068 : 0.054;
      const nextPad = Math.min(peak, base + this.smoothedTension * 0.042);
      this.tensionLayerGain.gain.setTargetAtTime(nextPad, now, 0.25);
    }

    // Subtle organic darkness / listening tension: drop noise slightly when player stands completely still
    if (this.ambientGain && prof && prof.levelId >= 0) {
      const stillFactor = params.isMoving ? 1.0 : 0.88;
      const dangerDuck = 1 - Math.min(0.28, this.smoothedTension * 0.28);
      this.ambientGain.gain.setTargetAtTime(prof.ambientBaseGain * stillFactor * dangerDuck, now, 0.4);
    }

    // Drive organic heartbeat / pulse system
    if (this.smoothedTension > 0.08 && params.levelId !== -4) {
      this.playHeartbeat(this.smoothedTension);
    }

    // Rare unscripted electrical brownout or subtle sub-swell on appropriate Backrooms levels
    if (params.levelId >= 0 && params.levelId !== 28 && !params.inChase) {
      if (
        (prof?.foundationType === 'fluorescent_60hz' || prof?.foundationType === 'electrical_grid') &&
        now - this.lastBrownoutAt > 36 &&
        Math.random() < dt * 0.018
      ) {
        this.lastBrownoutAt = now;
        this.playCinematicEffect('electrical_brownout');
      } else if (
        this.smoothedTension > 0.28 &&
        now - this.lastCinematicSwellAt > 24 &&
        Math.random() < dt * 0.06
      ) {
        this.lastCinematicSwellAt = now;
        this.playCinematicEffect(Math.random() < 0.5 ? 'sub_drone_swell' : 'reverse_shimmer');
      }
    }
  }

  /** Plays realistic cinematic horror sound effects routed cleanly through horrorBus & spatial reverb */
  playCinematicEffect(
    kind: CinematicEffectKind,
    wx?: number,
    wz?: number,
    wy?: number,
    occluded = false,
  ): void {
    this.ensureContext();
    if (!this.ctx) return;
    const bus = this.horrorBus ?? this.sfxBus;
    if (!bus || this.activeVoiceCount >= 14) return;

    const now = this.ctx.currentTime;
    const cooldownKey = `fx_${kind}`;
    const lastAt = this.activeEventCooldowns.get(cooldownKey) ?? -100;
    if (now - lastAt < 1.8) return;
    this.activeEventCooldowns.set(cooldownKey, now);

    const { dest, gainScale } = this.createSpatialTarget(bus, wx, wz, 34, wy, occluded);
    if (gainScale <= 0.01) return;

    const jitter = 0.94 + Math.random() * 0.12;
    this.activeVoiceCount += 1;

    if (kind === 'sub_drone_swell') {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(38 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(52 * jitter, now + 2.4);
      osc2.frequency.setValueAtTime(57 * jitter, now);
      osc2.frequency.exponentialRampToValueAtTime(76 * jitter, now + 2.4);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(90, now);
      lp.frequency.linearRampToValueAtTime(220, now + 2.1);
      g.gain.setValueAtTime(0.0005, now);
      g.gain.exponentialRampToValueAtTime(0.11 * gainScale, now + 2.0);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.onended = () => {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
      };
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 2.85);
      osc2.stop(now + 2.85);
      return;
    }

    if (kind === 'metallic_resonance') {
      const partials = [1.0, 2.76, 5.4, 8.93];
      const baseHz = (135 + Math.random() * 60) * jitter;
      let firstOsc: OscillatorNode | null = null;
      partials.forEach((ratio, idx) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(baseHz * ratio, now);
        osc.frequency.exponentialRampToValueAtTime(baseHz * ratio * 0.985, now + 1.8);
        const vol = (0.065 / (idx + 1)) * gainScale;
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.0006, now + (1.9 - idx * 0.3));
        osc.connect(g);
        g.connect(dest);
        if (this.reverbNode) {
          const rev = this.ctx.createGain();
          rev.gain.value = 0.42;
          g.connect(rev);
          rev.connect(this.reverbNode);
        }
        if (idx === 0) firstOsc = osc;
        osc.start(now);
        osc.stop(now + 1.95);
      });
      if (firstOsc) {
        (firstOsc as OscillatorNode).onended = () => {
          this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
        };
      } else {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
      }
      return;
    }

    if (kind === 'reverse_shimmer') {
      const buf = this.getBrownNoiseBuffer();
      if (!buf) {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 4.2;
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(1450 * jitter, now + 1.25);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(0.09 * gainScale, now + 1.22);
      g.gain.linearRampToValueAtTime(0.0005, now + 1.28);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.onended = () => {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
      };
      src.start(now, Math.random() * 1.5, 1.3);
      return;
    }

    if (kind === 'electrical_brownout') {
      // Ballast sputter -> brief blackout drop -> fluorescent re-strike hum
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.setValueAtTime(240, now + 0.08);
      osc.frequency.setValueAtTime(120, now + 0.16);
      osc.frequency.setValueAtTime(180, now + 0.65);
      osc.frequency.exponentialRampToValueAtTime(120, now + 1.15);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      g.gain.setValueAtTime(0.055 * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      g.gain.setValueAtTime(0.048 * gainScale, now + 0.66);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.onended = () => {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
      };
      osc.start(now);
      osc.stop(now + 1.22);
      if (this.ambientGain && this.activeProfile) {
        const cur = this.activeProfile.ambientBaseGain;
        this.ambientGain.gain.setValueAtTime(cur * 0.25, now + 0.18);
        this.ambientGain.gain.linearRampToValueAtTime(cur, now + 0.85);
      }
      return;
    }

    if (kind === 'dissonant_whisper') {
      const buf = this.getEntityNoiseBuffer();
      if (!buf) {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(640 * jitter, now);
      bp.frequency.linearRampToValueAtTime(1420 * jitter, now + 0.55);
      bp.Q.value = 5.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.055 * gainScale, now + 0.22);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.92);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      if (wx !== undefined && wz !== undefined) {
        this.trackedVoices.push({ x: wx, z: wz, gainNode: g, stopAt: now + 0.95, fadeOnApproach: true, faded: false });
      }
      src.onended = () => {
        this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
      };
      src.start(now, Math.random() * 0.3, 0.95);
      return;
    }

    if (kind === 'objective_discovery') {
      // Muted analog tape tone + sub anchor (restrained, non-arcade)
      for (const [idx, hz] of [146.83, 220.0].entries()) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, now + idx * 0.12);
        g.gain.setValueAtTime(0.001, now + idx * 0.12);
        g.gain.linearRampToValueAtTime(0.065 * gainScale, now + idx * 0.12 + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.35);
        osc.connect(g);
        g.connect(dest);
        if (idx === 0) {
          osc.onended = () => {
            this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
          };
        }
        osc.start(now + idx * 0.12);
        osc.stop(now + 1.38);
      }
      return;
    }

    // distant_slam
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(84 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.32);
    g.gain.setValueAtTime(0.14 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(dest);
    if (this.reverbNode) {
      const r = this.ctx.createGain();
      r.gain.value = 0.4;
      g.connect(r);
      r.connect(this.reverbNode);
    }
    this.playNoiseBurstTo(dest, 0.18, 420, 0.075 * gainScale);
    osc.onended = () => {
      this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
    };
    osc.start(now);
    osc.stop(now + 0.45);
  }

  /** Material-specific multi-stage mechanical door sound sequences synced to physical motion */
  playDoorInteraction(
    material: DoorMaterial,
    action: 'open' | 'close' | 'locked',
    wx?: number,
    wz?: number,
    wy?: number,
    occluded = false,
  ): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const { dest, gainScale } = this.createSpatialTarget(this.sfxBus, wx, wz, 28, wy, occluded);
    if (gainScale <= 0.01) return;

    const now = this.ctx.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;

    if (action === 'locked' || material === 'locked') {
      for (const off of [0, 0.11]) {
        this.playNoiseBurstTo(dest, 0.04, 1550 * jitter, 0.11 * gainScale, now + off);
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340 * jitter, now + off);
        osc.frequency.exponentialRampToValueAtTime(110, now + off + 0.045);
        g.gain.setValueAtTime(0.095 * gainScale, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.055);
        osc.connect(g);
        g.connect(dest);
        osc.start(now + off);
        osc.stop(now + off + 0.06);
      }
      return;
    }

    if (material === 'electronic' || material === 'elevator') {
      // Digital relay chirp + motorized track slide + cushioned bumper lock
      const chirp = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      chirp.type = 'sine';
      chirp.frequency.setValueAtTime(material === 'electronic' ? 1120 : 620, now);
      chirp.frequency.setValueAtTime(action === 'open' ? 1420 : 540, now + 0.055);
      cg.gain.setValueAtTime(0.05 * gainScale, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      chirp.connect(cg);
      cg.connect(dest);
      chirp.start(now);
      chirp.stop(now + 0.13);

      const servo = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      servo.type = 'triangle';
      servo.frequency.setValueAtTime(action === 'open' ? 118 : 152, now + 0.06);
      servo.frequency.linearRampToValueAtTime(action === 'open' ? 168 : 96, now + 0.44);
      sg.gain.setValueAtTime(0.001, now + 0.06);
      sg.gain.linearRampToValueAtTime(0.068 * gainScale, now + 0.14);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      servo.connect(sg);
      sg.connect(dest);
      servo.start(now + 0.06);
      servo.stop(now + 0.5);
      this.playNoiseBurstTo(dest, 0.32, 720, 0.045 * gainScale, now + 0.08);

      if (action === 'close') {
        const seal = this.ctx.createOscillator();
        const tg = this.ctx.createGain();
        seal.type = 'sine';
        seal.frequency.setValueAtTime(88, now + 0.4);
        seal.frequency.exponentialRampToValueAtTime(34, now + 0.54);
        tg.gain.setValueAtTime(0.14 * gainScale, now + 0.4);
        tg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        seal.connect(tg);
        tg.connect(dest);
        seal.start(now + 0.4);
        seal.stop(now + 0.58);
      }
      return;
    }

    const isHeavy = material === 'heavy_metal' || material === 'industrial' || material === 'mechanical';
    // Stage 1: Handle depression / latch disengage
    this.playNoiseBurstTo(dest, 0.045, isHeavy ? 1280 : 1850, 0.095 * gainScale, now);

    // Stage 2: Hinge strain / swing friction
    const hinge = this.ctx.createOscillator();
    const hGain = this.ctx.createGain();
    hinge.type = material === 'damaged' ? 'sawtooth' : isHeavy ? 'sawtooth' : 'triangle';
    const startHz = (material === 'damaged' ? 290 : isHeavy ? 115 : 178) * jitter;
    const endHz = startHz * (action === 'open' ? 1.28 : 0.78);
    hinge.frequency.setValueAtTime(startHz, now + 0.04);
    hinge.frequency.linearRampToValueAtTime(endHz, now + 0.36);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isHeavy ? 260 : 420;
    bp.Q.value = material === 'damaged' ? 4.5 : 2.1;
    hGain.gain.setValueAtTime(0.001, now + 0.04);
    hGain.gain.linearRampToValueAtTime((material === 'damaged' ? 0.048 : 0.036) * gainScale, now + 0.14);
    hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    hinge.connect(bp);
    bp.connect(hGain);
    hGain.connect(dest);
    hinge.start(now + 0.04);
    hinge.stop(now + 0.44);

    // Stage 3: Frame contact thud + latch settle (stronger when closing)
    const impactOffset = action === 'close' ? 0.28 : 0.32;
    const thud = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isHeavy ? 78 : 108, now + impactOffset);
    thud.frequency.exponentialRampToValueAtTime(isHeavy ? 28 : 38, now + impactOffset + 0.15);
    tGain.gain.setValueAtTime((action === 'close' ? (isHeavy ? 0.2 : 0.15) : 0.055) * gainScale, now + impactOffset);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + impactOffset + 0.17);
    thud.connect(tGain);
    tGain.connect(dest);
    thud.start(now + impactOffset);
    thud.stop(now + impactOffset + 0.19);
    if (action === 'close') {
      this.playNoiseBurstTo(dest, 0.06, isHeavy ? 640 : 980, 0.095 * gainScale, now + impactOffset + 0.02);
    }
  }

  /** Distinct mechanical / tactile interaction audio for switches, valves, breakers, pickups, portals */
  playObjectInteraction(
    kind: ObjectInteractionAudio,
    wx?: number,
    wz?: number,
    wy?: number,
    occluded = false,
  ): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const { dest, gainScale } = this.createSpatialTarget(this.sfxBus, wx, wz, 28, wy, occluded);
    if (gainScale <= 0.01) return;
    const now = this.ctx.currentTime;

    if (kind === 'collect_note') {
      // Fibrous crisp paper lift + rustle
      this.playNoiseBurstTo(dest, 0.09, 2650, 0.072 * gainScale, now);
      this.playNoiseBurstTo(dest, 0.08, 1850, 0.055 * gainScale, now + 0.06);
      return;
    }

    if (kind === 'breaker_fuse') {
      // Ceramic fuse socket snap + heavy switch clunk + 60Hz energize
      this.playNoiseBurstTo(dest, 0.045, 1380, 0.13 * gainScale, now);
      const clunk = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      clunk.type = 'triangle';
      clunk.frequency.setValueAtTime(160, now + 0.05);
      clunk.frequency.exponentialRampToValueAtTime(48, now + 0.16);
      cg.gain.setValueAtTime(0.15 * gainScale, now + 0.05);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      clunk.connect(cg);
      cg.connect(dest);
      clunk.start(now + 0.05);
      clunk.stop(now + 0.2);

      const hum = this.ctx.createOscillator();
      const hg = this.ctx.createGain();
      hum.type = 'sawtooth';
      hum.frequency.setValueAtTime(120, now + 0.11);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 280;
      hg.gain.setValueAtTime(0.04 * gainScale, now + 0.11);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      hum.connect(lp);
      lp.connect(hg);
      hg.connect(dest);
      hum.start(now + 0.11);
      hum.stop(now + 0.44);
      return;
    }

    if (kind === 'valve_wheel') {
      // Heavy pipe wheel squeak + pressurized steam/drainage rush
      const squeak = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      squeak.type = 'sawtooth';
      squeak.frequency.setValueAtTime(280, now);
      squeak.frequency.linearRampToValueAtTime(410, now + 0.24);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 540;
      bp.Q.value = 4.0;
      sg.gain.setValueAtTime(0.055 * gainScale, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      squeak.connect(bp);
      bp.connect(sg);
      sg.connect(dest);
      squeak.start(now);
      squeak.stop(now + 0.3);
      this.playNoiseBurstTo(dest, 0.55, 880, 0.11 * gainScale, now + 0.15);
      return;
    }

    if (kind === 'console_button' || kind === 'switch_flip' || kind === 'elevator_call') {
      this.playNoiseBurstTo(dest, 0.03, 1950, 0.095 * gainScale, now);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'elevator_call' ? 659 : 480, now + 0.04);
      osc.frequency.exponentialRampToValueAtTime(kind === 'elevator_call' ? 523 : 320, now + 0.22);
      g.gain.setValueAtTime(0.075 * gainScale, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + 0.04);
      osc.stop(now + 0.3);
      return;
    }

    if (kind === 'almond_drink') {
      this.playNoiseBurstTo(dest, 0.05, 1650, 0.07 * gainScale, now);
      this.playNoiseBurstTo(dest, 0.16, 620, 0.08 * gainScale, now + 0.09);
      return;
    }

    if (kind === 'medkit_heal' || kind === 'revive_stabilize') {
      this.playNoiseBurstTo(dest, 0.12, 2200, 0.085 * gainScale, now);
      const warm = this.ctx.createOscillator();
      const wg = this.ctx.createGain();
      warm.type = 'sine';
      warm.frequency.setValueAtTime(196, now + 0.08);
      warm.frequency.exponentialRampToValueAtTime(293.66, now + 0.35);
      wg.gain.setValueAtTime(0.055 * gainScale, now + 0.08);
      wg.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      warm.connect(wg);
      wg.connect(dest);
      warm.start(now + 0.08);
      warm.stop(now + 0.42);
      return;
    }

    if (kind === 'battery_swap') {
      this.playNoiseBurstTo(dest, 0.035, 1750, 0.1 * gainScale, now);
      this.playNoiseBurstTo(dest, 0.04, 1180, 0.095 * gainScale, now + 0.09);
      return;
    }

    if (kind === 'portal_noclip') {
      this.playNoclipExit();
      return;
    }

    // collect_item / cabinet_drawer fallback
    this.playNoiseBurstTo(dest, 0.075, kind === 'cabinet_drawer' ? 540 : 1240, 0.095 * gainScale, now);
  }

  stopFallAudio(playLandingImpact = false): void {
    try {
      for (const n of this.fallNodes) {
        if ('stop' in n && typeof (n as OscillatorNode).stop === 'function') {
          (n as OscillatorNode).stop();
        }
      }
    } catch {
      // already stopped
    }
    this.fallWindGain = null;
    this.fallWindFilter = null;
    this.fallBuzzGain = null;
    this.fallBuzzPanner = null;
    this.fallNodes = [];
    this.lastFallStratum = -1;
    if (playLandingImpact) {
      this.playIntroFoley('carpet_land');
    }
  }

  stopAmbience(): void {
    if (this.menuCreakTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.menuCreakTimer);
      this.menuCreakTimer = null;
    }
    try {
      this.ambientOsc1?.stop();
      this.ambientOsc2?.stop();
      this.musicPadOsc1?.stop();
      this.musicPadOsc2?.stop();
      this.menuRumbleOsc?.stop();
      this.ambientLfo?.stop();
      this.noiseSource?.stop();
      for (const n of this.introNodes) {
        if ('stop' in n && typeof (n as OscillatorNode).stop === 'function') {
          (n as OscillatorNode).stop();
        }
      }
    } catch {
      // already stopped
    }
    this.stopFallAudio(false);
    this.ambientOsc1 = null;
    this.ambientOsc2 = null;
    this.musicPadOsc1 = null;
    this.musicPadOsc2 = null;
    this.menuRumbleOsc = null;
    this.ambientLfo = null;
    this.noiseSource = null;
    this.ambientGain = null;
    this.tensionLayerGain = null;
    this.menuAmbienceBus = null;
    this.introWindGain = null;
    this.introFridgeGain = null;
    this.introBuzzGain = null;
    this.introNodes = [];
    this.trackedVoices = [];
    this.menuAmbienceActive = false;
  }

  /** Orchestrates the contrasting Return-to-Reality final ending audio arc */
  setEndingSoundStage(stage: 'bliss' | 'calm_home' | 'unease_buzz' | 'reveal_sting' | 'victory_credits'): void {
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (stage === 'bliss') {
      this.startLevelSoundscape(-4, 'lobby');
      this.playCinematicEffect('objective_discovery');
      return;
    }

    if (stage === 'calm_home') {
      this.startIntroNightAmbience();
      this.setIntroAudioMix(0.38, 0.88, 0.0);
      return;
    }

    if (stage === 'unease_buzz') {
      this.setIntroAudioMix(0.14, 0.42, 0.72);
      this.playIntroFoley('bulb_flicker');
      this.playCinematicEffect('sub_drone_swell');
      return;
    }

    if (stage === 'reveal_sting') {
      this.setIntroAudioMix(0.02, 0.1, 1.0);
      this.playEntityAlert('filament_strider');
      this.playStaticGlitch(0.88);
      this.playCinematicEffect('distant_slam');
      return;
    }

    // victory_credits: atmospheric reflective tape resonance
    this.stopAmbience();
    if (!this.musicBus) return;
    const pad1 = this.ctx.createOscillator();
    const pad2 = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    pad1.type = 'sine';
    pad2.type = 'triangle';
    pad1.frequency.setValueAtTime(110, now);
    pad2.frequency.setValueAtTime(164.81, now);
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.058, now + 1.6);
    pad1.connect(lp);
    pad2.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);
    pad1.start(now);
    pad2.start(now);
    this.musicPadOsc1 = pad1;
    this.musicPadOsc2 = pad2;
    this.tensionLayerGain = g;
  }

  private playDistantMenuCreak(): void {
    if (!this.ctx || !this.menuAmbienceBus || !this.menuAmbienceActive || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const baseHz = 74 + Math.random() * 44;
    osc.frequency.setValueAtTime(baseHz, now);
    osc.frequency.exponentialRampToValueAtTime(baseHz * (0.72 + Math.random() * 0.16), now + 1.35);
    filter.type = 'bandpass';
    filter.frequency.value = 180 + Math.random() * 90;
    filter.Q.value = 2.6;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.022, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.menuAmbienceBus);
    osc.start(now);
    osc.stop(now + 1.5);
  }

  startMenuAmbience(): void {
    const nav =
      typeof navigator !== 'undefined' ? (navigator as { userActivation?: { hasBeenActive?: boolean } }) : null;
    if (!this.ctx && !nav?.userActivation?.hasBeenActive) return;
    this.ensureContext();
    if (!this.ctx || !this.musicBus) return;
    if (this.ctx.state === 'suspended' && !this.focusPaused) {
      void this.ctx.resume().catch(() => {});
    }
    if (this.menuAmbienceActive) return;

    this.stopAmbience();
    this.menuAmbienceActive = true;
    const now = this.ctx.currentTime;

    this.menuAmbienceBus = this.ctx.createGain();
    this.menuAmbienceBus.gain.setValueAtTime(this.menuAmbienceMuted ? 0 : this.mixer.music, now);
    this.menuAmbienceBus.connect(this.masterGain!);

    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.setValueAtTime(0.001, now);
    this.ambientGain.gain.linearRampToValueAtTime(0.115, now + 1.4);
    this.ambientGain.connect(this.menuAmbienceBus);

    const humFilter = this.ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 185;
    humFilter.Q.value = 1.4;
    humFilter.connect(this.ambientGain);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 59.8;
    const osc1Gain = this.ctx.createGain();
    osc1Gain.gain.value = 0.22;
    osc1.connect(osc1Gain);
    osc1Gain.connect(humFilter);
    osc1.start(now);
    this.ambientOsc1 = osc1;

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 119.6;
    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.08;
    osc2.connect(osc2Gain);
    osc2Gain.connect(humFilter);
    osc2.start(now);
    this.ambientOsc2 = osc2;

    const rumble = this.ctx.createOscillator();
    rumble.type = 'sine';
    rumble.frequency.value = 41.5;
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.value = 0.14;
    rumble.connect(rumbleGain);
    rumbleGain.connect(this.ambientGain);
    rumble.start(now);
    this.menuRumbleOsc = rumble;

    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.17;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain);
    lfoGain.connect(this.ambientGain.gain);
    lfo.start(now);
    this.ambientLfo = lfo;

    const noiseBuffer = this.getBrownNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const noiseFilter = this.ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 320;
      noiseFilter.Q.value = 0.72;

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.value = 0.2;
      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this.ambientGain);
      noise.start(now);
      this.noiseSource = noise;
    }

    if (typeof window !== 'undefined') {
      this.menuCreakTimer = window.setInterval(() => {
        if (Math.random() < 0.7) {
          this.playDistantMenuCreak();
        }
      }, 13500);
    }
  }

  playUiHover(): void {
    const perfNow = performance.now();
    if (perfNow - this.lastUiHoverAt < 65) return;
    if (!this.ctx || this.ctx.state !== 'running' || !this.uiBus) return;
    this.lastUiHoverAt = perfNow;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(195 + Math.random() * 24, now);
    osc.frequency.exponentialRampToValueAtTime(132, now + 0.045);

    filter.type = 'lowpass';
    filter.frequency.value = 380;

    gain.gain.setValueAtTime(0.016, now);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.048);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.052);
  }

  playUiClick(confirm = false): void {
    this.ensureContext();
    if (!this.ctx || !this.uiBus) return;
    if (this.ctx.state === 'suspended' && !this.focusPaused) {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(confirm ? 135 : 112, now);
    osc.frequency.exponentialRampToValueAtTime(confirm ? 48 : 42, now + 0.055);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = confirm ? 440 : 340;

    gain.gain.setValueAtTime(confirm ? 0.055 : 0.036, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playFootstep(sprinting: boolean, surfaceOrWet: SurfaceMaterial | boolean, crouching = false): void {
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const surface: SurfaceMaterial =
      typeof surfaceOrWet === 'boolean' ? (surfaceOrWet ? 'water' : 'carpet') : surfaceOrWet;
    const interval = crouching ? 0.56 : sprinting ? 0.28 : 0.44;
    if (now - this.lastStepTime < interval) return;
    this.lastStepTime = now;

    const crouchScale = crouching ? 0.4 : sprinting ? 1.26 : 0.88;
    const jitter = 0.89 + Math.random() * 0.22;

    // 1. Heel weight thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (surface === 'metal') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(182 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.115);
    } else if (surface === 'tile') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(152 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(56, now + 0.065);
    } else if (surface === 'concrete') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(122 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);
    } else if (surface === 'wood') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(104 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.095);
    } else if (surface === 'water' || surface === 'wet') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime((surface === 'water' ? 148 : 112) * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(44, now + 0.09);
    } else if (surface === 'gravel') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.065);
    } else {
      // carpet / grass muffled step
      osc.type = 'sine';
      osc.frequency.setValueAtTime(76 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.075);
    }

    gain.gain.setValueAtTime(0.084 * crouchScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.sfxBus);

    // Subtle hall reflection only on hard surfaces
    if (
      this.reverbNode &&
      (surface === 'tile' || surface === 'concrete' || surface === 'metal' || surface === 'wood')
    ) {
      const rSend = this.ctx.createGain();
      rSend.gain.value = sprinting ? 0.24 : 0.16;
      gain.connect(rSend);
      rSend.connect(this.reverbNode);
    }
    osc.start(now);
    osc.stop(now + 0.12);

    // 2. Surface grit / splash / gravel crunch / plank transient
    const scuffFreq =
      surface === 'water'
        ? 1480
        : surface === 'wet'
          ? 1720
          : surface === 'tile'
            ? 2150
            : surface === 'metal'
              ? 2500
              : surface === 'concrete'
                ? 1300
                : surface === 'gravel'
                  ? 1850
                  : surface === 'grass'
                    ? 920
                    : 510;
    const scuffVol =
      surface === 'water'
        ? 0.085
        : surface === 'wet'
          ? 0.068
          : surface === 'gravel'
            ? 0.072
            : surface === 'carpet'
              ? 0.03
              : surface === 'grass'
                ? 0.052
                : 0.048;
    const scuffDur = surface === 'water' ? 0.115 : surface === 'gravel' ? 0.085 : 0.055;
    this.playNoiseBurstTo(this.sfxBus, scuffDur, scuffFreq * jitter, scuffVol * crouchScale, now);

    // 3. Natural toe-roll micro-transient (slightly tighter when running)
    const toeDelay = sprinting ? 0.026 : 0.038;
    this.playNoiseBurstTo(
      this.sfxBus,
      surface === 'water' ? 0.08 : 0.042,
      scuffFreq * 0.84 * jitter,
      scuffVol * 0.56 * crouchScale,
      now + toeDelay,
    );
  }

  playFlashlightClick(on: boolean): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 1180 : 840, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.03);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playPickup(kind: 'item' | 'fuse' | 'note'): void {
    if (kind === 'note') {
      this.playObjectInteraction('collect_note');
      return;
    }
    if (kind === 'fuse') {
      this.playObjectInteraction('breaker_fuse');
      return;
    }
    this.playObjectInteraction('collect_item');
  }

  playUseItem(): void {
    this.playObjectInteraction('almond_drink');
  }

  playEmfPing(intensity: number, danger: boolean): void {
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const minInterval = Math.max(0.16, 1.35 - intensity * 1.15);
    if (now - this.lastEmfTime < minInterval) return;
    this.lastEmfTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = danger ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(danger ? 1280 + intensity * 420 : 760 + intensity * 280, now);
    gain.gain.setValueAtTime(0.038, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playHeartbeat(urgency: number): void {
    const bus = this.horrorBus ?? this.entityBus;
    if (!this.ctx || !bus || urgency <= 0.08) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHeartTime < this.nextHeartInterval) return;
    this.lastHeartTime = now;

    // Natural variable rhythm (non-metronomic ±11% jitter)
    const baseInterval = Math.max(0.4, 1.12 - urgency * 0.68);
    this.nextHeartInterval = baseInterval * (0.89 + Math.random() * 0.22);

    const toneVar = 0.94 + Math.random() * 0.12;
    const beat = (offset: number, vol: number, startHz: number) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz * toneVar, now + offset);
      osc.frequency.exponentialRampToValueAtTime(26, now + offset + 0.12);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(vol * urgency * 0.24, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.14);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.15);
    };
    beat(0, 1.0, 58);
    beat(0.14 + Math.random() * 0.03, 0.62, 48);
  }

  private getEntityNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.entityNoiseBuf) return this.entityNoiseBuf;
    const len = Math.floor(this.ctx.sampleRate * 1.0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = last * 2.2 + white * 0.25;
    }
    this.entityNoiseBuf = buf;
    return buf;
  }

  private createSpatialTarget(
    bus: GainNode,
    wx?: number,
    wz?: number,
    maxDist = 28,
    wy?: number,
    occluded = false,
  ): { dest: AudioNode; gainScale: number } {
    if (!this.ctx) {
      throw new Error('AudioContext not ready');
    }
    if (wx === undefined || wz === undefined) {
      return { dest: bus, gainScale: 1 };
    }
    const dx = wx - this.listenerX;
    const dy = (wy ?? this.listenerY) - this.listenerY;
    const dz = wz - this.listenerZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist) {
      return { dest: bus, gainScale: 0 };
    }
    const atten = Math.max(0.015, Math.pow(1 - dist / maxDist, 1.55));
    const xzDist = Math.hypot(dx, dz) || 1;
    const panDot = dist > 0.05 ? (dx * this.listenerRightX + dz * this.listenerRightZ) / xzDist : 0;
    const frontDot = dist > 0.05 ? (dx * this.listenerFwdX + dz * this.listenerFwdZ) / xzDist : 1;
    const behindFactor = Math.max(0, -frontDot);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const baseCut = Math.max(480, 5800 - (dist / maxDist) * 4100);
    let cutoff = Math.max(380, baseCut * (1 - behindFactor * 0.56));
    if (occluded) {
      cutoff = Math.max(340, Math.min(580, cutoff * 0.26));
    }
    lp.frequency.value = cutoff;

    if (typeof this.ctx.createPanner === 'function') {
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'linear';
      panner.refDistance = 1;
      panner.maxDistance = maxDist;
      panner.rolloffFactor = 0.05;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(wx, this.ctx.currentTime);
        panner.positionY.setValueAtTime(wy ?? this.listenerY, this.ctx.currentTime);
        panner.positionZ.setValueAtTime(wz, this.ctx.currentTime);
      } else {
        panner.setPosition(wx, wy ?? this.listenerY, wz);
      }
      lp.connect(panner);
      panner.connect(bus);
      if (this.reverbNode && dist > 3.0) {
        const revSend = this.ctx.createGain();
        revSend.gain.value = Math.min(0.45, (dist / maxDist) * 0.42);
        panner.connect(revSend);
        revSend.connect(this.reverbNode);
      }
    } else if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.94, Math.min(0.94, panDot));
      lp.connect(panner);
      panner.connect(bus);
    } else {
      lp.connect(bus);
    }
    const occlusionGain = occluded ? 0.5 : 1.0;
    return { dest: lp, gainScale: atten * (1 - behindFactor * 0.14) * occlusionGain };
  }

  playEntityCue(cue: EntityAudioCue): void {
    this.ensureContext();
    if (!this.ctx || !this.entityBus) return;
    if (cue.cue === 'alert') {
      this.playEntityAlert(cue.kind, cue.x, cue.z, cue.occluded ?? false, cue.y);
      return;
    }

    const profile = getEntityProfile(cue.kind);
    const { dest, gainScale } = this.createSpatialTarget(
      this.entityBus,
      cue.x,
      cue.z,
      32,
      cue.y,
      cue.occluded ?? false,
    );
    if (gainScale <= 0.01) return;

    const now = this.ctx.currentTime;
    const spec = profile.audio;
    const noiseBuf = this.getEntityNoiseBuffer();

    if (cue.cue === 'breathe') {
      if (spec.breathFreq <= 0) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = spec.breathWetness > 0.5 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(spec.breathFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(36, spec.breathFreq * 0.68), now + 0.52);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.036 * gainScale, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.58);

      if (noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(Math.max(180, spec.breathFreq * 2.3), now);
        bp.frequency.linearRampToValueAtTime(Math.max(140, spec.breathFreq * 1.45), now + 0.5);
        bp.Q.value = spec.breathWetness > 0.4 ? 3.8 : 1.9;
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.001, now);
        nGain.gain.linearRampToValueAtTime((0.026 + spec.breathWetness * 0.03) * gainScale, now + 0.16);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        src.connect(bp);
        bp.connect(nGain);
        nGain.connect(dest);
        src.start(now, Math.random() * 0.4, 0.58);
      }
      return;
    }

    if (cue.cue === 'footstep') {
      const intensity = Math.max(0.45, Math.min(1.25, cue.speedRatio ?? 0.85));
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = spec.stepMetallic > 0.55 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(spec.stepFreq * (0.92 + Math.random() * 0.14), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(26, spec.stepFreq * 0.38), now + 0.1);
      gain.gain.setValueAtTime((0.058 + spec.stepMetallic * 0.028) * gainScale * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.125);

      if (noiseBuf) {
        const scrape = this.ctx.createBufferSource();
        scrape.buffer = noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = spec.stepMetallic > 0.45 ? 1650 : 620;
        bp.Q.value = spec.stepMetallic > 0.45 ? 4.2 : 1.6;
        const sGain = this.ctx.createGain();
        sGain.gain.setValueAtTime((0.022 + spec.stepMetallic * 0.026) * gainScale * intensity, now + 0.028);
        sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
        scrape.connect(bp);
        bp.connect(sGain);
        sGain.connect(dest);
        scrape.start(now + 0.028, Math.random() * 0.5, 0.08);
      }
      return;
    }

    if (cue.cue === 'warning') {
      const osc = this.ctx.createOscillator();
      const oscSub = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      oscSub.type = 'triangle';
      osc.frequency.setValueAtTime(spec.warningFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(36, spec.warningFreq * 0.78), now + 0.32);
      oscSub.frequency.setValueAtTime(spec.warningFreq * 0.52, now);
      oscSub.frequency.exponentialRampToValueAtTime(Math.max(28, spec.warningFreq * 0.42), now + 0.32);
      gain.gain.setValueAtTime(0.058 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      oscSub.connect(gain);
      gain.connect(dest);
      osc.start(now);
      oscSub.start(now);
      osc.stop(now + 0.36);
      oscSub.stop(now + 0.36);
      return;
    }

    if (cue.cue === 'vocal') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      if (spec.stepMetallic > 0.55) {
        osc.type = 'square';
        osc.frequency.setValueAtTime(spec.warningFreq * 1.4, now);
        osc.frequency.exponentialRampToValueAtTime(spec.warningFreq * 0.7, now + 0.12);
        osc.frequency.setValueAtTime(spec.warningFreq * 1.25, now + 0.14);
        osc.frequency.exponentialRampToValueAtTime(spec.warningFreq * 0.58, now + 0.25);
      } else {
        osc.type = spec.breathWetness > 0.45 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(Math.max(60, spec.breathFreq * 1.65), now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(42, spec.breathFreq * 1.05), now + 0.26);
      }
      gain.gain.setValueAtTime(0.002, now);
      gain.gain.linearRampToValueAtTime(0.054 * gainScale, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.31);
      return;
    }

    if (cue.cue === 'stun') {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(spec.alertFreqEnd, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(45, spec.alertFreqStart * 0.52), now + 0.38);
      osc2.frequency.setValueAtTime(spec.alertFreqEnd * 0.68, now);
      osc2.frequency.exponentialRampToValueAtTime(Math.max(36, spec.alertFreqStart * 0.35), now + 0.38);
      gain.gain.setValueAtTime(0.11 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.42);
      osc2.stop(now + 0.42);
      return;
    }

    if (cue.cue === 'telegraph') {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = spec.alertType;
      osc2.type = 'triangle';
      const baseW = Math.max(70, spec.warningFreq);
      osc.frequency.setValueAtTime(baseW * 0.72, now);
      osc.frequency.exponentialRampToValueAtTime(Math.min(2600, baseW * 1.48), now + 0.26);
      osc2.frequency.setValueAtTime(baseW * 0.36, now);
      osc2.frequency.exponentialRampToValueAtTime(baseW * 0.76, now + 0.26);
      gain.gain.setValueAtTime(0.002, now);
      gain.gain.linearRampToValueAtTime(0.115 * gainScale, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.33);
      osc2.stop(now + 0.33);
      return;
    }

    if (cue.cue === 'attack_swing' || cue.cue === 'attack_whiff') {
      const isHit = cue.cue === 'attack_swing';
      this.playNoiseBurstTo(dest, isHit ? 0.16 : 0.20, isHit ? 1400 : 780, (isHit ? 0.16 : 0.11) * gainScale, now);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isHit ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(isHit ? 210 : 280, now);
      osc.frequency.exponentialRampToValueAtTime(isHit ? 54 : 110, now + 0.18);
      g.gain.setValueAtTime((isHit ? 0.14 : 0.07) * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  }

  playEntityAlert(kind?: EntityKind, wx?: number, wz?: number, occluded = false, wy?: number): void {
    this.ensureContext();
    if (!this.ctx || !this.entityBus) return;
    const now = this.ctx.currentTime;
    const { dest, gainScale } = this.createSpatialTarget(this.entityBus, wx, wz, 34, wy, occluded);
    if (gainScale <= 0.01) return;

    const profile = getEntityProfile(kind ?? 'filament_strider');
    const spec = profile.audio;

    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = spec.alertType;
    osc2.type = spec.alertType2;
    osc.frequency.setValueAtTime(spec.alertFreqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(32, spec.alertFreqEnd), now + 0.32);
    osc2.frequency.setValueAtTime(spec.alertFreqStart * 1.045, now);
    osc2.frequency.exponentialRampToValueAtTime(Math.max(30, spec.alertFreqEnd * 0.94), now + 0.32);

    gain.gain.setValueAtTime(0.135 * gainScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.45);
    osc2.stop(now + 0.45);

    const noiseBuf = this.getEntityNoiseBuffer();
    if (noiseBuf) {
      const hiss = this.ctx.createBufferSource();
      hiss.buffer = noiseBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(Math.max(400, Math.min(2800, spec.alertFreqStart * 1.4)), now);
      hp.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.072 * gainScale, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      hiss.connect(hp);
      hp.connect(nGain);
      nGain.connect(dest);
      hiss.start(now, Math.random() * 0.3, 0.38);
    }
  }

  playAtmosphericEvent(
    kind: 'clang' | 'chime' | 'footstep' | 'alarm' | 'tremor',
    wx?: number,
    wz?: number,
    wy?: number,
    occluded = false,
  ): void {
    if (!this.ctx || !this.ambientBus) return;
    if (this.activeVoiceCount >= 14) return;
    if (this.lastAmbientEventKind === kind && Math.random() < 0.72) return;
    this.lastAmbientEventKind = kind;

    const now = this.ctx.currentTime;
    const { dest, gainScale } = this.createSpatialTarget(this.ambientBus, wx, wz, 34, wy, occluded);
    if (gainScale <= 0.01) return;

    this.activeVoiceCount += 1;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    let dur = 0.62;
    if (kind === 'alarm') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(840, now);
      osc.frequency.setValueAtTime(620, now + 0.16);
      gain.gain.setValueAtTime(0.056 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      dur = 0.36;
    } else if (kind === 'chime') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.16);
      gain.gain.setValueAtTime(0.062 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      dur = 0.46;
    } else if (kind === 'tremor') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(52, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
      gain.gain.setValueAtTime(0.115 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      dur = 0.62;
    } else if (kind === 'footstep') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      gain.gain.setValueAtTime(0.064 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      dur = 0.14;
      if (wx !== undefined && wz !== undefined) {
        this.trackedVoices.push({ x: wx, z: wz, gainNode: gain, stopAt: now + dur, fadeOnApproach: true, faded: false });
      }
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.28);
      gain.gain.setValueAtTime(0.068 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      dur = 0.34;
    }
    osc.connect(gain);
    gain.connect(dest);
    osc.onended = () => {
      this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
    };
    osc.start(now);
    osc.stop(now + dur);
  }

  playPositionalAmbientDetail(
    kind:
      | 'fluorescent_buzz'
      | 'water_drip'
      | 'vent_tick'
      | 'pipe_clink'
      | 'machinery_thrum'
      | 'elevator_chime'
      | 'wind_gust'
      | 'unexplained_knock',
    wx: number,
    wz: number,
    wy?: number,
    occluded = false,
  ): void {
    if (!this.ctx || !this.ambientBus) return;
    if (this.activeVoiceCount >= 14) return;
    const { dest, gainScale } = this.createSpatialTarget(this.ambientBus, wx, wz, 28, wy, occluded);
    if (gainScale <= 0.015) return;

    const now = this.ctx.currentTime;
    const track = (g: GainNode, dur: number, fadeOnApproach: boolean) => {
      this.trackedVoices.push({
        x: wx,
        z: wz,
        gainNode: g,
        stopAt: now + dur,
        fadeOnApproach,
        faded: false,
      });
    };

    if (kind === 'water_drip') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const pitch = 740 + Math.random() * 340;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * 1.95, now + 0.055);
      g.gain.setValueAtTime(0.052 * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (kind === 'fluorescent_buzz') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.setValueAtTime(240, now + 0.06);
      osc.frequency.setValueAtTime(120, now + 0.11);
      g.gain.setValueAtTime(0.03 * gainScale, now);
      g.gain.setValueAtTime(0.008 * gainScale, now + 0.07);
      g.gain.setValueAtTime(0.034 * gainScale, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.26);
      return;
    }

    if (kind === 'vent_tick' || kind === 'pipe_clink') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const f = kind === 'pipe_clink' ? 480 + Math.random() * 220 : 1280 + Math.random() * 480;
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, now + 0.045);
      g.gain.setValueAtTime(0.036 * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }

    if (kind === 'elevator_chime') {
      for (const [off, f] of [
        [0, 659.25],
        [0.18, 523.25],
      ] as const) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + off);
        g.gain.setValueAtTime(0.042 * gainScale, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.36);
        osc.connect(g);
        g.connect(dest);
        osc.start(now + off);
        osc.stop(now + off + 0.38);
      }
      return;
    }

    if (kind === 'unexplained_knock') {
      for (const off of [0, 0.24]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(118 + Math.random() * 14, now + off);
        osc.frequency.exponentialRampToValueAtTime(48, now + off + 0.055);
        g.gain.setValueAtTime(0.065 * gainScale, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.065);
        osc.connect(g);
        g.connect(dest);
        track(g, 0.32, true);
        osc.start(now + off);
        osc.stop(now + off + 0.075);
      }
      return;
    }

    if (kind === 'wind_gust') {
      const sampleCount = Math.floor(this.ctx.sampleRate * 0.75);
      const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let l = 0;
      for (let i = 0; i < sampleCount; i++) {
        l = (l + 0.04 * (Math.random() * 2 - 1)) / 1.04;
        data[i] = l;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.linearRampToValueAtTime(480, now + 0.32);
      bp.frequency.linearRampToValueAtTime(220, now + 0.72);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.07 * gainScale, now + 0.24);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.74);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(now);
      return;
    }

    // machinery_thrum
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(64, now);
    osc.frequency.linearRampToValueAtTime(56, now + 0.48);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.06 * gainScale, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(g);
    g.connect(dest);
    track(g, 0.52, true);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  playDamageHit(threatTier: ThreatTier = 'medium'): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const weight = threatTier === 'high' ? 1.25 : threatTier === 'low' ? 0.72 : 1.0;
    this.playNoiseBurstTo(this.sfxBus, 0.22 * weight, threatTier === 'low' ? 1520 : 1080, Math.min(0.32, 0.24 * weight));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = threatTier === 'low' ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(threatTier === 'low' ? 195 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(threatTier === 'low' ? 68 : 34, now + 0.30);
    gain.gain.setValueAtTime(Math.min(0.30, 0.22 * weight), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  /** High-impact, soft-limited horror sting + entity-unique synthesis synced with 3D Death Jumpscare. */
  playWoundJumpscareAudio(entityKind?: EntityKind): void {
    this.playDeathJumpscareAudio(entityKind ?? 'filament_strider');
  }

  playDeathJumpscareAudio(entityKind: EntityKind = 'filament_strider'): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const profile = getEntityProfile(entityKind);
    const style = profile.combat.jumpscareStyle;
    const spec = profile.audio;

    // Dedicated peak limiter preventing clipping while preserving extreme transient punch
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-11, now);
    limiter.knee.setValueAtTime(8, now);
    limiter.ratio.setValueAtTime(14, now);
    limiter.attack.setValueAtTime(0.0015, now);
    limiter.release.setValueAtTime(0.22, now);
    limiter.connect(this.sfxBus);

    // Distinct acoustic profiles keyed across all 23 JumpscareStyleIds
    const soundRecipes: Partial<
      Record<
        JumpscareStyleId,
        {
          subStart: number;
          subEnd: number;
          ratio: number;
          lfoHz: number;
          lfoDepth: number;
          filterStart: number;
          filterEnd: number;
          burstFreq: number;
          accentFreq: number;
          accentType: OscillatorType;
        }
      >
    > = {
      cable_snap_jaw: { subStart: 96, subEnd: 29, ratio: 1.09, lfoHz: 42, lfoDepth: 52, filterStart: 1900, filterEnd: 620, burstFreq: 2150, accentFreq: 60, accentType: 'sawtooth' },
      quadruped_pounce: { subStart: 112, subEnd: 34, ratio: 1.14, lfoHz: 29, lfoDepth: 48, filterStart: 1320, filterEnd: 420, burstFreq: 1180, accentFreq: 145, accentType: 'sawtooth' },
      jackal_maul: { subStart: 118, subEnd: 36, ratio: 1.19, lfoHz: 46, lfoDepth: 62, filterStart: 1680, filterEnd: 510, burstFreq: 1620, accentFreq: 310, accentType: 'square' },
      weeping_neck_snap: { subStart: 142, subEnd: 42, ratio: 1.414, lfoHz: 18, lfoDepth: 16, filterStart: 2450, filterEnd: 880, burstFreq: 3200, accentFreq: 980, accentType: 'triangle' },
      gill_suffocate: { subStart: 88, subEnd: 28, ratio: 1.05, lfoHz: 21, lfoDepth: 74, filterStart: 960, filterEnd: 340, burstFreq: 760, accentFreq: 190, accentType: 'sawtooth' },
      voltage_arc_grasp: { subStart: 105, subEnd: 32, ratio: 1.33, lfoHz: 58, lfoDepth: 90, filterStart: 2650, filterEnd: 740, burstFreq: 2800, accentFreq: 120, accentType: 'square' },
      cryo_surge_flicker: { subStart: 108, subEnd: 26, ratio: 1.498, lfoHz: 62, lfoDepth: 98, filterStart: 3100, filterEnd: 940, burstFreq: 3400, accentFreq: 880, accentType: 'square' },
      foundry_crush: { subStart: 68, subEnd: 22, ratio: 1.06, lfoHz: 16, lfoDepth: 28, filterStart: 840, filterEnd: 260, burstFreq: 690, accentFreq: 72, accentType: 'sawtooth' },
      clinical_grab: { subStart: 94, subEnd: 34, ratio: 1.26, lfoHz: 31, lfoDepth: 24, filterStart: 2150, filterEnd: 920, burstFreq: 2450, accentFreq: 1420, accentType: 'sine' },
      mannequin_clip_grab: { subStart: 128, subEnd: 40, ratio: 1.414, lfoHz: 14, lfoDepth: 12, filterStart: 2100, filterEnd: 780, burstFreq: 2650, accentFreq: 660, accentType: 'square' },
      antler_impale: { subStart: 82, subEnd: 26, ratio: 1.12, lfoHz: 24, lfoDepth: 42, filterStart: 1240, filterEnd: 390, burstFreq: 1050, accentFreq: 132, accentType: 'sawtooth' },
      jester_jack_pop: { subStart: 110, subEnd: 38, ratio: 1.414, lfoHz: 48, lfoDepth: 68, filterStart: 2350, filterEnd: 710, burstFreq: 2200, accentFreq: 587, accentType: 'square' },
      sand_shroud_peer: { subStart: 90, subEnd: 30, ratio: 1.18, lfoHz: 26, lfoDepth: 34, filterStart: 1580, filterEnd: 490, burstFreq: 1480, accentFreq: 380, accentType: 'triangle' },
      carnival_hook_drag: { subStart: 102, subEnd: 32, ratio: 1.334, lfoHz: 39, lfoDepth: 54, filterStart: 2050, filterEnd: 640, burstFreq: 1850, accentFreq: 523, accentType: 'sawtooth' },
      colossus_impact_slam: { subStart: 58, subEnd: 19, ratio: 1.04, lfoHz: 14, lfoDepth: 30, filterStart: 720, filterEnd: 210, burstFreq: 520, accentFreq: 48, accentType: 'sawtooth' },
      diving_bell_slam: { subStart: 74, subEnd: 24, ratio: 1.11, lfoHz: 19, lfoDepth: 44, filterStart: 980, filterEnd: 310, burstFreq: 860, accentFreq: 260, accentType: 'square' },
      prism_shriek: { subStart: 115, subEnd: 36, ratio: 1.58, lfoHz: 52, lfoDepth: 72, filterStart: 3250, filterEnd: 1150, burstFreq: 3600, accentFreq: 1175, accentType: 'triangle' },
      void_pendulum_loom: { subStart: 78, subEnd: 25, ratio: 1.414, lfoHz: 22, lfoDepth: 36, filterStart: 1420, filterEnd: 380, burstFreq: 1320, accentFreq: 73, accentType: 'sawtooth' },
      obsidian_idol_stare: { subStart: 72, subEnd: 23, ratio: 1.25, lfoHz: 17, lfoDepth: 28, filterStart: 1160, filterEnd: 340, burstFreq: 980, accentFreq: 165, accentType: 'triangle' },
      lab_breach_bite: { subStart: 106, subEnd: 33, ratio: 1.22, lfoHz: 54, lfoDepth: 84, filterStart: 2480, filterEnd: 740, burstFreq: 2300, accentFreq: 940, accentType: 'sawtooth' },
      cathedral_descent: { subStart: 64, subEnd: 21, ratio: 1.414, lfoHz: 25, lfoDepth: 38, filterStart: 1520, filterEnd: 410, burstFreq: 1420, accentFreq: 110, accentType: 'sawtooth' },
      architect_sovereign_claim: { subStart: 60, subEnd: 20, ratio: 1.498, lfoHz: 32, lfoDepth: 46, filterStart: 2180, filterEnd: 560, burstFreq: 1920, accentFreq: 146, accentType: 'sawtooth' },
      marble_shard_spiral: { subStart: 98, subEnd: 32, ratio: 1.50, lfoHz: 44, lfoDepth: 58, filterStart: 2850, filterEnd: 890, burstFreq: 3100, accentFreq: 659, accentType: 'triangle' },
    };

    const rec = soundRecipes[style] ?? soundRecipes.cable_snap_jaw!;
    const totalDur = Math.max(0.95, profile.combat.jumpscareDuration * 0.96);

    // 1. Sub-bass chest impact slam tailored per entity weight
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(rec.subStart, now);
    subOsc.frequency.exponentialRampToValueAtTime(rec.subEnd, now + 0.42);
    subGain.gain.setValueAtTime(0.46, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.65, totalDur * 0.6));
    subOsc.connect(subGain);
    subGain.connect(limiter);
    subOsc.start(now);
    subOsc.stop(now + 0.68);

    // 2. Species vocal shriek (detuned formant dual-oscillator + species FM/LFO texture)
    const shriekA = this.ctx.createOscillator();
    const shriekB = this.ctx.createOscillator();
    const shFilter = this.ctx.createBiquadFilter();
    const shGain = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();

    const startHz = Math.max(115, Math.min(680, spec.alertFreqStart * 1.65));
    shriekA.type = spec.alertType;
    shriekB.type = spec.alertType2;
    shriekA.frequency.setValueAtTime(startHz, now);
    shriekA.frequency.exponentialRampToValueAtTime(startHz * 1.44, now + 0.11);
    shriekA.frequency.exponentialRampToValueAtTime(Math.max(48, startHz * 0.54), now + totalDur);

    shriekB.frequency.setValueAtTime(startHz * rec.ratio, now);
    shriekB.frequency.exponentialRampToValueAtTime(startHz * rec.ratio * 1.38, now + 0.13);
    shriekB.frequency.exponentialRampToValueAtTime(Math.max(42, startHz * 0.48), now + totalDur);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(rec.lfoHz, now);
    lfoGain.gain.setValueAtTime(rec.lfoDepth, now);
    lfo.connect(lfoGain);
    lfoGain.connect(shriekA.frequency);
    lfoGain.connect(shriekB.frequency);

    shFilter.type = 'bandpass';
    shFilter.frequency.setValueAtTime(rec.filterStart, now);
    shFilter.frequency.exponentialRampToValueAtTime(rec.filterEnd, now + totalDur);
    shFilter.Q.setValueAtTime(2.5, now);

    shGain.gain.setValueAtTime(0.001, now);
    shGain.gain.linearRampToValueAtTime(0.28, now + 0.02);
    shGain.gain.setValueAtTime(0.24, now + totalDur * 0.42);
    shGain.gain.exponentialRampToValueAtTime(0.001, now + totalDur);

    shriekA.connect(shFilter);
    shriekB.connect(shFilter);
    shFilter.connect(shGain);
    shGain.connect(limiter);

    shriekA.start(now);
    shriekB.start(now);
    lfo.start(now);
    shriekA.stop(now + totalDur + 0.04);
    shriekB.stop(now + totalDur + 0.04);
    lfo.stop(now + totalDur + 0.04);

    // 3. Distinctive species harmonic / discordant accent sting (bell, organ, voltage, bone crack)
    const accOsc = this.ctx.createOscillator();
    const accGain = this.ctx.createGain();
    accOsc.type = rec.accentType;
    accOsc.frequency.setValueAtTime(rec.accentFreq, now);
    accOsc.frequency.exponentialRampToValueAtTime(Math.max(30, rec.accentFreq * 0.65), now + totalDur * 0.85);
    accGain.gain.setValueAtTime(0.14, now + 0.01);
    accGain.gain.exponentialRampToValueAtTime(0.001, now + totalDur * 0.9);
    accOsc.connect(accGain);
    accGain.connect(limiter);
    accOsc.start(now);
    accOsc.stop(now + totalDur);

    // 4. Close-range visceral air-slam & follow-up snap transient
    this.playNoiseBurstTo(limiter, 0.34, rec.burstFreq, 0.34, now);
    this.playNoiseBurstTo(limiter, 0.22, Math.max(420, rec.burstFreq * 0.65), 0.18, now + 0.14);
  }

  playNoclipExit(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.55);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.66);
    this.playNoiseBurstTo(this.sfxBus, 0.45, 700, 0.13);
  }

  private playNoiseBurstTo(
    dest: AudioNode,
    duration: number,
    filterFreq: number,
    volume: number,
    startTime?: number,
  ): void {
    if (!this.ctx) return;
    const now = startTime ?? this.ctx.currentTime;
    const sampleCount = Math.max(64, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.max(80, Math.min(8000, filterFreq));
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now);
  }

  playStaticGlitch(intensity = 0.5): void {
    this.ensureContext();
    if (!this.ctx) return;
    const bus = this.horrorBus ?? this.sfxBus;
    if (!bus) return;
    this.playNoiseBurstTo(
      bus,
      0.09 + intensity * 0.12,
      1650 + Math.random() * 900,
      Math.min(0.15, 0.038 + intensity * 0.1),
    );
  }

  playExhaustedBreath(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    this.playNoiseBurstTo(this.sfxBus, 0.36, 460, 0.1);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.34);
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  startFallAudioSequence(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    if (this.fallNodes.length > 0) return;

    const now = this.ctx.currentTime;

    const bufLen = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      last = (last + 0.042 * (Math.random() * 2 - 1)) / 1.042;
      ch[i] = last * 1.4;
    }
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(160, now);
    windFilter.Q.value = 0.85;

    const windGain = this.ctx.createGain();
    windGain.gain.setValueAtTime(0.015, now);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.sfxBus);
    windSrc.start(now);

    const buzzOsc = this.ctx.createOscillator();
    buzzOsc.type = 'sawtooth';
    buzzOsc.frequency.value = 60;
    const buzzOsc2 = this.ctx.createOscillator();
    buzzOsc2.type = 'triangle';
    buzzOsc2.frequency.value = 120.3;

    const buzzLp = this.ctx.createBiquadFilter();
    buzzLp.type = 'lowpass';
    buzzLp.frequency.value = 280;

    const buzzGain = this.ctx.createGain();
    buzzGain.gain.setValueAtTime(0.004, now);

    buzzOsc.connect(buzzLp);
    buzzOsc2.connect(buzzLp);
    buzzLp.connect(buzzGain);

    let buzzPanner: StereoPannerNode | null = null;
    if (typeof this.ctx.createStereoPanner === 'function') {
      buzzPanner = this.ctx.createStereoPanner();
      buzzPanner.pan.value = 0;
      buzzGain.connect(buzzPanner);
      buzzPanner.connect(this.sfxBus);
    } else {
      buzzGain.connect(this.sfxBus);
    }
    buzzOsc.start(now);
    buzzOsc2.start(now);

    this.fallWindGain = windGain;
    this.fallWindFilter = windFilter;
    this.fallBuzzGain = buzzGain;
    this.fallBuzzPanner = buzzPanner;
    this.fallNodes = [windSrc, buzzOsc, buzzOsc2];
    this.lastFallStratum = -1;
  }

  updateFallAudio(velocityFrac: number, stratumIndex: number, elapsedSec: number): void {
    if (!this.ctx || !this.sfxBus) return;
    if (this.fallNodes.length === 0) {
      this.startFallAudioSequence();
    }
    const now = this.ctx.currentTime;
    const v = Math.max(0, Math.min(1, velocityFrac));

    if (this.fallWindFilter) {
      this.fallWindFilter.frequency.setTargetAtTime(160 + v * 780, now, 0.08);
    }
    if (this.fallWindGain) {
      this.fallWindGain.gain.setTargetAtTime(0.02 + v * 0.19, now, 0.08);
    }
    if (this.fallBuzzGain) {
      const buzzByStratum = stratumIndex === 2 || stratumIndex === 6 ? 0.095 : stratumIndex === 3 ? 0.055 : 0.032;
      this.fallBuzzGain.gain.setTargetAtTime(buzzByStratum * (0.35 + v * 0.65), now, 0.1);
    }
    if (this.fallBuzzPanner) {
      this.fallBuzzPanner.pan.setTargetAtTime(Math.sin(elapsedSec * 2.4) * 0.58, now, 0.08);
    }

    if (stratumIndex !== this.lastFallStratum) {
      this.lastFallStratum = stratumIndex;
      const panSide = stratumIndex % 2 === 0 ? -0.55 : 0.55;
      if (stratumIndex === 1) {
        this.playNoiseBurstTo(this.sfxBus, 0.28, 420, 0.08);
      } else if (stratumIndex === 2 || stratumIndex === 6) {
        this.playPannedFallCue(120, 96, 0.35, 0.075, 'sawtooth', panSide);
      } else if (stratumIndex === 3) {
        this.playPannedFallCue(260, 140, 0.28, 0.08, 'triangle', panSide);
      } else if (stratumIndex === 4) {
        this.playPannedFallCue(415, 392, 0.42, 0.05, 'sine', -panSide);
      } else if (stratumIndex === 5) {
        this.playPannedFallCue(680, 1040, 0.18, 0.06, 'sine', panSide * 0.8);
      }
    }
  }

  private playPannedFallCue(
    freqA: number,
    freqB: number,
    dur: number,
    vol: number,
    type: OscillatorType,
    pan: number,
  ): void {
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqB), now + dur);
    g.gain.setValueAtTime(0.002, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.95, Math.min(0.95, pan));
      osc.connect(g);
      g.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      osc.connect(g);
      g.connect(this.sfxBus);
    }
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  playNoclipFallCutscene(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    this.playIntroFoley('floor_crack');
    this.startFallAudioSequence();
  }

  startIntroNightAmbience(): void {
    this.ensureContext();
    if (!this.ctx || !this.ambientBus) return;
    this.stopAmbience();

    const now = this.ctx.currentTime;

    const bufLen = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      last = (last + 0.03 * (Math.random() * 2 - 1)) / 1.03;
      ch[i] = last;
    }
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windLp = this.ctx.createBiquadFilter();
    windLp.type = 'lowpass';
    windLp.frequency.value = 340;
    const windGain = this.ctx.createGain();
    windGain.gain.setValueAtTime(0.14, now);
    windSrc.connect(windLp);
    windLp.connect(windGain);
    windGain.connect(this.ambientBus);
    windSrc.start(now);

    const fridgeOsc = this.ctx.createOscillator();
    fridgeOsc.type = 'triangle';
    fridgeOsc.frequency.value = 54;
    const fridgeLp = this.ctx.createBiquadFilter();
    fridgeLp.type = 'lowpass';
    fridgeLp.frequency.value = 140;
    const fridgeGain = this.ctx.createGain();
    fridgeGain.gain.setValueAtTime(0.0, now);
    fridgeOsc.connect(fridgeLp);
    fridgeLp.connect(fridgeGain);
    fridgeGain.connect(this.ambientBus);
    fridgeOsc.start(now);

    const buzzOsc = this.ctx.createOscillator();
    buzzOsc.type = 'sawtooth';
    buzzOsc.frequency.value = 60;
    const buzzOsc2 = this.ctx.createOscillator();
    buzzOsc2.type = 'triangle';
    buzzOsc2.frequency.value = 120.4;
    const buzzLp = this.ctx.createBiquadFilter();
    buzzLp.type = 'lowpass';
    buzzLp.frequency.value = 280;
    const buzzGain = this.ctx.createGain();
    buzzGain.gain.setValueAtTime(0.0, now);
    buzzOsc.connect(buzzLp);
    buzzOsc2.connect(buzzLp);
    buzzLp.connect(buzzGain);
    buzzGain.connect(this.ambientBus);
    buzzOsc.start(now);
    buzzOsc2.start(now);

    this.introWindGain = windGain;
    this.introFridgeGain = fridgeGain;
    this.introBuzzGain = buzzGain;
    this.introNodes = [windSrc, fridgeOsc, buzzOsc, buzzOsc2];
  }

  setIntroAudioMix(exterior: number, indoorFridge: number, buzz60Hz: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.introWindGain) {
      this.introWindGain.gain.setTargetAtTime(Math.max(0, exterior * 0.16), t, 0.2);
    }
    if (this.introFridgeGain) {
      this.introFridgeGain.gain.setTargetAtTime(Math.max(0, indoorFridge * 0.048), t, 0.2);
    }
    if (this.introBuzzGain) {
      this.introBuzzGain.gain.setTargetAtTime(Math.max(0, buzz60Hz * 0.068), t, 0.18);
    }
  }

  playIntroFoley(
    kind:
      | 'door_unlock'
      | 'door_creak'
      | 'door_close'
      | 'cup_sip'
      | 'bulb_flicker'
      | 'distant_thud'
      | 'floor_crack'
      | 'carpet_land',
  ): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;

    if (kind === 'door_unlock') {
      for (const off of [0, 0.09]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(off === 0 ? 1420 : 1080, now + off);
        osc.frequency.exponentialRampToValueAtTime(420, now + off + 0.035);
        g.gain.setValueAtTime(0.08, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.045);
        osc.connect(g);
        g.connect(this.sfxBus);
        osc.start(now + off);
        osc.stop(now + off + 0.05);
      }
      return;
    }

    if (kind === 'door_creak') {
      this.playDoorInteraction('wood', 'open');
      return;
    }

    if (kind === 'door_close') {
      this.playDoorInteraction('wood', 'close');
      return;
    }

    if (kind === 'cup_sip') {
      this.playNoiseBurstTo(this.sfxBus, 0.14, 920, 0.045);
      return;
    }

    if (kind === 'bulb_flicker') {
      for (const off of [0, 0.14]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, now + off);
        g.gain.setValueAtTime(0.05, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.07);
        osc.connect(g);
        g.connect(this.sfxBus);
        osc.start(now + off);
        osc.stop(now + off + 0.08);
      }
      return;
    }

    if (kind === 'distant_thud') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(72, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.25);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.3);
      return;
    }

    if (kind === 'floor_crack') {
      this.playNoiseBurstTo(this.sfxBus, 0.32, 1180, 0.24);
      const sub = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(140, now);
      sub.frequency.exponentialRampToValueAtTime(32, now + 0.9);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 280;
      g.gain.setValueAtTime(0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      sub.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus);
      sub.start(now);
      sub.stop(now + 1.0);
      return;
    }

    if (kind === 'carpet_land') {
      this.playNoiseBurstTo(this.sfxBus, 0.18, 420, 0.16);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.24);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  private playSpatialTone(
    bus: GainNode,
    wx: number,
    wz: number,
    freqA: number,
    freqB: number,
    dur: number,
    baseVol: number,
    type: OscillatorType = 'sine',
    maxDist = 26,
  ): void {
    if (!this.ctx) return;
    const dx = wx - this.listenerX;
    const dz = wz - this.listenerZ;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) return;
    const atten = Math.max(0.02, 1 - dist / maxDist) ** 1.6;
    const pan = Math.max(
      -0.95,
      Math.min(0.95, (dx * this.listenerRightX + dz * this.listenerRightZ) / Math.max(2.5, dist)),
    );

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), now + dur);
    g.gain.setValueAtTime(baseVol * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      osc.connect(g);
      g.connect(panner);
      panner.connect(bus);
    } else {
      osc.connect(g);
      g.connect(bus);
    }
    osc.start(now);
    osc.stop(now + dur + 0.04);
  }

  playRemoteFootstep(
    wx: number,
    wz: number,
    sprinting: boolean,
    surfaceOrWet: SurfaceMaterial | boolean,
    wy?: number,
    occluded = false,
    crouching = false,
  ): void {
    if (!this.ctx || !this.sfxBus) return;
    const { dest, gainScale } = this.createSpatialTarget(this.sfxBus, wx, wz, 26, wy, occluded);
    if (gainScale <= 0.01) return;

    const surface: SurfaceMaterial =
      typeof surfaceOrWet === 'boolean' ? (surfaceOrWet ? 'water' : 'carpet') : surfaceOrWet;
    const crouchScale = crouching ? 0.45 : sprinting ? 1.25 : 0.88;
    const jitter = 0.9 + Math.random() * 0.2;
    const now = this.ctx.currentTime;

    const fStart =
      surface === 'water' || surface === 'wet'
        ? 180
        : surface === 'metal'
          ? 176
          : surface === 'tile'
            ? 150
            : sprinting
              ? 124
              : 96;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(fStart * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.085);
    g.gain.setValueAtTime(0.085 * crouchScale * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.11);

    const scuffFreq = surface === 'water' ? 1400 : surface === 'metal' ? 2100 : surface === 'gravel' ? 1700 : 880;
    this.playNoiseBurstTo(dest, 0.05, scuffFreq * jitter, 0.036 * crouchScale * gainScale, now);
  }

  playRemoteFlashlight(wx: number, wz: number, wy?: number, occluded = false): void {
    if (!this.ctx || !this.sfxBus) return;
    const { dest, gainScale } = this.createSpatialTarget(this.sfxBus, wx, wz, 22, wy, occluded);
    if (gainScale <= 0.01) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.032);
    g.gain.setValueAtTime(0.06 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playRadioPing(wx: number, wz: number, kind: 'follow' | 'objective' | 'danger' | 'need_help'): void {
    this.ensureContext();
    if (!this.ctx || !this.uiBus) return;
    if (kind === 'danger' || kind === 'need_help') {
      this.playSpatialTone(this.uiBus, wx, wz, 980, 640, 0.14, 0.12, 'triangle', 48);
    } else {
      this.playSpatialTone(this.uiBus, wx, wz, 760, 1020, 0.11, 0.1, 'sine', 48);
    }
  }

  getAudioDiagnostics(): {
    reverbPreset: ReverbPreset;
    smoothedTension: number;
    activeVoiceCount: number;
    foundationType: string | null;
    quietLevel: boolean;
    mixer: AudioMixerSettings;
  } {
    return {
      reverbPreset: this.currentReverbPreset,
      smoothedTension: this.smoothedTension,
      activeVoiceCount: this.activeVoiceCount,
      foundationType: this.activeProfile?.foundationType ?? null,
      quietLevel: Boolean(this.activeProfile?.quiet),
      mixer: { ...this.mixer },
    };
  }
}
