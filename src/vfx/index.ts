/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Public barrel exports for the 60fps 2D VFX & Game-Feel Engine.
 */

export {
  ParticleSystem,
  VFX_PALETTE,
  type BiomeTheme,
  type GenericBurstOptions,
  type ParticleKind,
  type ParticleLayer,
  type ParticleSpawnOptions,
  type VFXBurstOptions,
  type WorldBounds,
} from './ParticleSystem';

export {
  SlashTrailRenderer,
  type SlashArcOptions,
  type SlashComboStep,
} from './SlashTrail';

export {
  CameraRig,
  type CameraConfig,
  type CameraState,
  type Vec2Point,
} from './CameraRig';

export {
  FloatingTextSystem,
  type FloatingTextOptions,
  type FloatingTextStyle,
} from './FloatingText';

export {
  LightingOverlay,
  type ImpactFrameOptions,
  type LightSource,
  type StasisZoneVisual,
  type TelegraphDescriptor,
  type TelegraphShape,
  type TimedTelegraphOptions,
} from './LightingOverlay';

export {
  VFXManager,
  createVFXManager,
  vfxManager,
  type VFXManagerOptions,
} from './VFXManager';
