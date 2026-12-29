import type { BossId, ChapterId, ChronoPath, Grade, SaveSlotData } from './game';

export type LeaderboardMode = 'campaign' | 'boss_rush' | 'speedrun';

export interface LeaderboardSubmission {
  playerName: string;
  mode: LeaderboardMode;
  score: number;
  timeMs: number;
  grade: Grade;
  ending: string;
  chaptersCleared: number;
  relicsCount: number;
  chronoPath: ChronoPath;
}

export interface LeaderboardEntry extends LeaderboardSubmission {
  id: string;
  rank?: number;
  createdAt: string;
}

export interface LeaderboardResponse {
  ok: true;
  mode: LeaderboardMode;
  entries: LeaderboardEntry[];
  total: number;
}

export interface GlobalStats {
  ok: true;
  totalRuns: number;
  averageClearTimeMs: number;
  averageScore: number;
  endingDistribution: Record<string, number>;
  pathDistribution: Record<ChronoPath, number>;
  modeDistribution: Record<LeaderboardMode, number>;
  topScore: number;
  fastestClearMs: number | null;
  updatedAt: string;
}

export interface CloudSavePayload {
  code?: string;
  save: SaveSlotData;
  updatedAt?: string;
}

export interface CloudSaveResponse {
  ok: true;
  code: string;
  save: SaveSlotData;
  updatedAt: string;
}

export interface HealthResponse {
  ok: true;
  service: string;
  version: string;
  timestamp: string;
  agentsEnabled?: boolean;
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
  details?: string[];
}

// ============================================================================
// Cloudflare Agents SDK v2.0 Contracts (ChronoNexusAgent & PlayerChronicleAgent)
// ============================================================================

export type AgentConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'offline';

export type ChronoRiftModifierId =
  | 'ember_surge'
  | 'stasis_echo'
  | 'pendulum_haste'
  | 'eclipse_bounty'
  | 'verdigris_ward'
  | 'zero_hour_frenzy';

export interface ChronoRiftEvent {
  id: string;
  modifierId: ChronoRiftModifierId;
  title: string;
  subtitle: string;
  description: string;
  accentColor: string;
  chapterFocus: ChapterId;
  rewardBonusPct: number;
  startedAt: string;
  endsAt: string;
  completions: number;
}

export interface DailySunderingChallenge {
  dateKey: string;
  seed: number;
  title: string;
  subtitle: string;
  chapter: ChapterId;
  modifierId: ChronoRiftModifierId;
  modifierLabel: string;
  targetTimeMs: number;
  bonusShards: number;
  recommendedPath: ChronoPath;
}

export interface ActivePlayerPresence {
  id: string;
  playerName: string;
  chapter: ChapterId;
  mode: string;
  chronoPath: ChronoPath;
  updatedAt: string;
}

export interface ChronicleFeedItem {
  id: string;
  kind: 'run' | 'daily' | 'echo' | 'rift';
  playerName: string;
  summary: string;
  chronoPath: ChronoPath;
  score?: number;
  grade?: Grade;
  chapter?: ChapterId;
  createdAt: string;
}

export interface ChronoNexusState {
  version: number;
  onlineCount: number;
  activePlayers: ActivePlayerPresence[];
  activeRift: ChronoRiftEvent;
  dailySundering: DailySunderingChallenge;
  worldAlignment: Record<ChronoPath, number>;
  recentFeed: ChronicleFeedItem[];
  totalLiveRuns: number;
  topScore: number;
  fastestClearMs: number | null;
  updatedAt: string;
}

export interface PresenceInput {
  playerName: string;
  chapter: ChapterId;
  mode: string;
  chronoPath: ChronoPath;
}

export interface LiveRunResult {
  ok: true;
  entry: LeaderboardEntry;
  worldAlignment: Record<ChronoPath, number>;
  totalLiveRuns: number;
}

export interface DailyRunSubmission {
  playerName: string;
  dateKey?: string;
  score: number;
  timeMs: number;
  grade: Grade;
  chronoPath: ChronoPath;
  relicsCount: number;
}

export interface DailyLeaderboardEntry {
  id: string;
  rank: number;
  dateKey: string;
  playerName: string;
  score: number;
  timeMs: number;
  grade: Grade;
  chronoPath: ChronoPath;
  relicsCount: number;
  createdAt: string;
}

export interface DailyRunResult {
  ok: true;
  entry: DailyLeaderboardEntry;
  totalToday: number;
}

export interface DailyLeaderboardResponse {
  ok: true;
  dateKey: string;
  challenge: DailySunderingChallenge;
  entries: DailyLeaderboardEntry[];
  total: number;
}

export interface ChronoEchoInput {
  chapter: ChapterId;
  x: number;
  y: number;
  playerName: string;
  message: string;
  chronoPath: ChronoPath;
}

export interface ChronoEchoRecord {
  id: string;
  chapter: ChapterId;
  x: number;
  y: number;
  playerName: string;
  message: string;
  chronoPath: ChronoPath;
  createdAt: string;
}

export interface ChronoOracleContext {
  question?: string;
  chapter?: ChapterId;
  bossId?: BossId | null;
  chronoPath?: ChronoPath;
  equippedRelics?: string[];
  playerName?: string;
  mode?: string;
}

export interface ChronoOracleResponse {
  headline: string;
  advice: string;
  recommendedRelics: string[];
  tacticalSteps: string[];
  pathInsight: string;
  generatedAt: string;
}

export interface PlayerChronicleState {
  syncCode: string;
  playerName: string;
  currentChapter: ChapterId;
  chronoPath: ChronoPath;
  emberShards: number;
  chronoCores: number;
  bestScore: number;
  revisionCount: number;
  connectedDevices: number;
  lastSyncedAt: string | null;
}

export interface SaveRevisionSummary {
  id: string;
  note: string;
  playerName: string;
  currentChapter: ChapterId;
  chronoPath: ChronoPath;
  emberShards: number;
  bestScore: number;
  createdAt: string;
}

export interface SaveSyncResult {
  ok: true;
  revision: SaveRevisionSummary;
  save: SaveSlotData;
}

export interface LatestSaveResult {
  ok: true;
  save: SaveSlotData | null;
  updatedAt: string | null;
}

export type RestoreRevisionResult =
  | {
      ok: true;
      save: SaveSlotData;
      revision: SaveRevisionSummary;
    }
  | {
      ok: false;
      error: string;
    };

export interface BuildPresetInput {
  id?: string;
  name: string;
  chronoPath: ChronoPath;
  equippedRelics: string[];
  notes?: string;
}

export interface BuildPresetRecord {
  id: string;
  name: string;
  chronoPath: ChronoPath;
  equippedRelics: string[];
  notes: string;
  updatedAt: string;
}

export interface PersonalRunRecord {
  id: string;
  mode: LeaderboardMode;
  victory: boolean;
  score: number;
  timeMs: number;
  grade: Grade;
  ending: string;
  chronoPath: ChronoPath;
  chaptersCleared: number;
  bossesDefeated: number;
  maxCombo: number;
  perfectParries: number;
  completedAt: string;
}
