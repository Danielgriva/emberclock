/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Public barrel exports for the 60FPS 2D World, Entity, Boss & Minimap Renderer.
 */

export {
  BIOME_THEMES,
  TileTextureCache,
  tileTextureCache,
  drawGearShape,
  type BiomeVisualTheme,
  type ObstacleRenderItem,
  type ObstacleVisualKind,
} from './TileTextures';

export {
  EntityRenderer,
  type EntityRenderOptions,
} from './EntityRenderer';

export {
  BossRenderer,
  drawEclipseEngineEmblem,
  ECLIPSE_ENGINE_PORTRAIT_DATA_URI,
  ECLIPSE_ENGINE_PORTRAIT_DATA_URL,
  type BossMirrorCloneVisual,
  type BossRenderOptions,
} from './BossRenderer';

export {
  WorldRenderer,
  type ChronoEchoWorldMarker,
  type WorldAmbientBark,
  type WorldCameraView,
  type WorldInteractPrompt,
  type WorldRenderOptions,
  type WorldRenderState,
} from './WorldRenderer';

export {
  MinimapRenderer,
  type MinimapDrawOptions,
  type MinimapRenderState,
} from './MinimapRenderer';
