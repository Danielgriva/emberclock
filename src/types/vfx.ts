import type { Vec2 } from './game';

export type ParticleKind =
  | 'ember'
  | 'spark'
  | 'gear'
  | 'crystal'
  | 'ash'
  | 'dust'
  | 'heal'
  | 'afterimage'
  | 'lightning_arc'
  | 'scorch'
  | 'chrono_ring'
  | 'chrono_mote'
  | 'stasis_shard'
  | 'echo_trail'
  | 'smoke'
  | 'verdigris_mist'
  | 'blood_oil'
  | 'gold_glint'
  | 'shockwave';

export interface VFXBurstOptions {
  pos: Vec2;
  kind: ParticleKind;
  count: number;
  color?: string;
  secondaryColor?: string;
  speedMin?: number;
  speedMax?: number;
  sizeMin?: number;
  sizeMax?: number;
  lifeMin?: number;
  lifeMax?: number;
  spread?: number;
  direction?: number;
  gravity?: number;
  glow?: boolean;
}

export interface SlashTrailOptions {
  pos: Vec2;
  angle: number;
  arcSpan: number;
  radius: number;
  thickness?: number;
  color: string;
  glowColor?: string;
  duration?: number;
  mirror?: boolean;
}

export interface LightSource {
  id?: string;
  pos: Vec2;
  radius: number;
  color: string;
  intensity: number;
  flicker?: number;
  pulseSpeed?: number;
}

export interface ImpactFrameOptions {
  color?: string;
  secondaryColor?: string;
  intensity?: number;
  durationSec?: number;
  radialLines?: number;
  chromaticOffset?: number;
}

export interface IVFXManager {
  spawnBurst(options: VFXBurstOptions): void;
  spawnSlashTrail(options: SlashTrailOptions): void;
  spawnShockwave(
    pos: Vec2,
    maxRadius: number,
    color: string,
    duration?: number,
    lineWidth?: number,
  ): void;
  spawnFloatingText(pos: Vec2, text: string, color: string, scale?: number): void;
  addScreenShake(trauma: number, direction?: Vec2): void;
  triggerHitStop(durationSec: number): void;
  triggerFlash(color: string, alpha?: number, duration?: number): void;
  triggerImpactFrame?(options?: ImpactFrameOptions): void;
  pushRibbonPoint?(
    id: string,
    x: number,
    y: number,
    width?: number,
    life?: number,
    color?: string,
    coreColor?: string,
  ): void;
  setDynamicLights(lights: LightSource[]): void;
  getShakeOffset(): Vec2;
  isHitStopped(): boolean;
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D, cameraOffset: Vec2): void;
  renderLighting(
    ctx: CanvasRenderingContext2D,
    cameraOffset: Vec2,
    width: number,
    height: number,
    ambientAlpha?: number,
    dpr?: number,
  ): void;
  clear(): void;
}
