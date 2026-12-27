/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Critically-damped 2D Camera Rig with mouse look-ahead, world-bounds clamping,
 * trauma-squared shake, directional punch recoil, Hitstop micro-vibration,
 * Slow-Mo TimeScale, and smooth zoom pulses.
 */

import type { WorldBounds } from './ParticleSystem';

export interface CameraConfig {
  followSmoothTime?: number;
  lookAheadSmoothTime?: number;
  maxLookAhead?: number;
  lookAheadWeight?: number;
  maxShakeOffset?: number;
  maxShakeRollRad?: number;
  traumaDecayRate?: number;
  punchDecayRate?: number;
  defaultZoom?: number;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  roll: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
  trauma: number;
  hitstopRemaining: number;
  timeScale: number;
  isHitstopped: boolean;
}

export interface Vec2Point {
  x: number;
  y: number;
}

/**
 * Exact critically-damped spring step (Game Programming Gems 4).
 * Frame-rate independent with zero oscillation/overshoot.
 */
function smoothDamp(
  current: number,
  target: number,
  velocity: number,
  smoothTime: number,
  dt: number,
): [number, number] {
  const safeSmooth = Math.max(0.0001, smoothTime);
  const omega = 2 / safeSmooth;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const delta = current - target;
  const temp = (velocity + omega * delta) * dt;
  const newVelocity = (velocity - omega * temp) * exp;
  const newValue = target + (delta + temp) * exp;
  return [newValue, newVelocity];
}

export class CameraRig {
  // Follow spring state
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private targetX = 0;
  private targetY = 0;

  // Mouse / aim look-ahead spring state
  private lookX = 0;
  private lookY = 0;
  private lookVx = 0;
  private lookVy = 0;
  private lookTargetX = 0;
  private lookTargetY = 0;

  // Bounds & viewport cache (used for clamping)
  private bounds: WorldBounds | null = null;
  private viewportW = 1280;
  private viewportH = 720;

  // Trauma-squared positional & rotational shake
  private trauma = 0;
  private shakeTime = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;
  private shakeRoll = 0;

  // Directional impact punch recoil
  private punchX = 0;
  private punchY = 0;

  // Hitstop freeze with micro-vibration
  private hitstopTimer = 0;
  private hitstopMicroAmp = 2.5;
  private hitstopPhase = 0;

  // Slow-Mo time dilation
  private baseTimeScale = 1;
  private slowMoScale = 1;
  private slowMoTimer = 0;
  private slowMoRecoverRate = 4.5;
  private effectiveTimeScale = 1;

  // Zoom & zoom pulse
  private baseZoom = 1;
  private zoom = 1;
  private zoomVel = 0;
  private zoomPulseTarget = 1;
  private zoomPulseTimer = 0;
  private zoomSmoothTime = 0.14;

  // Config parameters
  private readonly followSmoothTime: number;
  private readonly lookAheadSmoothTime: number;
  private readonly maxLookAhead: number;
  private readonly lookAheadWeight: number;
  private readonly maxShakeOffset: number;
  private readonly maxShakeRollRad: number;
  private readonly traumaDecayRate: number;
  private readonly punchDecayRate: number;

  // Accessibility / user settings multiplier for screen shake (0..1)
  private shakeIntensityScale = 1;

  constructor(config: CameraConfig = {}) {
    this.followSmoothTime = config.followSmoothTime ?? 0.13;
    this.lookAheadSmoothTime = config.lookAheadSmoothTime ?? 0.18;
    this.maxLookAhead = config.maxLookAhead ?? 92;
    this.lookAheadWeight = config.lookAheadWeight ?? 0.24;
    this.maxShakeOffset = config.maxShakeOffset ?? 20;
    this.maxShakeRollRad = config.maxShakeRollRad ?? 0.026;
    this.traumaDecayRate = config.traumaDecayRate ?? 1.65;
    this.punchDecayRate = config.punchDecayRate ?? 18;
    this.baseZoom = config.defaultZoom ?? 1;
    this.zoom = this.baseZoom;
    this.zoomPulseTarget = this.baseZoom;
  }

