import { describe, expect, it } from 'vitest';
import { ChronoAgentClient } from '../src/services/chronoAgentClient';
import { saveManager } from '../src/services/saveManager';
import type { LeaderboardEntry, LeaderboardSubmission } from '../src/types/api';
import type { SaveSlotData } from '../src/types/game';
import {
  ChronoNexusAgent,
  buildChronoRiftEvent,
  buildDailySundering,
} from '../worker/agents/ChronoNexusAgent';
import { PlayerChronicleAgent } from '../worker/agents/PlayerChronicleAgent';
import worker from '../worker/index';

function createAgentWorkerEnv() {
  const runs: LeaderboardEntry[] = [];
  const cloudSaves = new Map<string, { code: string; save: SaveSlotData; updatedAt: string }>();
  const nexusIngested: LeaderboardEntry[] = [];

  const storeStub = {
    async submitLeaderboardRun(sub: LeaderboardSubmission): Promise<LeaderboardEntry> {
      const entry: LeaderboardEntry = {
        id: `run_${runs.length + 1}`,
        rank: 1,
        ...sub,
        createdAt: new Date().toISOString(),
      };
      runs.push(entry);
      return entry;
    },
    async listLeaderboard() {
      return { entries: runs, total: runs.length };
    },
    async getGlobalStats() {
      return {
        ok: true,
        totalRuns: runs.length,
        averageClearTimeMs: 0,
        averageScore: 0,
        endingDistribution: {},
        pathDistribution: { preserver: 0, breaker: 0, weaver: 0 },
        modeDistribution: { campaign: 0, boss_rush: 0, speedrun: 0 },
        topScore: 0,
        fastestClearMs: null,
        updatedAt: new Date().toISOString(),
      };
    },
    async putCloudSave(code: string, save: SaveSlotData) {
      const updatedAt = new Date().toISOString();
      const record = { code, save: { ...save, syncCode: code, updatedAt }, updatedAt };
      cloudSaves.set(code, record);
      return record;
    },
    async getCloudSave(code: string) {
      return cloudSaves.get(code) ?? null;
    },
  };

  const nexusStub = {
    async ingestExternalRun(entry: LeaderboardEntry) {
      nexusIngested.push(entry);
    },
    async fetch(req: Request) {
      return Response.json({ ok: true, agent: 'ChronoNexusAgent', path: new URL(req.url).pathname });
    },
  };

  const chronicleStub = {
    async fetch(req: Request) {
      return Response.json({ ok: true, agent: 'PlayerChronicleAgent', path: new URL(req.url).pathname });
    },
  };

  const env = {
    EMBERCLOCK_STORE: { getByName: () => storeStub },
    ChronoNexusAgent: { getByName: () => nexusStub },
    PlayerChronicleAgent: { getByName: () => chronicleStub },
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
  } as unknown as Env;

  return { env, nexusIngested };
}

describe('Cloudflare Agents SDK v2.0 — Worker Routing & Security', () => {
  it('enforces strict /agents/* route validation and reports v2.0.0 agentsEnabled health', async () => {
    const { env } = createAgentWorkerEnv();

    const healthRes = await worker.fetch(new Request('https://emberclock.test/api/health'), env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; version: string; agentsEnabled?: boolean };
    expect(health.ok).toBe(true);
    expect(health.version).toBe('2.0.0');
    expect(health.agentsEnabled).toBe(true);

    // Invalid ChronoNexusAgent instance name -> 404
    const badNexus = await worker.fetch(
      new Request('https://emberclock.test/agents/chrono-nexus-agent/unauthorized-room'),
      env,
    );
    expect(badNexus.status).toBe(404);

    // Valid ChronoNexusAgent singleton ('aethel-vane') -> 200
    const goodNexus = await worker.fetch(
      new Request('https://emberclock.test/agents/chrono-nexus-agent/aethel-vane'),
      env,
    );
    expect(goodNexus.status).toBe(200);

    // Invalid PlayerChronicleAgent sync code -> 400
    const badChronicle = await worker.fetch(
      new Request('https://emberclock.test/agents/player-chronicle-agent/BAD!CODE'),
      env,
    );
    expect(badChronicle.status).toBe(400);

    // Valid 8-char PlayerChronicleAgent sync code -> 200
    const goodChronicle = await worker.fetch(
      new Request('https://emberclock.test/agents/player-chronicle-agent/ABCD2345'),
      env,
    );
    expect(goodChronicle.status).toBe(200);
  });

  it('notifies ChronoNexusAgent via ctx.waitUntil on POST /api/leaderboard and preserves mobile settings on /api/save', async () => {
    saveManager.resetMemoryStorage();
    const { env, nexusIngested } = createAgentWorkerEnv();
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
    } as unknown as ExecutionContext;

    const lbRes = await worker.fetch(
      new Request('https://emberclock.test/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: 'AgentTester',
          mode: 'campaign',
          score: 21500,
          timeMs: 300_000,
          grade: 'S',
          ending: 'ending_weaver',
          chaptersCleared: 5,
          relicsCount: 8,
          chronoPath: 'weaver',
        }),
      }),
      env,
      ctx,
    );
    expect(lbRes.status).toBe(201);
    const lbJson = (await lbRes.json()) as { ok: boolean; entry: LeaderboardEntry };
    expect(lbJson.entry.rank).toBe(1);

    await Promise.all(pending);
    expect(nexusIngested).toHaveLength(1);
    expect(nexusIngested[0].playerName).toBe('AgentTester');

    // Cloud save preserves mobile settings (touchControlsMode & hapticsEnabled)
    const save = saveManager.createFreshSaveSlot(1, 'MobileHero');
    save.settings.touchControlsMode = 'on';
    save.settings.hapticsEnabled = false;

    const putRes = await worker.fetch(
      new Request('https://emberclock.test/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ save }),
      }),
      env,
    );
    expect(putRes.status).toBe(201);
    const putData = (await putRes.json()) as { code: string };

    const getRes = await worker.fetch(
      new Request(`https://emberclock.test/api/save/${putData.code}`),
      env,
    );
    expect(getRes.status).toBe(200);
    const getData = (await getRes.json()) as { save: SaveSlotData };
    expect(getData.save.settings.touchControlsMode).toBe('on');
    expect(getData.save.settings.hapticsEnabled).toBe(false);
  });
});

