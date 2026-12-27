/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Unified VFX & Game-Feel Facade coordinating ParticleSystem, SlashTrailRenderer,
 * CameraRig, FloatingTextSystem, and LightingOverlay.
 */

import type { Vec2 } from '../types/game';
import type {
  IVFXManager,
  LightSource,
  SlashTrailOptions,
  VFXBurstOptions,
} from '../types/vfx';
import { CameraRig, type CameraConfig } from './CameraRig';
import { FloatingTextSystem } from './FloatingText';
import { LightingOverlay } from './LightingOverlay';
import { ParticleSystem, VFX_PALETTE } from './ParticleSystem';
import { SlashTrailRenderer, type SlashComboStep } from './SlashTrail';

export interface VFXManagerOptions {
  particleCapacity?: number;
  cameraConfig?: CameraConfig;
}

export class VFXManager implements IVFXManager {
  public readonly particles: ParticleSystem;
  public readonly slashTrails: SlashTrailRenderer;
  public readonly camera: CameraRig;
  public readonly floatingText: FloatingTextSystem;
  public readonly lighting: LightingOverlay;

  constructor(options: VFXManagerOptions = {}) {
    this.particles = new ParticleSystem(options.particleCapacity ?? 1200);
    this.slashTrails = new SlashTrailRenderer();
    this.camera = new CameraRig(options.cameraConfig);
    this.floatingText = new FloatingTextSystem();
    this.lighting = new LightingOverlay();
  }

  // ---------------------------------------------------------------------------
  // CORE FRAME LIFECYCLE
  // ---------------------------------------------------------------------------

  /**
   * Advances camera, hitstop, slow-mo, lighting post-FX, particles, slash trails, and floating text.
   * Returns effective simulation delta time `simDt` (0 during hitstop, scaled during slow-mo).
   */
  public update(rawDt: number): number {
    const clampedDt = Math.max(0, Math.min(rawDt, 0.1));
    const simDt = this.camera.update(clampedDt);

    // Lighting, telegraphs, and flashes stay fluid on real time even across hitstop frames
    this.lighting.update(clampedDt);

    // Particles & slash trails follow simDt so hitstop freezes impact arcs crisply
    this.particles.update(simDt);
    this.slashTrails.update(simDt);

    // Floating combat callouts pop responsively even during brief impact freeze
    this.floatingText.update(simDt > 0 ? simDt : clampedDt * 0.18);

    return simDt;
  }

  /**
   * Renders ground-plane world effects beneath entities:
   * scorch decals, Chrono Stasis floor seals, and Boss danger telegraphs.
   */
  public renderWorldBack(ctx: CanvasRenderingContext2D): void {
    this.particles.renderBack(ctx);
    this.lighting.renderStasisZones(ctx);
    this.lighting.renderTelegraphs(ctx);
  }

  /**
   * Renders foreground world effects above entities:
   * additive radial light pools, tapered slash trails, sparks/gears/lightning, and floating text.
   */
  public renderWorldFront(ctx: CanvasRenderingContext2D): void {
    this.lighting.renderWorldLights(ctx);
    this.slashTrails.render(ctx);
    this.particles.renderFront(ctx);
    this.floatingText.render(ctx);
  }

  /**
   * Renders full-screen post-processing pass in screen space:
   * Chrono Stasis clock-face vignette, Echo Rewind scan-ripple, Low Vitality heartbeat,
   * warm cinematic vignette, and impact screen flash.
   */
  public renderScreenPost(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    ambientAlpha = 0,
  ): void {
    this.lighting.renderScreenPost(ctx, width, height, ambientAlpha);
  }

  public clear(): void {
    this.particles.clear();
    this.slashTrails.clear();
    this.floatingText.clear();
    this.lighting.clear();
    this.camera.resetEffects();
  }

  public reset(): void {
    this.clear();
  }

  // ---------------------------------------------------------------------------
  // IVFXManager CONTRACT METHODS (src/types/vfx.ts)
  // ---------------------------------------------------------------------------

  public spawnBurst(options: VFXBurstOptions): void {
    this.particles.spawnBurst(options);
  }

  public spawnSlashTrail(options: SlashTrailOptions): void {
    this.slashTrails.addSlash({
      x: options.pos.x,
      y: options.pos.y,
      aimAngle: options.angle,
      arcSpan: options.arcSpan,
      radius: options.radius,
      thickness: options.thickness ?? 24,
      duration: options.duration ?? 0.22,
      counterClockwise: options.mirror ?? false,
      primaryColor: options.color,
      secondaryColor: options.glowColor ?? VFX_PALETTE.solarGold,
      coreColor: VFX_PALETTE.parchmentIvory,
    });
  }

