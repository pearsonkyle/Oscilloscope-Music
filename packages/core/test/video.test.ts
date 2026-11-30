import { describe, expect, it } from 'vitest';
import {
  VIDEO_FORMATS,
  formatSize,
  layoutFrame,
  frameSampleRange,
  frameCount,
  freqToNote,
  spectrumBands,
  DEFAULT_VIDEO,
  ProjectSchema,
  createProject,
  demoProject,
  CommandBus,
  memoryStore,
  createRegistry,
  coreTools,
  ToolError,
  SCHEMA_VERSION,
  type Rect,
  type VideoFormatId,
} from '../src/index.js';

const inside = (a: Rect, b: Rect) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
const ALL_ON = { title: true, legend: true, noteRoll: true, spectrum: true, progress: true };

describe('video formats', () => {
  it('has portrait, square, feed and landscape at the right aspect ratios', () => {
    expect(formatSize('portrait_9x16', 1080)).toEqual({ width: 1080, height: 1920 });
    expect(formatSize('feed_4x5', 1080)).toEqual({ width: 1080, height: 1350 });
    expect(formatSize('square_1x1', 1080)).toEqual({ width: 1080, height: 1080 });
    expect(formatSize('landscape_16x9', 1080)).toEqual({ width: 1920, height: 1080 });
    expect(formatSize('portrait_9x16', 720)).toEqual({ width: 720, height: 1280 });
  });
  it('sizes are even (H.264 needs even dimensions)', () => {
    for (const id of Object.keys(VIDEO_FORMATS) as VideoFormatId[])
      for (const short of [480, 720, 1080]) {
        const s = formatSize(id, short);
        expect(s.width % 2).toBe(0);
        expect(s.height % 2).toBe(0);
      }
  });
});

describe('frame layout', () => {
  for (const id of Object.keys(VIDEO_FORMATS) as VideoFormatId[]) {
    it(`${id}: every element is inside the safe area and nothing overlaps`, () => {
      const size = formatSize(id, 1080);
      const L = layoutFrame(id, size, ALL_ON);
      const frame = { x: 0, y: 0, w: size.width, h: size.height };
      expect(inside(L.safe, frame)).toBe(true);
      const parts = [L.scope, L.title, L.legend, L.noteRoll, L.spectrum, L.progress].filter((r): r is Rect => r !== null);
      expect(parts.length).toBe(6);
      for (const p of parts) expect(inside(p, L.safe)).toBe(true);
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) expect(overlaps(parts[i]!, parts[j]!)).toBe(false);
      expect(L.scope.w).toBeCloseTo(L.scope.h, 5); // the scope stays square
    });
  }
  it('portrait keeps clear of the platform UI (top 10%, bottom 18%)', () => {
    const L = layoutFrame('portrait_9x16', { width: 1080, height: 1920 }, ALL_ON);
    expect(L.safe.y).toBeGreaterThanOrEqual(192);
    expect(L.safe.y + L.safe.h).toBeLessThanOrEqual(1920 * 0.82);
  });
  it('the scope grows when overlays are off', () => {
    const on = layoutFrame('portrait_9x16', { width: 1080, height: 1920 }, ALL_ON);
    const off = layoutFrame('portrait_9x16', { width: 1080, height: 1920 }, { title: false, legend: false, noteRoll: false, spectrum: false, progress: false });
    expect(off.scope.w).toBeGreaterThan(on.scope.w);
    expect(off.title).toBeNull();
    expect(off.noteRoll).toBeNull();
  });
  it('landscape puts the note roll beside the scope', () => {
    const L = layoutFrame('landscape_16x9', { width: 1920, height: 1080 }, ALL_ON);
    expect(L.noteRoll!.x).toBeGreaterThanOrEqual(L.scope.x + L.scope.w);
  });
});

