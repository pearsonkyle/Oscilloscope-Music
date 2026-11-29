import type { Shape } from '../project/schema.js';
import type { Camera } from './project.js';
import type { Wavetable } from './types.js';
import { cube, icosphere } from './primitives.js';
import { lissajous } from './lissajous.js';
import { meshToOsci, type OsciStats } from './pipeline.js';
import { samplesPerCycle } from './resample.js';
import { now } from '../time.js';

/** Camera orbiting the origin at a fixed height, for animated mesh layers. */
export function orbitCamera(angle: number, radius = 3.6, height = 1.6): Camera {
  return {
    position: [Math.sin(angle) * radius, height, Math.cos(angle) * radius],
    target: [0, 0, 0],
    up: [0, 1, 0],
    fovDeg: 40,
    near: 0.05,
  };
}

/** Wavetable for a layer shape at time-angle `angle` (radians of orbit / phase drift). */
export function tableForShape(shape: Shape, sampleRate: number, freqHz: number, angle: number): { table: Wavetable; stats: OsciStats } {
  if (shape.kind === 'lissajous') {
    const t0 = now();
    const n = samplesPerCycle(sampleRate, freqHz);
    const table = lissajous(n, shape.a, shape.b, shape.phase + angle * 0.25);
    return { table, stats: { edges: 0, jumps: 0, n, ms: now() - t0 } };
  }
  const mesh = shape.primitive === 'cube' ? cube(1.4) : icosphere(shape.subdivisions, 0.85);
  return meshToOsci(mesh, orbitCamera(angle), { sampleRate, freqHz });
}
