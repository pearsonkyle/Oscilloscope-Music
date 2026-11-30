import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { open } from './open';

/** 16-bit stereo WAV: a 60 Hz kick on every beat and a noise hat between, generated here (no fixture files). */
function clickTrackWav(bpm: number, seconds: number, sr = 44100): Buffer {
  const n = Math.round(seconds * sr);
  const pcm = new Float32Array(n);
  const beat = (60 / bpm) * sr;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let b = 0; b * beat < n; b++) {
    const k0 = Math.round(b * beat);
    for (let i = 0; i < 4000 && k0 + i < n; i++) pcm[k0 + i]! += Math.sin((2 * Math.PI * 60 * i) / sr) * Math.exp(-i / 1400) * 0.8;
    const h0 = Math.round((b + 0.5) * beat);
    for (let i = 0; i < 1000 && h0 + i < n; i++) pcm[h0 + i]! += rnd() * Math.exp(-i / 250) * 0.3;
  }
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, pcm[i]!)) * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(v, 46 + i * 4);
  }
  return buf;
}

const importClick = async (page: Page, bpm = 126) => {
  await open(page, 'import');
  await page.getByTestId('rights').check();
  await page.getByTestId('track-file').setInputFiles({ name: 'My Club Track.wav', mimeType: 'audio/wav', buffer: clickTrackWav(bpm, 10) });
  await expect(page.getByTestId('track-card')).toBeVisible({ timeout: 30_000 });
};

test.describe('track import', () => {
  test('needs the rights box, rejects non-audio, and reports why', async ({ page }) => {
    await open(page, 'import');
    await page.getByTestId('track-file').setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: clickTrackWav(120, 2) });
    await expect(page.getByRole('alert')).toContainText('rights');
    await page.getByTestId('rights').check();
    await page.getByTestId('track-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByRole('alert')).toContainText('not an audio file');
    await page.getByTestId('track-file').setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not really audio') });
    await expect(page.getByRole('alert')).toContainText('could not decode');
    await expect(page.getByTestId('track-card')).toHaveCount(0);
  });

  test('imports a track, detects its tempo, and nothing leaves the browser', async ({ page }) => {
    const uploads: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET') uploads.push(`${r.method()} ${r.url()}`);
    });
    await importClick(page, 126);
    await expect(page.getByTestId('track-card')).toContainText('My Club Track');
    await expect(page.getByTestId('track-card')).toContainText(/12[567] BPM detected/);
    await expect(page.getByLabel('Tempo')).toHaveValue(/12[567]/);
    expect(uploads).toEqual([]);
  });

  test('Layers plays the track and the picture follows it; removing it goes back to the preset song', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await importClick(page);
    await page.getByRole('button', { name: 'Open in Layers' }).click();
    await expect(page.getByTestId('track-chip')).toContainText('My Club Track');
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: track (stopped)', { timeout: 20_000 });
    await expect(page.getByTestId('audio-toggle')).toHaveText('▶ Play track');
    await page.getByTestId('audio-toggle').click();
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: track', { timeout: 10_000 });
    await expect(page.getByTestId('fps-overlay')).not.toContainText('stopped');
    await page.getByTestId('audio-toggle').click();
    await page.getByRole('button', { name: 'Remove imported track' }).click();
    await expect(page.getByTestId('track-chip')).toHaveCount(0);
    await expect(page.getByTestId('audio-toggle')).toHaveText('▶ Play');
    expect(errors).toEqual([]);
  });

  test('each layer draws its band of the track, and its size is that band\'s volume in what Play outputs', async ({ page }) => {
    await page.goto('./?debug#/import');
    await expect.poll(async () => page.evaluate(() => crossOriginIsolated).catch(() => false), { timeout: 20_000 }).toBe(true);
    await page.getByTestId('rights').check();
    await page.getByTestId('track-file').setInputFiles({ name: 'Kick Test.wav', mimeType: 'audio/wav', buffer: clickTrackWav(126, 10) });
    await expect(page.getByTestId('track-card')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Open in Layers' }).click();
    await page.getByTestId('layer-layer_drums').click();
    await expect(page.getByTestId('track-layer-panel')).toContainText('kick');
    await expect(page.getByLabel('size = band volume')).toHaveValue('1');
    await page.getByTestId('audio-toggle').click();
    await expect(page.getByTestId('fps-overlay')).toContainText('audio: track', { timeout: 10_000 });
    const level = async () =>
      page.evaluate(async () => {
        const scope = (globalThis as unknown as { __phosphorScope: { player: { outputRms(): number } } }).__phosphorScope;
        let s = 0;
        for (let i = 0; i < 30; i++) {
          s += scope.player.outputRms();
          await new Promise((r) => setTimeout(r, 50));
        }
        return s / 30;
      });
    await page.waitForTimeout(300);
    const full = await level();
    expect(full).toBeGreaterThan(0.005);
    await page.getByLabel('size = band volume').fill('0.1');
    await page.waitForTimeout(300);
    expect(await level()).toBeLessThan(full * 0.6);
  });

  test('video export uses the imported track as its soundtrack', async ({ page }) => {
    test.slow();
    await importClick(page);
    await page.getByRole('button', { name: 'Make a video' }).click();
    await expect(page.getByLabel('Start at')).toBeVisible();
    await page.getByLabel('Start at').fill('2');
    await page.getByLabel('Resolution').selectOption('720');
    await page.getByTestId('format-square_1x1').click();
    await page.getByTestId('duration-5').click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 170_000 }), page.getByTestId('export-video').click()]);
    expect(download.suggestedFilename()).toMatch(/^my-club-track-square-1x1\./);
    const bytes = await readFile((await download.path())!);
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
    expect((await input.getPrimaryVideoTrack())!.displayWidth).toBe(720);
    expect(await input.getPrimaryAudioTrack()).not.toBeNull();
    expect(await input.computeDuration()).toBeGreaterThan(4.8);
  });
});

test.describe('track import on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  test('import page fits and works by tap', async ({ page }) => {
    await importClick(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Open in Layers' }).tap();
    await expect(page.getByTestId('track-chip')).toBeVisible();
  });
});
