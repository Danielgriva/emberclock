/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Procedural Web Audio SoundBank — Zero External Assets
 *
 * Synthesizes 40 richly layered clockwork-fantasy SFX and 7 distinct character
 * dialogue voice timbres using Web Audio oscillators, FM bell synthesis,
 * filtered noise bursts, and pitch/filter envelopes.
 *
 * Every scheduled source node automatically disconnects its voice graph on
 * `onended` to guarantee zero memory leaks over long play sessions.
 */

export type SfxId =
  // Combat (9 + 4 aliases/extras)
  | 'slash_1'
  | 'slash_2'
  | 'slash_3'
  | 'heavy_slash'
  | 'hit_enemy'
  | 'hit_crit'
  | 'hit_player'
  | 'enemy_windup'
  | 'enemy_death'
  | 'parry_clang'
  | 'parry_perfect'
  | 'parry_reflect'
  | 'projectile_deflect'
  // Time Powers (7 + 4 aliases/extras)
  | 'stasis_cast'
  | 'stasis_tick'
  | 'stasis_shatter'
  | 'rewind_anchor'
  | 'rewind_trigger'
  | 'echo_rewind'
  | 'echo_spawn'
  | 'echo_strike'
  | 'overdrive_activate'
  | 'dash_whoosh'
  | 'dash'
  | 'chrono_dodge'
  // Boss & Hazards (7)
  | 'boss_roar'
  | 'boss_phase'
  | 'boss_telegraph'
  | 'boss_laser'
  | 'boss_slam'
  | 'boss_defeat'
  | 'projectile_fire'
  // World & Puzzles (9 + 4 aliases)
  | 'plate_press'
  | 'gear_lock'
  | 'gear_turn'
  | 'gate_open'
  | 'shrine_chime'
  | 'anvil_forge'
  | 'forge_hammer'
  | 'pickup_shard'
  | 'shard_pickup'
  | 'pickup_relic'
  | 'relic_pickup'
  | 'heal_chime'
  | 'footstep'
  // UI & Story (8 + 3 aliases)
  | 'ui_hover'
  | 'ui_click'
  | 'ui_open'
  | 'ui_close'
  | 'dialogue_blip'
  | 'timeline_jump'
  | 'achievement_unlock'
  | 'chapter_clear'
  | 'victory_fanfare'
  | 'game_over'
  | 'gameover_toll';

export type SpeakerId =
  | 'kaelen'
  | 'lyra'
  | 'vulkan'
  | 'maren'
  | 'vex'
  | 'solis'
  | 'narrator';

export interface SfxPlayOptions {
  /** Scalar volume multiplier (default 1.0, clamped 0..2). */
  volume?: number;
  /** Frequency multiplier (default 1.0, clamped 0.25..4). */
  pitch?: number;
  /** Stereo pan from -1 (left) to +1 (right), default 0. */
  pan?: number;
  /** Additional pitch offset in cents, default 0. */
  detuneCents?: number;
  /** Alias for `pitch` — frequency multiplier (default 1.0, clamped 0.25..4). */
  pitchScale?: number;
  /** Alias for `volume` — scalar volume multiplier (default 1.0, clamped 0..2). */
  volumeScale?: number;
}

interface NoiseBufferSet {
  white: AudioBuffer;
  pink: AudioBuffer;
  metallic: AudioBuffer;
}

const noiseCache = new WeakMap<BaseAudioContext, NoiseBufferSet>();

/** Safely disconnect an array of AudioNodes without throwing. */
function disconnectAll(nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length; i++) {
    try {
      nodes[i].disconnect();
    } catch {
      // Node may already be disconnected or context closed.
    }
  }
}

/** Clamp a numeric value to [min, max]. */
function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Apply slight organic micro-pitch randomization around a base frequency. */
function jitterFreq(base: number, variancePct = 0.035, pitchMult = 1): number {
  const randomFactor = 1 + (Math.random() * 2 - 1) * variancePct;
  return Math.max(20, base * pitchMult * randomFactor);
}

/** Build or retrieve cached white, pink, and metallic noise buffers per AudioContext. */
function getNoiseBuffers(ctx: BaseAudioContext): NoiseBufferSet {
  const existing = noiseCache.get(ctx);
  if (existing) return existing;

  const sampleRate = ctx.sampleRate || 44100;
  const whiteLen = Math.floor(sampleRate * 2.0);
  const pinkLen = Math.floor(sampleRate * 2.0);
  const metalLen = Math.floor(sampleRate * 1.0);

  const white = ctx.createBuffer(1, whiteLen, sampleRate);
  const whiteData = white.getChannelData(0);
  for (let i = 0; i < whiteLen; i++) {
    whiteData[i] = Math.random() * 2 - 1;
  }

  // Paul Kellet refined pink noise filter for warm air/stone/forge textures
  const pink = ctx.createBuffer(1, pinkLen, sampleRate);
  const pinkData = pink.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < pinkLen; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }

  // High-frequency metallic grain noise for steel scrapes, clock sparks & shatters
  const metallic = ctx.createBuffer(1, metalLen, sampleRate);
  const metalData = metallic.getChannelData(0);
  let prev = 0;
  for (let i = 0; i < metalLen; i++) {
    const raw = Math.random() * 2 - 1;
    const diff = raw - prev * 0.85;
    prev = raw;
    // Sparse crystalline crackle modulation
    const gate = (i % 19 < 7) ? 1.0 : 0.35;
    metalData[i] = clamp(diff * gate * 0.7, -1, 1);
  }

  const set: NoiseBufferSet = { white, pink, metallic };
  noiseCache.set(ctx, set);
  return set;
}

interface ToneSpec {
  type: OscillatorType;
  freqStart: number;
  freqEnd?: number;
  startOffset?: number;
  attack?: number;
  duration: number;
  gain: number;
  detuneCents?: number;
  filterType?: BiquadFilterType;
  filterFreqStart?: number;
  filterFreqEnd?: number;
  filterQ?: number;
  reverseEnvelope?: boolean;
}

/** Synthesize a single oscillator voice with envelope, optional pitch/filter sweep, and auto-cleanup. */
function playTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  now: number,
  spec: ToneSpec,
): void {
  const start = now + (spec.startOffset ?? 0);
  const dur = Math.max(0.01, spec.duration);
  const attack = Math.min(spec.attack ?? 0.004, dur * 0.5);
  const peak = Math.max(0.0001, spec.gain);

  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  const cleanup: AudioNode[] = [osc, env];

  osc.type = spec.type;
  osc.frequency.setValueAtTime(Math.max(20, spec.freqStart), start);
  if (spec.freqEnd !== undefined && spec.freqEnd !== spec.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.freqEnd), start + dur);
  }
  if (spec.detuneCents) {
    osc.detune.setValueAtTime(spec.detuneCents, start);
  }

  if (spec.reverseEnvelope) {
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(peak, start + Math.max(0.01, dur - 0.015));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  } else {
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  }

  if (spec.filterType && spec.filterFreqStart !== undefined) {
    const filter = ctx.createBiquadFilter();
    filter.type = spec.filterType;
    filter.Q.setValueAtTime(spec.filterQ ?? 1, start);
    filter.frequency.setValueAtTime(Math.max(25, spec.filterFreqStart), start);
    if (spec.filterFreqEnd !== undefined && spec.filterFreqEnd !== spec.filterFreqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, spec.filterFreqEnd), start + dur);
    }
    osc.connect(filter);
    filter.connect(env);
    cleanup.push(filter);
  } else {
    osc.connect(env);
  }

  env.connect(dest);

  osc.onended = () => disconnectAll(cleanup);
  osc.start(start);
  osc.stop(start + dur + 0.025);
}

