import type { ChronoPath, Grade, SaveSlotData } from './game';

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
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
  details?: string[];
}
