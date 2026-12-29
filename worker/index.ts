import { getAgentByName, routeAgentRequest } from 'agents';
import { DurableObject } from 'cloudflare:workers';
import type {
  ApiErrorResponse,
  CloudSaveResponse,
  GlobalStats,
  HealthResponse,
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardSubmission,
} from '../src/types/api';
import type { ChronoPath, Grade, SaveSlotData } from '../src/types/game';
import { ChronoNexusAgent } from './agents/ChronoNexusAgent';
import { PlayerChronicleAgent } from './agents/PlayerChronicleAgent';
import {
  generateSyncCode,
  isChronoPath,
  isLeaderboardMode,
  isPlainObject,
  normalizeSaveSlotObject,
  parseSaveSlotPayload,
  SYNC_CODE_REGEX,
  validateLeaderboardSubmission,
} from './shared/validation';

export { ChronoNexusAgent, PlayerChronicleAgent };

const SERVICE_NAME = 'emberclock';
const SERVICE_VERSION = '2.0.0';
const LEADERBOARD_DO_NAME = 'leaderboard-global';
const CHRONO_NEXUS_INSTANCE = 'aethel-vane';
const MAX_LEADERBOARD_BODY_BYTES = 16_384;
const MAX_SAVE_BODY_BYTES = 131_072;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

interface LeaderboardRow {
  id: string;
  player_name: string;
  mode: string;
  score: number;
  time_ms: number;
  grade: string;
  ending: string;
  chapters_cleared: number;
  relics_count: number;
  chrono_path: string;
  created_at: string;
  [key: string]: SqlStorageValue;
}

interface CountRow {
  total: number;
  [key: string]: SqlStorageValue;
}

interface AggregateRow {
  total_runs: number;
  avg_time_ms: number | null;
  avg_score: number | null;
  top_score: number | null;
  fastest_clear_ms: number | null;
  [key: string]: SqlStorageValue;
}

interface GroupCountRow {
  bucket: string;
  count: number;
  [key: string]: SqlStorageValue;
}

interface CloudSaveRow {
  code: string;
  payload_json: string;
  updated_at: string;
  [key: string]: SqlStorageValue;
}

interface StoredCloudSaveRecord {
  code: string;
  save: SaveSlotData;
  updatedAt: string;
}

function logInfo(event: string, fields: Record<string, unknown> = {}): void {
  console.log(
    JSON.stringify({
      level: 'info',
      service: SERVICE_NAME,
      event,
      timestamp: new Date().toISOString(),
      ...fields,
    }),
  );
}

function logError(event: string, error: unknown, fields: Record<string, unknown> = {}): void {
  console.error(
    JSON.stringify({
      level: 'error',
      service: SERVICE_NAME,
      event,
      error: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString(),
      ...fields,
    }),
  );
}

function jsonResponse<T>(body: T, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(error: string, status: number, details?: string[]): Response {
  const payload: ApiErrorResponse =
    details && details.length > 0 ? { ok: false, error, details } : { ok: false, error };
  return jsonResponse(payload, status);
}

async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const parsedLen = Number(contentLengthHeader);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} byte limit` };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Request body is required' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} byte limit` };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const rawText = new TextDecoder().decode(merged);
  try {
    const parsed: unknown = JSON.parse(rawText);
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload' };
  }
}

