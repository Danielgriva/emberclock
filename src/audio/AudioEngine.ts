/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Master Procedural Web Audio Engine
 *
 * Routing Graph:
 *   sfxBus   -> sfxFilter (Stasis LP sweep) ----------------------> masterCompressor -> masterGain -> destination
 *   musicBus -> musicDuckGain -> musicFilter (Stasis LP sweep) -+-> musicDryGain ----^
 *                                                               +-> convolverReverb -> musicWetGain -> masterCompressor
 *   stasisShimmer (D6+A6 harmonic LFO bed, silent at warp=0) -----> convolverReverb
 *
 * Safe in headless/SSR/Node environments: gracefully no-ops when AudioContext
 * is unavailable while preserving full mixer state.
 */

import type { ChapterId } from '../types/game';
import { MusicSequencer, type MusicMood } from './MusicSequencer';
import {
  playDialogueBlip as synthDialogueBlip,
  playSoundEffect,
  type SfxId,
  type SfxPlayOptions,
  type SpeakerId,
} from './SoundBank';

export interface AudioMixerSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface IAudioEngine {
  unlock(): Promise<void>;
  playSfx(id: SfxId, opts?: SfxPlayOptions): void;
  playSfx(id: SfxId, volume?: number, pitchJitter?: number): void;
  playDialogueBlip(speakerId: SpeakerId | string): void;
  setMood(mood: MusicMood, fadeSec?: number): void;
  setMusicMood(mood: MusicMood, fadeSec?: number): void;
  getMood(): MusicMood;
  getMusicMood(): MusicMood;
  setBiome(chapterId: ChapterId): void;
  setChapter(chapterId: ChapterId): void;
  getBiome(): ChapterId;
  setBossPhase(phase: 1 | 2 | 3): void;
  getBossPhase(): 1 | 2 | 3;
  setMasterVolume(volume: number): void;
  setMusicVolume(volume: number): void;
  setSfxVolume(volume: number): void;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  setSettings(settings: Partial<AudioMixerSettings>): void;
  getSettings(): AudioMixerSettings;
  setTimeWarp(intensity: number): void;
  getTimeWarp(): number;
  triggerRewindWarp(): void;
  duckMusic(durationSec?: number, factor?: number): void;
  dispose(): void;
}

interface GlobalDocumentHost {
  visibilityState?: string;
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) => void;
}

interface GlobalAudioHost {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  document?: GlobalDocumentHost;
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) => void;
}

const DEFAULT_CUTOFF_HZ = 20000;
const STASIS_SFX_CUTOFF_HZ = 680;
const STASIS_MUSIC_CUTOFF_HZ = 620;
const DEFAULT_FILTER_Q = 0.7;
const STASIS_FILTER_Q = 3.1;
const BASE_REVERB_WET = 0.28;
const STASIS_REVERB_WET = 0.5;
const BASE_REVERB_DRY = 0.86;
const STASIS_REVERB_DRY = 0.68;

