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

const SERVICE_NAME = 'emberclock';
const SERVICE_VERSION = '1.0.0';
const LEADERBOARD_DO_NAME = 'leaderboard-global';
const MAX_LEADERBOARD_BODY_BYTES = 16_384;
const MAX_SAVE_BODY_BYTES = 131_072;
const SYNC_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SYNC_CODE_LENGTH = 8;
const SYNC_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;

const VALID_MODES: ReadonlySet<LeaderboardMode> = new Set([
  'campaign',
  'boss_rush',
  'speedrun',
]);

const VALID_GRADES: ReadonlySet<Grade> = new Set(['S', 'A', 'B', 'C']);

const VALID_PATHS: ReadonlySet<ChronoPath> = new Set([
  'preserver',
  'breaker',
  'weaver',
]);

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
  const payload: ApiErrorResponse = details && details.length > 0
    ? { ok: false, error, details }
    : { ok: false, error };
  return jsonResponse(payload, status);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return typeof value === 'string' && VALID_MODES.has(value as LeaderboardMode);
}

function isGrade(value: unknown): value is Grade {
  return typeof value === 'string' && VALID_GRADES.has(value as Grade);
}

function isChronoPath(value: unknown): value is ChronoPath {
  return typeof value === 'string' && VALID_PATHS.has(value as ChronoPath);
}

function sanitizeText(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function generateSyncCode(): string {
  const bytes = new Uint8Array(SYNC_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < SYNC_CODE_LENGTH; i++) {
    code += SYNC_CODE_ALPHABET[bytes[i] % SYNC_CODE_ALPHABET.length];
  }
  return code;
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

function validateLeaderboardSubmission(
  input: unknown,
): { ok: true; value: LeaderboardSubmission } | { ok: false; details: string[] } {
  if (!isPlainObject(input)) {
    return { ok: false, details: ['Body must be a JSON object'] };
  }

  const details: string[] = [];

  const rawPlayerName = typeof input.playerName === 'string' ? sanitizeText(input.playerName, 24) : '';
  if (rawPlayerName.length < 1) {
    details.push('playerName must be a non-empty string (1-24 characters)');
  }

  if (!isLeaderboardMode(input.mode)) {
    details.push('mode must be one of: campaign, boss_rush, speedrun');
  }

  const score = input.score;
  if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 10_000_000) {
    details.push('score must be an integer between 0 and 10000000');
  }

  const timeMs = input.timeMs;
  if (typeof timeMs !== 'number' || !Number.isInteger(timeMs) || timeMs < 1_000 || timeMs > 86_400_000) {
    details.push('timeMs must be an integer between 1000 and 86400000');
  }

  if (!isGrade(input.grade)) {
    details.push('grade must be one of: S, A, B, C');
  }

  const ending = typeof input.ending === 'string' ? sanitizeText(input.ending, 64) : '';
  if (ending.length < 1) {
    details.push('ending must be a non-empty string (1-64 characters)');
  }

  const chaptersCleared = input.chaptersCleared;
  if (
    typeof chaptersCleared !== 'number' ||
    !Number.isInteger(chaptersCleared) ||
    chaptersCleared < 0 ||
    chaptersCleared > 5
  ) {
    details.push('chaptersCleared must be an integer between 0 and 5');
  }

  const relicsCount = input.relicsCount;
  if (
    typeof relicsCount !== 'number' ||
    !Number.isInteger(relicsCount) ||
    relicsCount < 0 ||
    relicsCount > 50
  ) {
    details.push('relicsCount must be an integer between 0 and 50');
  }

  if (!isChronoPath(input.chronoPath)) {
    details.push('chronoPath must be one of: preserver, breaker, weaver');
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      playerName: rawPlayerName,
      mode: input.mode as LeaderboardMode,
      score: score as number,
      timeMs: timeMs as number,
      grade: input.grade as Grade,
      ending,
      chaptersCleared: chaptersCleared as number,
      relicsCount: relicsCount as number,
      chronoPath: input.chronoPath as ChronoPath,
    },
  };
}