export class EmberclockStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS leaderboard_runs (
          id TEXT PRIMARY KEY,
          player_name TEXT NOT NULL,
          mode TEXT NOT NULL,
          score INTEGER NOT NULL,
          time_ms INTEGER NOT NULL,
          grade TEXT NOT NULL,
          ending TEXT NOT NULL,
          chapters_cleared INTEGER NOT NULL,
          relics_count INTEGER NOT NULL,
          chrono_path TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_runs_mode_score
          ON leaderboard_runs (mode, score DESC, time_ms ASC);
        CREATE INDEX IF NOT EXISTS idx_runs_mode_time
          ON leaderboard_runs (mode, time_ms ASC, score DESC);
        CREATE TABLE IF NOT EXISTS cloud_saves (
          code TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    });
  }

  async submitLeaderboardRun(submission: LeaderboardSubmission): Promise<LeaderboardEntry> {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.ctx.storage.sql.exec(
      `INSERT INTO leaderboard_runs (
        id, player_name, mode, score, time_ms, grade, ending,
        chapters_cleared, relics_count, chrono_path, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      submission.playerName,
      submission.mode,
      submission.score,
      submission.timeMs,
      submission.grade,
      submission.ending,
      submission.chaptersCleared,
      submission.relicsCount,
      submission.chronoPath,
      createdAt,
    );

    const aheadRows =
      submission.mode === 'speedrun'
        ? this.ctx.storage.sql
            .exec<CountRow>(
              `SELECT COUNT(*) AS total
               FROM leaderboard_runs
               WHERE mode = ?
                 AND (
                   time_ms < ?
                   OR (time_ms = ? AND score > ?)
                   OR (time_ms = ? AND score = ? AND created_at < ?)
                 )`,
              submission.mode,
              submission.timeMs,
              submission.timeMs,
              submission.score,
              submission.timeMs,
              submission.score,
              createdAt,
            )
            .toArray()
        : this.ctx.storage.sql
            .exec<CountRow>(
              `SELECT COUNT(*) AS total
               FROM leaderboard_runs
               WHERE mode = ?
                 AND (
                   score > ?
                   OR (score = ? AND time_ms < ?)
                   OR (score = ? AND time_ms = ? AND created_at < ?)
                 )`,
              submission.mode,
              submission.score,
              submission.score,
              submission.timeMs,
              submission.score,
              submission.timeMs,
              createdAt,
            )
            .toArray();

    const rank = (aheadRows[0]?.total ?? 0) + 1;

    return {
      id,
      rank,
      ...submission,
      createdAt,
    };
  }

  async listLeaderboard(
    mode: LeaderboardMode,
    limit: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
    const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
    const orderClause =
      mode === 'speedrun'
        ? 'ORDER BY time_ms ASC, score DESC, created_at ASC'
        : 'ORDER BY score DESC, time_ms ASC, created_at ASC';

    const rows = this.ctx.storage.sql
      .exec<LeaderboardRow>(
        `SELECT id, player_name, mode, score, time_ms, grade, ending,
                chapters_cleared, relics_count, chrono_path, created_at
         FROM leaderboard_runs
         WHERE mode = ?
         ${orderClause}
         LIMIT ?`,
        mode,
        clampedLimit,
      )
      .toArray();

    const countRows = this.ctx.storage.sql
      .exec<CountRow>(
        'SELECT COUNT(*) AS total FROM leaderboard_runs WHERE mode = ?',
        mode,
      )
      .toArray();

    const total = countRows[0]?.total ?? 0;

    const entries: LeaderboardEntry[] = rows.map((row, index) => ({
      id: row.id,
      rank: index + 1,
      playerName: row.player_name,
      mode: row.mode as LeaderboardMode,
      score: row.score,
      timeMs: row.time_ms,
      grade: row.grade as Grade,
      ending: row.ending,
      chaptersCleared: row.chapters_cleared,
      relicsCount: row.relics_count,
      chronoPath: row.chrono_path as ChronoPath,
      createdAt: row.created_at,
    }));

    return { entries, total };
  }

  async getGlobalStats(): Promise<GlobalStats> {
    const aggRows = this.ctx.storage.sql
      .exec<AggregateRow>(
        `SELECT
          COUNT(*) AS total_runs,
          ROUND(AVG(time_ms)) AS avg_time_ms,
          ROUND(AVG(score)) AS avg_score,
          MAX(score) AS top_score,
          MIN(time_ms) AS fastest_clear_ms
        FROM leaderboard_runs`,
      )
      .toArray();

    const agg = aggRows[0];
    const totalRuns = agg?.total_runs ?? 0;

    const endingRows = this.ctx.storage.sql
      .exec<GroupCountRow>(
        'SELECT ending AS bucket, COUNT(*) AS count FROM leaderboard_runs GROUP BY ending',
      )
      .toArray();

    const endingDistribution: Record<string, number> = {};
    for (const row of endingRows) {
      endingDistribution[row.bucket] = row.count;
    }

    const pathRows = this.ctx.storage.sql
      .exec<GroupCountRow>(
        'SELECT chrono_path AS bucket, COUNT(*) AS count FROM leaderboard_runs GROUP BY chrono_path',
      )
      .toArray();

    const pathDistribution: Record<ChronoPath, number> = {
      preserver: 0,
      breaker: 0,
      weaver: 0,
    };
    for (const row of pathRows) {
      if (isChronoPath(row.bucket)) {
        pathDistribution[row.bucket] = row.count;
      }
    }

    const modeRows = this.ctx.storage.sql
      .exec<GroupCountRow>(
        'SELECT mode AS bucket, COUNT(*) AS count FROM leaderboard_runs GROUP BY mode',
      )
      .toArray();

    const modeDistribution: Record<LeaderboardMode, number> = {
      campaign: 0,
      boss_rush: 0,
      speedrun: 0,
    };
    for (const row of modeRows) {
      if (isLeaderboardMode(row.bucket)) {
        modeDistribution[row.bucket] = row.count;
      }
    }

    return {
      ok: true,
      totalRuns,
      averageClearTimeMs: totalRuns > 0 && agg?.avg_time_ms !== null ? Math.round(agg.avg_time_ms) : 0,
      averageScore: totalRuns > 0 && agg?.avg_score !== null ? Math.round(agg.avg_score) : 0,
      endingDistribution,
      pathDistribution,
      modeDistribution,
      topScore: totalRuns > 0 && agg?.top_score !== null ? agg.top_score : 0,
      fastestClearMs: totalRuns > 0 && agg?.fastest_clear_ms !== null ? agg.fastest_clear_ms : null,
      updatedAt: new Date().toISOString(),
    };
  }

  async putCloudSave(code: string, save: SaveSlotData): Promise<StoredCloudSaveRecord> {
    const updatedAt = new Date().toISOString();
    const saveWithMeta: SaveSlotData = {
      ...save,
      syncCode: code,
      updatedAt,
    };
    const payloadJson = JSON.stringify(saveWithMeta);

    this.ctx.storage.sql.exec(
      `INSERT INTO cloud_saves (code, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
      code,
      payloadJson,
      updatedAt,
    );

    return {
      code,
      save: saveWithMeta,
      updatedAt,
    };
  }

  async getCloudSave(code: string): Promise<StoredCloudSaveRecord | null> {
    const rows = this.ctx.storage.sql
      .exec<CloudSaveRow>(
        'SELECT code, payload_json, updated_at FROM cloud_saves WHERE code = ? LIMIT 1',
        code,
      )
      .toArray();

    const row = rows[0];
    if (!row) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(row.payload_json);
      if (!isPlainObject(parsed)) {
        return null;
      }
      const normalized = normalizeSaveSlotObject(parsed, row.code);
      if (!normalized.ok) {
        return null;
      }
      return {
        code: row.code,
        save: normalized.save,
        updatedAt: row.updated_at,
      };
    } catch {
      logError('cloud_save_corrupt_json', 'Failed to parse stored cloud_saves payload_json', {
        code: row.code,
      });
      return null;
    }
  }
}

