/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Atmospheric 2D Lighting, Boss Telegraph Danger Overlays, Stasis Ground Rings,
 * and Full-Screen Chrono Post-Process Moods.
 */

import type { ImpactFrameOptions, LightSource } from '../types/vfx';
import { VFX_PALETTE } from './ParticleSystem';

export type { ImpactFrameOptions, LightSource };

export type TelegraphShape = 'circle' | 'line' | 'cone' | 'ring';

export interface TelegraphDescriptor {
  id?: string;
  shape: TelegraphShape;
  x: number;
  y: number;
  /** Fill progress in [0, 1] (0 = start warning, 1 = imminent impact). */
  progress: number;
  /** Circle radius, Ring outer radius, or Cone radius. */
  radius?: number;
  /** Inner safe-zone radius for 'ring' telegraphs. */
  innerRadius?: number;
  /** Line length in world px. */
  length?: number;
  /** Line beam width in world px. */
  width?: number;
  /** Direction angle in radians (for 'line' and 'cone'). */
  angle?: number;
  /** Total cone angular spread in radians (for 'cone'). */
  spread?: number;
  color?: string;
  accentColor?: string;
  highContrast?: boolean;
}

export interface TimedTelegraphOptions {
  shape: TelegraphShape;
  x: number;
  y: number;
  duration: number;
  radius?: number;
  innerRadius?: number;
  length?: number;
  width?: number;
  angle?: number;
  spread?: number;
  color?: string;
  accentColor?: string;
  highContrast?: boolean;
}

interface ActiveTimedTelegraph extends TimedTelegraphOptions {
  elapsed: number;
}

export interface StasisZoneVisual {
  x: number;
  y: number;
  radius: number;
  /** Remaining duration ratio in [0, 1]. */
  remainingRatio: number;
  owner?: 'player' | 'boss';
}

interface ScreenFlash {
  color: string;
  intensity: number;
  age: number;
  duration: number;
}

interface ActiveImpactFrame {
  color: string;
  secondaryColor: string;
  intensity: number;
  age: number;
  duration: number;
  radialLines: number;
  chromaticOffset: number;
  seed: number;
}

const TWO_PI = Math.PI * 2;
const colorRgbCache = new Map<string, readonly [number, number, number]>();

