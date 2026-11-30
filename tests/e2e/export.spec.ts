import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { open } from './open';

test.describe('video export', () => {
  test('format picker switches aspect ratio, the preview follows, and undo restores it', async ({ page }) => {
    await open(page, 'export');
    const preview = page.getByTestId('video-preview');
    await expect(preview.locator('canvas')).toBeVisible({ timeout: 20_000 });
    const ratio = async () => {
      const b = (await preview.boundingBox())!;
      return b.width / b.height;
    };
    await expect.poll(ratio).toBeCloseTo(9 / 16, 1);
    await page.getByTestId('format-landscape_16x9').click();
    await expect(page.getByTestId('format-landscape_16x9')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(ratio).toBeCloseTo(16 / 9, 1);
    await expect(page.getByTestId('export-video')).toContainText('1920×1080');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('format-portrait_9x16')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('export-video')).toContainText('1080×1920');
  });

  test('preview canvas actually draws (not blank)', async ({ page }) => {
    await open(page, 'export');
    const canvas = page.getByTestId('video-preview').locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    const lit = await canvas.evaluate((c: HTMLCanvasElement) => {
      const ctx = c.getContext('2d')!;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let bright = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! + d[i + 1]! + d[i + 2]! > 200) bright++;
      return bright / (d.length / 4);
    });
    expect(lit).toBeGreaterThan(0.005);
  });

  test('exports a portrait 720p video with audio that a demuxer can read', async ({ page }) => {
    test.slow();
    await open(page, 'export');
    await page.getByLabel('Resolution').selectOption('720');
    await page.getByTestId('duration-5').click();
    await page.getByRole('textbox', { name: 'Title' }).fill('Acid Test');
    await page.getByRole('textbox', { name: 'Title' }).press('Enter');
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 170_000 }), page.getByTestId('export-video').click()]);
    await expect(page.getByTestId('export-result')).toBeVisible();
    expect(download.suggestedFilename()).toMatch(/^acid-test-portrait-9x16\.(mp4|webm)$/);
    const bytes = await readFile((await download.path())!);
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
    const video = (await input.getPrimaryVideoTrack())!;
    expect(video.displayWidth).toBe(720);
    expect(video.displayHeight).toBe(1280);
    expect(await input.computeDuration()).toBeGreaterThan(4.8);
    expect(await input.computeDuration()).toBeLessThan(5.3);
    const audio = await input.getPrimaryAudioTrack();
    expect(audio, 'browser had an audio encoder').not.toBeNull();
    expect(audio!.numberOfChannels).toBe(2);
  });

  test('export can be cancelled', async ({ page }) => {
    await open(page, 'export');
    await page.getByTestId('duration-60').click();
    await page.getByTestId('export-video').click();
    await expect(page.getByTestId('export-progress')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('export-video')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('export-result')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test.describe('video export on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  test('preview comes first and fits; format cards are tappable', async ({ page }) => {
    await open(page, 'export');
    const preview = page.getByTestId('video-preview');
    await expect(preview.locator('canvas')).toBeVisible({ timeout: 20_000 });
    const b = (await preview.boundingBox())!;
    expect(b.y).toBeLessThan(200);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    await page.getByTestId('format-square_1x1').tap();
    await expect(page.getByTestId('format-square_1x1')).toHaveAttribute('aria-checked', 'true');
  });
});
