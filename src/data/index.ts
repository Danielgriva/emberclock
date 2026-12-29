export {
  RELICS,
  RELIC_BY_ID,
  getRelicById,
  type RelicData,
  type RelicModifiers,
  type RelicPathAffinity,
} from './relics';

export {
  UPGRADES,
  UPGRADE_BY_ID,
  getNextUpgradeTier,
  getUpgradeCumulativeBonus,
  type UpgradeData,
  type UpgradeTierDef,
  type UpgradeTrackId,
} from './upgrades';

export {
  ACHIEVEMENTS,
  ACHIEVEMENT_BY_ID,
  type AchievementData,
  type AchievementRarity,
} from './achievements';

export {
  BESTIARY,
  BESTIARY_BY_ID,
  ENEMY_ARCHETYPES,
  BOSS_ARCHETYPES,
  type BestiaryData,
  type BestiaryId,
  type BossPhaseSpec,
  type EnemyAiBehavior,
} from './bestiary';

export {
  TIMELINE_ERAS,
  TIMELINE_NODES,
  TIMELINE_NODE_BY_ID,
  getNodesByEra,
  type TimelineEraData,
  type TimelineNodeData,
} from './timeline';

export {
  CHAPTERS,
  CHAPTER_BY_ID,
  CHAPTER_DESTRUCTIBLES,
  createChapterDestructibles,
  getChapterById,
  type AmbientParticleConfig,
  type ChapterData,
  type ChapterDestructibleSpec,
  type ChapterObstacle,
  type ChapterPaletteData,
  type ChapterPropSpec,
  type ChapterWaveData,
  type ObstacleKind,
  type WaveSpawnEntry,
} from './chapters';

export {
  SPEAKER_PROFILES,
  DIALOGUE_SCENES,
  DIALOGUE_SCENE_BY_ID,
  ENDINGS,
  AMBIENT_BARKS,
  getAmbientBarks,
  getDialogueSceneById,
  getEndingByPath,
  resolveEndingId,
  type AmbientBark,
  type AmbientBarkTrigger,
  type DialogueChoiceData,
  type DialogueLineData,
  type DialogueSceneData,
  type EndingData,
  type EndingId,
  type EpilogueSlide,
  type SpeakerProfile,
} from './story';
