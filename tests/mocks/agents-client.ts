/**
 * Minimal Node-side shim for `agents/client` so `ChronoAgentClient` can be
 * imported and unit-tested cleanly under Vitest without real browser WebSockets.
 */

export interface AgentClientOptions<State = unknown> {
  host?: string;
  protocol?: 'ws' | 'wss';
  agent: string;
  name?: string;
  defaultCallTimeout?: number;
  maxRetries?: number;
  onStateUpdate?: (state: State, source?: string) => void;
  onConnectionError?: (error: unknown) => void;
}

export class AgentClient<_Agent = unknown, State = unknown> {
  public readonly options: AgentClientOptions<State>;
  private readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  constructor(options: AgentClientOptions<State>) {
    this.options = options;
  }

  addEventListener(type: string, listener: (...args: unknown[]) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (...args: unknown[]) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  async call<T = unknown>(_method: string, _args?: unknown[], _options?: unknown): Promise<T> {
    throw new Error('Mock AgentClient has no active WebSocket connection in Node tests.');
  }

  close(): void {
    this.listeners.clear();
  }
}
