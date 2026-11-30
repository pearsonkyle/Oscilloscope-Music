import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { open } from './open';

test.describe('scope-true signal', () => {
  test('is the default, can be switched to studio and undone, and both draw', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-spiral_bloom').click();
    const hud = page.getByTestId('fps-overlay');
    await expect(hud).toContainText('scope-true');
    await expect.poll(async () => page.evaluate(() => (globalThis as unknown as { __phosphorStats?: { segments: number } }).__phosphorStats?.segments ?? 0)).toBeGreaterThan(200);
    await page.getByTestId('signal-select').selectOption('studio');
    await expect(hud).toContainText('studio');
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('signal-select')).toHaveValue('scope');
    await expect(hud).toContainText('scope-true');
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
    await expect(page.getByTestId('scope-note')).toContainText('Scope-true is on');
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
