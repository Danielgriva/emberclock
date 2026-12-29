import type { SfxId, MusicMood } from './audio';
import type { BossId, ChapterId, ChronoPath, EnemyKind, UpgradeLevels } from './game';

export type SpeakerId =
  | 'kaelen'
  | 'lyra'
  | 'vulkan'
  | 'maren'
  | 'vex'
  | 'solis'
  | 'narrator';

export type DialogueEmotion =
  | 'neutral'
  | 'determined'
  | 'urgent'
  | 'solemn'
  | 'wrath'
  | 'mystic';

export interface DialogueChoice {
  id: string;
  label: string;
  nextLineId?: string;
  nextSceneId?: string;
  pathShift?: {
    path: ChronoPath;
    amount: number;
  };
  setFlag?: {
    key: string;
    value: boolean | string | number;
  };
  grantRelicId?: string;
  grantShards?: number;
  requirementFlag?: string;
}

export interface DialogueLine {
  id: string;
  speaker: SpeakerId;
  speakerName: string;
  speakerTitle?: string;
  emotion: DialogueEmotion;
  text: string;
  choices?: DialogueChoice[];
  nextLineId?: string;
  sfx?: SfxId;
  cameraShake?: number;
}

export type DialogueTrigger =
  | 'chapter_intro'
  | 'mid_chapter'
  | 'pre_boss'
  | 'post_boss'
  | 'shrine'
  | 'ending'
  | 'codex';

export interface DialogueScene {
  id: string;
  title: string;
  chapter: ChapterId;
  trigger: DialogueTrigger;
  lines: DialogueLine[];
  onCompleteFlag?: string;
}

export interface TimelineEra {
  id: string;
  name: string;
  yearsLabel: string;
  subtitle: string;
  description: string;
  accentColor: string;
  order: number;
}

export interface TimelineNode {
  id: string;
  eraId: string;
  chapter: ChapterId;
  title: string;
  yearLabel: string;
  summary: string;
  loreBody: string;
  x: number;
  y: number;
  connectedTo: string[];
  unlockFlag?: string;
  relicHint?: string;
  pathAffinity?: ChronoPath;
  replaySceneId?: string;
}

export type RelicRarity = 'common' | 'rare' | 'mythic';

export type RelicStatKey =
  | 'damage'
  | 'chronoRegen'
  | 'maxHp'
  | 'dashCooldown'
  | 'stasisDuration'
  | 'echoDamage'
  | 'critChance'
  | 'parryWindow'
  | 'shardGain';

export interface RelicDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  lore: string;
  rarity: RelicRarity;
  chapter: ChapterId;
  iconSymbol: string;
  passiveEffect: {
    stat: RelicStatKey;
    value: number;
    summary: string;
  };
  pathSynergy?: ChronoPath;
}

export type BestiaryCategory = 'automaton' | 'chronomancer' | 'warden' | 'boss';

export interface BestiaryEntry {
  id: string;
  name: string;
  title: string;
  category: BestiaryCategory;
  chapter: ChapterId;
  portraitKey?: string;
  hpLabel: string;
  threatLevel: 1 | 2 | 3 | 4 | 5;
  description: string;
  tacticalTip: string;
  weakness: string;
  loreQuote: string;
}

export type AchievementCategory = 'combat' | 'story' | 'chrono' | 'mastery';

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  iconSymbol: string;
  category: AchievementCategory;
  hidden?: boolean;
  rewardShards: number;
}

export interface UpgradeDef {
  id: keyof UpgradeLevels;
  name: string;
  subtitle: string;
  description: string;
  maxLevel: number;
  baseCost: number;
  costScale: number;
  coreCostFromLevel?: number;
  effectPerLevel: string;
  statDelta: number;
}

export interface ChapterPalette {
  ground: string;
  groundAccent: string;
  wall: string;
  accent: string;
  glow: string;
  fog: string;
}

export interface ChapterWaveSpec {
  waveIndex: number;
  enemies: Array<{
    kind: EnemyKind;
    count: number;
    elite?: boolean;
  }>;
}

export interface ChapterDef {
  id: ChapterId;
  numberLabel: string;
  title: string;
  subtitle: string;
  regionName: string;
  eraLabel: string;
  palette: ChapterPalette;
  arenaWidth: number;
  arenaHeight: number;
  introSceneId: string;
  preBossSceneId: string;
  postBossSceneId: string;
  bossId: BossId | null;
  enemyWaves: ChapterWaveSpec[];
  puzzleSummary: string;
  objectiveText: string;
  musicExplore: MusicMood;
  musicCombat: MusicMood;
  musicBoss: MusicMood;
  parTimeMs: number;
}

export interface EndingDef {
  id: string;
  path: ChronoPath;
  title: string;
  subtitle: string;
  epilogueLines: string[];
  narrationQuote: string;
  themeColor: string;
  badgeLabel: string;
}

export type AmbientBarkTrigger =
  | 'chapter_enter'
  | 'puzzle_hint'
  | 'combat_hint'
  | 'boss_taunt'
  | 'boss_phase_2'
  | 'boss_phase_3'
  | 'boss_low_hp'
  | 'secret_echo';

export interface AmbientBark {
  id: string;
  speaker: SpeakerId;
  speakerName: string;
  chapter?: ChapterId;
  bossId?: BossId;
  trigger: AmbientBarkTrigger;
  contextKey?: string;
  text: string;
  durationSec: number;
  accentColor?: string;
}
