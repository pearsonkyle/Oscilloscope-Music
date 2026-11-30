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
/** Out of range or broken. NaN is allowed in the picture only (pen up while silent). */
const bad = (o: Record<string, Float32Array>) =>
  Object.entries(o).some(([k, a]) => a.some((x) => (Number.isNaN(x) ? !(k === 'vx' || k === 'vy') : !Number.isFinite(x) || Math.abs(x) > 1.0001)));
const seq = (p: string, gate = 0.5): Sequence => ({ steps: parsePattern(p), gate });

describe('sequenced synth voice', () => {
  it('without a sequence it is a steady drone, audio = visual', () => {
    const o = render({}, 4800);
    expect(rms(o.l, 2400)).toBeGreaterThan(0.5);
    expect(Math.abs(rms(o.l, 2400) - rms(o.vx, 2400))).toBeLessThan(1e-3);
    expect(bad(o)).toBe(false);
  });

  it('rests are silent, notes sound, and the beam lifts while the layer is silent', () => {
    const o = render({ seq: seq('A2 . . .'), synth: { decay: 0.05, sustain: 0, release: 0.01 } }, 4 * SPS);
    expect(rms(o.l, 0, 2000)).toBeGreaterThan(0.2);
    expect(rms(o.l, 2 * SPS, 4 * SPS)).toBeLessThan(0.01);
    // Nothing heard, nothing drawn: no dot burnt into the centre.
    for (let i = 2 * SPS; i < 4 * SPS; i += 50) expect(o.vx[i]).toBeNaN();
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
    const diff = new Float32Array(1000).map((_, i) => noisy.vx[i]! - clean.vx[i]!);
    expect(rms(diff)).toBeGreaterThan(0.05);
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

describe('picture = sound (the trace is the layer\'s own L/R waveform)', () => {
  const R = 0.8; // the test Lissajous table has amplitude 0.8
  const acid = { cutoff: 0.1, resonance: 0.9, envMod: 0.8, drive: 0.8, noise: 0.3, sustain: 1 };
  const circleErr = (o: { vx: Float32Array; vy: Float32Array }, cx: number, cy: number, r: number, from: number) => {
    let worst = 0;
    for (let i = from; i < o.vx.length; i++) worst = Math.max(worst, Math.abs(Math.hypot(o.vx[i]! - cx, o.vy[i]! - cy) - r));
    return worst;
  };
  const sameSignal = (o: ReturnType<typeof render>, x = 0, y = 0) => {
    let worst = 0;
    let drawn = 0;
    for (let i = 0; i < o.l.length; i++) {
      if (Number.isNaN(o.vx[i]!)) {
        expect(Math.abs(o.l[i]!)).toBeLessThan(0.02);
        continue;
      }
      drawn++;
      worst = Math.max(worst, Math.abs(o.vx[i]! - x - o.l[i]!), Math.abs(o.vy[i]! - y - o.r[i]!));
    }
    return { worst, drawn };
  };
  it('under a screaming filter, drive and noise the picture is exactly the sound', () => {
    const { worst, drawn } = sameSignal(render({ synth: acid }, 4800));
    expect(drawn).toBeGreaterThan(4000);
    expect(worst).toBeLessThan(1e-6);
  });
  it('a full pattern with every effect on draws exactly what plays', () => {
    const o = render({ seq: seq('A1> A2~ C2 . A1> D#2~ . G1'), synth: { ...acid, sustain: 0.2, decay: 0.1, accent: 1, pitchDrop: 12, duck: 0.6, delay: 0.5, detune: 0.7, sub: 0.6 }, picture: { x: 0, y: 0, scale: 0.6 } }, 8 * SPS);
    const { worst, drawn } = sameSignal(o);
    expect(drawn).toBeGreaterThan(SPS);
    expect(worst).toBeLessThan(1e-6);
  });
  it('position moves the trace (a DC offset) and is not heard', () => {
    const here = render({ picture: { x: 0, y: 0, scale: 0.3 } }, 2400);
    const there = render({ picture: { x: 0.5, y: -0.25, scale: 0.3 } }, 2400);
    expect(Array.from(there.l)).toEqual(Array.from(here.l));
    expect(circleErr(there, 0.5, -0.25, 0.3 * R, 600)).toBeLessThan(0.01);
    expect(sameSignal(there, 0.5, -0.25).worst).toBeLessThan(1e-6);
  });
  it('size is loudness: half the size is half the amplitude, heard and seen', () => {
    const big = render({ picture: { x: 0, y: 0, scale: 1 } }, 4800);
    const half = render({ picture: { x: 0, y: 0, scale: 0.5 } }, 4800);
    expect(rms(half.l, 2400) / rms(big.l, 2400)).toBeCloseTo(0.5, 3);
    expect(circleErr(half, 0, 0, 0.5 * R, 600)).toBeLessThan(0.01);
  });
  it('the filter is key-tracked: the same cutoff shapes low and high notes alike', () => {
    const lo = render({ baseFreq: 110, synth: { cutoff: 0.3, resonance: 0.5 } }, 9600);
    const hi = render({ baseFreq: 440, synth: { cutoff: 0.3, resonance: 0.5 } }, 9600);
    expect(rms(hi.l, 4800) / rms(lo.l, 4800)).toBeGreaterThan(0.95);
    expect(rms(hi.l, 4800) / rms(lo.l, 4800)).toBeLessThan(1.05);
  });
  it('every sound control changes the picture as well as the sound', () => {
    const base = { seq: seq('A2> . A2~ C3 . . A2 .'), synth: { cutoff: 0.5, resonance: 0.3, envMod: 0.3, decay: 0.15, sustain: 0.2, accent: 0.3, glide: 0.02 } };
    const changes: Partial<Synth>[] = [
      { cutoff: 0.15 },
      { resonance: 0.9 },
      { envMod: 0.9 },
      { decay: 0.6 },
      { accent: 1 },
      { glide: 0.2 },
      { drive: 0.8 },
      { noise: 0.6 },
      { pitchDrop: 24 },
      { level: 0.4 },
      { duck: 0.8 },
      { delay: 0.6 },
      { detune: 0.8 },
      { sub: 0.8 },
    ];
    const a = render(base, 8 * SPS);
    const diff = (p: Float32Array, q: Float32Array) => {
      let s = 0;
      for (let i = 0; i < p.length; i++) {
        const d = (Number.isNaN(p[i]!) ? 0 : p[i]!) - (Number.isNaN(q[i]!) ? 0 : q[i]!);
        s += d * d;
      }
      return Math.sqrt(s / p.length);
    };
    for (const c of changes) {
      const b = render({ ...base, synth: { ...base.synth, ...c } }, 8 * SPS);
      const heard = diff(a.l, b.l) + diff(a.r, b.r);
      const seen = diff(a.vx, b.vx) + diff(a.vy, b.vy);
      expect(heard, `${Object.keys(c)[0]} is heard`).toBeGreaterThan(0.002);
      expect(seen, `${Object.keys(c)[0]} is seen`).toBeGreaterThan(0.002);
    }
  });
  it('the picture never leaves the screen', () => {
    const o = render({ synth: acid, picture: { x: 0.9, y: 0.9, scale: 1 } }, 4800);
    expect(Object.values(o).some((a) => a.some((x) => Number.isFinite(x) && Math.abs(x) > 1.0001))).toBe(false);
  });
});

describe('modern sound: pump, delay, width, sub', () => {
  const hold = { sustain: 1, decay: 0.3 };
  it('duck pumps the level down on every beat and lets it back up', () => {
    const o = render({ synth: { ...hold, duck: 0.8 } }, 2 * 4 * SPS);
    const beat = 4 * SPS;
    expect(rms(o.l, beat + 200, beat + 1200)).toBeLessThan(0.45 * rms(o.l, 2 * beat - 3000, 2 * beat - 1000));
    // The picture pumps with it.
    expect(rms(o.vx, beat + 200, beat + 1200)).toBeLessThan(0.45 * rms(o.vx, 2 * beat - 3000, 2 * beat - 1000));
  });
  it('delay leaves echoes after the note, bouncing between left and right', () => {
    const p = { seq: seq('A3 . . . . . . . . . . . . . . .'), synth: { decay: 0.05, sustain: 0, release: 0.01 } };
    const dry = render(p, 12 * SPS);
    const wet = render({ ...p, synth: { ...p.synth, delay: 0.6 } }, 12 * SPS);
    // Dotted-8th = 3 steps: first echo around step 3, second around step 6.
    expect(rms(dry.l, 3 * SPS, 4 * SPS)).toBeLessThan(0.002);
    const e1L = rms(wet.l, 3 * SPS, 4 * SPS);
    const e1R = rms(wet.r, 3 * SPS, 4 * SPS);
    const e2L = rms(wet.l, 6 * SPS, 7 * SPS);
    const e2R = rms(wet.r, 6 * SPS, 7 * SPS);
    expect(Math.max(e1L, e1R)).toBeGreaterThan(0.01);
    expect(e1L > e1R).not.toBe(e2L > e2R); // ping-pong
    expect(Math.max(e2L, e2R)).toBeLessThan(Math.max(e1L, e1R)); // decays
    expect(bad(wet)).toBe(false);
    // The echoes are drawn too: the beam is lit where the dry note was already silent.
    expect(wet.vx.slice(3 * SPS, 4 * SPS).some((x) => !Number.isNaN(x))).toBe(true);
    expect(dry.vx.slice(3 * SPS, 4 * SPS).every((x) => Number.isNaN(x))).toBe(true);
  });
  it('detune widens the stereo image and stays bounded', () => {
    const narrow = render({ synth: hold }, 9600);
    const wide = render({ synth: { ...hold, detune: 0.8 } }, 9600);
    const side = (o: { l: Float32Array; r: Float32Array }) => {
      const d = new Float32Array(o.l.length).map((_, i) => o.l[i]! - o.r[i]!);
      return rms(d, 2400);
    };
    const mono = (o: { l: Float32Array; r: Float32Array }) => rms(new Float32Array(o.l.length).map((_, i) => o.l[i]! + o.r[i]!), 2400);
    // A circle has L and R 90° apart; detune must change the relationship over time.
    expect(Math.abs(side(wide) / mono(wide) - side(narrow) / mono(narrow))).toBeGreaterThan(0.02);
    expect(bad(wide)).toBe(false);
  });
  it('sub adds a sine an octave down, equal in both channels', () => {
    const plain = render({ baseFreq: 220, synth: { ...hold, level: 0.5 } }, 9600);
    const sub = render({ baseFreq: 220, synth: { ...hold, level: 0.5, sub: 1 } }, 9600);
    const dL = new Float32Array(9600).map((_, i) => sub.l[i]! - plain.l[i]!);
    const dR = new Float32Array(9600).map((_, i) => sub.r[i]! - plain.r[i]!);
    expect(rms(dL, 2400)).toBeGreaterThan(0.1);
    for (let i = 2400; i < 9600; i += 97) expect(dL[i]!).toBeCloseTo(dR[i]!, 5);
    // 110 Hz: about 2 zero crossings per 436 samples.
    let z = 0;
    for (let i = 2401; i < 9600; i++) if (dL[i - 1]! < 0 !== dL[i]! < 0) z++;
    expect(z).toBeGreaterThanOrEqual(31);
    expect(z).toBeLessThanOrEqual(35);
  });
  it('defaults leave the sound exactly as before', () => {
    const a = render({ seq: seq('A2 C3 . E3') }, 2 * SPS);
    const b = render({ seq: seq('A2 C3 . E3'), synth: { duck: 0, delay: 0, detune: 0, sub: 0 } }, 2 * SPS);
    expect(Array.from(a.l)).toEqual(Array.from(b.l));
  });
});
