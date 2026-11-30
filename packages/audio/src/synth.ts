// Types only: this module is bundled into the AudioWorklet, which must not pull in core's runtime.
import type { Sequence, Synth, Wavetable } from '@phosphor/core';
import { createVoice, setVoiceTable, type Voice } from './osci-dsp.js';

/**
 * Sequenced synth voice: the osci wavetable oscillator (so the beam still draws the layer's
 * shape) through an envelope, a resonant low-pass per axis (acid squelch bends the shape),
 * drive, a kick-style pitch sweep and noise bursts. Driven by an absolute sample clock, so the
 * worklet, the silent preview and the video exporter all produce identical output.
 * Allocation-free after creation.
 */
export interface SeqVoice {
  readonly osc: Voice;
  readonly sampleRate: number;
  env: number;
  /** 0 idle, 1 attack, 2 decay/sustain, 3 release. */
  stage: number;
  gateOffAt: number;
  freq: number;
  target: number;
  pitchEnv: number;
  accentOn: boolean;
  lastStep: number;
  rng: number;
  lx1: number;
  lx2: number;
  ly1: number;
  ly2: number;
  /** Detuned unison phases (up, down) and the sub-oscillator phase. */
  ph2: number;
  ph3: number;
  subPh: number;
  /** Ping-pong delay lines (allocated once; 1.5 s each). */
  readonly dl: Float32Array;
  readonly dr: Float32Array;
  dpos: number;
  /** Smoothed gain (5 ms), so a layer switched on or off by the story never clicks. -1 = not started. */
  gainS: number;
}

export interface SeqVoiceParams {
  readonly seq: Sequence | null;
  readonly synth: Synth;
  /** Drone pitch (no sequence, or transport stopped). */
  readonly baseFreq: number;
  /** 0 = hidden / muted. */
  readonly gain: number;
  /** How the layer is drawn. Omitted = full-screen, processed signal (schema 0.3.0 look). */
  readonly picture?: Picture;
  /**
   * Follow an external level (0..1) instead of the voice's own envelope: the shape is drawn
   * as a steady drone and its size tracks this value (imported tracks drive the picture).
   */
  readonly followLevel?: number;
}

/** Where and how a layer is drawn, independent of how it sounds. */
export interface Picture {
  /** Centre in scope space (-1..1) and size (1 = full screen). */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  /** 0 = steady size, 1 = shrinks to nothing between hits. */
  readonly pulse: number;
  /** 0 = clean drawn shape, 1 = the filtered / driven / noisy signal. */
  readonly warp: number;
}

const DEFAULT_PICTURE: Picture = { x: 0, y: 0, scale: 1, pulse: 0.7, warp: 1 };

export interface Transport {
  readonly bpm: number;
  /** Absolute sample index of the first frame rendered. */
  readonly sample: number;
  readonly playing: boolean;
}

export interface SeqVoiceOut {
  l: Float32Array;
  r: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  /** Optional per-sample flags for the scope multiplexer: FLAG_WRAP | FLAG_IDLE. */
  flag?: Uint8Array;
}

/** The oscillator finished one trace of the shape on this sample. */
export const FLAG_WRAP = 1;
/** The layer has nothing to draw on this sample (hidden, or shrunk to a point). */
export const FLAG_IDLE = 2;


/** Same values as core's DEFAULT_SYNTH (a test keeps them equal): an open, sustained drone. */
export const NEUTRAL_SYNTH: Synth = {
  cutoff: 1,
  resonance: 0,
  envMod: 0,
  attack: 0.002,
  decay: 0.3,
  sustain: 1,
  release: 0.05,
  accent: 0,
  glide: 0,
  drive: 0,
  pitchDrop: 0,
  pitchDecay: 0.05,
  noise: 0,
  level: 1,
  duck: 0,
  delay: 0,
  detune: 0,
  sub: 0,
};
const midiHz = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
const coef = (seconds: number, sr: number): number => 1 - Math.exp(-1 / Math.max(1, seconds * sr));

export function createSeqVoice(sampleRate: number, seed = 1): SeqVoice {
  return {
    osc: createVoice(sampleRate),
    sampleRate,
    env: 0,
    stage: 0,
    gateOffAt: -1,
    freq: 110,
    target: 110,
    pitchEnv: 0,
    accentOn: false,
    lastStep: -1,
    rng: seed >>> 0 || 1,
    lx1: 0,
    lx2: 0,
    ly1: 0,
    ly2: 0,
    ph2: 0.33,
    ph3: 0.71,
    subPh: 0,
    dl: new Float32Array(Math.ceil(sampleRate * 1.5)),
    dr: new Float32Array(Math.ceil(sampleRate * 1.5)),
    dpos: 0,
    gainS: -1,
  };
}

export function setSeqVoiceTable(v: SeqVoice, table: Wavetable, xfadeSamples = 256): void {
  setVoiceTable(v.osc, table, xfadeSamples);
}

