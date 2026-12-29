/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Procedural Lookahead Web Audio Music Sequencer
 *
 * Composes 4-bar (64 sixteenth-note step) atmospheric clockwork-fantasy loops
 * in D Dorian, A Harmonic Minor, and D Major 9th with `ctx.currentTime`
 * lookahead precision, click-free A/B mood crossfades, and Chrono Stasis
 * tempo/articulation modulation.
 */

import type { ChapterId } from '../types/game';

export type MusicMood =
  | 'title'
  | 'explore'
  | 'combat'
  | 'boss'
  | 'victory'
  | 'silent';

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.13;
const STEPS_PER_CYCLE = 64; // 4 bars of 16th notes

// MIDI note -> frequency in Hz (A4 = 440Hz)
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Named MIDI pitch constants for readable musical composition
const N = {
  E1: 28, F1: 29, G1: 31, A1: 33, Bb1: 34, B1: 35,
  C2: 36, Cs2: 37, D2: 38, E2: 40, F2: 41, Fs2: 42, G2: 43, Gs2: 44, A2: 45, Bb2: 46, B2: 47,
  C3: 48, Cs3: 49, D3: 50, E3: 52, F3: 53, Fs3: 54, G3: 55, Gs3: 56, A3: 57, Bb3: 58, B3: 59,
  C4: 60, Cs4: 61, D4: 62, E4: 64, F4: 65, Fs4: 66, G4: 67, Gs4: 68, A4: 69, Bb4: 70, B4: 71,
  C5: 72, Cs5: 73, D5: 74, E5: 76, F5: 77, Fs5: 78, G5: 79, Gs5: 80, A5: 81, Bb5: 82, B5: 83,
  C6: 84, Cs6: 85, D6: 86, E6: 88, F6: 89, Fs6: 90, G6: 91, Gs6: 92, A6: 93,
} as const;

const MOOD_BPM: Record<Exclude<MusicMood, 'silent'>, number> = {
  title: 92,
  explore: 104,
  combat: 126,
  boss: 142,
  victory: 98,
};

interface BiomeMusicProfile {
  readonly transposeSemitones: number;
  readonly exploreBpmScale: number;
  readonly combatBpmScale: number;
  readonly padCutoffHz: number;
  readonly chimeAccent: boolean;
  readonly foundryAnvilAccent: boolean;
  readonly doubleClockTick: boolean;
}

const BIOME_MUSIC_PROFILES: Readonly<Record<ChapterId, BiomeMusicProfile>> = {
  1: {
    transposeSemitones: 0, // D Dorian — Sunless Foundry
    exploreBpmScale: 1.0,
    combatBpmScale: 1.0,
    padCutoffHz: 740,
    chimeAccent: false,
    foundryAnvilAccent: true,
    doubleClockTick: false,
  },
  2: {
    transposeSemitones: 2, // E Dorian — Verdigris Aqueducts
    exploreBpmScale: 0.96,
    combatBpmScale: 0.98,
    padCutoffHz: 940,
    chimeAccent: true,
    foundryAnvilAccent: false,
    doubleClockTick: false,
  },
  3: {
    transposeSemitones: -2, // C Dorian — Obsidian Spire
    exploreBpmScale: 1.05,
    combatBpmScale: 1.05,
    padCutoffHz: 680,
    chimeAccent: false,
    foundryAnvilAccent: false,
    doubleClockTick: true,
  },
  4: {
    transposeSemitones: 5, // G Dorian — Eclipse Observatory
    exploreBpmScale: 1.02,
    combatBpmScale: 1.04,
    padCutoffHz: 1060,
    chimeAccent: true,
    foundryAnvilAccent: false,
    doubleClockTick: true,
  },
  5: {
    transposeSemitones: -5, // A Minor / Zero Hour Sanctum
    exploreBpmScale: 1.08,
    combatBpmScale: 1.08,
    padCutoffHz: 1180,
    chimeAccent: true,
    foundryAnvilAccent: true,
    doubleClockTick: true,
  },
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function disconnectNodes(nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length; i++) {
    try {
      nodes[i].disconnect();
    } catch {
      // Already disconnected
    }
  }
}

