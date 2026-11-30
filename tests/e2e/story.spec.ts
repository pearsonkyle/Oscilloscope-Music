import { expect, test } from '@playwright/test';
import { open } from './open';

test.describe('Story Mode', () => {
  test('classic arc: six sections on the 8-bar grid, editable cards, undo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await open(page, 'story');
    await expect(page.getByTestId('story-empty')).toBeVisible();
    await page.getByTestId('story-template').click();
    const strip = page.getByTestId('story-strip');
    await expect(strip.getByRole('option')).toHaveCount(6);
    await expect(strip.getByRole('option').nth(0)).toContainText('Intro');
    await expect(strip.getByRole('option').nth(2)).toContainText('Drop');
    await expect(page.getByTestId('story-length')).toContainText('128 bars');

    // Pick the drop; its card shows every layer on screen.
    await strip.getByRole('option').nth(2).click();
    const card = page.getByTestId('section-card');
    await expect(card).toContainText('climax');
    await expect(card.getByTestId('sec-visible-layer_vocals')).toBeChecked();
    await card.getByTestId('sec-visible-layer_vocals').uncheck();
    await expect(card.getByTestId('sec-visible-layer_vocals')).not.toBeChecked();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(card.getByTestId('sec-visible-layer_vocals')).toBeChecked();

    // Length edits keep the strip contiguous.
    await card.getByRole('button', { name: '8 bars longer' }).click();
    await expect(page.getByTestId('story-length')).toContainText('136 bars');

    // The scope keeps rendering and reports the section on screen.
    await expect(page.getByTestId('fps-overlay')).toContainText('story:', { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('adding and deleting sections', async ({ page }) => {
    await open(page, 'story');
    await page.getByTestId('add-section').click();
    await page.getByTestId('add-section').click();
    const strip = page.getByTestId('story-strip');
    await expect(strip.getByRole('option')).toHaveCount(2);
    await expect(strip.getByRole('option').nth(1)).toContainText('Build');
    await page.getByTestId('delete-section').click();
    await expect(strip.getByRole('option')).toHaveCount(1);
  });

  test('detect needs an imported track', async ({ page }) => {
    await open(page, 'story');
    await expect(page.getByTestId('story-detect')).toBeDisabled();
  });

  test('play from a section starts the song there', async ({ page }) => {
    await open(page, 'story');
    await page.getByTestId('story-template').click();
    await page.getByTestId('story-strip').getByRole('option').nth(2).click();
    await page.getByTestId('play-section').click();
    await expect(page.getByTestId('story-play')).toHaveText(/Stop/);
    // Drop starts at bar 32: at 128 BPM that is 60 s in.
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __phosphorStats?: { songSec: number; section: number } }).__phosphorStats?.section ?? -1), { timeout: 10_000 }).toBe(2);
    const sec = await page.evaluate(() => (globalThis as unknown as { __phosphorStats?: { songSec: number } }).__phosphorStats?.songSec ?? 0);
    expect(sec).toBeGreaterThan(59);
    await page.getByTestId('story-play').click();
  });

  for (const vp of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    test(`fits ${vp.width}×${vp.height} without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize(vp);
      await open(page, 'story');
      await page.getByTestId('story-template').click();
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scroll).toBeLessThanOrEqual(vp.width);
      await page.screenshot({ path: test.info().outputPath(`story-${vp.width}x${vp.height}.png`) });
    });
  }
});
