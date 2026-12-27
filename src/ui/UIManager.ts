import { audioEngine } from '../audio';
import type { DialogueChoiceData, DialogueSceneData, UpgradeTrackId } from '../data';
import { saveManager, type SaveSlotKey } from '../services';
import type { LeaderboardMode } from '../types/api';
import type {
  BossId,
  ChapterId,
  GameMode,
  GameSettings,
  RunSummary,
  SaveSlotData,
} from '../types/game';
import { CodexModal, type CodexStateSnapshot } from './CodexModal';
import {
  DialogueOverlay,
  type DialogueCallbacks,
  type DialogueContext,
} from './DialogueOverlay';
import { ForgeModal, type ForgeStateSnapshot } from './ForgeModal';
import { HUD, type HudStateSnapshot } from './HUD';
import { LeaderboardModal } from './LeaderboardModal';
import {
  BossRushModal,
  ChapterIntroBanner,
  GameOverModal,
  PauseModal,
  SaveSlotsModal,
  SettingsModal,
  ToastManager,
  VictoryModal,
  type ToastOptions,
} from './OverlayModals';
import { TimelineDrawer, type TimelineStateSnapshot } from './TimelineDrawer';
import { TitleScreen } from './TitleScreen';

export type ActiveOverlay =
  | 'none'
  | 'title'
  | 'dialogue'
  | 'timeline'
  | 'forge'
  | 'codex'
  | 'leaderboard'
  | 'pause'
  | 'settings'
  | 'saves'
  | 'boss_rush'
  | 'victory'
  | 'gameover';

export interface UICallbacks {
  onNewChronicle: () => void;
  onContinueSave: (save: SaveSlotData) => void;
  onLoadSave: (save: SaveSlotData) => void;
  onSaveToSlot?: (slotKey: SaveSlotKey) => SaveSlotData | null;
  getCurrentSaveForUpload?: () => SaveSlotData | null;
  onStartBossRush: () => void;
  onPracticeBoss: (bossId: BossId) => void;
  onTimeJumpChapter: (chapterId: ChapterId) => void;
  onPurchaseUpgrade: (trackId: UpgradeTrackId) => boolean;
  onPurchaseRelic: (relicId: string) => boolean;
  onToggleEquipRelic: (relicId: string) => boolean;
  onSettingsChanged: (settings: GameSettings) => void;
  onToggleMute: () => void;
  onResumeGame: () => void;
  onRetryChapter: () => void;
  onReturnToTitle: () => void;
  onRequestTimelineState?: () => TimelineStateSnapshot;
  onRequestForgeState?: () => ForgeStateSnapshot;
  onRequestCodexState?: () => CodexStateSnapshot;
  onOverlayClosed?: (closedOverlay: ActiveOverlay) => void;
}

export class UIManager {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: UICallbacks;

  private readonly titleScreen: TitleScreen;
  private readonly hud: HUD;
  private readonly dialogue: DialogueOverlay;
  private readonly timeline: TimelineDrawer;
  private readonly forge: ForgeModal;
  private readonly codex: CodexModal;
  private readonly leaderboard: LeaderboardModal;
  private readonly pause: PauseModal;
  private readonly settings: SettingsModal;
  private readonly saveSlots: SaveSlotsModal;
  private readonly chapterBanner: ChapterIntroBanner;
  private readonly victory: VictoryModal;
  private readonly gameOver: GameOverModal;
  private readonly bossRush: BossRushModal;
  private readonly toasts: ToastManager;

  private activeOverlay: ActiveOverlay = 'title';
  private inActiveRun = false;

  private readonly handleGlobalKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (this.dialogue.isOpen()) return;

    if (
      this.timeline.isOpen() ||
      this.forge.isOpen() ||
      this.codex.isOpen() ||
      this.leaderboard.isOpen() ||
      this.settings.isOpen() ||
      this.saveSlots.isOpen() ||
      this.bossRush.isOpen()
    ) {
      e.preventDefault();
      audioEngine.playSfx('ui_close', 0.55);
      const prev = this.activeOverlay;
      this.closeAllModals();
      this.callbacks.onOverlayClosed?.(prev);
      return;
    }

