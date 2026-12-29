/**
 * Minimal Node-side shim for `agents` (Cloudflare Agents SDK) so `worker/index.ts`,
 * `ChronoNexusAgent`, and `PlayerChronicleAgent` can be imported and unit-tested
 * directly under Vitest without workerd.
 */

export interface Connection {
  id: string;
  state?: unknown;
  setState?: (state: unknown) => void;
  send?: (message: string) => void;
}

export interface ConnectionContext {
  request: Request;
}

export interface StreamingResponse {
  send: (chunk: unknown) => void;
  end: (finalValue?: unknown) => void;
}

export class Agent<Env = unknown, State = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;
  public name = '';
  public initialState!: State;
  private _state: State | undefined;

  constructor(ctx?: unknown, env?: Env) {
    this.ctx = ctx;
    this.env = env as Env;
  }

  get state(): State {
    return (this._state ?? this.initialState) as State;
  }

  setState(nextState: State): void {
    this._state = nextState;
  }

  sql<T = Record<string, unknown>>(
    _strings: TemplateStringsArray,
    ..._values: unknown[]
  ): T[] {
    return [];
  }

  getConnections(): Iterable<Connection> {
    return [];
  }

  async schedule(_when: unknown, _callback: string, _payload?: unknown): Promise<{ id: string }> {
    return { id: 'sched_mock' };
  }

  async scheduleEvery(
    _intervalSeconds: number,
    _callback: string,
    _payload?: unknown,
  ): Promise<{ id: string }> {
    return { id: 'sched_every_mock' };
  }

  getSchedules(): Array<{ id: string; callback: string }> {
    return [];
  }
}

export function callable(_options?: { streaming?: boolean; description?: string }) {
  return function <T>(target: T, _context?: unknown): T {
    return target;
  };
}

export function getCurrentAgent(): {
  agent: unknown;
  connection: Connection | undefined;
  request: Request | undefined;
} {
  return { agent: undefined, connection: undefined, request: undefined };
}

export async function getAgentByName<T = unknown>(
  namespace: { getByName?: (name: string) => T } | undefined,
  name: string,
): Promise<T> {
  if (namespace && typeof namespace.getByName === 'function') {
    return namespace.getByName(name);
  }
  return {} as T;
}

export async function routeAgentRequest(
  request: Request,
  env: Record<string, unknown>,
  _options?: { cors?: boolean },
): Promise<Response | null> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'agents' || parts.length < 3) {
    return null;
  }

  const agentSlug = parts[1];
  const instanceName = parts[2];
  const bindingName =
    agentSlug === 'chrono-nexus-agent'
      ? 'ChronoNexusAgent'
      : agentSlug === 'player-chronicle-agent'
        ? 'PlayerChronicleAgent'
        : null;

  if (!bindingName) {
    return null;
  }

  const ns = env?.[bindingName] as
    | { getByName?: (name: string) => { fetch?: (req: Request) => Promise<Response> } }
    | undefined;
  const stub = ns?.getByName?.(instanceName);
  if (stub && typeof stub.fetch === 'function') {
    return stub.fetch(request);
  }

  return new Response(
    JSON.stringify({ ok: true, agent: bindingName, instance: instanceName }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}