describe('ChronoNexusAgent & PlayerChronicleAgent — Authoritative State & Oracle', () => {
  it('generates deterministic Daily Sundering challenges and rotates Chrono-Rift events cleanly', () => {
    const dayA1 = buildDailySundering('2026-12-29');
    const dayA2 = buildDailySundering('2026-12-29');
    const dayB = buildDailySundering('2026-12-30');

    expect(dayA1).toEqual(dayA2);
    expect(dayA1.dateKey).toBe('2026-12-29');
    expect(dayA1.chapter).toBeGreaterThanOrEqual(1);
    expect(dayA1.chapter).toBeLessThanOrEqual(5);
    expect(dayA1.targetTimeMs).toBeGreaterThan(0);
    expect(dayB.dateKey).toBe('2026-12-30');
    expect(dayB.seed).not.toBe(dayA1.seed);

    const rift0 = buildChronoRiftEvent(0, 1_767_000_000_000);
    const rift1 = buildChronoRiftEvent(1, 1_767_000_000_000);
    const riftWrap = buildChronoRiftEvent(6, 1_767_000_000_000);
    expect(rift0.modifierId).not.toBe(rift1.modifierId);
    expect(riftWrap.modifierId).toBe(rift0.modifierId);
    expect(rift0.rewardBonusPct).toBeGreaterThan(0);
  });

  it('enforces server-authoritative state protection on both Agents and answers Chrono-Oracle queries', async () => {
    const { env } = createAgentWorkerEnv();
    const mockDoCtx = {} as unknown as DurableObjectState;
    const nexus = new ChronoNexusAgent(mockDoCtx, env);
    const chronicle = new PlayerChronicleAgent(mockDoCtx, env);
    const fakeConn = { id: 'conn_1' } as unknown as Parameters<ChronoNexusAgent['validateStateChange']>[1];

    // Client-originated state writes must be rejected
    expect(() => nexus.validateStateChange(nexus.initialState, fakeConn)).toThrow(
      /server-authoritative/i,
    );
    expect(() => nexus.validateStateChange(nexus.initialState, 'server')).not.toThrow();

    expect(() => chronicle.validateStateChange(chronicle.initialState, fakeConn)).toThrow(
      /server-authoritative/i,
    );
    expect(() => chronicle.validateStateChange(chronicle.initialState, 'server')).not.toThrow();

    // Chrono-Oracle gives contextual advice for Chronarch Solis
    const advice = nexus.consultChronoOracle({
      question: 'How do I beat Chronarch Solis Phase 3?',
      chapter: 5,
      bossId: 'solis',
      chronoPath: 'weaver',
      equippedRelics: ['cinder_edge', 'eclipse_prism'],
    });
    expect(advice.headline.length).toBeGreaterThan(0);
    expect(advice.advice.toLowerCase()).toContain('solis');
    expect(advice.recommendedRelics.length).toBeGreaterThan(0);
    expect(advice.tacticalSteps.length).toBeGreaterThan(0);

    // Streaming Oracle delivers incremental chunks and final structured response
    const chunks: unknown[] = [];
    let endedPayload: unknown = null;
    await nexus.streamChronoOracle(
      {
        send: (chunk: unknown) => chunks.push(chunk),
        end: (finalVal?: unknown) => {
          endedPayload = finalVal ?? null;
        },
      } as unknown as Parameters<ChronoNexusAgent['streamChronoOracle']>[0],
      { question: 'Best build for Vulkan-09?', chapter: 1, bossId: 'vulkan', chronoPath: 'breaker' },
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(endedPayload).not.toBeNull();
  });
});

describe('ChronoAgentClient — SSR/Node Graceful Offline Fallback', () => {
  it('degrades safely to offline status in Node and never throws on RPC calls', async () => {
    const client = new ChronoAgentClient();
    const statuses: string[] = [];
    const unsub = client.onStatusChange((st) => statuses.push(st));

    expect(client.getConnectionStatus()).toBe('disconnected');
    client.connectNexus();
    expect(client.getConnectionStatus()).toBe('offline');
    expect(statuses).toContain('offline');

    // Invalid sync code ignored cleanly
    client.connectPlayerChronicle('BAD!');
    expect(client.getPlayerChronicleState()).toBeNull();

    // Valid sync code degrades gracefully without WebSocket
    client.connectPlayerChronicle('ABCD2345');
    expect(client.getPlayerChronicleState()).toBeNull();

    // All RPC wrappers fail gracefully when offline
    await expect(
      client.announcePresence({ playerName: 'NodeTest', chapter: 1, mode: 'playing', chronoPath: 'weaver' }),
    ).resolves.toBeUndefined();
    await expect(client.getDailyLeaderboard()).resolves.toBeNull();
    await expect(client.getChapterEchoes(1)).resolves.toEqual([]);
    await expect(client.consultChronoOracle({ question: 'Help?' })).resolves.toBeNull();
    await expect(client.listSaveRevisions()).resolves.toEqual([]);
    await expect(client.listBuildPresets()).resolves.toEqual([]);
    await expect(client.getPersonalJournal()).resolves.toEqual([]);

    unsub();
    client.dispose();
    expect(client.getConnectionStatus()).toBe('disconnected');
  });
});
