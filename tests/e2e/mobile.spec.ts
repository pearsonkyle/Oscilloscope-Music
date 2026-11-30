import { expect, test } from '@playwright/test';
import { open } from './open';

const PAGES = ['import', 'stems', 'layers', 'scene', 'sequencer', 'story', 'render', 'export'];

test.describe('phone (390×844, touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

  for (const p of PAGES) {
    test(`${p}: no horizontal overflow`, async ({ page }) => {
      await open(page, p);
      // On mobile, wide content silently widens the layout viewport, so check that too.
      const m = await page.evaluate(() => ({ layout: window.innerWidth, scroll: document.documentElement.scrollWidth }));
      expect(m.layout).toBe(390);
      expect(m.scroll).toBeLessThanOrEqual(390);
    });
  }

  test('assistant starts closed, opens full-width on tap, and closes', async ({ page }) => {
    await open(page, 'layers');
    await expect(page.getByRole('complementary', { name: 'Assistant', exact: true })).toHaveCount(0);
    await page.getByTestId('assistant-toggle').tap();
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(380);
    await page.getByRole('button', { name: 'Close assistant' }).tap();
    await expect(panel).toHaveCount(0);
  });

  test('scope is first, square-ish and fills the width; starts on a cheaper tier', async ({ page }) => {
    await open(page, 'layers');
    const vp = (await page.getByTestId('scope-viewport').boundingBox())!;
    expect(vp.y).toBeLessThan(120);
    expect(vp.width).toBeGreaterThanOrEqual(380);
    expect(vp.height).toBeGreaterThanOrEqual(300);
    await expect(page.getByTestId('fps-overlay')).toContainText(/quality: (low|medium)/, { timeout: 20_000 });
  });

  test('touch targets are at least 44 px tall', async ({ page }) => {
    await open(page, 'layers');
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.sitebar button, .transport button, .layer-item, .panel button')]
        .filter((b) => b.offsetParent !== null)
        .map((b) => ({ text: b.textContent?.trim().slice(0, 20), h: b.getBoundingClientRect().height }))
        .filter((b) => b.h < 44),
    );
    expect(small).toEqual([]);
  });

  test('tap a layer and edit it; undo by tap', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('layer-layer_vocals').tap();
    await page.getByTestId('color-input').fill('#123456');
    await expect(page.getByTestId('color-value')).toHaveText('#123456');
    await page.getByTestId('undo').tap();
    await expect(page.getByTestId('color-value')).toHaveText('#ff3ea5');
  });

  test('scope stops rendering when scrolled off-screen', async ({ page }) => {
    await open(page, 'layers');
    await expect(page.getByTestId('fps-overlay')).toContainText('fps', { timeout: 20_000 });
    const frames = () => page.evaluate(() => (globalThis as unknown as { __phosphorFrames?: number }).__phosphorFrames ?? 0);
    // Make the page long enough to scroll the scope fully out of view (as a longer page would).
    await page.evaluate(() => {
      const pad = document.createElement('div');
      pad.style.height = '3000px';
      document.querySelector('.page')!.appendChild(pad);
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForTimeout(500);
    const a = await frames();
    await page.waitForTimeout(1000);
    expect(await frames()).toBe(a);
    // And it resumes when scrolled back.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(frames, { timeout: 10_000 }).toBeGreaterThan(a);
  });
});

test.describe('desktop', () => {
  test('forced tier is honoured and locked', async ({ page }) => {
    await page.goto('./?quality=high#/layers');
    await expect(page.getByTestId('fps-overlay')).toContainText('quality: high (locked)', { timeout: 20_000 });
  });

  test('governor lowers the tier when the frame rate is too low (software GPU here)', async ({ page }) => {
    test.slow();
    await page.goto('./?quality=auto#/layers');
    await expect(page.getByTestId('fps-overlay')).toContainText('quality: low (auto)', { timeout: 120_000 });
  });

  test('assistant open by default on desktop', async ({ page }) => {
    await open(page, 'layers');
    await expect(page.getByRole('complementary', { name: 'Assistant', exact: true })).toBeVisible();
  });
});