async function notifyNexusOfRun(env: Env, entry: LeaderboardEntry): Promise<void> {
  if (!env.ChronoNexusAgent) {
    return;
  }
  try {
    const nexus = await getAgentByName(env.ChronoNexusAgent, CHRONO_NEXUS_INSTANCE);
    await nexus.ingestExternalRun(entry);
  } catch (error) {
    logError('nexus_ingest_failed', error, { runId: entry.id });
  }
}

async function handleAgentRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method.toUpperCase() === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const segments = url.pathname.split('/').filter((s) => s.length > 0);
  // Expect /agents/{agent-kebab}/{instance-name}[/...]
  if (segments.length < 3 || segments[0] !== 'agents') {
    return errorResponse('Invalid agent route.', 404);
  }

  const agentSlug = segments[1];
  let instanceName: string;
  try {
    instanceName = decodeURIComponent(segments[2]);
  } catch {
    return errorResponse('Invalid agent instance encoding.', 400);
  }

  if (agentSlug === 'chrono-nexus-agent') {
    if (instanceName !== CHRONO_NEXUS_INSTANCE) {
      return errorResponse(`Unknown ChronoNexusAgent instance: ${instanceName}`, 404);
    }
  } else if (agentSlug === 'player-chronicle-agent') {
    if (!SYNC_CODE_REGEX.test(instanceName)) {
      return errorResponse(
        'Invalid PlayerChronicleAgent sync code. Expected 8 uppercase characters (A-Z excluding I/O, 2-9).',
        400,
      );
    }
  } else {
    return errorResponse(`Unknown agent namespace: ${agentSlug}`, 404);
  }

  const response = await routeAgentRequest(request, env, { cors: true });
  if (!response) {
    return errorResponse('Agent endpoint not found.', 404);
  }
  return response;
}