/** Wavetable lookup with linear interpolation (normalised phase). */
const read = (arr: Float32Array, phase: number): number => {
  const n = arr.length;
  const f = phase * n;
  const i0 = Math.floor(f) % n;
  const t = f - Math.floor(f);
  return arr[i0]! + (arr[(i0 + 1) % n]! - arr[i0]!) * t;
};

function onStep(v: SeqVoice, seq: Sequence, step: number, stepStart: number, sps: number): void {
  const len = seq.steps.length;
  const k = ((step % len) + len) % len;
  const st = seq.steps[k]!;
  const prev = seq.steps[(k - 1 + len) % len]!;
  if (st.n === null) return;
  const hz = midiHz(st.n);
  const sliding = prev.s === true && prev.n !== null && v.stage !== 0 && v.stage !== 3;
  v.target = hz;
  if (!sliding) {
    v.freq = hz;
    v.stage = 1;
    v.pitchEnv = 1;
    v.accentOn = st.a === true;
  }
  // A slide holds the gate into the next step.
  v.gateOffAt = st.s ? stepStart + 2 * sps : stepStart + Math.max(1, Math.round(seq.gate * sps));
}

/** Render `frames` samples into out[*][offset..offset+frames). */
export function renderSeqVoice(v: SeqVoice, p: SeqVoiceParams, t: Transport, out: SeqVoiceOut, offset: number, frames: number): void {
  const s = p.synth;
  const sr = v.sampleRate;
  const gainK = 1 - Math.exp(-1 / (0.005 * sr));
  if (v.gainS < 0) v.gainS = p.gain;
  const osc = v.osc;
  const following = p.followLevel !== undefined;
  const sequenced = p.seq !== null && t.playing && !following;
  const sps = (sr * 60) / (t.bpm * 4);
  const aC = coef(s.attack / 3, sr);
  const dC = coef(s.decay / 3, sr);
  const rC = coef(s.release / 3, sr);
  const pC = coef(s.pitchDecay, sr);
  const gC = s.glide > 0 ? coef(s.glide / 3, sr) : 1;
  const k = 2 - 2 * s.resonance;
  const driveK = 1 + 4 * s.drive;
  const driveN = 1 / Math.tanh(driveK);
  const nyq = sr * 0.45;
  const pic = p.picture ?? DEFAULT_PICTURE;
  const beatLen = sps * 4;
  const duckTau = beatLen * 0.28;
  const dlen = v.dl.length;
  const dtime = Math.min(dlen - 1, Math.round(sps * 3)); // dotted 8th
  const up = Math.pow(2, (s.detune * 18) / 1200);
  const TWO_PI = 2 * Math.PI;
  const flags = out.flag;
  if (!sequenced) {
    v.target = p.baseFreq;
    if (v.stage === 0 || v.stage === 3) v.stage = 1;
    v.gateOffAt = -1;
  }
  for (let i = 0; i < frames; i++) {
    const abs = t.sample + i;
    if (sequenced) {
      const step = Math.floor(abs / sps);
      if (step !== v.lastStep) {
        v.lastStep = step;
        onStep(v, p.seq!, step, Math.round(step * sps), sps);
      }
      if (abs === v.gateOffAt && v.stage !== 0) v.stage = 3;
    }
    // Envelope.
    if (v.stage === 1) {
      v.env += (1.25 - v.env) * aC;
      if (v.env >= 1) {
        v.env = 1;
        v.stage = 2;
      }
    } else if (v.stage === 2) {
      const sus = sequenced ? s.sustain : 1;
      v.env += (sus - v.env) * dC;
    } else if (v.stage === 3) {
      v.env -= v.env * rC;
      if (v.env < 1e-5) {
        v.env = 0;
        v.stage = 0;
      }
    }
    v.pitchEnv -= v.pitchEnv * pC;
    v.freq += (v.target - v.freq) * gC;
    // Oscillator: the layer's shape, swept by the kick pitch envelope.
    const hz = Math.min(nyq * 0.25, v.freq * Math.pow(2, (s.pitchDrop * v.pitchEnv) / 12));
    let x = 0;
    let y = 0;
    let z = 0;
    const tb = osc.table;
    if (tb) {
      x = read(tb.x, osc.phase);
      y = read(tb.y, osc.phase);
      z = read(tb.z, osc.phase);
      if (osc.prev) {
        const a = osc.xfadePos / osc.xfadeLen;
        x = read(osc.prev.x, osc.phase) * (1 - a) + x * a;
        y = read(osc.prev.y, osc.phase) * (1 - a) + y * a;
        z = read(osc.prev.z, osc.phase) * (1 - a) + z * a;
        if (++osc.xfadePos >= osc.xfadeLen) osc.prev = null;
      }
    }
    // Detuned unison (sound only): one voice sharp into the left, one flat into the right.
    let ux = 0;
    let uy = 0;
    if (s.detune > 0 && tb) {
      ux = read(tb.x, v.ph2) - x;
      uy = read(tb.y, v.ph3) - y;
      v.ph2 += (hz * up) / sr;
      if (v.ph2 >= 1) v.ph2 -= 1;
      v.ph3 += hz / up / sr;
      if (v.ph3 >= 1) v.ph3 -= 1;
    }
    osc.phase += hz / sr;
    let wrapped = 0;
    if (osc.phase >= 1) {
      osc.phase -= 1;
      osc.wraps++;
      wrapped = FLAG_WRAP;
    }
    const cx = x;
    const cy = y;
    // Noise burst follows the envelope.
    if (s.noise > 0) {
      v.rng ^= v.rng << 13;
      v.rng ^= v.rng >>> 17;
      v.rng ^= v.rng << 5;
      const n1 = ((v.rng >>> 0) / 4294967296) * 2 - 1;
      v.rng ^= v.rng << 13;
      v.rng ^= v.rng >>> 17;
      v.rng ^= v.rng << 5;
      const n2 = ((v.rng >>> 0) / 4294967296) * 2 - 1;
      const amt = s.noise * v.env;
      x = x * (1 - amt) + n1 * amt;
      y = y * (1 - amt) + n2 * amt;
    }
    // Resonant low-pass (TPT state-variable), opened by the envelope and accents.
    const acc = v.accentOn ? s.accent : 0;
    const c = Math.min(1, s.cutoff + s.envMod * v.env * (1 + acc) * 0.6);
    if (c < 0.999 || s.resonance > 0) {
      const fc = Math.min(nyq, 40 * Math.pow(450, c));
      const g = Math.tan((Math.PI * fc) / sr);
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let v3 = x - v.lx2;
      let v1 = a1 * v.lx1 + a2 * v3;
      let v2 = v.lx2 + a2 * v.lx1 + a3 * v3;
      v.lx1 = 2 * v1 - v.lx1;
      v.lx2 = 2 * v2 - v.lx2;
      x = v2;
      v3 = y - v.ly2;
      v1 = a1 * v.ly1 + a2 * v3;
      v2 = v.ly2 + a2 * v.ly1 + a3 * v3;
      v.ly1 = 2 * v1 - v.ly1;
      v.ly2 = 2 * v2 - v.ly2;
      y = v2;
    }
    if (s.drive > 0) {
      x = Math.tanh(x * driveK) * driveN;
      y = Math.tanh(y * driveK) * driveN;
    }
    x = x > 1 ? 1 : x < -1 ? -1 : x;
    y = y > 1 ? 1 : y < -1 ? -1 : y;
    // Accent headroom: plain steps sit lower when the patch uses accents.
    const accGain = sequenced ? 1 - 0.35 * s.accent + (v.accentOn ? 0.7 * s.accent : 0) : 1;
    v.gainS += (p.gain - v.gainS) * gainK;
    let amp = Math.min(1, v.env * s.level * accGain) * v.gainS;
    // Sidechain-style pump, keyed to the beat grid.
    if (s.duck > 0 && t.playing) amp *= 1 - s.duck * Math.exp(-(abs % beatLen) / duckTau);
    const o = offset + i;
    let al = x * amp;
    let ar = y * amp;
    if (s.detune > 0) {
      al = (x + 0.5 * s.detune * ux) * amp;
      ar = (y + 0.5 * s.detune * uy) * amp;
    }
    if (s.sub > 0) {
      v.subPh += (v.freq * 0.5) / sr;
      if (v.subPh >= 1) v.subPh -= 1;
      const sub = Math.sin(TWO_PI * v.subPh) * s.sub * 0.6 * amp;
      al += sub;
      ar += sub;
    }
    if (s.delay > 0) {
      // Ping-pong: the send goes left, the left tap feeds the right line and back.
      const rp = (v.dpos - dtime + dlen) % dlen;
      const tl = v.dl[rp]!;
      const tr = v.dr[rp]!;
      v.dl[v.dpos] = (al + ar) * 0.5 * s.delay + tr * 0.6;
      v.dr[v.dpos] = tl * 0.7;
      v.dpos = (v.dpos + 1) % dlen;
      al += tl;
      ar += tr;
    }
    out.l[o] = al > 1 ? 1 : al < -1 ? -1 : al;
    out.r[o] = ar > 1 ? 1 : ar < -1 ? -1 : ar;
    // Picture: the clean shape, bent toward the processed signal by `warp`, sized by the
    // envelope (`pulse`) and placed in the scene. Kept on screen.
    const vis = (1 - pic.pulse + pic.pulse * (following ? p.followLevel! : Math.min(1, v.env))) * pic.scale;
    const px = pic.x + (cx + (x - cx) * pic.warp) * vis;
    const py = pic.y + (cy + (y - cy) * pic.warp) * vis;
    out.vx[o] = px > 1 ? 1 : px < -1 ? -1 : px;
    out.vy[o] = py > 1 ? 1 : py < -1 ? -1 : py;
    out.vz[o] = z;
    if (flags) flags[o] = wrapped | (vis < 0.02 || p.gain === 0 ? FLAG_IDLE : 0);
  }
}
