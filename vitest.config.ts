import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: '@phosphor/core', root: './packages/core', include: ['test/**/*.test.ts'], environment: 'node' } },
      { test: { name: '@phosphor/audio', root: './packages/audio', include: ['test/**/*.test.ts'], environment: 'node' } },
      { test: { name: '@phosphor/engine', root: './packages/engine', include: ['test/**/*.test.ts'], environment: 'node' } },
      { test: { name: '@phosphor/ml', root: './packages/ml', include: ['test/**/*.test.ts'], environment: 'node' } },
      { test: { name: '@phosphor/mcp-server', root: './packages/mcp-server', include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 20000 } },
      { test: { name: '@phosphor/web', root: './apps/web', include: ['src/**/*.test.ts'], environment: 'node' } },
    ],
  },
});
