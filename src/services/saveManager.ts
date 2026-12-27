import type { CloudSaveResponse, LeaderboardEntry } from '../types/api';
import type {
  BossId,
  ChapterId,
  ChronoPath,
  GameSettings,
  Grade,
  SaveSlotData,
  UpgradeLevels,
} from '../types/game';
import {
  downloadCloudSave,
  uploadCloudSave,
  type ApiClientOptions,
  type ApiResult,
} from './apiClient';

export const SAVE_VERSION = 1;

export type SaveSlotKey = 'autosave' | 'slot_1' | 'slot_2' | 'slot_3';
export type SaveSlotIdentifier = SaveSlotKey | 0 | 1 | 2 | 3;

export const ALL_SAVE_SLOT_KEYS: readonly SaveSlotKey[] = [
  'autosave',
  'slot_1',
  'slot_2',
  'slot_3',
] as const;

const STORAGE_PREFIX = 'emberclock_v1_';
const SETTINGS_KEY = `${STORAGE_PREFIX}settings`;
const GLOBAL_PROFILE_KEY = `${STORAGE_PREFIX}global_profile`;

export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = {
  masterVolume: 0.8,
  musicVolume: 0.65,
  sfxVolume: 0.85,
  muted: false,
  screenShake: true,
  reducedMotion: false,
  showDamageNumbers: true,
  showFps: false,
  highContrastTelegraphs: false,
  touchControlsMode: 'auto',
  hapticsEnabled: true,
};

export interface ChapterRecord {
  chapter: ChapterId;
  bestGrade: Grade;
  bestTimeMs: number;
  bestScore: number;
  clears: number;
  updatedAt: string;
}

export interface GlobalProfileData {
  version: number;
  settings: GameSettings;
  unlockedAchievements: string[];
  discoveredBestiary: string[];
  unlockedEndings: string[];
  bestChapterRecords: Partial<Record<ChapterId, ChapterRecord>>;
  localLeaderboardCache: LeaderboardEntry[];
  updatedAt: string;
}

export interface SaveSlotSummary {
  slotKey: SaveSlotKey;
  slotId: number;
  exists: boolean;
  playerName: string;
  currentChapter: ChapterId;
  completedChaptersCount: number;
  chronoPath: ChronoPath;
  emberShards: number;
  chronoCores: number;
  relicsCount: number;
  bestScore: number;
  totalPlayTimeMs: number;
  updatedAt: string | null;
  syncCode?: string;
}

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryStorageMap = new Map<string, string>();

const memoryStorage: KeyValueStorage = {
  getItem(key: string): string | null {
    return memoryStorageMap.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    memoryStorageMap.set(key, value);
  },
  removeItem(key: string): void {
    memoryStorageMap.delete(key);
  },
};

function getStorage(): KeyValueStorage {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const probeKey = `${STORAGE_PREFIX}__probe__`;
      globalThis.localStorage.setItem(probeKey, '1');
      globalThis.localStorage.removeItem(probeKey);
      return globalThis.localStorage;
    }
  } catch {
    // Fallback to in-memory storage in restricted/SSR/Node environments
  }
  return memoryStorage;
}

export function resetMemoryStorage(): void {
  memoryStorageMap.clear();
}

export function normalizeSlotKey(slot: SaveSlotIdentifier): SaveSlotKey {
  if (slot === 0 || slot === 'autosave') return 'autosave';
  if (slot === 1 || slot === 'slot_1') return 'slot_1';
  if (slot === 2 || slot === 'slot_2') return 'slot_2';
  return 'slot_3';
}

export function slotKeyToId(slot: SaveSlotIdentifier): number {
  const key = normalizeSlotKey(slot);
  if (key === 'autosave') return 0;
  if (key === 'slot_1') return 1;
  if (key === 'slot_2') return 2;
  return 3;
}

