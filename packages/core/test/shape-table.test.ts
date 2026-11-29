import { describe, expect, it } from 'vitest';
import { tableForShape, orbitCamera } from '../src/osci/shape-table.js';
import { lissajous } from '../src/osci/lissajous.js';

describe('tableForShape', () => {
  it('mesh shapes produce N = sr/f samples', () => {
    const r = tableForShape({ kind: 'mesh', primitive: 'cube', subdivisions: 0 }, 48000, 110, 0);
    expect(r.table.x).toHaveLength(436);
    expect(r.stats.edges).toBe(12);
  });
  it('lissajous shapes produce N samples on a closed curve', () => {
    const r = tableForShape({ kind: 'lissajous', a: 3, b: 2, phase: 0 }, 48000, 220, 0);
    expect(r.table.x).toHaveLength(218);
    expect(r.stats.jumps).toBe(0);
  });
  it('orbit camera rotates around the origin at constant distance', () => {
    const a = orbitCamera(0);
    const b = orbitCamera(Math.PI / 2);
    expect(Math.hypot(...a.position)).toBeCloseTo(Math.hypot(...b.position), 9);
    expect(a.position[0]).not.toBeCloseTo(b.position[0], 3);
  });
  it('lissajous 1:1 at 90° is a circle of radius = scale', () => {
    const t = lissajous(100, 1, 1, Math.PI / 2, 0.8);
    for (let i = 0; i < 100; i++) expect(Math.hypot(t.x[i]!, t.y[i]!)).toBeCloseTo(0.8, 5);
  });
});
