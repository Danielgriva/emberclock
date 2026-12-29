/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Browser Entry Point — Styles, Asset Preload, Tile Prewarm, Audio Unlock,
 * DPR-Aware GameController Bootstrap, and Read-Only QA Inspection Handle.
 */

import './styles/tokens.css';
import './styles/main.css';

import { isAssetsLoaded, preloadGameAssets } from './assets/manifest';
import { audioEngine } from './audio';
import {
  GameController,
  type EmberclockDebugSnapshot,
} from './game/GameController';
import { tileTextureCache } from './render';
import type {
  AgentConnectionStatus,
  BossId,
  ChapterId,
  ComboRank,
  TouchControlsMode,
} from './types';

export interface EmberclockGlobalHandle {
  readonly version: string;
  readonly getState: () => EmberclockDebugSnapshot;
  readonly isAssetsLoaded: () => boolean;
  readonly startNewChronicle: () => void;
  readonly startBossRush: () => void;
  readonly practiceBoss: (bossId: BossId) => void;
  readonly jumpToChapter: (chapterId: ChapterId) => void;
  readonly triggerChapterBoss: () => void;
  readonly triggerDailySundering: () => void;
  readonly openChronoNexus: () => void;
  readonly getAgentStatus: () => AgentConnectionStatus;
  readonly getComboRank: () => ComboRank;
  readonly grantResources: (shards: number, cores?: number) => void;
  readonly setTouchControlsMode: (mode: TouchControlsMode) => void;
  readonly openModal: (
    modal: 'timeline' | 'forge' | 'codex' | 'leaderboard' | 'boss_rush' | 'settings' | 'nexus',
  ) => void;
}

declare global {
  interface Window {
    __EMBERCLOCK__?: EmberclockGlobalHandle;
  }
}

function registerFirstGestureAudioUnlock(): void {
  if (typeof window === 'undefined') return;
  const events: ReadonlyArray<keyof WindowEventMap> = [
    'touchstart',
    'touchend',
    'pointerdown',
    'click',
    'keydown',
  ];

  let unlocked = false;
  const onGesture = (): void => {
    if (unlocked) return;
    unlocked = true;
    void audioEngine.unlock();
    for (const evt of events) {
      window.removeEventListener(evt, onGesture, true);
    }
  };

  for (const evt of events) {
    window.addEventListener(evt, onGesture, { capture: true, passive: true });
  }
}

function bootstrap(): void {
  if (typeof document === 'undefined') return;

  const mountTarget = document.getElementById('app');
  if (!mountTarget) {
    throw new Error('EMBERCLOCK: Root container #app not found.');
  }

  // Kick off non-blocking asset preload (key art, crest, 6 portraits, 5 biome banners)
  void preloadGameAssets();

  // Prewarm offscreen 256x256 procedural floor tile canvases for all 5 biomes
  tileTextureCache.prewarmAll();

  // Ensure Web Audio unlocks cleanly on the very first player interaction
  registerFirstGestureAudioUnlock();

  // Instantiate and start the master 60fps GameController
  const controller = new GameController({ mountTarget });
  controller.start();

  // Expose clean read-only state snapshot + QA helper hooks on window.__EMBERCLOCK__
  const handle: EmberclockGlobalHandle = Object.freeze({
    version: '2.0.0',
    getState: () => controller.getDebugSnapshot(),
    isAssetsLoaded: () => isAssetsLoaded(),
    startNewChronicle: () => controller.startNewChronicle(),
    startBossRush: () => controller.startBossRushGauntlet(),
    practiceBoss: (bossId: BossId) => controller.startSingleBossDuel(bossId),
    jumpToChapter: (chapterId: ChapterId) => controller.debugJumpToChapter(chapterId),
    triggerChapterBoss: () => controller.debugTriggerChapterBoss(),
    triggerDailySundering: () => controller.startDailySundering(),
    openChronoNexus: () => controller.openChronoNexusModal(),
    getAgentStatus: () => controller.getAgentStatus(),
    getComboRank: () => controller.getCurrentComboRank(),
    grantResources: (shards: number, cores = 0) =>
      controller.debugGrantResources(shards, cores),
    setTouchControlsMode: (mode: TouchControlsMode) =>
      controller.setTouchControlsMode(mode),
    openModal: (
      modal: 'timeline' | 'forge' | 'codex' | 'leaderboard' | 'boss_rush' | 'settings' | 'nexus',
    ) => controller.debugOpenModal(modal),
  });

  window.__EMBERCLOCK__ = handle;

  // Clean up gracefully on HMR or page unload
  window.addEventListener('beforeunload', () => {
    controller.dispose();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
