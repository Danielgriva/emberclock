/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Master GameController — Integrates Rendering, VFX, Web Audio, Combat AI,
 * ChronoSystem (Stasis & Echo Rewind), PuzzleSystem, Progression, Story,
 * Save/Cloud Persistence, Boss Rush, and UI Shell at a crisp 60fps.
 */

import { audioEngine, type AudioEngine, type MusicMood } from '../audio';
import {
  PlayerCombatSystem,
  applyPlayerDamage,
  createBoss,
  createEnemy,
  createPlayerState,
  createRelicRuntimeState,
  detonateStasisTarget,
  getComboRank,
  getShardGainMultiplier,
  resetBossRuntime,
  resetEnemyAIState,
  resetRelicRuntimeState,
  syncPlayerRelicCaps,
  updateBossAI,
  updateEnemiesAI,
  updateProjectiles,
  updateRelicRuntime,
  type ActiveBossBeam,
  type ChronoDodgeInfo,
  type HeavyCleaveInfo,
  type ObstacleRect,
  type RelicRuntimeState,
} from '../combat';
import {
  ACHIEVEMENTS,
  BESTIARY_BY_ID,
  CHAPTER_BY_ID,
  RELIC_BY_ID,
  getDialogueSceneById,
  getEndingByPath,
  resolveEndingId,
  type ChapterData,
  type DialogueChoiceData,
  type DialogueSceneData,
  type EndingId,
  type UpgradeTrackId,
} from '../data';
import {
  ChronoSystem,
  InputManager,
  ProgressionSystem,
  PuzzleSystem,
  buildAchievementStatsFromSave,
  clampToWorldBounds,
  getUpgradeCost,
  rectContainsPoint,
  resolveCircleObstacles,
  type AchievementEvalStats,
  type CameraTransform,
  type ChronoEvent,
  type EffectivePlayerStats,
  type PuzzleEvent,
} from '../engine';
import {
  MinimapRenderer,
  WorldRenderer,
  type ChronoEchoWorldMarker,
  type ObstacleRenderItem,
  type WorldInteractPrompt,
} from '../render';
import {
  chronoAgentClient,
  createFreshSaveSlot,
  saveManager,
  type SaveSlotKey,
} from '../services';
import type {
  AgentConnectionStatus,
  BossId,
  BossState,
  BuildPresetRecord,
  ChapterId,
  ChronoNexusState,
  ChronoPath,
  ComboRank,
  EnemyKind,
  EnemyState,
  GameMode,
  GameSettings,
  LightSource,
  PlayerChronicleState,
  PlayerState,
  Projectile,
  Rect,
  RunSummary,
  SaveRevisionSummary,
  SaveSlotData,
  StasisField,
  TouchControlsMode,
  Vec2,
} from '../types';
import {
  UIManager,
  type ActiveOverlay,
  type BossHudState,
  type BuildPresetView,
  type ChronoEchoView,
  type ChronoNexusWorldState,
  type ChronoOracleQuery,
  type CodexStateSnapshot,
  type DailyLeaderboardRow,
  type ForgeStateSnapshot,
  type HudStateSnapshot,
  type PlayerChronicleView,
  type TimelineStateSnapshot,
} from '../ui';
import { VFX_PALETTE, vfxManager, type BiomeTheme, type VFXManager } from '../vfx';

// ============================================================================
// CONSTANTS & TYPES
// ============================================================================

const BOSS_RUSH_ORDER: readonly BossId[] = [
  'vulkan',
  'maren',
  'vex',
  'eclipse_engine',
  'solis',
];

const BOSS_TO_CHAPTER: Readonly<Record<BossId, ChapterId>> = {
  vulkan: 1,
  maren: 2,
  vex: 3,
  eclipse_engine: 4,
  solis: 5,
};

const CHAPTER_TO_BIOME_THEME: Readonly<Record<ChapterId, BiomeTheme>> = {
  1: 'foundry',
  2: 'aqueduct',
  3: 'spire',
  4: 'observatory',
  5: 'sanctum',
};

const CHAPTER_ARRIVAL_NODES: Readonly<Record<ChapterId, string>> = {
  1: 'node_zero_hour',
  2: 'node_aqueduct_charter',
  3: 'node_obsidian_spire',
  4: 'node_observatory_fracture',
  5: 'node_sanctum_ascent',
};

const CHAPTER_SCALE_BY_ID: Readonly<Record<ChapterId, number>> = {
  1: 1.0,
  2: 1.15,
  3: 1.32,
  4: 1.48,
  5: 1.65,
};

const MAX_EQUIPPED_RELICS = 4;
const BOSS_DEATH_DRAMATIC_DELAY_SEC = 1.65;
const BOSS_RUSH_TRANSITION_DELAY_SEC = 1.45;
const MAX_CLAMPED_DT_SEC = 0.05;
const MOBILE_AUTO_AIM_RANGE = 390;
const MOBILE_STASIS_ENEMY_RANGE = 340;
const MOBILE_STASIS_GEAR_RANGE = 280;
const MOBILE_STASIS_FALLBACK_DIST = 160;

interface PendingWaveSpawn {
  delaySec: number;
  kind: EnemyKind;
  x: number;
  y: number;
  elite: boolean;
  waveId: string;
}

export interface EmberclockDebugSnapshot {
  mode: GameMode;
  activeOverlay: ActiveOverlay;
  chapterId: ChapterId;
  chapterTitle: string;
  fps: number;
  cameraZoom: number;
  touchControlsVisible: boolean;
  comboRank: ComboRank;
  agentStatus: AgentConnectionStatus;
  dailySunderingActive: boolean;
  bossRushActive: boolean;
  bossRushIndex: number;
  player: {
    pos: Vec2;
    hp: number;
    maxHp: number;
    chrono: number;
    maxChrono: number;
    dashCharges: number;
    emberShards: number;
    chronoCores: number;
    comboCount: number;
    score: number;
    alive: boolean;
    equippedRelics: string[];
  };
  enemiesAlive: number;
  boss: {
    id: BossId;
    name: string;
    hp: number;
    maxHp: number;
    phase: 1 | 2 | 3;
    state: string;
  } | null;
  activeStasisFields: number;
  activeEchoClones: number;
  activeProjectiles: number;
  chronoPath: ChronoPath;
  unlockedChapters: ChapterId[];
  completedChapters: ChapterId[];
  visitedTimelineNodes: string[];
}

export interface GameControllerOptions {
  mountTarget?: HTMLElement | null;
}

// ============================================================================
// UTILITY HELPERS
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function computeDominantPath(affinity: Readonly<Record<ChronoPath, number>>): ChronoPath {
  if (affinity.preserver > affinity.breaker && affinity.preserver > affinity.weaver) {
    return 'preserver';
  }
  if (affinity.breaker > affinity.preserver && affinity.breaker > affinity.weaver) {
    return 'breaker';
  }
  return 'weaver';
}

function addUnique<T>(arr: T[], value: T): boolean {
  if (!arr.includes(value)) {
    arr.push(value);
    return true;
  }
  return false;
}

// ============================================================================
// GAME CONTROLLER
// ============================================================================

export class GameController {
  // Core subsystems
  private readonly ui: UIManager;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private minimapCanvas: HTMLCanvasElement | null = null;

  private readonly input: InputManager;
  private readonly chronoSystem: ChronoSystem;
  private readonly puzzleSystem: PuzzleSystem;
  private readonly progression: ProgressionSystem;
  private readonly playerCombat: PlayerCombatSystem;
  private readonly worldRenderer: WorldRenderer;
  private readonly minimapRenderer: MinimapRenderer;
  private readonly vfx: VFXManager;
  private readonly audio: AudioEngine;

  // Viewport & loop state
  private viewportWidth = 1280;
  private viewportHeight = 720;
  private dpr = 1;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private totalTimeSec = 0;
  private fpsSmooth = 60;
  private disposed = false;

  // Game mode & persistent save state
  private mode: GameMode = 'title';
  private settings: GameSettings;
  private saveData: SaveSlotData;
  private currentChapter: ChapterData = CHAPTER_BY_ID[1];
  private effectiveStats: EffectivePlayerStats;

  // Live simulation entities
  private player: PlayerState;
  private relicRuntime: RelicRuntimeState;
  private enemies: EnemyState[] = [];
  private boss: BossState | null = null;
  private projectiles: Projectile[] = [];
  private activeBossBeams: ActiveBossBeam[] = [];

  // Chapter progression & encounter triggers
  private triggeredWaveIds = new Set<string>();
  private pendingWaveSpawns: PendingWaveSpawn[] = [];
  private bossTriggered = false;
  private bossDefeatedHandled = false;
  private bossDeathDelayTimer = 0;
  private bossDamageTakenStart = 0;
  private playerDeathHandled = false;
  private lastMusicMood: MusicMood = 'title';
  private combatMusicHoldTimer = 0;

  // Boss Rush & Daily Sundering mode state
  private bossRushActive = false;
  private bossRushQueue: BossId[] = [];
  private bossRushIndex = 0;
  private bossRushIsFullGauntlet = false;
  private bossRushTransitionTimer = 0;
  private dailySunderingActive = false;
  private dailySunderingDateKey = '';

  // Mobile auto-aim visual target & Echo Anchor hold tracking
  private mobileAutoAimTarget: Vec2 | null = null;
  private rewindAnchorPlacedForHold = false;

  // Cloudflare Agents SDK v2.0 live state (ChronoNexusAgent + PlayerChronicleAgent)
  private nexusState: ChronoNexusState | null = null;
  private chronicleState: PlayerChronicleState | null = null;
  private agentStatus: AgentConnectionStatus = 'disconnected';
  private chapterEchoMarkers: ChronoEchoWorldMarker[] = [];
  private chronicleRevisions: SaveRevisionSummary[] = [];
  private chroniclePresets: BuildPresetRecord[] = [];
  private readonly agentUnsubscribers: Array<() => void> = [];

  // Session telemetry & timers
  private runElapsedMs = 0;
  private chapterElapsedMs = 0;
  private chapterStartDamageTaken = 0;
  private chapterStartParries = 0;
  private sessionKills = 0;
  private sessionEchoHits = 0;
  private sessionStasisFrozen = 0;
  private sessionSRanks = 0;
  private sessionFlawlessBosses = 0;
  private sessionBossRushClears = 0;
  private readonly killCounts: Record<string, number> = {};

  // Bound listeners
  private readonly onResizeBound = (): void => this.handleResize();
  private readonly onShortcutKeyDownBound = (e: KeyboardEvent): void =>
    this.handleShortcutKeyDown(e);