const GESTURE_EVENTS = ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown'] as const;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function getAudioContextConstructor(): (typeof AudioContext) | null {
  try {
    const host = globalThis as unknown as GlobalAudioHost;
    return host.AudioContext ?? host.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

/**
 * Algorithmically synthesizes a stereo warm cathedral/foundry impulse response.
 * Combines brass-chamber early reflections with a progressively low-pass damped
 * late diffuse reverb tail for lush, non-fatiguing clockwork acoustics.
 */
function createFoundryCathedralIR(
  ctx: BaseAudioContext,
  durationSec = 2.35,
  decayRate = 2.6,
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const ir = ctx.createBuffer(2, length, sampleRate);

  // Early reflection tap times (ms) and relative amplitudes for L / R stereo width
  const earlyTaps: Array<{ ms: number; ampL: number; ampR: number }> = [
    { ms: 14, ampL: 0.52, ampR: 0.34 },
    { ms: 26, ampL: 0.32, ampR: 0.48 },
    { ms: 39, ampL: 0.38, ampR: 0.24 },
    { ms: 53, ampL: 0.22, ampR: 0.34 },
    { ms: 67, ampL: 0.26, ampR: 0.2 },
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);

    // Seed early reflections
    for (let t = 0; t < earlyTaps.length; t++) {
      const tap = earlyTaps[t];
      const idx = Math.floor((tap.ms / 1000) * sampleRate);
      if (idx < length) {
        data[idx] += ch === 0 ? tap.ampL : tap.ampR;
      }
    }

    // Generate smooth exponentially decaying diffuse tail with progressive HF damping
    let lpState = 0;
    const preDelaySamples = Math.floor(0.018 * sampleRate);
    for (let i = preDelaySamples; i < length; i++) {
      const progress = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      // Warm cathedral envelope: fast bloom then rich exponential decay
      const attack = Math.min(1, (i - preDelaySamples) / (sampleRate * 0.03));
      const env = attack * Math.pow(1 - progress, decayRate);

      // Progressive one-pole lowpass damping (brighter early, warmer late)
      const alpha = 0.55 - progress * 0.38;
      const white = Math.random() * 2 - 1;
      lpState = lpState + alpha * (white - lpState);

      data[i] += lpState * env * 0.42;
    }
  }

  return ir;
}

