import { defineConfig, devices } from '@playwright/test';

// Uses Playwright's Chromium by default; set PW_CHANNEL=chrome to use an installed Chrome.
const channel = process.env.PW_CHANNEL;

// E2E_TARGET: 'preview' (default; vite preview with real COOP/COEP headers), 'pages' (the
// GitHub Pages build served under /Oscilloscope-Music/ with no headers, as Pages does), or
// 'remote' (E2E_BASE_URL, e.g. the live https://<user>.github.io/Oscilloscope-Music/).
const target = process.env.E2E_TARGET ?? 'preview';
const servers = {
  preview: { baseURL: 'http://localhost:4173/', command: 'pnpm --filter @phosphor/web preview', url: 'http://localhost:4173' },
  pages: { baseURL: 'http://localhost:4174/Oscilloscope-Music/', command: 'node scripts/serve-pages.mjs 4174', url: 'http://localhost:4174/Oscilloscope-Music/' },
} as const;
const server = target === 'remote' ? null : servers[target as keyof typeof servers];
const baseURL = target === 'remote' ? process.env.E2E_BASE_URL : server?.baseURL;
if (!baseURL) throw new Error('E2E_TARGET=remote needs E2E_BASE_URL');

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    ...(channel ? { channel } : {}),
    // No --enable-unsafe-webgpu: headless Chrome without a GPU exposes a WebGPU adapter that
    // cannot render (three r187 reports 'Instance dropped in popErrorScope'), so CI tests the
    // WebGL2 fallback. WebGPU is verified manually on real hardware (docs/HANDOFF.md).
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
    viewport: { width: 1280, height: 720 },
  },
  webServer: server ? { command: server.command, url: server.url, reuseExistingServer: true, timeout: 60_000 } : undefined,
});