function storageKeyForSlot(slot: SaveSlotIdentifier): string {
  return `${STORAGE_PREFIX}${normalizeSlotKey(slot)}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChapterId(value: unknown): value is ChapterId {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

function isChronoPath(value: unknown): value is ChronoPath {
  return value === 'preserver' || value === 'breaker' || value === 'weaver';
}

function isBossId(value: unknown): value is BossId {
  return (
    value === 'vulkan' ||
    value === 'maren' ||
    value === 'vex' ||
    value === 'eclipse_engine' ||
    value === 'solis'
  );
}

function isGrade(value: unknown): value is Grade {
  return value === 'S' || value === 'A' || value === 'B' || value === 'C';
}

function gradeRank(grade: Grade): number {
  if (grade === 'S') return 4;
  if (grade === 'A') return 3;
  if (grade === 'B') return 2;
  return 1;
}

function clampRatio(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, 0), 1);
}

function nonNegInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.trunc(value));
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function isTouchControlsMode(value: unknown): value is NonNullable<GameSettings['touchControlsMode']> {
  return value === 'auto' || value === 'on' || value === 'off';
}

function normalizeSettings(raw: unknown): GameSettings {
  const obj = isPlainObject(raw) ? raw : {};
  return {
    masterVolume: clampRatio(obj.masterVolume, DEFAULT_GAME_SETTINGS.masterVolume),
    musicVolume: clampRatio(obj.musicVolume, DEFAULT_GAME_SETTINGS.musicVolume),
    sfxVolume: clampRatio(obj.sfxVolume, DEFAULT_GAME_SETTINGS.sfxVolume),
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_GAME_SETTINGS.muted,
    screenShake:
      typeof obj.screenShake === 'boolean' ? obj.screenShake : DEFAULT_GAME_SETTINGS.screenShake,
    reducedMotion:
      typeof obj.reducedMotion === 'boolean'
        ? obj.reducedMotion
        : DEFAULT_GAME_SETTINGS.reducedMotion,
    showDamageNumbers:
      typeof obj.showDamageNumbers === 'boolean'
        ? obj.showDamageNumbers
        : DEFAULT_GAME_SETTINGS.showDamageNumbers,
    showFps: typeof obj.showFps === 'boolean' ? obj.showFps : DEFAULT_GAME_SETTINGS.showFps,
    highContrastTelegraphs:
      typeof obj.highContrastTelegraphs === 'boolean'
        ? obj.highContrastTelegraphs
        : DEFAULT_GAME_SETTINGS.highContrastTelegraphs,
    touchControlsMode: isTouchControlsMode(obj.touchControlsMode)
      ? obj.touchControlsMode
      : (DEFAULT_GAME_SETTINGS.touchControlsMode ?? 'auto'),
    hapticsEnabled:
      typeof obj.hapticsEnabled === 'boolean'
        ? obj.hapticsEnabled
        : (DEFAULT_GAME_SETTINGS.hapticsEnabled ?? true),
  };
}

function normalizeUpgrades(raw: unknown): UpgradeLevels {
  const obj = isPlainObject(raw) ? raw : {};
  return {
    blade: Math.min(nonNegInt(obj.blade, 0), 10),
    astrolabe: Math.min(nonNegInt(obj.astrolabe, 0), 10),
    plating: Math.min(nonNegInt(obj.plating, 0), 10),
    echoCore: Math.min(nonNegInt(obj.echoCore, 0), 10),
    stasisLens: Math.min(nonNegInt(obj.stasisLens, 0), 10),
  };
}

function createFreshGlobalProfile(): GlobalProfileData {
  return {
    version: SAVE_VERSION,
    settings: { ...DEFAULT_GAME_SETTINGS },
    unlockedAchievements: [],
    discoveredBestiary: [],
    unlockedEndings: [],
    bestChapterRecords: {},
    localLeaderboardCache: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createFreshSaveSlot(
  slotId: SaveSlotIdentifier,
  playerName = 'Kaelen',
  settings?: Partial<GameSettings>,
): SaveSlotData {
  const numericId = slotKeyToId(slotId);
  const baseSettings = loadSettings();
  const cleanName = playerName.trim().slice(0, 24) || 'Kaelen';

  return {
    version: SAVE_VERSION,
    slotId: numericId,
    playerName: cleanName,
    updatedAt: new Date().toISOString(),
    currentChapter: 1,
    unlockedChapters: [1],
    completedChapters: [],
    chronoPath: 'weaver',
    pathAffinity: {
      preserver: 0,
      breaker: 0,
      weaver: 0,
    },
    emberShards: 0,
    chronoCores: 0,
    upgrades: {
      blade: 0,
      astrolabe: 0,
      plating: 0,
      echoCore: 0,
      stasisLens: 0,
    },
    unlockedRelics: [],
    equippedRelics: [],
    unlockedCodex: [],
    defeatedBosses: [],
    unlockedAchievements: [],
    unlockedEndings: [],
    visitedTimelineNodes: ['node_dying_sun', 'node_great_sundial'],
    storyFlags: {},
    totalPlayTimeMs: 0,
    bestScore: 0,
    totalRuns: 0,
    settings: {
      ...baseSettings,
      ...(settings ?? {}),
    },
  };
}

function normalizeSaveSlot(raw: unknown, slotId: SaveSlotIdentifier): SaveSlotData | null {
  if (!isPlainObject(raw)) {
    return null;
  }

  const numericId = slotKeyToId(slotId);
  const rawAffinity = isPlainObject(raw.pathAffinity) ? raw.pathAffinity : {};

  const unlockedChapters = Array.isArray(raw.unlockedChapters)
    ? raw.unlockedChapters.filter(isChapterId)
    : ([1] as ChapterId[]);
  if (unlockedChapters.length === 0) {
    unlockedChapters.push(1);
  }

  const completedChapters = Array.isArray(raw.completedChapters)
    ? raw.completedChapters.filter(isChapterId)
    : [];

  const defeatedBosses = Array.isArray(raw.defeatedBosses)
    ? raw.defeatedBosses.filter(isBossId)
    : [];

  const storyFlags: Record<string, boolean | string | number> = {};
  if (isPlainObject(raw.storyFlags)) {
    for (const [key, val] of Object.entries(raw.storyFlags)) {
      if (
        typeof val === 'boolean' ||
        typeof val === 'string' ||
        (typeof val === 'number' && Number.isFinite(val))
      ) {
        storyFlags[key] = val;
      }
    }
  }

  const playerName =
    typeof raw.playerName === 'string' && raw.playerName.trim().length > 0
      ? raw.playerName.trim().slice(0, 24)
      : 'Kaelen';

  return {
    version: nonNegInt(raw.version, SAVE_VERSION) || SAVE_VERSION,
    slotId: numericId,
    playerName,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    syncCode: typeof raw.syncCode === 'string' ? raw.syncCode.trim().toUpperCase() : undefined,
    currentChapter: isChapterId(raw.currentChapter) ? raw.currentChapter : 1,
    unlockedChapters: Array.from(new Set(unlockedChapters)).sort((a, b) => a - b) as ChapterId[],
    completedChapters: Array.from(new Set(completedChapters)).sort((a, b) => a - b) as ChapterId[],
    chronoPath: isChronoPath(raw.chronoPath) ? raw.chronoPath : 'weaver',
    pathAffinity: {
      preserver: nonNegInt(rawAffinity.preserver, 0),
      breaker: nonNegInt(rawAffinity.breaker, 0),
      weaver: nonNegInt(rawAffinity.weaver, 0),
    },
    emberShards: nonNegInt(raw.emberShards, 0),
    chronoCores: nonNegInt(raw.chronoCores, 0),
    upgrades: normalizeUpgrades(raw.upgrades),
    unlockedRelics: uniqueStrings(raw.unlockedRelics),
    equippedRelics: uniqueStrings(raw.equippedRelics),
    unlockedCodex: uniqueStrings(raw.unlockedCodex),
    defeatedBosses: Array.from(new Set(defeatedBosses)),
    unlockedAchievements: uniqueStrings(raw.unlockedAchievements),
    unlockedEndings: uniqueStrings(raw.unlockedEndings),
    visitedTimelineNodes: uniqueStrings(raw.visitedTimelineNodes),
    storyFlags,
    totalPlayTimeMs: nonNegInt(raw.totalPlayTimeMs, 0),
    bestScore: nonNegInt(raw.bestScore, 0),
    totalRuns: nonNegInt(raw.totalRuns, 0),
    settings: normalizeSettings(raw.settings),
  };
}

export function loadSettings(): GameSettings {
  const storage = getStorage();
  const raw = storage.getItem(SETTINGS_KEY);
  if (!raw) {
    return { ...DEFAULT_GAME_SETTINGS };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeSettings(parsed);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveSettings(partial: Partial<GameSettings>): GameSettings {
  const merged = normalizeSettings({
    ...loadSettings(),
    ...partial,
  });
  try {
    getStorage().setItem(SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors gracefully
  }

  const profile = loadGlobalProfile();
  profile.settings = merged;
  saveGlobalProfile(profile);
  return merged;
}

export function loadGlobalProfile(): GlobalProfileData {
  const storage = getStorage();
  const raw = storage.getItem(GLOBAL_PROFILE_KEY);
  if (!raw) {
    const fresh = createFreshGlobalProfile();
    fresh.settings = loadSettings();
    return fresh;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return createFreshGlobalProfile();
    }

    const bestChapterRecords: Partial<Record<ChapterId, ChapterRecord>> = {};
    if (isPlainObject(parsed.bestChapterRecords)) {
      for (const key of Object.keys(parsed.bestChapterRecords)) {
        const chapterNum = Number(key);
        const rec = parsed.bestChapterRecords[key];
        if (isChapterId(chapterNum) && isPlainObject(rec)) {
          bestChapterRecords[chapterNum] = {
            chapter: chapterNum,
            bestGrade: isGrade(rec.bestGrade) ? rec.bestGrade : 'C',
            bestTimeMs: nonNegInt(rec.bestTimeMs, 0),
            bestScore: nonNegInt(rec.bestScore, 0),
            clears: nonNegInt(rec.clears, 1),
            updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
          };
        }
      }
    }

    const localLeaderboardCache = Array.isArray(parsed.localLeaderboardCache)
      ? (parsed.localLeaderboardCache as LeaderboardEntry[]).slice(0, 50)
      : [];

    return {
      version: nonNegInt(parsed.version, SAVE_VERSION) || SAVE_VERSION,
      settings: normalizeSettings(parsed.settings),
      unlockedAchievements: uniqueStrings(parsed.unlockedAchievements),
      discoveredBestiary: uniqueStrings(parsed.discoveredBestiary),
      unlockedEndings: uniqueStrings(parsed.unlockedEndings),
      bestChapterRecords,
      localLeaderboardCache,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createFreshGlobalProfile();
  }
}

export function saveGlobalProfile(profile: GlobalProfileData): GlobalProfileData {
  const updated: GlobalProfileData = {
    ...profile,
    version: SAVE_VERSION,
    updatedAt: new Date().toISOString(),
  };
  try {
    getStorage().setItem(GLOBAL_PROFILE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return updated;
}

export function recordGlobalAchievement(achievementId: string): string[] {
  const profile = loadGlobalProfile();
  if (!profile.unlockedAchievements.includes(achievementId)) {
    profile.unlockedAchievements = [...profile.unlockedAchievements, achievementId];
    saveGlobalProfile(profile);
  }
  return profile.unlockedAchievements;
}

export function recordBestiaryDiscovery(enemyId: string): string[] {
  const profile = loadGlobalProfile();
  if (!profile.discoveredBestiary.includes(enemyId)) {
    profile.discoveredBestiary = [...profile.discoveredBestiary, enemyId];
    saveGlobalProfile(profile);
  }
  return profile.discoveredBestiary;
}

export function recordUnlockedEnding(endingId: string): string[] {
  const profile = loadGlobalProfile();
  if (!profile.unlockedEndings.includes(endingId)) {
    profile.unlockedEndings = [...profile.unlockedEndings, endingId];
    saveGlobalProfile(profile);
  }
  return profile.unlockedEndings;
}

export function recordChapterClear(
  chapter: ChapterId,
  grade: Grade,
  timeMs: number,
  score: number,
): ChapterRecord {
  const profile = loadGlobalProfile();
  const existing = profile.bestChapterRecords[chapter];
  const now = new Date().toISOString();

  const updated: ChapterRecord = existing
    ? {
        chapter,
        bestGrade: gradeRank(grade) > gradeRank(existing.bestGrade) ? grade : existing.bestGrade,
        bestTimeMs:
          existing.bestTimeMs > 0 ? Math.min(existing.bestTimeMs, Math.max(1, Math.trunc(timeMs))) : Math.max(1, Math.trunc(timeMs)),
        bestScore: Math.max(existing.bestScore, Math.max(0, Math.trunc(score))),
        clears: existing.clears + 1,
        updatedAt: now,
      }
    : {
        chapter,
        bestGrade: grade,
        bestTimeMs: Math.max(1, Math.trunc(timeMs)),
        bestScore: Math.max(0, Math.trunc(score)),
        clears: 1,
        updatedAt: now,
      };

  profile.bestChapterRecords[chapter] = updated;
  saveGlobalProfile(profile);
  return updated;
}

export function cacheLocalLeaderboardEntry(entry: LeaderboardEntry): LeaderboardEntry[] {
  const profile = loadGlobalProfile();
  const merged = [entry, ...profile.localLeaderboardCache.filter((e) => e.id !== entry.id)].slice(
    0,
    50,
  );
  profile.localLeaderboardCache = merged;
  saveGlobalProfile(profile);
  return merged;
}

export function loadSlot(slotId: SaveSlotIdentifier): SaveSlotData | null {
  const raw = getStorage().getItem(storageKeyForSlot(slotId));
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeSaveSlot(parsed, slotId);
  } catch {
    return null;
  }
}

export function saveSlot(
  data: SaveSlotData,
  targetSlot?: SaveSlotIdentifier,
): SaveSlotData {
  const slotIdentifier: SaveSlotIdentifier =
    targetSlot !== undefined
      ? targetSlot
      : data.slotId === 0 || data.slotId === 1 || data.slotId === 2 || data.slotId === 3
        ? data.slotId
        : 'autosave';

  const normalized = normalizeSaveSlot(
    {
      ...data,
      slotId: slotKeyToId(slotIdentifier),
      updatedAt: new Date().toISOString(),
    },
    slotIdentifier,
  );

  const finalSave = normalized ?? createFreshSaveSlot(slotIdentifier, data.playerName);

  try {
    getStorage().setItem(storageKeyForSlot(slotIdentifier), JSON.stringify(finalSave));
  } catch {
    // Ignore quota errors gracefully
  }

  // Merge persistent meta unlocks into global profile
  const profile = loadGlobalProfile();
  let profileDirty = false;
  for (const ach of finalSave.unlockedAchievements) {
    if (!profile.unlockedAchievements.includes(ach)) {
      profile.unlockedAchievements.push(ach);
      profileDirty = true;
    }
  }
  for (const ending of finalSave.unlockedEndings) {
    if (!profile.unlockedEndings.includes(ending)) {
      profile.unlockedEndings.push(ending);
      profileDirty = true;
    }
  }
  if (profileDirty) {
    saveGlobalProfile(profile);
  }

  return finalSave;
}

export function saveAutosave(data: SaveSlotData): SaveSlotData {
  return saveSlot(data, 'autosave');
}

export function deleteSlot(slotId: SaveSlotIdentifier): boolean {
  const key = storageKeyForSlot(slotId);
  const storage = getStorage();
  const existed = storage.getItem(key) !== null;
  storage.removeItem(key);
  return existed;
}

export function listAllSlots(): SaveSlotSummary[] {
  return ALL_SAVE_SLOT_KEYS.map((slotKey) => {
    const slotId = slotKeyToId(slotKey);
    const data = loadSlot(slotKey);
    if (!data) {
      return {
        slotKey,
        slotId,
        exists: false,
        playerName: '',
        currentChapter: 1,
        completedChaptersCount: 0,
        chronoPath: 'weaver',
        emberShards: 0,
        chronoCores: 0,
        relicsCount: 0,
        bestScore: 0,
        totalPlayTimeMs: 0,
        updatedAt: null,
      };
    }

    return {
      slotKey,
      slotId,
      exists: true,
      playerName: data.playerName,
      currentChapter: data.currentChapter,
      completedChaptersCount: data.completedChapters.length,
      chronoPath: data.chronoPath,
      emberShards: data.emberShards,
      chronoCores: data.chronoCores,
      relicsCount: data.unlockedRelics.length,
      bestScore: data.bestScore,
      totalPlayTimeMs: data.totalPlayTimeMs,
      updatedAt: data.updatedAt,
      syncCode: data.syncCode,
    };
  });
}

export async function exportSaveToCloud(
  data: SaveSlotData,
  existingCode?: string,
  options?: ApiClientOptions,
): Promise<ApiResult<CloudSaveResponse>> {
  const codeToUse = existingCode ?? data.syncCode;
  const result = await uploadCloudSave(data, codeToUse, options);
  if (result.ok) {
    saveSlot(
      {
        ...result.data.save,
        syncCode: result.data.code,
        updatedAt: result.data.updatedAt,
      },
      data.slotId === 0 || data.slotId === 1 || data.slotId === 2 || data.slotId === 3
        ? data.slotId
        : 'autosave',
    );
  }
  return result;
}

export async function importSaveFromCloud(
  code: string,
  targetSlot?: SaveSlotIdentifier,
  options?: ApiClientOptions,
): Promise<ApiResult<CloudSaveResponse>> {
  const result = await downloadCloudSave(code, options);
  if (!result.ok) {
    return result;
  }

  const slotForHydration: SaveSlotIdentifier = targetSlot ?? 'autosave';
  const normalized = normalizeSaveSlot(
    {
      ...result.data.save,
      syncCode: result.data.code,
      updatedAt: result.data.updatedAt,
    },
    slotForHydration,
  );

  if (!normalized) {
    return {
      ok: false,
      error: 'Downloaded cloud save was malformed.',
      status: 500,
    };
  }

  const saved = targetSlot !== undefined ? saveSlot(normalized, targetSlot) : normalized;
  return {
    ok: true,
    status: result.status,
    data: {
      ok: true,
      code: result.data.code,
      save: saved,
      updatedAt: result.data.updatedAt,
    },
  };
}

export const saveManager = {
  SAVE_VERSION,
  DEFAULT_GAME_SETTINGS,
  ALL_SAVE_SLOT_KEYS,
  normalizeSlotKey,
  slotKeyToId,
  createFreshSaveSlot,
  loadSlot,
  saveSlot,
  saveAutosave,
  deleteSlot,
  listAllSlots,
  loadSettings,
  saveSettings,
  loadGlobalProfile,
  saveGlobalProfile,
  recordGlobalAchievement,
  recordBestiaryDiscovery,
  recordUnlockedEnding,
  recordChapterClear,
  cacheLocalLeaderboardEntry,
  exportSaveToCloud,
  importSaveFromCloud,
  resetMemoryStorage,
};
