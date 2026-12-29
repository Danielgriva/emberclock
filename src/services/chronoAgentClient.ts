import { AgentClient } from 'agents/client';
import type {
  AgentConnectionStatus,
  BuildPresetInput,
  BuildPresetRecord,
  ChronoEchoInput,
  ChronoEchoRecord,
  ChronoNexusState,
  ChronoOracleContext,
  ChronoOracleResponse,
  DailyLeaderboardResponse,
  DailyRunResult,
  DailyRunSubmission,
  LatestSaveResult,
  LeaderboardSubmission,
  LiveRunResult,
  PersonalRunRecord,
  PlayerChronicleState,
  PresenceInput,
  RestoreRevisionResult,
  SaveRevisionSummary,
  SaveSyncResult,
} from '../types/api';
import type { ChapterId, RunSummary, SaveSlotData } from '../types/game';

const CHRONO_NEXUS_AGENT = 'chrono-nexus-agent';
const CHRONO_NEXUS_INSTANCE = 'aethel-vane';
const PLAYER_CHRONICLE_AGENT = 'player-chronicle-agent';
const SYNC_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;
const DEFAULT_RPC_TIMEOUT_MS = 8_000;
const MAX_RETRIES = 4;

export interface ChronoAgentClientOptions {
  host?: string;
  protocol?: 'ws' | 'wss';
  timeoutMs?: number;
}

type NexusStateListener = (state: ChronoNexusState) => void;
type ChronicleStateListener = (state: PlayerChronicleState) => void;
type StatusListener = (status: AgentConnectionStatus) => void;

function canUseWebSocket(): boolean {
  return (
    typeof globalThis.window !== 'undefined' &&
    typeof globalThis.WebSocket !== 'undefined' &&
    typeof globalThis.window.location !== 'undefined' &&
    globalThis.window.location.host.length > 0
  );
}

function resolveHost(options?: ChronoAgentClientOptions): string {
  if (options?.host) {
    return options.host.replace(/^https?:\/\//, '').replace(/^wss?:\/\//, '').replace(/\/+$/, '');
  }
  if (typeof globalThis.window !== 'undefined' && globalThis.window.location?.host) {
    return globalThis.window.location.host;
  }
  return '127.0.0.1:8787';
}

function resolveProtocol(options?: ChronoAgentClientOptions): 'ws' | 'wss' {
  if (options?.protocol) {
    return options.protocol;
  }
  if (typeof globalThis.window !== 'undefined' && globalThis.window.location?.protocol === 'https:') {
    return 'wss';
  }
  return 'ws';
}

function isOracleResponse(value: unknown): value is ChronoOracleResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<ChronoOracleResponse>).headline === 'string' &&
    typeof (value as Partial<ChronoOracleResponse>).advice === 'string'
  );
}

export class ChronoAgentClient {
  private readonly options: ChronoAgentClientOptions;
  private nexusClient: AgentClient<unknown, ChronoNexusState> | null = null;
  private chronicleClient: AgentClient<unknown, PlayerChronicleState> | null = null;
  private chronicleSyncCode: string | null = null;

  private nexusState: ChronoNexusState | null = null;
  private chronicleState: PlayerChronicleState | null = null;
  private status: AgentConnectionStatus = 'disconnected';
  private shouldReconnectOnVisible = false;
  private visibilityBound = false;

