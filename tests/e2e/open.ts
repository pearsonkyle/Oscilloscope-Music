import { expect, type Page } from '@playwright/test';

/**
 * Open a page by hash relative to baseURL (works at / and under a project-page path such as
 * /Oscilloscope-Music/). On static hosts the COI service worker reloads once to become
 * cross-origin isolated, so wait for isolation, tolerating that reload.
 */
export async function open(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash}`);
  await expect
    .poll(async () => page.evaluate(() => crossOriginIsolated).catch(() => false), { timeout: 20_000 })
    .toBe(true);
  await page.locator('.sitebar').waitFor();
}
