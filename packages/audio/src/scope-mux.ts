import { FLAG_IDLE, FLAG_WRAP } from './synth.js';

export { FLAG_IDLE, FLAG_WRAP };

/**
 * Scope-true output: an oscilloscope has one beam, so a scene of several shapes is one stereo
 * signal that draws them in turn. The multiplexer hands the beam to the next layer each time
 * the current one has traced its shape once. That single X/Y signal is both the picture and
 * the sound, which is what makes an exported WAV draw the scene on a real scope.
 */
export interface ScopeMux {
  current: number;
  /** Samples the current layer has held the beam. */
  dwell: number;
}

export const createScopeMux = (): ScopeMux => ({ current: 0, dwell: 0 });

export interface MuxInput {
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly flag: Uint8Array;
}

/** Shortest turn a layer gets (2 ms at 48 kHz), so high notes are not chopped into buzz. */
export const MIN_DWELL = 96;

/**
 * Pick the beam owner for each of `frames` samples. Inputs are read at [0, frames); outputs
 * are written at [offset, offset + frames). owner is the layer index, or -1 when every layer
 * is idle (the beam rests at the centre). Allocation-free.
 */
export function muxScope(
  m: ScopeMux,
  layers: readonly MuxInput[],
  active: readonly boolean[],
  frames: number,
  outX: Float32Array,
  outY: Float32Array,
  owner: Int8Array,
  offset = 0,
  minDwell = MIN_DWELL,
): void {
  const n = layers.length;
  for (let i = 0; i < frames; i++) {
    let c = m.current < n ? m.current : 0;
    if (!(active[c] === true && (layers[c]!.flag[i]! & FLAG_IDLE) === 0)) {
      let found = -1;
      for (let k = 1; k <= n; k++) {
        const j = (c + k) % n;
        if (active[j] === true && (layers[j]!.flag[i]! & FLAG_IDLE) === 0) {
          found = j;
          break;
        }
      }
      if (found < 0) {
        outX[offset + i] = 0;
        outY[offset + i] = 0;
        owner[offset + i] = -1;
        continue;
      }
      c = found;
      m.current = c;
      m.dwell = 0;
    }
    const l = layers[c]!;
    outX[offset + i] = l.vx[i]!;
    outY[offset + i] = l.vy[i]!;
    owner[offset + i] = c;
    m.dwell++;
    if ((l.flag[i]! & FLAG_WRAP) !== 0 && m.dwell >= minDwell) {
      for (let k = 1; k < n; k++) {
        const j = (c + k) % n;
        if (active[j] === true) {
          m.current = j;
          m.dwell = 0;
          break;
        }
      }
    }
  }
}