  private readonly nexusListeners = new Set<NexusStateListener>();
  private readonly chronicleListeners = new Set<ChronicleStateListener>();
  private readonly statusListeners = new Set<StatusListener>();

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') {
      return;
    }
    if (document.visibilityState === 'visible') {
      if (this.shouldReconnectOnVisible && (this.status === 'offline' || this.status === 'disconnected')) {
        this.connectNexus();
      }
      if (this.chronicleSyncCode && !this.chronicleClient) {
        this.connectPlayerChronicle(this.chronicleSyncCode);
      }
    }
  };

  constructor(options: ChronoAgentClientOptions = {}) {
    this.options = options;
  }

  getNexusState(): ChronoNexusState | null {
    return this.nexusState;
  }

  getPlayerChronicleState(): PlayerChronicleState | null {
    return this.chronicleState;
  }

  getConnectionStatus(): AgentConnectionStatus {
    return this.status;
  }

  onNexusState(listener: NexusStateListener): () => void {
    this.nexusListeners.add(listener);
    if (this.nexusState) {
      try {
        listener(this.nexusState);
      } catch {
        // Isolate subscriber errors
      }
    }
    return () => {
      this.nexusListeners.delete(listener);
    };
  }

  onPlayerChronicleState(listener: ChronicleStateListener): () => void {
    this.chronicleListeners.add(listener);
    if (this.chronicleState) {
      try {
        listener(this.chronicleState);
      } catch {
        // Isolate subscriber errors
      }
    }
    return () => {
      this.chronicleListeners.delete(listener);
    };
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    try {
      listener(this.status);
    } catch {
      // Isolate subscriber errors
    }
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connectNexus(): void {
    if (this.nexusClient) {
      return;
    }

    if (!canUseWebSocket() && !this.options.host) {
      this.setStatus('offline');
      return;
    }

    this.bindVisibilityListener();
    this.shouldReconnectOnVisible = true;
    this.setStatus('connecting');

    try {
      const client = new AgentClient<unknown, ChronoNexusState>({
        host: resolveHost(this.options),
        protocol: resolveProtocol(this.options),
        agent: CHRONO_NEXUS_AGENT,
        name: CHRONO_NEXUS_INSTANCE,
        defaultCallTimeout: this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
        maxRetries: MAX_RETRIES,
        onStateUpdate: (state) => {
          this.nexusState = state;
          this.setStatus('connected');
          this.emitNexusState(state);
        },
        onConnectionError: () => {
          this.setStatus('offline');
        },
      });

      client.addEventListener('open', () => {
        this.setStatus('connected');
      });

      client.addEventListener('close', () => {
        if (this.nexusClient === client && this.status === 'connected') {
          this.setStatus('offline');
        }
      });

      client.addEventListener('error', () => {
        if (this.nexusClient === client && this.status !== 'connected') {
          this.setStatus('offline');
        }
      });

      this.nexusClient = client;
    } catch {
      this.nexusClient = null;
      this.setStatus('offline');
    }
  }

  disconnectNexus(): void {
    this.shouldReconnectOnVisible = false;
    if (this.nexusClient) {
      try {
        this.nexusClient.close();
      } catch {
        // Ignore socket close error
      }
      this.nexusClient = null;
    }
    this.setStatus('disconnected');
  }

  connectPlayerChronicle(syncCode: string): void {
    const normalized = syncCode.trim().toUpperCase();
    if (!SYNC_CODE_REGEX.test(normalized)) {
      return;
    }

    if (this.chronicleClient && this.chronicleSyncCode === normalized) {
      return;
    }

    this.disconnectPlayerChronicle();
    this.chronicleSyncCode = normalized;

    if (!canUseWebSocket() && !this.options.host) {
      return;
    }

    this.bindVisibilityListener();

    try {
      const client = new AgentClient<unknown, PlayerChronicleState>({
        host: resolveHost(this.options),
        protocol: resolveProtocol(this.options),
        agent: PLAYER_CHRONICLE_AGENT,
        name: normalized,
        defaultCallTimeout: this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
        maxRetries: MAX_RETRIES,
        onStateUpdate: (state) => {
          this.chronicleState = state;
          this.emitChronicleState(state);
        },
        onConnectionError: () => {
          // Remain gracefully offline without crashing gameplay
        },
      });

      this.chronicleClient = client;
    } catch {
      this.chronicleClient = null;
    }
  }

  disconnectPlayerChronicle(): void {
    if (this.chronicleClient) {
      try {
        this.chronicleClient.close();
      } catch {
        // Ignore socket close error
      }
      this.chronicleClient = null;
    }
    this.chronicleSyncCode = null;
    this.chronicleState = null;
  }

  async announcePresence(input: PresenceInput): Promise<void> {
    await this.callNexus('announcePresence', [input]);
  }

  async recordLiveRun(submission: LeaderboardSubmission): Promise<LiveRunResult | null> {
    return this.callNexus<LiveRunResult>('recordLiveRun', [submission]);
  }

  async submitDailyRun(input: DailyRunSubmission): Promise<DailyRunResult | null> {
    return this.callNexus<DailyRunResult>('submitDailyRun', [input]);
  }

  async getDailyLeaderboard(
    dateKey?: string,
    limit = 25,
  ): Promise<DailyLeaderboardResponse | null> {
    const args: unknown[] = dateKey !== undefined ? [dateKey, limit] : [undefined, limit];
    return this.callNexus<DailyLeaderboardResponse>('getDailyLeaderboard', args);
  }

  async leaveChronoEcho(input: ChronoEchoInput): Promise<ChronoEchoRecord | null> {
    return this.callNexus<ChronoEchoRecord>('leaveChronoEcho', [input]);
  }

  async getChapterEchoes(chapter: ChapterId, limit = 12): Promise<ChronoEchoRecord[]> {
    const result = await this.callNexus<ChronoEchoRecord[]>('getChapterEchoes', [chapter, limit]);
    return Array.isArray(result) ? result : [];
  }

  async consultChronoOracle(
    context: ChronoOracleContext = {},
  ): Promise<ChronoOracleResponse | null> {
    return this.callNexus<ChronoOracleResponse>('consultChronoOracle', [context]);
  }

  async streamChronoOracle(
    context: ChronoOracleContext,
    onChunk: (chunk: string) => void,
  ): Promise<ChronoOracleResponse | null> {
    if (!this.nexusClient || this.status === 'offline') {
      return null;
    }

    const client = this.nexusClient;
    try {
      await this.awaitReadyWithTimeout(client);
      let finalResponse: ChronoOracleResponse | null = null;
      let streamedText = '';

      const result = await client.call<ChronoOracleResponse>('streamChronoOracle', [context], {
        timeout: this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
        stream: {
          onChunk: (chunk: unknown) => {
            if (typeof chunk === 'string') {
              streamedText += chunk;
              onChunk(chunk);
            }
          },
          onDone: (finalChunk: unknown) => {
            if (isOracleResponse(finalChunk)) {
              finalResponse = finalChunk;
            }
          },
          onError: () => {
            // Handled cleanly by promise catch / null return
          },
        },
      });

      if (finalResponse) {
        return finalResponse;
      }
      if (isOracleResponse(result)) {
        return result;
      }
      if (streamedText.length > 0) {
        return {
          headline: 'Chrono-Oracle Transmission',
          advice: streamedText.trim(),
          recommendedRelics: [],
          tacticalSteps: [],
          pathInsight: '',
          generatedAt: new Date().toISOString(),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async syncSaveViaAgent(save: SaveSlotData, note?: string): Promise<SaveSyncResult | null> {
    const args: unknown[] = note !== undefined ? [save, note] : [save];
    return this.callChronicle<SaveSyncResult>('syncSaveSlot', args);
  }

  async getLatestSaveViaAgent(): Promise<LatestSaveResult | null> {
    return this.callChronicle<LatestSaveResult>('getLatestSave', []);
  }

  async listSaveRevisions(limit = 20): Promise<SaveRevisionSummary[]> {
    const result = await this.callChronicle<SaveRevisionSummary[]>('listRevisions', [limit]);
    return Array.isArray(result) ? result : [];
  }

  async restoreSaveRevision(revisionId: string): Promise<RestoreRevisionResult | null> {
    return this.callChronicle<RestoreRevisionResult>('restoreRevision', [revisionId]);
  }

  async saveBuildPreset(preset: BuildPresetInput): Promise<BuildPresetRecord | null> {
    return this.callChronicle<BuildPresetRecord>('saveBuildPreset', [preset]);
  }

  async listBuildPresets(): Promise<BuildPresetRecord[]> {
    const result = await this.callChronicle<BuildPresetRecord[]>('listBuildPresets', []);
    return Array.isArray(result) ? result : [];
  }

  async deleteBuildPreset(id: string): Promise<boolean> {
    const result = await this.callChronicle<{ ok: true; deleted: boolean }>('deleteBuildPreset', [
      id,
    ]);
    return result?.deleted ?? false;
  }

  async recordPersonalRun(summary: RunSummary): Promise<PersonalRunRecord | null> {
    return this.callChronicle<PersonalRunRecord>('recordPersonalRun', [summary]);
  }

  async getPersonalJournal(limit = 20): Promise<PersonalRunRecord[]> {
    const result = await this.callChronicle<PersonalRunRecord[]>('getPersonalJournal', [limit]);
    return Array.isArray(result) ? result : [];
  }

  dispose(): void {
    this.disconnectNexus();
    this.disconnectPlayerChronicle();
    this.unbindVisibilityListener();
    this.nexusListeners.clear();
    this.chronicleListeners.clear();
    this.statusListeners.clear();
  }

  private async callNexus<T>(method: string, args: unknown[]): Promise<T | null> {
    if (!this.nexusClient || this.status === 'offline') {
      return null;
    }
    try {
      await this.awaitReadyWithTimeout(this.nexusClient);
      return await this.nexusClient.call<T>(method, args, {
        timeout: this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
      });
    } catch {
      return null;
    }
  }

  private async callChronicle<T>(method: string, args: unknown[]): Promise<T | null> {
    if (!this.chronicleClient) {
      return null;
    }
    try {
      await this.awaitReadyWithTimeout(this.chronicleClient);
      return await this.chronicleClient.call<T>(method, args, {
        timeout: this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
      });
    } catch {
      return null;
    }
  }

  private async awaitReadyWithTimeout(
    client: AgentClient<unknown, ChronoNexusState> | AgentClient<unknown, PlayerChronicleState>,
  ): Promise<void> {
    if (client.identified) {
      return;
    }
    const timeoutMs = this.options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Agent connection ready timeout')), timeoutMs);
      client.ready
        .then(() => {
          clearTimeout(timer);
          resolve();
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  private setStatus(next: AgentConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    for (const listener of this.statusListeners) {
      try {
        listener(next);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private emitNexusState(state: ChronoNexusState): void {
    for (const listener of this.nexusListeners) {
      try {
        listener(state);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private emitChronicleState(state: PlayerChronicleState): void {
    for (const listener of this.chronicleListeners) {
      try {
        listener(state);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private bindVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') {
      return;
    }
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = true;
  }

  private unbindVisibilityListener(): void {
    if (!this.visibilityBound || typeof document === 'undefined') {
      return;
    }
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = false;
  }
}

export const chronoAgentClient = new ChronoAgentClient();
