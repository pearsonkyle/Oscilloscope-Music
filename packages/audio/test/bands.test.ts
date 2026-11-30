import { describe, expect, it } from 'vitest';
import { createTrackBands, renderTrackBands, BAND_EDGES_HZ, type TrackBandParams } from '../src/bands.js';

const SR = 48000;
const sine = (hz: number, n: number, amp = 0.5, phase = 0) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR + phase));
const rms = (a: Float32Array, from = 0, to = a.length) => {
  let s = 0;
  let n = 0;
  for (let i = from; i < to; i++) {
    if (Number.isNaN(a[i]!)) continue;
    s += a[i]! * a[i]!;
    n++;
  }
  return Math.sqrt(s / Math.max(1, n));
};

function run(inL: Float32Array, inR: Float32Array, p: TrackBandParams, layers = 4, block = 128) {
  const st = createTrackBands(SR, layers);
  const n = inL.length;
  const out = { l: new Float32Array(n), r: new Float32Array(n), layers: Array.from({ length: layers }, () => ({ vx: new Float32Array(n), vy: new Float32Array(n), flag: new Uint8Array(n) })) };
  for (let o = 0; o < n; o += block) renderTrackBands(st, p, inL, inR, o, Math.min(block, n - o), out, o);
  return out;
}
const params = (gains: number[], owners = [0, 1, 2, 3], pos: [number, number][] = gains.map(() => [0, 0])): TrackBandParams => ({ owners: Int8Array.from(owners), gains: Float32Array.from(gains), x: Float32Array.from(pos.map((p) => p[0])), y: Float32Array.from(pos.map((p) => p[1])) });

describe('imported track: each layer plots its band of the track (ADR 0016)', () => {
  it('at full size the bands add back up to the track exactly', () => {
    const n = 9600;
    const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.01) * 0.3 + Math.sin(i * 0.9) * 0.2 + ((i * 7919) % 13) / 60 - 0.1);
    const r = Float32Array.from({ length: n }, (_, i) => Math.cos(i * 0.03) * 0.4 + Math.sin(i * 0.4) * 0.1);
    const o = run(l, r, params([1, 1, 1, 1]));
    for (let i = 0; i < n; i++) {
      expect(o.l[i]!).toBeCloseTo(l[i]!, 5);
      expect(o.r[i]!).toBeCloseTo(r[i]!, 5);
    }
  });
  it('a low sine lands on the kick layer and a high one on the hats layer', () => {
    const low = run(sine(55, 9600), sine(55, 9600, 0.5, Math.PI / 2), params([1, 1, 1, 1]));
    const high = run(sine(8000, 9600), sine(8000, 9600), params([1, 1, 1, 1]));
    expect(rms(low.layers[0]!.vx, 4800)).toBeGreaterThan(0.3);
    expect(rms(low.layers[3]!.vx, 4800)).toBeLessThan(0.01);
    expect(rms(high.layers[3]!.vx, 4800)).toBeGreaterThan(0.3);
    expect(rms(high.layers[0]!.vx, 4800)).toBeLessThan(0.01);
    expect(BAND_EDGES_HZ).toHaveLength(3);
  });
  it('each trace is exactly what that layer adds to the sound (plus its position)', () => {
    const n = 4800;
    const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.02) * 0.4 + Math.sin(i * 0.5) * 0.3);
    const r = Float32Array.from({ length: n }, (_, i) => Math.cos(i * 0.02) * 0.4 - Math.sin(i * 0.7) * 0.2);
    const gains = [0.8, 0.5, 0.3, 1];
    const pos: [number, number][] = [[0, 0], [0.3, -0.2], [-0.5, 0.5], [0, 0]];
    const o = run(l, r, params(gains, [0, 1, 2, 3], pos));
    for (let i = 100; i < n; i++) {
      let sx = 0;
      let sy = 0;
      for (let k = 0; k < 4; k++) {
        const vx = o.layers[k]!.vx[i]!;
        if (Number.isNaN(vx)) continue;
        sx += vx - pos[k]![0];
        sy += o.layers[k]!.vy[i]! - pos[k]![1];
      }
      expect(sx).toBeCloseTo(o.l[i]!, 4);
      expect(sy).toBeCloseTo(o.r[i]!, 4);
    }
  });
  it('size is the band\'s volume: 0 mutes it and draws nothing', () => {
    const a = run(sine(55, 9600), sine(55, 9600), params([1, 1, 1, 1]));
    const b = run(sine(55, 9600), sine(55, 9600), params([0.5, 0.5, 0.5, 0.5]));
    const c = run(sine(55, 9600), sine(55, 9600), params([0, 0, 1, 1]));
    expect(rms(b.l, 4800) / rms(a.l, 4800)).toBeCloseTo(0.5, 3);
    expect(rms(b.layers[0]!.vx, 4800) / rms(a.layers[0]!.vx, 4800)).toBeCloseTo(0.5, 3);
    expect(rms(c.l, 4800)).toBeLessThan(0.25 * rms(a.l, 4800));
    expect(c.layers[0]!.vx.slice(4800).every((x) => Number.isNaN(x))).toBe(true);
  });
  it('a layer that owns two bands draws both; one with no band draws nothing', () => {
    const o = run(sine(55, 9600), sine(55, 9600), params([1, 1], [0, 0, 1, 1]), 2);
    expect(rms(o.layers[0]!.vx, 4800)).toBeGreaterThan(0.3);
    const p = run(sine(55, 9600), sine(55, 9600), params([1, 1, 1], [0, 0, 1, 1]), 3);
    expect(p.layers[2]!.vx.every((x) => Number.isNaN(x))).toBe(true);
  });
  it('the picture stays on screen and the sound stays bounded', () => {
    const loud = Float32Array.from({ length: 4800 }, (_, i) => (i % 2 ? 1 : -1));
    const o = run(loud, loud, params([1, 1, 1, 1], [0, 1, 2, 3], [[0.9, 0.9], [0, 0], [0, 0], [-0.9, 0]]));
    for (const a of [o.l, o.r]) expect(a.every((x) => Math.abs(x) <= 1)).toBe(true);
    for (const L of o.layers) expect([...L.vx, ...L.vy].every((x) => Number.isNaN(x) || Math.abs(x) <= 1)).toBe(true);
  });
});
