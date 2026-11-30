import { expect, test, type Page } from '@playwright/test';
import { open } from './open';

const loadAcid = async (page: Page) => {
  await open(page, 'layers');
  await page.getByTestId('preset-night_hunter').click();
  await page.locator('.sitebar nav').getByText('Sequencer').click();
  await page.getByTestId('seq-tab-layer_bass').click();
  await expect(page.getByTestId('roll')).toBeVisible();
};

test.describe('sequencer', () => {
  test('tap places and clears notes on the piano roll, undoably', async ({ page }) => {
    await loadAcid(page);
    const pattern = page.getByTestId('seq-pattern');
    const before = await pattern.inputValue();
    expect(before.startsWith('A1 A2~ A1 .')).toBe(true);
    // Step 4 (index 3) is a rest: put an E2 (MIDI 40) there.
    const cell = page.getByTestId('cell-3-40');
    await expect(cell).toHaveAttribute('aria-pressed', 'false');
    await cell.click();
    await expect(cell).toHaveAttribute('aria-pressed', 'true');
    await expect(pattern).toHaveValue(/^A1 A2~ A1 E2 /);
    await cell.click();
    await expect(cell).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(cell).toHaveAttribute('aria-pressed', 'true');
  });

  test('accent and slide modes flag steps; transpose and text edit the whole pattern', async ({ page }) => {
    await loadAcid(page);
    const pattern = page.getByTestId('seq-pattern');
    await page.getByTestId('mode-accent').click();
    await page.getByTestId('cell-0-33').click();
    await expect(pattern).toHaveValue(/^A1> /);
    await page.getByTestId('transpose-12').click();
    await expect(pattern).toHaveValue(/^A2> A3~ /);
    await pattern.fill('C2 . C3 . | C2 . G2 .');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(pattern).toHaveValue('C2 . C3 . C2 . G2 .');
    await expect(page.getByTestId('seq-length')).toHaveValue('8');
    await page.getByTestId('seq-length').selectOption('16');
    await expect(pattern).toHaveValue('C2 . C3 . C2 . G2 . C2 . C3 . C2 . G2 .');
    await pattern.fill('C2 X9');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('alert')).toContainText('X9');
  });

  test('plays the pattern through the worklet without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await loadAcid(page);
    await page.getByTestId('seq-play').click();
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: live', { timeout: 10_000 });
    await page.waitForTimeout(600);
    await expect(page.locator('.roll-cell.now').first()).toBeVisible();
    await page.getByTestId('seq-play').click();
    expect(errors).toEqual([]);
  });
});

test.describe('sequencer on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('fits the width; the roll scrolls sideways inside itself', async ({ page }) => {
    await loadAcid(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByTestId('cell-3-40').tap();
    await expect(page.getByTestId('cell-3-40')).toHaveAttribute('aria-pressed', 'true');
  });
});
