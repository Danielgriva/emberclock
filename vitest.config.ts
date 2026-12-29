import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      'cloudflare:workers': path.resolve(rootDir, 'tests/mocks/cloudflare-workers.ts'),
      'agents/client': path.resolve(rootDir, 'tests/mocks/agents-client.ts'),
      agents: path.resolve(rootDir, 'tests/mocks/agents.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
