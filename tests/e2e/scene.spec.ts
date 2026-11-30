import { expect, test } from '@playwright/test';
import { open } from './open';

test.describe('scene editor', () => {
  test('layouts place every layer, undoably', async ({ page }) => {
    await open(page, 'scene');
    await page.getByTestId('layout-grid').click();
    await expect(page.getByTestId('pos-layer_drums')).toHaveText('-0.50, 0.50');
    await expect(page.getByTestId('pos-layer_other')).toHaveText('0.50, -0.50');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('pos-layer_drums')).toHaveText('0.00, 0.00');
  });

  test('dragging a handle moves the layer, and the whole drag is one undo step', async ({ page }) => {
    await open(page, 'scene');
    await page.getByTestId('layout-grid').click();
    const handle = page.getByTestId('move-layer_bass');
    const box = (await handle.boundingBox())!;
    const stage = (await page.getByTestId('scene-handles').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2 - (i * stage.width) / 40, box.y + box.height / 2 + (i * stage.height) / 40);
    await page.mouse.up();
    const moved = await page.getByTestId('pos-layer_bass').textContent();
    expect(moved).not.toBe('0.50, 0.50');
    const [x, y] = moved!.split(',').map(Number);
    expect(x!).toBeLessThan(0.3);
    expect(y!).toBeLessThan(0.3);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('pos-layer_bass')).toHaveText('0.50, 0.50');
  });

  test('dragging the ring knob resizes (size is volume)', async ({ page }) => {
    await open(page, 'scene');
    await page.getByTestId('layout-grid').click();
    const size = page.getByLabel('Drums size');
    await expect(size).toHaveValue('0.45');
    const knob = (await page.getByTestId('size-layer_drums').boundingBox())!;
    const c = (await page.getByTestId('move-layer_drums').boundingBox())!;
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move((knob.x + c.x) / 2 + c.width / 4, (knob.y + c.y) / 2 + c.height / 4, { steps: 5 });
    await page.mouse.up();
    expect(Number(await size.inputValue())).toBeLessThan(0.35);
  });
});

test.describe('scene editor on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('fits the width and lays out by tap', async ({ page }) => {
    await open(page, 'scene');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByTestId('layout-row').tap();
    await expect(page.getByTestId('pos-layer_drums')).toHaveText('-0.66, 0.00');
  });
});