export class MusicSequencer {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly noiseBuffer: AudioBuffer;

  private activeMood: MusicMood = 'silent';
  private activeTrackGain: GainNode | null = null;
  private retiringGains: Array<{ gain: GainNode; timer: ReturnType<typeof setTimeout> }> = [];

  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private timeWarp = 0; // 0..1 Chrono Stasis intensity
  private biome: ChapterId = 1;
  private bossPhase: 1 | 2 | 3 = 1;
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.destination = destination;
    this.noiseBuffer = this.createPercussionNoiseBuffer(ctx);
  }

  private createPercussionNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor((ctx.sampleRate || 44100) * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate || 44100);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public getMood(): MusicMood {
    return this.activeMood;
  }

  public setBiome(chapterId: ChapterId): void {
    this.biome = chapterId;
  }

  public getBiome(): ChapterId {
    return this.biome;
  }

  public setBossPhase(phase: 1 | 2 | 3): void {
    this.bossPhase = phase;
  }

  public getBossPhase(): 1 | 2 | 3 {
    return this.bossPhase;
  }

  public getEffectiveBpm(mood: Exclude<MusicMood, 'silent'> = this.activeMood === 'silent' ? 'explore' : this.activeMood): number {
    const profile = BIOME_MUSIC_PROFILES[this.biome];
    let bpm = MOOD_BPM[mood];
    if (mood === 'explore') {
      bpm *= profile.exploreBpmScale;
    } else if (mood === 'combat') {
      bpm *= profile.combatBpmScale;
    } else if (mood === 'boss') {
      const phaseMult = this.bossPhase === 3 ? 1.14 : this.bossPhase === 2 ? 1.08 : 1.0;
      bpm *= phaseMult;
    }
    const tempoScale = 1 - this.timeWarp * 0.42;
    return bpm * tempoScale;
  }

  /** Smoothly modulate tempo & transient softness during Chrono Stasis (0..1). */
  public setTimeWarp(intensity: number): void {
    this.timeWarp = clamp(intensity, 0, 1);
  }

  /**
   * Transition to a new musical mood with click-free A/B crossfading.
   * Passing `'silent'` smoothly fades out and halts the scheduler.
   */
  public setMood(mood: MusicMood, fadeSec = 0.65): void {
    if (this.disposed) return;
    if (mood === this.activeMood && (mood === 'silent' || this.schedulerTimer !== null)) {
      return;
    }

    const now = this.ctx.currentTime;
    const crossfade = clamp(fadeSec, 0.08, 2.5);

    // Fade out current track bus gracefully so reverb/bell tails bloom naturally
    if (this.activeTrackGain) {
      const oldGain = this.activeTrackGain;
      this.activeTrackGain = null;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + crossfade);
      } catch {
        // Ignore if context is closing
      }
      const cleanupTimer = setTimeout(() => {
        try {
          oldGain.disconnect();
        } catch {
          // Ignore
        }
        this.retiringGains = this.retiringGains.filter((entry) => entry.gain !== oldGain);
      }, Math.ceil((crossfade + 0.35) * 1000));
      this.retiringGains.push({ gain: oldGain, timer: cleanupTimer });
    }

    this.activeMood = mood;

    if (mood === 'silent') {
      this.stopScheduler();
      return;
    }

    // Create fresh track gain bus for the incoming mood
    const nextGain = this.ctx.createGain();
    nextGain.gain.setValueAtTime(0.0001, now);
    nextGain.gain.linearRampToValueAtTime(1.0, now + Math.min(crossfade * 0.8, 0.55));
    nextGain.connect(this.destination);
    this.activeTrackGain = nextGain;

    // Reset musical phrase to downbeat of bar 1 for crisp dramatic entrance
    this.currentStep = 0;
    this.nextStepTime = now + 0.04;

    if (this.schedulerTimer === null) {
      this.schedulerTimer = setInterval(() => this.tickScheduler(), LOOKAHEAD_MS);
    }
    // Kick off immediate first scheduling pass so downbeat plays without waiting 25ms
    this.tickScheduler();
  }

  /** Stop playback immediately or with a short fade. */
  public stop(fadeSec = 0.25): void {
    this.setMood('silent', fadeSec);
  }

  /** Permanently tear down timers and disconnect nodes. */
  public dispose(): void {
    this.disposed = true;
    this.stopScheduler();
    if (this.activeTrackGain) {
      try {
        this.activeTrackGain.disconnect();
      } catch {
        // Ignore
      }
      this.activeTrackGain = null;
    }
    for (const entry of this.retiringGains) {
      clearTimeout(entry.timer);
      try {
        entry.gain.disconnect();
      } catch {
        // Ignore
      }
    }
    this.retiringGains = [];
    this.activeMood = 'silent';
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private getStepDurationSec(mood: Exclude<MusicMood, 'silent'>): number {
    const effectiveBpm = this.getEffectiveBpm(mood);
    return 60 / effectiveBpm / 4; // 16th note duration
  }

  private tickScheduler(): void {
    if (this.disposed || this.activeMood === 'silent' || !this.activeTrackGain) {
      return;
    }
    // Pause advancing while AudioContext is suspended (e.g. before first user gesture or background tab)
    if (this.ctx.state !== 'running') {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const now = this.ctx.currentTime;
    // Guard against huge tab-switch catch-up bursts
    if (this.nextStepTime < now - 0.25) {
      this.nextStepTime = now + 0.03;
    }

    const mood = this.activeMood;
    const stepDur = this.getStepDurationSec(mood);

    while (this.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
      this.scheduleStep(mood, this.currentStep, this.nextStepTime, stepDur, this.activeTrackGain);
      this.nextStepTime += stepDur;
      this.currentStep = (this.currentStep + 1) % STEPS_PER_CYCLE;
    }
  }

  // ===========================================================================
  // MUSICAL ARRANGEMENTS (64-step / 4-bar phrases)
  // ===========================================================================

  private scheduleStep(
    mood: Exclude<MusicMood, 'silent'>,
    step: number,
    time: number,
    stepDur: number,
    out: AudioNode,
  ): void {
    switch (mood) {
      case 'title':
        this.scheduleTitle(step, time, stepDur, out);
        break;
      case 'explore':
        this.scheduleExplore(step, time, stepDur, out);
        break;
      case 'combat':
        this.scheduleCombat(step, time, stepDur, out);
        break;
      case 'boss':
        this.scheduleBoss(step, time, stepDur, out);
        break;
      case 'victory':
        this.scheduleVictory(step, time, stepDur, out);
        break;
    }
  }

  /**
   * TITLE (92 BPM, D Dorian):
   * Delicate clockwork celesta ticks + warm swelling brass fifths + subtle pendulum pulse.
   */
  private scheduleTitle(step: number, time: number, stepDur: number, out: AudioNode): void {
    const bar = Math.floor(step / 16);
    const local = step % 16;

    // Gentle pendulum escapement pulse on quarter notes
    if (local % 4 === 0) {
      this.playClockTick(time, local % 8 === 0 ? 0.11 : 0.075, local % 8 === 0, out);
    }

    // Warm swelling brass fifths on bar downbeats (Dm -> C -> G/B -> Asus4/A)
    if (local === 0) {
      const chords: number[][] = [
        [N.D2, N.A2, N.F3],
        [N.C2, N.G2, N.E3],
        [N.B1, N.G2, N.D3],
        [N.A1, N.E2, N.D3],
      ];
      this.playBrassPad(time, chords[bar].map(midiToHz), 0.13, stepDur * 15.5, 920, out);
    }

    // Delicate clockwork celesta motif (eighth-note filigree with rest breaths)
    const celesta: Array<number | null> = [
      // Bar 1 (Dm9)
      N.D5, null, N.A5, null, N.F5, null, N.E5, null, N.D5, null, N.E5, null, N.A5, null, null, null,
      // Bar 2 (C6)
      N.C5, null, N.G5, null, N.E5, null, N.D5, null, N.C5, null, N.D5, null, N.G5, null, null, null,
      // Bar 3 (G/B - Dorian bright B natural!)
      N.B4, null, N.G5, null, N.D5, null, N.E5, null, N.F5, null, N.E5, null, N.D5, null, null, null,
      // Bar 4 (Asus4 -> A7 resolution)
      N.A4, null, N.E5, null, N.D5, null, N.C5, null, N.E5, null, N.A5, null, N.G5, null, N.E5, null,
    ];
    const note = celesta[step];
    if (note !== null) {
      const vel = local === 0 ? 0.15 : 0.115;
      this.playCelesta(time, midiToHz(note), vel, stepDur * 3.8, out);
    }

    // Occasional high harmonic chime on bar 1 & 3 beat 3
    if ((bar === 0 || bar === 2) && local === 8) {
      this.playCelesta(time, midiToHz(bar === 0 ? N.A6 : N.D6), 0.055, stepDur * 5.0, out);
    }
  }

  /**
   * EXPLORE (104 BPM, D Dorian):
   * Rhythmic marimba/kalimba arpeggios + soft verdigris pad + gentle escapement tick.
   */
  private scheduleExplore(step: number, time: number, stepDur: number, out: AudioNode): void {
    const bar = Math.floor(step / 16);
    const local = step % 16;
    const profile = BIOME_MUSIC_PROFILES[this.biome];
    const tx = profile.transposeSemitones;

    // Gentle escapement tick on 8th notes (doubled subtle pendulum tick in Spire/Observatory/Sanctum)
    if (local % 2 === 0 || (profile.doubleClockTick && local % 4 === 3)) {
      const accent = local % 4 === 0;
      this.playClockTick(time, accent ? 0.095 : 0.048, accent, out);
    }

    // Biome-colored harmonic pad every bar
    if (local === 0) {
      const pads: number[][] = [
        [N.D3, N.F3, N.A3, N.E4], // Dm9
        [N.C3, N.E3, N.G3, N.A3], // C6
        [N.G2, N.B2, N.D3, N.A3], // Gadd9
        [N.A2, N.D3, N.E3, N.G3], // A7sus4
      ];
      this.playBrassPad(
        time,
        pads[bar].map((m) => midiToHz(m + tx)),
        0.1,
        stepDur * 15.8,
        profile.padCutoffHz,
        out,
      );
    }

    // Warm syncopated foundation bass
    const bass: Array<number | null> = [
      N.D2, null, null, null, null, null, N.A2, null, N.D2, null, null, N.C2, null, null, N.A1, null,
      N.C2, null, null, null, null, null, N.G2, null, N.C2, null, null, N.B1, null, null, N.A1, null,
      N.G1, null, null, null, null, null, N.D2, null, N.G1, null, null, N.A1, null, null, N.B1, null,
      N.A1, null, null, null, null, null, N.E2, null, N.A1, null, null, N.G1, null, null, N.A1, null,
    ];
    const bNote = bass[step];
    if (bNote !== null) {
      this.playBass(time, midiToHz(bNote + tx), 0.18, stepDur * 2.8, false, out);
    }

    // Rhythmic marimba/kalimba arpeggios (+ shimmering water/celesta overtones in Ch2/Ch4/Ch5)
    const marimba: Array<number | null> = [
      N.D4, null, N.A4, N.F4, null, N.E4, N.A4, null, N.D5, null, N.A4, N.F4, null, N.E4, N.F4, null,
      N.C4, null, N.G4, N.E4, null, N.D4, N.G4, null, N.C5, null, N.G4, N.E4, null, N.D4, N.E4, null,
      N.G4, null, N.D5, N.B4, null, N.A4, N.D5, null, N.E5, null, N.D5, N.B4, null, N.A4, N.G4, null,
      N.A4, null, N.E5, N.D5, null, N.C5, N.A4, null, N.G4, null, N.A4, N.C5, null, N.E5, N.D5, null,
    ];
    const mNote = marimba[step];
    if (mNote !== null) {
      const vel = local % 4 === 0 ? 0.17 : 0.125;
      this.playMarimba(time, midiToHz(mNote + tx), vel, stepDur * 2.2, out);
      if (profile.chimeAccent && local % 8 === 0) {
        this.playCelesta(time, midiToHz(mNote + tx + 12), 0.085, stepDur * 3.6, out);
      }
    }
  }

  /**
   * COMBAT (126 BPM base, biome-scaled & transposed):
   * Driving percussion (kick/snare/clock-rim), syncopated bassline, plucked brass ostinato.
   */
  private scheduleCombat(step: number, time: number, stepDur: number, out: AudioNode): void {
    const bar = Math.floor(step / 16);
    const local = step % 16;
    const profile = BIOME_MUSIC_PROFILES[this.biome];
    const tx = profile.transposeSemitones;

    // Driving percussion pattern
    const isKick = local === 0 || local === 6 || local === 10 || (bar === 3 && local === 14);
    const isSnare = local === 4 || local === 12 || (bar === 3 && local === 15);
    if (isKick) this.playKick(time, local === 0 ? 0.34 : 0.27, out);
    if (isSnare) this.playSnare(time, local === 15 ? 0.18 : 0.25, out);

    // Metallic clock-rim hi-hat groove (intensified in Ch1 Foundry & Ch3 Spire)
    if (local % 2 === 0 || local === 11 || local === 15 || (profile.doubleClockTick && local === 7)) {
      this.playClockTick(time, local % 4 === 2 ? 0.13 : 0.08, local % 4 === 2, out);
    }

    // Punchy syncopated bassline
    const bass: Array<number | null> = [
      N.D2, null, N.D2, null, null, N.D2, N.F2, null, N.D2, null, N.A1, null, N.C2, null, N.D2, null,
      N.F2, null, N.F2, null, null, N.F2, N.G2, null, N.F2, null, N.E2, null, N.D2, null, N.C2, null,
      N.G2, null, N.G2, null, null, N.G2, N.A2, null, N.G2, null, N.F2, null, N.E2, null, N.D2, null,
      N.A1, null, N.A1, null, N.C2, null, N.D2, null, N.E2, null, N.D2, N.C2, N.A1, null, N.C2, null,
    ];
    const bNote = bass[step];
    if (bNote !== null) {
      this.playBass(time, midiToHz(bNote + tx), 0.25, stepDur * 1.65, false, out);
    }

    // Plucked brass heroic ostinato
    const brassLead: Array<number | null> = [
      N.D4, null, N.F4, N.A4, null, N.G4, N.F4, null, N.D4, null, N.A4, null, N.G4, null, N.F4, null,
      N.F4, null, N.A4, N.C5, null, N.B4, N.A4, null, N.F4, null, N.G4, null, N.A4, null, N.G4, null,
      N.G4, null, N.B4, N.D5, null, N.C5, N.B4, null, N.G4, null, N.A4, null, N.B4, null, N.A4, null,
      N.A4, null, N.E4, N.A4, N.C5, null, N.D5, null, N.E5, null, N.D5, N.C5, N.A4, null, null, null,
    ];
    const leadNote = brassLead[step];
    if (leadNote !== null) {
      this.playPluckedBrass(time, midiToHz(leadNote + tx), local === 0 ? 0.19 : 0.145, stepDur * 1.4, out);
    }

    // Harmonic brass power-fifth accent on bar 1 and bar 3
    if ((bar === 0 || bar === 2) && local === 0) {
      const chord = bar === 0 ? [N.D3, N.A3] : [N.G3, N.D4];
      this.playBrassPad(
        time,
        chord.map((m) => midiToHz(m + tx)),
        0.09,
        stepDur * 7.5,
        profile.padCutoffHz + 240,
        out,
      );
    }
  }

  /**
   * BOSS (142 -> 153 -> 162 BPM across Phases 1/2/3, A Harmonic Minor + biome inflection):
   * Intense polyrhythmic percussion, dramatic minor-key brass stabs,
   * rapid sixteenth arpeggio lead, sub-bass pulse, and Phase 2/3 heroic counter-melody!
   */
  private scheduleBoss(step: number, time: number, stepDur: number, out: AudioNode): void {
    const bar = Math.floor(step / 16);
    const local = step % 16;
    const phase = this.bossPhase;
    // Slight harmonic tonal shift per chapter while preserving A Harmonic Minor gravity
    const bossTx = this.biome === 2 ? 2 : this.biome === 3 ? -2 : this.biome === 4 ? -3 : 0;

    // Polyrhythmic driving double-kick & snare (extra Phase 2/3 urgency hits)
    const isKick =
      local === 0 || local === 3 || local === 6 || local === 10 || local === 11 ||
      (bar % 2 === 1 && local === 14) ||
      (phase >= 2 && local === 8) ||
      (phase === 3 && local === 13);
    const isSnare =
      local === 4 || local === 12 ||
      (bar === 3 && (local === 13 || local === 15)) ||
      (phase === 3 && (local === 7 || local === 15));
    if (isKick) this.playKick(time, local === 0 ? 0.38 : 0.3, out);
    if (isSnare) this.playSnare(time, local === 12 ? 0.3 : 0.24, out);

    // Relentless 3-against-4 clock-rim accents (16th-note pulse in Phase 3!)
    if (step % 3 === 0 || local % 2 === 0 || phase === 3) {
      const polyAccent = step % 3 === 0 || (phase >= 2 && local % 4 === 2);
      this.playClockTick(time, polyAccent ? 0.145 : 0.068, polyAccent, out);
    }

    // Pulsing sub-bass (Am -> F -> Dm -> E7)
    const roots = [N.A1, N.F1, N.D2, N.E1];
    if (local % 2 === 0 || (phase === 3 && local === 15)) {
      const root = roots[bar] + bossTx;
      const note = local === 14 ? root + 7 : root;
      this.playBass(time, midiToHz(note), local === 0 ? 0.32 : 0.24, stepDur * 1.5, true, out);
    }

    // Dramatic minor-key brass stabs (Am -> Fmaj7 -> Dm -> E7 with G#!)
    if (local === 0 || local === 6 || (bar === 3 && local === 12) || (phase >= 2 && local === 10)) {
      const stabs: number[][] = [
        [N.A2, N.E3, N.A3, N.C4],
        [N.F2, N.C3, N.F3, N.A3],
        [N.D3, N.F3, N.A3, N.D4],
        [N.E2, N.B2, N.E3, N.Gs3],
      ];
      this.playBrassStab(
        time,
        stabs[bar].map((m) => midiToHz(m + bossTx)),
        local === 0 ? 0.16 : 0.13,
        stepDur * 2.4,
        out,
      );
    }

    // Rapid sixteenth-note arpeggio lead in A Harmonic Minor
    const arpBars: number[][] = [
      [N.A4, N.C5, N.E5, N.A5, N.E5, N.C5, N.A4, N.E5, N.A4, N.C5, N.E5, N.A5, N.G5, N.F5, N.E5, N.C5],
      [N.F4, N.A4, N.C5, N.F5, N.C5, N.A4, N.F4, N.C5, N.F4, N.A4, N.C5, N.E5, N.D5, N.C5, N.B4, N.A4],
      [N.D4, N.F4, N.A4, N.D5, N.A4, N.F4, N.D4, N.A4, N.D4, N.F4, N.A4, N.C5, N.B4, N.A4, N.Gs4, N.A4],
      [N.E4, N.Gs4, N.B4, N.E5, N.B4, N.Gs4, N.E4, N.B4, N.E5, N.D5, N.C5, N.B4, N.Gs4, N.B4, N.E5, N.Gs5],
    ];
    const arpNote = arpBars[bar][local] + bossTx;
    const vel = local % 4 === 0 ? 0.145 : 0.105;
    this.playPluckedBrass(time, midiToHz(arpNote), vel, stepDur * 0.92, out);

    // Phase 3 Zero Hour soaring upper-octave celestial bell counter-melody
    if (phase === 3 && (local === 0 || local === 4 || local === 8 || local === 12)) {
      this.playCelesta(time, midiToHz(arpNote + 12), 0.12, stepDur * 2.4, out);
    }
  }

  /**
   * VICTORY (98 BPM, D Major 9th):
   * Triumphant warm major-9th bell & horn resolution.
   */
  private scheduleVictory(step: number, time: number, stepDur: number, out: AudioNode): void {
    const bar = Math.floor(step / 16);
    const local = step % 16;

    // Warm ceremonial brass horn chords (Dmaj9 -> Gmaj9 -> Bm7 -> A6sus4)
    if (local === 0) {
      const chords: number[][] = [
        [N.D2, N.A2, N.Fs3, N.Cs4, N.E4], // Dmaj9
        [N.G2, N.D3, N.B3, N.Fs4, N.A4],  // Gmaj9
        [N.B1, N.Fs2, N.D3, N.A3, N.E4],  // Bm11
        [N.A1, N.E2, N.Cs3, N.Fs3, N.A3], // A6
      ];
      this.playBrassPad(time, chords[bar].map(midiToHz), 0.125, stepDur * 15.8, 1250, out);
    }

    // Gentle ceremonial pulse
    if (local === 0 || local === 8) {
      this.playClockTick(time, 0.08, local === 0, out);
    }

    // Radiant triumphant bell melody
    const bells: Array<number | null> = [
      N.D5, null, N.Fs5, null, N.A5, null, N.Cs6, null, N.E6, null, null, N.D6, N.A5, null, null, null,
      N.B5, null, N.A5, null, N.Fs5, null, N.D5, null, N.G5, null, N.A5, null, N.B5, null, null, null,
      N.D6, null, N.Cs6, null, N.B5, null, N.A5, null, N.Fs5, null, N.E5, null, N.D5, null, null, null,
      N.E5, null, N.Fs5, null, N.A5, null, N.Cs6, null, N.D6, null, null, null, N.A5, null, null, null,
    ];
    const note = bells[step];
    if (note !== null) {
      this.playCelesta(time, midiToHz(note), local === 0 ? 0.17 : 0.135, stepDur * 4.5, out);
    }
  }

  // ===========================================================================
  // PROCEDURAL SEQUENCER INSTRUMENTS (Zero external samples, auto-cleanup)
  // ===========================================================================

  private playCelesta(time: number, freq: number, vel: number, dur: number, out: AudioNode): void {
    const warpLen = dur * (1 + this.timeWarp * 0.45);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    const nodes: AudioNode[] = [osc1, osc2, g1, g2];

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 2.0, time);

    g1.gain.setValueAtTime(0.0001, time);
    g1.gain.linearRampToValueAtTime(vel, time + 0.008);
    g1.gain.exponentialRampToValueAtTime(0.0001, time + warpLen);

    g2.gain.setValueAtTime(0.0001, time);
    g2.gain.linearRampToValueAtTime(vel * 0.28, time + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, time + warpLen * 0.45);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(out);
    g2.connect(out);

    osc1.onended = () => disconnectNodes(nodes);
    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + warpLen + 0.03);
    osc2.stop(time + warpLen * 0.5 + 0.03);
  }

  private playMarimba(time: number, freq: number, vel: number, dur: number, out: AudioNode): void {
    const warpLen = dur * (1 + this.timeWarp * 0.35);
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const overEnv = this.ctx.createGain();
    const nodes: AudioNode[] = [osc, overtone, env, overEnv];

    osc.type = 'sine';
    overtone.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    overtone.frequency.setValueAtTime(freq * 4.0, time); // Classic woody bar 4th harmonic

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + warpLen);

    overEnv.gain.setValueAtTime(0.0001, time);
    overEnv.gain.linearRampToValueAtTime(vel * 0.22, time + 0.002);
    overEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

    osc.connect(env);
    overtone.connect(overEnv);
    env.connect(out);
    overEnv.connect(out);

    osc.onended = () => disconnectNodes(nodes);
    osc.start(time);
    overtone.start(time);
    osc.stop(time + warpLen + 0.03);
    overtone.stop(time + 0.06);
  }

  private playBrassPad(
    time: number,
    freqs: number[],
    vel: number,
    dur: number,
    cutoffHz: number,
    out: AudioNode,
  ): void {
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const nodes: AudioNode[] = [filter, env];

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(0.9, time);
    filter.frequency.setValueAtTime(cutoffHz * 0.55, time);
    filter.frequency.linearRampToValueAtTime(cutoffHz, time + Math.min(0.65, dur * 0.45));
    filter.frequency.linearRampToValueAtTime(cutoffHz * 0.65, time + dur);

    const perVoice = vel / Math.max(1, Math.sqrt(freqs.length));
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(perVoice, time + Math.min(0.32, dur * 0.28));
    env.gain.setValueAtTime(perVoice * 0.88, time + dur * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    filter.connect(env);
    env.connect(out);

    let lastOsc: OscillatorNode | null = null;
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], time);
      osc.detune.setValueAtTime((i - freqs.length * 0.5) * 4.5, time);
      osc.connect(filter);
      nodes.push(osc);
      osc.start(time);
      osc.stop(time + dur + 0.04);
      lastOsc = osc;
    }

    if (lastOsc) {
      lastOsc.onended = () => disconnectNodes(nodes);
    }
  }

  private playBrassStab(time: number, freqs: number[], vel: number, dur: number, out: AudioNode): void {
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const nodes: AudioNode[] = [filter, env];

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.8, time);
    filter.frequency.setValueAtTime(2200, time);
    filter.frequency.exponentialRampToValueAtTime(480, time + dur);

    const perVoice = vel / Math.max(1, Math.sqrt(freqs.length));
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(perVoice, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    filter.connect(env);
    env.connect(out);

    let lastOsc: OscillatorNode | null = null;
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i], time);
      osc.detune.setValueAtTime((i % 2 === 0 ? -5 : 5), time);
      osc.connect(filter);
      nodes.push(osc);
      osc.start(time);
      osc.stop(time + dur + 0.03);
      lastOsc = osc;
    }

    if (lastOsc) {
      lastOsc.onended = () => disconnectNodes(nodes);
    }
  }

  private playPluckedBrass(time: number, freq: number, vel: number, dur: number, out: AudioNode): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const nodes: AudioNode[] = [osc, filter, env];

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(2.0, time);
    filter.frequency.setValueAtTime(2400 - this.timeWarp * 900, time);
    filter.frequency.exponentialRampToValueAtTime(420, time + dur);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc.onended = () => disconnectNodes(nodes);
    osc.start(time);
    osc.stop(time + dur + 0.025);
  }

  private playBass(
    time: number,
    freq: number,
    vel: number,
    dur: number,
    subHeavy: boolean,
    out: AudioNode,
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const nodes: AudioNode[] = [osc, filter, env];

    osc.type = subHeavy ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.2, time);
    filter.frequency.setValueAtTime(subHeavy ? 340 : 620, time);
    filter.frequency.exponentialRampToValueAtTime(160, time + dur);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc.onended = () => disconnectNodes(nodes);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playKick(time: number, vel: number, out: AudioNode): void {
    const softened = vel * (1 - this.timeWarp * 0.25);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const nodes: AudioNode[] = [osc, env];

    osc.type = 'sine';
    osc.frequency.setValueAtTime(138, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(softened, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);

    osc.connect(env);
    env.connect(out);

    osc.onended = () => disconnectNodes(nodes);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  private playSnare(time: number, vel: number, out: AudioNode): void {
    const softened = vel * (1 - this.timeWarp * 0.3);
    // Snare wire noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1950, time);
    filter.Q.setValueAtTime(1.2, time);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(softened, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);

    const noiseNodes: AudioNode[] = [src, filter, env];
    src.connect(filter);
    filter.connect(env);
    env.connect(out);
    src.onended = () => disconnectNodes(noiseNodes);
    src.start(time);
    src.stop(time + 0.15);

    // Drum body tone
    const body = this.ctx.createOscillator();
    const bodyEnv = this.ctx.createGain();
    const bodyNodes: AudioNode[] = [body, bodyEnv];
    body.type = 'triangle';
    body.frequency.setValueAtTime(205, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.06);
    bodyEnv.gain.setValueAtTime(softened * 0.55, time);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.075);
    body.connect(bodyEnv);
    bodyEnv.connect(out);
    body.onended = () => disconnectNodes(bodyNodes);
    body.start(time);
    body.stop(time + 0.09);
  }

  private playClockTick(time: number, vel: number, accent: boolean, out: AudioNode): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(accent ? 2850 : 2100, time);
    filter.Q.setValueAtTime(7.5, time);
    const env = this.ctx.createGain();
    const dur = accent ? 0.028 : 0.02;

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.001);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const nodes: AudioNode[] = [src, filter, env];
    src.connect(filter);
    filter.connect(env);
    env.connect(out);

    src.onended = () => disconnectNodes(nodes);
    src.start(time);
    src.stop(time + dur + 0.015);
  }
}
