import { describe, expect, it } from 'vitest';
import { demoProject } from '@phosphor/core';
import { analyzeTrack, bandsAt, BANDS, FrameRenderer } from '../src/index.js';

const SR = 48000;

/** Kick (60 Hz burst) on every beat, hat (noise burst) on the offbeats. */
function clickTrack(bpm: number, seconds: number, opts = { kick: true, hat: true }): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const beat = (60 / bpm) * SR;
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let b = 0; b * beat < out.length; b++) {
    const k0 = Math.round(b * beat);
    if (opts.kick) for (let i = 0; i < 4800 && k0 + i < out.length; i++) out[k0 + i]! += Math.sin((2 * Math.PI * 60 * i) / SR) * Math.exp(-i / 1500) * 0.8;
    const h0 = Math.round((b + 0.5) * beat);
    if (opts.hat) for (let i = 0; i < 1200 && h0 + i < out.length; i++) out[h0 + i]! += rnd() * Math.exp(-i / 300) * 0.3;
  }
  return out;
}

describe('track analysis', () => {
  it('finds the tempo of a click track', () => {
    for (const bpm of [100, 128, 140]) {
      const a = analyzeTrack(clickTrack(bpm, 12), SR);
      expect(Math.abs(a.bpm - bpm), `bpm ${bpm} -> ${a.bpm}`).toBeLessThanOrEqual(1);
    }
  });

  it('kick energy lands in the kick band on the beat, hats in the high band off the beat', () => {
    const a = analyzeTrack(clickTrack(120, 8), SR);
    const on = bandsAt(a, 2.03); // just after a beat
    const off = bandsAt(a, 2.28); // just after an offbeat hat
    expect(on[BANDS.kick]!).toBeGreaterThan(0.6);
    expect(on[BANDS.high]!).toBeLessThan(0.3);
    expect(off[BANDS.high]!).toBeGreaterThan(0.5);
    expect(off[BANDS.kick]!).toBeLessThan(on[BANDS.kick]! * 0.6);
  });

  it('envelopes are 0..1, finite, and silence is zero', () => {
    const a = analyzeTrack(clickTrack(128, 6), SR);
    for (const band of a.bands) for (const v of band) expect(v >= 0 && v <= 1).toBe(true);
    const silent = analyzeTrack(new Float32Array(SR * 2), SR);
    expect(silent.bands.every((b) => b.every((v) => v === 0))).toBe(true);
    expect(silent.bpm).toBe(0);
    expect(bandsAt(silent, 99)).toEqual([0, 0, 0, 0]);
    expect(bandsAt(a, -1)).toEqual([0, 0, 0, 0]);
  });

  it('analyses a 3-minute track quickly', () => {
    const t = clickTrack(128, 180);
    const t0 = performance.now();
    analyzeTrack(t, SR);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('FrameRenderer following a track', () => {
  it('at full size the soundtrack is the track, and each layer draws its own band of it', () => {
    const layers = demoProject().layers.map((l) => ({ ...l, picture: { ...l.picture, x: 0, y: 0, scale: 1 } }));
    const left = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 55 * i) / SR) + 0.2 * Math.sin((2 * Math.PI * 6000 * i) / SR));
    const right = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.cos((2 * Math.PI * 55 * i) / SR) - 0.2 * Math.sin((2 * Math.PI * 6000 * i) / SR));
    const r = new FrameRenderer(layers, { sampleRate: SR, fps: 30, follow: { left, right, startSample: 12000 } });
    r.renderFrame(0);
    const f = r.renderFrame(1);
    const at = 12000 + 1600;
    for (let k = 0; k < f.frames; k += 37) {
      expect(f.left[k]).toBeCloseTo(left[at + k]!, 5);
      expect(f.right[k]).toBeCloseTo(right[at + k]!, 5);
    }
    const size = (xyz: Float32Array) => {
      let m = 0;
      for (let k = 0; k < f.frames * 3; k += 3) if (!Number.isNaN(xyz[k]!)) m = Math.max(m, Math.hypot(xyz[k]!, xyz[k + 1]!));
      return m;
    };
    const drums = layers.findIndex((l) => l.id.includes('drums'));
    const other = layers.findIndex((l) => l.id.includes('other'));
    expect(size(f.xyz[drums]!)).toBeGreaterThan(0.25); // the 55 Hz circle
    expect(size(f.xyz[other]!)).toBeGreaterThan(0.15); // the 6 kHz line
    // Sum of the traces = the soundtrack.
    for (let k = 0; k < f.frames; k += 41) {
      let sx = 0;
      for (const xyz of f.xyz) if (!Number.isNaN(xyz[k * 3]!)) sx += xyz[k * 3]!;
      expect(sx).toBeCloseTo(f.left[k]!, 4);
    }
  });
  it('a smaller layer is a quieter band: size turns that part of the track down', () => {
    const left = Float32Array.from({ length: SR }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 55 * i) / SR));
    const base = demoProject().layers.map((l) => ({ ...l, picture: { ...l.picture, scale: 1 } }));
    const quiet = base.map((l) => ({ ...l, picture: { ...l.picture, scale: 0.25 } }));
    const rms = (ls: typeof base) => {
      const f = new FrameRenderer(ls, { sampleRate: SR, fps: 30, follow: { left, right: left, startSample: 12000 } }).renderFrame(0);
      let s = 0;
      for (let k = 0; k < f.frames; k++) s += f.left[k]! ** 2;
      return Math.sqrt(s / f.frames);
    };
    expect(rms(quiet) / rms(base)).toBeCloseTo(0.25, 3);
  });
  it('past the end of the track the soundtrack is silence, not garbage', () => {
    const r = new FrameRenderer(demoProject().layers, { sampleRate: SR, fps: 30, follow: { left: new Float32Array(800).fill(0.5), right: new Float32Array(800).fill(0.5), startSample: 0 } });
    const f = r.renderFrame(0);
    expect(f.left[799]).toBeCloseTo(0.5, 6);
    expect(f.left[800]).toBeCloseTo(0, 9);
  });
});
