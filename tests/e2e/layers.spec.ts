import { open } from './open';
import { expect, test, type Page } from '@playwright/test';

const stats = (page: Page) => page.evaluate(() => (globalThis as unknown as { __phosphorStats?: Record<string, number | string | boolean> }).__phosphorStats);

/** Fraction of viewport pixels that are clearly lit (beam drawn). */
async function litFraction(page: Page): Promise<number> {
  // Hide the HUD text so only beam light is counted.
  const shot = await page.getByTestId('scope-viewport').screenshot({ mask: [page.getByTestId('fps-overlay')], maskColor: '#000000' });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! + d[i + 1]! + d[i + 2]! > 150) lit++;
    return lit / (d.length / 4);
  }, shot.toString('base64'));
}

test('cross-origin isolated, renderer up, 4 layers drawn with FPS overlay', async ({ page }) => {
  await open(page, 'layers');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await expect(page.getByTestId('fps-overlay')).toContainText(/fps .*(webgpu|webgl2)/, { timeout: 20_000 });
  await page.waitForTimeout(1500);
  const s = await stats(page);
  expect(s?.segments as number).toBeGreaterThan(0);
  expect(await litFraction(page)).toBeGreaterThan(0.005);
  test.info().annotations.push({ type: 'fps', description: JSON.stringify(s) });
});

test('hiding all layers clears the scope (persistence decays)', async ({ page }) => {
  await open(page, 'layers');
  await expect(page.getByTestId('fps-overlay')).toContainText('fps', { timeout: 20_000 });
  for (const id of ['layer_drums', 'layer_bass', 'layer_vocals', 'layer_other']) {
    await page.getByTestId(`layer-${id}`).click();
    await page.getByRole('checkbox', { name: /^visible$/ }).or(page.locator('label.field:has-text("visible") input')).first().uncheck();
  }
  await page.waitForTimeout(2500);
  expect(await litFraction(page)).toBeLessThan(0.002);
});

test('UI edits go through the command bus and undo', async ({ page }) => {
  await open(page, 'layers');
  await page.getByTestId('layer-layer_bass').click();
  await page.getByTestId('color-input').fill('#ff00ff');
  await expect(page.getByTestId('color-value')).toHaveText('#ff00ff');
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('color-value')).toHaveText('#00d8ff');
});

test('Suggest look measures the layer, offers looks and applies one undoably', async ({ page }) => {
  await open(page, 'layers');
  await page.getByTestId('layer-layer_drums').click();
  await page.getByTestId('suggest-look').click();
  await expect(page.getByTestId('look-summary')).toContainText(/sounds .*\(from (its pattern|the imported track)\)/);
  const options = page.getByRole('group', { name: 'Suggested looks' }).getByRole('button');
  await expect(options).toHaveCount(3);
  const before = await page.getByTestId('layer-layer_drums').textContent();
  // Any look but the 1:1 ring the demo drums already use changes the shape label.
  await page.locator('.look-options button:not([data-testid="look-pulse_ring"])').first().click();
  await expect(page.getByTestId('layer-layer_drums')).not.toHaveText(before ?? '');
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('layer-layer_drums')).toHaveText(before ?? '');
});

test('live audio feeds the scope through the SharedArrayBuffer ring', async ({ page }) => {
  await open(page, 'layers');
  await expect(page.getByTestId('fps-overlay')).toContainText('fps', { timeout: 20_000 });
  await page.getByTestId('audio-toggle').click();
  await expect(page.getByTestId('fps-overlay')).toContainText('audio: live', { timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(await litFraction(page)).toBeGreaterThan(0.005);
});

for (const vp of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  for (const p of ['import', 'stems', 'layers', 'scene', 'sequencer', 'story', 'render', 'export']) {
    test(`page ${p} renders at ${vp.width}x${vp.height}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize(vp);
      await open(page, p);
      await expect(page.locator('.sitebar')).toBeVisible();
      await page.waitForTimeout(p === 'layers' ? 1500 : 300);
      await page.screenshot({ path: test.info().outputPath(`${p}-${vp.width}x${vp.height}.png`) });
      expect(errors).toEqual([]);
    });
  }
}
