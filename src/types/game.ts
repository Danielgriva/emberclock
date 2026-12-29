export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type GameMode =
  | 'title'
  | 'playing'
  | 'dialogue'
  | 'timeline'
  | 'forge'
  | 'codex'
  | 'leaderboard'
  | 'paused'
  | 'victory'
  | 'gameover'
  | 'boss_rush';

export type ChronoPath = 'preserver' | 'breaker' | 'weaver';

export type Grade = 'S' | 'A' | 'B' | 'C';

export type ComboRank = 'D' | 'C' | 'B' | 'A' | 'S' | 'SSS';

export type ChapterId = 1 | 2 | 3 | 4 | 5;

export type BossId = 'vulkan' | 'maren' | 'vex' | 'eclipse_engine' | 'solis';

export type EnemyKind =
  | 'cinder_automaton'
  | 'gear_hound'
  | 'aqueduct_lancer'
  | 'chronomancer_acolyte'
  | 'pendulum_drone'
  | 'shielded_sentinel'
  | 'ember_mortar'
  | 'rift_stalker'
  | 'eclipse_turret'
  | 'gilded_templar';

export type PuzzlePropKind =
  | 'pressure_plate'
  | 'chrono_gear'
  | 'gate'
  | 'shrine'
  | 'anvil'
  | 'brazier'
  | 'hazard_lava'
  | 'hazard_pendulum';

export type ProjectileOwner = 'player' | 'enemy' | 'boss' | 'echo' | 'hazard';

export type ProjectileKind =
  | 'ember_bolt'
  | 'chrono_shard'
  | 'arc_wave'
  | 'molten_orb'
  | 'tide_ring'
  | 'pendulum_blade'
  | 'solar_beam'
  | 'parried_orb';

export interface UpgradeLevels {
  blade: number;
  astrolabe: number;
  plating: number;
  echoCore: number;
  stasisLens: number;
}

export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  screenShake: boolean;
  reducedMotion: boolean;
  showDamageNumbers: boolean;
  showFps: boolean;
  highContrastTelegraphs: boolean;
  touchControlsMode?: TouchControlsMode;
  hapticsEnabled?: boolean;
}

export interface PlayerState {
  pos: Vec2;
  vel: Vec2;
  facing: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  chrono: number;
  maxChrono: number;
  dashCharges: number;
  maxDashCharges: number;
  dashCooldown: number;
  dashTimer: number;
  dashDir: Vec2;
  invulnTimer: number;
  hitFlashTimer: number;
  attackComboStep: 0 | 1 | 2 | 3;
  attackTimer: number;
  attackCooldown: number;
  attackArcAngle: number;
  heavyChargeTimer: number;
  parryWindowTimer: number;
  parryCooldown: number;
  stasisCooldown: number;
  echoCooldown: number;
  rewindCooldown: number;
  overdriveTimer: number;
  overdriveActive: boolean;
  comboCount: number;
  comboTimer: number;
  maxCombo: number;
  emberShards: number;
  chronoCores: number;
  relics: string[];
  equippedRelics: string[];
  upgrades: UpgradeLevels;
  alive: boolean;
  score: number;
  damageTaken: number;
  perfectParries: number;
  echoesTriggered: number;
  stasisCaptures: number;
  riposteTimer?: number;
  chronoDodgeTimer?: number;
  comboRank?: ComboRank;
}

export type EnemyBehaviorState =
  | 'idle'
  | 'patrol'
  | 'chase'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'staggered'
  | 'frozen'
  | 'dead';

export interface EnemyState {
  id: string;
  kind: EnemyKind;
  name: string;
  pos: Vec2;
  vel: Vec2;
  facing: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  damage: number;
  speed: number;
  state: EnemyBehaviorState;
  stateTimer: number;
  attackCooldown: number;
  hitFlashTimer: number;
  staggerTimer: number;
  stasisFactor: number;
  burnTimer: number;
  patrolOrigin: Vec2;
  patrolTarget: Vec2 | null;
  telegraphProgress: number;
  telegraphDir: Vec2;
  elite: boolean;
  dropShards: number;
  isMirrorClone?: boolean;
}

export type BossBehaviorState =
  | 'intro'
  | 'idle'
  | 'move'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'phase_shift'
  | 'staggered'
  | 'defeated';

export type BossTelegraphKind = 'none' | 'line' | 'cone' | 'ring' | 'aoe' | 'sweep';