  public spawnShockwave(
    pos: Vec2,
    maxRadius: number,
    color: string,
    duration = 0.3,
    lineWidth = 4,
  ): void {
    this.particles.spawn({
      kind: 'shockwave',
      x: pos.x,
      y: pos.y,
      size: Math.max(4, maxRadius * 0.12),
      endSize: maxRadius,
      life: duration,
      color,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth,
      alpha: 0.95,
      additive: true,
    });
  }

  public spawnFloatingText(
    pos: Vec2,
    text: string,
    color: string,
    scale = 1,
  ): void {
    this.floatingText.spawn({
      x: pos.x,
      y: pos.y,
      text,
      color,
      fontSize: Math.round(18 * Math.max(0.7, Math.min(2.2, scale))),
      popScale: 1.35 * Math.max(0.85, Math.min(1.5, scale)),
    });
  }

  public addScreenShake(trauma: number, direction?: Vec2): void {
    this.camera.addTrauma(trauma);
    if (direction && (direction.x !== 0 || direction.y !== 0)) {
      const angle = Math.atan2(direction.y, direction.x);
      this.camera.punch(angle, Math.min(22, trauma * 18));
    }
  }

  public triggerHitStop(durationSec: number): void {
    this.camera.triggerHitstop(durationSec);
  }

  public triggerFlash(
    color: string = VFX_PALETTE.parchmentIvory,
    alpha = 0.5,
    duration = 0.16,
  ): void {
    this.lighting.triggerFlash(color, alpha, duration);
  }

  public setDynamicLights(lights: LightSource[]): void {
    this.lighting.setDynamicLights(lights);
  }

  public getShakeOffset(): Vec2 {
    const state = this.camera.getState();
    return { x: state.shakeOffsetX, y: state.shakeOffsetY };
  }

  public isHitStopped(): boolean {
    return this.camera.getState().isHitstopped;
  }

  /**
   * Convenience IVFXManager world render when caller supplies a manual camera offset
   * instead of using `CameraRig.applyTransform` + `renderWorldBack`/`renderWorldFront`.
   */
  public render(ctx: CanvasRenderingContext2D, cameraOffset: Vec2): void {
    ctx.save();
    ctx.translate(-cameraOffset.x, -cameraOffset.y);
    this.renderWorldBack(ctx);
    this.slashTrails.render(ctx);
    this.particles.renderFront(ctx);
    this.floatingText.render(ctx);
    ctx.restore();
  }

  /**
   * Convenience IVFXManager lighting & screen post pass for manual camera-offset pipelines.
   */
  public renderLighting(
    ctx: CanvasRenderingContext2D,
    cameraOffset: Vec2,
    width: number,
    height: number,
    ambientAlpha = 0,
  ): void {
    ctx.save();
    ctx.translate(-cameraOffset.x, -cameraOffset.y);
    this.lighting.renderWorldLights(ctx);
    ctx.restore();
    this.lighting.renderScreenPost(ctx, width, height, ambientAlpha);
  }

  // ---------------------------------------------------------------------------
  // CHOREOGRAPHED GAME-FEEL TRIGGERS (PARTICLES + CAMERA + TEXT + LIGHTING)
  // ---------------------------------------------------------------------------

  public onPlayerSlash(
    x: number,
    y: number,
    aimAngle: number,
    comboStep: SlashComboStep,
    radius?: number,
  ): void {
    this.slashTrails.addComboSlash(x, y, aimAngle, comboStep, radius);
    if (comboStep === 3) {
      this.camera.punch(aimAngle, 6);
      this.camera.addTrauma(0.18);
    } else {
      this.camera.punch(aimAngle, 2.5);
    }
  }

  public onBossSweep(
    x: number,
    y: number,
    aimAngle: number,
    radius = 122,
    arcSpan = Math.PI * 1.05,
    color: string = VFX_PALETTE.moltenCrimson,
    counterClockwise = false,
  ): void {
    this.slashTrails.addBossSweep(
      x,
      y,
      aimAngle,
      radius,
      arcSpan,
      color,
      counterClockwise,
    );
    this.camera.addTrauma(0.28);
  }

  public onHitEnemy(
    x: number,
    y: number,
    angle: number,
    damage: number,
    isCrit = false,
  ): void {
    this.particles.emitHitSparks(x, y, angle, isCrit);
    this.floatingText.spawnDamage(x, y, damage, isCrit);
    this.camera.punch(angle, isCrit ? 9 : 4.5);
    this.camera.addTrauma(isCrit ? 0.34 : 0.14);
    this.camera.triggerHitstop(isCrit ? 0.065 : 0.032, isCrit ? 3.2 : 1.6);
    if (isCrit) {
      this.lighting.triggerFlash(VFX_PALETTE.solarGold, 0.22, 0.1);
    }
  }

  public onHitPlayer(
    x: number,
    y: number,
    damage: number,
    knockAngle = Math.PI,
  ): void {
    this.particles.emitHitSparks(x, y, knockAngle, false);
    this.floatingText.spawnPlayerDamage(x, y, damage);
    this.camera.punch(knockAngle, 12);
    this.camera.addTrauma(0.45);
    this.camera.triggerHitstop(0.055, 3.8);
    this.lighting.triggerFlash(VFX_PALETTE.emberVermilion, 0.36, 0.18);
  }

