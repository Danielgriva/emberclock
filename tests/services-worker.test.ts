import { beforeEach, describe, expect, it } from 'vitest';
import { apiClient, saveManager } from '../src/services';
import type {
  GlobalStats,
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardSubmission,
} from '../src/types/api';
import type { ChronoPath, SaveSlotData } from '../src/types/game';
import worker from '../worker/index';

interface StoredCloudSave {
  code: string;
  save: SaveSlotData;
  updatedAt: string;
}

/**
 * Lightweight in-memory Durable Object stub mock mirroring EmberclockStore's RPC contract.
 */
function createMockWorkerEnv() {
  const runs: LeaderboardEntry[] = [];
  const cloudSaves = new Map<string, StoredCloudSave>();
  let assetFetchCount = 0;

  const leaderboardStub = {
    async submitLeaderboardRun(sub: LeaderboardSubmission): Promise<LeaderboardEntry> {
      const entry: LeaderboardEntry = {
        id: `run_${runs.length + 1}`,
        ...sub,
        createdAt: new Date(1_700_000_000_000 + runs.length * 1000).toISOString(),
      };
      runs.push(entry);
      return entry;
    },

    async listLeaderboard(
      mode: LeaderboardMode,
      limit: number,
    ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
      const filtered = runs.filter((r) => r.mode === mode);
      const sorted = [...filtered].sort((a, b) => {
        if (mode === 'speedrun') {
          if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
          if (a.score !== b.score) return b.score - a.score;
          return a.createdAt.localeCompare(b.createdAt);
        }
        if (a.score !== b.score) return b.score - a.score;
        if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
        return a.createdAt.localeCompare(b.createdAt);
      });

      const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
      const entries = sorted.slice(0, clampedLimit).map((r, idx) => ({
        ...r,
        rank: idx + 1,
      }));
      return { entries, total: filtered.length };
    },

    async getGlobalStats(): Promise<GlobalStats> {
      const totalRuns = runs.length;
      const endingDistribution: Record<string, number> = {};
      const pathDistribution: Record<ChronoPath, number> = { preserver: 0, breaker: 0, weaver: 0 };
      const modeDistribution: Record<LeaderboardMode, number> = {
        campaign: 0,
        boss_rush: 0,
        speedrun: 0,
      };

      let sumTime = 0;
      let sumScore = 0;
      let topScore = 0;
      let fastestClearMs: number | null = null;

      for (const r of runs) {
        sumTime += r.timeMs;
        sumScore += r.score;
        if (r.score > topScore) topScore = r.score;
        if (fastestClearMs === null || r.timeMs < fastestClearMs) fastestClearMs = r.timeMs;
        endingDistribution[r.ending] = (endingDistribution[r.ending] ?? 0) + 1;
        pathDistribution[r.chronoPath] += 1;
        modeDistribution[r.mode] += 1;
      }

      return {
        ok: true,
        totalRuns,
        averageClearTimeMs: totalRuns > 0 ? Math.round(sumTime / totalRuns) : 0,
        averageScore: totalRuns > 0 ? Math.round(sumScore / totalRuns) : 0,
        endingDistribution,
        pathDistribution,
        modeDistribution,
        topScore,
        fastestClearMs,
        updatedAt: new Date().toISOString(),
      };
    },
  };

  const makeSaveStub = () => ({
    async putCloudSave(code: string, save: SaveSlotData): Promise<StoredCloudSave> {
      const updatedAt = new Date().toISOString();
      const record: StoredCloudSave = {
        code,
        save: { ...save, syncCode: code, updatedAt },
        updatedAt,
      };
      cloudSaves.set(code, record);
      return record;
    },
    async getCloudSave(code: string): Promise<StoredCloudSave | null> {
      return cloudSaves.get(code) ?? null;
    },
  });

  const env = {
    EMBERCLOCK_STORE: {
      getByName(name: string) {
        if (name === 'leaderboard-global') return leaderboardStub;
        return makeSaveStub();
      },
    },
    ASSETS: {
      async fetch(_req: Request): Promise<Response> {
        assetFetchCount += 1;
        return new Response('<html>EMBERCLOCK</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      },
    },
  } as unknown as Env;

  return {
    env,
    getAssetFetchCount: () => assetFetchCount,
  };
}

describe('saveManager (Node memory fallback, slots, settings, global profile)', () => {
  beforeEach(() => {
    saveManager.resetMemoryStorage();
  });

  it('persists and manages 3 manual slots plus autosave via Node memory fallback', () => {
    const initialList = saveManager.listAllSlots();
    expect(initialList).toHaveLength(4);
    expect(initialList.every((s) => !s.exists)).toBe(true);

    const auto = saveManager.createFreshSaveSlot('autosave', 'Kaelen-Auto');
    expect(auto.visitedTimelineNodes).toEqual(['node_dying_sun', 'node_great_sundial']);
    auto.emberShards = 120;
    auto.currentChapter = 2;
    saveManager.saveAutosave(auto);

    const slot1 = saveManager.createFreshSaveSlot(1, 'Kaelen-I');
    slot1.completedChapters = [1, 2];
    slot1.unlockedRelics = ['cinder_edge', 'solar_lens'];
    saveManager.saveSlot(slot1, 'slot_1');

    const slot2 = saveManager.createFreshSaveSlot('slot_2', 'Kaelen-II');
    slot2.chronoPath = 'breaker';
    saveManager.saveSlot(slot2);

    const slot3 = saveManager.createFreshSaveSlot(3, 'Kaelen-III');
    slot3.bestScore = 9500;
    saveManager.saveSlot(slot3, 3);

    expect(saveManager.loadSlot('autosave')?.emberShards).toBe(120);
    expect(saveManager.loadSlot(1)?.completedChapters).toEqual([1, 2]);
    expect(saveManager.loadSlot('slot_2')?.chronoPath).toBe('breaker');
    expect(saveManager.loadSlot(3)?.bestScore).toBe(9500);

    const summaries = saveManager.listAllSlots();
    expect(summaries.every((s) => s.exists)).toBe(true);
    expect(summaries.find((s) => s.slotKey === 'slot_1')?.relicsCount).toBe(2);

    expect(saveManager.deleteSlot(2)).toBe(true);
    expect(saveManager.deleteSlot(2)).toBe(false);
    expect(saveManager.loadSlot('slot_2')).toBeNull();
  });

  it('persists settings, global profile unlocks, and best chapter records', () => {
    const updatedSettings = saveManager.saveSettings({
      masterVolume: 0.55,
      sfxVolume: 2.0, // clamped to 1
      showFps: true,
    });
    expect(updatedSettings.masterVolume).toBe(0.55);
    expect(updatedSettings.sfxVolume).toBe(1);
    expect(updatedSettings.showFps).toBe(true);
    expect(saveManager.loadSettings().showFps).toBe(true);

    saveManager.recordGlobalAchievement('first_blood');
    saveManager.recordGlobalAchievement('first_blood'); // deduplicated
    saveManager.recordBestiaryDiscovery('vulkan');
    saveManager.recordUnlockedEnding('ending_weaver');

    // Chapter clear record retains best grade, fastest time, and highest score across clears
    const firstClear = saveManager.recordChapterClear(1, 'B', 110_000, 3100);
    expect(firstClear.bestGrade).toBe('B');
    expect(firstClear.clears).toBe(1);

    const secondClear = saveManager.recordChapterClear(1, 'S', 82_000, 4800);
    expect(secondClear.bestGrade).toBe('S');
    expect(secondClear.bestTimeMs).toBe(82_000);
    expect(secondClear.bestScore).toBe(4800);
    expect(secondClear.clears).toBe(2);

    // Worse run should not regress bests, only increment clears
    const thirdClear = saveManager.recordChapterClear(1, 'C', 140_000, 1800);
    expect(thirdClear.bestGrade).toBe('S');
    expect(thirdClear.bestTimeMs).toBe(82_000);
    expect(thirdClear.bestScore).toBe(4800);
    expect(thirdClear.clears).toBe(3);

    const profile = saveManager.loadGlobalProfile();
    expect(profile.unlockedAchievements).toEqual(['first_blood']);
    expect(profile.discoveredBestiary).toEqual(['vulkan']);
    expect(profile.unlockedEndings).toEqual(['ending_weaver']);
    expect(profile.bestChapterRecords[1]?.bestGrade).toBe('S');
  });

  it('persists and normalizes mobile touchControlsMode and hapticsEnabled with clean legacy defaults', () => {
    // Fresh defaults
    const defaults = saveManager.loadSettings();
    expect(defaults.touchControlsMode).toBe('auto');
    expect(defaults.hapticsEnabled).toBe(true);

    // Valid mode transitions persist cleanly
    for (const mode of ['on', 'off', 'auto'] as const) {
      const saved = saveManager.saveSettings({ touchControlsMode: mode, hapticsEnabled: mode !== 'off' });
      expect(saved.touchControlsMode).toBe(mode);
      expect(saved.hapticsEnabled).toBe(mode !== 'off');
      expect(saveManager.loadSettings().touchControlsMode).toBe(mode);
      expect(saveManager.loadSettings().hapticsEnabled).toBe(mode !== 'off');
    }

    // Invalid touchControlsMode / non-boolean hapticsEnabled fall back cleanly
    const normalized = saveManager.saveSettings({
      touchControlsMode: 'invalid_mode' as unknown as 'auto',
      hapticsEnabled: 'yes' as unknown as boolean,
    });
    expect(normalized.touchControlsMode).toBe('auto');
    expect(normalized.hapticsEnabled).toBe(true);

    // Legacy save payload omitting mobile fields hydrates with safe defaults
    const legacySlot = saveManager.createFreshSaveSlot('slot_3', 'LegacyPlayer');
    const strippedSettings = { ...legacySlot.settings };
    delete strippedSettings.touchControlsMode;
    delete strippedSettings.hapticsEnabled;
    saveManager.saveSlot({ ...legacySlot, settings: strippedSettings }, 'slot_3');

    const loaded = saveManager.loadSlot('slot_3');
    expect(loaded).not.toBeNull();
    expect(loaded!.settings.touchControlsMode).toBe('auto');
    expect(loaded!.settings.hapticsEnabled).toBe(true);
  });
});

describe('worker/index.ts HTTP API handlers', () => {
  it('handles GET /api/health, OPTIONS CORS preflight, and ASSETS fallback', async () => {
    const { env, getAssetFetchCount } = createMockWorkerEnv();

    const healthRes = await worker.fetch(new Request('https://emberclock.test/api/health'), env);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const healthJson = (await healthRes.json()) as { ok: boolean; service: string; version: string };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.service).toBe('emberclock');

    const preflightRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard', { method: 'OPTIONS' }),
      env,
    );
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get('Access-Control-Allow-Methods')).toContain('POST');

    const assetRes = await worker.fetch(new Request('https://emberclock.test/'), env);
    expect(assetRes.status).toBe(200);
    expect(getAssetFetchCount()).toBe(1);

    const missingApi = await worker.fetch(new Request('https://emberclock.test/api/nope'), env);
    expect(missingApi.status).toBe(404);
  });

  it('validates & sorts /api/leaderboard submissions and aggregates /api/stats', async () => {
    const { env } = createMockWorkerEnv();

    // Malformed JSON rejected with 400
    const badJsonRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-valid-json',
      }),
      env,
    );
    expect(badJsonRes.status).toBe(400);

    // Invalid payload rejected with 400 + validation details
    const invalidPayloadRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: '',
          mode: 'invalid_mode',
          score: -5,
          timeMs: 100,
          grade: 'Z',
          ending: '',
          chaptersCleared: 99,
          relicsCount: -1,
          chronoPath: 'unknown',
        }),
      }),
      env,
    );
    expect(invalidPayloadRes.status).toBe(400);
    const invalidJson = (await invalidPayloadRes.json()) as { ok: boolean; details?: string[] };
    expect(invalidJson.ok).toBe(false);
    expect(invalidJson.details!.length).toBeGreaterThanOrEqual(7);

    // Submit 2 campaign runs and 2 speedrun runs
    const submissions: LeaderboardSubmission[] = [
      {
        playerName: 'KaelenA',
        mode: 'campaign',
        score: 14200,
        timeMs: 360_000,
        grade: 'A',
        ending: 'ending_preserver',
        chaptersCleared: 5,
        relicsCount: 6,
        chronoPath: 'preserver',
      },
      {
        playerName: 'KaelenS',
        mode: 'campaign',
        score: 19800,
        timeMs: 310_000,
        grade: 'S',
        ending: 'ending_weaver',
        chaptersCleared: 5,
        relicsCount: 10,
        chronoPath: 'weaver',
      },
      {
        playerName: 'RunnerSlow',
        mode: 'speedrun',
        score: 16000,
        timeMs: 280_000,
        grade: 'S',
        ending: 'ending_breaker',
        chaptersCleared: 5,
        relicsCount: 4,
        chronoPath: 'breaker',
      },
      {
        playerName: 'RunnerFast',
        mode: 'speedrun',
        score: 15500,
        timeMs: 215_000,
        grade: 'S',
        ending: 'ending_breaker',
        chaptersCleared: 5,
        relicsCount: 3,
        chronoPath: 'breaker',
      },
    ];

    for (const sub of submissions) {
      const res = await worker.fetch(
        new Request('https://emberclock.test/api/leaderboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sub),
        }),
        env,
      );
      expect(res.status).toBe(201);
    }

    // Campaign leaderboard sorted DESC by score
    const campaignRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard?mode=campaign&limit=10'),
      env,
    );
    expect(campaignRes.status).toBe(200);
    const campaignData = (await campaignRes.json()) as {
      ok: boolean;
      entries: LeaderboardEntry[];
      total: number;
    };
    expect(campaignData.total).toBe(2);
    expect(campaignData.entries[0].playerName).toBe('KaelenS');
    expect(campaignData.entries[0].rank).toBe(1);
    expect(campaignData.entries[1].playerName).toBe('KaelenA');

    // Speedrun leaderboard sorted ASC by timeMs
    const speedRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard?mode=speedrun&limit=10'),
      env,
    );
    const speedData = (await speedRes.json()) as { entries: LeaderboardEntry[] };
    expect(speedData.entries[0].playerName).toBe('RunnerFast');
    expect(speedData.entries[1].playerName).toBe('RunnerSlow');

    // Invalid query params rejected
    const badModeRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard?mode=arena'),
      env,
    );
    expect(badModeRes.status).toBe(400);

    const badLimitRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard?mode=campaign&limit=500'),
      env,
    );
    expect(badLimitRes.status).toBe(400);

    // Global stats reflect all 4 submitted runs
    const statsRes = await worker.fetch(new Request('https://emberclock.test/api/stats'), env);
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as GlobalStats;
    expect(stats.totalRuns).toBe(4);
    expect(stats.topScore).toBe(19800);
    expect(stats.fastestClearMs).toBe(215_000);
    expect(stats.pathDistribution).toEqual({ preserver: 1, breaker: 2, weaver: 1 });
    expect(stats.modeDistribution).toEqual({ campaign: 2, boss_rush: 0, speedrun: 2 });
  });

  it('round-trips POST /api/save and GET /api/save/:code including via apiClient', async () => {
    saveManager.resetMemoryStorage();
    const { env } = createMockWorkerEnv();

    const save = saveManager.createFreshSaveSlot(1, 'ChronoSmith');
    save.currentChapter = 3;
    save.emberShards = 420;
    save.unlockedRelics = ['cinder_edge', 'echo_detonator'];
    save.storyFlags = { spared_vulkan: true };

    // Wire apiClient directly to worker.fetch
    const fetchImpl: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? `https://emberclock.test${input}` : input.toString();
      return worker.fetch(new Request(url, init), env);
    };

    const uploaded = await saveManager.exportSaveToCloud(save, undefined, { fetchImpl });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(uploaded.status).toBe(201);
    expect(uploaded.data.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    // Update existing sync code returns 200
    save.emberShards = 777;
    const updated = await apiClient.uploadCloudSave(save, uploaded.data.code, { fetchImpl });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.status).toBe(200);
    }

    // Download into slot 2 via saveManager.importSaveFromCloud
    const imported = await saveManager.importSaveFromCloud(uploaded.data.code, 'slot_2', {
      fetchImpl,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.data.save.emberShards).toBe(777);
    expect(imported.data.save.currentChapter).toBe(3);
    expect(saveManager.loadSlot('slot_2')?.emberShards).toBe(777);

    // Unknown valid code -> 404
    const missingRes = await worker.fetch(
      new Request('https://emberclock.test/api/save/ABCDEF23'),
      env,
    );
    expect(missingRes.status).toBe(404);

    // Invalid code format -> 400
    const badCodeRes = await worker.fetch(
      new Request('https://emberclock.test/api/save/BAD!CODE'),
      env,
    );
    expect(badCodeRes.status).toBe(400);

    // Offline client safety: never throws when network fails
    const offline = await apiClient.checkHealth({
      fetchImpl: () => Promise.reject(new Error('Network down')),
    });
    expect(offline.ok).toBe(false);
    if (!offline.ok) {
      expect(offline.offline).toBe(true);
    }
  });
});
