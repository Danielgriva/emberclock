/**
 * Minimal Node-side shim for `cloudflare:workers` so `worker/index.ts` can be
 * imported and unit-tested directly under Vitest without workerd.
 */
export class DurableObject<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}
