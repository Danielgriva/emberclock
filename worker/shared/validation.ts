import type { LeaderboardMode, LeaderboardSubmission } from '../../src/types/api';
import type {
  BossId,
  ChapterId,
  ChronoPath,
  Grade,
  SaveSlotData,
  TouchControlsMode,
} from '../../src/types/game';

export const SYNC_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SYNC_CODE_LENGTH = 8;
export const SYNC_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;

export const VALID_MODES: ReadonlySet<LeaderboardMode> = new Set([
  'campaign',
  'boss_rush',
  'speedrun',
]);

export const VALID_GRADES: ReadonlySet<Grade> = new Set(['S', 'A', 'B', 'C']);

export const VALID_PATHS: ReadonlySet<ChronoPath> = new Set([
  'preserver',
  'breaker',
  'weaver',
]);

export const VALID_ENDINGS: ReadonlySet<string> = new Set([
  'ending_preserver',
  'ending_breaker',
  'ending_weaver',
  'boss_rush',
  'boss_rush_clear',
  'Boss Rush Victory',
  'daily_sundering',
]);

export function isValidEnding(value: unknown): value is string {
  return typeof value === 'string' && VALID_ENDINGS.has(value.trim());
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return typeof value === 'string' && VALID_MODES.has(value as LeaderboardMode);
}

export function isGrade(value: unknown): value is Grade {
  return typeof value === 'string' && VALID_GRADES.has(value as Grade);
}

export function isChronoPath(value: unknown): value is ChronoPath {
  return typeof value === 'string' && VALID_PATHS.has(value as ChronoPath);
}

export function isChapterId(value: unknown): value is ChapterId {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function isBossId(value: unknown): value is BossId {
  return (
    value === 'vulkan' ||
    value === 'maren' ||
    value === 'vex' ||
    value === 'eclipse_engine' ||
    value === 'solis'
  );
}

export function isTouchControlsMode(value: unknown): value is TouchControlsMode {
  return value === 'auto' || value === 'on' || value === 'off';
}

export function sanitizeText(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function generateSyncCode(): string {
  const bytes = new Uint8Array(SYNC_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < SYNC_CODE_LENGTH; i++) {
    code += SYNC_CODE_ALPHABET[bytes[i] % SYNC_CODE_ALPHABET.length];
  }
  return code;
}

export function toSafeInt(value: unknown, fallback: number, min = 0, max = 1_000_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}

export function toSafeRatio(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(value, 0), 1);
}

export function toSafeStringArray(value: unknown, maxItems = 128, maxItemLen = 64): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (result.length >= maxItems) {
      break;
    }
    if (typeof item === 'string') {
      const cleaned = sanitizeText(item, maxItemLen);
      if (cleaned.length > 0 && !seen.has(cleaned)) {
        seen.add(cleaned);
        result.push(cleaned);
      }
    }
  }
  return result;
}

export function validateLeaderboardSubmission(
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
  if (!isValidEnding(ending)) {
    details.push(
      'ending must be one of: ending_preserver, ending_breaker, ending_weaver, boss_rush, boss_rush_clear, daily_sundering',
    );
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

export function normalizeSaveSlotObject(
  rawSave: Record<string, unknown>,
  normalizedCode?: string,
): { ok: true; save: SaveSlotData } | { ok: false; details: string[] } {
  const details: string[] = [];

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

  const unlockedChaptersRaw: ChapterId[] = Array.isArray(rawSave.unlockedChapters)
    ? rawSave.unlockedChapters.filter(isChapterId)
    : [1];
  const unlockedChapters = Array.from(new Set(unlockedChaptersRaw)).sort((a, b) => a - b) as ChapterId[];
  if (unlockedChapters.length === 0) {
    unlockedChapters.push(1);
  }

  const completedChaptersRaw: ChapterId[] = Array.isArray(rawSave.completedChapters)
    ? rawSave.completedChapters.filter(isChapterId)
    : [];
  const completedChapters = Array.from(new Set(completedChaptersRaw)).sort(
    (a, b) => a - b,
  ) as ChapterId[];

  const defeatedBossesRaw: BossId[] = Array.isArray(rawSave.defeatedBosses)
    ? rawSave.defeatedBosses.filter(isBossId)
    : [];
  const defeatedBosses = Array.from(new Set(defeatedBossesRaw));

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
    currentChapter: rawSave.currentChapter as ChapterId,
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
      touchControlsMode: isTouchControlsMode(rawSettings.touchControlsMode)
        ? rawSettings.touchControlsMode
        : 'auto',
      hapticsEnabled:
        typeof rawSettings.hapticsEnabled === 'boolean' ? rawSettings.hapticsEnabled : true,
    },
  };

  return { ok: true, save };
}

export function parseSaveSlotPayload(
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

  const normalized = normalizeSaveSlotObject(rawSave, normalizedCode);
  if (!normalized.ok) {
    return { ok: false, details: [...details, ...normalized.details] };
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return {
    ok: true,
    code: normalizedCode,
    save: normalized.save,
  };
}