export class AudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;

  private sfxBus: GainNode | null = null;
  private sfxFilter: BiquadFilterNode | null = null;

  private musicBus: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicDryGain: GainNode | null = null;
  private musicWetGain: GainNode | null = null;
  private convolverReverb: ConvolverNode | null = null;

  // Subtle crystalline Chrono Stasis shimmer bed (completely silent when timeWarp = 0)
  private shimmerGain: GainNode | null = null;
  private shimmerNodes: AudioNode[] = [];
  private shimmerOscs: OscillatorNode[] = [];

  private sequencer: MusicSequencer | null = null;

  private settings: AudioMixerSettings = {
    masterVolume: 0.85,
    musicVolume: 0.65,
    sfxVolume: 0.85,
    muted: false,
  };

  private currentMood: MusicMood = 'silent';
  private currentBiome: ChapterId = 1;
  private currentBossPhase: 1 | 2 | 3 = 1;
  private timeWarp = 0;
  private gestureBound = false;
  private visibilityBound = false;
  private iosHardwarePrimed = false;
  private disposed = false;

  private readonly handleUserGesture = (): void => {
    // Synchronous call into unlock() preserves mobile user-activation token
    // for ctx.resume() and iOS silent buffer priming before any microtask tick.
    void this.unlock();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    const doc = (globalThis as unknown as GlobalAudioHost).document;
    if (!doc || doc.visibilityState !== 'visible') return;
    if (!this.ctx) return;

    // Returning from lock-screen / phone notification on iOS Safari or Android Chrome
    // may leave AudioContext in 'suspended' or iOS 'interrupted' state.
    if (this.ctx.state !== 'running') {
      this.iosHardwarePrimed = false;
      this.bindGestureUnlock();
      try {
        const resumePromise = this.ctx.resume();
        if (resumePromise && typeof resumePromise.then === 'function') {
          void resumePromise
            .then(() => {
              if (!this.disposed && this.ctx && this.ctx.state === 'running') {
                this.unbindGestureUnlock();
              }
            })
            .catch(() => {
              // Keep gesture unlock armed for the player's next tap
            });
        }
      } catch {
        // Keep gesture unlock armed for the player's next tap
      }
    }
  };

  constructor() {
    this.bindGestureUnlock();
    this.bindVisibilityRecovery();
  }

  /** Attach capture-phase gesture listeners to unlock AudioContext cleanly on desktop & mobile. */
  private bindGestureUnlock(): void {
    if (this.gestureBound || this.disposed) return;
    const host = globalThis as unknown as GlobalAudioHost;
    if (typeof host.addEventListener !== 'function') return;

    for (let i = 0; i < GESTURE_EVENTS.length; i++) {
      host.addEventListener(GESTURE_EVENTS[i], this.handleUserGesture, {
        passive: true,
        capture: true,
      });
    }
    this.gestureBound = true;
  }

  private unbindGestureUnlock(): void {
    if (!this.gestureBound) return;
    const host = globalThis as unknown as GlobalAudioHost;
    if (typeof host.removeEventListener === 'function') {
      for (let i = 0; i < GESTURE_EVENTS.length; i++) {
        host.removeEventListener(GESTURE_EVENTS[i], this.handleUserGesture, true);
      }
    }
    this.gestureBound = false;
  }

  /** Re-arm unlock recovery if mobile OS suspends audio during background/lock-screen. */
  private bindVisibilityRecovery(): void {
    if (this.visibilityBound || this.disposed) return;
    const doc = (globalThis as unknown as GlobalAudioHost).document;
    if (!doc || typeof doc.addEventListener !== 'function') return;

    doc.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = true;
  }

  private unbindVisibilityRecovery(): void {
    if (!this.visibilityBound) return;
    const doc = (globalThis as unknown as GlobalAudioHost).document;
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.visibilityBound = false;
  }

  /** Lazily construct the AudioContext and full studio routing graph on first use. */
  private ensureInitialized(): boolean {
    if (this.disposed) return false;
    if (this.ctx) return true;

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      return false;
    }

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master stage: DynamicsCompressor -> MasterGain -> Destination
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(4.5, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.18, ctx.currentTime);

      const masterGain = ctx.createGain();
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // SFX chain: sfxBus -> sfxFilter -> masterCompressor
      const sfxBus = ctx.createGain();
      const sfxFilter = ctx.createBiquadFilter();
      sfxFilter.type = 'lowpass';
      sfxFilter.frequency.setValueAtTime(DEFAULT_CUTOFF_HZ, ctx.currentTime);
      sfxFilter.Q.setValueAtTime(DEFAULT_FILTER_Q, ctx.currentTime);
      sfxBus.connect(sfxFilter);
      sfxFilter.connect(compressor);

      // Music chain: musicBus -> musicDuckGain -> musicFilter -> dry + convolverReverb wet -> masterCompressor
      const musicBus = ctx.createGain();
      const musicDuckGain = ctx.createGain();
      musicDuckGain.gain.setValueAtTime(1.0, ctx.currentTime);

      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.setValueAtTime(DEFAULT_CUTOFF_HZ, ctx.currentTime);
      musicFilter.Q.setValueAtTime(DEFAULT_FILTER_Q, ctx.currentTime);

      const musicDryGain = ctx.createGain();
      musicDryGain.gain.setValueAtTime(BASE_REVERB_DRY, ctx.currentTime);

      const musicWetGain = ctx.createGain();
      musicWetGain.gain.setValueAtTime(BASE_REVERB_WET, ctx.currentTime);

      const convolver = ctx.createConvolver();
      convolver.buffer = createFoundryCathedralIR(ctx, 2.35, 2.6);

      musicBus.connect(musicDuckGain);
      musicDuckGain.connect(musicFilter);
      musicFilter.connect(musicDryGain);
      musicDryGain.connect(compressor);

      musicFilter.connect(convolver);
      convolver.connect(musicWetGain);
      musicWetGain.connect(compressor);

      // Subtle resonant shimmer bed for Chrono Stasis (D6 + A6 gently modulated into reverb)
      this.initStasisShimmer(ctx, convolver);

      this.masterCompressor = compressor;
      this.masterGain = masterGain;
      this.sfxBus = sfxBus;
      this.sfxFilter = sfxFilter;
      this.musicBus = musicBus;
      this.musicDuckGain = musicDuckGain;
      this.musicFilter = musicFilter;
      this.musicDryGain = musicDryGain;
      this.musicWetGain = musicWetGain;
      this.convolverReverb = convolver;

      this.sequencer = new MusicSequencer(ctx, musicBus);
      this.sequencer.setBiome(this.currentBiome);
      this.sequencer.setBossPhase(this.currentBossPhase);

      // Sync pre-init mixer settings, timeWarp, and pending mood
      this.applyMixerGains(true);
      this.applyTimeWarpParameters(true);
      if (this.currentMood !== 'silent') {
        this.sequencer.setMood(this.currentMood, 0.5);
      }

      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  private initStasisShimmer(ctx: AudioContext, reverbNode: ConvolverNode): void {
    try {
      const now = ctx.currentTime;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      const shimmerModGain = ctx.createGain();
      const shimmerGain = ctx.createGain();

      oscA.type = 'sine';
      oscA.frequency.setValueAtTime(1174.66, now); // D6
      oscB.type = 'sine';
      oscB.frequency.setValueAtTime(1760.0, now); // A6
      oscB.detune.setValueAtTime(7, now);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(1.65, now);
      lfoDepth.gain.setValueAtTime(0.35, now);
      shimmerModGain.gain.setValueAtTime(0.65, now);

      // Starts completely silent until setTimeWarp(>0) is active
      shimmerGain.gain.setValueAtTime(0, now);

      lfo.connect(lfoDepth);
      lfoDepth.connect(shimmerModGain.gain);

      oscA.connect(shimmerModGain);
      oscB.connect(shimmerModGain);
      shimmerModGain.connect(shimmerGain);
      shimmerGain.connect(reverbNode);

      oscA.start(now);
      oscB.start(now);
      lfo.start(now);

      this.shimmerGain = shimmerGain;
      this.shimmerOscs = [oscA, oscB, lfo];
      this.shimmerNodes = [oscA, oscB, lfo, lfoDepth, shimmerModGain, shimmerGain];
    } catch {
      this.shimmerGain = null;
    }
  }

  /**
   * Play a 1-sample silent AudioBufferSourceNode synchronously inside a user
   * gesture to prime iOS Safari's audio output hardware.
   */
  private primeMobileAudioHardware(ctx: AudioContext): void {
    if (this.iosHardwarePrimed) return;
    try {
      const silentBuffer = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuffer;
      src.connect(ctx.destination);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          // Ignore
        }
      };
      src.start(0);
      this.iosHardwarePrimed = true;
    } catch {
      // Headless / mock or blocked audio context — ignore gracefully
    }
  }

  /**
   * Unlock and resume the Web Audio context cleanly on first user interaction.
   * Synchronously primes iOS Safari hardware with a 1-sample silent buffer and
   * invokes ctx.resume() before awaiting so mobile gesture activation is preserved.
   */
  public async unlock(): Promise<void> {
    if (this.disposed) return;
    if (!this.ensureInitialized() || !this.ctx) return;

    const ctx = this.ctx;
    try {
      // Prime iOS Safari hardware & initiate resume synchronously in gesture stack
      this.primeMobileAudioHardware(ctx);
      const resumePromise = ctx.state !== 'running' ? ctx.resume() : null;
      if (resumePromise) {
        await resumePromise;
      }
      if (!this.disposed && this.ctx === ctx && ctx.state === 'running') {
        this.unbindGestureUnlock();
      }
    } catch {
      // Headless or blocked autoplay environment — remain gracefully silent
    }
  }

  private applyMixerGains(immediate = false): void {
    if (!this.ctx || !this.masterGain || !this.musicBus || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const ramp = immediate ? 0.005 : 0.035;

    const targetMaster = this.settings.muted ? 0 : this.settings.masterVolume;
    const targetMusic = this.settings.musicVolume;
    const targetSfx = this.settings.sfxVolume;

    this.masterGain.gain.setTargetAtTime(targetMaster, now, ramp);
    this.musicBus.gain.setTargetAtTime(targetMusic, now, ramp);
    this.sfxBus.gain.setTargetAtTime(targetSfx, now, ramp);
  }

  private applyTimeWarpParameters(immediate = false): void {
    if (!this.ctx || !this.sfxFilter || !this.musicFilter) return;
    const now = this.ctx.currentTime;
    const tau = immediate ? 0.005 : 0.09;
    const w = this.timeWarp;

    // Logarithmic interpolation from 20kHz down to ~650Hz feels smooth to human ears
    const sfxCutoff = DEFAULT_CUTOFF_HZ * Math.pow(STASIS_SFX_CUTOFF_HZ / DEFAULT_CUTOFF_HZ, w);
    const musicCutoff = DEFAULT_CUTOFF_HZ * Math.pow(STASIS_MUSIC_CUTOFF_HZ / DEFAULT_CUTOFF_HZ, w);
    const q = DEFAULT_FILTER_Q + (STASIS_FILTER_Q - DEFAULT_FILTER_Q) * w;

    this.sfxFilter.frequency.setTargetAtTime(sfxCutoff, now, tau);
    this.sfxFilter.Q.setTargetAtTime(q, now, tau);

    this.musicFilter.frequency.setTargetAtTime(musicCutoff, now, tau);
    this.musicFilter.Q.setTargetAtTime(q, now, tau);

    if (this.musicWetGain && this.musicDryGain) {
      const wet = BASE_REVERB_WET + (STASIS_REVERB_WET - BASE_REVERB_WET) * w;
      const dry = BASE_REVERB_DRY + (STASIS_REVERB_DRY - BASE_REVERB_DRY) * w;
      this.musicWetGain.gain.setTargetAtTime(wet, now, tau);
      this.musicDryGain.gain.setTargetAtTime(dry, now, tau);
    }

    if (this.shimmerGain) {
      // Subtle crystalline shimmer only when Stasis is engaged
      const shimmerTarget = w > 0.02 ? w * w * 0.026 : 0;
      this.shimmerGain.gain.setTargetAtTime(shimmerTarget, now, tau * 1.4);
    }

    this.sequencer?.setTimeWarp(w);
  }

  // ===========================================================================
  // MIXER & SETTINGS API
  // ===========================================================================

  public setMasterVolume(volume: number): void {
    this.settings.masterVolume = clamp(volume, 0, 1);
    this.applyMixerGains();
  }

  public setMusicVolume(volume: number): void {
    this.settings.musicVolume = clamp(volume, 0, 1);
    this.applyMixerGains();
  }

  public setSfxVolume(volume: number): void {
    this.settings.sfxVolume = clamp(volume, 0, 1);
    this.applyMixerGains();
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = Boolean(muted);
    this.applyMixerGains();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.settings.muted);
    return this.settings.muted;
  }

  public setSettings(partial: Partial<AudioMixerSettings>): void {
    if (partial.masterVolume !== undefined) {
      this.settings.masterVolume = clamp(partial.masterVolume, 0, 1);
    }
    if (partial.musicVolume !== undefined) {
      this.settings.musicVolume = clamp(partial.musicVolume, 0, 1);
    }
    if (partial.sfxVolume !== undefined) {
      this.settings.sfxVolume = clamp(partial.sfxVolume, 0, 1);
    }
    if (partial.muted !== undefined) {
      this.settings.muted = Boolean(partial.muted);
    }
    this.applyMixerGains();
  }

  public getSettings(): AudioMixerSettings {
    return { ...this.settings };
  }

  // ===========================================================================
  // MUSIC & MOOD CONTROLS
  // ===========================================================================

  public setMood(mood: MusicMood, fadeSec = 0.65): void {
    this.currentMood = mood;
    if (!this.ensureInitialized() || !this.sequencer) return;
    this.sequencer.setMood(mood, fadeSec);
  }

  /** Alias matching IAudioEngine contract in src/types/audio.ts. */
  public setMusicMood(mood: MusicMood, fadeSec = 0.65): void {
    this.setMood(mood, fadeSec);
  }

  public getMood(): MusicMood {
    return this.currentMood;
  }

  /** Alias matching IAudioEngine contract in src/types/audio.ts. */
  public getMusicMood(): MusicMood {
    return this.currentMood;
  }

  /** Set the active chapter biome (1..5) for distinct procedural musical identity. */
  public setBiome(chapterId: ChapterId): void {
    this.currentBiome = chapterId;
    this.sequencer?.setBiome(chapterId);
  }

  /** Alias for `setBiome(chapterId)`. */
  public setChapter(chapterId: ChapterId): void {
    this.setBiome(chapterId);
  }

  public getBiome(): ChapterId {
    return this.currentBiome;
  }

  /** Escalate boss combat music tempo & arrangement for Phase 1, 2, or 3. */
  public setBossPhase(phase: 1 | 2 | 3): void {
    this.currentBossPhase = phase;
    this.sequencer?.setBossPhase(phase);
  }

  public getBossPhase(): 1 | 2 | 3 {
    return this.currentBossPhase;
  }

  /** Smoothly duck the music bus for dramatic moments (boss roars, parries, dialogue). */
  public duckMusic(durationSec = 0.8, factor = 0.35): void {
    if (!this.ctx || !this.musicDuckGain) return;
    const now = this.ctx.currentTime;
    const dur = clamp(durationSec, 0.08, 6.0);
    const target = clamp(factor, 0.05, 1.0);

    try {
      this.musicDuckGain.gain.cancelScheduledValues(now);
      this.musicDuckGain.gain.setValueAtTime(this.musicDuckGain.gain.value, now);
      this.musicDuckGain.gain.linearRampToValueAtTime(target, now + 0.04);
      this.musicDuckGain.gain.setValueAtTime(target, now + Math.max(0.06, dur * 0.65));
      this.musicDuckGain.gain.linearRampToValueAtTime(1.0, now + dur);
    } catch {
      // Ignore if context is closing
    }
  }

  // ===========================================================================
  // REAL-TIME CHRONO TIME-WARP CONTROLS
  // ===========================================================================

  /**
   * Sweep low-pass filters down to ~650Hz, add resonant shimmer, deepen reverb,
   * and slow music tempo when Chrono Stasis is active (`intensity` in 0..1).
   */
  public setTimeWarp(intensity: number): void {
    this.timeWarp = clamp(intensity, 0, 1);
    this.applyTimeWarpParameters(false);
  }

  public getTimeWarp(): number {
    return this.timeWarp;
  }

  /**
   * Dramatic reverse-envelope pitch & resonant filter sweep for Echo Rewind!
   * Routes directly into masterCompressor so it cuts cleanly through Stasis.
   */
  public triggerRewindWarp(): void {
    if (this.settings.muted) return;
    if (!this.ensureInitialized() || !this.ctx || !this.masterCompressor) return;
    if (this.ctx.state !== 'running') {
      void this.unlock();
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.masterCompressor;

    // 1. Reverse-envelope rising harmonic pitch sweep (220Hz -> 1320Hz)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [osc1, osc2, filter, env];

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(196, now);
    osc1.frequency.exponentialRampToValueAtTime(1174.66, now + 0.44);
    osc2.frequency.setValueAtTime(293.66, now);
    osc2.frequency.exponentialRampToValueAtTime(1760, now + 0.44);

    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.2, now);
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(3600, now + 0.42);

    const peak = 0.28 * this.settings.sfxVolume;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.41);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.47);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc1.onended = () => {
      for (let i = 0; i < nodes.length; i++) {
        try {
          nodes[i].disconnect();
        } catch {
          // Ignore
        }
      }
    };
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.49);
    osc2.stop(now + 0.49);

    // 2. Momentary tactile sweep on the music filter (dip -> surge -> restore)
    if (this.musicFilter) {
      const targetCutoff =
        DEFAULT_CUTOFF_HZ * Math.pow(STASIS_MUSIC_CUTOFF_HZ / DEFAULT_CUTOFF_HZ, this.timeWarp);
      try {
        this.musicFilter.frequency.cancelScheduledValues(now);
        this.musicFilter.frequency.setValueAtTime(
          Math.max(80, this.musicFilter.frequency.value),
          now,
        );
        this.musicFilter.frequency.exponentialRampToValueAtTime(360, now + 0.14);
        this.musicFilter.frequency.exponentialRampToValueAtTime(4200, now + 0.44);
        this.musicFilter.frequency.exponentialRampToValueAtTime(
          Math.max(80, targetCutoff),
          now + 0.65,
        );
      } catch {
        // Ignore if closing
      }
    }

    // 3. Layer crisp backwards clockwork tick & verdigris snap
    playSoundEffect(ctx, dest, 'rewind_trigger', { volume: this.settings.sfxVolume });
  }

  // ===========================================================================
  // SFX & DIALOGUE VOICE TRIGGERS
  // ===========================================================================

  public playSfx(id: SfxId, opts?: SfxPlayOptions): void;
  public playSfx(id: SfxId, volume?: number, pitchJitter?: number): void;
  public playSfx(
    id: SfxId,
    optsOrVolume?: SfxPlayOptions | number,
    pitchJitter?: number,
  ): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.001) return;
    if (!this.ensureInitialized() || !this.ctx || !this.sfxBus) return;

    if (this.ctx.state !== 'running') {
      void this.unlock();
      return;
    }

    let resolvedOpts: SfxPlayOptions | undefined;
    if (typeof optsOrVolume === 'number') {
      const jitter = pitchJitter && pitchJitter > 0
        ? 1 + (Math.random() * 2 - 1) * pitchJitter
        : 1;
      resolvedOpts = {
        volume: optsOrVolume,
        pitch: jitter,
      };
    } else {
      resolvedOpts = optsOrVolume;
    }

    try {
      playSoundEffect(this.ctx, this.sfxBus, id, resolvedOpts);
    } catch {
      // Never throw during gameplay audio synthesis
    }
  }

  public playDialogueBlip(speakerId: SpeakerId | string): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.001) return;
    if (!this.ensureInitialized() || !this.ctx || !this.sfxBus) return;
    if (this.ctx.state !== 'running') {
      void this.unlock();
      return;
    }

    try {
      synthDialogueBlip(this.ctx, this.sfxBus, speakerId);
    } catch {
      // Never throw
    }
  }

  // ===========================================================================
  // LIFECYCLE CLEANUP
  // ===========================================================================

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbindGestureUnlock();
    this.unbindVisibilityRecovery();

    if (this.sequencer) {
      this.sequencer.dispose();
      this.sequencer = null;
    }

    for (let i = 0; i < this.shimmerOscs.length; i++) {
      try {
        this.shimmerOscs[i].stop();
      } catch {
        // Ignore
      }
    }
    this.shimmerOscs = [];

    for (let i = 0; i < this.shimmerNodes.length; i++) {
      try {
        this.shimmerNodes[i].disconnect();
      } catch {
        // Ignore
      }
    }
    this.shimmerNodes = [];
    this.shimmerGain = null;

    const busNodes: Array<AudioNode | null> = [
      this.sfxBus,
      this.sfxFilter,
      this.musicBus,
      this.musicDuckGain,
      this.musicFilter,
      this.musicDryGain,
      this.musicWetGain,
      this.convolverReverb,
      this.masterCompressor,
      this.masterGain,
    ];
    for (let i = 0; i < busNodes.length; i++) {
      try {
        busNodes[i]?.disconnect();
      } catch {
        // Ignore
      }
    }

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      try {
        void ctxToClose.close();
      } catch {
        // Ignore
      }
    }

    this.sfxBus = null;
    this.sfxFilter = null;
    this.musicBus = null;
    this.musicDuckGain = null;
    this.musicFilter = null;
    this.musicDryGain = null;
    this.musicWetGain = null;
    this.convolverReverb = null;
    this.masterCompressor = null;
    this.masterGain = null;
  }
}

/** Shared singleton audio engine for EMBERCLOCK. */
export const audioEngine = new AudioEngine();