  public setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
  }

  public setBounds(bounds: WorldBounds | null): void {
    this.bounds = bounds;
    this.clampPosition();
  }

  public setShakeIntensityScale(scale: number): void {
    this.shakeIntensityScale = Math.max(0, Math.min(1, scale));
  }

  public setTarget(x: number, y: number): void {
    this.targetX = x;
    this.targetY = y;
  }

  /** Instantly centers camera on (x, y) with zero spring velocity (e.g. chapter load). */
  public snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;
    this.vx = 0;
    this.vy = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.lookVx = 0;
    this.lookVy = 0;
    this.lookTargetX = 0;
    this.lookTargetY = 0;
    this.punchX = 0;
    this.punchY = 0;
    this.clampPosition();
  }

  /**
   * Sets look-ahead bias from raw pointer delta relative to player/screen center.
   */
  public setLookAhead(deltaX: number, deltaY: number): void {
    const rawX = deltaX * this.lookAheadWeight;
    const rawY = deltaY * this.lookAheadWeight;
    const mag = Math.hypot(rawX, rawY);
    if (mag > this.maxLookAhead && mag > 0.0001) {
      const s = this.maxLookAhead / mag;
      this.lookTargetX = rawX * s;
      this.lookTargetY = rawY * s;
    } else {
      this.lookTargetX = rawX;
      this.lookTargetY = rawY;
    }
  }

  /** Convenience helper when passing world-space cursor coordinates. */
  public setMouseWorld(mouseWorldX: number, mouseWorldY: number): void {
    this.setLookAhead(mouseWorldX - this.targetX, mouseWorldY - this.targetY);
  }

  /** Adds trauma in [0, 1]; rendered shake scales quadratically (trauma^2) for juicy decay. */
  public addTrauma(amount: number): void {
    if (amount <= 0) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /**
   * Applies an instant directional recoil punch along `angle` (radians) that springs back.
   */
  public punch(angle: number, strength = 10): void {
    const s = strength * this.shakeIntensityScale;
    this.punchX += Math.cos(angle) * s;
    this.punchY += Math.sin(angle) * s;
  }

  /**
   * Freezes simulation (`simDt = 0`) for crisp tactile impact frames while adding micro-vibration.
   */
  public triggerHitstop(durationSec: number, microVibrationPx = 2.6): void {
    if (durationSec <= 0) return;
    if (durationSec > this.hitstopTimer) {
      this.hitstopTimer = durationSec;
    }
    this.hitstopMicroAmp = Math.max(this.hitstopMicroAmp, microVibrationPx);
  }

  /**
   * Temporarily slows down `simDt` (e.g. 0.25x for parry or 0.16x for Boss kill cam),
   * then smoothly recovers to `baseTimeScale`.
   */
  public triggerSlowMo(
    scale: number,
    durationSec: number,
    recoverRate = 4.2,
  ): void {
    const clampedScale = Math.max(0.05, Math.min(1, scale));
    if (this.slowMoTimer <= 0 || clampedScale < this.slowMoScale) {
      this.slowMoScale = clampedScale;
    }
    this.slowMoTimer = Math.max(this.slowMoTimer, durationSec);
    this.slowMoRecoverRate = Math.max(0.5, recoverRate);
  }

  public setBaseTimeScale(scale: number): void {
    this.baseTimeScale = Math.max(0.1, Math.min(2, scale));
  }

  public setBaseZoom(zoom: number): void {
    this.baseZoom = Math.max(0.5, Math.min(2, zoom));
  }

  /**
   * Smoothly pulses camera zoom (e.g. 1.08 on Parry or 1.12 on Boss Intro / Boss Kill),
   * holds briefly, then eases back to `baseZoom`.
   */
  public pulseZoom(
    targetZoom: number,
    holdSec = 0.18,
    smoothTime = 0.12,
  ): void {
    this.zoomPulseTarget = Math.max(0.7, Math.min(1.6, targetZoom));
    this.zoomPulseTimer = Math.max(this.zoomPulseTimer, holdSec);
    this.zoomSmoothTime = Math.max(0.04, smoothTime);
  }

  /** Resets hitstop, slow-mo, shake, and zoom pulse without losing bounds/position. */
  public resetEffects(): void {
    this.trauma = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.shakeRoll = 0;
    this.punchX = 0;
    this.punchY = 0;
    this.hitstopTimer = 0;
    this.hitstopMicroAmp = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1;
    this.effectiveTimeScale = this.baseTimeScale;
    this.zoomPulseTimer = 0;
    this.zoomPulseTarget = this.baseZoom;
    this.zoom = this.baseZoom;
    this.zoomVel = 0;
  }

  /**
   * Advances camera physics, hitstop, slow-mo, shake, and zoom using real unscaled `rawDt`.
   * Returns effective simulation delta time `simDt` (0 during hitstop).
   */
  public update(rawDt: number): number {
    const dt = Math.max(0, Math.min(rawDt, 0.1));

    // 1. Hitstop & micro-vibration
    let simDt: number;
    let microX = 0;
    let microY = 0;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.hitstopPhase += dt * 95;
      const amp = this.hitstopMicroAmp * this.shakeIntensityScale;
      microX = Math.sin(this.hitstopPhase * 1.37) * amp;
      microY = Math.cos(this.hitstopPhase * 1.91) * amp;
      simDt = 0;
      if (this.hitstopTimer === 0) {
        this.hitstopMicroAmp = 0;
      }
    } else {
      // 2. Slow-Mo time dilation recovery
      if (this.slowMoTimer > 0) {
        this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
      } else if (this.slowMoScale < 1) {
        this.slowMoScale = Math.min(
          1,
          this.slowMoScale + (1 - this.slowMoScale) * Math.min(1, dt * this.slowMoRecoverRate) + dt * 0.15,
        );
      }
      this.effectiveTimeScale = this.baseTimeScale * this.slowMoScale;
      simDt = dt * this.effectiveTimeScale;
    }

    // 3. Critically-damped look-ahead spring
    [this.lookX, this.lookVx] = smoothDamp(
      this.lookX,
      this.lookTargetX,
      this.lookVx,
      this.lookAheadSmoothTime,
      dt,
    );
    [this.lookY, this.lookVy] = smoothDamp(
      this.lookY,
      this.lookTargetY,
      this.lookVy,
      this.lookAheadSmoothTime,
      dt,
    );

    // 4. Critically-damped camera follow toward target + look-ahead
    [this.x, this.vx] = smoothDamp(
      this.x,
      this.targetX + this.lookX,
      this.vx,
      this.followSmoothTime,
      dt,
    );
    [this.y, this.vy] = smoothDamp(
      this.y,
      this.targetY + this.lookY,
      this.vy,
      this.followSmoothTime,
      dt,
    );

    // 5. Zoom pulse spring
    if (this.zoomPulseTimer > 0) {
      this.zoomPulseTimer = Math.max(0, this.zoomPulseTimer - dt);
    }
    const desiredZoom = this.zoomPulseTimer > 0 ? this.zoomPulseTarget : this.baseZoom;
    [this.zoom, this.zoomVel] = smoothDamp(
      this.zoom,
      desiredZoom,
      this.zoomVel,
      this.zoomPulseTimer > 0 ? this.zoomSmoothTime : 0.22,
      dt,
    );

    // 6. Clamp followed position inside world bounds
    this.clampPosition();

    // 7. Directional punch spring-back
    const punchDamp = Math.exp(-this.punchDecayRate * dt);
    this.punchX *= punchDamp;
    this.punchY *= punchDamp;
    if (Math.abs(this.punchX) < 0.05) this.punchX = 0;
    if (Math.abs(this.punchY) < 0.05) this.punchY = 0;

    // 8. Trauma-squared smooth multi-frequency shake
    this.shakeTime += dt;
    if (this.trauma > 0) {
      const shakeSq = this.trauma * this.trauma * this.shakeIntensityScale;
      const t = this.shakeTime * 34;
      const nx = Math.sin(t * 1.13) * 0.62 + Math.cos(t * 2.41 + 1.1) * 0.38;
      const ny = Math.cos(t * 1.31 + 0.5) * 0.62 + Math.sin(t * 2.17 + 2.3) * 0.38;
      const nr = Math.sin(t * 0.97 + 1.7) * 0.65 + Math.cos(t * 1.83) * 0.35;

      this.shakeOffsetX = nx * this.maxShakeOffset * shakeSq + this.punchX + microX;
      this.shakeOffsetY = ny * this.maxShakeOffset * shakeSq + this.punchY + microY;
      this.shakeRoll = nr * this.maxShakeRollRad * shakeSq;

      this.trauma = Math.max(0, this.trauma - this.traumaDecayRate * dt);
    } else {
      this.shakeOffsetX = this.punchX + microX;
      this.shakeOffsetY = this.punchY + microY;
      this.shakeRoll = 0;
    }

    return simDt;
  }

  /** Applies camera zoom, roll, and world offset to a Canvas 2D context. */
  public applyTransform(
    ctx: CanvasRenderingContext2D,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    this.viewportW = Math.max(1, viewportWidth);
    this.viewportH = Math.max(1, viewportHeight);
    this.clampPosition();

    ctx.translate(viewportWidth * 0.5, viewportHeight * 0.5);
    if (this.zoom !== 1) {
      ctx.scale(this.zoom, this.zoom);
    }
    if (this.shakeRoll !== 0) {
      ctx.rotate(this.shakeRoll);
    }
    ctx.translate(
      -(this.x + this.shakeOffsetX),
      -(this.y + this.shakeOffsetY),
    );
  }

  /** Converts canvas-local screen pixel coordinates into world coordinates. */
  public screenToWorld(
    screenX: number,
    screenY: number,
    viewportWidth: number,
    viewportHeight: number,
  ): Vec2Point {
    const cx = (screenX - viewportWidth * 0.5) / this.zoom;
    const cy = (screenY - viewportHeight * 0.5) / this.zoom;
    if (this.shakeRoll !== 0) {
      const cosR = Math.cos(-this.shakeRoll);
      const sinR = Math.sin(-this.shakeRoll);
      return {
        x: cx * cosR - cy * sinR + this.x + this.shakeOffsetX,
        y: cx * sinR + cy * cosR + this.y + this.shakeOffsetY,
      };
    }
    return {
      x: cx + this.x + this.shakeOffsetX,
      y: cy + this.y + this.shakeOffsetY,
    };
  }

  /** Converts world coordinates into canvas-local screen pixel coordinates. */
  public worldToScreen(
    worldX: number,
    worldY: number,
    viewportWidth: number,
    viewportHeight: number,
  ): Vec2Point {
    let dx = worldX - (this.x + this.shakeOffsetX);
    let dy = worldY - (this.y + this.shakeOffsetY);
    if (this.shakeRoll !== 0) {
      const cosR = Math.cos(this.shakeRoll);
      const sinR = Math.sin(this.shakeRoll);
      const rx = dx * cosR - dy * sinR;
      const ry = dx * sinR + dy * cosR;
      dx = rx;
      dy = ry;
    }
    return {
      x: dx * this.zoom + viewportWidth * 0.5,
      y: dy * this.zoom + viewportHeight * 0.5,
    };
  }

  public getState(): CameraState {
    return {
      x: this.x,
      y: this.y,
      zoom: this.zoom,
      roll: this.shakeRoll,
      shakeOffsetX: this.shakeOffsetX,
      shakeOffsetY: this.shakeOffsetY,
      trauma: this.trauma,
      hitstopRemaining: this.hitstopTimer,
      timeScale: this.effectiveTimeScale,
      isHitstopped: this.hitstopTimer > 0,
    };
  }

  private clampPosition(): void {
    if (!this.bounds) return;
    const bx = this.bounds.x ?? 0;
    const by = this.bounds.y ?? 0;
    const halfViewW = (this.viewportW * 0.5) / this.zoom;
    const halfViewH = (this.viewportH * 0.5) / this.zoom;

    if (this.bounds.width <= halfViewW * 2) {
      this.x = bx + this.bounds.width * 0.5;
    } else {
      const minX = bx + halfViewW;
      const maxX = bx + this.bounds.width - halfViewW;
      this.x = Math.max(minX, Math.min(maxX, this.x));
    }

    if (this.bounds.height <= halfViewH * 2) {
      this.y = by + this.bounds.height * 0.5;
    } else {
      const minY = by + halfViewH;
      const maxY = by + this.bounds.height - halfViewH;
      this.y = Math.max(minY, Math.min(maxY, this.y));
    }
  }
}