export interface BossState {
  id: string;
  bossId: BossId;
  name: string;
  title: string;
  chapter: ChapterId;
  pos: Vec2;
  vel: Vec2;
  facing: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  phase: 1 | 2 | 3;
  maxPhases: 2 | 3;
  phaseTransitionTimer: number;
  pattern: string;
  patternStep: number;
  patternTimer: number;
  state: BossBehaviorState;
  stateTimer: number;
  hitFlashTimer: number;
  stasisFactor: number;
  enraged: boolean;
  telegraphKind: BossTelegraphKind;
  telegraphProgress: number;
  telegraphPos: Vec2;
  telegraphRadius: number;
  telegraphAngle: number;
  weakPointExposed: boolean;
  counterStanceTimer?: number;
  counterStanceTriggered?: boolean;
  overclockTetherActive?: boolean;
  solCorePos?: Vec2;
  umbraCorePos?: Vec2;
  solCoreFrozen?: boolean;
  umbraCoreFrozen?: boolean;
  zeroHourPulseTimer?: number;
}

export interface Projectile {
  id: string;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  damage: number;
  lifetime: number;
  maxLifetime: number;
  color: string;
  piercing: boolean;
  homing: boolean;
  stasisFactor: number;
  parried: boolean;
  hitIds: string[];
}

export interface PuzzleProp {
  id: string;
  kind: PuzzlePropKind;
  pos: Vec2;
  size: Vec2;
  radius: number;
  active: boolean;
  activatedBy: 'none' | 'player' | 'echo' | 'both';
  progress: number;
  timer: number;
  linkedIds: string[];
  locked: boolean;
  interacted: boolean;
  label?: string;
  rotation: number;
  swingAngle: number;
  damage: number;
  metadata?: Record<string, string | number | boolean>;
}

export type DestructiblePropKind = 'ember_cask' | 'brass_urn';

export interface DestructibleProp {
  id: string;
  kind: DestructiblePropKind;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  broken?: boolean;
  hitFlashTimer: number;
  shardDrop: number;
  healDrop: number;
  explosive?: boolean;
  explosionRadius?: number;
  explosionDamage?: number;
}

export interface EchoSnapshot {
  timestamp: number;
  pos: Vec2;
  facing: Vec2;
  hp: number;
  chrono: number;
  attacking: boolean;
  dashing: boolean;
}

export interface EchoClone {
  id: string;
  pos: Vec2;
  facing: Vec2;
  radius: number;
  lifetime: number;
  maxLifetime: number;
  recording: EchoSnapshot[];
  playbackIndex: number;
  active: boolean;
  attackPulseTimer: number;
  holdsPlates: boolean;
}

export interface StasisField {
  id: string;
  pos: Vec2;
  radius: number;
  lifetime: number;
  maxLifetime: number;
  slowFactor: number;
  owner: 'player' | 'boss';
  trappedProjectiles: number;
}

export type DamageNumberKind =
  | 'normal'
  | 'crit'
  | 'echo'
  | 'stasis'
  | 'parry'
  | 'heal'
  | 'player_hit'
  | 'status';

export interface DamageNumber {
  id: string;
  pos: Vec2;
  vel: Vec2;
  value: number | string;
  kind: DamageNumberKind;
  lifetime: number;
  maxLifetime: number;
  scale: number;
}

export interface SaveSlotData {
  version: number;
  slotId: number;
  playerName: string;
  updatedAt: string;
  syncCode?: string;
  currentChapter: ChapterId;
  unlockedChapters: ChapterId[];
  completedChapters: ChapterId[];
  chronoPath: ChronoPath;
  pathAffinity: Record<ChronoPath, number>;
  emberShards: number;
  chronoCores: number;
  upgrades: UpgradeLevels;
  unlockedRelics: string[];
  equippedRelics: string[];
  unlockedCodex: string[];
  defeatedBosses: BossId[];
  unlockedAchievements: string[];
  unlockedEndings: string[];
  visitedTimelineNodes: string[];
  storyFlags: Record<string, boolean | string | number>;
  totalPlayTimeMs: number;
  bestScore: number;
  totalRuns: number;
  settings: GameSettings;
}

export interface RunSummary {
  mode: 'campaign' | 'boss_rush' | 'speedrun';
  victory: boolean;
  playerName: string;
  score: number;
  timeMs: number;
  grade: Grade;
  ending: string;
  chronoPath: ChronoPath;
  chaptersCleared: number;
  relicsCount: number;
  bossesDefeated: number;
  maxCombo: number;
  perfectParries: number;
  damageTaken: number;
  echoesUsed: number;
  completedAt: string;
}
