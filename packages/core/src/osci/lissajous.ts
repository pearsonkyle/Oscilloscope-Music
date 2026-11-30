import type { Wavetable } from './types.js';

/** One closed Lissajous cycle x = sin(a t + phase), y = sin(b t), sampled to n points. */
export function lissajous(n: number, a: number, b: number, phase: number, scale = 0.8): Wavetable {
  if (!Number.isInteger(n) || n < 2) throw new RangeError(`n must be an integer >= 2, received ${n}`);
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    x[i] = scale * Math.sin(a * t + phase);
    y[i] = scale * Math.sin(b * t);
  }
  return { x, y, z };
}