describe('frame timing', () => {
  it('frame sample ranges are contiguous and sum to the whole duration', () => {
    const sr = 48000;
    const fps = 30;
    const n = frameCount(2, fps);
    expect(n).toBe(60);
    let next = 0;
    for (let i = 0; i < n; i++) {
      const [a, b] = frameSampleRange(i, fps, sr);
      expect(a).toBe(next);
      expect(b - a).toBe(1600);
      next = b;
    }
    expect(next).toBe(2 * sr);
  });
  it('handles rates that do not divide evenly (44.1 kHz at 60 fps)', () => {
    let total = 0;
    for (let i = 0; i < 60; i++) {
      const [a, b] = frameSampleRange(i, 60, 44100);
      expect(b - a === 735).toBe(true);
      total += b - a;
    }
    expect(total).toBe(44100);
    const [a, b] = frameSampleRange(0, 24, 44100);
    expect(b - a).toBe(1838);
  });
});

describe('notes', () => {
  it('maps frequency to note name, MIDI number and cents', () => {
    expect(freqToNote(440)).toEqual({ name: 'A4', midi: 69, cents: 0 });
    expect(freqToNote(110)).toEqual({ name: 'A2', midi: 45, cents: 0 });
    expect(freqToNote(55)).toEqual({ name: 'A1', midi: 33, cents: 0 });
    expect(freqToNote(261.6256).name).toBe('C4');
    expect(freqToNote(233.08).name).toBe('A♯3');
    expect(freqToNote(445).cents).toBe(20);
  });
});

describe('spectrum', () => {
  it('a sine puts its energy in the band holding its frequency', () => {
    const sr = 48000;
    const x = new Float32Array(2048);
    for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * 1000 * i) / sr);
    const bands = spectrumBands(x, sr, 24);
    expect(bands.length).toBe(24);
    const peak = bands.indexOf(Math.max(...bands));
    // 24 log bands from 30 Hz to 16 kHz: find the band for 1 kHz.
    const edge = (k: number) => 30 * Math.pow(16000 / 30, k / 24);
    expect(edge(peak)).toBeLessThanOrEqual(1000);
    expect(edge(peak + 1)).toBeGreaterThan(1000);
    expect(bands.every((v) => v >= 0 && v <= 1)).toBe(true);
  });
  it('silence gives zeros, never NaN', () => {
    expect(spectrumBands(new Float32Array(1024), 48000, 16).every((v) => v === 0)).toBe(true);
  });
});

describe('video settings in the project', () => {
  it('new projects carry default video settings and the 0.2.0 schema', () => {
    expect(SCHEMA_VERSION).toBe('0.2.0');
    expect(createProject('x').video).toEqual(DEFAULT_VIDEO);
    expect(DEFAULT_VIDEO.format).toBe('portrait_9x16');
  });
  it('0.1.0 project files without video settings still load, with defaults', () => {
    const { video: _v, ...old } = demoProject();
    const p = ProjectSchema.parse({ ...old, schemaVersion: '0.1.0' });
    expect(p.video).toEqual(DEFAULT_VIDEO);
  });
  it('video_set changes settings through the bus, and undo restores them', () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    const reg = createRegistry(coreTools);
    const out = reg.call({ bus }, 'video_set', { format: 'landscape_16x9', fps: 60, overlays: { spectrum: false }, title: 'Acid Night' });
    expect(bus.state.video.format).toBe('landscape_16x9');
    expect(bus.state.video.fps).toBe(60);
    expect(bus.state.video.overlays.spectrum).toBe(false);
    expect(bus.state.video.overlays.title).toBe(true); // untouched toggles stay
    expect(bus.state.video.title).toBe('Acid Night');
    expect(out.historyId).toBeTypeOf('number');
    bus.undo();
    expect(bus.state.video).toEqual(DEFAULT_VIDEO);
  });
  it('video_set rejects bad values with a working example', () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    const reg = createRegistry(coreTools);
    expect(() => reg.call({ bus }, 'video_set', { format: 'vertical' })).toThrow();
    expect(() => reg.call({ bus }, 'video_set', { durationSec: 9999 })).toThrow();
    expect(() => reg.call({ bus }, 'video_set', {})).toThrow(ToolError);
  });
});