function isChapterId(value: unknown): value is SaveSlotData['currentChapter'] {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

function isBossId(value: unknown): value is SaveSlotData['defeatedBosses'][number] {
  return (
    value === 'vulkan' ||
    value === 'maren' ||
    value === 'vex' ||
    value === 'eclipse_engine' ||
    value === 'solis'
  );
}

function toSafeInt(value: unknown, fallback: number, min = 0, max = 1_000_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function toSafeRatio(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(value, 0), 1);
}

function toSafeStringArray(value: unknown, maxItems = 128, maxItemLen = 64): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (result.length >= maxItems) {
      break;
    }
    if (typeof item === 'string') {
      const cleaned = sanitizeText(item, maxItemLen);
      if (cleaned.length > 0) {
        result.push(cleaned);
      }
    }
  }
  return result;
}

function parseSaveSlotPayload(
  input: unknown,
): { ok: true; code?: string; save: SaveSlotData } | { ok: false; details: string[] } {
  if (!isPlainObject(input)) {
    return { ok: false, details: ['Body must be a JSON object'] };
  }

  const details: string[] = [];
  let normalizedCode: string | undefined;

  if (input.code !== undefined) {
    if (typeof input.code !== 'string') {
      details.push('code must be an 8-character sync code string');
    } else {
      const candidate = input.code.trim().toUpperCase();
      if (!SYNC_CODE_REGEX.test(candidate)) {
        details.push('code must match 8 uppercase alphanumeric characters (excluding I, O, 0, 1)');
      } else {
        normalizedCode = candidate;
      }
    }
  }

  const rawSave = input.save;
  if (!isPlainObject(rawSave)) {
    return { ok: false, details: [...details, 'save must be a valid SaveSlotData object'] };
  }

  if (typeof rawSave.version !== 'number' || !Number.isInteger(rawSave.version) || rawSave.version < 1) {
    details.push('save.version must be a positive integer');
  }

  const playerName =
    typeof rawSave.playerName === 'string' ? sanitizeText(rawSave.playerName, 24) : '';
  if (playerName.length < 1) {
    details.push('save.playerName must be a non-empty string');
  }

  if (!isChapterId(rawSave.currentChapter)) {
    details.push('save.currentChapter must be an integer between 1 and 5');
  }

  if (!isChronoPath(rawSave.chronoPath)) {
    details.push('save.chronoPath must be one of: preserver, breaker, weaver');
  }

  if (!isPlainObject(rawSave.upgrades)) {
    details.push('save.upgrades must be an object');
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  const rawUpgrades = rawSave.upgrades as Record<string, unknown>;
  const rawAffinity = isPlainObject(rawSave.pathAffinity) ? rawSave.pathAffinity : {};
  const rawSettings = isPlainObject(rawSave.settings) ? rawSave.settings : {};

  const unlockedChapters: SaveSlotData['unlockedChapters'] = Array.isArray(rawSave.unlockedChapters)
    ? rawSave.unlockedChapters.filter(isChapterId)
    : [1];
  if (unlockedChapters.length === 0) {
    unlockedChapters.push(1);
  }

  const completedChapters: SaveSlotData['completedChapters'] = Array.isArray(rawSave.completedChapters)
    ? rawSave.completedChapters.filter(isChapterId)
    : [];

  const defeatedBosses: SaveSlotData['defeatedBosses'] = Array.isArray(rawSave.defeatedBosses)
    ? rawSave.defeatedBosses.filter(isBossId)
    : [];

  const storyFlags: Record<string, boolean | string | number> = {};
  if (isPlainObject(rawSave.storyFlags)) {
    let flagCount = 0;
    for (const [key, val] of Object.entries(rawSave.storyFlags)) {
      if (flagCount >= 200) {
        break;
      }
      const cleanKey = sanitizeText(key, 64);
      if (!cleanKey) {
        continue;
      }
      if (typeof val === 'boolean' || (typeof val === 'number' && Number.isFinite(val))) {
        storyFlags[cleanKey] = val;
        flagCount++;
      } else if (typeof val === 'string') {
        storyFlags[cleanKey] = sanitizeText(val, 128);
        flagCount++;
      }
    }
  }

  const save: SaveSlotData = {
    version: rawSave.version as number,
    slotId: toSafeInt(rawSave.slotId, 0, 0, 10),
    playerName,
    updatedAt: typeof rawSave.updatedAt === 'string' ? rawSave.updatedAt : new Date().toISOString(),
    syncCode: normalizedCode,
    currentChapter: rawSave.currentChapter as SaveSlotData['currentChapter'],
    unlockedChapters,
    completedChapters,
    chronoPath: rawSave.chronoPath as ChronoPath,
    pathAffinity: {
      preserver: toSafeInt(rawAffinity.preserver, 0, 0, 1000),
      breaker: toSafeInt(rawAffinity.breaker, 0, 0, 1000),
      weaver: toSafeInt(rawAffinity.weaver, 0, 0, 1000),
    },
    emberShards: toSafeInt(rawSave.emberShards, 0, 0, 10_000_000),
    chronoCores: toSafeInt(rawSave.chronoCores, 0, 0, 10_000),
    upgrades: {
      blade: toSafeInt(rawUpgrades.blade, 0, 0, 10),
      astrolabe: toSafeInt(rawUpgrades.astrolabe, 0, 0, 10),
      plating: toSafeInt(rawUpgrades.plating, 0, 0, 10),
      echoCore: toSafeInt(rawUpgrades.echoCore, 0, 0, 10),
      stasisLens: toSafeInt(rawUpgrades.stasisLens, 0, 0, 10),
    },
    unlockedRelics: toSafeStringArray(rawSave.unlockedRelics, 64),
    equippedRelics: toSafeStringArray(rawSave.equippedRelics, 8),
    unlockedCodex: toSafeStringArray(rawSave.unlockedCodex, 128),
    defeatedBosses,
    unlockedAchievements: toSafeStringArray(rawSave.unlockedAchievements, 64),
    unlockedEndings: toSafeStringArray(rawSave.unlockedEndings, 16),
    visitedTimelineNodes: toSafeStringArray(rawSave.visitedTimelineNodes, 64),
    storyFlags,
    totalPlayTimeMs: toSafeInt(rawSave.totalPlayTimeMs, 0, 0, 1_000_000_000),
    bestScore: toSafeInt(rawSave.bestScore, 0, 0, 10_000_000),
    totalRuns: toSafeInt(rawSave.totalRuns, 0, 0, 100_000),
    settings: {
      masterVolume: toSafeRatio(rawSettings.masterVolume, 0.8),
      musicVolume: toSafeRatio(rawSettings.musicVolume, 0.65),
      sfxVolume: toSafeRatio(rawSettings.sfxVolume, 0.85),
      muted: typeof rawSettings.muted === 'boolean' ? rawSettings.muted : false,
      screenShake: typeof rawSettings.screenShake === 'boolean' ? rawSettings.screenShake : true,
      reducedMotion: typeof rawSettings.reducedMotion === 'boolean' ? rawSettings.reducedMotion : false,
      showDamageNumbers:
        typeof rawSettings.showDamageNumbers === 'boolean' ? rawSettings.showDamageNumbers : true,
      showFps: typeof rawSettings.showFps === 'boolean' ? rawSettings.showFps : false,
      highContrastTelegraphs:
        typeof rawSettings.highContrastTelegraphs === 'boolean'
          ? rawSettings.highContrastTelegraphs
          : false,
    },
  };

  return {
    ok: true,
    code: normalizedCode,
    save,
  };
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

    return {
      id,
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

    const parsedSave = JSON.parse(row.payload_json) as SaveSlotData;
    return {
      code: row.code,
      save: parsedSave,
      updatedAt: row.updated_at,
    };
  }
}

async function handleApiRequest(request: Request, env: Env): Promise<Response> {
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
      mode: entry.mode,
      score: entry.score,
      grade: entry.grade,
      chronoPath: entry.chronoPath,
    });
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
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env);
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