interface FmBellSpec {
  carrierFreq: number;
  carrierFreqEnd?: number;
  modRatio: number;
  modIndexStart: number;
  modIndexEnd?: number;
  startOffset?: number;
  attack?: number;
  duration: number;
  gain: number;
  carrierType?: OscillatorType;
  modType?: OscillatorType;
  detuneCents?: number;
}

/** Synthesize an FM metallic bell, anvil, parry clang, or crystalline chime with auto-cleanup. */
function playFM(
  ctx: BaseAudioContext,
  dest: AudioNode,
  now: number,
  spec: FmBellSpec,
): void {
  const start = now + (spec.startOffset ?? 0);
  const dur = Math.max(0.015, spec.duration);
  const attack = Math.min(spec.attack ?? 0.003, dur * 0.4);
  const peak = Math.max(0.0001, spec.gain);

  const carrier = ctx.createOscillator();
  const modulator = ctx.createOscillator();
  const modGain = ctx.createGain();
  const outGain = ctx.createGain();
  const cleanup: AudioNode[] = [carrier, modulator, modGain, outGain];

  carrier.type = spec.carrierType ?? 'sine';
  modulator.type = spec.modType ?? 'sine';

  const cStart = Math.max(20, spec.carrierFreq);
  const mStart = Math.max(20, cStart * spec.modRatio);

  carrier.frequency.setValueAtTime(cStart, start);
  modulator.frequency.setValueAtTime(mStart, start);

  if (spec.carrierFreqEnd !== undefined && spec.carrierFreqEnd !== spec.carrierFreq) {
    const cEnd = Math.max(20, spec.carrierFreqEnd);
    carrier.frequency.exponentialRampToValueAtTime(cEnd, start + dur);
    modulator.frequency.exponentialRampToValueAtTime(Math.max(20, cEnd * spec.modRatio), start + dur);
  }

  if (spec.detuneCents) {
    carrier.detune.setValueAtTime(spec.detuneCents, start);
  }

  const modPeak = Math.max(1, spec.modIndexStart * cStart);
  const modTail = Math.max(0.5, (spec.modIndexEnd ?? spec.modIndexStart * 0.08) * cStart);
  modGain.gain.setValueAtTime(modPeak, start);
  modGain.gain.exponentialRampToValueAtTime(modTail, start + dur * 0.85);

  outGain.gain.setValueAtTime(0.0001, start);
  outGain.gain.linearRampToValueAtTime(peak, start + attack);
  outGain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

  modulator.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(outGain);
  outGain.connect(dest);

  carrier.onended = () => disconnectAll(cleanup);
  modulator.start(start);
  carrier.start(start);
  modulator.stop(start + dur + 0.03);
  carrier.stop(start + dur + 0.03);
}

interface NoiseSpec {
  kind: 'white' | 'pink' | 'metallic';
  startOffset?: number;
  attack?: number;
  duration: number;
  gain: number;
  filterType: BiquadFilterType;
  freqStart: number;
  freqEnd?: number;
  q?: number;
  reverseEnvelope?: boolean;
  playbackRate?: number;
}

/** Synthesize a filtered noise burst (slashes, whooshes, steam, impacts, stone gates) with auto-cleanup. */
function playNoise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  now: number,
  spec: NoiseSpec,
): void {
  const buffers = getNoiseBuffers(ctx);
  const buffer = buffers[spec.kind];
  const start = now + (spec.startOffset ?? 0);
  const dur = Math.max(0.01, spec.duration);
  const attack = Math.min(spec.attack ?? 0.005, dur * 0.5);
  const peak = Math.max(0.0001, spec.gain);

  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();
  const cleanup: AudioNode[] = [src, filter, env];

  src.buffer = buffer;
  src.loop = true;
  if (spec.playbackRate) {
    src.playbackRate.setValueAtTime(clamp(spec.playbackRate, 0.25, 4), start);
  }

  filter.type = spec.filterType;
  filter.Q.setValueAtTime(spec.q ?? 1.0, start);
  filter.frequency.setValueAtTime(Math.max(30, spec.freqStart), start);
  if (spec.freqEnd !== undefined && spec.freqEnd !== spec.freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, spec.freqEnd), start + dur);
  }

  if (spec.reverseEnvelope) {
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(peak, start + Math.max(0.01, dur - 0.018));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  } else {
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  }

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);

  src.onended = () => disconnectAll(cleanup);
  const randomOffset = Math.random() * Math.max(0.01, buffer.duration - 0.15);
  src.start(start, randomOffset);
  src.stop(start + dur + 0.025);
}

/**
 * Create an optional per-SFX gain + stereo panner wrapper so volume/pan options
 * work seamlessly without leaking nodes.
 */
function createVoiceBus(
  ctx: BaseAudioContext,
  dest: AudioNode,
  now: number,
  maxDurSec: number,
  opts?: SfxPlayOptions,
): AudioNode {
  const vol = clamp(opts?.volume ?? opts?.volumeScale ?? 1, 0, 2);
  const pan = clamp(opts?.pan ?? 0, -1, 1);

  if (Math.abs(vol - 1) < 0.001 && Math.abs(pan) < 0.001) {
    return dest;
  }

  const busGain = ctx.createGain();
  busGain.gain.setValueAtTime(vol, now);
  const nodes: AudioNode[] = [busGain];

  if (Math.abs(pan) >= 0.001 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, now);
    busGain.connect(panner);
    panner.connect(dest);
    nodes.push(panner);
  } else {
    busGain.connect(dest);
  }

  // Schedule lightweight silent sentinel disconnect after voice completes
  const sentinel = ctx.createBufferSource();
  sentinel.buffer = getNoiseBuffers(ctx).white;
  const zeroGain = ctx.createGain();
  zeroGain.gain.setValueAtTime(0, now);
  sentinel.connect(zeroGain);
  zeroGain.connect(busGain);
  nodes.push(sentinel, zeroGain);
  sentinel.onended = () => disconnectAll(nodes);
  sentinel.start(now + maxDurSec + 0.08);
  sentinel.stop(now + maxDurSec + 0.09);

  return busGain;
}

