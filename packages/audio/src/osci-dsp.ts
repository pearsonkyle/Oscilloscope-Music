import type { Wavetable } from '@phosphor/core';

/**
 * Wavetable oscillator that retraces a drawing at `freqHz`. Phase is normalised (0..1) so
 * tables of different length crossfade cleanly. Pure and allocation-free in renderVoice,
 * so the same code runs in the AudioWorklet, in tests and in offline export.
 */
export interface Voice {
  readonly sampleRate: number;
  freqHz: number;
  gain: number;
  phase: number;
  wraps: number;
  table: Wavetable | null;
  prev: Wavetable | null;
  xfadePos: number;
  xfadeLen: number;
}

export const createVoice = (sampleRate: number): Voice => ({
  sampleRate,
  freqHz: 110,
  gain: 1,
  phase: 0,
  wraps: 0,
  table: null,
  prev: null,
  xfadePos: 0,
  xfadeLen: 0,
});

/** Swap in a new table, crossfading from the current one over `xfadeSamples`. */
export function setVoiceTable(v: Voice, table: Wavetable, xfadeSamples = 256): void {
  if (v.table && xfadeSamples > 0) {
    v.prev = v.table;
    v.xfadePos = 0;
    v.xfadeLen = xfadeSamples;
  } else {
    v.prev = null;
  }
  v.table = table;
}

const read = (arr: Float32Array, phase: number): number => {
  const n = arr.length;
  const f = phase * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const t = f - Math.floor(f);
  return arr[i0]! + (arr[i1]! - arr[i0]!) * t;
};

/** Render `frames` samples into out arrays starting at `offset`. */
export function renderVoice(
  v: Voice,
  outL: Float32Array,
  outR: Float32Array,
  outZ: Float32Array | null,
  offset: number,
  frames: number,
): void {
  const step = v.freqHz / v.sampleRate;
  const table = v.table;
  for (let i = 0; i < frames; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    if (table) {
      x = read(table.x, v.phase);
      y = read(table.y, v.phase);
      z = read(table.z, v.phase);
      if (v.prev) {
        const a = v.xfadePos / v.xfadeLen;
        x = read(v.prev.x, v.phase) * (1 - a) + x * a;
        y = read(v.prev.y, v.phase) * (1 - a) + y * a;
        z = read(v.prev.z, v.phase) * (1 - a) + z * a;
        if (++v.xfadePos >= v.xfadeLen) v.prev = null;
      }
    }
    const k = offset + i;
    outL[k] = x * v.gain;
    outR[k] = y * v.gain;
    if (outZ) outZ[k] = z;
    v.phase += step;
    if (v.phase >= 1) {
      v.phase -= 1;
      v.wraps++;
    }
  }
}
