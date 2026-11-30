import { readFileSync } from 'node:fs';
import { expect, test, type Download } from '@playwright/test';
import { open } from './open';

test.describe('scope-true signal', () => {
  test('studio is the default; scope-true can be switched on and undone, and both draw', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-spiral_bloom').click();
    const hud = page.getByTestId('fps-overlay');
    await expect(hud).toContainText('studio');
    await page.getByTestId('signal-select').selectOption('scope');
    await expect(hud).toContainText('scope-true');
    await expect.poll(async () => page.evaluate(() => (globalThis as unknown as { __phosphorStats?: { segments: number } }).__phosphorStats?.segments ?? 0)).toBeGreaterThan(200);
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('signal-select')).toHaveValue('studio');
    await expect(hud).toContainText('studio');
  });

  test('Scope WAV download is stereo 48 kHz and not silent; Save still is a PNG', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-night_hunter').click();
    const [wav] = await Promise.all([page.waitForEvent('download'), page.getByTestId('scope-wav').click()]);
    expect(wav.suggestedFilename()).toBe('night-hunter-scope.wav');
    const bytes = readFileSync(await wav.path());
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.readUInt16LE(22)).toBe(2);
    expect(bytes.readUInt32LE(24)).toBe(48000);
    expect(bytes.length).toBeGreaterThan(15 * 48000 * 6);
    expect(bytes.subarray(1000, 60000).some((b) => b !== 0)).toBe(true);
    const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-still').click()]);
    expect(png.suggestedFilename()).toBe('night-hunter-still.png');
    expect(readFileSync(await png.path()).subarray(1, 4).toString('latin1')).toBe('PNG');
  });

  test('export page explains what the soundtrack is and offers the scope WAV', async ({ page }) => {
    await open(page, 'export');
    await expect(page.getByTestId('scope-note')).toContainText('Studio mix is on');
    await expect(page.getByTestId('export-scope-wav')).toBeEnabled();
    await expect(page.getByTestId('export-still')).toBeEnabled();
  });

  test('scope_still over WebMCP returns an image, and the still shows on its tool card', async ({ page }) => {
    await page.addInitScript(() => {
      const tools: unknown[] = [];
      (globalThis as unknown as { __tools: unknown[] }).__tools = tools;
      Object.defineProperty(document, 'modelContext', { value: { provideContext: (c: { tools: unknown[] }) => tools.splice(0, tools.length, ...c.tools) } });
    });
    await open(page, 'layers');
    const parts = await page.evaluate(async () => {
      const tools = (globalThis as unknown as { __tools: { name: string; execute: (a: unknown) => Promise<{ content: { type: string; data?: string; mimeType?: string }[] }> }[] }).__tools;
      const r = await tools.find((t) => t.name === 'scope_still')!.execute({ atSec: 1, windowMs: 80, size: 256 });
      return r.content.map((c) => ({ type: c.type, mime: c.mimeType ?? null, head: c.data?.slice(0, 11) ?? null }));
    });
    expect(parts[0]!.type).toBe('text');
    expect(parts[1]).toEqual({ type: 'image', mime: 'image/png', head: 'iVBORw0KGgo' });
    await page.getByTestId('assistant-toggle').click();
    const img = page.getByTestId('toolcard-still');
    await expect(img).toBeVisible();
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(256);
  });
});

test('a deep link to another page does not start the scope renderer first', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await open(page, 'import');
  await page.waitForTimeout(800);
  expect(logs.filter((l) => /WebGPURenderer|render tier/.test(l))).toEqual([]);
  expect(await page.evaluate(() => (globalThis as unknown as { __phosphorFrames?: number }).__phosphorFrames ?? 0)).toBe(0);
});

test.describe('without cross-origin isolation', () => {
  test.use({ serviceWorkers: 'block' });

  test('Play still works and the scope draws the live audio, with no error shown', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    // Serve the app the way a plain static host does: no COOP/COEP headers.
    await page.route('**/*', async (route) => {
      const res = await route.fetch();
      const headers = { ...res.headers() };
      delete headers['cross-origin-opener-policy'];
      delete headers['cross-origin-embedder-policy'];
      await route.fulfill({ response: res, headers });
    });
    await page.goto('./#/layers');
    await page.locator('.sitebar').waitFor();
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
    await page.getByTestId('preset-dune_runner').click();
    await page.getByTestId('audio-toggle').click();
    await expect(page.getByTestId('audio-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: live', { timeout: 10_000 });
    await expect.poll(async () => page.evaluate(() => (globalThis as unknown as { __phosphorStats?: { segments: number } }).__phosphorStats?.segments ?? 0), { timeout: 10_000 }).toBeGreaterThan(200);
    await expect(page.locator('.transport .error')).toHaveCount(0);
    expect(errors.filter((e) => !/coi-serviceworker|ServiceWorker/i.test(e))).toEqual([]);
  });
});

test.describe('single-layer export', () => {
  const pcm = (bytes: Buffer): Buffer => bytes.subarray(bytes.indexOf('data') + 8);

  test('the inspector exports the selected layer alone, and it differs from the composite', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-night_hunter').click();
    await page.getByRole('button', { name: /Acid 303/ }).click();
    const [one] = await Promise.all([page.waitForEvent('download'), page.getByTestId('layer-wav').click()]);
    expect(one.suggestedFilename()).toBe('night-hunter-acid-303-scope.wav');
    const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('scope-wav').click()]);
    const a = pcm(readFileSync(await one.path()));
    const b = pcm(readFileSync(await all.path()));
    expect(a.length).toBe(b.length);
    expect(a.subarray(0, 200_000).some((v) => v !== 0)).toBe(true);
    expect(a.subarray(0, 200_000).equals(b.subarray(0, 200_000))).toBe(false);
  });

  test('the export page picks all layers or one', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-spiral_bloom').click();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const pick = page.getByTestId('export-layer');
    await expect(pick.locator('option')).toHaveText(['All layers (composite)', 'Only Kick', 'Only Twin spiral', 'Only Bloom lead', 'Only Coil hats']);
    await pick.selectOption({ label: 'Only Twin spiral' });
    const [wav] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-scope-wav').click()]);
    expect(wav.suggestedFilename()).toBe('spiral-bloom-twin-spiral-scope.wav');
    const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-still').click()]);
    expect(png.suggestedFilename()).toBe('spiral-bloom-twin-spiral-still.png');
  });

  test('Layers WAV holds one X/Y pair per layer, plus a manifest', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-warehouse').click();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const downloads: Download[] = [];
    page.on('download', (d) => downloads.push(d));
    await page.getByTestId('export-multichannel').click();
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(2);
    const wav = downloads.find((d) => d.suggestedFilename().endsWith('.wav'))!;
    const json = downloads.find((d) => d.suggestedFilename().endsWith('.json'))!;
    expect(wav.suggestedFilename()).toBe('warehouse-layers.wav');
    const bytes = readFileSync(await wav.path());
    expect(bytes.readUInt16LE(22)).toBe(8);
    const manifest = JSON.parse(readFileSync(await json.path(), 'utf8')) as { layers: { name: string; channels: number[] }[] };
    expect(manifest.layers.map((l) => l.channels)).toEqual([[0, 1], [2, 3], [4, 5], [6, 7]]);
  });
});
