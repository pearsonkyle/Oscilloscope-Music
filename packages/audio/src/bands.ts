// Types only from core: this module is bundled into the AudioWorklet.
import { FLAG_IDLE, IDLE_LEVEL } from './synth.js';

/**
 * Imported tracks, drawn truthfully (ADR 0016): the track is split into four bands (kick, bass,
 * mid, high) and each layer plots its band(s) as X = left, Y = right. A layer's size is its
 * band's volume, so the soundtrack is exactly the sum of the traces on screen. At full size the
 * bands add back up to the original track. Allocation-free after creation.
 */

/** Crossovers between the four bands, Hz. */
export const BAND_EDGES_HZ: readonly number[] = [110, 350, 3500];

export interface TrackBands {
  readonly sampleRate: number;
  /** TPT state-variable low-pass coefficients per crossover: g, a1, a2, a3. */
  readonly coef: Float64Array;
  /** Filter state: crossover * 2 channels * 2 integrators. */
  readonly s: Float64Array;
  /** Peak follower per layer (20 ms release), for lifting the beam while a layer is silent. */
  readonly level: Float32Array;
  readonly levelK: number;
}

export interface TrackBandParams {
  /** Layer index drawing each of the 4 bands (-1 = nobody; that band is not played). */
  readonly owners: Int8Array;
  /** Per layer: size x level, 0 when the layer is off. Also the band's volume. */
  readonly gains: Float32Array;
  /** Per layer: where its trace sits (a DC offset; not heard). */
  readonly x: Float32Array;
  readonly y: Float32Array;
}

export interface TrackBandOut {
  l: Float32Array;
  r: Float32Array;
  readonly layers: readonly { vx: Float32Array; vy: Float32Array; flag?: Uint8Array }[];
}

const K = Math.SQRT2; // Butterworth damping

export function createTrackBands(sampleRate: number, layers: number): TrackBands {
  const coef = new Float64Array(BAND_EDGES_HZ.length * 4);
  BAND_EDGES_HZ.forEach((hz, i) => {
    const g = Math.tan((Math.PI * Math.min(hz, sampleRate * 0.45)) / sampleRate);
    const a1 = 1 / (1 + g * (g + K));
    coef[i * 4] = g;
    coef[i * 4 + 1] = a1;
    coef[i * 4 + 2] = g * a1;
    coef[i * 4 + 3] = g * g * a1;
  });
  return { sampleRate, coef, s: new Float64Array(BAND_EDGES_HZ.length * 4), level: new Float32Array(layers), levelK: Math.exp(-1 / (0.02 * sampleRate)) };
}

/** One TPT low-pass step on state slot `o` (2 integrators). */
function lowpass(st: TrackBands, c: number, o: number, x: number): number {
  const k = st.coef;
  const s = st.s;
  const a1 = k[c * 4 + 1]!;
  const a2 = k[c * 4 + 2]!;
  const a3 = k[c * 4 + 3]!;
  const ic1 = s[o]!;
  const ic2 = s[o + 1]!;
  const v3 = x - ic2;
  const v1 = a1 * ic1 + a2 * v3;
  const v2 = ic2 + a2 * ic1 + a3 * v3;
  s[o] = 2 * v1 - ic1;
  s[o + 1] = 2 * v2 - ic2;
  return v2;
}

const clamp1 = (v: number): number => (v > 1 ? 1 : v < -1 ? -1 : v);

/**
 * Split `frames` samples of the track (inL/inR from inOffset) and write the soundtrack (out.l/r)
 * and each layer's trace (out.layers[k].vx/vy, NaN = pen up while silent) from outOffset.
 */
export function renderTrackBands(st: TrackBands, p: TrackBandParams, inL: Float32Array, inR: Float32Array, inOffset: number, frames: number, out: TrackBandOut, outOffset: number): void {
  const nL = out.layers.length;
  const owners = p.owners;
  const levelK = st.levelK;
  for (let i = 0; i < frames; i++) {
    const o = outOffset + i;
    for (let k = 0; k < nL; k++) {
      const L = out.layers[k]!;
      L.vx[o] = 0;
      L.vy[o] = 0;
    }
    let mixL = 0;
    let mixR = 0;
    // Complementary split: low = LP(x), rest = x - low, and so on up. The bands sum to x exactly.
    let restL = inL[inOffset + i] ?? 0;
    let restR = inR[inOffset + i] ?? 0;
    for (let b = 0; b < 4; b++) {
      let bl = restL;
      let br = restR;
      if (b < 3) {
        bl = lowpass(st, b, b * 4, restL);
        br = lowpass(st, b, b * 4 + 2, restR);
        restL -= bl;
        restR -= br;
      }
      const owner = owners[b]!;
      if (owner < 0 || owner >= nL) continue;
      const g = p.gains[owner] ?? 0;
      const L = out.layers[owner]!;
      L.vx[o]! += bl * g;
      L.vy[o]! += br * g;
      mixL += bl * g;
      mixR += br * g;
    }
    out.l[o] = clamp1(mixL);
    out.r[o] = clamp1(mixR);
    for (let k = 0; k < nL; k++) {
      const L = out.layers[k]!;
      const sx = L.vx[o]!;
      const sy = L.vy[o]!;
      const m = Math.max(Math.abs(sx), Math.abs(sy));
      const lv = m > st.level[k]! ? m : st.level[k]! * levelK;
      st.level[k] = lv;
      const idle = lv < IDLE_LEVEL || !((p.gains[k] ?? 0) > 0);
      L.vx[o] = idle ? Number.NaN : clamp1((p.x[k] ?? 0) + sx);
      L.vy[o] = idle ? Number.NaN : clamp1((p.y[k] ?? 0) + sy);
      if (L.flag) L.flag[o] = idle ? FLAG_IDLE : 0;
    }
  }
}
