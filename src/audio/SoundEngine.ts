import { getEntityProfile } from '../entities/EntityProfiles.ts';
import type { AudioMixerSettings, BiomeId, EntityAudioCue, EntityKind, SurfaceMaterial } from '../types.ts';

type ReverbPreset = 'corridor' | 'office' | 'hotel' | 'poolrooms' | 'cavern' | 'void';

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
  private entityBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbWetGain: GainNode | null = null;

  private ambientGain: GainNode | null = null;
  private ambientOsc1: OscillatorNode | null = null;
  private ambientOsc2: OscillatorNode | null = null;
  private musicPadOsc1: OscillatorNode | null = null;
  private musicPadOsc2: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;

  private mixer: AudioMixerSettings = {
    master: 0.75,
    ambient: 0.85,
    music: 0.72,
    entity: 0.9,
    sfx: 0.86,
    ui: 0.75,
  };
  private muted = false;
  private platformMuted = false;
  private menuAmbienceMuted = false;

  private menuAmbienceBus: GainNode | null = null;
  private menuRumbleOsc: OscillatorNode | null = null;
  private menuCreakTimer: number | null = null;
  private lastStepTime = 0;
  private lastEmfTime = 0;
  private lastHeartTime = 0;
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
  private impulseCache = new Map<ReverbPreset, AudioBuffer>();
  private currentReverbPreset: ReverbPreset = 'corridor';
  private lastAmbientEventKind = '';
  private trackedVoices: TrackedAmbientVoice[] = [];
  private activeVoiceCount = 0;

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

  ensureContext(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
    this.compressor.knee.setValueAtTime(16, this.ctx.currentTime);
    this.compressor.ratio.setValueAtTime(4.5, this.ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
    this.compressor.release.setValueAtTime(0.18, this.ctx.currentTime);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted || this.platformMuted ? 0 : this.mixer.master;

    this.ambientBus = this.ctx.createGain();
    this.ambientBus.gain.value = this.mixer.ambient;
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.mixer.music;
    this.entityBus = this.ctx.createGain();
    this.entityBus.gain.value = this.mixer.entity;
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.mixer.sfx;
    this.uiBus = this.ctx.createGain();
    this.uiBus.gain.value = this.mixer.ui;

    this.ambientBus.connect(this.masterGain);
    this.musicBus.connect(this.masterGain);
    this.entityBus.connect(this.masterGain);
    this.sfxBus.connect(this.masterGain);
    this.uiBus.connect(this.masterGain);

    // Subtle procedural room reverb bus shared across ambient/sfx/entity spatial voices
    if (typeof this.ctx.createConvolver === 'function') {
      this.reverbNode = this.ctx.createConvolver();
      this.reverbWetGain = this.ctx.createGain();
      this.reverbWetGain.gain.value = 0.22;
      this.reverbNode.buffer = this.buildRoomImpulse(this.currentReverbPreset);
      this.reverbNode.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.masterGain);
    }

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);
  }

  private buildRoomImpulse(preset: ReverbPreset): AudioBuffer | null {
    const cached = this.impulseCache.get(preset);
    if (cached) return cached;
    if (!this.ctx) return null;
    const dur =
      preset === 'void'
        ? 3.1
        : preset === 'cavern'
          ? 2.6
          : preset === 'poolrooms'
            ? 2.1
            : preset === 'hotel'
              ? 1.05
              : preset === 'office'
                ? 0.85
                : 0.58;
    const decay =
      preset === 'poolrooms' ? 2.1 : preset === 'cavern' || preset === 'void' ? 1.85 : 3.4;
    const rate = this.ctx.sampleRate;
    const len = Math.max(1024, Math.floor(rate * dur));
    const buf = this.ctx.createBuffer(2, len, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      const damp = preset === 'poolrooms' ? 0.52 : preset === 'hotel' ? 0.24 : 0.34;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const raw = (Math.random() * 2 - 1) * env;
        lp = lp + (raw - lp) * damp;
        data[i] = lp;
      }
    }
    this.impulseCache.set(preset, buf);
    return buf;
  }

  private pickReverbPreset(levelId: number, biome: BiomeId): { preset: ReverbPreset; wet: number } {
    if (biome === 'poolrooms' || biome === 'flooded' || levelId === 6 || levelId === 7 || levelId === 21) {
      return { preset: 'poolrooms', wet: 0.36 };
    }
    if (biome === 'cavern' || levelId === 15 || levelId === 23 || levelId === 26) {
      return { preset: 'cavern', wet: 0.34 };
    }
    if (biome === 'void' || biome === 'darkness' || levelId === 29 || levelId === 30) {
      return { preset: 'void', wet: 0.32 };
    }
    if (biome === 'hotel' || levelId === 5 || levelId === 12 || levelId === 19) {
      return { preset: 'hotel', wet: 0.2 };
    }
    if (biome === 'office' || levelId === 4 || levelId === 8) {
      return { preset: 'office', wet: 0.18 };
    }
    return { preset: 'corridor', wet: 0.15 };
  }

  setMixer(next: AudioMixerSettings): void {
    this.mixer = { ...next };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted || this.platformMuted ? 0 : this.mixer.master,
        now,
        0.04,
      );
    }
    if (this.ambientBus) this.ambientBus.gain.setTargetAtTime(this.mixer.ambient, now, 0.04);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.mixer.music, now, 0.04);
    if (this.entityBus) this.entityBus.gain.setTargetAtTime(this.mixer.entity, now, 0.04);
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.mixer.sfx, now, 0.04);
    if (this.uiBus) this.uiBus.gain.setTargetAtTime(this.mixer.ui, now, 0.04);
    this.syncMenuAmbienceGain();
  }

  setVolume(vol: number): void {
    this.mixer.master = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted || this.platformMuted ? 0 : this.mixer.master,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted || this.platformMuted ? 0 : this.mixer.master,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  setPlatformMuted(muted: boolean): void {
    this.platformMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted || this.platformMuted ? 0 : this.mixer.master,
        this.ctx.currentTime,
        0.05,
      );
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

  startLevelSoundscape(levelId: number, biome: BiomeId): void {
    this.ensureContext();
    if (!this.ctx || !this.ambientBus || !this.musicBus) return;
    this.stopAmbience();

    const { preset, wet } = this.pickReverbPreset(levelId, biome);
    this.currentReverbPreset = preset;
    if (this.reverbNode && this.reverbWetGain) {
      this.reverbNode.buffer = this.buildRoomImpulse(preset);
      this.reverbWetGain.gain.setTargetAtTime(wet, this.ctx.currentTime, 0.25);
    }

    const now = this.ctx.currentTime;
    const isSilentLevel =
      levelId === 1 ||
      levelId === 3 ||
      levelId === 6 ||
      levelId === 9 ||
      levelId === 13 ||
      levelId === 17 ||
      levelId === 22 ||
      levelId === 24 ||
      levelId === 28;

    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.setValueAtTime(0.001, now);
    const targetLevel = levelId === -4 ? 0.08 : isSilentLevel ? 0.05 : levelId === 0 ? 0.125 : 0.135;
    this.ambientGain.gain.linearRampToValueAtTime(targetLevel, now + 1.2);
    this.ambientGain.connect(this.ambientBus);

    // Slow breathing room-tone modulation
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = isSilentLevel ? 0.065 : 0.11;
    lfoGain.gain.value = isSilentLevel ? 0.014 : 0.022;
    lfo.connect(lfoGain);
    lfoGain.connect(this.ambientGain.gain);
    lfo.start(now);
    this.ambientLfo = lfo;

    // Layer 1: Architectural electrical / HVAC / harmonic hum
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();

    if (levelId === -4) {
      // Bliss Meadow: gentle nostalgic warm breeze & peaceful major drone
      osc1.type = 'sine';
      osc1.frequency.value = 130.81;
      osc2.type = 'sine';
      osc2.frequency.value = 196.0;
      oscGain.gain.value = 0.08;
    } else if (levelId === 0 || levelId === 1) {
      osc1.type = 'sawtooth';
      osc1.frequency.value = 60;
      osc2.type = 'triangle';
      osc2.frequency.value = levelId === 0 ? 120.25 : 180.1;
      oscGain.gain.value = levelId === 1 ? 0.1 : 0.24;
    } else if (
      levelId === 6 ||
      levelId === 7 ||
      levelId === 2 ||
      levelId === 21 ||
      biome === 'poolrooms' ||
      biome === 'flooded'
    ) {
      osc1.type = 'sine';
      osc1.frequency.value = levelId === 21 ? 43.6 : 55;
      osc2.type = 'sine';
      osc2.frequency.value = levelId === 6 ? 110.2 : 82.4;
      oscGain.gain.value = isSilentLevel ? 0.15 : 0.25;
    } else if (levelId === 11 || biome === 'crimson') {
      osc1.type = 'sawtooth';
      osc1.frequency.value = 46;
      osc2.type = 'triangle';
      osc2.frequency.value = 92.4;
      oscGain.gain.value = 0.21;
    } else if (levelId === 10 || levelId === 27 || levelId === 8 || biome === 'electrical') {
      osc1.type = 'triangle';
      osc1.frequency.value = levelId === 8 ? 58 : 74;
      osc2.type = 'sine';
      osc2.frequency.value = levelId === 10 ? 222 : 148.5;
      oscGain.gain.value = 0.18;
    } else if (levelId === 15 || levelId === 23 || levelId === 26 || biome === 'cavern') {
      osc1.type = 'sine';
      osc1.frequency.value = levelId === 23 ? 52.5 : 45;
      osc2.type = 'sine';
      osc2.frequency.value = levelId === 23 ? 105.4 : 67.5;
      oscGain.gain.value = 0.24;
    } else if (levelId === 28) {
      osc1.type = 'sine';
      osc1.frequency.value = 34;
      osc2.type = 'sine';
      osc2.frequency.value = 34.4;
      oscGain.gain.value = 0.08;
    } else if (levelId === 29 || levelId === 30 || biome === 'darkness' || biome === 'void') {
      osc1.type = 'sine';
      osc1.frequency.value = 36.7;
      osc2.type = 'triangle';
      osc2.frequency.value = levelId === 29 ? 73.4 : 55.1;
      oscGain.gain.value = 0.28;
    } else {
      osc1.type = 'triangle';
      osc1.frequency.value = levelId === 14 || levelId === 24 ? 50 : 54;
      osc2.type = 'sine';
      osc2.frequency.value = 81.2;
      oscGain.gain.value = isSilentLevel ? 0.13 : 0.21;
    }

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value =
      levelId === 0 ? 265 : levelId === 10 || levelId === 27 ? 330 : isSilentLevel ? 145 : 210;

    osc1.connect(lowpass);
    osc2.connect(lowpass);
    lowpass.connect(oscGain);
    oscGain.connect(this.ambientGain);
    osc1.start(now);
    osc2.start(now);
    this.ambientOsc1 = osc1;
    this.ambientOsc2 = osc2;

    // Layer 2: Filtered airflow / HVAC / cavern breeze bed
    const bufferSize = this.ctx.sampleRate * 4;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.032 * white) / 1.032;
      lastOut = data[i];
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value =
      levelId === -4
        ? 520
        : levelId === 17 || levelId === 18
          ? 390
          : levelId === 10 || levelId === 27
            ? 780
            : biome === 'pipes'
              ? 880
              : biome === 'poolrooms' || biome === 'flooded'
                ? 380
                : biome === 'cavern'
                  ? 240
                  : 440;
    filter.Q.value = levelId === 17 || biome === 'pipes' ? 1.8 : 0.85;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.value = isSilentLevel
      ? 0.08
      : biome === 'pipes' || levelId === 17 || levelId === 10
        ? 0.22
        : 0.14;

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.ambientGain);
    noise.start(now);
    this.noiseSource = noise;

    // Layer 3: Subtle music tension bed routed through musicBus
    if (!isSilentLevel || levelId >= 25) {
      const padA = this.ctx.createOscillator();
      const padB = this.ctx.createOscillator();
      const padFilter = this.ctx.createBiquadFilter();
      const padGain = this.ctx.createGain();
      padA.type = 'sine';
      padB.type = 'sine';
      if (levelId === -4) {
        padA.frequency.value = 261.63;
        padB.frequency.value = 329.63;
      } else {
        const baseNote = levelId >= 28 ? 49.0 : levelId === 11 ? 55.0 : 61.74;
        padA.frequency.value = baseNote;
        padB.frequency.value = baseNote * 1.498; // unsettled fifth/tritone drift
      }
      padFilter.type = 'lowpass';
      padFilter.frequency.value = levelId === -4 ? 420 : 180;
      padGain.gain.setValueAtTime(0.0005, now);
      padGain.gain.linearRampToValueAtTime(levelId === -4 ? 0.048 : 0.032, now + 2.2);
      padA.connect(padFilter);
      padB.connect(padFilter);
      padFilter.connect(padGain);
      padGain.connect(this.musicBus);
      padA.start(now);
      padB.start(now);
      this.musicPadOsc1 = padA;
      this.musicPadOsc2 = padB;
    }
  }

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
    this.menuAmbienceBus = null;
    this.introWindGain = null;
    this.introFridgeGain = null;
    this.introBuzzGain = null;
    this.introNodes = [];
    this.trackedVoices = [];
    this.menuAmbienceActive = false;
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
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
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

    const bufLen = this.ctx.sampleRate * 3;
    const noiseBuffer = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.025 * white) / 1.025;
      lastOut = data[i];
    }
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
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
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

    const crouchScale = crouching ? 0.42 : sprinting ? 1.28 : 0.9;
    const jitter = 0.9 + Math.random() * 0.2;

    // Heel weight thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (surface === 'metal') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    } else if (surface === 'tile') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(148 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.065);
    } else if (surface === 'concrete') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);
    } else if (surface === 'wood') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(104 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.095);
    } else if (surface === 'water') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.09);
    } else {
      // carpet / grass muffled step
      osc.type = 'sine';
      osc.frequency.setValueAtTime(76 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.075);
    }

    gain.gain.setValueAtTime(0.088 * crouchScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    if (this.reverbNode && (surface === 'tile' || surface === 'concrete' || surface === 'metal')) {
      const rSend = this.ctx.createGain();
      rSend.gain.value = 0.18;
      gain.connect(rSend);
      rSend.connect(this.reverbNode);
    }
    osc.start(now);
    osc.stop(now + 0.11);

    // Surface scuff / grit / splash transient
    const scuffFreq =
      surface === 'water'
        ? 1450
        : surface === 'tile'
          ? 2100
          : surface === 'metal'
            ? 2450
            : surface === 'concrete'
              ? 1250
              : surface === 'grass'
                ? 880
                : 520;
    const scuffVol =
      surface === 'water'
        ? 0.085
        : surface === 'carpet'
          ? 0.032
          : surface === 'grass'
            ? 0.055
            : 0.048;
    const scuffDur = surface === 'water' ? 0.11 : 0.055;
    this.playNoiseBurstTo(this.sfxBus, scuffDur, scuffFreq * jitter, scuffVol * crouchScale);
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
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    if (kind === 'note') {
      this.playNoiseBurstTo(this.sfxBus, 0.14, 2400, 0.08);
      return;
    }
    if (kind === 'fuse') {
      this.playNoiseBurstTo(this.sfxBus, 0.05, 1100, 0.14);
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }
    this.playNoiseBurstTo(this.sfxBus, 0.08, 1200, 0.09);
  }

  playUseItem(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    this.playNoiseBurstTo(this.sfxBus, 0.16, 850, 0.11);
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
    gain.gain.setValueAtTime(0.042, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playHeartbeat(urgency: number): void {
    if (!this.ctx || !this.entityBus || urgency <= 0.05) return;
    const now = this.ctx.currentTime;
    const interval = Math.max(0.38, 1.15 - urgency * 0.72);
    if (now - this.lastHeartTime < interval) return;
    this.lastHeartTime = now;

    const beat = (offset: number, vol: number) => {
      if (!this.ctx || !this.entityBus) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(62, now + offset);
      osc.frequency.exponentialRampToValueAtTime(30, now + offset + 0.11);
      gain.gain.setValueAtTime(vol * urgency * 0.3, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
      osc.connect(gain);
      gain.connect(this.entityBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.14);
    };
    beat(0, 1.0);
    beat(0.14, 0.65);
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
    const atten = Math.max(0.015, Math.pow(1 - dist / maxDist, 1.5));
    const xzDist = Math.hypot(dx, dz) || 1;
    const panDot = dist > 0.05 ? (dx * this.listenerRightX + dz * this.listenerRightZ) / xzDist : 0;
    const frontDot = dist > 0.05 ? (dx * this.listenerFwdX + dz * this.listenerFwdZ) / xzDist : 1;
    const behindFactor = Math.max(0, -frontDot);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const baseCut = Math.max(520, 5600 - (dist / maxDist) * 3800);
    let cutoff = Math.max(420, baseCut * (1 - behindFactor * 0.56));
    if (occluded) {
      cutoff = Math.max(420, Math.min(640, cutoff * 0.28));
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
      if (this.reverbNode && dist > 3.5) {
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
    const occlusionGain = occluded ? 0.54 : 1.0;
    return { dest: lp, gainScale: atten * (1 - behindFactor * 0.14) * occlusionGain };
  }

  playEntityCue(cue: EntityAudioCue): void {
    this.ensureContext();
    if (!this.ctx || !this.entityBus) return;
    if (cue.cue === 'alert') {
      this.playEntityAlert(cue.kind, cue.x, cue.z, cue.occluded ?? false);
      return;
    }

    const profile = getEntityProfile(cue.kind);
    const { dest, gainScale } = this.createSpatialTarget(
      this.entityBus,
      cue.x,
      cue.z,
      30,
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
        nGain.gain.linearRampToValueAtTime((0.025 + spec.breathWetness * 0.028) * gainScale, now + 0.16);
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
      gain.gain.setValueAtTime((0.056 + spec.stepMetallic * 0.026) * gainScale * intensity, now);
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
        sGain.gain.setValueAtTime((0.02 + spec.stepMetallic * 0.025) * gainScale * intensity, now + 0.028);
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
      gain.gain.linearRampToValueAtTime(0.052 * gainScale, now + 0.04);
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
    }
  }

  playEntityAlert(kind?: EntityKind, wx?: number, wz?: number, occluded = false): void {
    this.ensureContext();
    if (!this.ctx || !this.entityBus) return;
    const now = this.ctx.currentTime;
    const { dest, gainScale } = this.createSpatialTarget(this.entityBus, wx, wz, 34, undefined, occluded);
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
    if (this.activeVoiceCount >= 12) return;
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
      gain.gain.setValueAtTime(0.06 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      dur = 0.36;
    } else if (kind === 'chime') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.16);
      gain.gain.setValueAtTime(0.068 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      dur = 0.46;
    } else if (kind === 'tremor') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(52, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
      gain.gain.setValueAtTime(0.125 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      dur = 0.62;
    } else if (kind === 'footstep') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      gain.gain.setValueAtTime(0.068 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      dur = 0.14;
      if (wx !== undefined && wz !== undefined) {
        this.trackedVoices.push({ x: wx, z: wz, gainNode: gain, stopAt: now + dur, fadeOnApproach: true, faded: false });
      }
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.28);
      gain.gain.setValueAtTime(0.072 * gainScale, now);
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
    if (this.activeVoiceCount >= 12) return;
    const { dest, gainScale } = this.createSpatialTarget(this.ambientBus, wx, wz, 26, wy, occluded);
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

  playDamageHit(): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.playNoiseBurstTo(this.sfxBus, 0.28, 1200, 0.32);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.35);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.4);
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

  private playNoiseBurstTo(bus: GainNode, duration: number, filterFreq: number, volume: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const sampleCount = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(now);
  }

  playStaticGlitch(intensity = 0.5): void {
    this.ensureContext();
    if (!this.ctx || !this.sfxBus) return;
    this.playNoiseBurstTo(
      this.sfxBus,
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
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.linearRampToValueAtTime(215, now + 0.35);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.value = 340;
      g.gain.setValueAtTime(0.025, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.44);
      return;
    }

    if (kind === 'door_close') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.18);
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

  playRemoteFootstep(wx: number, wz: number, sprinting: boolean, surfaceOrWet: SurfaceMaterial | boolean): void {
    if (!this.sfxBus) return;
    const surface: SurfaceMaterial =
      typeof surfaceOrWet === 'boolean' ? (surfaceOrWet ? 'water' : 'carpet') : surfaceOrWet;
    const fStart =
      surface === 'water'
        ? 220
        : surface === 'metal'
          ? 180
          : surface === 'tile'
            ? 155
            : sprinting
              ? 135
              : 102;
    const fEnd = surface === 'water' ? 95 : 44;
    this.playSpatialTone(
      this.sfxBus,
      wx,
      wz,
      fStart + (Math.random() - 0.5) * 18,
      fEnd,
      0.085,
      sprinting ? 0.13 : 0.08,
      'triangle',
      24,
    );
  }

  playRemoteFlashlight(wx: number, wz: number): void {
    if (!this.sfxBus) return;
    this.playSpatialTone(this.sfxBus, wx, wz, 1450, 720, 0.032, 0.06, 'square', 22);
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
}