function parseHexRgb(hex: string): readonly [number, number, number] {
  const cached = colorRgbCache.get(hex);
  if (cached) return cached;

  let clean = hex.trim();
  if (clean.startsWith('#')) clean = clean.slice(1);
  if (clean.length === 3) {
    clean =
      clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  const num = Number.parseInt(clean, 16);
  const rgb: readonly [number, number, number] = Number.isNaN(num)
    ? [242, 185, 59]
    : [(num >> 16) & 255, (num >> 8) & 255, num & 255];

  colorRgbCache.set(hex, rgb);
  return rgb;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

export class LightingOverlay {
  private static readonly MAX_FRAME_TELEGRAPHS = 96;

  private staticLights: LightSource[] = [];
  private dynamicLights: LightSource[] = [];
  private timedTelegraphs: ActiveTimedTelegraph[] = [];
  private frameTelegraphs: TelegraphDescriptor[] = [];
  private stasisZones: StasisZoneVisual[] = [];

  private time = 0;

  // Post-process mood states
  private stasisTarget = 0;
  private stasisIntensity = 0;

  private rewindTarget = 0;
  private rewindIntensity = 0;
  private rewindTimer = 0;
  private rewindDuration = 0.55;

  private lowHealthTarget = 0;
  private lowHealthRatio = 0;

  private baseVignetteAlpha = 0.32;
  private highContrastTelegraphs = false;
  private reducedMotion = false;
  private flash: ScreenFlash | null = null;
  private impactFrame: ActiveImpactFrame | null = null;
  private impactSeed = 1;

  public clear(): void {
    this.dynamicLights.length = 0;
    this.timedTelegraphs.length = 0;
    this.frameTelegraphs.length = 0;
    this.stasisZones.length = 0;
    this.stasisTarget = 0;
    this.stasisIntensity = 0;
    this.rewindTarget = 0;
    this.rewindIntensity = 0;
    this.rewindTimer = 0;
    this.lowHealthTarget = 0;
    this.lowHealthRatio = 0;
    this.flash = null;
    this.impactFrame = null;
  }

  public setHighContrastTelegraphs(enabled: boolean): void {
    this.highContrastTelegraphs = enabled;
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public getFrameTelegraphCount(): number {
    return this.frameTelegraphs.length;
  }

  public triggerImpactFrame(opts: ImpactFrameOptions = {}): void {
    this.impactSeed += 1;
    this.impactFrame = {
      color: opts.color ?? VFX_PALETTE.solarGold,
      secondaryColor: opts.secondaryColor ?? VFX_PALETTE.emberVermilion,
      intensity: Math.max(0.1, Math.min(1, opts.intensity ?? 0.85)),
      age: 0,
      duration: Math.max(0.06, opts.durationSec ?? 0.16),
      radialLines: Math.max(8, Math.min(28, Math.round(opts.radialLines ?? 18))),
      chromaticOffset: Math.max(2, Math.min(18, opts.chromaticOffset ?? 7)),
      seed: this.impactSeed,
    };
  }

  // ---------------------------------------------------------------------------
  // LIGHT SOURCES (WORLD-SPACE ADDITIVE RADIAL GLOW POOLS)
  // ---------------------------------------------------------------------------

  public setStaticLights(lights: LightSource[]): void {
    this.staticLights = lights.slice();
  }

  public clearStaticLights(): void {
    this.staticLights.length = 0;
  }

  public setDynamicLights(lights: LightSource[]): void {
    this.dynamicLights = lights.slice();
  }

  public clearDynamicLights(): void {
    this.dynamicLights.length = 0;
  }

  public addDynamicLight(light: LightSource): void {
    this.dynamicLights.push(light);
  }

  public addLight(
    x: number,
    y: number,
    radius: number,
    color: string = VFX_PALETTE.emberVermilion,
    intensity = 0.55,
    flicker = 0.08,
    pulseSpeed = 6,
  ): void {
    this.dynamicLights.push({
      pos: { x, y },
      radius,
      color,
      intensity,
      flicker,
      pulseSpeed,
    });
  }

  // ---------------------------------------------------------------------------
  // BOSS TELEGRAPHS & STASIS ZONES (WORLD-SPACE BACK LAYER)
  // ---------------------------------------------------------------------------

  /** Spawns a self-advancing timed telegraph overlay. */
  public spawnTelegraph(opts: TimedTelegraphOptions): void {
    this.timedTelegraphs.push({
      ...opts,
      duration: Math.max(0.08, opts.duration),
      elapsed: 0,
    });
  }

  /** Replaces per-frame immediate telegraphs (for combat systems tracking their own timers). */
  public setFrameTelegraphs(telegraphs: TelegraphDescriptor[]): void {
    this.frameTelegraphs = telegraphs.slice();
  }

  public pushTelegraph(telegraph: TelegraphDescriptor): void {
    if (telegraph.id) {
      for (let i = 0; i < this.frameTelegraphs.length; i++) {
        if (this.frameTelegraphs[i].id === telegraph.id) {
          this.frameTelegraphs[i] = telegraph;
          return;
        }
      }
    }
    if (this.frameTelegraphs.length >= LightingOverlay.MAX_FRAME_TELEGRAPHS) {
      this.frameTelegraphs.shift();
    }
    this.frameTelegraphs.push(telegraph);
  }

  public clearFrameTelegraphs(): void {
    this.frameTelegraphs.length = 0;
  }

  public setStasisZones(zones: StasisZoneVisual[]): void {
    this.stasisZones = zones.slice();
  }

  public pushStasisZone(zone: StasisZoneVisual): void {
    this.stasisZones.push(zone);
  }

  public clearStasisZones(): void {
    this.stasisZones.length = 0;
  }

  // ---------------------------------------------------------------------------
  // FULL-SCREEN POST-PROCESS MOOD CONTROLS
  // ---------------------------------------------------------------------------

  /** Sets Chrono Stasis post-process mood intensity in [0, 1]. */
  public setStasisIntensity(intensity: number): void {
    this.stasisTarget = Math.max(0, Math.min(1, intensity));
  }

  /** Sets sustained Echo Rewind post-process intensity in [0, 1]. */
  public setRewindIntensity(intensity: number): void {
    this.rewindTarget = Math.max(0, Math.min(1, intensity));
  }

  /** Triggers a dramatic Echo Rewind scan-ripple & reverse clock sweep pulse. */
  public triggerRewindEffect(durationSec = 0.55): void {
    this.rewindDuration = Math.max(0.15, durationSec);
    this.rewindTimer = this.rewindDuration;
    this.rewindIntensity = 1;
  }

  /**
   * Sets low-vitality distress ratio in [0, 1] (0 = healthy, 1 = near death).
   * Or pass current HP via `setHealthPercent(hp / maxHp)`.
   */
  public setLowHealthRatio(ratio: number): void {
    this.lowHealthTarget = Math.max(0, Math.min(1, ratio));
  }

  /** Convenience helper: activates heartbeat vignette cleanly below 35% HP. */
  public setHealthPercent(hpRatio: number): void {
    const clamped = Math.max(0, Math.min(1, hpRatio));
    this.lowHealthTarget = clamped < 0.35 ? (0.35 - clamped) / 0.35 : 0;
  }

  public setBaseVignetteAlpha(alpha: number): void {
    this.baseVignetteAlpha = Math.max(0, Math.min(0.75, alpha));
  }

  /** Triggers a brief crisp full-screen flash (parry / shatter / boss phase transition). */
  public triggerFlash(
    color: string = VFX_PALETTE.parchmentIvory,
    intensity = 0.55,
    durationSec = 0.16,
  ): void {
    const clampedIntensity = Math.max(0.05, Math.min(1, intensity));
    if (this.flash && this.flash.intensity * (1 - this.flash.age / this.flash.duration) > clampedIntensity) {
      return;
    }
    this.flash = {
      color,
      intensity: clampedIntensity,
      age: 0,
      duration: Math.max(0.04, durationSec),
    };
  }

  // ---------------------------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------------------------

  public update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;

    // Smoothly approach post-process mood targets
    const blend = 1 - Math.exp(-9 * dt);
    this.stasisIntensity += (this.stasisTarget - this.stasisIntensity) * blend;
    this.lowHealthRatio += (this.lowHealthTarget - this.lowHealthRatio) * blend;

    if (this.rewindTimer > 0) {
      this.rewindTimer = Math.max(0, this.rewindTimer - dt);
      const pulseRatio = this.rewindTimer / this.rewindDuration;
      this.rewindIntensity = Math.max(this.rewindTarget, pulseRatio);
    } else {
      this.rewindIntensity += (this.rewindTarget - this.rewindIntensity) * blend;
    }

    // Update timed screen flash
    if (this.flash) {
      this.flash.age += dt;
      if (this.flash.age >= this.flash.duration) {
        this.flash = null;
      }
    }

    // Update chromatic-split / speedline impact frame
    if (this.impactFrame) {
      this.impactFrame.age += dt;
      if (this.impactFrame.age >= this.impactFrame.duration) {
        this.impactFrame = null;
      }
    }

    // Advance timed boss telegraphs
    let write = 0;
    for (let i = 0; i < this.timedTelegraphs.length; i++) {
      const tg = this.timedTelegraphs[i];
      tg.elapsed += dt;
      if (tg.elapsed < tg.duration) {
        this.timedTelegraphs[write++] = tg;
      }
    }
    this.timedTelegraphs.length = write;
  }

  // ---------------------------------------------------------------------------
  // WORLD-SPACE RENDERING
  // ---------------------------------------------------------------------------

  /** Renders active Chrono Stasis ground clockwork seals (player amber vs. boss Undertow vortex). */
  public renderStasisZones(ctx: CanvasRenderingContext2D): void {
    if (this.stasisZones.length === 0) return;

    ctx.save();
    for (let i = 0; i < this.stasisZones.length; i++) {
      const z = this.stasisZones[i];
      const fade = Math.min(1, z.remainingRatio * 3.5);
      if (fade <= 0.01 || z.radius <= 2) continue;

      const pulse = 0.88 + 0.12 * Math.sin(this.time * 4.5 + i);
      const isBossPool = z.owner === 'boss';

      if (isBossPool) {
        // Hostile Boss Undertow Time-Freeze pool (verdigris center -> seafoam -> crimson danger rim)
        ctx.globalCompositeOperation = 'source-over';
        const grad = ctx.createRadialGradient(z.x, z.y, 0, z.x, z.y, z.radius);
        grad.addColorStop(0, rgba(VFX_PALETTE.verdigrisTeal, 0.24 * fade * pulse));
        grad.addColorStop(0.68, rgba(VFX_PALETTE.oxidizedSeafoam, 0.16 * fade));
        grad.addColorStop(0.95, rgba(VFX_PALETTE.moltenCrimson, 0.22 * fade));
        grad.addColorStop(1, rgba(VFX_PALETTE.moltenCrimson, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, TWO_PI);
        ctx.fill();

        ctx.save();
        ctx.translate(z.x, z.y);

        // Counter-clockwise dashed danger rim
        ctx.save();
        ctx.rotate(-this.time * 1.4);
        ctx.strokeStyle = rgba(VFX_PALETTE.emberVermilion, 0.86 * fade);
        ctx.lineWidth = 2.8;
        ctx.setLineDash([12, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, z.radius, 0, TWO_PI);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Duration progress arc in seafoam
        ctx.strokeStyle = rgba(VFX_PALETTE.oxidizedSeafoam, 0.85 * fade);
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(
          0,
          0,
          z.radius - 5,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + TWO_PI * Math.max(0, Math.min(1, z.remainingRatio)),
        );
        ctx.stroke();

        // Concentric water-clock undertow vortex arcs & inward chevron ticks
        ctx.rotate(-this.time * 0.95);
        ctx.strokeStyle = rgba(VFX_PALETTE.oxidizedSeafoam, 0.62 * fade);
        ctx.lineWidth = 1.6;
        for (let k = 0; k < 4; k++) {
          const baseA = (k / 4) * TWO_PI;
          ctx.beginPath();
          ctx.arc(0, 0, z.radius * (0.34 + (k % 2) * 0.26), baseA, baseA + Math.PI * 0.55);
          ctx.stroke();
        }
        for (let t = 0; t < 8; t++) {
          const a = (t / 8) * TWO_PI;
          const rOuter = z.radius * 0.92;
          const rInner = z.radius * 0.78;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
          ctx.lineTo(Math.cos(a + 0.08) * rInner, Math.sin(a + 0.08) * rInner);
          ctx.stroke();
        }

        ctx.restore();
        continue;
      }

      // Friendly Player Chrono Stasis amber clockwork dome
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(z.x, z.y, 0, z.x, z.y, z.radius);
      grad.addColorStop(0, rgba(VFX_PALETTE.stasisAmber, 0.16 * fade * pulse));
      grad.addColorStop(0.75, rgba(VFX_PALETTE.burnishedBrass, 0.12 * fade));
      grad.addColorStop(1, rgba(VFX_PALETTE.stasisAmber, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, TWO_PI);
      ctx.fill();

      // Ornate rotating clockwork dial border
      ctx.save();
      ctx.translate(z.x, z.y);

      // Outer crisp ring
      ctx.strokeStyle = rgba(VFX_PALETTE.stasisAmber, 0.78 * fade);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, TWO_PI);
      ctx.stroke();

      // Remaining duration progress arc
      ctx.strokeStyle = rgba(VFX_PALETTE.parchmentIvory, 0.85 * fade);
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        z.radius - 4,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + TWO_PI * Math.max(0, Math.min(1, z.remainingRatio)),
      );
      ctx.stroke();

      // Slowly rotating 12-hour tick marks
      ctx.rotate(this.time * 0.35);
      ctx.strokeStyle = rgba(VFX_PALETTE.stasisAmber, 0.65 * fade);
      ctx.lineWidth = 1.6;
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * TWO_PI;
        const inner = t % 3 === 0 ? z.radius * 0.8 : z.radius * 0.88;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * (z.radius * 0.97), Math.sin(a) * (z.radius * 0.97));
        ctx.stroke();
      }

      // Counter-rotating inner geometric ring
      ctx.rotate(-this.time * 0.8);
      ctx.strokeStyle = rgba(VFX_PALETTE.burnishedBrass, 0.45 * fade);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, z.radius * 0.62, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.restore();
    }
    ctx.restore();
  }

  /** Renders pulsing crimson-amber boss danger telegraphs (circle, ring, laser line, cone sweep). */
  public renderTelegraphs(
    ctx: CanvasRenderingContext2D,
    highContrast: boolean = this.highContrastTelegraphs,
  ): void {
    if (this.timedTelegraphs.length === 0 && this.frameTelegraphs.length === 0) {
      return;
    }

    ctx.save();
    for (let i = 0; i < this.timedTelegraphs.length; i++) {
      const tg = this.timedTelegraphs[i];
      this.drawTelegraph(
        ctx,
        {
          shape: tg.shape,
          x: tg.x,
          y: tg.y,
          progress: Math.min(1, tg.elapsed / tg.duration),
          radius: tg.radius,
          innerRadius: tg.innerRadius,
          length: tg.length,
          width: tg.width,
          angle: tg.angle,
          spread: tg.spread,
          color: tg.color,
          accentColor: tg.accentColor,
          highContrast: tg.highContrast,
        },
        highContrast,
      );
    }
    for (let i = 0; i < this.frameTelegraphs.length; i++) {
      this.drawTelegraph(ctx, this.frameTelegraphs[i], highContrast);
    }
    ctx.restore();
  }

  private drawTelegraph(
    ctx: CanvasRenderingContext2D,
    tg: TelegraphDescriptor,
    defaultHighContrast: boolean,
  ): void {
    const p = Math.max(0, Math.min(1, tg.progress));
    const hc = tg.highContrast ?? defaultHighContrast;
    const dangerColor = hc ? '#FF4C20' : (tg.color ?? VFX_PALETTE.emberVermilion);
    const accentColor = hc ? '#FFE876' : (tg.accentColor ?? VFX_PALETTE.stasisAmber);
    const fillBoost = hc ? 0.08 : 0;
    const strokeBoost = hc ? 1.2 : 0;
    const pulse = 0.72 + 0.28 * Math.sin(this.time * (10 + p * 14));
    const imminentFlash = p > 0.85 ? (p - 0.85) / 0.15 : 0;

    ctx.save();
    ctx.translate(tg.x, tg.y);

    if (tg.shape === 'circle') {
      const r = Math.max(12, tg.radius ?? 90);

      // Base danger zone fill
      ctx.fillStyle = rgba(dangerColor, (0.14 + fillBoost + p * 0.14) * pulse);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TWO_PI);
      ctx.fill();

      // Expanding fill progress disc
      ctx.fillStyle = rgba(
        imminentFlash > 0.4 ? VFX_PALETTE.parchmentIvory : accentColor,
        0.18 + fillBoost * 0.6 + p * 0.28,
      );
      ctx.beginPath();
      ctx.arc(0, 0, r * p, 0, TWO_PI);
      ctx.fill();

      // Progress wave leading rim
      ctx.strokeStyle = rgba(accentColor, 0.9);
      ctx.lineWidth = 2.2 + strokeBoost * 0.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * p, 0, TWO_PI);
      ctx.stroke();

      // High-contrast obsidian backing stroke for razor legibility
      if (hc) {
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.85)';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TWO_PI);
        ctx.stroke();
      }

      // Outer dashed danger perimeter
      ctx.strokeStyle = rgba(
        imminentFlash > 0.5 ? VFX_PALETTE.parchmentIvory : dangerColor,
        (hc ? 0.96 : 0.85) * pulse,
      );
      ctx.lineWidth = 2.6 + strokeBoost;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -this.time * 42;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);

      // Clockwork cardinal danger ticks
      ctx.strokeStyle = rgba(accentColor, 0.78);
      ctx.lineWidth = 2 + strokeBoost * 0.4;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TWO_PI + this.time * 0.4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r - 8), Math.sin(a) * (r - 8));
        ctx.lineTo(Math.cos(a) * (r + 3), Math.sin(a) * (r + 3));
        ctx.stroke();
      }
    } else if (tg.shape === 'ring') {
      const outerR = Math.max(24, tg.radius ?? 140);
      const innerR = Math.max(0, Math.min(outerR - 10, tg.innerRadius ?? outerR * 0.55));

      // Annular danger band (evenodd leaves safe eye clear)
      ctx.fillStyle = rgba(dangerColor, (0.16 + fillBoost + p * 0.14) * pulse);
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, TWO_PI);
      if (innerR > 1) {
        ctx.moveTo(innerR, 0);
        ctx.arc(0, 0, innerR, 0, TWO_PI, true);
      }
      ctx.fill('evenodd');

      // Expanding charge ring from innerR -> outerR
      const chargeR = innerR + (outerR - innerR) * p;
      ctx.strokeStyle = rgba(
        imminentFlash > 0.4 ? VFX_PALETTE.parchmentIvory : accentColor,
        0.92,
      );
      ctx.lineWidth = 3.0 + strokeBoost;
      ctx.beginPath();
      ctx.arc(0, 0, chargeR, 0, TWO_PI);
      ctx.stroke();

      // Outer danger rim
      if (hc) {
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.82)';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(0, 0, outerR, 0, TWO_PI);
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(dangerColor, 0.92 * pulse);
      ctx.lineWidth = 2.6 + strokeBoost;
      ctx.setLineDash([12, 6]);
      ctx.lineDashOffset = -this.time * 48;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, TWO_PI);
      ctx.stroke();

      // Inner safe-zone rim
      if (innerR > 1) {
        ctx.strokeStyle = rgba(VFX_PALETTE.oxidizedSeafoam, 0.85);
        ctx.lineWidth = 2.0 + strokeBoost * 0.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, innerR, 0, TWO_PI);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 12 radial clock ticks around outer rim
      ctx.strokeStyle = rgba(accentColor, 0.78);
      ctx.lineWidth = 1.8;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TWO_PI + this.time * 0.25;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (outerR - 9), Math.sin(a) * (outerR - 9));
        ctx.lineTo(Math.cos(a) * (outerR + 3), Math.sin(a) * (outerR + 3));
        ctx.stroke();
      }
    } else if (tg.shape === 'line') {
      const len = Math.max(30, tg.length ?? 460);
      const halfW = Math.max(6, (tg.width ?? 36) * 0.5);
      ctx.rotate(tg.angle ?? 0);

      // Outer danger corridor
      ctx.fillStyle = rgba(dangerColor, (0.14 + fillBoost + p * 0.14) * pulse);
      ctx.fillRect(0, -halfW, len, halfW * 2);

      // Inner expanding charge progress bar
      const fillHalfW = halfW * p;
      ctx.fillStyle = rgba(
        imminentFlash > 0.4 ? VFX_PALETTE.parchmentIvory : accentColor,
        0.24 + fillBoost * 0.6 + p * 0.42,
      );
      ctx.fillRect(0, -fillHalfW, len, fillHalfW * 2);

      // Center core laser sightline
      ctx.strokeStyle = rgba(VFX_PALETTE.parchmentIvory, 0.5 + p * 0.48);
      ctx.lineWidth = 1.4 + p * 1.6 + strokeBoost * 0.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();

      // Pulsing danger rails
      if (hc) {
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.85)';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(0, -halfW);
        ctx.lineTo(len, -halfW);
        ctx.moveTo(0, halfW);
        ctx.lineTo(len, halfW);
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(dangerColor, (hc ? 0.98 : 0.9) * pulse);
      ctx.lineWidth = 2.2 + strokeBoost;
      ctx.setLineDash([14, 8]);
      ctx.lineDashOffset = -this.time * 90;
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(len, -halfW);
      ctx.moveTo(0, halfW);
      ctx.lineTo(len, halfW);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // 'cone' sweep telegraph
      const r = Math.max(24, tg.radius ?? 170);
      const angle = tg.angle ?? 0;
      const halfSpread = Math.max(0.15, (tg.spread ?? Math.PI * 0.48) * 0.5);
      const startA = angle - halfSpread;
      const endA = angle + halfSpread;

      // Full cone footprint
      ctx.fillStyle = rgba(dangerColor, (0.14 + fillBoost + p * 0.14) * pulse);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, startA, endA);
      ctx.closePath();
      ctx.fill();

      // Radial fill progress sweep
      ctx.fillStyle = rgba(
        imminentFlash > 0.4 ? VFX_PALETTE.parchmentIvory : accentColor,
        0.2 + fillBoost * 0.6 + p * 0.34,
      );
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * p, startA, endA);
      ctx.closePath();
      ctx.fill();

      // Crisp perimeter wedge outline
      if (hc) {
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.82)';
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r, startA, endA);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(dangerColor, (hc ? 0.98 : 0.88) * pulse);
      ctx.lineWidth = 2.4 + strokeBoost;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, startA, endA);
      ctx.closePath();
      ctx.stroke();

      // Leading progress arc
      ctx.strokeStyle = rgba(VFX_PALETTE.parchmentIvory, 0.85);
      ctx.lineWidth = 2.2 + strokeBoost * 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * p, startA, endA);
      ctx.stroke();
    }

    ctx.restore();
  }

  /** Renders additive warm radial glow pools around player, braziers, projectiles, stasis & bosses. */
  public renderWorldLights(ctx: CanvasRenderingContext2D): void {
    const totalStatic = this.staticLights.length;
    const totalDynamic = this.dynamicLights.length;
    if (totalStatic === 0 && totalDynamic === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < totalStatic; i++) {
      this.drawLightPool(ctx, this.staticLights[i], i);
    }
    for (let i = 0; i < totalDynamic; i++) {
      this.drawLightPool(ctx, this.dynamicLights[i], i + totalStatic);
    }

    ctx.restore();
  }

  private drawLightPool(
    ctx: CanvasRenderingContext2D,
    light: LightSource,
    index: number,
  ): void {
    if (light.radius <= 1 || light.intensity <= 0.005) return;

    const flickerAmp = light.flicker ?? 0;
    const speed = light.pulseSpeed ?? 6.5;
    const wave =
      flickerAmp > 0
        ? 1 +
          flickerAmp *
            (0.65 * Math.sin(this.time * speed + index * 2.13) +
              0.35 * Math.cos(this.time * speed * 1.87 + index * 1.17))
        : 1;

    const r = light.radius * (0.96 + 0.04 * wave);
    const alpha = Math.max(0, Math.min(1, light.intensity * wave));

    const grad = ctx.createRadialGradient(
      light.pos.x,
      light.pos.y,
      0,
      light.pos.x,
      light.pos.y,
      r,
    );
    grad.addColorStop(0, rgba(light.color, alpha * 0.62));
    grad.addColorStop(0.42, rgba(light.color, alpha * 0.24));
    grad.addColorStop(1, rgba(light.color, 0));

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(light.pos.x, light.pos.y, r, 0, TWO_PI);
    ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // FULL-SCREEN POST-FX PASS (SCREEN SPACE)
  // ---------------------------------------------------------------------------

  public renderScreenPost(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    ambientAlpha = 0,
    dpr?: number,
  ): void {
    if (width <= 0 || height <= 0) return;

    ctx.save();
    // Preserve caller's HiDPI/DPR transform by default (fixes D-01 2x quadrant clipping);
    // only apply explicit setTransform when caller supplies a positive finite `dpr`.
    if (dpr !== undefined && Number.isFinite(dpr) && dpr > 0) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxR = Math.hypot(cx, cy);

    // Optional subtle atmospheric darkness tint if caller requests ambientAlpha
    if (ambientAlpha > 0.01) {
      ctx.fillStyle = rgba(VFX_PALETTE.obsidianSmoke, Math.min(0.45, ambientAlpha));
      ctx.fillRect(0, 0, width, height);
    }

    // 1. Subtle warm Obsidian cinematic framing vignette
    if (this.baseVignetteAlpha > 0.01) {
      const vig = ctx.createRadialGradient(cx, cy, maxR * 0.46, cx, cy, maxR * 1.04);
      vig.addColorStop(0, 'rgba(22, 18, 16, 0)');
      vig.addColorStop(1, rgba(VFX_PALETTE.obsidianSmoke, this.baseVignetteAlpha));
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }

    // 2. Chrono Stasis Mood: antique amber edge tint + rotating clock-face vignette + chromatic pulse
    if (this.stasisIntensity > 0.01) {
      this.drawStasisPostFx(ctx, width, height, cx, cy, maxR, this.stasisIntensity);
    }

    // 3. Echo Rewind Mood: horizontal verdigris scan-ripple + reverse clock sweep
    if (this.rewindIntensity > 0.01) {
      this.drawRewindPostFx(ctx, width, height, cx, cy, maxR, this.rewindIntensity);
    }

    // 4. Low Vitality Mood: subtle rhythmic crimson heartbeat edge vignette
    if (this.lowHealthRatio > 0.01) {
      this.drawLowHealthHeartbeat(ctx, width, height, cx, cy, maxR, this.lowHealthRatio);
    }

    // 5. Screen Flash: crisp brief flash on parry / shatter / boss phase transition
    if (this.flash) {
      const t = this.flash.age / this.flash.duration;
      const alpha = this.flash.intensity * (1 - t) * (1 - t);
      if (alpha > 0.005) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rgba(this.flash.color, alpha);
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }

    // 6. Chromatic-Split & Radial Speedline Impact Frame (Parry / Cleave / Shatter / Phase Shift)
    if (this.impactFrame) {
      this.drawImpactFrame(ctx, cx, cy, maxR, this.impactFrame);
    }

    ctx.restore();
  }

  private drawImpactFrame(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    maxR: number,
    impact: ActiveImpactFrame,
  ): void {
    const t = Math.max(0, Math.min(1, impact.age / impact.duration));
    const rawEnv = t < 0.25 ? 1 : Math.pow(1 - (t - 0.25) / 0.75, 1.6);
    const env = rawEnv * impact.intensity * (this.reducedMotion ? 0.4 : 1);
    if (env <= 0.01) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Chromatic-split edge rings (3 horizontally offset concentric arcs)
    const ringR = maxR * (0.72 + 0.16 * t);
    const offset = impact.chromaticOffset * (1 - t * 0.55);
    const channels: ReadonlyArray<{ dx: number; color: string; alpha: number; lw: number }> = [
      { dx: -offset, color: impact.color, alpha: 0.42 * env, lw: 3.2 },
      { dx: 0, color: VFX_PALETTE.parchmentIvory, alpha: 0.34 * env, lw: 2.2 },
      { dx: offset, color: impact.secondaryColor, alpha: 0.42 * env, lw: 3.2 },
    ];
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      ctx.strokeStyle = rgba(ch.color, ch.alpha);
      ctx.lineWidth = ch.lw;
      ctx.beginPath();
      ctx.arc(cx + ch.dx, cy, ringR, 0, TWO_PI);
      ctx.stroke();
    }

    // Radial impact speedlines around perimeter (skipped under reducedMotion)
    if (!this.reducedMotion) {
      const count = impact.radialLines;
      for (let i = 0; i < count; i++) {
        const hash = Math.abs(Math.sin((i + 1) * 12.9898 + impact.seed * 78.233)) % 1;
        const a = (i / count) * TWO_PI + (hash - 0.5) * 0.14;
        const outerR = maxR * 1.05;
        const innerR = maxR * (0.62 + 0.14 * hash);
        const spread = 0.014 + hash * 0.012;

        ctx.fillStyle = rgba(
          i % 3 === 0 ? VFX_PALETTE.parchmentIvory : i % 2 === 0 ? impact.color : impact.secondaryColor,
          (0.24 + 0.22 * hash) * env,
        );
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
        ctx.lineTo(cx + Math.cos(a - spread) * outerR, cy + Math.sin(a - spread) * outerR);
        ctx.lineTo(cx + Math.cos(a + spread) * outerR, cy + Math.sin(a + spread) * outerR);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawStasisPostFx(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cx: number,
    cy: number,
    maxR: number,
    intensity: number,
  ): void {
    const pulse = 0.86 + 0.14 * Math.sin(this.time * 3.8);

    // Warm antique amber edge tint
    const amberVig = ctx.createRadialGradient(cx, cy, maxR * 0.32, cx, cy, maxR);
    amberVig.addColorStop(0, rgba(VFX_PALETTE.stasisAmber, 0.03 * intensity));
    amberVig.addColorStop(0.68, rgba(VFX_PALETTE.burnishedBrass, 0.14 * intensity * pulse));
    amberVig.addColorStop(1, rgba(VFX_PALETTE.stasisAmber, 0.34 * intensity * pulse));
    ctx.fillStyle = amberVig;
    ctx.fillRect(0, 0, width, height);

    // Subtle golden-vermilion chromatic edge rings
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const dialR = Math.min(width, height) * 0.44;
    ctx.translate(cx, cy);

    // Faint rotating ornate clock-face ring
    ctx.rotate(this.time * 0.14);
    ctx.strokeStyle = rgba(VFX_PALETTE.stasisAmber, 0.22 * intensity * pulse);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, dialR, 0, TWO_PI);
    ctx.stroke();

    // Subtle chromatic offset echo ring
    ctx.strokeStyle = rgba(VFX_PALETTE.emberVermilion, 0.1 * intensity * pulse);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(2, 0, dialR + 4, 0, TWO_PI);
    ctx.stroke();

    // 12 clock-face hour numerals / ticks around outer rim
    ctx.strokeStyle = rgba(VFX_PALETTE.parchmentIvory, 0.24 * intensity);
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TWO_PI;
      const tickLen = i % 3 === 0 ? 16 : 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (dialR - tickLen), Math.sin(a) * (dialR - tickLen));
      ctx.lineTo(Math.cos(a) * dialR, Math.sin(a) * dialR);
      ctx.stroke();
    }

    // Slow counter-rotating inner filigree dashed ring
    ctx.rotate(-this.time * 0.34);
    ctx.strokeStyle = rgba(VFX_PALETTE.burnishedBrass, 0.18 * intensity);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([12, 16]);
    ctx.beginPath();
    ctx.arc(0, 0, dialR * 0.86, 0, TWO_PI);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  private drawRewindPostFx(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cx: number,
    cy: number,
    maxR: number,
    intensity: number,
  ): void {
    // Verdigris temporal edge aura
    const tealVig = ctx.createRadialGradient(cx, cy, maxR * 0.28, cx, cy, maxR);
    tealVig.addColorStop(0, rgba(VFX_PALETTE.verdigrisTeal, 0.04 * intensity));
    tealVig.addColorStop(0.7, rgba(VFX_PALETTE.verdigrisTeal, 0.18 * intensity));
    tealVig.addColorStop(1, rgba(VFX_PALETTE.oxidizedSeafoam, 0.38 * intensity));
    ctx.fillStyle = tealVig;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Horizontal verdigris temporal scan-ripple bands
    const bandCount = 10;
    for (let i = 0; i < bandCount; i++) {
      const phase = (i / bandCount + this.time * 2.1) % 1;
      const y = (1 - phase) * height;
      const bandH = 2 + (i % 3) * 2.5;
      const waveAlpha = Math.sin(phase * Math.PI) * 0.24 * intensity;
      ctx.fillStyle = rgba(
        i % 2 === 0 ? VFX_PALETTE.verdigrisTeal : VFX_PALETTE.oxidizedSeafoam,
        waveAlpha,
      );
      ctx.fillRect(0, y, width, bandH);
    }

    // Reverse clock-hand temporal sweep anchored at viewport center
    const sweepR = Math.min(width, height) * 0.42;
    const sweepAngle = -this.time * 8.5;
    ctx.translate(cx, cy);
    ctx.strokeStyle = rgba(VFX_PALETTE.oxidizedSeafoam, 0.42 * intensity);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, sweepR, sweepAngle, sweepAngle + Math.PI * 0.65);
    ctx.stroke();

    // Reverse hand spoke
    ctx.strokeStyle = rgba(VFX_PALETTE.parchmentIvory, 0.35 * intensity);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sweepAngle) * sweepR, Math.sin(sweepAngle) * sweepR);
    ctx.stroke();

    ctx.restore();
  }

  private drawLowHealthHeartbeat(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cx: number,
    cy: number,
    maxR: number,
    ratio: number,
  ): void {
    // Realistic lub-dub double heartbeat cadence (faster as HP gets lower)
    const rate = 1.25 + ratio * 0.65;
    const phase = (this.time * rate) % 1;
    const lub = Math.exp(-Math.pow((phase - 0.14) / 0.06, 2));
    const dub = 0.68 * Math.exp(-Math.pow((phase - 0.3) / 0.065, 2));
    const beat = 0.35 + 0.65 * Math.min(1, lub + dub);

    const alpha = Math.min(0.55, ratio * 0.46 * beat);
    const vig = ctx.createRadialGradient(
      cx,
      cy,
      maxR * (0.48 - ratio * 0.1),
      cx,
      cy,
      maxR * 1.02,
    );
    vig.addColorStop(0, 'rgba(201, 54, 34, 0)');
    vig.addColorStop(0.7, rgba(VFX_PALETTE.moltenCrimson, alpha * 0.38));
    vig.addColorStop(1, rgba(VFX_PALETTE.emberVermilion, alpha));

    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }
}
