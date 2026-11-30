import { describe, expect, it } from 'vitest';
import { SEG_STRIDE, SegmentBuffer, decayFactor } from '../src/segments.js';

describe('SegmentBuffer', () => {
  it('turns N frames into N segments, chaining from the previous push', () => {
    const buf = new SegmentBuffer(16);
    buf.push(Float32Array.of(0, 0, 1, 1, 0, 1), 2);
    // First push: only one segment (no previous point yet).
    expect(buf.count).toBe(1);
    expect(Array.from(buf.data.subarray(0, SEG_STRIDE))).toEqual([0, 0, 1, 0, 1]);
    buf.clear();
    buf.push(Float32Array.of(1, 1, 0), 1);
    expect(buf.count).toBe(1);
    // chained from last point (1,0) of the previous push, z = min of both ends
    expect(Array.from(buf.data.subarray(0, SEG_STRIDE))).toEqual([1, 0, 1, 1, 0]);
  });
  it('keeps the newest segments when over capacity', () => {
    const buf = new SegmentBuffer(4);
    const frames = Float32Array.from({ length: 10 * 3 }, (_, i) => (i % 3 === 2 ? 1 : Math.floor(i / 3)));
    buf.push(frames, 10);
    expect(buf.count).toBe(4);
    expect(buf.data[(4 - 1) * SEG_STRIDE + 2]).toBe(9);
  });
  it('a NaN frame lifts the pen: nothing is drawn across it and the GPU buffer stays finite', () => {
    const buf = new SegmentBuffer(8);
    buf.push(Float32Array.of(0, 0, 1, Number.NaN, 0, 1, 1, 1, 1), 3);
    expect(buf.count).toBe(0);
    buf.push(Float32Array.of(0.5, 0.5, 1, Number.NaN, Number.NaN, 1, 0.2, 0.2, 1, 0.3, 0.3, 1), 4);
    expect(buf.count).toBe(2);
    expect([...buf.data.subarray(0, 4)].map((v) => +v.toFixed(2))).toEqual([1, 1, 0.5, 0.5]);
    expect([...buf.data.subarray(SEG_STRIDE, SEG_STRIDE + 4)].map((v) => +v.toFixed(2))).toEqual([0.2, 0.2, 0.3, 0.3]);
    for (const v of buf.data.subarray(0, buf.count * SEG_STRIDE)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('decayFactor', () => {
  it('is exp(-dt/tau), 0 for tau=0, and clamped', () => {
    expect(decayFactor(0.35, 1 / 60)).toBeCloseTo(Math.exp(-1 / 60 / 0.35), 10);
    expect(decayFactor(0, 1 / 60)).toBe(0);
    expect(decayFactor(1, -1)).toBe(1);
  });
});

import { FpsMeter } from '../src/fps.js';
describe('FpsMeter', () => {
  it('averages frame times', () => {
    const m = new FpsMeter(4);
    [16, 17, 16, 17].forEach((t) => m.tick(t));
    expect(m.fps).toBeCloseTo(1000 / 16.5, 5);
    expect(m.low).toBeCloseTo(1000 / 17, 5);
  });
});
