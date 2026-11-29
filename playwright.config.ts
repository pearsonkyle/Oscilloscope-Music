import { defineConfig, devices } from '@playwright/test';

// Uses Playwright's Chromium by default; set PW_CHANNEL=chrome to use an installed Chrome.
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Desktop Chrome'],
    ...(channel ? { channel } : {}),
    // No --enable-unsafe-webgpu: headless Chrome without a GPU exposes a WebGPU adapter that
    // cannot render (three r187 reports 'Instance dropped in popErrorScope'), so CI tests the
    // WebGL2 fallback. WebGPU is verified manually on real hardware (docs/HANDOFF.md).
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
    viewport: { width: 1280, height: 720 },
  },
  webServer: {
    command: 'pnpm --filter @phosphor/web preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