    if (this.pause.isOpen()) {
      e.preventDefault();
      audioEngine.playSfx('ui_close', 0.55);
      this.pause.close();
      this.activeOverlay = 'none';
      this.callbacks.onResumeGame();
    }
  };

  constructor(callbacks: UICallbacks, mountTarget?: HTMLElement | null) {
    this.callbacks = callbacks;

    const target = mountTarget ?? document.getElementById('app');
    if (!target) {
      throw new Error('UIManager: Mount container #app was not found in DOM.');
    }
    this.root = target;
    this.root.replaceChildren();

    // Create full-screen gameplay canvas
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    this.canvas.setAttribute('aria-label', 'EMBERCLOCK Gameplay Canvas');
    this.root.appendChild(this.canvas);

    // Apply saved accessibility flags immediately
    const initialSettings = saveManager.loadSettings();
    document.documentElement.setAttribute(
      'data-reduced-motion',
      initialSettings.reducedMotion ? 'true' : 'false',
    );

    // Instantiate all UI views
    this.hud = new HUD({
      onOpenTimeline: () => this.openTimelineFromProvider(),
      onOpenForge: () => this.openForgeFromProvider(),
      onOpenCodex: () => this.openCodexFromProvider(),
      onOpenPause: () => this.openPause(),
      onToggleMute: () => this.callbacks.onToggleMute(),
    });

    this.chapterBanner = new ChapterIntroBanner();
    this.dialogue = new DialogueOverlay();

    this.titleScreen = new TitleScreen({
      onNewChronicle: () => {
        this.inActiveRun = true;
        this.setMode('playing');
        this.callbacks.onNewChronicle();
      },
      onContinue: (save) => {
        this.inActiveRun = true;
        this.setMode('playing');
        this.callbacks.onContinueSave(save);
      },
      onOpenSaveSlots: () => this.openSaveSlots(false),
      onOpenBossRush: () => this.openBossRush(),
      onOpenTimeline: () => this.openTimelineFromProvider(),
      onOpenLeaderboard: () => this.openLeaderboard('campaign'),
      onOpenSettings: () => this.openSettings(),
    });

    this.timeline = new TimelineDrawer({
      onClose: () => {
        this.timeline.close();
        this.restoreBaseOverlay('timeline');
      },
      onTimeJumpChapter: (chapterId) => {
        this.closeAllModals();
        this.inActiveRun = true;
        this.setMode('playing');
        this.callbacks.onTimeJumpChapter(chapterId);
      },
    });

    this.forge = new ForgeModal({
      onClose: () => {
        this.forge.close();
        this.restoreBaseOverlay('forge');
      },
      onPurchaseUpgrade: (trackId) => {
        const ok = this.callbacks.onPurchaseUpgrade(trackId);
        if (ok && this.callbacks.onRequestForgeState) {
          this.forge.updateState(this.callbacks.onRequestForgeState());
        }
        return ok;
      },
      onPurchaseRelic: (relicId) => {
        const ok = this.callbacks.onPurchaseRelic(relicId);
        if (ok && this.callbacks.onRequestForgeState) {
          this.forge.updateState(this.callbacks.onRequestForgeState());
        }
        return ok;
      },
      onToggleEquipRelic: (relicId) => {
        const ok = this.callbacks.onToggleEquipRelic(relicId);
        if (ok && this.callbacks.onRequestForgeState) {
          this.forge.updateState(this.callbacks.onRequestForgeState());
        }
        return ok;
      },
    });

    this.codex = new CodexModal({
      onClose: () => {
        this.codex.close();
        this.restoreBaseOverlay('codex');
      },
      onReplayEnding: (ending) => {
        this.codex.close();
        this.victory.openEndingReplay(ending);
        this.activeOverlay = 'victory';
      },
    });

    this.leaderboard = new LeaderboardModal({
      onClose: () => {
        this.leaderboard.close();
        this.restoreBaseOverlay('leaderboard');
      },
    });

    this.pause = new PauseModal({
      onResume: () => {
        this.pause.close();
        this.activeOverlay = 'none';
        this.callbacks.onResumeGame();
      },
      onOpenSaveSlots: () => {
        this.pause.close();
        this.openSaveSlots(true);
      },
      onOpenTimeline: () => {
        this.pause.close();
        this.openTimelineFromProvider();
      },
      onOpenForge: () => {
        this.pause.close();
        this.openForgeFromProvider();
      },
      onOpenCodex: () => {
        this.pause.close();
        this.openCodexFromProvider();
      },
      onOpenSettings: () => {
        this.pause.close();
        this.openSettings();
      },
      onReturnToTitle: () => {
        this.returnToTitle();
      },
    });

    this.settings = new SettingsModal({
      onClose: () => {
        this.settings.close();
        this.restoreBaseOverlay('settings');
      },
      onSettingsChanged: (next) => {
        this.callbacks.onSettingsChanged(next);
      },
    });

    this.saveSlots = new SaveSlotsModal({
      onClose: () => {
        this.saveSlots.close();
        this.restoreBaseOverlay('saves');
      },
      onLoadSave: (save) => {
        this.closeAllModals();
        this.inActiveRun = true;
        this.setMode('playing');
        this.callbacks.onLoadSave(save);
      },
      onSaveToSlot: this.callbacks.onSaveToSlot,
      getCurrentSaveForUpload: this.callbacks.getCurrentSaveForUpload,
    });

    this.victory = new VictoryModal({
      onReturnToTitle: () => this.returnToTitle(),
      onOpenLeaderboard: () => {
        this.victory.close();
        this.openLeaderboard('campaign');
      },
    });

    this.gameOver = new GameOverModal({
      onRetryChapter: () => {
        this.activeOverlay = 'none';
        this.callbacks.onRetryChapter();
      },
      onOpenSaveSlots: () => this.openSaveSlots(false),
      onReturnToTitle: () => this.returnToTitle(),
    });

    this.bossRush = new BossRushModal({
      onClose: () => {
        this.bossRush.close();
        this.restoreBaseOverlay('boss_rush');
      },
      onStartFullGauntlet: () => {
        this.closeAllModals();
        this.inActiveRun = true;
        this.setMode('boss_rush');
        this.callbacks.onStartBossRush();
      },
      onPracticeBoss: (bossId) => {
        this.closeAllModals();
        this.inActiveRun = true;
        this.setMode('boss_rush');
        this.callbacks.onPracticeBoss(bossId);
      },
    });

    this.toasts = new ToastManager();

    // Mount all layers in deterministic z-order
    this.hud.mount(this.root);
    this.chapterBanner.mount(this.root);
    this.titleScreen.mount(this.root);
    this.dialogue.mount(this.root);
    this.timeline.mount(this.root);
    this.forge.mount(this.root);
    this.codex.mount(this.root);
    this.leaderboard.mount(this.root);
    this.pause.mount(this.root);
    this.settings.mount(this.root);
    this.saveSlots.mount(this.root);
    this.victory.mount(this.root);
    this.gameOver.mount(this.root);
    this.bossRush.mount(this.root);
    this.toasts.mount(this.root);

    window.addEventListener('keydown', this.handleGlobalKeyDown);
  }

  private openTimelineFromProvider(): void {
    const state: TimelineStateSnapshot = this.callbacks.onRequestTimelineState?.() ?? {
      currentChapter: 1,
      unlockedChapters: [1],
      completedChapters: [],
      visitedNodes: [],
      storyFlags: {},
      chronoPath: 'weaver',
      unlockedEndings: saveManager.loadGlobalProfile().unlockedEndings,
    };
    this.openTimeline(state);
  }

  private openForgeFromProvider(): void {
    const state: ForgeStateSnapshot = this.callbacks.onRequestForgeState?.() ?? {
      emberShards: 0,
      chronoCores: 0,
      upgrades: { blade: 0, astrolabe: 0, plating: 0, echoCore: 0, stasisLens: 0 },
      unlockedRelics: [],
      equippedRelics: [],
      chronoPath: 'weaver',
    };
    this.openForge(state);
  }

  private openCodexFromProvider(): void {
    const profile = saveManager.loadGlobalProfile();
    const state: CodexStateSnapshot = this.callbacks.onRequestCodexState?.() ?? {
      discoveredBestiary: profile.discoveredBestiary,
      defeatedBosses: [],
      unlockedAchievements: profile.unlockedAchievements,
      chronoPath: 'weaver',
      pathAffinity: { preserver: 0, breaker: 0, weaver: 0 },
      unlockedEndings: profile.unlockedEndings,
      storyFlags: {},
    };
    this.openCodex(state);
  }

  private restoreBaseOverlay(closed: ActiveOverlay): void {
    this.activeOverlay = this.titleScreen.isVisible() ? 'title' : 'none';
    this.callbacks.onOverlayClosed?.(closed);
  }

  private returnToTitle(): void {
    this.closeAllModals();
    this.inActiveRun = false;
    this.setMode('title');
    this.callbacks.onReturnToTitle();
  }

  // =========================================================================
  // PUBLIC CONTROLLER API
  // =========================================================================

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getActiveOverlay(): ActiveOverlay {
    return this.activeOverlay;
  }

  public isBlockingGameplay(): boolean {
    return this.activeOverlay !== 'none';
  }

  public setMode(mode: GameMode): void {
    if (mode === 'title') {
      this.closeAllModals();
      this.hud.hide();
      this.chapterBanner.hide();
      this.titleScreen.show();
      this.activeOverlay = 'title';
      return;
    }

    if (mode === 'playing' || mode === 'boss_rush') {
      this.titleScreen.hide();
      this.closeAllModals();
      this.hud.show();
      this.activeOverlay = 'none';
      return;
    }

    if (mode === 'paused') {
      this.openPause();
      return;
    }
  }

  public updateHud(snapshot: HudStateSnapshot): void {
    this.hud.update(snapshot);
  }

  public openDialogue(
    scene: DialogueSceneData,
    callbacks: {
      onChoiceSelected?: (choice: DialogueChoiceData, scene: DialogueSceneData) => void;
      onSceneComplete: (scene: DialogueSceneData, lastChoice?: DialogueChoiceData) => void;
    },
    context?: DialogueContext,
  ): void {
    const wrapped: DialogueCallbacks = {
      onChoiceSelected: callbacks.onChoiceSelected,
      onSceneComplete: (finishedScene, lastChoice) => {
        this.activeOverlay = this.titleScreen.isVisible() ? 'title' : 'none';
        callbacks.onSceneComplete(finishedScene, lastChoice);
      },
    };
    this.activeOverlay = 'dialogue';
    this.dialogue.open(scene, wrapped, context);
  }

  public closeDialogue(): void {
    this.dialogue.close();
    if (this.activeOverlay === 'dialogue') {
      this.activeOverlay = this.titleScreen.isVisible() ? 'title' : 'none';
    }
  }

  public openTimeline(state: TimelineStateSnapshot): void {
    this.closeAllModals();
    this.timeline.open(state);
    this.activeOverlay = 'timeline';
  }

  public openForge(state: ForgeStateSnapshot, tab: 'upgrades' | 'relics' = 'upgrades'): void {
    this.closeAllModals();
    this.forge.open(state, tab);
    this.activeOverlay = 'forge';
  }

  public updateForgeState(state: ForgeStateSnapshot): void {
    this.forge.updateState(state);
  }

  public openCodex(
    state: CodexStateSnapshot,
    tab: 'bestiary' | 'achievements' | 'endings' = 'bestiary',
  ): void {
    this.closeAllModals();
    this.codex.open(state, tab);
    this.activeOverlay = 'codex';
  }

  public openLeaderboard(mode: LeaderboardMode = 'campaign'): void {
    this.closeAllModals();
    this.leaderboard.open(mode);
    this.activeOverlay = 'leaderboard';
  }

  public openPause(): void {
    this.closeAllModals();
    this.pause.open();
    this.activeOverlay = 'pause';
  }

  public openSettings(currentSettings?: GameSettings): void {
    this.closeAllModals();
    this.settings.open(currentSettings);
    this.activeOverlay = 'settings';
  }

  public openSaveSlots(allowSaving = this.inActiveRun): void {
    this.closeAllModals();
    this.saveSlots.open(allowSaving);
    this.activeOverlay = 'saves';
  }

  public openBossRush(): void {
    this.closeAllModals();
    this.bossRush.open();
    this.activeOverlay = 'boss_rush';
  }

  public showChapterIntro(chapterId: ChapterId, durationMs?: number): void {
    this.chapterBanner.show(chapterId, durationMs);
  }

  public showVictory(summary: RunSummary): void {
    this.closeAllModals();
    this.victory.open(summary);
    this.activeOverlay = 'victory';
  }

  public showGameOver(chapterTitle?: string): void {
    this.closeAllModals();
    this.gameOver.open(chapterTitle);
    this.activeOverlay = 'gameover';
  }

  public showAchievementToast(achievementId: string): void {
    this.toasts.showAchievement(achievementId);
  }

  public showToast(opts: ToastOptions): void {
    this.toasts.show(opts);
  }

  public refreshTitle(): void {
    this.titleScreen.refresh();
  }

  public closeAllModals(): void {
    this.dialogue.close();
    this.timeline.close();
    this.forge.close();
    this.codex.close();
    this.leaderboard.close();
    this.pause.close();
    this.settings.close();
    this.saveSlots.close();
    this.victory.close();
    this.gameOver.close();
    this.bossRush.close();
    if (!this.titleScreen.isVisible()) {
      this.activeOverlay = 'none';
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    this.titleScreen.dispose();
    this.hud.dispose();
    this.dialogue.dispose();
    this.timeline.dispose();
    this.forge.dispose();
    this.codex.dispose();
    this.leaderboard.dispose();
    this.pause.dispose();
    this.settings.dispose();
    this.saveSlots.dispose();
    this.chapterBanner.dispose();
    this.victory.dispose();
    this.gameOver.dispose();
    this.bossRush.dispose();
    this.toasts.dispose();
    this.canvas.remove();
  }
}
