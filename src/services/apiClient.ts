import type {
  ApiErrorResponse,
  CloudSavePayload,
  CloudSaveResponse,
  GlobalStats,
  HealthResponse,
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardSubmission,
} from '../types/api';
import type { SaveSlotData } from '../types/game';

const DEFAULT_TIMEOUT_MS = 5_000;
const SYNC_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;

export type ApiResult<T> =
  | {
      ok: true;
      data: T;
      status: number;
    }
  | {
      ok: false;
      error: string;
      status: number;
      offline?: boolean;
      details?: string[];
    };

export interface ApiClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface LeaderboardSubmitResponse {
  ok: true;
  entry: LeaderboardEntry;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseErrorPayload(body: unknown, fallbackMessage: string): { error: string; details?: string[] } {
  if (isPlainObject(body)) {
    const candidate = body as Partial<ApiErrorResponse>;
    const error = typeof candidate.error === 'string' && candidate.error.trim().length > 0
      ? candidate.error
      : fallbackMessage;
    const details = Array.isArray(candidate.details)
      ? candidate.details.filter((item): item is string => typeof item === 'string')
      : undefined;
    return details && details.length > 0 ? { error, details } : { error };
  }
  return { error: fallbackMessage };
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  options: ApiClientOptions = {},
): Promise<ApiResult<T>> {
  const fetchFn = options.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  if (!fetchFn) {
    return {
      ok: false,
      error: 'Network client unavailable in this environment.',
      status: 0,
      offline: true,
    };
  }

  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }

    const response = await fetchFn(`${baseUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    let parsedBody: unknown = null;
    if (contentType.includes('application/json')) {
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }
    } else {
      try {
        const text = await response.text();
        if (text.trim().length > 0) {
          parsedBody = JSON.parse(text);
        }
      } catch {
        parsedBody = null;
      }
    }

    if (!response.ok) {
      const parsedErr = parseErrorPayload(
        parsedBody,
        `Request failed with HTTP ${response.status}`,
      );
      return {
        ok: false,
        error: parsedErr.error,
        details: parsedErr.details,
        status: response.status,
      };
    }

    if (parsedBody === null) {
      return {
        ok: false,
        error: 'Empty or non-JSON response from server.',
        status: response.status,
      };
    }

    return {
      ok: true,
      data: parsedBody as T,
      status: response.status,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? `Request timed out after ${timeoutMs}ms.`
        : error instanceof Error
          ? error.message
          : 'Network request failed (offline).',
      status: 0,
      offline: true,
    };
  } finally {
    clearTimeout(timerId);
  }
}

export async function checkHealth(
  options?: ApiClientOptions,
): Promise<ApiResult<HealthResponse>> {
  return requestJson<HealthResponse>('/api/health', { method: 'GET' }, options);
}

export async function fetchLeaderboard(
  mode: LeaderboardMode = 'campaign',
  limit = 25,
  options?: ApiClientOptions,
): Promise<ApiResult<LeaderboardResponse>> {
  const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const query = new URLSearchParams({
    mode,
    limit: String(clampedLimit),
  });
  return requestJson<LeaderboardResponse>(
    `/api/leaderboard?${query.toString()}`,
    { method: 'GET' },
    options,
  );
}

export async function submitLeaderboardRun(
  submission: LeaderboardSubmission,
  options?: ApiClientOptions,
): Promise<ApiResult<LeaderboardSubmitResponse>> {
  return requestJson<LeaderboardSubmitResponse>(
    '/api/leaderboard',
    {
      method: 'POST',
      body: JSON.stringify(submission),
    },
    options,
  );
}

export async function fetchGlobalStats(
  options?: ApiClientOptions,
): Promise<ApiResult<GlobalStats>> {
  return requestJson<GlobalStats>('/api/stats', { method: 'GET' }, options);
}

export async function uploadCloudSave(
  save: SaveSlotData,
  code?: string,
  options?: ApiClientOptions,
): Promise<ApiResult<CloudSaveResponse>> {
  const payload: CloudSavePayload = code
    ? { code: code.trim().toUpperCase(), save }
    : { save };

  return requestJson<CloudSaveResponse>(
    '/api/save',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    options,
  );
}

export async function downloadCloudSave(
  code: string,
  options?: ApiClientOptions,
): Promise<ApiResult<CloudSaveResponse>> {
  const normalized = code.trim().toUpperCase();
  if (!SYNC_CODE_REGEX.test(normalized)) {
    return {
      ok: false,
      error: 'Sync code must be 8 characters (letters A-Z excluding I/O and digits 2-9).',
      status: 400,
    };
  }

  return requestJson<CloudSaveResponse>(
    `/api/save/${encodeURIComponent(normalized)}`,
    { method: 'GET' },
    options,
  );
}

export const apiClient = {
  checkHealth,
  fetchLeaderboard,
  submitLeaderboardRun,
  fetchGlobalStats,
  uploadCloudSave,
  downloadCloudSave,
};