// Alternating tick-tock state for organic clock escapement sounds
let stasisTickParity = false;
let footstepParity = false;

/**
 * Play one of the 40 handcrafted procedural SFX into `dest`.
 */
export function playSoundEffect(
  ctx: BaseAudioContext,
  dest: AudioNode,
  id: SfxId,
  opts?: SfxPlayOptions,
): void {
  const now = ctx.currentTime;
  const p = clamp(opts?.pitch ?? opts?.pitchScale ?? 1, 0.25, 4);
  const detune = opts?.detuneCents ?? 0;

  // Estimate tail length for optional voice bus cleanup
  const tailMap: Partial<Record<SfxId, number>> = {
    boss_roar: 1.35,
    boss_defeat: 2.1,
    boss_phase: 1.4,
    boss_laser: 1.0,
    gate_open: 0.95,
    anvil_forge: 0.9,
    forge_hammer: 0.9,
    shrine_chime: 1.3,
    pickup_relic: 1.25,
    relic_pickup: 1.25,
    timeline_jump: 1.2,
    achievement_unlock: 1.3,
    chapter_clear: 1.85,
    victory_fanfare: 1.85,
    game_over: 1.9,
    gameover_toll: 1.9,
    stasis_cast: 0.95,
    stasis_shatter: 0.85,
    parry_clang: 0.85,
    parry_perfect: 1.05,
    parry_reflect: 0.95,
    projectile_deflect: 0.95,
    overdrive_activate: 1.25,
    chrono_dodge: 0.72,
  };
  const out = createVoiceBus(ctx, dest, now, tailMap[id] ?? 0.65, opts);

  switch (id) {
    // =========================================================================
    // COMBAT (9)
    // =========================================================================
    case 'slash_1': {
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.14,
        attack: 0.008,
        gain: 0.42,
        filterType: 'bandpass',
        freqStart: jitterFreq(1750, 0.06, p),
        freqEnd: jitterFreq(430, 0.06, p),
        q: 1.6,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: jitterFreq(980, 0.05, p),
        freqEnd: jitterFreq(310, 0.05, p),
        duration: 0.11,
        gain: 0.16,
        detuneCents: detune,
      });
      break;
    }

    case 'slash_2': {
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.15,
        attack: 0.006,
        gain: 0.44,
        filterType: 'bandpass',
        freqStart: jitterFreq(2150, 0.06, p),
        freqEnd: jitterFreq(520, 0.06, p),
        q: 1.9,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1180, 0.05, p),
        carrierFreqEnd: jitterFreq(540, 0.05, p),
        modRatio: 2.2,
        modIndexStart: 1.2,
        duration: 0.13,
        gain: 0.14,
        detuneCents: detune,
      });
      break;
    }

    case 'slash_3': {
      // Heavy blazing double-crescent finisher
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.24,
        attack: 0.008,
        gain: 0.52,
        filterType: 'bandpass',
        freqStart: jitterFreq(2500, 0.05, p),
        freqEnd: jitterFreq(280, 0.05, p),
        q: 1.4,
      });
      playNoise(ctx, out, now, {
        kind: 'metallic',
        startOffset: 0.02,
        duration: 0.18,
        gain: 0.24,
        filterType: 'highpass',
        freqStart: 2200 * p,
        freqEnd: 4600 * p,
      });
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: jitterFreq(440, 0.04, p),
        freqEnd: jitterFreq(110, 0.04, p),
        duration: 0.2,
        gain: 0.2,
        filterType: 'lowpass',
        filterFreqStart: 1400,
        filterFreqEnd: 260,
        detuneCents: detune,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1480, 0.04, p),
        carrierFreqEnd: jitterFreq(880, 0.04, p),
        modRatio: 2.756,
        modIndexStart: 2.0,
        duration: 0.24,
        gain: 0.16,
      });
      break;
    }

    case 'hit_enemy': {
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(165, 0.06, p),
        freqEnd: jitterFreq(52, 0.05, p),
        duration: 0.13,
        attack: 0.002,
        gain: 0.45,
        detuneCents: detune,
      });
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.09,
        attack: 0.002,
        gain: 0.3,
        filterType: 'bandpass',
        freqStart: jitterFreq(1100, 0.08, p),
        freqEnd: jitterFreq(380, 0.08, p),
        q: 1.4,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(560, 0.07, p),
        modRatio: 2.41,
        modIndexStart: 1.8,
        duration: 0.08,
        gain: 0.14,
      });
      break;
    }

    case 'hit_crit': {
      // Heavy sub drop + golden FM bell flash + sharp crackle
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(220, 0.04, p),
        freqEnd: jitterFreq(44, 0.04, p),
        duration: 0.22,
        attack: 0.002,
        gain: 0.56,
      });
      playNoise(ctx, out, now, {
        kind: 'metallic',
        duration: 0.14,
        attack: 0.002,
        gain: 0.34,
        filterType: 'bandpass',
        freqStart: 2400 * p,
        freqEnd: 780 * p,
        q: 1.8,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(880, 0.03, p),
        modRatio: 2.41,
        modIndexStart: 3.2,
        duration: 0.34,
        gain: 0.28,
        detuneCents: detune,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        startOffset: 0.03,
        freqStart: jitterFreq(1174.66, 0.02, p), // D6
        freqEnd: jitterFreq(1760, 0.02, p), // A6
        duration: 0.22,
        gain: 0.18,
      });
      break;
    }

    case 'hit_player': {
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: jitterFreq(135, 0.05, p),
        freqEnd: jitterFreq(38, 0.05, p),
        duration: 0.24,
        attack: 0.003,
        gain: 0.42,
        filterType: 'lowpass',
        filterFreqStart: 620,
        filterFreqEnd: 120,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.2,
        attack: 0.003,
        gain: 0.38,
        filterType: 'lowpass',
        freqStart: 580,
        freqEnd: 140,
      });
      // Brief dissonant warning sting
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 233.08 * p, // Bb3
        freqEnd: 220 * p,      // A3
        duration: 0.16,
        gain: 0.18,
      });
      break;
    }

    case 'enemy_death': {
      // Unwinding clockwork spring + tumbling brass gears + steam puff
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: jitterFreq(480, 0.05, p),
        freqEnd: jitterFreq(78, 0.05, p),
        duration: 0.34,
        gain: 0.2,
        filterType: 'bandpass',
        filterFreqStart: 1200,
        filterFreqEnd: 220,
        filterQ: 2.4,
      });
      const gearFreqs = [1040, 820, 1380];
      for (let i = 0; i < gearFreqs.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: jitterFreq(gearFreqs[i], 0.08, p),
          modRatio: 2.756,
          modIndexStart: 2.4,
          startOffset: 0.04 + i * 0.065,
          duration: 0.18,
          gain: 0.16 - i * 0.025,
        });
      }
      playNoise(ctx, out, now, {
        kind: 'pink',
        startOffset: 0.05,
        duration: 0.36,
        attack: 0.02,
        gain: 0.26,
        filterType: 'highpass',
        freqStart: 1600,
        freqEnd: 4200,
      });
      break;
    }

    case 'parry_clang': {
      // Iconic steel-on-burnished-brass resonant parry ring
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.045,
        attack: 0.001,
        gain: 0.42,
        filterType: 'highpass',
        freqStart: 2600,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(622.25, 0.02, p),
        modRatio: 2.756,
        modIndexStart: 4.5,
        modIndexEnd: 0.3,
        duration: 0.62,
        gain: 0.36,
        detuneCents: detune,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1318.5, 0.02, p),
        modRatio: 1.414,
        modIndexStart: 3.0,
        modIndexEnd: 0.2,
        startOffset: 0.005,
        duration: 0.72,
        gain: 0.24,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(2637, 0.015, p),
        duration: 0.55,
        attack: 0.004,
        gain: 0.12,
      });
      break;
    }

    case 'parry_reflect': {
      // Parry clang fused with radiant counter-bolt surge
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(698.46, 0.02, p),
        modRatio: 2.756,
        modIndexStart: 4.2,
        duration: 0.5,
        gain: 0.32,
      });
      playTone(ctx, out, now, {
        type: 'sawtooth',
        startOffset: 0.02,
        freqStart: 392 * p,
        freqEnd: 1760 * p,
        duration: 0.26,
        gain: 0.22,
        filterType: 'bandpass',
        filterFreqStart: 600,
        filterFreqEnd: 3400,
        filterQ: 2.5,
      });
      const sparkle = [1174.66, 1479.98, 1760]; // D6, F#6, A6
      for (let i = 0; i < sparkle.length; i++) {
        playTone(ctx, out, now, {
          type: 'sine',
          startOffset: 0.04 + i * 0.045,
          freqStart: sparkle[i] * p,
          duration: 0.36,
          gain: 0.14,
        });
      }
      break;
    }

    // =========================================================================
    // TIME POWERS (7)
    // =========================================================================
    case 'stasis_cast': {
      // Deep time-stop sub-drop + golden brass clockwork chord + crisp escapement lock
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 150 * p,
        freqEnd: 34 * p,
        duration: 0.62,
        attack: 0.005,
        gain: 0.55,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.35,
        gain: 0.26,
        filterType: 'lowpass',
        freqStart: 3200,
        freqEnd: 240,
        q: 3.0,
      });
      // Resonant D-A-E brass bell stasis ring
      const stasisChord = [293.66, 440, 659.25];
      for (let i = 0; i < stasisChord.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: stasisChord[i] * p,
          carrierFreqEnd: stasisChord[i] * p * 0.94,
          modRatio: 2.0,
          modIndexStart: 1.8,
          startOffset: 0.02 + i * 0.02,
          duration: 0.78,
          gain: 0.16,
          detuneCents: (i - 1) * 6 + detune,
        });
      }
      // Sharp lock tick
      playNoise(ctx, out, now, {
        kind: 'white',
        startOffset: 0.01,
        duration: 0.022,
        attack: 0.001,
        gain: 0.35,
        filterType: 'bandpass',
        freqStart: 2500,
        q: 6.0,
      });
      break;
    }

    case 'stasis_tick': {
      stasisTickParity = !stasisTickParity;
      const center = stasisTickParity ? 2450 : 1920;
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.026,
        attack: 0.001,
        gain: 0.26,
        filterType: 'bandpass',
        freqStart: jitterFreq(center, 0.025, p),
        q: 7.5,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(stasisTickParity ? 980 : 780, 0.02, p),
        freqEnd: jitterFreq(stasisTickParity ? 520 : 420, 0.02, p),
        duration: 0.032,
        attack: 0.001,
        gain: 0.14,
      });
      break;
    }

    case 'stasis_shatter': {
      // Explosive crystalline amber break!
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 190 * p,
        freqEnd: 36 * p,
        duration: 0.32,
        attack: 0.002,
        gain: 0.52,
      });
      playNoise(ctx, out, now, {
        kind: 'metallic',
        duration: 0.28,
        attack: 0.002,
        gain: 0.42,
        filterType: 'highpass',
        freqStart: 1900,
        freqEnd: 4400,
      });
      const shards = [1760, 2349.32, 2793.83, 3520, 4186];
      for (let i = 0; i < shards.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: jitterFreq(shards[i], 0.04, p),
          modRatio: 2.756,
          modIndexStart: 2.6,
          startOffset: i * 0.028,
          duration: 0.38 - i * 0.03,
          gain: 0.14,
        });
      }
      break;
    }

    case 'rewind_anchor': {
      // Verdigris harmonic anchor drop + brass ratchet lock
      playFM(ctx, out, now, {
        carrierFreq: 587.33 * p, // D5
        modRatio: 1.5,
        modIndexStart: 1.1,
        duration: 0.34,
        gain: 0.22,
      });
      playFM(ctx, out, now, {
        carrierFreq: 880 * p, // A5
        modRatio: 1.5,
        modIndexStart: 0.9,
        startOffset: 0.06,
        duration: 0.42,
        gain: 0.2,
      });
      playNoise(ctx, out, now, {
        kind: 'white',
        startOffset: 0.015,
        duration: 0.02,
        attack: 0.001,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 2200,
        q: 5.5,
      });
      break;
    }

    case 'rewind_trigger': {
      // Dramatic reverse-envelope whoosh + accelerating reverse clockwork ticks
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.44,
        gain: 0.42,
        filterType: 'bandpass',
        freqStart: 260,
        freqEnd: 3800,
        q: 2.2,
        reverseEnvelope: true,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 293.66 * p,
        freqEnd: 1174.66 * p,
        duration: 0.42,
        gain: 0.26,
        reverseEnvelope: true,
      });
      const tickOffsets = [0.04, 0.13, 0.2, 0.26, 0.31];
      for (let i = 0; i < tickOffsets.length; i++) {
        playNoise(ctx, out, now, {
          kind: 'white',
          startOffset: tickOffsets[i],
          duration: 0.018,
          attack: 0.001,
          gain: 0.16 + i * 0.035,
          filterType: 'bandpass',
          freqStart: 1400 + i * 420,
          q: 6,
        });
      }
      playFM(ctx, out, now, {
        carrierFreq: 880 * p,
        carrierFreqEnd: 1174.66 * p,
        modRatio: 2.0,
        modIndexStart: 1.4,
        startOffset: 0.28,
        duration: 0.28,
        gain: 0.2,
      });
      break;
    }

    case 'echo_spawn': {
      // Shimmering verdigris ghost-copy triad
      const echoNotes = [587.33, 698.46, 880]; // D5, F5, A5
      for (let i = 0; i < echoNotes.length; i++) {
        playTone(ctx, out, now, {
          type: 'triangle',
          startOffset: i * 0.03,
          freqStart: echoNotes[i] * p,
          duration: 0.46,
          attack: 0.04,
          gain: 0.15,
          detuneCents: (i - 1) * 9 + detune,
        });
      }
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.34,
        attack: 0.05,
        gain: 0.18,
        filterType: 'bandpass',
        freqStart: 900,
        freqEnd: 2400,
        q: 2.0,
      });
      break;
    }

    case 'dash_whoosh': {
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.18,
        attack: 0.012,
        gain: 0.42,
        filterType: 'bandpass',
        freqStart: jitterFreq(460, 0.06, p),
        freqEnd: jitterFreq(2100, 0.06, p),
        q: 1.3,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(340, 0.05, p),
        freqEnd: jitterFreq(120, 0.05, p),
        duration: 0.12,
        gain: 0.16,
      });
      break;
    }

    case 'chrono_dodge': {
      // Silky time-slip verdigris phase whoosh + ascending glass-brass chime + escapement tick
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.28,
        attack: 0.012,
        gain: 0.36,
        filterType: 'bandpass',
        freqStart: jitterFreq(520, 0.05, p),
        freqEnd: jitterFreq(3200, 0.05, p),
        q: 2.1,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(783.99, 0.02, p), // G5
        carrierFreqEnd: jitterFreq(1174.66, 0.02, p), // D6
        modRatio: 2.0,
        modIndexStart: 1.8,
        modIndexEnd: 0.2,
        duration: 0.38,
        gain: 0.24,
        detuneCents: detune,
      });
      const shimmer = [1174.66, 1567.98]; // D6 -> G6
      for (let i = 0; i < shimmer.length; i++) {
        playTone(ctx, out, now, {
          type: 'sine',
          startOffset: 0.03 + i * 0.05,
          freqStart: shimmer[i] * p,
          duration: 0.34,
          attack: 0.008,
          gain: 0.14,
          detuneCents: detune + i * 7,
        });
      }
      playNoise(ctx, out, now, {
        kind: 'white',
        startOffset: 0.015,
        duration: 0.02,
        attack: 0.001,
        gain: 0.22,
        filterType: 'bandpass',
        freqStart: 2800 * p,
        q: 5.5,
      });
      break;
    }

    // =========================================================================
    // BOSS & HAZARDS (7)
    // =========================================================================
    case 'boss_roar': {
      // Colossal foundry-automaton bronze horn + sub rumble + steam roar
      const base = 73.42 * p; // D2
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: base,
        freqEnd: base * 0.88,
        duration: 1.15,
        attack: 0.06,
        gain: 0.32,
        filterType: 'lowpass',
        filterFreqStart: 240,
        filterFreqEnd: 920,
        filterQ: 2.5,
      });
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: base * 1.498, // A2 fifth
        freqEnd: base * 1.33,
        duration: 1.1,
        attack: 0.08,
        gain: 0.22,
        detuneCents: 11,
        filterType: 'lowpass',
        filterFreqStart: 320,
        filterFreqEnd: 780,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: base * 0.5,
        freqEnd: base * 0.44,
        duration: 1.2,
        attack: 0.04,
        gain: 0.38,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        startOffset: 0.04,
        duration: 1.05,
        attack: 0.09,
        gain: 0.3,
        filterType: 'bandpass',
        freqStart: 420,
        freqEnd: 1200,
        q: 1.2,
      });
      break;
    }

    case 'boss_phase': {
      // Anvil strike + ominous rising brass swell + clock chime cascade
      playFM(ctx, out, now, {
        carrierFreq: 440 * p,
        modRatio: 2.756,
        modIndexStart: 5.0,
        duration: 0.85,
        gain: 0.34,
      });
      playTone(ctx, out, now, {
        type: 'sawtooth',
        startOffset: 0.08,
        freqStart: 110 * p,
        freqEnd: 164.81 * p,
        duration: 0.95,
        attack: 0.14,
        gain: 0.26,
        filterType: 'lowpass',
        filterFreqStart: 350,
        filterFreqEnd: 1600,
        filterQ: 2.0,
      });
      const cascade = [880, 1046.5, 1318.5, 1661.22]; // A5, C6, E6, G#6 (Harmonic minor tension!)
      for (let i = 0; i < cascade.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: cascade[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.6,
          startOffset: 0.14 + i * 0.09,
          duration: 0.45,
          gain: 0.16,
        });
      }
      break;
    }

    case 'boss_telegraph': {
      // Crisp urgent dual-tone brass warning alert
      playFM(ctx, out, now, {
        carrierFreq: 880 * p,
        modRatio: 2.0,
        modIndexStart: 1.8,
        duration: 0.16,
        gain: 0.24,
      });
      playFM(ctx, out, now, {
        carrierFreq: 1318.5 * p,
        modRatio: 2.0,
        modIndexStart: 2.2,
        startOffset: 0.09,
        duration: 0.24,
        gain: 0.28,
      });
      break;
    }

    case 'boss_laser': {
      // Searing solar beam discharge
      playFM(ctx, out, now, {
        carrierFreq: 185 * p,
        carrierFreqEnd: 145 * p,
        modRatio: 3.0,
        modIndexStart: 5.5,
        modIndexEnd: 2.0,
        duration: 0.85,
        attack: 0.02,
        gain: 0.3,
        carrierType: 'sawtooth',
      });
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.85,
        attack: 0.02,
        gain: 0.28,
        filterType: 'bandpass',
        freqStart: 700,
        freqEnd: 2900,
        q: 2.6,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 92 * p,
        freqEnd: 65 * p,
        duration: 0.85,
        gain: 0.35,
      });
      break;
    }

    case 'boss_slam': {
      // Earth-shaking shockwave impact
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 118 * p,
        freqEnd: 26 * p,
        duration: 0.48,
        attack: 0.003,
        gain: 0.65,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.46,
        attack: 0.004,
        gain: 0.48,
        filterType: 'lowpass',
        freqStart: 950,
        freqEnd: 120,
      });
      playFM(ctx, out, now, {
        carrierFreq: 210 * p,
        carrierFreqEnd: 95 * p,
        modRatio: 2.756,
        modIndexStart: 3.8,
        duration: 0.36,
        gain: 0.24,
      });
      break;
    }

    case 'boss_defeat': {
      // Deep ceremonial gong + unwinding colossus + radiant golden chord
      playFM(ctx, out, now, {
        carrierFreq: 110 * p,
        modRatio: 2.756,
        modIndexStart: 5.5,
        modIndexEnd: 0.4,
        duration: 1.85,
        attack: 0.006,
        gain: 0.42,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.9,
        attack: 0.01,
        gain: 0.34,
        filterType: 'lowpass',
        freqStart: 1400,
        freqEnd: 160,
      });
      const victoryBell = [587.33, 739.99, 880, 1174.66]; // D5, F#5, A5, D6
      for (let i = 0; i < victoryBell.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: victoryBell[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.5,
          startOffset: 0.25 + i * 0.11,
          duration: 1.15,
          gain: 0.16,
        });
      }
      break;
    }

    case 'projectile_fire': {
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: jitterFreq(960, 0.06, p),
        freqEnd: jitterFreq(270, 0.06, p),
        duration: 0.13,
        attack: 0.002,
        gain: 0.24,
        detuneCents: detune,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.11,
        attack: 0.003,
        gain: 0.2,
        filterType: 'bandpass',
        freqStart: jitterFreq(1800, 0.06, p),
        freqEnd: jitterFreq(620, 0.06, p),
        q: 1.8,
      });
      break;
    }

    // =========================================================================
    // WORLD & PUZZLES (9)
    // =========================================================================
    case 'plate_press': {
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 145 * p,
        freqEnd: 58 * p,
        duration: 0.16,
        attack: 0.003,
        gain: 0.36,
      });
      playFM(ctx, out, now, {
        carrierFreq: 1320 * p,
        modRatio: 2.4,
        modIndexStart: 2.0,
        startOffset: 0.03,
        duration: 0.09,
        gain: 0.16,
      });
      break;
    }

    case 'gear_lock': {
      // Three crisp ratchet teeth + heavy bronze lock resonance
      for (let i = 0; i < 3; i++) {
        playNoise(ctx, out, now, {
          kind: 'white',
          startOffset: i * 0.048,
          duration: 0.022,
          attack: 0.001,
          gain: 0.22,
          filterType: 'bandpass',
          freqStart: 1700 + i * 260,
          q: 5.0,
        });
      }
      playFM(ctx, out, now, {
        carrierFreq: 330 * p,
        modRatio: 2.756,
        modIndexStart: 3.2,
        startOffset: 0.15,
        duration: 0.36,
        gain: 0.32,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        startOffset: 0.15,
        freqStart: 130 * p,
        freqEnd: 65 * p,
        duration: 0.18,
        gain: 0.3,
      });
      break;
    }

    case 'gate_open': {
      // Heavy stone & chain slide + final thud
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.78,
        attack: 0.05,
        gain: 0.42,
        filterType: 'lowpass',
        freqStart: 210,
        freqEnd: 480,
        q: 1.5,
      });
      for (let i = 0; i < 5; i++) {
        playFM(ctx, out, now, {
          carrierFreq: jitterFreq(460 + i * 35, 0.08, p),
          modRatio: 2.9,
          modIndexStart: 2.5,
          startOffset: 0.08 + i * 0.12,
          duration: 0.09,
          gain: 0.1,
        });
      }
      playTone(ctx, out, now, {
        type: 'sine',
        startOffset: 0.7,
        freqStart: 110 * p,
        freqEnd: 42 * p,
        duration: 0.2,
        gain: 0.4,
      });
      break;
    }

    case 'shrine_chime': {
      // Sacred sun-clock bell arpeggio (D5, F#5, A5, E6)
      const shrineNotes = [587.33, 739.99, 880, 1318.51];
      for (let i = 0; i < shrineNotes.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: shrineNotes[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.2,
          modIndexEnd: 0.1,
          startOffset: i * 0.085,
          duration: 0.85,
          gain: 0.18,
        });
      }
      break;
    }

    case 'anvil_forge': {
      // Blacksmith hammer strike on hot burnished bronze + steam quench
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.028,
        attack: 0.001,
        gain: 0.42,
        filterType: 'highpass',
        freqStart: 2200,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1046.5, 0.02, p),
        modRatio: 2.756,
        modIndexStart: 4.2,
        modIndexEnd: 0.25,
        duration: 0.72,
        gain: 0.32,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1567.98, 0.02, p),
        modRatio: 1.414,
        modIndexStart: 2.4,
        startOffset: 0.006,
        duration: 0.62,
        gain: 0.2,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        startOffset: 0.12,
        duration: 0.42,
        attack: 0.03,
        gain: 0.2,
        filterType: 'highpass',
        freqStart: 2800,
        freqEnd: 5200,
      });
      break;
    }

    case 'pickup_shard': {
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(880, 0.03, p),
        duration: 0.14,
        attack: 0.003,
        gain: 0.22,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(1174.66, 0.03, p), // D6
        modRatio: 2.0,
        modIndexStart: 1.1,
        startOffset: 0.055,
        duration: 0.28,
        gain: 0.22,
      });
      break;
    }

    case 'pickup_relic': {
      // Wondrous 5-note golden celesta flourish
      const notes = [587.33, 739.99, 880, 987.77, 1174.66]; // D5 F#5 A5 B5 D6
      for (let i = 0; i < notes.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: notes[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.35,
          modIndexEnd: 0.15,
          startOffset: i * 0.075,
          duration: 0.65,
          gain: 0.18,
        });
      }
      playTone(ctx, out, now, {
        type: 'triangle',
        startOffset: 0.15,
        freqStart: 293.66 * p,
        duration: 0.85,
        attack: 0.08,
        gain: 0.15,
      });
      break;
    }

    case 'heal_chime': {
      // Warm restorative major-7th harp swell
      const healNotes = [293.66, 440, 554.37, 739.99]; // D4, A4, C#5, F#5
      for (let i = 0; i < healNotes.length; i++) {
        playTone(ctx, out, now, {
          type: 'sine',
          startOffset: i * 0.065,
          freqStart: healNotes[i] * p,
          duration: 0.55,
          attack: 0.03,
          gain: 0.16,
        });
      }
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.45,
        attack: 0.08,
        gain: 0.1,
        filterType: 'bandpass',
        freqStart: 1400,
        freqEnd: 2600,
        q: 1.5,
      });
      break;
    }

    case 'footstep': {
      footstepParity = !footstepParity;
      const center = footstepParity ? 460 : 540;
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.055,
        attack: 0.003,
        gain: 0.16,
        filterType: 'bandpass',
        freqStart: jitterFreq(center, 0.12, p),
        freqEnd: jitterFreq(center * 0.65, 0.12, p),
        q: 1.5,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(115, 0.1, p),
        freqEnd: jitterFreq(58, 0.1, p),
        duration: 0.045,
        attack: 0.002,
        gain: 0.1,
      });
      break;
    }

    // =========================================================================
    // UI & STORY (8)
    // =========================================================================
    case 'ui_hover': {
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.018,
        attack: 0.001,
        gain: 0.1,
        filterType: 'bandpass',
        freqStart: jitterFreq(1950, 0.04, p),
        q: 6.0,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: jitterFreq(1320, 0.03, p),
        duration: 0.026,
        attack: 0.001,
        gain: 0.06,
      });
      break;
    }

    case 'ui_click': {
      // Watch-crown brass detent click
      playNoise(ctx, out, now, {
        kind: 'white',
        duration: 0.024,
        attack: 0.001,
        gain: 0.2,
        filterType: 'bandpass',
        freqStart: jitterFreq(2250, 0.04, p),
        q: 5.5,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: jitterFreq(740, 0.03, p),
        freqEnd: jitterFreq(440, 0.03, p),
        duration: 0.042,
        attack: 0.001,
        gain: 0.16,
      });
      break;
    }

    case 'ui_open': {
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.14,
        attack: 0.015,
        gain: 0.16,
        filterType: 'bandpass',
        freqStart: 700,
        freqEnd: 1850,
        q: 1.4,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 587.33 * p, // D5
        duration: 0.14,
        gain: 0.13,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        startOffset: 0.055,
        freqStart: 880 * p, // A5
        duration: 0.2,
        gain: 0.14,
      });
      break;
    }

    case 'ui_close': {
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 880 * p,
        duration: 0.1,
        gain: 0.12,
      });
      playTone(ctx, out, now, {
        type: 'sine',
        startOffset: 0.045,
        freqStart: 587.33 * p,
        duration: 0.14,
        gain: 0.12,
      });
      playNoise(ctx, out, now, {
        kind: 'pink',
        startOffset: 0.02,
        duration: 0.08,
        gain: 0.12,
        filterType: 'lowpass',
        freqStart: 1200,
        freqEnd: 400,
      });
      break;
    }

    case 'timeline_jump': {
      // Cosmic sundial resonance shift
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.55,
        attack: 0.06,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 380,
        freqEnd: 2800,
        q: 2.5,
      });
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 146.83 * p, // D3
        duration: 0.85,
        attack: 0.05,
        gain: 0.22,
      });
      const sundial = [587.33, 659.25, 880, 1174.66]; // D5 E5 A5 D6
      for (let i = 0; i < sundial.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: sundial[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.5,
          startOffset: 0.07 + i * 0.08,
          duration: 0.7,
          gain: 0.15,
        });
      }
      break;
    }

    case 'achievement_unlock': {
      const fanfare = [587.33, 739.99, 880, 1174.66, 1760]; // D5 F#5 A5 D6 A6
      for (let i = 0; i < fanfare.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: fanfare[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.4,
          modIndexEnd: 0.12,
          startOffset: i * 0.08,
          duration: 0.72,
          gain: i === fanfare.length - 1 ? 0.2 : 0.16,
        });
      }
      break;
    }

    case 'chapter_clear': {
      // Grand brass-and-bell resolution cadence
      const chord = [146.83, 220, 293.66]; // D3 A3 D4
      for (let i = 0; i < chord.length; i++) {
        playTone(ctx, out, now, {
          type: 'sawtooth',
          startOffset: 0.18,
          freqStart: chord[i] * p,
          duration: 1.4,
          attack: 0.12,
          gain: 0.12,
          filterType: 'lowpass',
          filterFreqStart: 600,
          filterFreqEnd: 1350,
        });
      }
      const melody = [440, 587.33, 739.99, 880, 1174.66]; // A4 D5 F#5 A5 D6
      const times = [0.0, 0.14, 0.28, 0.44, 0.62];
      for (let i = 0; i < melody.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: melody[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.6,
          startOffset: times[i],
          duration: i === melody.length - 1 ? 1.15 : 0.48,
          gain: 0.19,
        });
      }
      break;
    }

    case 'game_over': {
      // Solemn unwinding clockwork descent in D minor
      const descent = [293.66, 261.63, 233.08, 220]; // D4 C4 Bb3 A3
      const offsets = [0.0, 0.28, 0.6, 0.96];
      for (let i = 0; i < descent.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: descent[i] * p,
          modRatio: 2.0,
          modIndexStart: 1.4,
          startOffset: offsets[i],
          duration: i === descent.length - 1 ? 0.9 : 0.42,
          gain: 0.2,
        });
        playNoise(ctx, out, now, {
          kind: 'white',
          startOffset: offsets[i],
          duration: 0.02,
          attack: 0.001,
          gain: 0.14,
          filterType: 'bandpass',
          freqStart: 1800 - i * 240,
          q: 6.0,
        });
      }
      playTone(ctx, out, now, {
        type: 'sine',
        startOffset: 0.96,
        freqStart: 73.42 * p, // Low D2 toll
        duration: 0.95,
        attack: 0.03,
        gain: 0.28,
      });
      break;
    }

    // =========================================================================
    // ADDITIONAL COMPATIBILITY & SPECIAL SFX (src/types/audio.ts alignment)
    // =========================================================================
    case 'heavy_slash': {
      playSoundEffect(ctx, out, 'slash_3', { pitch: p * 0.86, detuneCents: detune });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 155 * p,
        freqEnd: 48 * p,
        duration: 0.22,
        attack: 0.004,
        gain: 0.34,
      });
      break;
    }

    case 'enemy_windup': {
      // Crisp rising mechanical wind-up glint warning
      playTone(ctx, out, now, {
        type: 'triangle',
        freqStart: 360 * p,
        freqEnd: 880 * p,
        duration: 0.19,
        attack: 0.015,
        gain: 0.16,
      });
      playFM(ctx, out, now, {
        carrierFreq: 1180 * p,
        modRatio: 2.0,
        modIndexStart: 1.4,
        startOffset: 0.1,
        duration: 0.14,
        gain: 0.14,
      });
      break;
    }

    case 'parry_perfect': {
      // Enhanced golden bell parry with dramatic harmonic ring & sub punch
      playSoundEffect(ctx, out, 'parry_clang', { pitch: p * 1.06, detuneCents: detune });
      playTone(ctx, out, now, {
        type: 'sine',
        freqStart: 200 * p,
        freqEnd: 46 * p,
        duration: 0.28,
        attack: 0.002,
        gain: 0.42,
      });
      playFM(ctx, out, now, {
        carrierFreq: 1760 * p,
        modRatio: 1.5,
        modIndexStart: 1.6,
        startOffset: 0.02,
        duration: 0.85,
        gain: 0.2,
      });
      break;
    }

    case 'projectile_deflect': {
      playSoundEffect(ctx, out, 'parry_reflect', { pitch: p, detuneCents: detune });
      break;
    }

    case 'dash': {
      playSoundEffect(ctx, out, 'dash_whoosh', { pitch: p, detuneCents: detune });
      break;
    }

    case 'echo_rewind': {
      playSoundEffect(ctx, out, 'rewind_trigger', { pitch: p, detuneCents: detune });
      break;
    }

    case 'echo_strike': {
      // Spectral verdigris ghost-blade hit
      playNoise(ctx, out, now, {
        kind: 'pink',
        duration: 0.14,
        attack: 0.004,
        gain: 0.28,
        filterType: 'bandpass',
        freqStart: 2400 * p,
        freqEnd: 780 * p,
        q: 2.4,
      });
      playFM(ctx, out, now, {
        carrierFreq: jitterFreq(880, 0.04, p),
        carrierFreqEnd: jitterFreq(587.33, 0.04, p),
        modRatio: 2.0,
        modIndexStart: 1.8,
        duration: 0.22,
        gain: 0.22,
      });
      break;
    }

    case 'overdrive_activate': {
      // Blazing solar-clockwork overdrive surge!
      playTone(ctx, out, now, {
        type: 'sawtooth',
        freqStart: 146.83 * p,
        freqEnd: 587.33 * p,
        duration: 0.65,
        attack: 0.04,
        gain: 0.28,
        filterType: 'lowpass',
        filterFreqStart: 320,
        filterFreqEnd: 3400,
        filterQ: 2.5,
      });
      const surge = [587.33, 880, 1174.66, 1760];
      for (let i = 0; i < surge.length; i++) {
        playFM(ctx, out, now, {
          carrierFreq: surge[i] * p,
          modRatio: 2.0,
          modIndexStart: 2.2,
          startOffset: 0.05 + i * 0.06,
          duration: 0.85,
          gain: 0.16,
        });
      }
      playNoise(ctx, out, now, {
        kind: 'metallic',
        duration: 0.45,
        attack: 0.03,
        gain: 0.22,
        filterType: 'highpass',
        freqStart: 2000,
      });
      break;
    }

    case 'gear_turn': {
      playSoundEffect(ctx, out, 'gear_lock', { pitch: p * 1.12, detuneCents: detune });
      break;
    }

    case 'forge_hammer': {
      playSoundEffect(ctx, out, 'anvil_forge', { pitch: p, detuneCents: detune });
      break;
    }

    case 'shard_pickup': {
      playSoundEffect(ctx, out, 'pickup_shard', { pitch: p, detuneCents: detune });
      break;
    }

    case 'relic_pickup': {
      playSoundEffect(ctx, out, 'pickup_relic', { pitch: p, detuneCents: detune });
      break;
    }

    case 'dialogue_blip': {
      playDialogueBlip(ctx, out, 'narrator');
      break;
    }

    case 'victory_fanfare': {
      playSoundEffect(ctx, out, 'chapter_clear', { pitch: p, detuneCents: detune });
      break;
    }

    case 'gameover_toll': {
      playSoundEffect(ctx, out, 'game_over', { pitch: p, detuneCents: detune });
      break;
    }
  }
}

