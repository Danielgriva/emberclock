import type {
  BossId,
  ChapterDef,
  ChapterId,
  ChapterPalette,
  ChapterWaveSpec,
  DestructibleProp,
  DestructiblePropKind,
  EnemyKind,
  MusicMood,
  PuzzlePropKind,
  Rect,
  Vec2,
} from '../types';

export interface ChapterPaletteData extends ChapterPalette {
  bg: string;
  floorTileAlt: string;
  floorGrid: string;
  wallTop: string;
  wallHighlight: string;
  accentSecondary: string;
}

export interface AmbientParticleConfig {
  kind: 'ember' | 'mist' | 'dust' | 'spark' | 'solar_mote';
  color: string;
  secondaryColor: string;
  count: number;
  speed: number;
}

export type ObstacleKind =
  | 'wall'
  | 'pillar'
  | 'foundry_vat'
  | 'aqueduct_canal'
  | 'basalt_block'
  | 'sandstone_ruin'
  | 'dial_pylon';

export interface ChapterObstacle extends Rect {
  id: string;
  kind: ObstacleKind;
  blocksProjectiles: boolean;
}

export interface ChapterPropSpec {
  id: string;
  kind: PuzzlePropKind;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  linkedIds?: readonly string[];
  requireAllLinks?: boolean;
  stasisLockSec?: number;
  sceneId?: string;
  unlockNodeId?: string;
  damage?: number;
  swingRadius?: number;
  periodMs?: number;
  phaseOffset?: number;
}

export interface WaveSpawnEntry {
  kind: EnemyKind;
  x: number;
  y: number;
  delayMs?: number;
  elite?: boolean;
}

export interface ChapterWaveData {
  id: string;
  label: string;
  triggerZone: Rect;
  spawns: readonly WaveSpawnEntry[];
}

export interface ChapterData extends ChapterDef {
  palette: ChapterPaletteData;
  themeLabel: string;
  description: string;
  shrineSceneId: string;
  targetScore: number;
  playerSpawn: Vec2;
  bossSpawn: Vec2;
  bossArena: Rect;
  bossTriggerZone: Rect;
  ambientParticles: AmbientParticleConfig;
  obstacles: readonly ChapterObstacle[];
  props: readonly ChapterPropSpec[];
  waves: readonly ChapterWaveData[];
}

function makePerimeterWalls(prefix: string): ChapterObstacle[] {
  return [
    { id: `${prefix}_wall_n`, x: 0, y: 0, w: 1600, h: 36, kind: 'wall', blocksProjectiles: true },
    { id: `${prefix}_wall_s`, x: 0, y: 964, w: 1600, h: 36, kind: 'wall', blocksProjectiles: true },
    { id: `${prefix}_wall_w`, x: 0, y: 36, w: 36, h: 928, kind: 'wall', blocksProjectiles: true },
    { id: `${prefix}_wall_e`, x: 1564, y: 36, w: 36, h: 928, kind: 'wall', blocksProjectiles: true },
  ];
}

