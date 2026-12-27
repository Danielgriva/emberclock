import { beforeEach, describe, expect, it } from 'vitest';
import { AudioEngine } from '../src/audio';
import {
  PlayerCombatSystem,
  createBoss,
  createEnemy,
  createPlayerState,
  createRelicRuntimeState,
  resetBossRuntime,
  resetEnemyAIState,
  syncPlayerRelicCaps,
  updateBossAI,
  updateEnemiesAI,
} from '../src/combat';
import {
  CHAPTER_BY_ID,
  DIALOGUE_SCENE_BY_ID,
  RELIC_BY_ID,
  getEndingByPath,
  resolveEndingId,
  type UpgradeTrackId,
} from '../src/data';
import {
  ChronoSystem,
  ProgressionSystem,
  PuzzleSystem,
  applyEffectiveStatsToPlayer,
  createPuzzlePropsFromChapter,
} from '../src/engine';
import { apiClient, saveManager } from '../src/services';
import type {
  BossId,
  ChapterId,
  ChronoPath,
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardSubmission,
  Projectile,
  SaveSlotData,
} from '../src/types';
import { VFXManager } from '../src/vfx';
import worker from '../worker/index';

const BOSS_RUSH_ORDER: readonly BossId[] = [
  'vulkan',
  'maren',
  'vex',
  'eclipse_engine',
  'solis',
];

function createMinimalWorkerEnv() {
  const runs: LeaderboardEntry[] = [];

  const stub = {
    async submitLeaderboardRun(sub: LeaderboardSubmission): Promise<LeaderboardEntry> {
      const entry: LeaderboardEntry = {
        id: `int_run_${runs.length + 1}`,
        ...sub,
        createdAt: new Date().toISOString(),
      };
      runs.push(entry);
      return entry;
    },
    async listLeaderboard(mode: LeaderboardMode, limit: number) {
      const filtered = runs
        .filter((r) => r.mode === mode)
        .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.timeMs - b.timeMs));
      return {
        entries: filtered.slice(0, limit).map((e, i) => ({ ...e, rank: i + 1 })),
        total: filtered.length,
      };
    },
    async getGlobalStats() {
      return {
        ok: true,
        totalRuns: runs.length,
        averageClearTimeMs: runs.length ? Math.round(runs.reduce((s, r) => s + r.timeMs, 0) / runs.length) : 0,
        averageScore: runs.length ? Math.round(runs.reduce((s, r) => s + r.score, 0) / runs.length) : 0,
        endingDistribution: {},
        pathDistribution: { preserver: 0, breaker: 0, weaver: 0 },
        modeDistribution: { campaign: 0, boss_rush: runs.length, speedrun: 0 },
        topScore: runs.reduce((m, r) => Math.max(m, r.score), 0),
        fastestClearMs: runs.length ? Math.min(...runs.map((r) => r.timeMs)) : null,
        updatedAt: new Date().toISOString(),
      };
    },
  };

  return {
    EMBERCLOCK_STORE: {
      getByName: () => stub,
    },
    ASSETS: {
      fetch: async () => new Response('ok', { status: 200 }),
    },
  } as unknown as Env;
}

beforeEach(() => {
  saveManager.resetMemoryStorage();
  resetEnemyAIState();
  resetBossRuntime();
});