/**
 * Play a character-specific musical dialogue voice blip for typewriter text.
 * Accepts any SpeakerId (or unknown string, gracefully falling back to 'narrator').
 */
export function playDialogueBlip(
  ctx: BaseAudioContext,
  dest: AudioNode,
  speakerId: SpeakerId | string,
): void {
  const now = ctx.currentTime;
  const id = speakerId.toLowerCase();

  switch (id) {
    case 'kaelen': {
      // Warm determined chrono-smith baritone-tenor pluck
      const f = 215 + Math.random() * 60;
      playTone(ctx, dest, now, {
        type: 'triangle',
        freqStart: f,
        freqEnd: f * 1.04,
        duration: 0.068,
        attack: 0.004,
        gain: 0.17,
        filterType: 'lowpass',
        filterFreqStart: 1350,
      });
      playTone(ctx, dest, now, {
        type: 'sawtooth',
        freqStart: f,
        duration: 0.045,
        attack: 0.003,
        gain: 0.05,
        filterType: 'bandpass',
        filterFreqStart: 900,
        filterQ: 1.5,
      });
      break;
    }

    case 'lyra': {
      // Bright articulate scholar chime-voice
      const f = 430 + Math.random() * 115;
      playTone(ctx, dest, now, {
        type: 'sine',
        freqStart: f,
        freqEnd: f * 1.06,
        duration: 0.062,
        attack: 0.003,
        gain: 0.14,
      });
      playTone(ctx, dest, now, {
        type: 'triangle',
        freqStart: f * 2,
        duration: 0.036,
        attack: 0.002,
        gain: 0.045,
      });
      break;
    }

    case 'vulkan': {
      // Colossal bronze kiln-automaton FM bass rumble + steam tick
      const f = 92 + Math.random() * 32;
      playFM(ctx, dest, now, {
        carrierFreq: f,
        modRatio: 1.5,
        modIndexStart: 2.2,
        duration: 0.095,
        attack: 0.005,
        gain: 0.2,
        carrierType: 'sawtooth',
      });
      playNoise(ctx, dest, now, {
        kind: 'pink',
        duration: 0.035,
        attack: 0.003,
        gain: 0.07,
        filterType: 'bandpass',
        freqStart: 620,
        q: 2.5,
      });
      break;
    }

    case 'maren': {
      // Ethereal water-clock oracle glassy chorus chime
      const f = 350 + Math.random() * 95;
      playTone(ctx, dest, now, {
        type: 'sine',
        freqStart: f,
        freqEnd: f * 1.09,
        duration: 0.09,
        attack: 0.008,
        gain: 0.13,
      });
      playTone(ctx, dest, now, {
        type: 'sine',
        freqStart: f * 1.5,
        freqEnd: f * 1.54,
        duration: 0.085,
        attack: 0.008,
        gain: 0.055,
        detuneCents: 8,
      });
      break;
    }

    case 'vex': {
      // Crisp staccato pendulum-knight resonant edge
      const f = 265 + Math.random() * 68;
      playTone(ctx, dest, now, {
        type: 'sawtooth',
        freqStart: f,
        freqEnd: f * 0.94,
        duration: 0.052,
        attack: 0.002,
        gain: 0.14,
        filterType: 'bandpass',
        filterFreqStart: 1250,
        filterQ: 2.8,
      });
      break;
    }

    case 'solis': {
      // Majestic celestial sovereign layered fifth + octave resonance
      const f = 148 + Math.random() * 34;
      playFM(ctx, dest, now, {
        carrierFreq: f,
        modRatio: 2.0,
        modIndexStart: 1.3,
        duration: 0.115,
        attack: 0.006,
        gain: 0.17,
      });
      playTone(ctx, dest, now, {
        type: 'sine',
        freqStart: f * 1.5,
        duration: 0.11,
        attack: 0.006,
        gain: 0.09,
        detuneCents: 5,
      });
      playTone(ctx, dest, now, {
        type: 'triangle',
        freqStart: f * 2.0,
        duration: 0.09,
        attack: 0.006,
        gain: 0.06,
      });
      break;
    }

    case 'narrator':
    default: {
      // Warm parchment chronicle marimba/harp pluck
      const f = 172 + Math.random() * 38;
      playTone(ctx, dest, now, {
        type: 'sine',
        freqStart: f,
        duration: 0.072,
        attack: 0.004,
        gain: 0.14,
      });
      playTone(ctx, dest, now, {
        type: 'triangle',
        freqStart: f * 2,
        duration: 0.032,
        attack: 0.002,
        gain: 0.04,
        filterType: 'lowpass',
        filterFreqStart: 900,
      });
      break;
    }
  }
}