export const CHAPTERS: readonly ChapterData[] = [
  // =========================================================================
  // CHAPTER 1: THE SUNLESS FOUNDRY
  // =========================================================================
  {
    id: 1,
    numberLabel: 'CHAPTER I',
    title: 'The Sunless Foundry',
    subtitle: 'Crucible IV — Slag Basin',
    regionName: 'Lower Foundry District',
    eraLabel: '0 CY — Zero Hour',
    themeLabel: 'Amber Forge / Obsidian Slate',
    description:
      'Reversed blast-furnaces inhale ash while half-tempered automatons march in broken rhythm. Unseal the Crucible Gate and confront Vulkan-09.',
    puzzleSummary: 'Step onto the Crucible Pressure Plate (or pin it with your Echo) to raise the Blast Gate.',
    objectiveText: 'Cross Crucible IV, trigger the Blast Plate, and defeat Vulkan-09.',
    arenaWidth: 1600,
    arenaHeight: 1000,
    playerSpawn: { x: 130, y: 500 },
    bossSpawn: { x: 1390, y: 500 },
    bossArena: { x: 1080, y: 60, w: 480, h: 880 },
    bossTriggerZone: { x: 1100, y: 370, w: 120, h: 260 },
    bossId: 'vulkan',
    musicExplore: 'explore',
    musicCombat: 'combat',
    musicBoss: 'boss',
    parTimeMs: 95_000,
    targetScore: 3400,
    introSceneId: 'ch1_arrival',
    shrineSceneId: 'ch1_shrine',
    preBossSceneId: 'ch1_pre_boss',
    postBossSceneId: 'ch1_post_boss',
    palette: {
      bg: '#14110F',
      ground: '#1E1916',
      groundAccent: '#2B221D',
      floorTileAlt: '#241E1A',
      floorGrid: '#332822',
      wall: '#2D241F',
      wallTop: '#47362D',
      wallHighlight: '#D99B26',
      accent: '#E04F2E',
      accentSecondary: '#D99B26',
      glow: 'rgba(224, 79, 46, 0.22)',
      fog: 'rgba(22, 17, 14, 0.35)',
    },
    ambientParticles: {
      kind: 'ember',
      color: '#F26430',
      secondaryColor: '#F2B830',
      count: 42,
      speed: 28,
    },
    enemyWaves: [
      {
        waveIndex: 0,
        enemies: [
          { kind: 'cinder_automaton', count: 1 },
          { kind: 'gear_hound', count: 2 },
        ],
      },
      {
        waveIndex: 1,
        enemies: [
          { kind: 'cinder_automaton', count: 2 },
          { kind: 'gear_hound', count: 1 },
        ],
      },
    ],
    obstacles: [
      ...makePerimeterWalls('ch1'),
      { id: 'ch1_pil_1', x: 330, y: 210, w: 68, h: 68, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch1_pil_2', x: 330, y: 720, w: 68, h: 68, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch1_vat_n', x: 640, y: 120, w: 120, h: 150, kind: 'foundry_vat', blocksProjectiles: true },
      { id: 'ch1_vat_s', x: 640, y: 730, w: 120, h: 150, kind: 'foundry_vat', blocksProjectiles: true },
      { id: 'ch1_gate_wall_n', x: 1030, y: 36, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch1_gate_wall_s', x: 1030, y: 590, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch1_boss_pil_1', x: 1250, y: 230, w: 56, h: 56, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch1_boss_pil_2', x: 1250, y: 714, w: 56, h: 56, kind: 'pillar', blocksProjectiles: true },
    ],
    props: [
      { id: 'ch1_anvil', kind: 'anvil', x: 185, y: 270, w: 54, h: 44, label: 'Crucible Forge Anvil' },
      {
        id: 'ch1_shrine',
        kind: 'shrine',
        x: 520,
        y: 165,
        w: 56,
        h: 56,
        label: 'Shrine of the First Forge',
        sceneId: 'ch1_shrine',
        unlockNodeId: 'node_first_foundry',
      },
      {
        id: 'ch1_plate_main',
        kind: 'pressure_plate',
        x: 895,
        y: 465,
        w: 72,
        h: 72,
        label: 'Crucible Blast Plate',
        linkedIds: ['ch1_blast_gate'],
      },
      {
        id: 'ch1_blast_gate',
        kind: 'gate',
        x: 1032,
        y: 410,
        w: 36,
        h: 180,
        label: 'Kiln Blast Gate',
        linkedIds: ['ch1_plate_main'],
        requireAllLinks: true,
      },
      { id: 'ch1_lava_1', kind: 'hazard_lava', x: 470, y: 840, w: 150, h: 86, damage: 12 },
      { id: 'ch1_lava_2', kind: 'hazard_lava', x: 800, y: 110, w: 160, h: 82, damage: 12 },
      { id: 'ch1_braz_1', kind: 'brazier', x: 220, y: 420, w: 30, h: 30 },
      { id: 'ch1_braz_2', kind: 'brazier', x: 220, y: 550, w: 30, h: 30 },
      { id: 'ch1_braz_3', kind: 'brazier', x: 985, y: 365, w: 30, h: 30 },
      { id: 'ch1_braz_4', kind: 'brazier', x: 985, y: 605, w: 30, h: 30 },
      { id: 'ch1_braz_5', kind: 'brazier', x: 1475, y: 200, w: 30, h: 30 },
      { id: 'ch1_braz_6', kind: 'brazier', x: 1475, y: 770, w: 30, h: 30 },
    ],
    waves: [
      {
        id: 'ch1_wave_1',
        label: 'Foundry Vanguard',
        triggerZone: { x: 240, y: 220, w: 220, h: 560 },
        spawns: [
          { kind: 'cinder_automaton', x: 470, y: 440 },
          { kind: 'gear_hound', x: 520, y: 590, delayMs: 250 },
          { kind: 'gear_hound', x: 540, y: 360, delayMs: 450 },
        ],
      },
      {
        id: 'ch1_wave_2',
        label: 'Crucible Watch',
        triggerZone: { x: 640, y: 260, w: 260, h: 480 },
        spawns: [
          { kind: 'cinder_automaton', x: 860, y: 370 },
          { kind: 'cinder_automaton', x: 860, y: 630, delayMs: 300 },
          { kind: 'gear_hound', x: 940, y: 500, delayMs: 500 },
        ],
      },
    ],
  },

  // =========================================================================
  // CHAPTER 2: THE VERDIGRIS AQUEDUCTS
  // =========================================================================
  {
    id: 2,
    numberLabel: 'CHAPTER II',
    title: 'The Verdigris Aqueducts',
    subtitle: 'Clepsydra Sluiceways',
    regionName: 'Copper Canal Terraces',
    eraLabel: '0 CY — The Still Cascade',
    themeLabel: 'Oxidized Copper / Sunlit Limestone',
    description:
      'Suspended waterfalls hang like glass over oxidized copper spans. Freeze the spinning Sluice Gears in Chrono Stasis to break Sister Maren’s seal.',
    puzzleSummary: 'Cast Chrono Stasis [Q] on both spinning Sluice Gears to lock the Aqueduct Gate open.',
    objectiveText: 'Freeze both Sluice Chrono-Gears and vanquish Sister Maren.',
    arenaWidth: 1600,
    arenaHeight: 1000,
    playerSpawn: { x: 125, y: 500 },
    bossSpawn: { x: 1385, y: 500 },
    bossArena: { x: 1080, y: 60, w: 480, h: 880 },
    bossTriggerZone: { x: 1100, y: 370, w: 120, h: 260 },
    bossId: 'maren',
    musicExplore: 'explore',
    musicCombat: 'combat',
    musicBoss: 'boss',
    parTimeMs: 110_000,
    targetScore: 4400,
    introSceneId: 'ch2_arrival',
    shrineSceneId: 'ch2_shrine',
    preBossSceneId: 'ch2_pre_boss',
    postBossSceneId: 'ch2_post_boss',
    palette: {
      bg: '#131C1B',
      ground: '#1B2826',
      groundAccent: '#253835',
      floorTileAlt: '#22312E',
      floorGrid: '#2F4642',
      wall: '#283A37',
      wallTop: '#41615B',
      wallHighlight: '#C8A26A',
      accent: '#2E9E8F',
      accentSecondary: '#C8A26A',
      glow: 'rgba(46, 158, 143, 0.22)',
      fog: 'rgba(18, 30, 28, 0.32)',
    },
    ambientParticles: {
      kind: 'mist',
      color: '#48C4B2',
      secondaryColor: '#C8A26A',
      count: 46,
      speed: 18,
    },
    enemyWaves: [
      {
        waveIndex: 0,
        enemies: [
          { kind: 'aqueduct_lancer', count: 2 },
          { kind: 'chronomancer_acolyte', count: 1 },
        ],
      },
      {
        waveIndex: 1,
        enemies: [
          { kind: 'chronomancer_acolyte', count: 2 },
          { kind: 'aqueduct_lancer', count: 1 },
          { kind: 'gear_hound', count: 1 },
        ],
      },
    ],
    obstacles: [
      ...makePerimeterWalls('ch2'),
      { id: 'ch2_canal_1', x: 350, y: 120, w: 96, h: 220, kind: 'aqueduct_canal', blocksProjectiles: false },
      { id: 'ch2_canal_2', x: 350, y: 660, w: 96, h: 220, kind: 'aqueduct_canal', blocksProjectiles: false },
      { id: 'ch2_pil_center', x: 650, y: 455, w: 80, h: 90, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch2_gate_wall_n', x: 1030, y: 36, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch2_gate_wall_s', x: 1030, y: 590, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch2_boss_pil_1', x: 1235, y: 250, w: 54, h: 54, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch2_boss_pil_2', x: 1235, y: 696, w: 54, h: 54, kind: 'pillar', blocksProjectiles: true },
    ],
    props: [
      { id: 'ch2_anvil', kind: 'anvil', x: 175, y: 740, w: 54, h: 44, label: 'Verdigris Field Anvil' },
      {
        id: 'ch2_shrine',
        kind: 'shrine',
        x: 525,
        y: 810,
        w: 56,
        h: 56,
        label: 'Shrine of the Drowned Second',
        sceneId: 'ch2_shrine',
        unlockNodeId: 'node_clepsydra_choir',
      },
      {
        id: 'ch2_gear_n',
        kind: 'chrono_gear',
        x: 870,
        y: 325,
        w: 64,
        h: 64,
        label: 'North Sluice Gear',
        linkedIds: ['ch2_sluice_gate'],
        stasisLockSec: 7.5,
      },
      {
        id: 'ch2_gear_s',
        kind: 'chrono_gear',
        x: 870,
        y: 610,
        w: 64,
        h: 64,
        label: 'South Sluice Gear',
        linkedIds: ['ch2_sluice_gate'],
        stasisLockSec: 7.5,
      },
      {
        id: 'ch2_sluice_gate',
        kind: 'gate',
        x: 1032,
        y: 410,
        w: 36,
        h: 180,
        label: 'Clepsydra Sluice Gate',
        linkedIds: ['ch2_gear_n', 'ch2_gear_s'],
        requireAllLinks: true,
      },
      { id: 'ch2_braz_1', kind: 'brazier', x: 240, y: 380, w: 30, h: 30 },
      { id: 'ch2_braz_2', kind: 'brazier', x: 240, y: 590, w: 30, h: 30 },
      { id: 'ch2_braz_3', kind: 'brazier', x: 980, y: 365, w: 30, h: 30 },
      { id: 'ch2_braz_4', kind: 'brazier', x: 980, y: 605, w: 30, h: 30 },
      { id: 'ch2_braz_5', kind: 'brazier', x: 1475, y: 240, w: 30, h: 30 },
      { id: 'ch2_braz_6', kind: 'brazier', x: 1475, y: 730, w: 30, h: 30 },
    ],
    waves: [
      {
        id: 'ch2_wave_1',
        label: 'Sluice Patrol',
        triggerZone: { x: 230, y: 200, w: 220, h: 600 },
        spawns: [
          { kind: 'aqueduct_lancer', x: 520, y: 390 },
          { kind: 'aqueduct_lancer', x: 520, y: 610, delayMs: 250 },
          { kind: 'chronomancer_acolyte', x: 610, y: 500, delayMs: 500 },
        ],
      },
      {
        id: 'ch2_wave_2',
        label: 'Choir Keepers',
        triggerZone: { x: 660, y: 180, w: 250, h: 640 },
        spawns: [
          { kind: 'chronomancer_acolyte', x: 920, y: 260 },
          { kind: 'chronomancer_acolyte', x: 920, y: 740, delayMs: 250 },
          { kind: 'aqueduct_lancer', x: 840, y: 500, delayMs: 350 },
          { kind: 'gear_hound', x: 780, y: 360, delayMs: 550 },
        ],
      },
    ],
  },

  // =========================================================================
  // CHAPTER 3: THE OBSIDIAN SPIRE
  // =========================================================================
  {
    id: 3,
    numberLabel: 'CHAPTER III',
    title: 'The Obsidian Spire',
    subtitle: 'Escapement Shaft & Parapet',
    regionName: 'Basalt Pendulum Tower',
    eraLabel: '0 CY — The Twelve-Second Beat',
    themeLabel: 'Basalt Charcoal / Burnished Gold',
    description:
      'Razor-edged pendulums bisect narrow basalt halls. Use Echo Rewind to weight twin counterplates at once and challenge Archon Vex.',
    puzzleSummary: 'Use Echo Rewind [E] so you and your Echo Clone hold both Balance Plates simultaneously.',
    objectiveText: 'Survive the sweeping pendulums, unlock the Parapet Gate, and duel Archon Vex.',
    arenaWidth: 1600,
    arenaHeight: 1000,
    playerSpawn: { x: 120, y: 500 },
    bossSpawn: { x: 1385, y: 500 },
    bossArena: { x: 1080, y: 60, w: 480, h: 880 },
    bossTriggerZone: { x: 1100, y: 370, w: 120, h: 260 },
    bossId: 'vex',
    musicExplore: 'explore',
    musicCombat: 'combat',
    musicBoss: 'boss',
    parTimeMs: 125_000,
    targetScore: 5600,
    introSceneId: 'ch3_arrival',
    shrineSceneId: 'ch3_shrine',
    preBossSceneId: 'ch3_pre_boss',
    postBossSceneId: 'ch3_post_boss',
    palette: {
      bg: '#121114',
      ground: '#1B191E',
      groundAccent: '#27232C',
      floorTileAlt: '#211F25',
      floorGrid: '#342F3A',
      wall: '#26232B',
      wallTop: '#3E3947',
      wallHighlight: '#D99B26',
      accent: '#D99B26',
      accentSecondary: '#B83B2A',
      glow: 'rgba(217, 155, 38, 0.2)',
      fog: 'rgba(18, 16, 22, 0.36)',
    },
    ambientParticles: {
      kind: 'spark',
      color: '#D99B26',
      secondaryColor: '#E04F2E',
      count: 38,
      speed: 34,
    },
    enemyWaves: [
      {
        waveIndex: 0,
        enemies: [
          { kind: 'shielded_sentinel', count: 1 },
          { kind: 'pendulum_drone', count: 2 },
        ],
      },
      {
        waveIndex: 1,
        enemies: [
          { kind: 'shielded_sentinel', count: 1, elite: true },
          { kind: 'ember_mortar', count: 2 },
          { kind: 'pendulum_drone', count: 1 },
        ],
      },
    ],
    obstacles: [
      ...makePerimeterWalls('ch3'),
      { id: 'ch3_blk_1', x: 340, y: 330, w: 74, h: 120, kind: 'basalt_block', blocksProjectiles: true },
      { id: 'ch3_blk_2', x: 340, y: 550, w: 74, h: 120, kind: 'basalt_block', blocksProjectiles: true },
      { id: 'ch3_blk_3', x: 680, y: 450, w: 68, h: 100, kind: 'basalt_block', blocksProjectiles: true },
      { id: 'ch3_gate_wall_n', x: 1030, y: 36, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch3_gate_wall_s', x: 1030, y: 590, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch3_boss_pil_1', x: 1200, y: 175, w: 48, h: 48, kind: 'pillar', blocksProjectiles: true },
      { id: 'ch3_boss_pil_2', x: 1200, y: 777, w: 48, h: 48, kind: 'pillar', blocksProjectiles: true },
    ],
    props: [
      { id: 'ch3_anvil', kind: 'anvil', x: 170, y: 210, w: 54, h: 44, label: 'Spire Armorer Anvil' },
      {
        id: 'ch3_shrine',
        kind: 'shrine',
        x: 525,
        y: 155,
        w: 56,
        h: 56,
        label: 'Shrine of the Severed Minute',
        sceneId: 'ch3_shrine',
        unlockNodeId: 'node_vex_challenge',
      },
      {
        id: 'ch3_pend_1',
        kind: 'hazard_pendulum',
        x: 540,
        y: 500,
        w: 36,
        h: 36,
        label: 'Great Pendulum Blade',
        damage: 18,
        swingRadius: 145,
        periodMs: 2800,
        phaseOffset: 0,
      },
      {
        id: 'ch3_pend_2',
        kind: 'hazard_pendulum',
        x: 845,
        y: 500,
        w: 36,
        h: 36,
        label: 'Counterweight Blade',
        damage: 18,
        swingRadius: 135,
        periodMs: 2600,
        phaseOffset: Math.PI,
      },
      {
        id: 'ch3_plate_n',
        kind: 'pressure_plate',
        x: 870,
        y: 235,
        w: 72,
        h: 72,
        label: 'North Balance Plate',
        linkedIds: ['ch3_spire_gate'],
      },
      {
        id: 'ch3_plate_s',
        kind: 'pressure_plate',
        x: 870,
        y: 695,
        w: 72,
        h: 72,
        label: 'South Balance Plate',
        linkedIds: ['ch3_spire_gate'],
      },
      {
        id: 'ch3_spire_gate',
        kind: 'gate',
        x: 1032,
        y: 410,
        w: 36,
        h: 180,
        label: 'Parapet Gate',
        linkedIds: ['ch3_plate_n', 'ch3_plate_s'],
        requireAllLinks: true,
      },
      { id: 'ch3_braz_1', kind: 'brazier', x: 230, y: 420, w: 30, h: 30 },
      { id: 'ch3_braz_2', kind: 'brazier', x: 230, y: 550, w: 30, h: 30 },
      { id: 'ch3_braz_3', kind: 'brazier', x: 985, y: 365, w: 30, h: 30 },
      { id: 'ch3_braz_4', kind: 'brazier', x: 985, y: 605, w: 30, h: 30 },
      { id: 'ch3_braz_5', kind: 'brazier', x: 1480, y: 180, w: 30, h: 30 },
      { id: 'ch3_braz_6', kind: 'brazier', x: 1480, y: 790, w: 30, h: 30 },
    ],
    waves: [
      {
        id: 'ch3_wave_1',
        label: 'Pendulum Phalanx',
        triggerZone: { x: 240, y: 180, w: 220, h: 640 },
        spawns: [
          { kind: 'shielded_sentinel', x: 485, y: 440 },
          { kind: 'pendulum_drone', x: 560, y: 310, delayMs: 250 },
          { kind: 'pendulum_drone', x: 560, y: 690, delayMs: 400 },
        ],
      },
      {
        id: 'ch3_wave_2',
        label: 'Spire Garrison',
        triggerZone: { x: 660, y: 180, w: 260, h: 640 },
        spawns: [
          { kind: 'shielded_sentinel', x: 820, y: 350, elite: true },
          { kind: 'ember_mortar', x: 940, y: 180, delayMs: 250 },
          { kind: 'ember_mortar', x: 940, y: 800, delayMs: 350 },
          { kind: 'pendulum_drone', x: 910, y: 500, delayMs: 550 },
        ],
      },
    ],
  },

  // =========================================================================
  // CHAPTER 4: THE SHATTERED OBSERVATORY
  // =========================================================================
  {
    id: 4,
    numberLabel: 'CHAPTER IV',
    title: 'The Shattered Observatory',
    subtitle: 'Astrolabe Terrace — Totality Rim',
    regionName: 'Upper Meridian Dome',
    eraLabel: '0 CY — Bronze Eclipse',
    themeLabel: 'Sunlit Sandstone / Eclipse Vermilion',
    description:
      'Cracked sandstone bridges hang directly beneath the burning Bronze Eclipse. Combine Chrono Stasis and Echo Rewind to breach the Eclipse Vault.',
    puzzleSummary: 'Freeze the Astrolabe Chrono-Gear [Q] AND weight the Vault Plate to unseal the Eclipse Engine.',
    objectiveText: 'Break the Observatory defense grid and destroy The Eclipse Engine.',
    arenaWidth: 1600,
    arenaHeight: 1000,
    playerSpawn: { x: 120, y: 500 },
    bossSpawn: { x: 1380, y: 500 },
    bossArena: { x: 1080, y: 60, w: 480, h: 880 },
    bossTriggerZone: { x: 1100, y: 370, w: 120, h: 260 },
    bossId: 'eclipse_engine',
    musicExplore: 'explore',
    musicCombat: 'combat',
    musicBoss: 'boss',
    parTimeMs: 135_000,
    targetScore: 6800,
    introSceneId: 'ch4_arrival',
    shrineSceneId: 'ch4_shrine',
    preBossSceneId: 'ch4_pre_boss',
    postBossSceneId: 'ch4_post_boss',
    palette: {
      bg: '#1E1612',
      ground: '#2B201A',
      groundAccent: '#3B2C24',
      floorTileAlt: '#332720',
      floorGrid: '#4B3A2E',
      wall: '#3E2F25',
      wallTop: '#644C3B',
      wallHighlight: '#E04F2E',
      accent: '#E04F2E',
      accentSecondary: '#C8A26A',
      glow: 'rgba(224, 79, 46, 0.24)',
      fog: 'rgba(32, 20, 15, 0.34)',
    },
    ambientParticles: {
      kind: 'dust',
      color: '#E04F2E',
      secondaryColor: '#D4B07A',
      count: 48,
      speed: 24,
    },
    enemyWaves: [
      {
        waveIndex: 0,
        enemies: [
          { kind: 'rift_stalker', count: 2 },
          { kind: 'eclipse_turret', count: 1 },
        ],
      },
      {
        waveIndex: 1,
        enemies: [
          { kind: 'eclipse_turret', count: 2 },
          { kind: 'rift_stalker', count: 1, elite: true },
          { kind: 'shielded_sentinel', count: 1 },
          { kind: 'chronomancer_acolyte', count: 1 },
        ],
      },
    ],
    obstacles: [
      ...makePerimeterWalls('ch4'),
      { id: 'ch4_ruin_1', x: 320, y: 180, w: 80, h: 110, kind: 'sandstone_ruin', blocksProjectiles: true },
      { id: 'ch4_ruin_2', x: 320, y: 710, w: 80, h: 110, kind: 'sandstone_ruin', blocksProjectiles: true },
      { id: 'ch4_ruin_3', x: 640, y: 240, w: 68, h: 68, kind: 'sandstone_ruin', blocksProjectiles: true },
      { id: 'ch4_ruin_4', x: 640, y: 690, w: 68, h: 68, kind: 'sandstone_ruin', blocksProjectiles: true },
      { id: 'ch4_gate_wall_n', x: 1030, y: 36, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch4_gate_wall_s', x: 1030, y: 590, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch4_boss_pil_1', x: 1230, y: 280, w: 54, h: 54, kind: 'sandstone_ruin', blocksProjectiles: true },
      { id: 'ch4_boss_pil_2', x: 1230, y: 666, w: 54, h: 54, kind: 'sandstone_ruin', blocksProjectiles: true },
    ],
    props: [
      { id: 'ch4_anvil', kind: 'anvil', x: 170, y: 750, w: 54, h: 44, label: 'Observatory Brass Anvil' },
      {
        id: 'ch4_shrine',
        kind: 'shrine',
        x: 500,
        y: 820,
        w: 56,
        h: 56,
        label: 'Shrine of the Stolen Noon',
        sceneId: 'ch4_shrine',
        unlockNodeId: 'node_stolen_noon',
      },
      {
        id: 'ch4_gear_vault',
        kind: 'chrono_gear',
        x: 845,
        y: 265,
        w: 64,
        h: 64,
        label: 'Astrolabe Pinion Gear',
        linkedIds: ['ch4_eclipse_gate'],
        stasisLockSec: 8,
      },
      {
        id: 'ch4_plate_vault',
        kind: 'pressure_plate',
        x: 845,
        y: 675,
        w: 72,
        h: 72,
        label: 'Meridian Vault Plate',
        linkedIds: ['ch4_eclipse_gate'],
      },
      {
        id: 'ch4_eclipse_gate',
        kind: 'gate',
        x: 1032,
        y: 410,
        w: 36,
        h: 180,
        label: 'Eclipse Vault Gate',
        linkedIds: ['ch4_gear_vault', 'ch4_plate_vault'],
        requireAllLinks: true,
      },
      {
        id: 'ch4_pend_1',
        kind: 'hazard_pendulum',
        x: 720,
        y: 500,
        w: 36,
        h: 36,
        label: 'Astrolabe Arm',
        damage: 20,
        swingRadius: 140,
        periodMs: 2500,
        phaseOffset: 0.7,
      },
      { id: 'ch4_lava_1', kind: 'hazard_lava', x: 465, y: 110, w: 145, h: 80, damage: 15 },
      { id: 'ch4_lava_2', kind: 'hazard_lava', x: 760, y: 840, w: 165, h: 80, damage: 15 },
      { id: 'ch4_braz_1', kind: 'brazier', x: 225, y: 400, w: 30, h: 30 },
      { id: 'ch4_braz_2', kind: 'brazier', x: 225, y: 570, w: 30, h: 30 },
      { id: 'ch4_braz_3', kind: 'brazier', x: 985, y: 365, w: 30, h: 30 },
      { id: 'ch4_braz_4', kind: 'brazier', x: 985, y: 605, w: 30, h: 30 },
      { id: 'ch4_braz_5', kind: 'brazier', x: 1475, y: 200, w: 30, h: 30 },
      { id: 'ch4_braz_6', kind: 'brazier', x: 1475, y: 770, w: 30, h: 30 },
    ],
    waves: [
      {
        id: 'ch4_wave_1',
        label: 'Totality Ambush',
        triggerZone: { x: 230, y: 180, w: 220, h: 640 },
        spawns: [
          { kind: 'rift_stalker', x: 495, y: 380 },
          { kind: 'rift_stalker', x: 495, y: 620, delayMs: 250 },
          { kind: 'eclipse_turret', x: 605, y: 500, delayMs: 350 },
        ],
      },
      {
        id: 'ch4_wave_2',
        label: 'Observatory Defense Grid',
        triggerZone: { x: 640, y: 180, w: 260, h: 640 },
        spawns: [
          { kind: 'eclipse_turret', x: 930, y: 220 },
          { kind: 'eclipse_turret', x: 930, y: 780, delayMs: 200 },
          { kind: 'rift_stalker', x: 840, y: 500, delayMs: 350, elite: true },
          { kind: 'shielded_sentinel', x: 870, y: 420, delayMs: 500 },
          { kind: 'chronomancer_acolyte', x: 945, y: 580, delayMs: 650 },
        ],
      },
    ],
  },

  // =========================================================================
  // CHAPTER 5: THE ZERO HOUR SANCTUM
  // =========================================================================
  {
    id: 5,
    numberLabel: 'CHAPTER V',
    title: 'The Zero Hour Sanctum',
    subtitle: 'Heart of the Great Sundial — 11:59:59',
    regionName: 'Zenith Dial Spire',
    eraLabel: '0 CY — The Final Second',
    themeLabel: 'Solar Gold / Void Obsidian',
    description:
      'Suspended above an ember abyss sits the gilded face of the Great Sundial. Break the final Sanctum seal and face Chronarch Solis, The Unwound God.',
    puzzleSummary: 'Freeze the Meridian Gear [Q] and step onto the Sanctum Plate to unseal Chronarch Solis’s Dial.',
    objectiveText: 'Ascend the Great Dial and defeat Chronarch Solis across all 3 Phases.',
    arenaWidth: 1600,
    arenaHeight: 1000,
    playerSpawn: { x: 120, y: 500 },
    bossSpawn: { x: 1390, y: 500 },
    bossArena: { x: 1080, y: 60, w: 480, h: 880 },
    bossTriggerZone: { x: 1100, y: 370, w: 120, h: 260 },
    bossId: 'solis',
    musicExplore: 'explore',
    musicCombat: 'combat',
    musicBoss: 'boss',
    parTimeMs: 155_000,
    targetScore: 9000,
    introSceneId: 'ch5_arrival',
    shrineSceneId: 'ch5_shrine',
    preBossSceneId: 'ch5_pre_boss',
    postBossSceneId: 'ch5_post_boss',
    palette: {
      bg: '#100E0C',
      ground: '#1A1612',
      groundAccent: '#2A2218',
      floorTileAlt: '#211C15',
      floorGrid: '#3F321E',
      wall: '#241D14',
      wallTop: '#4F3E21',
      wallHighlight: '#F2B830',
      accent: '#F2B830',
      accentSecondary: '#E04F2E',
      glow: 'rgba(242, 184, 48, 0.24)',
      fog: 'rgba(14, 12, 10, 0.3)',
    },
    ambientParticles: {
      kind: 'solar_mote',
      color: '#F7D26A',
      secondaryColor: '#E04F2E',
      count: 54,
      speed: 26,
    },
    enemyWaves: [
      {
        waveIndex: 0,
        enemies: [
          { kind: 'gilded_templar', count: 2 },
          { kind: 'chronomancer_acolyte', count: 1 },
        ],
      },
      {
        waveIndex: 1,
        enemies: [
          { kind: 'gilded_templar', count: 1, elite: true },
          { kind: 'rift_stalker', count: 2 },
          { kind: 'eclipse_turret', count: 1 },
          { kind: 'ember_mortar', count: 1 },
        ],
      },
    ],
    obstacles: [
      ...makePerimeterWalls('ch5'),
      { id: 'ch5_pyl_1', x: 350, y: 240, w: 64, h: 64, kind: 'dial_pylon', blocksProjectiles: true },
      { id: 'ch5_pyl_2', x: 350, y: 696, w: 64, h: 64, kind: 'dial_pylon', blocksProjectiles: true },
      { id: 'ch5_pyl_3', x: 650, y: 340, w: 56, h: 56, kind: 'dial_pylon', blocksProjectiles: true },
      { id: 'ch5_pyl_4', x: 650, y: 604, w: 56, h: 56, kind: 'dial_pylon', blocksProjectiles: true },
      { id: 'ch5_gate_wall_n', x: 1030, y: 36, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch5_gate_wall_s', x: 1030, y: 590, w: 40, h: 374, kind: 'wall', blocksProjectiles: true },
      { id: 'ch5_boss_pil_1', x: 1215, y: 210, w: 46, h: 46, kind: 'dial_pylon', blocksProjectiles: true },
      { id: 'ch5_boss_pil_2', x: 1215, y: 744, w: 46, h: 46, kind: 'dial_pylon', blocksProjectiles: true },
    ],
    props: [
      { id: 'ch5_anvil', kind: 'anvil', x: 175, y: 255, w: 54, h: 44, label: 'Sanctum Master Anvil' },
      {
        id: 'ch5_shrine',
        kind: 'shrine',
        x: 500,
        y: 150,
        w: 56,
        h: 56,
        label: 'Shrine of the Last Second',
        sceneId: 'ch5_shrine',
        unlockNodeId: 'node_sanctum_ascent',
      },
      {
        id: 'ch5_gear_meridian',
        kind: 'chrono_gear',
        x: 865,
        y: 340,
        w: 64,
        h: 64,
        label: 'Meridian Escapement Gear',
        linkedIds: ['ch5_sanctum_gate'],
        stasisLockSec: 8.5,
      },
      {
        id: 'ch5_plate_sanctum',
        kind: 'pressure_plate',
        x: 865,
        y: 600,
        w: 72,
        h: 72,
        label: 'Zero Hour Threshold Plate',
        linkedIds: ['ch5_sanctum_gate'],
      },
      {
        id: 'ch5_sanctum_gate',
        kind: 'gate',
        x: 1032,
        y: 410,
        w: 36,
        h: 180,
        label: 'Sanctum Dial Gate',
        linkedIds: ['ch5_gear_meridian', 'ch5_plate_sanctum'],
        requireAllLinks: true,
      },
      {
        id: 'ch5_pend_1',
        kind: 'hazard_pendulum',
        x: 525,
        y: 500,
        w: 36,
        h: 36,
        label: 'Sanctum Sweep Hand',
        damage: 22,
        swingRadius: 150,
        periodMs: 2400,
        phaseOffset: 0,
      },
      { id: 'ch5_lava_1', kind: 'hazard_lava', x: 740, y: 110, w: 155, h: 76, damage: 16 },
      { id: 'ch5_lava_2', kind: 'hazard_lava', x: 740, y: 814, w: 155, h: 76, damage: 16 },
      { id: 'ch5_braz_1', kind: 'brazier', x: 225, y: 415, w: 30, h: 30 },
      { id: 'ch5_braz_2', kind: 'brazier', x: 225, y: 555, w: 30, h: 30 },
      { id: 'ch5_braz_3', kind: 'brazier', x: 985, y: 365, w: 30, h: 30 },
      { id: 'ch5_braz_4', kind: 'brazier', x: 985, y: 605, w: 30, h: 30 },
      { id: 'ch5_braz_5', kind: 'brazier', x: 1485, y: 185, w: 30, h: 30 },
      { id: 'ch5_braz_6', kind: 'brazier', x: 1485, y: 785, w: 30, h: 30 },
    ],
    waves: [
      {
        id: 'ch5_wave_1',
        label: 'Honor Guard of Noon',
        triggerZone: { x: 230, y: 180, w: 220, h: 640 },
        spawns: [
          { kind: 'gilded_templar', x: 505, y: 380 },
          { kind: 'gilded_templar', x: 505, y: 620, delayMs: 300 },
          { kind: 'chronomancer_acolyte', x: 610, y: 500, delayMs: 450 },
        ],
      },
      {
        id: 'ch5_wave_2',
        label: 'Zero Hour Vanguard',
        triggerZone: { x: 640, y: 180, w: 260, h: 640 },
        spawns: [
          { kind: 'gilded_templar', x: 865, y: 495, elite: true },
          { kind: 'rift_stalker', x: 800, y: 320, delayMs: 250 },
          { kind: 'rift_stalker', x: 800, y: 680, delayMs: 350 },
          { kind: 'eclipse_turret', x: 950, y: 240, delayMs: 450 },
          { kind: 'ember_mortar', x: 950, y: 760, delayMs: 550 },
        ],
      },
    ],
  },
];

export interface ChapterDestructibleSpec {
  id: string;
  kind: DestructiblePropKind;
  x: number;
  y: number;
  radius?: number;
  hp?: number;
  shardDrop?: number;
  healDrop?: number;
  explosive?: boolean;
  explosionRadius?: number;
  explosionDamage?: number;
}

export const CHAPTER_DESTRUCTIBLES: Readonly<Record<ChapterId, readonly ChapterDestructibleSpec[]>> = {
  1: [
    { id: 'ch1_urn_1', kind: 'brass_urn', x: 240, y: 310, shardDrop: 10, healDrop: 0 },
    { id: 'ch1_cask_1', kind: 'ember_cask', x: 430, y: 460, explosive: true, shardDrop: 8 },
    { id: 'ch1_urn_2', kind: 'brass_urn', x: 560, y: 740, shardDrop: 12, healDrop: 14 },
    { id: 'ch1_cask_2', kind: 'ember_cask', x: 760, y: 360, explosive: true, shardDrop: 10 },
    { id: 'ch1_cask_3', kind: 'ember_cask', x: 890, y: 650, explosive: true, shardDrop: 10 },
    { id: 'ch1_urn_3', kind: 'brass_urn', x: 1040, y: 240, shardDrop: 14, healDrop: 16 },
  ],
  2: [
    { id: 'ch2_urn_1', kind: 'brass_urn', x: 250, y: 680, shardDrop: 12, healDrop: 14 },
    { id: 'ch2_cask_1', kind: 'ember_cask', x: 490, y: 420, explosive: true, shardDrop: 10 },
    { id: 'ch2_urn_2', kind: 'brass_urn', x: 640, y: 260, shardDrop: 14, healDrop: 0 },
    { id: 'ch2_cask_2', kind: 'ember_cask', x: 810, y: 580, explosive: true, shardDrop: 12 },
    { id: 'ch2_urn_3', kind: 'brass_urn', x: 960, y: 770, shardDrop: 14, healDrop: 16 },
    { id: 'ch2_cask_3', kind: 'ember_cask', x: 1120, y: 350, explosive: true, shardDrop: 12 },
  ],
  3: [
    { id: 'ch3_cask_1', kind: 'ember_cask', x: 310, y: 390, explosive: true, shardDrop: 12 },
    { id: 'ch3_urn_1', kind: 'brass_urn', x: 450, y: 720, shardDrop: 14, healDrop: 16 },
    { id: 'ch3_cask_2', kind: 'ember_cask', x: 690, y: 490, explosive: true, shardDrop: 12 },
    { id: 'ch3_urn_2', kind: 'brass_urn', x: 840, y: 250, shardDrop: 16, healDrop: 0 },
    { id: 'ch3_cask_3', kind: 'ember_cask', x: 980, y: 630, explosive: true, shardDrop: 14 },
    { id: 'ch3_urn_3', kind: 'brass_urn', x: 1110, y: 340, shardDrop: 16, healDrop: 18 },
  ],
  4: [
    { id: 'ch4_urn_1', kind: 'brass_urn', x: 260, y: 350, shardDrop: 16, healDrop: 16 },
    { id: 'ch4_cask_1', kind: 'ember_cask', x: 520, y: 520, explosive: true, shardDrop: 14 },
    { id: 'ch4_urn_2', kind: 'brass_urn', x: 680, y: 760, shardDrop: 18, healDrop: 0 },
    { id: 'ch4_cask_2', kind: 'ember_cask', x: 850, y: 380, explosive: true, shardDrop: 14 },
    { id: 'ch4_cask_3', kind: 'ember_cask', x: 1020, y: 610, explosive: true, shardDrop: 16 },
    { id: 'ch4_urn_3', kind: 'brass_urn', x: 1130, y: 270, shardDrop: 18, healDrop: 20 },
  ],
  5: [
    { id: 'ch5_urn_1', kind: 'brass_urn', x: 290, y: 320, shardDrop: 18, healDrop: 18 },
    { id: 'ch5_cask_1', kind: 'ember_cask', x: 480, y: 540, explosive: true, shardDrop: 16 },
    { id: 'ch5_urn_2', kind: 'brass_urn', x: 660, y: 720, shardDrop: 20, healDrop: 18 },
    { id: 'ch5_cask_2', kind: 'ember_cask', x: 810, y: 370, explosive: true, shardDrop: 16 },
    { id: 'ch5_cask_3', kind: 'ember_cask', x: 960, y: 560, explosive: true, shardDrop: 18 },
    { id: 'ch5_urn_3', kind: 'brass_urn', x: 1080, y: 280, shardDrop: 22, healDrop: 22 },
  ],
};

export function createChapterDestructibles(chapterId: ChapterId): DestructibleProp[] {
  const specs = CHAPTER_DESTRUCTIBLES[chapterId] ?? [];
  return specs.map((spec) => {
    const isCask = spec.kind === 'ember_cask';
    const maxHp = spec.hp ?? (isCask ? 18 : 14);
    return {
      id: spec.id,
      kind: spec.kind,
      pos: { x: spec.x, y: spec.y },
      radius: spec.radius ?? (isCask ? 17 : 14),
      hp: maxHp,
      maxHp,
      destroyed: false,
      broken: false,
      hitFlashTimer: 0,
      shardDrop: spec.shardDrop ?? (isCask ? 10 : 12),
      healDrop: spec.healDrop ?? 0,
      explosive: spec.explosive ?? isCask,
      explosionRadius: spec.explosionRadius ?? (isCask ? 115 : 0),
      explosionDamage: spec.explosionDamage ?? (isCask ? 46 : 0),
    };
  });
}

export const CHAPTER_BY_ID: Readonly<Record<ChapterId, ChapterData>> = {
  1: CHAPTERS[0],
  2: CHAPTERS[1],
  3: CHAPTERS[2],
  4: CHAPTERS[3],
  5: CHAPTERS[4],
};

export function getChapterById(id: ChapterId): ChapterData {
  return CHAPTER_BY_ID[id];
}

export type {
  BossId,
  ChapterDef,
  ChapterId,
  ChapterPalette,
  ChapterWaveSpec,
  DestructibleProp,
  DestructiblePropKind,
  EnemyKind,
  MusicMood,
  PuzzlePropKind,
  Rect,
  Vec2,
};