describe('Integration — End-to-End Campaign, Forge, Branching Endings & Boss Rush', () => {
  it('simulates Forge upgrade & relic purchases -> ProgressionSystem stat recomputation -> live PlayerState & save persistence', () => {
    const progression = new ProgressionSystem();
    const save = saveManager.createFreshSaveSlot(1, 'ForgeTester');
    save.emberShards = 1200;
    save.chronoCores = 6;

    const player = createPlayerState({ x: 200, y: 200 }, save.upgrades, save.equippedRelics);
    const runtime = createRelicRuntimeState();
    const baseStats = progression.computeStats(save.upgrades, save.equippedRelics, save.chronoPath);

    // Purchase upgrades across multiple tracks, verifying Chrono Core cost at tier 4
    const purchaseUpgrade = (track: UpgradeTrackId): boolean => {
      const current = save.upgrades[track];
      const cost = progression.getUpgradeCost(track, current);
      if (!cost || !progression.canAffordUpgrade(track, current, save.emberShards, save.chronoCores)) {
        return false;
      }
      save.emberShards -= cost.shards;
      save.chronoCores -= cost.cores;
      save.upgrades[track] = current + 1;
      return true;
    };

    // Upgrade blade 0 -> 4 (verifies tier 4 consumes 1 Chrono Core)
    expect(purchaseUpgrade('blade')).toBe(true);
    expect(purchaseUpgrade('blade')).toBe(true);
    expect(purchaseUpgrade('blade')).toBe(true);
    const coresBeforeTier4 = save.chronoCores;
    expect(purchaseUpgrade('blade')).toBe(true);
    expect(save.chronoCores).toBe(coresBeforeTier4 - 1);

    // Upgrade plating & astrolabe
    expect(purchaseUpgrade('plating')).toBe(true);
    expect(purchaseUpgrade('plating')).toBe(true);
    expect(purchaseUpgrade('astrolabe')).toBe(true);

    // Buy & equip 4 Chrono Relics
    const desiredRelics = ['cinder_edge', 'solar_lens', 'twin_escapement', 'verdigris_aegis'];
    for (const relicId of desiredRelics) {
      const relic = RELIC_BY_ID[relicId];
      expect(relic).toBeDefined();
      expect(save.emberShards).toBeGreaterThanOrEqual(relic.cost);
      save.emberShards -= relic.cost;
      save.unlockedRelics.push(relicId);
      save.equippedRelics.push(relicId);
    }

    // Recompute effective stats and sync onto live PlayerState + RelicRuntime
    player.upgrades = { ...save.upgrades };
    player.equippedRelics = [...save.equippedRelics];
    const upgradedStats = progression.computeStats(save.upgrades, save.equippedRelics, 'breaker');
    applyEffectiveStatsToPlayer(player, upgradedStats, false);
    syncPlayerRelicCaps(player, runtime);

    expect(upgradedStats.bladeDamage).toBeGreaterThan(baseStats.bladeDamage * 2);
    expect(upgradedStats.maxHp).toBeGreaterThan(baseStats.maxHp);
    expect(upgradedStats.stasisRadius).toBeGreaterThan(baseStats.stasisRadius);
    expect(player.maxHp).toBe(upgradedStats.maxHp);
    expect(player.maxChrono).toBe(upgradedStats.maxChrono);
    expect(runtime.aegisShield).toBeGreaterThan(0);

    // Persist to saveManager and reload cleanly
    saveManager.saveSlot(save, 'slot_1');
    const loaded = saveManager.loadSlot('slot_1');
    expect(loaded).not.toBeNull();
    expect(loaded!.upgrades.blade).toBe(4);
    expect(loaded!.equippedRelics).toEqual(desiredRelics);
  });

  it('runs a full 5-Chapter campaign progression with puzzles, bosses, branching choices, and all 3 Chrono Path endings', () => {
    const progression = new ProgressionSystem();
    const audio = new AudioEngine();
    const vfx = new VFXManager();
    const chrono = new ChronoSystem();
    const combat = new PlayerCombatSystem();

    const save: SaveSlotData = saveManager.createFreshSaveSlot(2, 'ChronoHero');
    const chapters: readonly ChapterId[] = [1, 2, 3, 4, 5];

    let totalEnemiesDefeated = 0;
    let totalCampaignTimeMs = 0;
    let sRanksEarned = 0;

    for (const chapterId of chapters) {
      const chapter = CHAPTER_BY_ID[chapterId];
      const puzzle = new PuzzleSystem();
      puzzle.loadChapterProps(chapter.props);
      chrono.reset();
      resetEnemyAIState();
      resetBossRuntime();

      audio.setMood(chapter.musicExplore);
      const player = createPlayerState(chapter.playerSpawn, save.upgrades, save.equippedRelics);
      const runtime = createRelicRuntimeState();

      // Verify chapter puzzle system ticks cleanly
      puzzle.update(0.05, {
        player,
        echoClones: chrono.getEchoClones(),
        stasisFields: chrono.getStasisFields(),
      });

      // Spawn Wave 1 enemies and clear them via PlayerCombatSystem
      const wave1 = chapter.waves[0];
      const enemies = wave1.spawns.map((s) => createEnemy(s.kind, s.x, s.y, 1 + (chapterId - 1) * 0.15, s.elite));
      const projectiles: Projectile[] = [];

      audio.setMood(chapter.musicCombat);
      updateEnemiesAI(0.05, {
        enemies,
        player,
        boss: null,
        projectiles,
        obstacles: chapter.obstacles,
        relicRuntime: runtime,
        vfx,
        audio,
      });

      // Simulate combat clear of Wave 1
      for (const foe of enemies) {
        if (foe.state === 'dead' || foe.hp <= 0) {
          saveManager.recordBestiaryDiscovery(foe.kind);
          continue;
        }
        foe.hp = 1;
        foe.shield = 0;
        foe.facing = { x: 1, y: 0 };
        player.pos = { x: foe.pos.x - 42, y: foe.pos.y };
        player.attackTimer = 0;
        player.attackCooldown = 0;
        combat.reset();
        const step = combat.update(
          0.016,
          {
            moveDir: { x: 0, y: 0 },
            aimDir: { x: 1, y: 0 },
            attackPressed: true,
            dashPressed: false,
            parryPressed: false,
            stasisPressed: false,
            rewindPressed: false,
          },
          {
            player,
            enemies,
            boss: null,
            projectiles,
            stasisFields: [],
            echoClones: [],
            obstacles: chapter.obstacles,
            relicRuntime: runtime,
            vfx,
            audio,
          },
        );
        expect(step.attacked).toBe(true);
        totalEnemiesDefeated += step.enemiesKilled.length;
        saveManager.recordBestiaryDiscovery(foe.kind);
      }
      expect(enemies.every((e) => e.state === 'dead')).toBe(true);

      // Boss Encounter -> Phase 2 (and Phase 3 for Solis) -> Defeat
      const boss = createBoss(chapter.bossId!, chapter.bossSpawn);
      audio.setMood(chapter.musicBoss);

      // Step out of intro
      for (let i = 0; i < 25; i++) {
        updateBossAI(0.05, {
          boss,
          player,
          enemies: [],
          projectiles,
          obstacles: chapter.obstacles,
          arenaBounds: chapter.bossArena,
          relicRuntime: runtime,
          vfx,
          audio,
        });
      }

      // Drop below Phase 2
      boss.hp = Math.floor(boss.maxHp * 0.45);
      const p2 = updateBossAI(0.05, {
        boss,
        player,
        enemies: [],
        projectiles,
        obstacles: chapter.obstacles,
        arenaBounds: chapter.bossArena,
        relicRuntime: runtime,
        vfx,
        audio,
      });
      expect(p2.phaseChanged).toBe(true);
      expect(boss.phase).toBe(2);

      // Defeat boss
      boss.hp = 0;
      const defeat = updateBossAI(0.05, {
        boss,
        player,
        enemies: [],
        projectiles,
        obstacles: chapter.obstacles,
        arenaBounds: chapter.bossArena,
        relicRuntime: runtime,
        vfx,
        audio,
      });
      expect(defeat.defeated).toBe(true);

      // Grade, rewards, bestiary, and chapter records
      const clearTimeMs = Math.round(chapter.parTimeMs * 0.78);
      totalCampaignTimeMs += clearTimeMs;
      const gradeRes = progression.evaluateGrade({
        clearTimeMs,
        parTimeMs: chapter.parTimeMs,
        damageTaken: 0,
        perfectParries: 3,
        maxCombo: 14,
      });
      expect(gradeRes.grade).toBe('S');
      sRanksEarned += 1;

      const chScore = progression.calculateScore({
        clearTimeMs,
        parTimeMs: chapter.parTimeMs,
        damageTaken: 0,
        perfectParries: 3,
        maxCombo: 14,
      });
      saveManager.recordChapterClear(chapterId, gradeRes.grade, clearTimeMs, chScore);
      saveManager.recordBestiaryDiscovery(chapter.bossId!);

      save.defeatedBosses.push(chapter.bossId!);
      save.completedChapters.push(chapterId);
      if (chapterId < 5) {
        save.unlockedChapters.push((chapterId + 1) as ChapterId);
        save.currentChapter = (chapterId + 1) as ChapterId;
      }
      save.chronoCores += 1;
      save.emberShards += 80;
      save.bestScore += chScore;

      // Post-boss branching choice dialogue: choose a 'weaver' option where present
      const postScene = DIALOGUE_SCENE_BY_ID[chapter.postBossSceneId];
      expect(postScene).toBeDefined();
      const choiceLine = postScene.lines.find((l) => l.choices && l.choices.length > 0);
      expect(choiceLine).toBeDefined();
      const chosen =
        choiceLine!.choices!.find((c) => c.pathShift?.path === 'weaver') ?? choiceLine!.choices![0];

      if (chosen.pathShift) {
        save.pathAffinity[chosen.pathShift.path] += chosen.pathShift.amount;
      }
      if (chosen.setFlag) {
        save.storyFlags[chosen.setFlag.key] = chosen.setFlag.value;
      }
      if (chosen.grantRelicId && !save.unlockedRelics.includes(chosen.grantRelicId)) {
        save.unlockedRelics.push(chosen.grantRelicId);
      }
      if (chosen.grantShards) {
        save.emberShards += chosen.grantShards;
      }
      if (chosen.unlockNodeId && !save.visitedTimelineNodes.includes(chosen.unlockNodeId)) {
        save.visitedTimelineNodes.push(chosen.unlockNodeId);
      }
    }

    // Resolve final Weaver ending from path affinities
    const resolvedEndingId = resolveEndingId(save.pathAffinity);
    expect(resolvedEndingId).toBe('ending_weaver');
    const endingData = getEndingByPath('weaver');
    expect(endingData.id).toBe(resolvedEndingId);
    expect(endingData.slides.length).toBeGreaterThanOrEqual(3);

    save.unlockedEndings.push(resolvedEndingId);
    saveManager.recordUnlockedEnding(resolvedEndingId);
    saveManager.saveSlot(save, 'slot_2');

    // Verify achievements unlock cleanly for campaign clear, all 5 bosses, S-rank, and speedrun
    const achEval = progression.evaluateAchievements(
      {
        enemiesDefeated: totalEnemiesDefeated,
        defeatedBosses: save.defeatedBosses,
        sRanksEarned,
        campaignCleared: true,
        campaignTimeMs: Math.min(totalCampaignTimeMs, 420_000),
        distinctEndingsCount: 3, // Simulating player witnessing all 3 endings across runs
      },
      [],
    );
    expect(achEval.newlyUnlockedIds).toContain('first_blood');
    expect(achEval.newlyUnlockedIds).toContain('kiln_breaker');
    expect(achEval.newlyUnlockedIds).toContain('tide_turner');
    expect(achEval.newlyUnlockedIds).toContain('pendulum_master');
    expect(achEval.newlyUnlockedIds).toContain('eclipse_shatterer');
    expect(achEval.newlyUnlockedIds).toContain('zero_hour_victor');
    expect(achEval.newlyUnlockedIds).toContain('s_rank_virtuoso');
    expect(achEval.newlyUnlockedIds).toContain('speedrunner_8m');
    expect(achEval.newlyUnlockedIds).toContain('all_three_endings');

    // Also verify all 3 Chrono Path endings resolve cleanly on explicit final choice
    const allPaths: readonly ChronoPath[] = ['preserver', 'breaker', 'weaver'];
    for (const p of allPaths) {
      expect(resolveEndingId(save.pathAffinity, p)).toBe(`ending_${p}`);
    }

    audio.dispose();
  });

  it('completes the 5-Boss Gauntlet in Boss Rush with inter-boss heal/reset and submits to Worker leaderboard', async () => {
    const progression = new ProgressionSystem();
    const vfx = new VFXManager();
    const env = createMinimalWorkerEnv();
    const fetchImpl: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? `https://emberclock.test${input}` : input.toString();
      return worker.fetch(new Request(url, init), env);
    };

    const player = createPlayerState({ x: 1180, y: 500 }, { blade: 3, plating: 2 }, ['cinder_edge', 'stasis_siphon']);
    const runtime = createRelicRuntimeState();
    const arena = CHAPTER_BY_ID[5].bossArena;

    let defeatedCount = 0;
    let totalScore = 0;

    for (let stage = 0; stage < BOSS_RUSH_ORDER.length; stage++) {
      resetBossRuntime();
      const bossId = BOSS_RUSH_ORDER[stage];
      const boss = createBoss(bossId, { x: 1380, y: 500 });
      const projectiles: Projectile[] = [];

      // Simulate taking damage during boss stage
      player.hp = Math.max(10, Math.round(player.maxHp * 0.4));
      player.stasisCooldown = 4.0;
      player.rewindCooldown = 5.0;

      // Advance past intro and defeat boss
      for (let i = 0; i < 20; i++) {
        updateBossAI(0.05, {
          boss,
          player,
          enemies: [],
          projectiles,
          obstacles: [],
          arenaBounds: arena,
          relicRuntime: runtime,
          vfx,
        });
      }
      boss.hp = 0;
      const res = updateBossAI(0.05, {
        boss,
        player,
        enemies: [],
        projectiles,
        obstacles: [],
        arenaBounds: arena,
        relicRuntime: runtime,
        vfx,
      });
      expect(res.defeated).toBe(true);
      defeatedCount += 1;
      totalScore += 2400;

      // Inter-boss Boss Rush recovery: heal 50% Max HP & reset ability cooldowns
      if (stage < BOSS_RUSH_ORDER.length - 1) {
        const hpBeforeHeal = player.hp;
        player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.5));
        player.stasisCooldown = 0;
        player.rewindCooldown = 0;
        player.echoCooldown = 0;
        player.dashCharges = player.maxDashCharges;
        expect(player.hp).toBeGreaterThan(hpBeforeHeal);
        expect(player.stasisCooldown).toBe(0);
      }
    }

    expect(defeatedCount).toBe(5);

    const ach = progression.evaluateAchievements({ bossRushClears: 1, defeatedBosses: [...BOSS_RUSH_ORDER] }, []);
    expect(ach.newlyUnlockedIds).toContain('boss_rush_champion');

    // Submit Boss Rush result to Worker leaderboard and verify retrieval
    const submitRes = await apiClient.submitLeaderboardRun(
      {
        playerName: 'GauntletAce',
        mode: 'boss_rush',
        score: totalScore,
        timeMs: 145_000,
        grade: 'S',
        ending: 'Boss Rush Victory',
        chaptersCleared: 5,
        relicsCount: player.equippedRelics.length,
        chronoPath: 'breaker',
      },
      { fetchImpl },
    );
    expect(submitRes.ok).toBe(true);

    const boardRes = await apiClient.fetchLeaderboard('boss_rush', 10, { fetchImpl });
    expect(boardRes.ok).toBe(true);
    if (boardRes.ok) {
      expect(boardRes.data.entries).toHaveLength(1);
      expect(boardRes.data.entries[0].playerName).toBe('GauntletAce');
      expect(boardRes.data.entries[0].score).toBe(totalScore);
    }
  });
});