  public onParry(x: number, y: number): void {
    this.particles.emitParryBurst(x, y);
    this.floatingText.spawnParry(x, y);
    this.camera.addTrauma(0.42);
    this.camera.triggerHitstop(0.085, 3.4);
    this.camera.triggerSlowMo(0.32, 0.22, 5.0);
    this.camera.pulseZoom(1.07, 0.22, 0.08);
    this.lighting.triggerFlash(VFX_PALETTE.parchmentIvory, 0.62, 0.18);
  }

  public onStasisFreeze(x: number, y: number, radius: number): void {
    this.particles.emitStasisFreeze(x, y, radius);
    this.floatingText.spawnStasis(x, y);
    this.camera.addTrauma(0.22);
    this.lighting.triggerFlash(VFX_PALETTE.stasisAmber, 0.28, 0.18);
  }

  public onStasisShatter(
    x: number,
    y: number,
    radius: number,
    bonusDamage?: number,
  ): void {
    this.particles.emitStasisShatter(x, y, radius);
    this.floatingText.spawnShatter(x, y);
    if (bonusDamage !== undefined && bonusDamage > 0) {
      this.floatingText.spawnDamage(x, y + 14, bonusDamage, true);
    }
    this.camera.addTrauma(0.54);
    this.camera.triggerHitstop(0.075, 4.0);
    this.camera.pulseZoom(1.06, 0.18, 0.09);
    this.lighting.triggerFlash(VFX_PALETTE.stasisAmber, 0.52, 0.2);
  }

  public onRewind(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): void {
    this.particles.emitRewindSwirl(fromX, fromY, toX, toY);
    this.floatingText.spawnRewind(toX, toY);
    this.camera.addTrauma(0.26);
    this.camera.pulseZoom(1.045, 0.16, 0.08);
    this.lighting.triggerRewindEffect(0.55);
    this.lighting.triggerFlash(VFX_PALETTE.verdigrisTeal, 0.34, 0.16);
  }

  public onDash(
    x: number,
    y: number,
    angle: number,
    color: string = VFX_PALETTE.emberVermilion,
  ): void {
    this.particles.emitDashTrail(x, y, angle, color);
  }

  public onBossSlam(x: number, y: number, radius: number): void {
    this.particles.emitBossSlam(x, y, radius);
    this.camera.addTrauma(0.72);
    this.camera.punch(Math.PI * 0.5, 14);
    this.camera.triggerHitstop(0.05, 4.2);
    this.lighting.triggerFlash(VFX_PALETTE.emberVermilion, 0.3, 0.16);
  }

  public onBossPhaseTransition(
    x: number,
    y: number,
    phaseLabel = 'PHASE II',
  ): void {
    this.particles.emitBossSlam(x, y, 160);
    this.floatingText.spawnBuff(x, y - 28, phaseLabel, VFX_PALETTE.solarGold);
    this.camera.addTrauma(0.78);
    this.camera.triggerHitstop(0.09, 4.5);
    this.camera.pulseZoom(1.1, 0.45, 0.14);
    this.lighting.triggerFlash(VFX_PALETTE.solarGold, 0.65, 0.28);
  }

  public onLightningChain(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string = VFX_PALETTE.solarGold,
  ): void {
    this.particles.emitLightningChain(x1, y1, x2, y2, color);
    this.camera.addTrauma(0.16);
  }

  public onEnemyDeath(
    x: number,
    y: number,
    color: string = VFX_PALETTE.emberVermilion,
    isBoss = false,
  ): void {
    this.particles.emitDeathExplosion(x, y, color, isBoss);
    if (isBoss) {
      this.camera.addTrauma(0.95);
      this.camera.triggerHitstop(0.14, 5.0);
      this.camera.triggerSlowMo(0.18, 1.15, 2.2);
      this.camera.pulseZoom(1.14, 0.9, 0.15);
      this.lighting.triggerFlash(VFX_PALETTE.parchmentIvory, 0.85, 0.45);
    } else {
      this.camera.addTrauma(0.28);
      this.camera.triggerHitstop(0.04, 2.2);
    }
  }

  public onHeal(x: number, y: number, amount: number): void {
    this.particles.emitHeal(x, y);
    this.floatingText.spawnHeal(x, y, amount);
  }

  public onPickupShards(x: number, y: number, amount: number): void {
    this.particles.emitPickup(x, y, VFX_PALETTE.solarGold);
    this.floatingText.spawnShards(x, y, amount);
  }
}

export function createVFXManager(options?: VFXManagerOptions): VFXManager {
  return new VFXManager(options);
}

export const vfxManager = new VFXManager();
