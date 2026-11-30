import { expect, test } from '@playwright/test';
import { open } from './open';

test.describe('presets', () => {
  test('loading a preset swaps layers, shapes and tempo, and undo restores the demo', async ({ page }) => {
    await open(page, 'layers');
    await expect(page.getByTestId('layer-layer_bass')).toContainText('Bass');
    await page.getByTestId('preset-mushroom_garden').click();
    await expect(page.getByTestId('preset-mushroom_garden')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('layer-layer_bass')).toContainText('Rolling mushroom');
    await expect(page.getByTestId('layer-layer_bass')).toContainText('mushroom');
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('layer-layer_bass')).toContainText('Bass');
  });

  test('every preset loads and keeps the scope rendering', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await open(page, 'layers');
    await expect(page.getByTestId('fps-overlay')).toContainText('fps', { timeout: 20_000 });
    const frames = () => page.evaluate(() => (globalThis as unknown as { __phosphorFrames?: number }).__phosphorFrames ?? 0);
    for (const id of ['dune_runner', 'night_hunter', 'mushroom_garden', 'warehouse', 'drift_cowbell']) {
      await page.getByTestId(`preset-${id}`).click();
      const a = await frames();
      await expect.poll(frames, { timeout: 10_000 }).toBeGreaterThan(a + 2);
    }
    expect(errors).toEqual([]);
  });

  test('the acid line shows its 32-step pattern; tapping a step toggles it (undoable)', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-night_hunter').click();
    await page.getByTestId('layer-layer_bass').click();
    const steps = page.getByTestId('steps').getByRole('button');
    await expect(steps).toHaveCount(32);
    await expect(steps.nth(0)).toHaveAttribute('aria-label', 'Step 1: A1');
    await expect(steps.nth(3)).toHaveAttribute('aria-pressed', 'false');
    await steps.nth(3).click();
    await expect(steps.nth(3)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('undo').click();
    await expect(steps.nth(3)).toHaveAttribute('aria-pressed', 'false');
  });

  test('synth knobs edit the selected layer', async ({ page }) => {
    await open(page, 'layers');
    await page.getByTestId('preset-night_hunter').click();
    await page.getByTestId('layer-layer_bass').click();
    const res = page.getByLabel('resonance');
    await expect(res).toHaveValue('0.86');
    await res.fill('0.5');
    await expect(res).toHaveValue('0.5');
  });

  test('play starts the song through the worklet without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await open(page, 'layers');
    await page.getByTestId('preset-dune_runner').click();
    await page.getByTestId('audio-toggle').click();
    await expect(page.getByTestId('audio-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: live', { timeout: 10_000 });
    await expect(page.getByTestId('fps-overlay')).toContainText('scope-true');
    await page.getByTestId('signal-select').selectOption('studio');
    await expect(page.getByTestId('fps-overlay')).toContainText('studio');
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
});

test.describe('presets on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  test('preset row scrolls sideways inside the page and loads on tap', async ({ page }) => {
    await open(page, 'layers');
    const bar = page.getByRole('navigation', { name: 'Presets' });
    const b = (await bar.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    await page.getByTestId('preset-drift_cowbell').scrollIntoViewIfNeeded();
    await page.getByTestId('preset-drift_cowbell').tap();
    await expect(page.getByTestId('preset-drift_cowbell')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
