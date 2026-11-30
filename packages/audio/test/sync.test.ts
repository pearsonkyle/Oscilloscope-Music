import { describe, expect, it } from 'vitest';
import { DEFAULT_SYNTH, lissajous, parsePattern } from '@phosphor/core';
import { createRing, ringReadDelayed, ringWrite } from '../src/ring.js';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable } from '../src/synth.js';

describe('picture delay (output latency compensation)', () => {
  it('returns frames `delay` behind the writer, each exactly once and in order', () => {
    const ring = createRing(64);
    const out = new Float32Array(64 * 3);
    const seen: number[] = [];
    let next = 0;
    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < 7; i++) ringWrite(ring, next++, 0, 1);
      const n = ringReadDelayed(ring, out, 64, 10);
      for (let i = 0; i < n; i++) seen.push(out[i * 3]!);
    }
    expect(seen).toEqual(Array.from({ length: 60 }, (_, i) => i));
    expect(ringReadDelayed(ring, out, 64, 10)).toBe(0);
    expect(ringReadDelayed(ring, out, 64, 0)).toBe(10);
  });

  it('skips the oldest frames when the reader falls behind, and clamps silly delays', () => {
    const ring = createRing(64);
    const out = new Float32Array(8 * 3);
    for (let i = 0; i < 50; i++) ringWrite(ring, i, 0, 1);
    expect(ringReadDelayed(ring, out, 8, 4)).toBe(8);
    expect(out[0]).toBe(38);
    expect(out[7 * 3]).toBe(45);
    for (let i = 50; i < 120; i++) ringWrite(ring, i, 0, 1);
    const n = ringReadDelayed(ring, new Float32Array(64 * 3), 64, 1e9);
    expect(n).toBe(32); // delay clamps to half the ring, and only valid frames come back
  });
});

/** Zero crossings per second of a channel: a rate-independent pitch estimate. */
function pitchHz(a: Float32Array, sr: number): number {
  let c = 0;
  for (let i = 1; i < a.length; i++) if (a[i - 1]! < 0 && a[i]! >= 0) c++;
  return (c * sr) / a.length;
}

describe('device sample rates', () => {
  for (const sr of [44100, 48000, 96000]) {
    it(`pitch and step timing are the same in seconds at ${sr} Hz`, () => {
      const v = createSeqVoice(sr, 3);
      setSeqVoiceTable(v, lissajous(Math.round(sr / 220), 1, 1, Math.PI / 2));
      const n = sr; // one second
      const out = { l: new Float32Array(n), r: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), vz: new Float32Array(n) };
      // 120 BPM: a note every 4 steps = every 0.5 s.
      const seq = { steps: parsePattern('A3 . . .'), gate: 0.5 };
      const synth = { ...DEFAULT_SYNTH, decay: 0.05, sustain: 1, release: 0.005 };
      for (let o = 0; o < n; o += 128) renderSeqVoice(v, { seq, synth, baseFreq: 220, gain: 1 }, { bpm: 120, sample: o, playing: true }, out, o, Math.min(128, n - o));
      // Note sounds for half a step (62.5 ms) from 0 s and from 0.5 s; silent in between.
      const at = (sec: number) => Math.abs(out.l[Math.round(sec * sr)]!) + Math.abs(out.r[Math.round(sec * sr)]!);
      const loud = (from: number, to: number) => Math.max(...Array.from({ length: 50 }, (_, i) => at(from + ((to - from) * i) / 50)));
      expect(loud(0.01, 0.06)).toBeGreaterThan(0.5);
      expect(loud(0.2, 0.45)).toBeLessThan(0.01);
      expect(loud(0.51, 0.56)).toBeGreaterThan(0.5);
      expect(pitchHz(out.l.subarray(Math.round(0.005 * sr), Math.round(0.06 * sr)), sr)).toBeGreaterThan(200);
      expect(pitchHz(out.l.subarray(Math.round(0.005 * sr), Math.round(0.06 * sr)), sr)).toBeLessThan(240);
    });
  }
});