  constructor(options: GameControllerOptions = {}) {
    this.vfx = vfxManager;
    this.audio = audioEngine;
    this.input = new InputManager();
    this.chronoSystem = new ChronoSystem();
    this.puzzleSystem = new PuzzleSystem();
    this.progression = new ProgressionSystem();
    this.playerCombat = new PlayerCombatSystem();
    this.worldRenderer = new WorldRenderer();
    this.minimapRenderer = new MinimapRenderer();
    this.relicRuntime = createRelicRuntimeState();

    // Load settings & initial save data
    this.settings = saveManager.loadSettings();
    this.saveData =
      saveManager.loadSlot('autosave') ?? createFreshSaveSlot('autosave', 'Kaelen');

    // Initialize player & computed stats
    this.player = createPlayerState(
      this.currentChapter.playerSpawn,
      this.saveData.upgrades,
      this.saveData.equippedRelics,
    );
    this.effectiveStats = this.progression.computeStats(
      this.saveData.upgrades,
      this.saveData.equippedRelics,
      this.saveData.chronoPath,
    );

    // Mount UI Shell
    this.ui = new UIManager(
      {
        onNewChronicle: () => this.startNewChronicle(),
        onContinueSave: (save) => this.loadAndStartSave(save),
        onLoadSave: (save) => this.loadAndStartSave(save),
        onSaveToSlot: (slotKey) => this.handleSaveToSlot(slotKey),
        getCurrentSaveForUpload: () => this.syncSaveDataFromLiveState(),
        onStartBossRush: () => this.startBossRushGauntlet(),
        onPracticeBoss: (bossId) => this.startSingleBossDuel(bossId),
        onTimeJumpChapter: (chapterId) => this.timeJumpToChapter(chapterId),
        onPurchaseUpgrade: (trackId) => this.handlePurchaseUpgrade(trackId),
        onPurchaseRelic: (relicId) => this.handlePurchaseRelic(relicId),
        onToggleEquipRelic: (relicId) => this.handleToggleEquipRelic(relicId),
        onSettingsChanged: (next) => this.applySettings(next, true),
        onToggleMute: () => this.toggleAudioMute(),
        onResumeGame: () => this.resumeGameplay(),
        onRetryChapter: () => this.retryCurrentEncounter(),
        onReturnToTitle: () => this.returnToTitle(),
        onRequestTimelineState: () => this.buildTimelineSnapshot(),
        onRequestForgeState: () => this.buildForgeSnapshot(),
        onRequestCodexState: () => this.buildCodexSnapshot(),
        onOverlayClosed: () => this.handleOverlayClosed(),
        onTouchMove: (x, y) => this.input.setTouchMoveVector(x, y),
        onTouchAction: (action, pressed) => {
          void this.audio.unlock();
          this.input.triggerTouchAction(action, pressed);
        },
        onTouchReleaseAll: () => this.input.clearTouchInputs(),
        onOpenNexus: () => this.openChronoNexusModal(),
        onStartDailySundering: () => this.startDailySundering(),
        onRefreshDailyLeaderboard: () => this.handleRefreshDailyLeaderboard(),
        onLeaveEcho: (message) => this.handleLeaveChronoEcho(message),
        onLoadChapterEchoes: () => this.handleLoadChapterEchoes(),
        onConsultOracle: (query, onChunk) => this.handleConsultOracle(query, onChunk),
        onRestoreRevision: (revisionId) => this.handleRestoreRevision(revisionId),
        onSavePreset: (name) => this.handleSaveBuildPreset(name),
        onLoadPreset: (presetId) => this.handleLoadBuildPreset(presetId),
        onDeletePreset: (presetId) => this.handleDeleteBuildPreset(presetId),
      },
      options.mountTarget,
    );

    this.canvas = this.ui.getCanvas();
    this.ctx = this.canvas.getContext('2d', { alpha: false });

    // Create crisp circular minimap canvas inside #hud-minimap-bezel
    this.setupMinimapCanvas();

    // Prewarm procedural floor tile cache
    this.worldRenderer.prewarm();

    // Attach input & window listeners
    this.input.attach(this.canvas);
    this.applySettings(this.settings, false);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResizeBound);
      window.addEventListener('keydown', this.onShortcutKeyDownBound);
    }

    // Connect Cloudflare Agents SDK (ChronoNexusAgent + optional PlayerChronicleAgent)
    this.initializeChronoAgents();

    // Prepare title backdrop (Chapter 1 Sunless Foundry atmospheric vista)
    this.handleResize();
    this.prepareTitleBackdrop();
    this.ui.setMode('title');
    this.setMusicMoodSafe('title');
  }

  // =========================================================================
  // LIFECYCLE & CANVAS RESIZE
  // =========================================================================

  public start(): void {
    if (this.disposed || this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      if (this.disposed) return;
      const rawDt = clamp((nowMs - this.lastFrameMs) / 1000, 0, MAX_CLAMPED_DT_SEC);
      this.lastFrameMs = nowMs;

      if (rawDt > 0.0005) {
        const instantFps = 1 / rawDt;
        this.fpsSmooth = this.fpsSmooth * 0.9 + instantFps * 0.1;
      }

      this.frameStep(rawDt, nowMs);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResizeBound);
      window.removeEventListener('keydown', this.onShortcutKeyDownBound);
    }
    for (const unsub of this.agentUnsubscribers) {
      unsub();
    }
    this.agentUnsubscribers.length = 0;
    this.input.detach();
    this.audio.dispose();
    this.ui.dispose();
  }

  public handleResize(): void {
    if (typeof window === 'undefined') return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewportWidth = Math.max(320, Math.floor(window.innerWidth));
    this.viewportHeight = Math.max(240, Math.floor(window.innerHeight));

    const targetW = Math.round(this.viewportWidth * this.dpr);
    const targetH = Math.round(this.viewportHeight * this.dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.vfx.camera.setViewport(this.viewportWidth, this.viewportHeight);
    this.vfx.camera.setBaseZoom(
      this.computeResponsiveBaseZoom(this.viewportWidth, this.viewportHeight),
    );
    this.resizeMinimapCanvas();
  }

  private computeResponsiveBaseZoom(width: number, height: number): number {
    if (width < 560) {
      return 0.74;
    }
    if (height < 480) {
      return 0.8;
    }
    if (width < 780) {
      return 0.86;
    }
    return 1.0;
  }

  private clearAllActiveInputs(): void {
    this.input.clearAllInputs();
    this.input.clearTouchInputs();
    this.ui.releaseTouchInputs();
  }

  private triggerHaptic(pattern: number | number[]): void {
    if (this.settings.hapticsEnabled === false) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore blocked vibration requests gracefully
    }
  }

  private setupMinimapCanvas(): void {
    if (typeof document === 'undefined') return;
    const bezel = document.getElementById('hud-minimap-bezel');
    if (!bezel) return;

    const existing = bezel.querySelector('canvas');
    if (existing instanceof HTMLCanvasElement) {
      this.minimapCanvas = existing;
    } else {
      const mc = document.createElement('canvas');
      mc.id = 'hud-minimap-canvas';
      mc.setAttribute('aria-hidden', 'true');
      mc.style.position = 'absolute';
      mc.style.inset = '0';
      mc.style.width = '100%';
      mc.style.height = '100%';
      mc.style.display = 'block';
      mc.style.pointerEvents = 'none';
      bezel.insertBefore(mc, bezel.firstChild);
      this.minimapCanvas = mc;
    }
    this.resizeMinimapCanvas();
  }

  private resizeMinimapCanvas(): void {
    if (!this.minimapCanvas) return;
    const host = this.minimapCanvas.parentElement;
    const cssW = host?.offsetWidth ?? 0;
    const cssH = host?.offsetHeight ?? 0;
    if (cssW <= 0 || cssH <= 0) {
      if (this.minimapCanvas.width !== 0 || this.minimapCanvas.height !== 0) {
        this.minimapCanvas.width = 0;
        this.minimapCanvas.height = 0;
      }
      return;
    }
    const targetW = Math.round(cssW * this.dpr);
    const targetH = Math.round(cssH * this.dpr);
    if (this.minimapCanvas.width !== targetW || this.minimapCanvas.height !== targetH) {
      this.minimapCanvas.width = targetW;
      this.minimapCanvas.height = targetH;
    }
  }

  // =========================================================================
  // TITLE SCREEN, CAMPAIGN, SAVE/LOAD, BOSS RUSH & DAILY SUNDERING FLOWS
  // =========================================================================

  private prepareTitleBackdrop(): void {
    const ch1 = CHAPTER_BY_ID[1];
    this.currentChapter = ch1;
    this.bossRushActive = false;
    this.dailySunderingActive = false;
    this.enemies = [];
    this.boss = null;
    this.projectiles = [];
    this.activeBossBeams = [];
    this.mobileAutoAimTarget = null;
    this.chronoSystem.reset();
    this.puzzleSystem.loadChapterProps(ch1.props);
    this.vfx.clear();
    this.vfx.lighting.clearFrameTelegraphs();
    this.vfx.camera.setBaseZoom(
      this.computeResponsiveBaseZoom(this.viewportWidth, this.viewportHeight),
    );
    this.audio.setBiome(1);
    this.applyChapterStaticLights(ch1);
    this.vfx.camera.setBounds({
      x: 0,
      y: 0,
      width: ch1.arenaWidth,
      height: ch1.arenaHeight,
    });
    this.vfx.camera.snapTo(ch1.arenaWidth * 0.45, ch1.arenaHeight * 0.5);
    this.player = createPlayerState(ch1.playerSpawn, this.saveData.upgrades, this.saveData.equippedRelics);
    this.player.alive = false; // Hide Kaelen on the title screen backdrop pan
  }

  public startNewChronicle(): void {
    void this.audio.unlock();
    const prevName = this.saveData.playerName || 'Kaelen';
    const prevSyncCode = this.resolveActiveSyncCode();
    this.saveData = createFreshSaveSlot('autosave', prevName);
    if (prevSyncCode) {
      this.saveData.syncCode = prevSyncCode;
    }
    this.saveData.settings = { ...this.settings };
    this.saveData.totalRuns += 1;
    addUnique(this.saveData.visitedTimelineNodes, 'node_zero_hour');
    addUnique(this.saveData.visitedTimelineNodes, 'node_kaelen_gauntlet');

    // Reset session telemetry
    this.runElapsedMs = 0;
    this.sessionKills = 0;
    this.sessionEchoHits = 0;
    this.sessionStasisFrozen = 0;
    this.sessionSRanks = 0;
    this.sessionFlawlessBosses = 0;
    this.bossRushActive = false;
    this.dailySunderingActive = false;
    this.mode = 'playing';
    this.ui.setMode('playing');

    this.loadChapter(1, { preserveScore: false, showBanner: false });
    this.persistAutosave();

    // Open Intro Awakening dialogue -> smoothly transition into Chapter 1 arena + ChapterIntroBanner
    const introScene = getDialogueSceneById('intro_awakening');
    if (introScene) {
      this.openStoryDialogue(introScene, () => {
        this.ui.showChapterIntro(1, 2900);
        this.audio.playSfx('ui_open', 0.5);
      });
    } else {
      this.ui.showChapterIntro(1, 2900);
    }
  }

  public loadAndStartSave(save: SaveSlotData): void {
    void this.audio.unlock();
    this.saveData = {
      ...save,
      unlockedChapters: [...save.unlockedChapters],
      completedChapters: [...save.completedChapters],
      unlockedRelics: [...save.unlockedRelics],
      equippedRelics: [...save.equippedRelics],
      unlockedCodex: [...save.unlockedCodex],
      defeatedBosses: [...save.defeatedBosses],
      unlockedAchievements: [...save.unlockedAchievements],
      unlockedEndings: [...save.unlockedEndings],
      visitedTimelineNodes: [...save.visitedTimelineNodes],
      pathAffinity: { ...save.pathAffinity },
      upgrades: { ...save.upgrades },
      storyFlags: { ...save.storyFlags },
      settings: { ...this.settings },
    };

    if (this.saveData.syncCode) {
      this.ensurePlayerChronicleConnected(this.saveData.syncCode);
    }

    this.bossRushActive = false;
    this.dailySunderingActive = false;
    this.runElapsedMs = this.saveData.totalPlayTimeMs;
    this.mode = 'playing';
    this.ui.setMode('playing');
    this.loadChapter(this.saveData.currentChapter, {
      preserveScore: false,
      showBanner: true,
    });
    this.player.score = this.saveData.bestScore > 0 ? this.player.score : 0;
    this.persistAutosave();
  }

  public timeJumpToChapter(chapterId: ChapterId): void {
    void this.audio.unlock();
    if (!this.saveData.unlockedChapters.includes(chapterId)) {
      addUnique(this.saveData.unlockedChapters, chapterId);
    }

    this.bossRushActive = false;
    this.dailySunderingActive = false;
    this.mode = 'playing';
    this.ui.setMode('playing');
    this.saveData.currentChapter = chapterId;

    this.loadChapter(chapterId, { preserveScore: true, showBanner: true });
    this.audio.playSfx('timeline_jump', 0.9, 0.03);
    this.audio.triggerRewindWarp();
    this.vfx.lighting.triggerRewindEffect(0.65);
    this.vfx.triggerFlash(VFX_PALETTE.verdigrisTeal, 0.45, 0.25);
    this.persistAutosave();
  }

  public startBossRushGauntlet(): void {
    void this.audio.unlock();
    this.bossRushActive = true;
    this.dailySunderingActive = false;
    this.bossRushIsFullGauntlet = true;
    this.bossRushQueue = [...BOSS_RUSH_ORDER];
    this.bossRushIndex = 0;
    this.bossRushTransitionTimer = 0;
    this.runElapsedMs = 0;
    this.mode = 'boss_rush';
    this.ui.setMode('boss_rush');

    this.loadBossRushStage(this.bossRushQueue[0], true);
  }

  public startSingleBossDuel(bossId: BossId): void {
    void this.audio.unlock();
    this.bossRushActive = true;
    this.dailySunderingActive = false;
    this.bossRushIsFullGauntlet = false;
    this.bossRushQueue = [bossId];
    this.bossRushIndex = 0;
    this.bossRushTransitionTimer = 0;
    this.runElapsedMs = 0;
    this.mode = 'boss_rush';
    this.ui.setMode('boss_rush');

    this.loadBossRushStage(bossId, true);
  }

  public startDailySundering(): void {
    void this.audio.unlock();
    const challenge = this.nexusState?.dailySundering;
    const todayKey =
      challenge?.dateKey ?? new Date().toISOString().slice(0, 10);
    const fallbackChapter = ((Math.floor(Date.now() / 86_400_000) % 5) + 1) as ChapterId;
    const chapterId: ChapterId = challenge?.chapter ?? fallbackChapter;
    const chapter = CHAPTER_BY_ID[chapterId];

    this.dailySunderingActive = true;
    this.dailySunderingDateKey = todayKey;
    this.bossRushActive = false;
    this.runElapsedMs = 0;
    this.mode = 'playing';
    this.ui.setMode('playing');

    this.loadChapter(chapterId, { preserveScore: false, showBanner: true });
    this.ui.showToast({
      eyebrow: `Daily Sundering • ${todayKey}`,
      title: challenge?.title ?? `${chapter.title} Trial`,
      description:
        challenge?.modifierLabel ??
        `Clear ${chapter.title} and vanquish the Warden for the Daily Leaderboard!`,
      iconSymbol: '☀',
      durationMs: 3600,
    });
  }

  private loadBossRushStage(bossId: BossId, isFirstStage: boolean): void {
    this.clearAllActiveInputs();
    const chapterId = BOSS_TO_CHAPTER[bossId];
    const chapter = CHAPTER_BY_ID[chapterId];
    this.currentChapter = chapter;

    resetEnemyAIState();
    resetBossRuntime();
    this.chronoSystem.reset();
    this.playerCombat.reset();
    resetRelicRuntimeState(this.relicRuntime);
    this.vfx.clear();
    this.vfx.lighting.clearFrameTelegraphs();
    this.vfx.camera.setBaseZoom(
      this.computeResponsiveBaseZoom(this.viewportWidth, this.viewportHeight),
    );
    this.audio.setBiome(chapterId);
    this.audio.setBossPhase(1);

    const arena = chapter.bossArena;
    const playerSpawn: Vec2 = {
      x: arena.x + Math.min(115, arena.w * 0.24),
      y: arena.y + arena.h * 0.5,
    };

    const prevHpRatio =
      !isFirstStage && this.player.maxHp > 0
        ? clamp(this.player.hp / this.player.maxHp, 0.2, 1)
        : 1;
    const prevScore = isFirstStage ? 0 : this.player.score;
    const prevMaxCombo = isFirstStage ? 0 : this.player.maxCombo;
    const prevParries = isFirstStage ? 0 : this.player.perfectParries;
    const prevDamage = isFirstStage ? 0 : this.player.damageTaken;
    const prevEchoes = isFirstStage ? 0 : this.player.echoesTriggered;
    const prevStasis = isFirstStage ? 0 : this.player.stasisCaptures;

    this.player = createPlayerState(
      playerSpawn,
      this.saveData.upgrades,
      this.saveData.equippedRelics,
    );
    this.player.emberShards = this.saveData.emberShards;
    this.player.chronoCores = this.saveData.chronoCores;
    this.player.relics = [...this.saveData.unlockedRelics];
    this.player.equippedRelics = [...this.saveData.equippedRelics];
    this.recomputePlayerStats(false);

    if (!isFirstStage) {
      // Heal 50% of Max HP between Gauntlet bosses + reset all cooldowns & fill Chrono
      const healedHp = Math.min(
        this.player.maxHp,
        Math.round(this.player.maxHp * prevHpRatio + this.player.maxHp * 0.5),
      );
      this.player.hp = Math.max(Math.round(this.player.maxHp * 0.5), healedHp);
      this.player.score = prevScore;
      this.player.maxCombo = prevMaxCombo;
      this.player.perfectParries = prevParries;
      this.player.damageTaken = prevDamage;
      this.player.echoesTriggered = prevEchoes;
      this.player.stasisCaptures = prevStasis;
    }

    this.enemies = [];
    this.projectiles = [];
    this.activeBossBeams = [];
    this.mobileAutoAimTarget = null;
    this.triggeredWaveIds.clear();
    this.pendingWaveSpawns = [];
    this.puzzleSystem.loadChapterProps(
      chapter.props.filter((p) => p.kind === 'brazier'),
    );
    this.applyChapterStaticLights(chapter);

    this.vfx.camera.setBounds({
      x: 0,
      y: 0,
      width: chapter.arenaWidth,
      height: chapter.arenaHeight,
    });
    this.vfx.camera.snapTo(
      (playerSpawn.x + chapter.bossSpawn.x) * 0.5,
      chapter.bossSpawn.y,
    );

    this.bossTriggered = true;
    this.bossDefeatedHandled = false;
    this.bossDeathDelayTimer = 0;
    this.playerDeathHandled = false;
    this.chapterElapsedMs = 0;
    this.bossDamageTakenStart = this.player.damageTaken;

    this.boss = createBoss(bossId, chapter.bossSpawn);
    saveManager.recordBestiaryDiscovery(bossId);
    addUnique(this.saveData.unlockedCodex, bossId);
    this.chronoSystem.recordSnapshot(this.player, 0);

    this.setMusicMoodSafe('boss');
    this.audio.playSfx('boss_roar', 0.9, 0.04);
    this.vfx.camera.pulseZoom(1.08, 0.5, 0.14);
    this.vfx.camera.addTrauma(0.45);
    this.vfx.floatingText.spawnBuff(
      this.boss.pos.x,
      this.boss.pos.y - this.boss.radius - 28,
      this.bossRushIsFullGauntlet
        ? `STAGE ${this.bossRushIndex + 1}/5: ${this.boss.name.toUpperCase()}`
        : `${this.boss.name.toUpperCase()}`,
      VFX_PALETTE.solarGold,
    );

    this.announceAgentPresence('boss_rush');
    void this.refreshChapterEchoes(chapterId);

    this.ui.showToast({
      eyebrow: this.bossRushIsFullGauntlet
        ? `Boss Rush — Bout ${this.bossRushIndex + 1} of 5`
        : 'Chrono Duel',
      title: `${this.boss.name} — ${this.boss.title}`,
      description: isFirstStage
        ? 'Defeat the warden. Cooldowns reset and 50% Vitality restores between bouts.'
        : '50% Vitality restored & cooldowns refreshed!',
      iconSymbol: '⚔',
      durationMs: 3200,
    });
  }

  private loadChapter(
    chapterId: ChapterId,
    opts: { preserveScore: boolean; showBanner: boolean },
  ): void {
    this.clearAllActiveInputs();
    const chapter = CHAPTER_BY_ID[chapterId];
    this.currentChapter = chapter;
    this.saveData.currentChapter = chapterId;
    addUnique(this.saveData.unlockedChapters, chapterId);
    const arrivalNode = CHAPTER_ARRIVAL_NODES[chapterId];
    if (arrivalNode) {
      addUnique(this.saveData.visitedTimelineNodes, arrivalNode);
    }

    // Reset transient combat & engine runtimes
    resetEnemyAIState();
    resetBossRuntime();
    this.chronoSystem.reset();
    this.playerCombat.reset();
    resetRelicRuntimeState(this.relicRuntime);
    this.vfx.clear();
    this.vfx.lighting.clearFrameTelegraphs();
    this.vfx.camera.setBaseZoom(
      this.computeResponsiveBaseZoom(this.viewportWidth, this.viewportHeight),
    );
    this.audio.setBiome(chapterId);
    this.audio.setBossPhase(1);

    const prevScore = opts.preserveScore ? this.player.score : 0;
    const prevMaxCombo = opts.preserveScore ? this.player.maxCombo : 0;
    const prevParries = opts.preserveScore ? this.player.perfectParries : 0;
    const prevDamage = opts.preserveScore ? this.player.damageTaken : 0;
    const prevEchoes = opts.preserveScore ? this.player.echoesTriggered : 0;
    const prevStasis = opts.preserveScore ? this.player.stasisCaptures : 0;

    this.player = createPlayerState(
      chapter.playerSpawn,
      this.saveData.upgrades,
      this.saveData.equippedRelics,
    );
    this.player.emberShards = this.saveData.emberShards;
    this.player.chronoCores = this.saveData.chronoCores;
    this.player.relics = [...this.saveData.unlockedRelics];
    this.player.equippedRelics = [...this.saveData.equippedRelics];
    this.player.score = prevScore;
    this.player.maxCombo = prevMaxCombo;
    this.player.perfectParries = prevParries;
    this.player.damageTaken = prevDamage;
    this.player.echoesTriggered = prevEchoes;
    this.player.stasisCaptures = prevStasis;

    this.recomputePlayerStats(false);

    // Load chapter puzzle props & lighting
    this.puzzleSystem.loadChapterProps(chapter.props);
    this.applyChapterStaticLights(chapter);

    // Clear encounter state
    this.enemies = [];
    this.boss = null;
    this.projectiles = [];
    this.activeBossBeams = [];
    this.mobileAutoAimTarget = null;
    this.triggeredWaveIds.clear();
    this.pendingWaveSpawns = [];
    this.bossTriggered = false;
    this.bossDefeatedHandled = false;
    this.bossDeathDelayTimer = 0;
    this.playerDeathHandled = false;
    this.combatMusicHoldTimer = 0;

    this.chapterElapsedMs = 0;
    this.chapterStartDamageTaken = this.player.damageTaken;
    this.chapterStartParries = this.player.perfectParries;

    // Seed initial Echo snapshot so Rewind has an immediate valid fallback
    this.chronoSystem.recordSnapshot(this.player, 0);

    // Snap camera cleanly inside chapter bounds
    this.vfx.camera.setBounds({
      x: 0,
      y: 0,
      width: chapter.arenaWidth,
      height: chapter.arenaHeight,
    });
    this.vfx.camera.snapTo(this.player.pos.x, this.player.pos.y);

    this.setMusicMoodSafe(chapter.musicExplore);
    this.announceAgentPresence(this.dailySunderingActive ? 'daily_sundering' : 'campaign');
    void this.refreshChapterEchoes(chapterId);

    if (opts.showBanner) {
      this.ui.showChapterIntro(chapterId, 2800);
    }
  }

  private retryCurrentEncounter(): void {
    this.clearAllActiveInputs();
    if (this.bossRushActive) {
      if (this.bossRushIsFullGauntlet) {
        this.startBossRushGauntlet();
      } else {
        const currentBoss = this.bossRushQueue[0] ?? 'vulkan';
        this.startSingleBossDuel(currentBoss);
      }
      return;
    }

    if (this.dailySunderingActive) {
      this.startDailySundering();
      return;
    }

    // Preserve upgrades, relics, shards, cores, and flags while cleanly resetting chapter
    this.syncSaveDataFromLiveState();
    this.mode = 'playing';
    this.ui.setMode('playing');
    this.loadChapter(this.currentChapter.id, {
      preserveScore: false,
      showBanner: true,
    });
  }

  private returnToTitle(): void {
    this.clearAllActiveInputs();
    this.syncSaveDataFromLiveState();
    this.persistAutosave();
    this.mode = 'title';
    this.bossRushActive = false;
    this.dailySunderingActive = false;
    this.audio.setTimeWarp(0);
    this.setMusicMoodSafe('title');
    this.prepareTitleBackdrop();
    this.ui.refreshTitle();
  }

  private resumeGameplay(): void {
    this.clearAllActiveInputs();
    if (this.mode === 'paused') {
      this.mode = this.bossRushActive ? 'boss_rush' : 'playing';
    }
  }

  private handleOverlayClosed(): void {
    this.clearAllActiveInputs();
    if (this.mode === 'paused') {
      this.mode = this.bossRushActive ? 'boss_rush' : 'playing';
    }
  }

  // =========================================================================
  // MAIN 60FPS FRAME LOOP
  // =========================================================================

  private frameStep(rawDt: number, nowMs: number): void {
    this.totalTimeSec += rawDt;
    const blockedByUi = this.ui.isBlockingGameplay();
    this.input.setModalBlocking(blockedByUi);
    this.input.update(nowMs);

    if (this.mode === 'title') {
      this.updateTitleBackdrop(rawDt);
      this.renderFrame();
      this.input.endFrame();
      return;
    }

    if (!blockedByUi && (this.mode === 'playing' || this.mode === 'boss_rush')) {
      // Honor Gamepad Start / KeyP pause edge trigger cleanly
      if (this.input.wasJustPressed('pause')) {
        this.clearAllActiveInputs();
        this.mode = 'paused';
        this.ui.openPause();
        this.renderFrame();
        this.pushHudSnapshot();
        this.input.endFrame();
        return;
      }

      const simDt = this.vfx.update(rawDt);
      this.updateGameplay(rawDt, simDt);
    } else {
      // Keep ambient visual effects subtly ticking behind dialogue / menus without advancing combat
      this.vfx.lighting.update(rawDt);
      this.vfx.particles.emitAmbientBiome(
        {
          x: 0,
          y: 0,
          width: this.currentChapter.arenaWidth,
          height: this.currentChapter.arenaHeight,
        },
        CHAPTER_TO_BIOME_THEME[this.currentChapter.id],
        rawDt * 0.35,
      );
      this.vfx.particles.update(rawDt * 0.35);
    }

    this.renderFrame();

    if (this.mode === 'playing' || this.mode === 'boss_rush' || this.mode === 'paused') {
      this.pushHudSnapshot();
      this.renderMinimap();
    }

    this.input.endFrame();
  }

  private updateTitleBackdrop(rawDt: number): void {
    const ch = this.currentChapter;
    const panX = ch.arenaWidth * 0.5 + Math.sin(this.totalTimeSec * 0.14) * 340;
    const panY = ch.arenaHeight * 0.5 + Math.cos(this.totalTimeSec * 0.19) * 140;
    this.vfx.camera.setTarget(panX, panY);
    this.vfx.camera.setLookAhead(0, 0);
    this.vfx.particles.emitAmbientBiome(
      { x: 0, y: 0, width: ch.arenaWidth, height: ch.arenaHeight },
      CHAPTER_TO_BIOME_THEME[ch.id],
      rawDt,
    );
    this.vfx.update(rawDt);
  }

  // =========================================================================
  // GAMEPLAY SIMULATION STEP
  // =========================================================================

  private updateGameplay(rawDt: number, simDt: number): void {
    // Advance run & chapter speedrun timers
    this.runElapsedMs += rawDt * 1000;
    this.chapterElapsedMs += rawDt * 1000;

    // Handle Boss Rush transition timer between gauntlet bosses
    if (this.bossRushTransitionTimer > 0) {
      this.bossRushTransitionTimer = Math.max(0, this.bossRushTransitionTimer - rawDt);
      if (this.bossRushTransitionTimer === 0) {
        this.advanceBossRushStage();
        return;
      }
    }

    // Handle dramatic post-boss slow-mo kill cam before opening post-boss choice dialogue
    if (this.bossDeathDelayTimer > 0) {
      this.bossDeathDelayTimer = Math.max(0, this.bossDeathDelayTimer - rawDt);
      this.vfx.particles.emitAmbientBiome(
        {
          x: 0,
          y: 0,
          width: this.currentChapter.arenaWidth,
          height: this.currentChapter.arenaHeight,
        },
        CHAPTER_TO_BIOME_THEME[this.currentChapter.id],
        rawDt,
      );
      if (this.bossDeathDelayTimer === 0) {
        this.finalizeBossVictory();
        return;
      }
    }

    if (simDt <= 0) {
      // Hitstop frame — camera & flash already updated via vfx.update(rawDt)
      return;
    }

    // D-02 Fix: Clear per-frame danger telegraphs at the start of every active simulation tick
    this.vfx.lighting.clearFrameTelegraphs();

    // Build combined obstacles (chapter geometry + currently closed puzzle gates)
    const solidGateRects = this.puzzleSystem.getSolidGateRects();
    const allObstacles: ObstacleRect[] = [
      ...this.currentChapter.obstacles,
      ...solidGateRects.map((r) => ({ ...r, blocksProjectiles: true })),
    ];

    const worldBounds: Rect = {
      x: 36,
      y: 36,
      w: this.currentChapter.arenaWidth - 72,
      h: this.currentChapter.arenaHeight - 72,
    };

    const activeArenaBounds: Rect =
      this.bossRushActive || (this.boss && this.boss.state !== 'defeated')
        ? this.currentChapter.bossArena
        : worldBounds;

    // 1. Read player input with DPR-compensated world camera projection
    const camState = this.vfx.camera.getState();
    const inputCam: CameraTransform = {
      x: camState.x,
      y: camState.y,
      zoom: camState.zoom * this.dpr,
      viewportWidth: this.canvas.width,
      viewportHeight: this.canvas.height,
      originCentered: true,
    };

    const isMobileAim =
      this.input.isTouchActive() || this.ui.isTouchControlsVisible();
    const moveDir = this.input.getMoveVector();
    let aimAngle: number;
    if (isMobileAim) {
      aimAngle = this.resolveMobileAimAngle(moveDir, inputCam);
    } else {
      this.mobileAutoAimTarget = null;
      aimAngle = this.input.getAimAngle(this.player.pos, inputCam);
    }
    const aimDir: Vec2 = { x: Math.cos(aimAngle), y: Math.sin(aimAngle) };
    const attackPressed = this.input.consumeBuffered('attack');
    const attackHeld = this.input.isActionHeld('attack');
    const heavyReleaseDurationSec = this.input.consumeAttackReleaseHoldMs() / 1000;
    const dashPressed = this.input.consumeBuffered('dash');
    const parryPressed = this.input.consumeBuffered('parry');
    const stasisPressed = this.input.consumeBuffered('stasis');
    const rewindPressed = this.input.consumeBuffered('rewind');
    const interactPressed = this.input.consumeBuffered('interact');
    const overdrivePressed = this.input.wasJustPressed('overdrive');

    // Hold [E] >= 420ms places an explicit Echo Anchor
    const rewindHoldMs = this.input.getRewindHoldDurationMs();
    if (rewindHoldMs >= 420 && !this.rewindAnchorPlacedForHold && this.player.alive) {
      this.rewindAnchorPlacedForHold = true;
      this.chronoSystem.setEchoAnchor(this.player, 10);
      this.audio.playSfx('rewind_anchor', 0.85, 0.04);
      this.vfx.spawnShockwave(this.player.pos, 56, VFX_PALETTE.verdigrisTeal, 0.3, 3);
      this.vfx.floatingText.spawnCallout(
        this.player.pos.x,
        this.player.pos.y - 32,
        'ECHO ANCHOR SET',
      );
    } else if (!this.input.isActionHeld('rewind')) {
      this.rewindAnchorPlacedForHold = false;
    }

    const prevPerfectParries = this.player.perfectParries;
    const prevDamageTaken = this.player.damageTaken;

    // 2. Interactive Prompt [F] (Shrine / Forge Anvil)
    if (interactPressed) {
      const interactEvent = this.puzzleSystem.tryInteract(this.player);
      if (interactEvent) {
        this.handlePuzzleEvent(interactEvent);
        if (this.ui.isBlockingGameplay()) {
          return;
        }
      }
    }

    // 3. Chrono Stasis (Q) via ChronoSystem (freezes enemies, projectiles, chrono-gears, pendulums)
    if (stasisPressed && this.player.alive) {
      this.tryCastChronoStasis(aimDir, worldBounds, isMobileAim);
    }

    // 4. Echo Rewind (E) via ChronoSystem (3.0s ring buffer rewind + HP heal + Echo Clone replay)
    if (rewindPressed && this.player.alive) {
      this.tryTriggerEchoRewind(allObstacles, worldBounds);
    }

    // 5. PlayerCombatSystem: movement, 3-hit combo + dash-cancel, Heavy Charge Cleave, Chrono Dash, Parry, Overdrive
    const combatStasisView: StasisField[] = this.chronoSystem
      .getStasisFields()
      .map((field) => ({
        id: field.id,
        pos: { x: field.pos.x, y: field.pos.y },
        radius: field.radius,
        lifetime: field.lifetime + simDt,
        maxLifetime: field.maxLifetime,
        slowFactor: field.slowFactor,
        owner: field.owner,
        trappedProjectiles: field.trappedProjectiles,
      }));

    const onChronoDodge = (info: ChronoDodgeInfo): void => this.handleChronoDodge(info);

    const combatResult = this.playerCombat.update(
      simDt,
      {
        moveDir,
        aimDir,
        attackPressed,
        attackHeld,
        heavyReleaseDurationSec,
        dashPressed,
        parryPressed,
        stasisPressed: false,
        rewindPressed: false,
        overdrivePressed,
      },
      {
        player: this.player,
        enemies: this.enemies,
        boss: this.boss,
        projectiles: this.projectiles,
        stasisFields: combatStasisView,
        echoClones: [],
        obstacles: allObstacles,
        worldBounds,
        relicRuntime: this.relicRuntime,
        effectiveStats: this.effectiveStats,
        chronoPath: this.saveData.chronoPath,
        chronoSystem: this.chronoSystem,
        vfx: this.vfx,
        audio: this.audio,
        onHeavyCleave: (info) => this.handleHeavyCleave(info),
        onChronoDodge,
      },
    );

    if (combatResult.riposteTriggered) {
      this.vfx.floatingText.spawnBuff(
        this.player.pos.x,
        this.player.pos.y - 36,
        'PARRY RIPOSTE!',
        VFX_PALETTE.solarGold,
      );
      this.triggerHaptic([16, 18, 22]);
    } else if (combatResult.stasisShatters > 0) {
      this.triggerHaptic([22, 18, 28]);
    } else if (
      (combatResult.enemiesHit > 0 || combatResult.bossHit) &&
      this.vfx.camera.getState().hitstopRemaining >= 0.06
    ) {
      this.triggerHaptic(14);
    }

    this.processKilledEnemies(combatResult.enemiesKilled);
    if (combatResult.bossDefeated && this.boss) {
      this.onBossDefeatedDetected();
    }

    // 6. ChronoSystem tick (30Hz Echo snapshots, Echo Clone replay attacks & detonation, Stasis freeze & shatter)
    const chronoEvents = this.chronoSystem.update(simDt, {
      player: this.player,
      enemies: this.enemies,
      boss: this.boss,
      projectiles: this.projectiles,
      equippedRelics: this.player.equippedRelics,
      chronoPath: this.saveData.chronoPath,
    });
    this.handleChronoEvents(chronoEvents);

    // 7. Relic runtime ticks (Cinder Burn DoT, Verdigris Aegis recharge, Hourglass Heart bleed, Zero Hour dilation)
    const relicTick = updateRelicRuntime(
      simDt,
      this.player,
      this.relicRuntime,
      this.enemies,
      this.boss,
      this.vfx,
      this.audio,
    );
    this.processKilledEnemies(relicTick.burnKills);
    if (relicTick.bossBurnDefeated && this.boss) {
      this.onBossDefeatedDetected();
    }

    // 8. PuzzleSystem tick (plates pressed by Player or Echo Clones, Stasis-locked gears, sliding gates, lava, pendulums)
    const puzzleEvents = this.puzzleSystem.update(simDt, {
      player: this.player,
      echoClones: this.chronoSystem.getEchoClones(),
      stasisFields: this.chronoSystem.getStasisFields(),
      extraStasisLockSec: this.effectiveStats.stasisDurationSec - 3.8,
    });
    for (let i = 0; i < puzzleEvents.length; i += 1) {
      this.handlePuzzleEvent(puzzleEvents[i]);
    }

    // 9. Wave & Boss Arena triggers (Campaign mode)
    if (!this.bossRushActive) {
      this.updateWaveTriggers(simDt);
      this.checkBossTriggerZone();
    }

    // 10. Enemy AI & Boss AI (respecting Diadem of Zero Hour global time dilation)
    const globalEnemyTimeScale = relicTick.globalEnemyTimeScale;

    const enemyAiRes = updateEnemiesAI(simDt, {
      enemies: this.enemies,
      player: this.player,
      boss: this.boss,
      projectiles: this.projectiles,
      obstacles: allObstacles,
      worldBounds,
      relicRuntime: this.relicRuntime,
      globalEnemyTimeScale,
      vfx: this.vfx,
      audio: this.audio,
      onChronoDodge,
    });
    if (enemyAiRes.parriesTriggered > 0) {
      this.evaluateAndNotifyAchievements();
    }

    if (this.boss && this.boss.state !== 'defeated') {
      const bossRes = updateBossAI(simDt, {
        boss: this.boss,
        player: this.player,
        enemies: this.enemies,
        projectiles: this.projectiles,
        obstacles: allObstacles,
        arenaBounds: activeArenaBounds,
        relicRuntime: this.relicRuntime,
        globalEnemyTimeScale,
        vfx: this.vfx,
        audio: this.audio,
        onChronoDodge,
      });

      this.activeBossBeams = bossRes.activeBeams;

      if (bossRes.spawnedBossStasisFields && bossRes.spawnedBossStasisFields.length > 0) {
        for (const sf of bossRes.spawnedBossStasisFields) {
          this.chronoSystem.addBossStasisField(
            sf.pos,
            sf.radius,
            sf.durationSec,
            sf.slowFactor,
          );
        }
      }

      if (bossRes.phaseChanged) {
        this.audio.setBossPhase(bossRes.newPhase);
        this.audio.duckMusic(0.5, 0.55);
        this.triggerHaptic([30, 30, 42]);
      }

      if (bossRes.calloutLine) {
        this.ui.showToast({
          eyebrow: `${this.boss.name} — Phase ${bossRes.newPhase}`,
          title: this.boss.title,
          description: bossRes.calloutLine,
          iconSymbol: '🔥',
          durationMs: 2600,
        });
      }

      for (const summoned of bossRes.spawnedEnemies) {
        saveManager.recordBestiaryDiscovery(summoned.kind);
        addUnique(this.saveData.unlockedCodex, summoned.kind);
      }

      if (bossRes.defeated) {
        this.onBossDefeatedDetected();
      }
    } else {
      this.activeBossBeams = [];
    }

    // 11. Projectiles update (Stasis freeze, Parry reflection, obstacle/enemy/player hits)
    const projRes = updateProjectiles(simDt, {
      projectiles: this.projectiles,
      player: this.player,
      enemies: this.enemies,
      boss: this.boss,
      obstacles: allObstacles,
      stasisFields: this.chronoSystem.getStasisFields(),
      relicRuntime: this.relicRuntime,
      worldBounds,
      globalEnemyTimeScale,
      vfx: this.vfx,
      audio: this.audio,
      onChronoDodge,
    });
    this.processKilledEnemies(projRes.enemiesKilled);
    if (projRes.bossDefeated && this.boss) {
      this.onBossDefeatedDetected();
    }

    // Tactile combat haptics for Perfect Parry & Player Hurt
    if (this.player.perfectParries > prevPerfectParries) {
      this.triggerHaptic([14, 24, 18]);
    } else if (this.player.damageTaken > prevDamageTaken) {
      this.triggerHaptic(26);
    }

    // Prune dead enemies once their death explosion has spawned
    if (this.enemies.length > 0) {
      this.enemies = this.enemies.filter((e) => e.state !== 'dead' && e.hp > 0);
    }

    // 12. Check player death
    if (!this.player.alive || this.player.hp <= 0) {
      this.player.alive = false;
      this.player.hp = 0;
      if (!this.playerDeathHandled) {
        this.handlePlayerDeath();
      }
      return;
    }

    // 13. Camera follow, mouse/touch look-ahead, Stasis audio/visual time-warp, dynamic lights & music mood
    this.updateCameraAndAtmosphere(
      rawDt,
      inputCam,
      globalEnemyTimeScale,
      moveDir,
      isMobileAim,
    );
  }

  private handleHeavyCleave(info: HeavyCleaveInfo): void {
    this.triggerHaptic([18, 16, 26]);
    this.vfx.floatingText.spawnBuff(
      info.pos.x,
      info.pos.y - 34,
      info.shieldsShattered > 0 ? 'GUARD SHATTERED!' : 'CRUCIBLE CLEAVE!',
      VFX_PALETTE.solarGold,
    );
    if (info.shieldsShattered > 0) {
      this.vfx.spawnShockwave(info.pos, info.range * 0.9, VFX_PALETTE.solarGold, 0.32, 5);
      this.audio.playSfx('stasis_shatter', 0.85, 0.06);
    }
  }

  private handleChronoDodge(info: ChronoDodgeInfo): void {
    this.audio.playSfx('chrono_dodge', 0.92, 0.04);
    this.vfx.camera.triggerSlowMo(0.35, 0.2, 5.2);
    this.vfx.camera.pulseZoom(1.06, 0.16, 0.08);
    this.vfx.triggerFlash(VFX_PALETTE.verdigrisTeal, 0.34, 0.16);
    this.vfx.spawnShockwave(info.pos, 86, VFX_PALETTE.verdigrisTeal, 0.3, 4);
    this.vfx.floatingText.spawnBuff(
      info.pos.x,
      info.pos.y - 36,
      'CHRONO DODGE!',
      VFX_PALETTE.verdigrisTeal,
    );
    this.triggerHaptic([10, 18, 14]);
  }

  // =========================================================================
  // SMART MOBILE AUTO-AIM & CHRONO POWERS (STASIS & ECHO REWIND)
  // =========================================================================

  private resolveMobileAimAngle(moveDir: Vec2, inputCam: CameraTransform): number {
    const px = this.player.pos.x;
    const py = this.player.pos.y;
    const moveMag = Math.hypot(moveDir.x, moveDir.y);
    const hasMove = moveMag > 0.15;
    const mx = hasMove ? moveDir.x / moveMag : 0;
    const my = hasMove ? moveDir.y / moveMag : 0;

    let bestScore = Infinity;
    let bestAngle: number | null = null;
    let bestPos: Vec2 | null = null;

    const considerTarget = (tx: number, ty: number): void => {
      const dx = tx - px;
      const dy = ty - py;
      const dist = Math.hypot(dx, dy);
      if (dist > MOBILE_AUTO_AIM_RANGE || dist < 1) return;

      let score = dist;
      if (hasMove) {
        const dot = (dx / dist) * mx + (dy / dist) * my;
        // Prefer targets ahead of the player's joystick direction while still favoring nearby threats
        score = dist * (1 - dot * 0.35);
      }
      if (score < bestScore) {
        bestScore = score;
        bestAngle = Math.atan2(dy, dx);
        bestPos = { x: tx, y: ty };
      }
    };

    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (enemy.state === 'dead' || enemy.hp <= 0) continue;
      considerTarget(enemy.pos.x, enemy.pos.y);
    }

    if (this.boss && this.boss.state !== 'defeated' && this.boss.hp > 0) {
      considerTarget(this.boss.pos.x, this.boss.pos.y);
    }

    this.mobileAutoAimTarget = bestPos;

    if (bestAngle !== null) {
      return bestAngle;
    }

    return this.input.getAimAngle(this.player.pos, inputCam);
  }

  private resolveMobileStasisTarget(aimDir: Vec2, worldBounds: Rect): Vec2 {
    const px = this.player.pos.x;
    const py = this.player.pos.y;

    let bestEnemyDist = MOBILE_STASIS_ENEMY_RANGE;
    let bestTarget: Vec2 | null = null;

    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (enemy.state === 'dead' || enemy.hp <= 0) continue;
      const dist = Math.hypot(enemy.pos.x - px, enemy.pos.y - py);
      if (dist <= bestEnemyDist) {
        bestEnemyDist = dist;
        bestTarget = { x: enemy.pos.x, y: enemy.pos.y };
      }
    }

    if (this.boss && this.boss.state !== 'defeated' && this.boss.hp > 0) {
      const dist = Math.hypot(this.boss.pos.x - px, this.boss.pos.y - py);
      if (dist <= bestEnemyDist) {
        bestEnemyDist = dist;
        bestTarget = { x: this.boss.pos.x, y: this.boss.pos.y };
      }
    }

    // If no enemy/boss is within 340px, assist Stasis puzzles by targeting a nearby spinning chrono_gear
    if (!bestTarget) {
      const props = this.puzzleSystem.getProps();
      let bestGearDist = MOBILE_STASIS_GEAR_RANGE;
      for (let i = 0; i < props.length; i += 1) {
        const prop = props[i];
        if (prop.kind !== 'chrono_gear' || prop.locked) continue;
        const dist = Math.hypot(prop.pos.x - px, prop.pos.y - py);
        if (dist <= bestGearDist) {
          bestGearDist = dist;
          bestTarget = { x: prop.pos.x, y: prop.pos.y };
        }
      }
    }

    const rawX = bestTarget ? bestTarget.x : px + aimDir.x * MOBILE_STASIS_FALLBACK_DIST;
    const rawY = bestTarget ? bestTarget.y : py + aimDir.y * MOBILE_STASIS_FALLBACK_DIST;
    return {
      x: clamp(rawX, worldBounds.x + 24, worldBounds.x + worldBounds.w - 24),
      y: clamp(rawY, worldBounds.y + 24, worldBounds.y + worldBounds.h - 24),
    };
  }

  private tryCastChronoStasis(
    aimDir: Vec2,
    worldBounds: Rect,
    isMobileAim: boolean,
  ): void {
    const targetPos: Vec2 = isMobileAim
      ? this.resolveMobileStasisTarget(aimDir, worldBounds)
      : {
          x: clamp(
            this.player.pos.x + aimDir.x * 120,
            worldBounds.x + 24,
            worldBounds.x + worldBounds.w - 24,
          ),
          y: clamp(
            this.player.pos.y + aimDir.y * 120,
            worldBounds.y + 24,
            worldBounds.y + worldBounds.h - 24,
          ),
        };

    const field = this.chronoSystem.castStasisField(this.player, targetPos, {
      equippedRelics: this.player.equippedRelics,
      chronoPath: this.saveData.chronoPath,
      stasisLensLevel: this.player.upgrades.stasisLens,
      radius: this.effectiveStats.stasisRadius,
      durationSec: this.effectiveStats.stasisDurationSec,
      damageMultiplier: this.effectiveStats.stasisDamageMult,
    });

    if (!field) return;

    this.vfx.onStasisFreeze(field.pos.x, field.pos.y, field.radius);
    this.audio.playSfx('stasis_cast', 0.9, 0.05);
  }

  private tryTriggerEchoRewind(
    obstacles: readonly ObstacleRect[],
    worldBounds: Rect,
  ): void {
    const rewindRes = this.chronoSystem.triggerEchoRewind(this.player, {
      equippedRelics: this.player.equippedRelics,
      chronoPath: this.saveData.chronoPath,
      bladeDamage: this.effectiveStats.bladeDamage,
      echoDamageRatio: this.effectiveStats.echoDamageRatio,
      echoDurationBonusSec: this.effectiveStats.echoDurationBonusSec,
      cooldownSec: 6.5 * this.effectiveStats.echoCooldownMult,
    });

    if (!rewindRes.triggered) return;

    // Ensure rewound position never clips into a closed gate or obstacle
    resolveCircleObstacles(this.player.pos, this.player.radius, obstacles);
    const clampedPos = clampToWorldBounds(
      this.player.pos,
      this.player.radius,
      worldBounds.x + worldBounds.w,
      worldBounds.y + worldBounds.h,
      worldBounds.x,
    );
    this.player.pos.x = clampedPos.x;
    this.player.pos.y = clampedPos.y;

    this.vfx.onRewind(
      rewindRes.fromPos.x,
      rewindRes.fromPos.y,
      this.player.pos.x,
      this.player.pos.y,
    );
    this.triggerHaptic([12, 20, 12]);
    if (rewindRes.healedHp > 0) {
      this.vfx.onHeal(this.player.pos.x, this.player.pos.y, rewindRes.healedHp);
      this.audio.playSfx('heal_chime', 0.65, 0.06);
    }
    this.audio.playSfx('echo_rewind', 0.9, 0.04);
    this.audio.triggerRewindWarp();
  }

  private handleChronoEvents(events: readonly ChronoEvent[]): void {
    const shardMult = getShardGainMultiplier(this.player);

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      switch (ev.type) {
        case 'echo_slash':
          this.vfx.spawnSlashTrail({
            pos: ev.pos,
            angle: ev.angle,
            arcSpan: Math.PI * 0.9,
            radius: ev.radius,
            color: VFX_PALETTE.verdigrisTeal,
            glowColor: VFX_PALETTE.oxidizedSeafoam,
            duration: 0.22,
          });
          this.audio.playSfx('echo_strike', 0.62, 0.08);
          break;

        case 'echo_hit':
          this.sessionEchoHits += 1;
          this.player.comboCount += 1;
          this.player.comboTimer = 3.5;
          if (this.player.comboCount > this.player.maxCombo) {
            this.player.maxCombo = this.player.comboCount;
          }
          if (this.settings.showDamageNumbers) {
            this.vfx.spawnFloatingText(
              { x: ev.pos.x, y: ev.pos.y - 16 },
              `${ev.damage}`,
              VFX_PALETTE.oxidizedSeafoam,
              0.95,
            );
          }
          if (ev.killed) {
            if (ev.isBoss && this.boss) {
              this.onBossDefeatedDetected();
            } else {
              const killedEnemy = this.enemies.find((e) => e.id === ev.targetId);
              if (killedEnemy) {
                const spec = BESTIARY_BY_ID[killedEnemy.kind];
                const shards = Math.max(1, Math.round(killedEnemy.dropShards * shardMult));
                this.player.emberShards += shards;
                this.player.score += spec ? spec.scoreValue : 150;
                this.vfx.onEnemyDeath(
                  killedEnemy.pos.x,
                  killedEnemy.pos.y,
                  spec?.colorAccent ?? VFX_PALETTE.verdigrisTeal,
                  false,
                );
                this.vfx.onPickupShards(killedEnemy.pos.x, killedEnemy.pos.y - 10, shards);
                this.audio.playSfx('enemy_death', 0.8, 0.08);
                this.processKilledEnemies([killedEnemy]);
              }
            }
          }
          break;

        case 'echo_detonation':
          this.vfx.spawnShockwave(ev.pos, ev.radius, VFX_PALETTE.oxidizedSeafoam, 0.35, 5);
          this.vfx.spawnBurst({
            pos: ev.pos,
            kind: 'spark',
            count: 24,
            color: VFX_PALETTE.oxidizedSeafoam,
            secondaryColor: VFX_PALETTE.solarGold,
            speedMin: 90,
            speedMax: 300,
            lifeMin: 0.2,
            lifeMax: 0.55,
          });
          this.vfx.addScreenShake(0.35);
          this.audio.playSfx('stasis_shatter', 0.8, 0.06);
          break;

        case 'stasis_capture':
          this.sessionStasisFrozen += 1;
          this.audio.playSfx('stasis_tick', 0.55, 0.08);
          break;

        case 'stasis_shatter': {
          let shattered = false;
          // Also detonate any PlayerCombat-tracked kinetic damage in relicRuntime on this exact frame
          for (const enemy of this.enemies) {
            if (this.relicRuntime.stasisStoredDamage.has(enemy.id)) {
              const det = detonateStasisTarget(
                enemy.id,
                enemy.pos,
                this.player,
                this.enemies,
                this.boss,
                this.relicRuntime,
                this.vfx,
                this.audio,
              );
              if (det.detonatedDamage > 0) shattered = true;
              this.processKilledEnemies(det.killedEnemies);
              if (det.bossDefeated && this.boss) {
                this.onBossDefeatedDetected();
              }
            }
          }
          if (this.boss && this.relicRuntime.stasisStoredDamage.has(this.boss.id)) {
            const det = detonateStasisTarget(
              this.boss.id,
              this.boss.pos,
              this.player,
              this.enemies,
              this.boss,
              this.relicRuntime,
              this.vfx,
              this.audio,
            );
            if (det.detonatedDamage > 0) shattered = true;
            this.processKilledEnemies(det.killedEnemies);
            if (det.bossDefeated) {
              this.onBossDefeatedDetected();
            }
          }

          if (ev.totalDetonatedDamage > 0) {
            shattered = true;
            this.vfx.onStasisShatter(ev.pos.x, ev.pos.y, ev.radius, ev.totalDetonatedDamage);
            this.audio.playSfx('stasis_shatter', 0.9, 0.05);
            for (const target of ev.hitTargets) {
              if (target.killed) {
                if (target.isBoss && this.boss) {
                  this.onBossDefeatedDetected();
                } else {
                  const killedEnemy = this.enemies.find((e) => e.id === target.targetId);
                  if (killedEnemy) {
                    const spec = BESTIARY_BY_ID[killedEnemy.kind];
                    const shards = Math.max(1, Math.round(killedEnemy.dropShards * shardMult));
                    this.player.emberShards += shards;
                    this.player.score += spec ? spec.scoreValue : 150;
                    this.processKilledEnemies([killedEnemy]);
                  }
                }
              }
            }
          }
          if (shattered) {
            this.triggerHaptic([22, 18, 28]);
          }
          break;
        }

        case 'stasis_siphon_heal':
          this.vfx.onHeal(ev.pos.x, ev.pos.y, ev.healHp);
          this.audio.playSfx('heal_chime', 0.65, 0.06);
          break;

        default:
          break;
      }
    }
  }

  // =========================================================================
  // PUZZLE EVENTS (GATES, PLATES, GEARS, SHRINES, ANVILS, HAZARDS)
  // =========================================================================

  private handlePuzzleEvent(ev: PuzzleEvent): void {
    switch (ev.type) {
      case 'plate_pressed':
        this.audio.playSfx('plate_press', 0.78, 0.05);
        this.vfx.spawnShockwave(ev.pos, 46, VFX_PALETTE.verdigrisTeal, 0.25, 3);
        break;

      case 'gear_locked':
        this.audio.playSfx('gear_lock', 0.85, 0.05);
        this.vfx.spawnShockwave(ev.pos, 58, VFX_PALETTE.stasisAmber, 0.3, 4);
        this.vfx.floatingText.spawnCallout(ev.pos.x, ev.pos.y - 26, 'GEAR LOCKED');
        break;

      case 'gate_opened':
        this.audio.playSfx('gate_open', 0.95, 0.03);
        this.vfx.addScreenShake(0.32);
        this.vfx.spawnBurst({
          pos: ev.pos,
          kind: 'dust',
          count: 18,
          color: VFX_PALETTE.burnishedBrass,
          speedMin: 40,
          speedMax: 150,
          lifeMin: 0.3,
          lifeMax: 0.7,
        });
        this.ui.showToast({
          eyebrow: 'Mechanism Unsealed',
          title: `${ev.label} Opened`,
          description: 'The way forward into the chamber is clear.',
          iconSymbol: '⚙',
          durationMs: 2600,
        });
        break;

      case 'hazard_hit': {
        const dmgRes = applyPlayerDamage(
          this.player,
          ev.damage,
          ev.pos,
          this.relicRuntime,
          {
            parryable: false,
            knockback: 220,
            vfx: this.vfx,
            audio: this.audio,
          },
        );
        if (dmgRes.died) {
          this.handlePlayerDeath();
        }
        break;
      }

      case 'shrine_activated': {
        this.audio.playSfx('shrine_chime', 0.92, 0.03);
        this.vfx.spawnShockwave(ev.pos, 110, VFX_PALETTE.solarGold, 0.45, 4);
        this.vfx.onPickupShards(ev.pos.x, ev.pos.y - 16, ev.rewardShards);
        this.vfx.onHeal(this.player.pos.x, this.player.pos.y, ev.healAmount);

        this.player.emberShards += ev.rewardShards;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + ev.healAmount);
        this.saveData.emberShards = this.player.emberShards;

        if (ev.unlockNodeId) {
          addUnique(this.saveData.visitedTimelineNodes, ev.unlockNodeId);
        }
        this.saveData.storyFlags[`shrine_${this.currentChapter.id}_visited`] = true;
        this.evaluateAndNotifyAchievements();
        this.persistAutosave();

        const sceneId = ev.sceneId ?? this.currentChapter.shrineSceneId;
        const scene = getDialogueSceneById(sceneId);
        if (scene) {
          this.openStoryDialogue(scene, () => {
            this.persistAutosave();
          });
        }
        break;
      }

      case 'anvil_opened':
        this.audio.playSfx('anvil_forge', 0.8, 0.04);
        this.clearAllActiveInputs();
        this.ui.openForge(this.buildForgeSnapshot(), 'upgrades');
        break;

      default:
        break;
    }
  }

  // =========================================================================
  // WAVE TRIGGERS & BOSS ENCOUNTER FLOW
  // =========================================================================

  private updateWaveTriggers(simDt: number): void {
    const ch = this.currentChapter;
    const chapterScale = CHAPTER_SCALE_BY_ID[ch.id];

    // Trigger waves as player advances into trigger zones (or clears prior wave and approaches)
    for (let i = 0; i < ch.waves.length; i += 1) {
      const wave = ch.waves[i];
      if (this.triggeredWaveIds.has(wave.id)) continue;

      const inZone = rectContainsPoint(wave.triggerZone, this.player.pos);
      const passedX = this.player.pos.x >= wave.triggerZone.x - 16;

      if (inZone || passedX) {
        this.triggeredWaveIds.add(wave.id);
        for (const sp of wave.spawns) {
          this.pendingWaveSpawns.push({
            delaySec: (sp.delayMs ?? 0) / 1000,
            kind: sp.kind,
            x: sp.x,
            y: sp.y,
            elite: Boolean(sp.elite),
            waveId: wave.id,
          });
        }
        this.audio.playSfx('gear_turn', 0.72, 0.06);
        this.vfx.floatingText.spawnCallout(
          this.player.pos.x,
          this.player.pos.y - 42,
          wave.label.toUpperCase(),
        );
      }
    }

    // Drain delayed wave spawns
    if (this.pendingWaveSpawns.length > 0) {
      const remaining: PendingWaveSpawn[] = [];
      for (let i = 0; i < this.pendingWaveSpawns.length; i += 1) {
        const sp = this.pendingWaveSpawns[i];
        sp.delaySec -= simDt;
        if (sp.delaySec <= 0) {
          const enemy = createEnemy(sp.kind, sp.x, sp.y, chapterScale, sp.elite);
          this.enemies.push(enemy);
          saveManager.recordBestiaryDiscovery(sp.kind);
          addUnique(this.saveData.unlockedCodex, sp.kind);
          this.vfx.spawnBurst({
            pos: enemy.pos,
            kind: 'ember',
            count: 14,
            color: VFX_PALETTE.emberVermilion,
            secondaryColor: VFX_PALETTE.solarGold,
            speedMin: 40,
            speedMax: 160,
            lifeMin: 0.25,
            lifeMax: 0.55,
          });
        } else {
          remaining.push(sp);
        }
      }
      this.pendingWaveSpawns = remaining;
    }
  }

  private checkBossTriggerZone(): void {
    if (this.bossTriggered) return;
    const ch = this.currentChapter;
    if (!rectContainsPoint(ch.bossTriggerZone, this.player.pos)) return;

    this.bossTriggered = true;
    this.clearAllActiveInputs();

    const bossId = ch.bossId;
    if (!bossId) return;

    const spawnChapterBoss = (): void => {
      this.boss = createBoss(bossId, ch.bossSpawn);
      this.bossDamageTakenStart = this.player.damageTaken;
      saveManager.recordBestiaryDiscovery(bossId);
      addUnique(this.saveData.unlockedCodex, bossId);

      this.setMusicMoodSafe(ch.musicBoss);
      this.audio.setBossPhase(1);
      this.audio.playSfx('boss_roar', 0.95, 0.03);
      this.vfx.camera.pulseZoom(1.09, 0.55, 0.14);
      this.vfx.camera.addTrauma(0.55);
      this.vfx.spawnShockwave(this.boss.pos, 165, VFX_PALETTE.emberVermilion, 0.45, 5);
      this.vfx.floatingText.spawnBuff(
        this.boss.pos.x,
        this.boss.pos.y - this.boss.radius - 32,
        `${this.boss.name.toUpperCase()}`,
        VFX_PALETTE.solarGold,
      );
      this.announceAgentPresence('boss_fight');
    };

    const preBossScene = getDialogueSceneById(ch.preBossSceneId);
    if (preBossScene) {
      this.openStoryDialogue(preBossScene, spawnChapterBoss);
    } else {
      spawnChapterBoss();
    }
  }

  private onBossDefeatedDetected(): void {
    if (this.bossDefeatedHandled || !this.boss) return;
    this.bossDefeatedHandled = true;
    this.boss.hp = 0;
    this.boss.state = 'defeated';
    this.boss.telegraphKind = 'none';
    this.activeBossBeams = [];
    this.vfx.lighting.clearFrameTelegraphs();

    const spec = BESTIARY_BY_ID[this.boss.bossId];
    const shardMult = getShardGainMultiplier(this.player);
    const bossShards = Math.round((spec?.shardReward ?? 120) * shardMult);
    const bossScore = spec?.scoreValue ?? 1200;

    // Dramatic slow-mo kill cam + death explosion + boss_defeat SFX
    this.vfx.onEnemyDeath(
      this.boss.pos.x,
      this.boss.pos.y,
      spec?.colorAccent ?? VFX_PALETTE.solarGold,
      true,
    );
    this.vfx.onPickupShards(this.boss.pos.x, this.boss.pos.y - 14, bossShards);
    this.audio.playSfx('boss_defeat', 1.0, 0.02);
    this.audio.duckMusic(1.2, 0.35);

    // Clear enemy projectiles & surviving minions cleanly on boss defeat
    this.projectiles = [];
    for (const enemy of this.enemies) {
      if (enemy.state !== 'dead' && enemy.hp > 0) {
        this.vfx.onEnemyDeath(enemy.pos.x, enemy.pos.y, VFX_PALETTE.emberVermilion, false);
        enemy.hp = 0;
        enemy.state = 'dead';
      }
    }
    this.enemies = [];

    // Award rewards, bestiary kill, flawless check
    this.player.emberShards += bossShards;
    this.player.chronoCores += 1;
    this.player.score += bossScore;
    this.killCounts[this.boss.bossId] = (this.killCounts[this.boss.bossId] ?? 0) + 1;
    addUnique(this.saveData.defeatedBosses, this.boss.bossId);
    saveManager.recordBestiaryDiscovery(this.boss.bossId);

    if (this.player.damageTaken === this.bossDamageTakenStart) {
      this.sessionFlawlessBosses += 1;
    }

    this.bossDeathDelayTimer = BOSS_DEATH_DRAMATIC_DELAY_SEC;
  }

  private finalizeBossVictory(): void {
    if (!this.boss) return;

    // Daily Sundering flow
    if (this.dailySunderingActive) {
      const ch = this.currentChapter;
      const challenge = this.nexusState?.dailySundering;
      const bonusShards = challenge?.bonusShards ?? 120;
      const targetParMs = challenge?.targetTimeMs ?? ch.parTimeMs;

      this.player.emberShards += bonusShards;
      const gradeRes = this.progression.evaluateGrade({
        clearTimeMs: this.runElapsedMs,
        parTimeMs: targetParMs,
        damageTaken: this.player.damageTaken,
        perfectParries: this.player.perfectParries,
        maxCombo: this.player.maxCombo,
      });
      const finalScore =
        this.player.score +
        this.progression.calculateScore({
          clearTimeMs: this.runElapsedMs,
          parTimeMs: targetParMs,
          damageTaken: this.player.damageTaken,
          perfectParries: this.player.perfectParries,
          maxCombo: this.player.maxCombo,
        });

      const endingId = resolveEndingId(this.saveData.pathAffinity);
      const summary: RunSummary = {
        mode: 'speedrun',
        victory: true,
        playerName: this.saveData.playerName || 'Kaelen',
        score: finalScore,
        timeMs: Math.round(this.runElapsedMs),
        grade: gradeRes.grade,
        ending: endingId,
        chronoPath: this.saveData.chronoPath,
        chaptersCleared: 1,
        relicsCount: this.saveData.unlockedRelics.length,
        bossesDefeated: 1,
        maxCombo: this.player.maxCombo,
        perfectParries: this.player.perfectParries,
        damageTaken: this.player.damageTaken,
        echoesUsed: this.player.echoesTriggered,
        completedAt: new Date().toISOString(),
      };

      this.dailySunderingActive = false;
      this.evaluateAndNotifyAchievements();
      this.syncSaveDataFromLiveState();
      this.persistAutosave();

      // Submit to ChronoNexus Daily Sundering Leaderboard + Live Run Feed + Personal Journal
      void chronoAgentClient
        .submitDailyRun({
          playerName: summary.playerName,
          dateKey: this.dailySunderingDateKey || undefined,
          score: summary.score,
          timeMs: summary.timeMs,
          grade: summary.grade,
          chronoPath: summary.chronoPath,
          relicsCount: summary.relicsCount,
        })
        .then((res) => {
          if (res?.ok) {
            this.ui.showToast({
              eyebrow: `Daily Sundering • Rank #${res.entry.rank}`,
              title: 'Chronicle Recorded',
              description: `Submitted to today's Daily Leaderboard (${res.totalToday} runs today).`,
              iconSymbol: '☀',
              durationMs: 3600,
            });
          }
        });
      this.reportRunToChronoAgents(summary);

      this.clearAllActiveInputs();
      this.setMusicMoodSafe('victory');
      this.mode = 'victory';
      this.ui.showVictory(summary);
      return;
    }

    // Boss Rush flow
    if (this.bossRushActive) {
      if (this.bossRushIndex + 1 < this.bossRushQueue.length) {
        this.bossRushIndex += 1;
        this.bossRushTransitionTimer = BOSS_RUSH_TRANSITION_DELAY_SEC;
        this.ui.showToast({
          eyebrow: 'Warden Vanquished',
          title: `Next Challenger Incoming (${this.bossRushIndex + 1}/${this.bossRushQueue.length})`,
          description: 'Restoring 50% Vitality & resetting Chrono cooldowns...',
          iconSymbol: '⏳',
          durationMs: 1800,
        });
        return;
      }

      // Boss Rush Complete!
      if (this.bossRushIsFullGauntlet) {
        this.sessionBossRushClears += 1;
      }
      this.evaluateAndNotifyAchievements();
      this.syncSaveDataFromLiveState();
      this.persistAutosave();

      const totalParMs = this.bossRushIsFullGauntlet ? 360_000 : 85_000;
      const gradeRes = this.progression.evaluateGrade({
        clearTimeMs: this.runElapsedMs,
        parTimeMs: totalParMs,
        damageTaken: this.player.damageTaken,
        perfectParries: this.player.perfectParries,
        maxCombo: this.player.maxCombo,
      });

      const finalScore =
        this.player.score +
        this.progression.calculateScore({
          clearTimeMs: this.runElapsedMs,
          parTimeMs: totalParMs,
          damageTaken: this.player.damageTaken,
          perfectParries: this.player.perfectParries,
          maxCombo: this.player.maxCombo,
        });

      const endingId = resolveEndingId(this.saveData.pathAffinity);
      const summary: RunSummary = {
        mode: 'boss_rush',
        victory: true,
        playerName: this.saveData.playerName || 'Kaelen',
        score: finalScore,
        timeMs: Math.round(this.runElapsedMs),
        grade: gradeRes.grade,
        ending: endingId,
        chronoPath: this.saveData.chronoPath,
        chaptersCleared: this.bossRushQueue.length,
        relicsCount: this.saveData.unlockedRelics.length,
        bossesDefeated: this.bossRushQueue.length,
        maxCombo: this.player.maxCombo,
        perfectParries: this.player.perfectParries,
        damageTaken: this.player.damageTaken,
        echoesUsed: this.player.echoesTriggered,
        completedAt: new Date().toISOString(),
      };

      this.reportRunToChronoAgents(summary);

      this.clearAllActiveInputs();
      this.setMusicMoodSafe('victory');
      this.mode = 'victory';
      this.ui.showVictory(summary);
      return;
    }

    // Campaign Chapter Clear!
    const ch = this.currentChapter;
    const chapterDamageTaken = Math.max(0, this.player.damageTaken - this.chapterStartDamageTaken);
    const chapterParries = Math.max(0, this.player.perfectParries - this.chapterStartParries);

    const gradeRes = this.progression.evaluateGrade({
      clearTimeMs: this.chapterElapsedMs,
      parTimeMs: ch.parTimeMs,
      damageTaken: chapterDamageTaken,
      perfectParries: chapterParries,
      maxCombo: this.player.maxCombo,
    });
    const chapterScore = this.progression.calculateScore({
      clearTimeMs: this.chapterElapsedMs,
      parTimeMs: ch.parTimeMs,
      damageTaken: chapterDamageTaken,
      perfectParries: chapterParries,
      maxCombo: this.player.maxCombo,
    });
    this.player.score += chapterScore;

    if (gradeRes.grade === 'S') {
      this.sessionSRanks += 1;
    }

    addUnique(this.saveData.completedChapters, ch.id);
    if (ch.id < 5) {
      const nextChapter = (ch.id + 1) as ChapterId;
      addUnique(this.saveData.unlockedChapters, nextChapter);
    }

    saveManager.recordChapterClear(ch.id, gradeRes.grade, this.chapterElapsedMs, chapterScore);
    this.audio.playSfx('chapter_clear', 0.9, 0.02);

    this.ui.showToast({
      eyebrow: `${ch.numberLabel} Cleared — Grade ${gradeRes.grade}`,
      title: `${ch.title} Complete`,
      description: `+1 Chrono Core • Score +${chapterScore.toLocaleString()}`,
      iconSymbol: '✦',
      durationMs: 3600,
    });

    this.syncSaveDataFromLiveState();
    this.evaluateAndNotifyAchievements();
    this.persistAutosave();

    // Open chapter's Post-Boss Branching Temporal Choice dialogue
    const postScene = getDialogueSceneById(ch.postBossSceneId);
    if (postScene) {
      this.openStoryDialogue(postScene, (lastChoice) => {
        this.afterPostBossDialogue(ch.id, lastChoice);
      });
    } else {
      this.afterPostBossDialogue(ch.id, undefined);
    }
  }

  private advanceBossRushStage(): void {
    const nextBossId = this.bossRushQueue[this.bossRushIndex];
    if (!nextBossId) return;
    this.loadBossRushStage(nextBossId, false);
  }

  private afterPostBossDialogue(
    clearedChapter: ChapterId,
    lastChoice?: DialogueChoiceData,
  ): void {
    this.syncSaveDataFromLiveState();
    this.persistAutosave();

    if (clearedChapter < 5) {
      const nextChapter = (clearedChapter + 1) as ChapterId;
      this.loadChapter(nextChapter, { preserveScore: true, showBanner: false });
      this.persistAutosave();

      const arrivalScene = getDialogueSceneById(CHAPTER_BY_ID[nextChapter].introSceneId);
      if (arrivalScene) {
        this.openStoryDialogue(arrivalScene, () => {
          this.ui.showChapterIntro(nextChapter, 2800);
        });
      } else {
        this.ui.showChapterIntro(nextChapter, 2800);
      }
      return;
    }

    // Chapter 5 Complete -> Resolve Ending, Unlock Ending Node/Reward, and Open Victory Screen!
    const chosenEndingId: EndingId =
      lastChoice?.endingId ??
      resolveEndingId(this.saveData.pathAffinity, lastChoice?.pathShift?.path);
    const endingData =
      chosenEndingId === 'ending_preserver'
        ? getEndingByPath('preserver')
        : chosenEndingId === 'ending_breaker'
          ? getEndingByPath('breaker')
          : getEndingByPath('weaver');

    addUnique(this.saveData.unlockedEndings, endingData.id);
    addUnique(this.saveData.visitedTimelineNodes, endingData.unlockNodeId);
    saveManager.recordUnlockedEnding(endingData.id);

    this.player.emberShards += endingData.rewardShards;
    this.syncSaveDataFromLiveState();
    this.evaluateAndNotifyAchievements(true);
    this.persistAutosave();

    const campaignParMs = 620_000;
    const finalGradeRes = this.progression.evaluateGrade({
      clearTimeMs: this.runElapsedMs,
      parTimeMs: campaignParMs,
      damageTaken: this.player.damageTaken,
      perfectParries: this.player.perfectParries,
      maxCombo: this.player.maxCombo,
    });

    const summary: RunSummary = {
      mode: 'campaign',
      victory: true,
      playerName: this.saveData.playerName || 'Kaelen',
      score: Math.max(this.player.score, this.saveData.bestScore),
      timeMs: Math.round(this.runElapsedMs),
      grade: finalGradeRes.grade,
      ending: endingData.id,
      chronoPath: this.saveData.chronoPath,
      chaptersCleared: this.saveData.completedChapters.length,
      relicsCount: this.saveData.unlockedRelics.length,
      bossesDefeated: this.saveData.defeatedBosses.length,
      maxCombo: this.player.maxCombo,
      perfectParries: this.player.perfectParries,
      damageTaken: this.player.damageTaken,
      echoesUsed: this.player.echoesTriggered,
      completedAt: new Date().toISOString(),
    };

    this.reportRunToChronoAgents(summary);

    this.clearAllActiveInputs();
    this.setMusicMoodSafe('victory');
    this.mode = 'victory';
    this.ui.showVictory(summary);
  }

  private handlePlayerDeath(): void {
    this.playerDeathHandled = true;
    this.clearAllActiveInputs();
    this.vfx.lighting.clearFrameTelegraphs();
    this.audio.setTimeWarp(0);
    this.audio.playSfx('game_over', 0.95, 0.02);
    this.audio.duckMusic(1.5, 0.35);
    this.vfx.addScreenShake(0.65);
    this.vfx.triggerFlash(VFX_PALETTE.moltenCrimson, 0.55, 0.35);
    this.mode = 'gameover';
    this.ui.showGameOver(
      this.bossRushActive && this.boss
        ? `Boss Rush — ${this.boss.name}`
        : `${this.currentChapter.numberLabel}: ${this.currentChapter.title}`,
    );
  }

  // =========================================================================
  // DIALOGUE & BRANCHING TEMPORAL CHOICES
  // =========================================================================

  private openStoryDialogue(
    scene: DialogueSceneData,
    onDone: (lastChoice?: DialogueChoiceData) => void,
  ): void {
    this.clearAllActiveInputs();
    this.audio.duckMusic(0.4, 0.65);

    this.ui.openDialogue(
      scene,
      {
        onChoiceSelected: (choice) => this.applyDialogueChoice(choice),
        onSceneComplete: (finishedScene, lastChoice) => {
          if (finishedScene.onCompleteFlag) {
            this.saveData.storyFlags[finishedScene.onCompleteFlag] = true;
          }
          if (finishedScene.unlockNodeId) {
            addUnique(this.saveData.visitedTimelineNodes, finishedScene.unlockNodeId);
          }
          this.evaluateAndNotifyAchievements();
          this.persistAutosave();
          onDone(lastChoice);
        },
      },
      {
        storyFlags: this.saveData.storyFlags,
        chronoPath: this.saveData.chronoPath,
      },
    );
  }

  private applyDialogueChoice(choice: DialogueChoiceData): void {
    if (choice.setFlag) {
      this.saveData.storyFlags[choice.setFlag.key] = choice.setFlag.value;
    }

    if (choice.pathShift) {
      const { path, amount } = choice.pathShift;
      this.saveData.pathAffinity[path] = (this.saveData.pathAffinity[path] ?? 0) + amount;
      this.saveData.chronoPath = computeDominantPath(this.saveData.pathAffinity);
      this.recomputePlayerStats(true);
    }

    if (choice.grantShards && choice.grantShards > 0) {
      this.player.emberShards += choice.grantShards;
      this.saveData.emberShards = this.player.emberShards;
      this.audio.playSfx('pickup_shard', 0.8, 0.05);
    }

    if (choice.grantRelicId && RELIC_BY_ID[choice.grantRelicId]) {
      const relic = RELIC_BY_ID[choice.grantRelicId];
      const added = addUnique(this.saveData.unlockedRelics, relic.id);
      if (added) {
        addUnique(this.player.relics, relic.id);
        if (this.saveData.equippedRelics.length < MAX_EQUIPPED_RELICS) {
          addUnique(this.saveData.equippedRelics, relic.id);
          addUnique(this.player.equippedRelics, relic.id);
          this.recomputePlayerStats(true);
        }
        this.audio.playSfx('pickup_relic', 0.9, 0.04);
        this.ui.showToast({
          eyebrow: 'Chrono Relic Acquired',
          title: relic.name,
          description: relic.passiveEffect.summary,
          iconSymbol: '◈',
          durationMs: 3600,
        });
      }
    }

    if (choice.unlockNodeId) {
      addUnique(this.saveData.visitedTimelineNodes, choice.unlockNodeId);
    }

    this.evaluateAndNotifyAchievements();
    this.persistAutosave();
  }

  // =========================================================================
  // FORGE UPGRADES, RELICS & PROGRESSION
  // =========================================================================

  private recomputePlayerStats(preserveHpRatio: boolean): void {
    this.player.upgrades = { ...this.saveData.upgrades };
    this.player.relics = [...this.saveData.unlockedRelics];
    this.player.equippedRelics = [...this.saveData.equippedRelics];

    this.effectiveStats = this.progression.computeStats(
      this.player.upgrades,
      this.player.equippedRelics,
      this.saveData.chronoPath,
      {
        currentHpRatio: this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1,
        tempoStacks: this.relicRuntime.tempoStacks,
      },
    );

    this.progression.applyStatsToPlayer(
      this.player,
      this.effectiveStats,
      preserveHpRatio,
    );
    syncPlayerRelicCaps(this.player, this.relicRuntime, this.effectiveStats);
  }

  private handlePurchaseUpgrade(trackId: UpgradeTrackId): boolean {
    const currentLevel = this.saveData.upgrades[trackId];
    const cost = getUpgradeCost(trackId, currentLevel);
    if (!cost) return false;
    if (
      this.player.emberShards < cost.shards ||
      this.player.chronoCores < cost.cores
    ) {
      return false;
    }

    this.player.emberShards -= cost.shards;
    this.player.chronoCores -= cost.cores;
    this.saveData.upgrades[trackId] = currentLevel + 1;
    this.saveData.emberShards = this.player.emberShards;
    this.saveData.chronoCores = this.player.chronoCores;

    this.recomputePlayerStats(false);
    this.audio.playSfx('forge_hammer', 0.9, 0.05);
    this.persistAutosave();
    return true;
  }

  private handlePurchaseRelic(relicId: string): boolean {
    const relic = RELIC_BY_ID[relicId];
    if (!relic) return false;
    if (this.saveData.unlockedRelics.includes(relicId)) return false;
    if (this.player.emberShards < relic.cost) return false;

    this.player.emberShards -= relic.cost;
    this.saveData.emberShards = this.player.emberShards;
    addUnique(this.saveData.unlockedRelics, relicId);
    addUnique(this.player.relics, relicId);

    // Auto-equip if a socket is free
    if (this.saveData.equippedRelics.length < MAX_EQUIPPED_RELICS) {
      addUnique(this.saveData.equippedRelics, relicId);
      addUnique(this.player.equippedRelics, relicId);
    }

    this.recomputePlayerStats(true);
    this.audio.playSfx('pickup_relic', 0.85, 0.04);
    this.evaluateAndNotifyAchievements();
    this.persistAutosave();
    return true;
  }

  private handleToggleEquipRelic(relicId: string): boolean {
    if (!this.saveData.unlockedRelics.includes(relicId)) return false;

    const idx = this.saveData.equippedRelics.indexOf(relicId);
    if (idx >= 0) {
      this.saveData.equippedRelics.splice(idx, 1);
    } else {
      if (this.saveData.equippedRelics.length >= MAX_EQUIPPED_RELICS) {
        return false;
      }
      this.saveData.equippedRelics.push(relicId);
    }

    this.recomputePlayerStats(true);
    this.audio.playSfx('ui_click', 0.7, 0.05);
    this.persistAutosave();
    return true;
  }

  // =========================================================================
  // KILL TRACKING & ACHIEVEMENTS
  // =========================================================================

  private processKilledEnemies(killed: readonly EnemyState[]): void {
    if (killed.length === 0) return;

    for (let i = 0; i < killed.length; i += 1) {
      const enemy = killed[i];
      this.sessionKills += 1;
      this.killCounts[enemy.kind] = (this.killCounts[enemy.kind] ?? 0) + 1;
      saveManager.recordBestiaryDiscovery(enemy.kind);
      addUnique(this.saveData.unlockedCodex, enemy.kind);
    }

    this.evaluateAndNotifyAchievements();
  }

  private buildAchievementEvalStats(campaignJustCleared = false): AchievementEvalStats {
    const profile = saveManager.loadGlobalProfile();
    const sRankCount = Object.values(profile.bestChapterRecords).filter(
      (r) => r?.bestGrade === 'S',
    ).length;

    return buildAchievementStatsFromSave(this.saveData, {
      enemiesDefeated: this.sessionKills,
      parriesLanded: this.player.perfectParries,
      stasisTargetsFrozen: this.player.stasisCaptures + this.sessionStasisFrozen,
      echoComboHits: this.sessionEchoHits,
      defeatedBosses: this.saveData.defeatedBosses,
      sRanksEarned: Math.max(sRankCount, this.sessionSRanks),
      campaignCleared: campaignJustCleared || this.saveData.completedChapters.length >= 5,
      campaignTimeMs: campaignJustCleared ? this.runElapsedMs : undefined,
      relicsOwnedCount: this.saveData.unlockedRelics.length,
      timelineNodesUnlockedCount: this.saveData.visitedTimelineNodes.length,
      distinctEndingsCount: Math.max(
        profile.unlockedEndings.length,
        this.saveData.unlockedEndings.length,
      ),
      bossRushClears: this.sessionBossRushClears,
      flawlessBossKills: this.sessionFlawlessBosses,
    });
  }

  private evaluateAndNotifyAchievements(campaignJustCleared = false): void {
    const profile = saveManager.loadGlobalProfile();
    const alreadyUnlocked = Array.from(
      new Set([...profile.unlockedAchievements, ...this.saveData.unlockedAchievements]),
    );
    const stats = this.buildAchievementEvalStats(campaignJustCleared);
    const unlockRes = this.progression.evaluateAchievements(stats, alreadyUnlocked);

    if (unlockRes.newlyUnlockedIds.length === 0) return;

    if (unlockRes.totalRewardShards > 0) {
      this.player.emberShards += unlockRes.totalRewardShards;
      this.saveData.emberShards = this.player.emberShards;
    }

    for (const achId of unlockRes.newlyUnlockedIds) {
      addUnique(this.saveData.unlockedAchievements, achId);
      saveManager.recordGlobalAchievement(achId);
      this.ui.showAchievementToast(achId);
    }
  }

  // =========================================================================
  // CAMERA, LIGHTING, POST-FX & DYNAMIC MUSIC MOOD
  // =========================================================================

  private applyChapterStaticLights(chapter: ChapterData): void {
    const lights: LightSource[] = [];
    for (const prop of chapter.props) {
      if (prop.kind === 'brazier') {
        lights.push({
          pos: { x: prop.x, y: prop.y },
          radius: 175,
          color: VFX_PALETTE.emberVermilion,
          intensity: 0.48,
          flicker: 0.14,
          pulseSpeed: 7.5,
        });
      } else if (prop.kind === 'shrine') {
        lights.push({
          pos: { x: prop.x, y: prop.y },
          radius: 155,
          color: VFX_PALETTE.solarGold,
          intensity: 0.42,
          flicker: 0.08,
          pulseSpeed: 3.8,
        });
      } else if (prop.kind === 'anvil') {
        lights.push({
          pos: { x: prop.x, y: prop.y },
          radius: 150,
          color: VFX_PALETTE.burnishedBrass,
          intensity: 0.44,
          flicker: 0.12,
          pulseSpeed: 5.2,
        });
      } else if (prop.kind === 'hazard_lava') {
        lights.push({
          pos: { x: prop.x, y: prop.y },
          radius: Math.max(prop.w, prop.h) * 0.95,
          color: VFX_PALETTE.moltenCrimson,
          intensity: 0.36,
          flicker: 0.1,
          pulseSpeed: 4.0,
        });
      }
    }
    this.vfx.lighting.setStaticLights(lights);
  }

  private updateCameraAndAtmosphere(
    rawDt: number,
    inputCam: CameraTransform,
    globalEnemyTimeScale: number,
    moveDir: Vec2,
    isMobileAim: boolean,
  ): void {
    // Camera target follows Kaelen, subtly framed toward active Boss when engaged
    let targetX = this.player.pos.x;
    let targetY = this.player.pos.y;
    if (this.boss && this.boss.state !== 'defeated') {
      targetX = this.player.pos.x * 0.78 + this.boss.pos.x * 0.22;
      targetY = this.player.pos.y * 0.78 + this.boss.pos.y * 0.22;
    }
    this.vfx.camera.setTarget(targetX, targetY);

    if (isMobileAim) {
      this.vfx.camera.setLookAhead(moveDir.x * 150, moveDir.y * 150);
    } else {
      const worldMouse = this.input.getMouseWorldPos(inputCam);
      this.vfx.camera.setMouseWorld(worldMouse.x, worldMouse.y);
    }

    // Ambient biome particles
    this.vfx.particles.emitAmbientBiome(
      {
        x: 0,
        y: 0,
        width: this.currentChapter.arenaWidth,
        height: this.currentChapter.arenaHeight,
      },
      CHAPTER_TO_BIOME_THEME[this.currentChapter.id],
      rawDt,
    );

    // Stasis zones & audio/post-FX time-warp intensity
    const stasisFields = this.chronoSystem.getStasisFields();
    this.vfx.lighting.setStasisZones(
      stasisFields.map((f) => ({
        x: f.pos.x,
        y: f.pos.y,
        radius: f.radius,
        remainingRatio: f.maxLifetime > 0 ? clamp(f.lifetime / f.maxLifetime, 0, 1) : 0,
      })),
    );

    const stasisIntensity =
      stasisFields.length > 0
        ? 0.72
        : globalEnemyTimeScale < 0.8
          ? 0.85
          : 0;
    this.vfx.lighting.setStasisIntensity(stasisIntensity);
    this.audio.setTimeWarp(stasisIntensity);

    // Low-vitality heartbeat vignette
    const hpRatio = this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1;
    this.vfx.lighting.setHealthPercent(hpRatio);

    // Dynamic lights for Player, Boss, Echo Clones, Stasis bubbles, and bright projectiles
    const dynamicLights: LightSource[] = [];
    if (this.player.alive) {
      dynamicLights.push({
        pos: this.player.pos,
        radius: this.player.overdriveActive ? 210 : 145,
        color: this.player.overdriveActive
          ? VFX_PALETTE.solarGold
          : VFX_PALETTE.burnishedBrass,
        intensity: this.player.overdriveActive ? 0.56 : 0.34,
        flicker: 0.06,
        pulseSpeed: 5,
      });
    }
    if (this.boss && this.boss.state !== 'defeated') {
      const spec = BESTIARY_BY_ID[this.boss.bossId];
      dynamicLights.push({
        pos: this.boss.pos,
        radius: 225,
        color: spec?.colorAccent ?? VFX_PALETTE.emberVermilion,
        intensity: this.boss.phase >= 2 ? 0.58 : 0.42,
        flicker: 0.1,
        pulseSpeed: 6.5,
      });
    }
    const clones = this.chronoSystem.getEchoClones();
    for (let i = 0; i < clones.length; i += 1) {
      dynamicLights.push({
        pos: clones[i].pos,
        radius: 120,
        color: VFX_PALETTE.verdigrisTeal,
        intensity: 0.42,
        flicker: 0.08,
        pulseSpeed: 7,
      });
    }
    for (let i = 0; i < stasisFields.length; i += 1) {
      dynamicLights.push({
        pos: stasisFields[i].pos,
        radius: stasisFields[i].radius * 1.25,
        color: VFX_PALETTE.stasisAmber,
        intensity: 0.38,
        flicker: 0.05,
        pulseSpeed: 4,
      });
    }
    this.vfx.setDynamicLights(dynamicLights);

    // Dynamic Music Mood transitions (explore <-> combat <-> boss)
    if (this.boss && this.boss.state !== 'defeated') {
      this.setMusicMoodSafe(this.currentChapter.musicBoss);
    } else if (this.enemies.length > 0 || this.pendingWaveSpawns.length > 0) {
      this.combatMusicHoldTimer = 3.2;
      this.setMusicMoodSafe(this.currentChapter.musicCombat);
    } else if (!this.bossRushActive) {
      if (this.combatMusicHoldTimer > 0) {
        this.combatMusicHoldTimer = Math.max(0, this.combatMusicHoldTimer - rawDt);
      } else {
        this.setMusicMoodSafe(this.currentChapter.musicExplore);
      }
    }
  }

  private setMusicMoodSafe(mood: MusicMood): void {
    if (this.lastMusicMood === mood) return;
    this.lastMusicMood = mood;
    this.audio.setMood(mood, 0.85);
  }

  // =========================================================================
  // RENDERING PIPELINE (WORLD + VFX + BOSS BEAMS + SCREEN POST + MINIMAP)
  // =========================================================================

  private renderFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const cam = this.vfx.camera.getState();
    const obstacles: readonly ObstacleRenderItem[] = this.currentChapter.obstacles;
    const isTouchMode =
      this.input.isTouchActive() || this.ui.isTouchControlsVisible();
    const activePrompt = this.puzzleSystem.getActiveInteractPrompt();
    const worldPrompt: WorldInteractPrompt | null =
      this.mode !== 'title' && activePrompt
        ? {
            pos: activePrompt.pos,
            keyLabel: activePrompt.keyHint,
            label: activePrompt.label,
          }
        : null;

    const activeRift = this.nexusState?.activeRift;
    const activeRiftTint =
      activeRift && activeRift.chapterFocus === this.currentChapter.id
        ? activeRift.accentColor
        : (activeRift?.accentColor ?? null);

    this.worldRenderer.render(ctx, this.viewportWidth, this.viewportHeight, {
      chapterId: this.currentChapter.id,
      worldWidth: this.currentChapter.arenaWidth,
      worldHeight: this.currentChapter.arenaHeight,
      timeSec: this.totalTimeSec,
      camera: {
        x: cam.x,
        y: cam.y,
        zoom: cam.zoom,
        roll: cam.roll,
        shakeOffsetX: cam.shakeOffsetX,
        shakeOffsetY: cam.shakeOffsetY,
      },
      obstacles,
      props: this.puzzleSystem.getProps(),
      player: this.player,
      echoClones: this.chronoSystem.getEchoClones(),
      echoAnchor:
        this.mode !== 'title' && this.player.alive
          ? this.chronoSystem.getRewindPreviewPos()
          : null,
      stasisFields: this.chronoSystem.getStasisFields(),
      enemies: this.enemies,
      boss: this.boss,
      projectiles: this.projectiles,
      bossArena: this.currentChapter.bossArena,
      interactPrompt: worldPrompt,
      autoInteractPrompt: false,
      highContrastTelegraphs: this.settings.highContrastTelegraphs,
      renderOptions: {
        isTouchMode,
        chronoEchoes: this.mode !== 'title' ? this.chapterEchoMarkers : [],
        autoAimTarget: isTouchMode ? this.mobileAutoAimTarget : null,
        bossGateLocked: this.puzzleSystem.getSolidGateRects().length > 0,
        activeRiftTint: this.mode !== 'title' ? activeRiftTint : null,
        chronoPath: this.saveData.chronoPath,
        stasisStoredDamage: this.relicRuntime.stasisStoredDamage,
        riposteReady: (this.player.riposteTimer ?? 0) > 0,
        tempoStacks: this.relicRuntime.tempoStacks,
        aegisActive: this.relicRuntime.aegisShield > 0,
        bossCounterStance: (this.boss?.counterStanceTimer ?? 0) > 0,
      },
      vfxBackCallback: (worldCtx) => {
        this.vfx.renderWorldBack(worldCtx);
      },
      vfxFrontCallback: (worldCtx) => {
        this.renderActiveBossBeams(worldCtx);
        if (this.settings.showDamageNumbers) {
          this.vfx.renderWorldFront(worldCtx);
        } else {
          this.vfx.lighting.renderWorldLights(worldCtx);
          this.vfx.slashTrails.render(worldCtx);
          this.vfx.particles.renderFront(worldCtx);
        }
      },
    });

    // D-01 Fix: Pass explicit this.dpr so post-FX Stasis dial & vignettes cover 100% of HiDPI screens
    this.vfx.renderScreenPost(
      ctx,
      this.viewportWidth,
      this.viewportHeight,
      this.mode === 'title' ? 0.14 : 0.04,
      this.dpr,
    );

    ctx.restore();
  }

  private renderActiveBossBeams(ctx: CanvasRenderingContext2D): void {
    if (this.activeBossBeams.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    for (let i = 0; i < this.activeBossBeams.length; i += 1) {
      const beam = this.activeBossBeams[i];
      const endX = beam.origin.x + Math.cos(beam.angle) * beam.length;
      const endY = beam.origin.y + Math.sin(beam.angle) * beam.length;

      // Outer warm glow
      ctx.strokeStyle = beam.color;
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = beam.width * 1.9;
      ctx.beginPath();
      ctx.moveTo(beam.origin.x, beam.origin.y);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      // Core energy ribbon
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = beam.width * 0.85;
      ctx.beginPath();
      ctx.moveTo(beam.origin.x, beam.origin.y);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      // Incandescent parchment ivory center
      ctx.strokeStyle = VFX_PALETTE.parchmentIvory;
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = Math.max(3, beam.width * 0.28);
      ctx.beginPath();
      ctx.moveTo(beam.origin.x, beam.origin.y);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderMinimap(): void {
    if (!this.minimapCanvas) return;
    // D-14 Fix: Skip drawing and release backing store whenever bezel is hidden on mobile
    const host = this.minimapCanvas.parentElement;
    const cssW = host?.offsetWidth ?? 0;
    const cssH = host?.offsetHeight ?? 0;
    if (cssW <= 0 || cssH <= 0) {
      if (this.minimapCanvas.width !== 0 || this.minimapCanvas.height !== 0) {
        this.minimapCanvas.width = 0;
        this.minimapCanvas.height = 0;
      }
      return;
    }

    const targetW = Math.round(cssW * this.dpr);
    const targetH = Math.round(cssH * this.dpr);
    if (this.minimapCanvas.width !== targetW || this.minimapCanvas.height !== targetH) {
      this.minimapCanvas.width = targetW;
      this.minimapCanvas.height = targetH;
    }

    this.minimapRenderer.renderToCanvas(
      this.minimapCanvas,
      {
        chapterId: this.currentChapter.id,
        worldWidth: this.currentChapter.arenaWidth,
        worldHeight: this.currentChapter.arenaHeight,
        timeSec: this.totalTimeSec,
        obstacles: this.currentChapter.obstacles,
        props: this.puzzleSystem.getProps(),
        player: this.player,
        echoClones: this.chronoSystem.getEchoClones(),
        echoAnchor: this.chronoSystem.getRewindPreviewPos(),
        enemies: this.enemies,
        boss: this.boss,
        bossArena: this.currentChapter.bossArena,
      },
      'fit',
      this.dpr,
    );
  }

  // =========================================================================
  // HUD & MODAL STATE SNAPSHOTS
  // =========================================================================

  private pushHudSnapshot(): void {
    const prompt = this.puzzleSystem.getActiveInteractPrompt();
    let bossHud: BossHudState | null = null;
    if (this.boss && this.boss.state !== 'defeated') {
      bossHud = {
        id: this.boss.bossId,
        name: this.boss.name,
        title: this.boss.title,
        hp: this.boss.hp,
        maxHp: this.boss.maxHp,
        shield: this.boss.shield,
        maxShield: this.boss.maxShield,
        phase: this.boss.phase,
        maxPhases: this.boss.maxPhases,
        portraitKey: this.boss.bossId === 'eclipse_engine' ? undefined : this.boss.bossId,
      };
    }

    let objectiveText = this.currentChapter.objectiveText;
    if (this.dailySunderingActive) {
      const challenge = this.nexusState?.dailySundering;
      objectiveText =
        this.boss && this.boss.state !== 'defeated'
          ? `Daily Sundering — Vanquish ${this.boss.name}`
          : challenge?.modifierLabel
            ? `Daily Sundering (${challenge.modifierLabel}) — Reach & defeat the Warden`
            : `Daily Sundering — Reach & defeat the Chapter Warden`;
    } else if (this.bossRushActive && this.boss) {
      objectiveText = this.bossRushIsFullGauntlet
        ? `Boss Rush Bout ${this.bossRushIndex + 1}/5 — Vanquish ${this.boss.name}`
        : `Chrono Duel — Vanquish ${this.boss.name}`;
    } else if (this.boss && this.boss.state !== 'defeated') {
      objectiveText = `Defeat ${this.boss.name}, ${this.boss.title}.`;
    } else if (this.puzzleSystem.getSolidGateRects().length > 0) {
      objectiveText = this.currentChapter.puzzleSummary;
    }

    const activeRift = this.nexusState?.activeRift;
    const riftTag =
      activeRift && activeRift.chapterFocus === this.currentChapter.id
        ? ` • Rift: ${activeRift.title}`
        : '';

    const chapterTitle = this.dailySunderingActive
      ? `DAILY SUNDERING — ${this.currentChapter.title}`
      : this.bossRushActive
        ? `BOSS RUSH — ${this.currentChapter.title}`
        : `${this.currentChapter.numberLabel} — ${this.currentChapter.title}${riftTag}`;

    const snapshot: HudStateSnapshot = {
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      chrono: this.player.chrono,
      maxChrono: this.player.maxChrono,
      overdriveActive: this.player.overdriveActive,
      emberShards: this.player.emberShards,
      chronoCores: this.player.chronoCores,
      equippedRelics: this.player.equippedRelics,
      chronoPath: this.saveData.chronoPath,
      chapterTitle,
      objectiveText,
      timerMs: this.runElapsedMs,
      comboCount: this.player.comboCount,
      abilities: {
        slashComboStep: this.player.attackComboStep,
        slashCooldown: this.player.attackCooldown,
        slashMaxCooldown: 0.35,
        parryCooldown: this.player.parryCooldown,
        parryMaxCooldown: 0.7,
        parryActive: this.player.parryWindowTimer > 0,
        dashCharges: this.player.dashCharges,
        maxDashCharges: this.player.maxDashCharges,
        dashCooldown: this.player.dashCooldown,
        dashMaxCooldown: this.effectiveStats.dashCooldownSec,
        stasisCooldown: this.player.stasisCooldown,
        stasisMaxCooldown: 7.5,
        stasisActive: this.chronoSystem.getStasisFields().length > 0,
        rewindCooldown: Math.max(this.player.echoCooldown, this.player.rewindCooldown),
        rewindMaxCooldown: 6.5 * this.effectiveStats.echoCooldownMult,
        echoActive: this.chronoSystem.getEchoClones().length > 0,
      },
      boss: bossHud,
      interactPrompt: prompt ? `[${prompt.keyHint}] ${prompt.label}` : null,
      fps: this.fpsSmooth,
      showFps: this.settings.showFps,
      muted: this.settings.muted,
    };

    this.ui.updateHud(snapshot);
  }

  private buildTimelineSnapshot(): TimelineStateSnapshot {
    const profile = saveManager.loadGlobalProfile();
    return {
      currentChapter: this.currentChapter.id,
      unlockedChapters: this.saveData.unlockedChapters,
      completedChapters: this.saveData.completedChapters,
      visitedNodes: this.saveData.visitedTimelineNodes,
      storyFlags: this.saveData.storyFlags,
      chronoPath: this.saveData.chronoPath,
      unlockedEndings: Array.from(
        new Set([...profile.unlockedEndings, ...this.saveData.unlockedEndings]),
      ),
    };
  }

  private buildForgeSnapshot(): ForgeStateSnapshot {
    return {
      emberShards: this.player.emberShards,
      chronoCores: this.player.chronoCores,
      upgrades: { ...this.saveData.upgrades },
      unlockedRelics: [...this.saveData.unlockedRelics],
      equippedRelics: [...this.saveData.equippedRelics],
      chronoPath: this.saveData.chronoPath,
    };
  }

  private buildCodexSnapshot(): CodexStateSnapshot {
    const profile = saveManager.loadGlobalProfile();
    const evalStats = this.buildAchievementEvalStats(false);
    const unlockedAchievements = Array.from(
      new Set([...profile.unlockedAchievements, ...this.saveData.unlockedAchievements]),
    );

    // D-07 Fix: Populate real live progress keyed by both achievement ID and conditionKey
    const achievementProgress: Record<string, number> = {};
    for (const ach of ACHIEVEMENTS) {
      const prog = this.progression.getAchievementProgress(
        ach.id,
        evalStats,
        unlockedAchievements,
      );
      if (prog) {
        achievementProgress[ach.id] = prog.current;
        achievementProgress[ach.conditionKey] = Math.max(
          achievementProgress[ach.conditionKey] ?? 0,
          prog.current,
        );
      }
    }

    return {
      discoveredBestiary: Array.from(
        new Set([...profile.discoveredBestiary, ...this.saveData.unlockedCodex]),
      ),
      killCounts: { ...this.killCounts },
      defeatedBosses: [...this.saveData.defeatedBosses],
      unlockedAchievements,
      achievementProgress,
      chronoPath: this.saveData.chronoPath,
      pathAffinity: { ...this.saveData.pathAffinity },
      unlockedEndings: Array.from(
        new Set([...profile.unlockedEndings, ...this.saveData.unlockedEndings]),
      ),
      storyFlags: { ...this.saveData.storyFlags },
    };
  }

  // =========================================================================
  // SETTINGS, PERSISTENCE & GLOBAL KEYBOARD SHORTCUTS
  // =========================================================================

  private applySettings(next: GameSettings, persist: boolean): void {
    this.settings = { ...next };
    if (persist) {
      saveManager.saveSettings(this.settings);
    }

    this.audio.setSettings({
      masterVolume: this.settings.masterVolume,
      musicVolume: this.settings.musicVolume,
      sfxVolume: this.settings.sfxVolume,
      muted: this.settings.muted,
    });

    const shakeScale = !this.settings.screenShake
      ? 0
      : this.settings.reducedMotion
        ? 0.35
        : 1.0;
    this.vfx.camera.setShakeIntensityScale(shakeScale);

    this.ui.setTouchControlsMode(this.settings.touchControlsMode ?? 'auto');
    this.ui.setHapticsEnabled(this.settings.hapticsEnabled ?? true);

    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute(
        'data-reduced-motion',
        this.settings.reducedMotion ? 'true' : 'false',
      );
    }

    this.saveData.settings = { ...this.settings };
  }

  public setTouchControlsMode(mode: TouchControlsMode): void {
    this.applySettings({ ...this.settings, touchControlsMode: mode }, true);
  }

  private toggleAudioMute(): void {
    const nextMuted = !this.settings.muted;
    this.applySettings({ ...this.settings, muted: nextMuted }, true);
  }

  private syncSaveDataFromLiveState(): SaveSlotData {
    this.saveData.currentChapter = this.currentChapter.id;
    this.saveData.emberShards = this.player.emberShards;
    this.saveData.chronoCores = this.player.chronoCores;
    this.saveData.bestScore = Math.max(this.saveData.bestScore, this.player.score);
    this.saveData.totalPlayTimeMs = Math.max(
      this.saveData.totalPlayTimeMs,
      Math.round(this.runElapsedMs),
    );
    this.saveData.settings = { ...this.settings };
    this.saveData.updatedAt = new Date().toISOString();
    return this.saveData;
  }

  private persistAutosave(): void {
    if (this.bossRushActive) return;
    this.syncSaveDataFromLiveState();
    saveManager.saveAutosave(this.saveData);
    const syncCode = this.resolveActiveSyncCode();
    if (syncCode) {
      this.ensurePlayerChronicleConnected(syncCode);
      void chronoAgentClient.syncSaveViaAgent(
        this.saveData,
        `Ch ${this.currentChapter.id} autosave`,
      );
    }
  }

  private handleSaveToSlot(slotKey: SaveSlotKey): SaveSlotData | null {
    const snapshot = this.syncSaveDataFromLiveState();
    const saved = saveManager.saveSlot(snapshot, slotKey);
    const syncCode = this.resolveActiveSyncCode();
    if (syncCode) {
      this.ensurePlayerChronicleConnected(syncCode);
      void chronoAgentClient.syncSaveViaAgent(saved, `Saved to ${slotKey}`);
    }
    return saved;
  }

  private handleShortcutKeyDown(e: KeyboardEvent): void {
    if (e.repeat || isEditableElement(e.target)) return;

    // Audio Mute shortcut [M] works everywhere
    if (e.code === 'KeyM') {
      e.preventDefault();
      this.toggleAudioMute();
      return;
    }

    const overlay = this.ui.getActiveOverlay();
    const inRun = this.mode === 'playing' || this.mode === 'boss_rush' || this.mode === 'paused';

    // Do not intercept shortcuts during dialogue, victory, or game over
    if (overlay === 'dialogue' || overlay === 'victory' || overlay === 'gameover') {
      return;
    }

    // [Escape] or [P] opens Pause when playing with no overlay open
    // (UIManager already handles Escape to dismiss open modals / unpause)
    if ((e.code === 'Escape' || e.code === 'KeyP') && inRun && overlay === 'none') {
      e.preventDefault();
      this.clearAllActiveInputs();
      this.mode = 'paused';
      this.ui.openPause();
      return;
    }

    // [P] also unpauses when Pause modal is open
    if (e.code === 'KeyP' && overlay === 'pause') {
      e.preventDefault();
      this.ui.closeAllModals();
      this.audio.playSfx('ui_close', 0.55);
      this.resumeGameplay();
      return;
    }

    // [N] toggles Chrono-Nexus Live Hub modal (available from Title, HUD, or Pause)
    if (e.code === 'KeyN') {
      e.preventDefault();
      if (overlay === 'nexus') {
        this.ui.closeAllModals();
        this.audio.playSfx('ui_close', 0.55);
        this.resumeGameplay();
      } else if (overlay === 'none' || overlay === 'title' || overlay === 'pause') {
        this.openChronoNexusModal();
      }
      return;
    }

    // [T] toggles Timeline Drawer
    if (e.code === 'KeyT' && (inRun || overlay === 'timeline')) {
      e.preventDefault();
      if (overlay === 'timeline') {
        this.ui.closeAllModals();
        this.audio.playSfx('ui_close', 0.55);
        this.resumeGameplay();
      } else if (overlay === 'none' || overlay === 'pause') {
        this.clearAllActiveInputs();
        this.ui.openTimeline(this.buildTimelineSnapshot());
      }
      return;
    }

    // [Tab] toggles Chrono Forge & Relics modal
    if (e.code === 'Tab' && inRun) {
      e.preventDefault();
      if (overlay === 'forge') {
        this.ui.closeAllModals();
        this.audio.playSfx('ui_close', 0.55);
        this.resumeGameplay();
      } else if (overlay === 'none' || overlay === 'pause' || overlay === 'codex') {
        this.clearAllActiveInputs();
        this.ui.openForge(this.buildForgeSnapshot(), 'upgrades');
      }
      return;
    }

    // [C] toggles Brass Ledger Codex modal
    if (e.code === 'KeyC' && inRun) {
      e.preventDefault();
      if (overlay === 'codex') {
        this.ui.closeAllModals();
        this.audio.playSfx('ui_close', 0.55);
        this.resumeGameplay();
      } else if (overlay === 'none' || overlay === 'pause' || overlay === 'forge') {
        this.clearAllActiveInputs();
        this.ui.openCodex(this.buildCodexSnapshot(), 'bestiary');
      }
    }
  }

  // =========================================================================
  // CLOUDFLARE AGENTS SDK v2.0 (ChronoNexusAgent & PlayerChronicleAgent)
  // =========================================================================

  private initializeChronoAgents(): void {
    this.agentUnsubscribers.push(
      chronoAgentClient.onNexusState((state) => {
        this.nexusState = state;
        this.ui.updateNexusState(this.mapNexusStateToView(state), this.agentStatus);
      }),
    );

    this.agentUnsubscribers.push(
      chronoAgentClient.onStatusChange((status) => {
        this.agentStatus = status;
        this.ui.updateNexusState(
          this.nexusState ? this.mapNexusStateToView(this.nexusState) : null,
          status,
        );
      }),
    );

    this.agentUnsubscribers.push(
      chronoAgentClient.onPlayerChronicleState((state) => {
        this.chronicleState = state;
        this.ui.updateChronicleState(this.buildChronicleView());
      }),
    );

    chronoAgentClient.connectNexus();

    const syncCode = this.resolveActiveSyncCode();
    if (syncCode) {
      this.ensurePlayerChronicleConnected(syncCode);
    }
  }

  private resolveActiveSyncCode(): string | null {
    if (this.saveData.syncCode && this.saveData.syncCode.trim().length === 8) {
      return this.saveData.syncCode.trim().toUpperCase();
    }
    const slots = saveManager.listAllSlots();
    for (const slot of slots) {
      if (slot.syncCode && slot.syncCode.trim().length === 8) {
        this.saveData.syncCode = slot.syncCode.trim().toUpperCase();
        return this.saveData.syncCode;
      }
    }
    return null;
  }

  private ensurePlayerChronicleConnected(syncCode: string): void {
    const normalized = syncCode.trim().toUpperCase();
    if (normalized.length !== 8) return;
    this.saveData.syncCode = normalized;
    chronoAgentClient.connectPlayerChronicle(normalized);
  }

  private announceAgentPresence(modeLabel: string): void {
    void chronoAgentClient.announcePresence({
      playerName: this.saveData.playerName || 'Kaelen',
      chapter: this.currentChapter.id,
      mode: modeLabel,
      chronoPath: this.saveData.chronoPath,
    });
  }

  private reportRunToChronoAgents(summary: RunSummary): void {
    void chronoAgentClient.recordLiveRun({
      playerName: summary.playerName,
      mode: summary.mode,
      score: summary.score,
      timeMs: summary.timeMs,
      grade: summary.grade,
      ending: summary.ending,
      chaptersCleared: summary.chaptersCleared,
      relicsCount: summary.relicsCount,
      chronoPath: summary.chronoPath,
    });

    const syncCode = this.resolveActiveSyncCode();
    if (syncCode) {
      this.ensurePlayerChronicleConnected(syncCode);
      void chronoAgentClient.recordPersonalRun(summary);
    }
  }

  private async refreshChapterEchoes(chapterId: ChapterId): Promise<ChronoEchoView[]> {
    const records = await chronoAgentClient.getChapterEchoes(chapterId, 12);
    if (this.currentChapter.id === chapterId) {
      this.chapterEchoMarkers = records.map((r) => ({
        id: r.id,
        pos: { x: r.x, y: r.y },
        playerName: r.playerName,
        message: r.message,
        chronoPath: r.chronoPath,
      }));
    }
    return records.map((r) => ({
      id: r.id,
      chapter: r.chapter,
      x: r.x,
      y: r.y,
      playerName: r.playerName,
      message: r.message,
      chronoPath: r.chronoPath,
      createdAt: r.createdAt,
    }));
  }

  private mapNexusStateToView(state: ChronoNexusState): ChronoNexusWorldState {
    return {
      version: state.version,
      onlineCount: state.onlineCount,
      activePlayers: state.activePlayers.map((p) => ({
        playerName: p.playerName,
        chapter: p.chapter,
        chronoPath: p.chronoPath,
      })),
      activeRift: state.activeRift
        ? {
            id: state.activeRift.id,
            name: state.activeRift.title,
            description: state.activeRift.description,
            modifierLabel: state.activeRift.subtitle,
            accentColor: state.activeRift.accentColor,
            endsAt: state.activeRift.endsAt,
          }
        : null,
      dailySundering: state.dailySundering
        ? {
            dateKey: state.dailySundering.dateKey,
            title: state.dailySundering.title,
            subtitle: state.dailySundering.subtitle,
            modifierSummary: state.dailySundering.modifierLabel,
            description: `Recommended Path: ${state.dailySundering.recommendedPath.toUpperCase()} • Bonus +${state.dailySundering.bonusShards} Shards`,
            chapterId: state.dailySundering.chapter,
            seed: state.dailySundering.seed,
          }
        : null,
      worldAlignment: { ...state.worldAlignment },
      recentFeed: state.recentFeed.map((item) => ({
        id: item.id,
        kind: item.kind,
        playerName: item.playerName,
        summary: item.summary,
        chronoPath: item.chronoPath,
        createdAt: item.createdAt,
      })),
      totalLiveRuns: state.totalLiveRuns,
      topScore: state.topScore,
      fastestClearMs: state.fastestClearMs,
      updatedAt: state.updatedAt,
    };
  }

  private buildChronicleView(): PlayerChronicleView | null {
    const syncCode = this.resolveActiveSyncCode();
    if (!syncCode && !this.chronicleState) {
      return null;
    }
    return {
      syncCode: this.chronicleState?.syncCode ?? syncCode ?? undefined,
      playerName: this.chronicleState?.playerName ?? this.saveData.playerName,
      currentChapter: this.chronicleState?.currentChapter ?? this.currentChapter.id,
      chronoPath: this.chronicleState?.chronoPath ?? this.saveData.chronoPath,
      revisionCount: this.chronicleState?.revisionCount ?? this.chronicleRevisions.length,
      connectedDevices: this.chronicleState?.connectedDevices ?? 1,
      lastSyncedAt: this.chronicleState?.lastSyncedAt ?? undefined,
      revisions: this.chronicleRevisions.map((r) => ({
        id: r.id,
        note: r.note,
        chapter: r.currentChapter,
        currentChapter: r.currentChapter,
        emberShards: r.emberShards,
        bestScore: r.bestScore,
        createdAt: r.createdAt,
      })),
      presets: this.chroniclePresets.map((p) => ({
        id: p.id,
        name: p.name,
        chronoPath: p.chronoPath,
        equippedRelics: [...p.equippedRelics],
        updatedAt: p.updatedAt,
      })),
    };
  }

  public openChronoNexusModal(): void {
    this.clearAllActiveInputs();
    const syncCode = this.resolveActiveSyncCode();
    if (syncCode) {
      this.ensurePlayerChronicleConnected(syncCode);
    }

    this.ui.openChronoNexus({
      chapter: this.currentChapter.id,
      chronoPath: this.saveData.chronoPath,
      equippedRelics: this.player.equippedRelics,
      worldState: this.nexusState ? this.mapNexusStateToView(this.nexusState) : null,
      chronicleState: this.buildChronicleView(),
      status: this.agentStatus,
    });

    // Hydrate revisions & build presets asynchronously if connected
    if (syncCode) {
      void Promise.all([
        chronoAgentClient.listSaveRevisions(20),
        chronoAgentClient.listBuildPresets(),
      ]).then(([revisions, presets]) => {
        this.chronicleRevisions = revisions;
        this.chroniclePresets = presets;
        this.ui.updateChronicleState(this.buildChronicleView());
      });
    }
  }

  private async handleRefreshDailyLeaderboard(): Promise<readonly DailyLeaderboardRow[]> {
    const res = await chronoAgentClient.getDailyLeaderboard(undefined, 25);
    if (!res?.ok) return [];
    return res.entries.map((entry) => ({
      id: entry.id,
      rank: entry.rank,
      playerName: entry.playerName,
      score: entry.score,
      timeMs: entry.timeMs,
      grade: entry.grade,
      chronoPath: entry.chronoPath,
      createdAt: entry.createdAt,
    }));
  }

  private async handleLeaveChronoEcho(message: string): Promise<ChronoEchoView | null> {
    const trimmed = message.trim();
    if (!trimmed) return null;

    const pos = this.player.alive
      ? { x: Math.round(this.player.pos.x), y: Math.round(this.player.pos.y) }
      : {
          x: Math.round(this.currentChapter.playerSpawn.x + 80),
          y: Math.round(this.currentChapter.playerSpawn.y),
        };

    const record = await chronoAgentClient.leaveChronoEcho({
      chapter: this.currentChapter.id,
      x: pos.x,
      y: pos.y,
      playerName: this.saveData.playerName || 'Kaelen',
      message: trimmed,
      chronoPath: this.saveData.chronoPath,
    });

    if (record) {
      void this.refreshChapterEchoes(this.currentChapter.id);
      return {
        id: record.id,
        chapter: record.chapter,
        x: record.x,
        y: record.y,
        playerName: record.playerName,
        message: record.message,
        chronoPath: record.chronoPath,
        createdAt: record.createdAt,
      };
    }

    // Graceful offline local echo marker so the player still sees their etched message
    const localEcho: ChronoEchoView = {
      id: `local_echo_${Date.now()}`,
      chapter: this.currentChapter.id,
      x: pos.x,
      y: pos.y,
      playerName: this.saveData.playerName || 'Kaelen',
      message: trimmed,
      chronoPath: this.saveData.chronoPath,
      createdAt: new Date().toISOString(),
    };
    this.chapterEchoMarkers = [
      {
        id: localEcho.id,
        pos,
        playerName: localEcho.playerName,
        message: localEcho.message,
        chronoPath: localEcho.chronoPath,
      },
      ...this.chapterEchoMarkers.slice(0, 11),
    ];
    return localEcho;
  }

  private async handleLoadChapterEchoes(): Promise<readonly ChronoEchoView[]> {
    return this.refreshChapterEchoes(this.currentChapter.id);
  }

  private async handleConsultOracle(
    query: ChronoOracleQuery,
    onChunk: (chunk: string) => void,
  ): Promise<string | null> {
    const response = await chronoAgentClient.streamChronoOracle(
      {
        question: query.question,
        chapter: query.chapter ?? this.currentChapter.id,
        bossId: this.boss?.bossId ?? this.currentChapter.bossId,
        chronoPath: query.chronoPath ?? this.saveData.chronoPath,
        equippedRelics: [...(query.equippedRelics ?? this.player.equippedRelics)],
        playerName: this.saveData.playerName || 'Kaelen',
        mode: this.dailySunderingActive
          ? 'daily_sundering'
          : this.bossRushActive
            ? 'boss_rush'
            : 'campaign',
      },
      onChunk,
    );

    if (response) {
      return `${response.headline}\n\n${response.advice}`;
    }

    // Smart local tactical Oracle fallback when offline
    const bossId = this.boss?.bossId ?? this.currentChapter.bossId;
    const bossSpec = bossId ? BESTIARY_BY_ID[bossId] : null;
    const fallbackText = bossSpec
      ? `[Offline Brass Ledger — ${bossSpec.name}]\nWeakness: ${bossSpec.weakness}\nTactic: ${bossSpec.tacticalTip}\nTip: Hold Attack (0.45s+) to shatter guards with Crucible Cleave, or dash into enemy strikes for a Perfect Chrono Dodge.`
      : `[Offline Brass Ledger — ${this.currentChapter.title}]\nObjective: ${this.currentChapter.puzzleSummary}\nTip: Combine Chrono Stasis [Q] kinetic stacking with Heavy Charge Cleave and Echo Rewind [E] for S-Rank clears.`;
    onChunk(fallbackText);
    return fallbackText;
  }

  private async handleRestoreRevision(revisionId: string | number): Promise<boolean> {
    const res = await chronoAgentClient.restoreSaveRevision(String(revisionId));
    if (!res?.ok || !res.save) return false;
    this.loadAndStartSave(res.save);
    this.ui.showToast({
      eyebrow: 'Chronicle Restored',
      title: `Rewound to Chapter ${res.save.currentChapter}`,
      description: 'Your cloud save revision has been applied.',
      iconSymbol: '⏳',
      durationMs: 3000,
    });
    return true;
  }

  private async handleSaveBuildPreset(name: string): Promise<BuildPresetView | null> {
    const syncCode = this.resolveActiveSyncCode();
    if (!syncCode) return null;
    this.ensurePlayerChronicleConnected(syncCode);
    const saved = await chronoAgentClient.saveBuildPreset({
      name: name.trim() || `${this.saveData.chronoPath.toUpperCase()} Build`,
      chronoPath: this.saveData.chronoPath,
      equippedRelics: [...this.saveData.equippedRelics],
    });
    if (!saved) return null;
    this.chroniclePresets = await chronoAgentClient.listBuildPresets();
    this.ui.updateChronicleState(this.buildChronicleView());
    return {
      id: saved.id,
      name: saved.name,
      chronoPath: saved.chronoPath,
      equippedRelics: [...saved.equippedRelics],
      updatedAt: saved.updatedAt,
    };
  }

  private async handleLoadBuildPreset(presetId: string): Promise<boolean> {
    const preset = this.chroniclePresets.find((p) => p.id === presetId);
    if (!preset) return false;
    const validOwned = preset.equippedRelics
      .filter((id) => this.saveData.unlockedRelics.includes(id))
      .slice(0, MAX_EQUIPPED_RELICS);
    this.saveData.equippedRelics = [...validOwned];
    this.recomputePlayerStats(true);
    this.persistAutosave();
    this.audio.playSfx('pickup_relic', 0.85, 0.04);
    this.ui.showToast({
      eyebrow: 'Build Preset Equipped',
      title: preset.name,
      description: `Equipped ${validOwned.length} Chrono Relic${validOwned.length === 1 ? '' : 's'}.`,
      iconSymbol: '◈',
      durationMs: 2600,
    });
    return true;
  }

  private async handleDeleteBuildPreset(presetId: string): Promise<boolean> {
    const deleted = await chronoAgentClient.deleteBuildPreset(presetId);
    if (!deleted) return false;
    this.chroniclePresets = this.chroniclePresets.filter((p) => p.id !== presetId);
    this.ui.updateChronicleState(this.buildChronicleView());
    return true;
  }

  // =========================================================================
  // READ-ONLY QA / DEBUG INSPECTION HANDLE
  // =========================================================================

  public getAgentStatus(): AgentConnectionStatus {
    return this.agentStatus;
  }

  public getCurrentComboRank(): ComboRank {
    return getComboRank(this.player.comboCount);
  }

  public getDebugSnapshot(): EmberclockDebugSnapshot {
    return {
      mode: this.mode,
      activeOverlay: this.ui.getActiveOverlay(),
      chapterId: this.currentChapter.id,
      chapterTitle: this.currentChapter.title,
      fps: Math.round(this.fpsSmooth),
      cameraZoom: Number(this.vfx.camera.getState().zoom.toFixed(2)),
      touchControlsVisible: this.ui.isTouchControlsVisible(),
      comboRank: getComboRank(this.player.comboCount),
      agentStatus: this.agentStatus,
      dailySunderingActive: this.dailySunderingActive,
      bossRushActive: this.bossRushActive,
      bossRushIndex: this.bossRushIndex,
      player: {
        pos: { x: Math.round(this.player.pos.x), y: Math.round(this.player.pos.y) },
        hp: Math.round(this.player.hp),
        maxHp: Math.round(this.player.maxHp),
        chrono: Math.round(this.player.chrono),
        maxChrono: Math.round(this.player.maxChrono),
        dashCharges: this.player.dashCharges,
        emberShards: this.player.emberShards,
        chronoCores: this.player.chronoCores,
        comboCount: this.player.comboCount,
        score: this.player.score,
        alive: this.player.alive,
        equippedRelics: [...this.player.equippedRelics],
      },
      enemiesAlive: this.enemies.filter((e) => e.state !== 'dead' && e.hp > 0).length,
      boss: this.boss
        ? {
            id: this.boss.bossId,
            name: this.boss.name,
            hp: Math.round(this.boss.hp),
            maxHp: Math.round(this.boss.maxHp),
            phase: this.boss.phase,
            state: this.boss.state,
          }
        : null,
      activeStasisFields: this.chronoSystem.getStasisFields().length,
      activeEchoClones: this.chronoSystem.getEchoClones().length,
      activeProjectiles: this.projectiles.length,
      chronoPath: this.saveData.chronoPath,
      unlockedChapters: [...this.saveData.unlockedChapters],
      completedChapters: [...this.saveData.completedChapters],
      visitedTimelineNodes: [...this.saveData.visitedTimelineNodes],
    };
  }

  /** QA helper: cleanly jump to any chapter (1..5) during automated browser verification. */
  public debugJumpToChapter(chapterId: ChapterId): void {
    this.timeJumpToChapter(chapterId);
  }

  /** QA helper: grant shards/cores to inspect Forge upgrade & relic UI flows. */
  public debugGrantResources(shards: number, cores = 0): void {
    this.player.emberShards = Math.max(0, this.player.emberShards + Math.round(shards));
    this.player.chronoCores = Math.max(0, this.player.chronoCores + Math.round(cores));
    this.saveData.emberShards = this.player.emberShards;
    this.saveData.chronoCores = this.player.chronoCores;
    if (this.ui.getActiveOverlay() === 'forge') {
      this.ui.updateForgeState(this.buildForgeSnapshot());
    }
  }

  /** QA helper: warp directly to the current chapter's boss trigger zone. */
  public debugTriggerChapterBoss(): void {
    if (this.mode !== 'playing') return;
    const z = this.currentChapter.bossTriggerZone;
    this.player.pos.x = z.x + z.w * 0.5;
    this.player.pos.y = z.y + z.h * 0.5;
    this.vfx.camera.snapTo(this.player.pos.x, this.player.pos.y);
    this.checkBossTriggerZone();
  }

  /** QA helper: open Forge / Codex / Timeline / BossRush / Nexus modals programmatically. */
  public debugOpenModal(
    modal: 'timeline' | 'forge' | 'codex' | 'leaderboard' | 'boss_rush' | 'settings' | 'nexus',
  ): void {
    this.clearAllActiveInputs();
    if (modal === 'timeline') this.ui.openTimeline(this.buildTimelineSnapshot());
    else if (modal === 'forge') this.ui.openForge(this.buildForgeSnapshot());
    else if (modal === 'codex') this.ui.openCodex(this.buildCodexSnapshot());
    else if (modal === 'leaderboard') this.ui.openLeaderboard('campaign');
    else if (modal === 'boss_rush') this.ui.openBossRush();
    else if (modal === 'settings') this.ui.openSettings(this.settings);
    else if (modal === 'nexus') this.openChronoNexusModal();
  }
}
