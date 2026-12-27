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

export { BossRenderer } from './BossRenderer';

export {
  WorldRenderer,
  type WorldCameraView,
  type WorldInteractPrompt,
  type WorldRenderState,
} from './WorldRenderer';

export {
  MinimapRenderer,
  type MinimapDrawOptions,
  type MinimapRenderState,
} from './MinimapRenderer';