async function handleApiRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  if (pathname === '/api/health' && method === 'GET') {
    const body: HealthResponse = {
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      timestamp: new Date().toISOString(),
      agentsEnabled: true,
    };
    return jsonResponse(body, 200);
  }

  if (pathname === '/api/leaderboard' && method === 'GET') {
    const modeParam = url.searchParams.get('mode') ?? 'campaign';
    if (!isLeaderboardMode(modeParam)) {
      return errorResponse('Invalid mode parameter. Expected campaign, boss_rush, or speedrun.', 400);
    }

    const rawLimit = url.searchParams.get('limit');
    let limit = 25;
    if (rawLimit !== null) {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        return errorResponse('Invalid limit parameter. Expected an integer between 1 and 100.', 400);
      }
      limit = parsedLimit;
    }

    const stub = env.EMBERCLOCK_STORE.getByName(LEADERBOARD_DO_NAME);
    const { entries, total } = await stub.listLeaderboard(modeParam, limit);
    const body: LeaderboardResponse = {
      ok: true,
      mode: modeParam,
      entries,
      total,
    };
    logInfo('leaderboard_fetched', { mode: modeParam, limit, returned: entries.length, total });
    return jsonResponse(body, 200);
  }

  if (pathname === '/api/leaderboard' && method === 'POST') {
    const parsed = await readBoundedJson(request, MAX_LEADERBOARD_BODY_BYTES);
    if (!parsed.ok) {
      return errorResponse(parsed.error, parsed.status);
    }

    const validated = validateLeaderboardSubmission(parsed.data);
    if (!validated.ok) {
      return errorResponse('Validation failed', 400, validated.details);
    }

    const stub = env.EMBERCLOCK_STORE.getByName(LEADERBOARD_DO_NAME);
    const entry = await stub.submitLeaderboardRun(validated.value);
    logInfo('leaderboard_submitted', {
      id: entry.id,
      rank: entry.rank,
      mode: entry.mode,
      score: entry.score,
      grade: entry.grade,
      chronoPath: entry.chronoPath,
    });

    if (ctx && typeof ctx.waitUntil === 'function' && env.ChronoNexusAgent) {
      ctx.waitUntil(notifyNexusOfRun(env, entry));
    }

    return jsonResponse({ ok: true, entry }, 201);
  }

  if (pathname === '/api/stats' && method === 'GET') {
    const stub = env.EMBERCLOCK_STORE.getByName(LEADERBOARD_DO_NAME);
    const stats = await stub.getGlobalStats();
    logInfo('stats_fetched', { totalRuns: stats.totalRuns });
    return jsonResponse(stats, 200);
  }

  if (pathname === '/api/save' && method === 'POST') {
    const parsed = await readBoundedJson(request, MAX_SAVE_BODY_BYTES);
    if (!parsed.ok) {
      return errorResponse(parsed.error, parsed.status);
    }

    const validated = parseSaveSlotPayload(parsed.data);
    if (!validated.ok) {
      return errorResponse('Validation failed', 400, validated.details);
    }

    const code = validated.code ?? generateSyncCode();
    const stub = env.EMBERCLOCK_STORE.getByName(`save:${code}`);
    const saved = await stub.putCloudSave(code, validated.save);
    const body: CloudSaveResponse = {
      ok: true,
      code: saved.code,
      save: saved.save,
      updatedAt: saved.updatedAt,
    };
    logInfo('cloud_save_stored', { code: saved.code, chapter: saved.save.currentChapter });
    return jsonResponse(body, validated.code ? 200 : 201);
  }

  if (pathname.startsWith('/api/save/') && method === 'GET') {
    let rawCode: string;
    try {
      rawCode = decodeURIComponent(pathname.slice('/api/save/'.length)).trim().toUpperCase();
    } catch {
      return errorResponse('Invalid sync code encoding.', 400);
    }
    if (!SYNC_CODE_REGEX.test(rawCode)) {
      return errorResponse('Invalid sync code format. Expected 8 uppercase characters.', 400);
    }

    const stub = env.EMBERCLOCK_STORE.getByName(`save:${rawCode}`);
    const record = await stub.getCloudSave(rawCode);
    if (!record) {
      return errorResponse('Cloud save not found for that sync code.', 404);
    }

    const body: CloudSaveResponse = {
      ok: true,
      code: record.code,
      save: record.save,
      updatedAt: record.updatedAt,
    };
    logInfo('cloud_save_fetched', { code: record.code });
    return jsonResponse(body, 200);
  }

  return errorResponse(`Route not found: ${method} ${pathname}`, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/agents/')) {
      try {
        return await handleAgentRequest(request, env);
      } catch (error) {
        logError('agent_unhandled_error', error, {
          method: request.method,
          path: url.pathname,
        });
        return errorResponse('Internal agent routing error', 500);
      }
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, ctx);
      } catch (error) {
        logError('api_unhandled_error', error, {
          method: request.method,
          path: url.pathname,
        });
        return errorResponse('Internal server error', 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
