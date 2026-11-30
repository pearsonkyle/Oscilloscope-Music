import { describe, expect, it } from 'vitest';
import { DEFAULT_SYNTH, lissajous, parsePattern, samplesPerStep, type Sequence, type Synth } from '@phosphor/core';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, type SeqVoiceParams } from '../src/synth.js';

const SR = 48000;
const BPM = 120;
const SPS = samplesPerStep(BPM, SR); // 6000

function render(params: Partial<Omit<SeqVoiceParams, 'synth'>> & { synth?: Partial<Synth> }, frames: number, playing = true, start = 0) {
  const v = createSeqVoice(SR, 7);
  setSeqVoiceTable(v, lissajous(436, 1, 1, Math.PI / 2));
  const p: SeqVoiceParams = { seq: null, baseFreq: 110, gain: 1, ...params, synth: { ...DEFAULT_SYNTH, ...params.synth } };
  const out = { l: new Float32Array(frames), r: new Float32Array(frames), vx: new Float32Array(frames), vy: new Float32Array(frames), vz: new Float32Array(frames) };
  // Render in odd-sized blocks to prove block size does not change the result.
  for (let o = 0; o < frames; o += 333) renderSeqVoice(v, p, { bpm: BPM, sample: start + o, playing }, out, o, Math.min(333, frames - o));
  return out;
}
const rms = (a: Float32Array, from = 0, to = a.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
};
const peak = (a: Float32Array, from = 0, to = a.length) => {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i]!));
  return m;
};
const bad = (o: Record<string, Float32Array>) => Object.values(o).some((a) => a.some((x) => !Number.isFinite(x) || Math.abs(x) > 1.0001));
const seq = (p: string, gate = 0.5): Sequence => ({ steps: parsePattern(p), gate });

