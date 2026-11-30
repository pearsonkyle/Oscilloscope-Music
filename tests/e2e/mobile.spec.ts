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

  test('assistant starts minimized, opens as a full-width bottom sheet, and minimizes', async ({ page }) => {
    await open(page, 'layers');
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    await expect(panel).toBeHidden();
    await page.getByTestId('assistant-toggle').tap();
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(380);
    expect(box.y + box.height).toBeGreaterThan(830); // anchored to the bottom
    expect(box.height).toBeLessThan(844 * 0.8); // the scope stays partly visible above it
    await page.getByRole('button', { name: 'Minimize assistant' }).tap();
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('assistant-toggle')).toBeVisible();
  });

  test('assistant sheet height follows the grabber', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('assistant-toggle').tap();
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    const h0 = (await panel.boundingBox())!.height;
    await page.getByTestId('assistant-grabber').focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
    await expect.poll(async () => (await panel.boundingBox())!.height).toBeGreaterThan(h0 + 100);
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
      [...document.querySelectorAll<HTMLElement>('.sitebar button, .transport button, .layer-item, .panel button, .assistant-launcher')]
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

  test('assistant starts minimized and opens as a small floating window', async ({ page }) => {
    await open(page, 'layers');
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    await expect(panel).toBeHidden();
    await page.getByTestId('assistant-toggle').click();
    await expect(panel).toBeVisible();
    const b = (await panel.boundingBox())!;
    expect(b.width).toBeLessThanOrEqual(400);
    expect(b.x + b.width).toBeGreaterThan(1280 - 40); // bottom-right corner
    expect(b.y + b.height).toBeGreaterThan(720 - 40);
    await expect(page.getByLabel('Message')).toBeFocused();
  });

  test('assistant window can be dragged and resized, remembers it, and keeps the chat when minimized', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('assistant-toggle').click();
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    const b0 = (await panel.boundingBox())!;
    // Drag by the title bar.
    const title = page.getByTestId('assistant-header').locator('.drag-title');
    const t = (await title.boundingBox())!;
    await page.mouse.move(t.x + 5, t.y + 5);
    await page.mouse.down();
    await page.mouse.move(t.x - 300, t.y - 150, { steps: 5 });
    await page.mouse.up();
    const b1 = (await panel.boundingBox())!;
    expect(Math.round(b1.x)).toBe(Math.round(b0.x - 305));
    expect(Math.round(b1.y)).toBe(Math.round(b0.y - 155));
    // Resize from the top-left grip: bottom-right stays put.
    const g = (await page.getByTestId('assistant-resize').boundingBox())!;
    await page.mouse.move(g.x + 4, g.y + 4);
    await page.mouse.down();
    await page.mouse.move(g.x - 96, g.y - 46, { steps: 5 });
    await page.mouse.up();
    const b2 = (await panel.boundingBox())!;
    expect(Math.round(b2.width)).toBe(Math.round(b1.width + 100));
    expect(Math.round(b2.x + b2.width)).toBe(Math.round(b1.x + b1.width));
    // Can't be dragged off-screen.
    const t2 = (await title.boundingBox())!;
    await page.mouse.move(t2.x + 5, t2.y + 5);
    await page.mouse.down();
    await page.mouse.move(-2000, -2000, { steps: 3 });
    await page.mouse.up();
    const b3 = (await panel.boundingBox())!;
    expect(b3.x).toBeGreaterThanOrEqual(0);
    expect(b3.y).toBeGreaterThanOrEqual(0);
    // Typed text survives minimize / reopen.
    await page.getByLabel('Message').fill('keep me');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('assistant-toggle')).toBeFocused();
    await page.getByTestId('assistant-toggle').click();
    await expect(page.getByLabel('Message')).toHaveValue('keep me');
    // Geometry persists across reloads.
    await page.reload();
    await page.getByTestId('assistant-toggle').click();
    const b4 = (await panel.boundingBox())!;
    expect(Math.round(b4.width)).toBe(Math.round(b2.width));
    expect(Math.round(b4.x)).toBe(Math.round(b3.x));
  });
});

test.describe('phone navigation', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the current page tab is scrolled into view', async ({ page }) => {
    await open(page, 'export');
    const tab = page.locator('.sitebar nav [aria-current="page"]');
    await expect(tab).toHaveText('Export');
    await expect.poll(async () => (await tab.boundingBox())!.x + (await tab.boundingBox())!.width).toBeLessThanOrEqual(390);
    expect((await tab.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  });
});
