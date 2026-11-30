import type { Wavetable } from './types.js';

export interface SpiralParams {
  /** Windings from the centre to the rim. */
  readonly turns: number;
  /** 1 = the beam returns along the same line; 2 = it returns mirrored, a counter-wound pair. */
  readonly arms: number;
  /** Petals: the radius swells `lobes` times per turn (0 = plain spiral). */
  readonly lobes: number;
  /** Petal depth, 0..1. */
  readonly depth: number;
}

/**
 * Archimedean spiral as one closed, jump-free beam path: out from the centre to the rim in
 * the first half of the cycle, back in the second. As audio it is a sine pair under a
 * triangle envelope, so it sounds as smooth as it looks. `angle` rotates it rigidly.
 */
export function spiral(n: number, p: SpiralParams, angle = 0, scale = 0.92): Wavetable {
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n).fill(1);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const u = 1 - Math.abs(2 * t - 1);
    const theta = 2 * Math.PI * p.turns * u;
    const petal = p.lobes > 0 ? 1 - p.depth * 0.5 * (1 - Math.cos(p.lobes * theta)) : 1;
    const r = u * petal * scale;
    const px = r * Math.cos(theta);
    const py = r * Math.sin(theta) * (p.arms >= 2 && t > 0.5 ? -1 : 1);
    x[i] = px * cos - py * sin;
    y[i] = px * sin + py * cos;
  }
  return { x, y, z };
}