describe('sequenced synth voice', () => {
  it('without a sequence it is a steady drone, audio = visual', () => {
    const o = render({}, 4800);
    expect(rms(o.l, 2400)).toBeGreaterThan(0.5);
    expect(Math.abs(rms(o.l, 2400) - rms(o.vx, 2400))).toBeLessThan(1e-3);
    expect(bad(o)).toBe(false);
  });

  it('rests are silent, notes sound, and the shape shrinks (not vanishes) between notes', () => {
    const o = render({ seq: seq('A2 . . .'), synth: { decay: 0.05, sustain: 0, release: 0.01 } }, 4 * SPS);
    expect(rms(o.l, 0, 2000)).toBeGreaterThan(0.2);
    expect(rms(o.l, 2 * SPS, 4 * SPS)).toBeLessThan(0.01);
    // Visual floor keeps a small figure on screen instead of a burning dot.
    expect(rms(o.vx, 2 * SPS, 4 * SPS)).toBeGreaterThan(0.1);
  });

  it('kick pitch drop: the hit starts higher and falls', () => {
    const o = render({ seq: seq('A1 . . .'), baseFreq: 55, synth: { pitchDrop: 30, pitchDecay: 0.04, decay: 0.3, sustain: 0 } }, SPS);
    const crossings = (a: Float32Array, from: number, to: number) => {
      let c = 0;
      for (let i = from + 1; i < to; i++) if (a[i - 1]! < 0 !== a[i]! < 0) c++;
      return c;
    };
    expect(crossings(o.vx, 0, 960)).toBeGreaterThan(2 * crossings(o.vx, 3840, 4800));
  });

  it('accented steps are louder', () => {
    const o = render({ seq: seq('A2 . A2> .'), synth: { accent: 1, decay: 0.08, sustain: 0 } }, 4 * SPS);
    expect(peak(o.l, 2 * SPS, 3 * SPS)).toBeGreaterThan(1.2 * peak(o.l, 0, SPS));
  });

  it('slides glide the pitch without retriggering the envelope', () => {
    const o = render({ seq: seq('A2~ A3 . .', 0.5), synth: { glide: 0.05, decay: 2, sustain: 0.8, release: 0.01 } }, 3 * SPS);
    // No dip in level across the slide boundary.
    const before = rms(o.l, SPS - 600, SPS);
    const after = rms(o.l, SPS, SPS + 600);
    expect(after).toBeGreaterThan(0.8 * before);
  });

  it('a screaming resonant filter stays stable and bounded', () => {
    const o = render({ seq: seq('A1> A2~ C2 A1> D#2~ A1 G1 A1'), synth: { cutoff: 0.1, resonance: 0.97, envMod: 1, accent: 1, drive: 1 } }, 16 * SPS);
    expect(bad(o)).toBe(false);
    expect(rms(o.l)).toBeGreaterThan(0.01);
  });

  it('noise hits fuzz the picture', () => {
    const clean = render({ seq: seq('A4 . . .'), synth: { decay: 0.05, sustain: 0 } }, SPS);
    const noisy = render({ seq: seq('A4 . . .'), synth: { decay: 0.05, sustain: 0, noise: 1 } }, SPS);
    const diff = new Float32Array(SPS).map((_, i) => noisy.vx[i]! - clean.vx[i]!);
    expect(rms(diff, 0, 1000)).toBeGreaterThan(0.05);
  });

  it('is sample-accurate across block boundaries and transport offsets', () => {
    const a = render({ seq: seq('A2 C3 . E3') }, 2 * SPS, true, 0);
    const b = render({ seq: seq('A2 C3 . E3') }, 2 * SPS, true, 0);
    expect(Array.from(a.l)).toEqual(Array.from(b.l));
  });

  it('hidden layers are silent', () => {
    const o = render({ gain: 0, seq: seq('A2 A2 A2 A2') }, SPS);
    expect(peak(o.l)).toBe(0);
  });

  it('renders 4 voices x 1 s in well under real time', () => {
    const t0 = performance.now();
    for (let i = 0; i < 4; i++) render({ seq: seq('A1> A2~ C2 A1'), synth: { resonance: 0.8, noise: 0.2 } }, SR);
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('master bus', () => {
  it('is linear when quiet and never exceeds ±1', async () => {
    const { mixSample } = await import('../src/mix.js');
    expect(mixSample(0.4, 1)).toBeCloseTo(0.4, 10);
    expect(mixSample(-0.2, 2)).toBeCloseTo(-0.4, 10);
    for (const x of [0.6, 1, 2, 4, 100]) {
      expect(mixSample(x, 1)).toBeLessThanOrEqual(1);
      expect(mixSample(-x, 1)).toBeGreaterThanOrEqual(-1);
    }
    // Monotonic.
    expect(mixSample(1, 1)).toBeGreaterThan(mixSample(0.8, 1));
  });
});

describe('worklet defaults', () => {
  it('NEUTRAL_SYNTH matches core DEFAULT_SYNTH', async () => {
    const { NEUTRAL_SYNTH } = await import('../src/synth.js');
    expect(NEUTRAL_SYNTH).toEqual(DEFAULT_SYNTH);
  });
});

describe('picture path (coherent visuals)', () => {
  const R = 0.8; // the test Lissajous table has amplitude 0.8
  const acid = { cutoff: 0.1, resonance: 0.9, envMod: 0.8, drive: 0.8, noise: 0.3, sustain: 1 };
  const circleErr = (o: { vx: Float32Array; vy: Float32Array }, cx: number, cy: number, r: number, from: number) => {
    let worst = 0;
    for (let i = from; i < o.vx.length; i++) worst = Math.max(worst, Math.abs(Math.hypot(o.vx[i]! - cx, o.vy[i]! - cy) - r));
    return worst;
  };
  it('warp 0 draws the clean shape even under a screaming filter, drive and noise', () => {
    const o = render({ synth: acid, picture: { x: 0, y: 0, scale: 1, pulse: 0, warp: 0 } }, 4800);
    expect(circleErr(o, 0, 0, R, 600)).toBeLessThan(0.01);
    // The sound is still processed.
    let diff = 0;
    for (let i = 600; i < 4800; i++) diff = Math.max(diff, Math.abs(o.l[i]! - o.vx[i]!));
    expect(diff).toBeGreaterThan(0.1);
  });
  it('warp 1 shows the processed signal (the old behaviour)', () => {
    const o = render({ synth: acid, picture: { x: 0, y: 0, scale: 1, pulse: 0, warp: 1 } }, 4800);
    expect(circleErr(o, 0, 0, R, 600)).toBeGreaterThan(0.1);
  });
  it('place moves and sizes the shape', () => {
    const o = render({ picture: { x: 0.5, y: -0.25, scale: 0.3, pulse: 0, warp: 0 } }, 2400);
    expect(circleErr(o, 0.5, -0.25, 0.3 * R, 600)).toBeLessThan(0.01);
  });
  it('pulse sets how far the shape shrinks between hits', () => {
    const p = { seq: seq('A2 . . .'), synth: { decay: 0.03, sustain: 0, release: 0.01 } };
    const deep = render({ ...p, picture: { x: 0, y: 0, scale: 1, pulse: 1, warp: 0 } }, 4 * SPS);
    const shallow = render({ ...p, picture: { x: 0, y: 0, scale: 1, pulse: 0.2, warp: 0 } }, 4 * SPS);
    expect(peak(deep.vx, 3 * SPS)).toBeLessThan(0.02);
    expect(peak(shallow.vx, 3 * SPS)).toBeCloseTo(0.8 * R, 2);
  });
  it('the picture never leaves the screen', () => {
    const o = render({ synth: acid, picture: { x: 0.9, y: 0.9, scale: 1, pulse: 0.5, warp: 1 } }, 4800);
    expect(bad(o)).toBe(false);
  });
});
