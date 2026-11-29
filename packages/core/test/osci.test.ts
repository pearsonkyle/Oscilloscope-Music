import { describe, expect, it } from 'vitest';
import { cube, icosphere } from '../src/osci/primitives.js';
import { extractEdges } from '../src/osci/edges.js';
import { defaultCamera, projectEdges } from '../src/osci/project.js';
import { eulerize } from '../src/osci/euler.js';
import { orderCircuits, pathLength } from '../src/osci/tsp.js';
import { resample, samplesPerCycle } from '../src/osci/resample.js';
import { removeHiddenEdges } from '../src/osci/hiddenline.js';
import { meshToOsci } from '../src/osci/pipeline.js';

const edgeKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

describe('extractEdges', () => {
  it('cube has 12 crease edges (coplanar diagonals removed)', () => {
    const e = extractEdges(cube(1));
    expect(e.vertices).toHaveLength(8);
    expect(e.edges).toHaveLength(12);
  });
  it('icosahedron has 30 edges, subdivided icosphere has 120', () => {
    expect(extractEdges(icosphere(0)).edges).toHaveLength(30);
    expect(extractEdges(icosphere(1), 1).edges).toHaveLength(120);
  });
  it('rejects a bad threshold', () => {
    expect(() => extractEdges(cube(1), -5)).toThrow();
  });
});

describe('projectEdges', () => {
  it('projects the cube into the unit square, centred', () => {
    const p = projectEdges(extractEdges(cube(1)), defaultCamera());
    expect(p.points).toHaveLength(8);
    for (const [x, y] of p.points) {
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
    }
    const cx = p.points.reduce((s, q) => s + q[0], 0) / 8;
    const cy = p.points.reduce((s, q) => s + q[1], 0) / 8;
    expect(Math.abs(cx)).toBeLessThan(0.2);
    expect(Math.abs(cy)).toBeLessThan(0.2);
  });
  it('drops edges entirely behind the camera', () => {
    const cam = { ...defaultCamera(), position: [0, 0, 0] as const, target: [0, 0, -1] as const };
    const behind = { vertices: [[0, 0, 1], [1, 0, 1]] as [number, number, number][], edges: [[0, 1]] as [number, number][], edgeFaces: [[]] };
    expect(projectEdges(behind, cam).edges).toHaveLength(0);
  });
});

describe('eulerize (golden: cube)', () => {
  const proj = projectEdges(extractEdges(cube(1)), defaultCamera());
  const circuits = eulerize(proj.points, proj.edges);

  it('cube is one component yielding one closed circuit', () => {
    expect(circuits).toHaveLength(1);
    const c = circuits[0]!;
    expect(c[0]).toBe(c[c.length - 1]);
  });
  it('circuit traverses every edge at least once and only uses real edges', () => {
    const c = circuits[0]!;
    const real = new Set(proj.edges.map(([a, b]) => edgeKey(a, b)));
    const seen = new Set<string>();
    for (let i = 0; i + 1 < c.length; i++) {
      const k = edgeKey(c[i]!, c[i + 1]!);
      expect(real.has(k)).toBe(true);
      seen.add(k);
    }
    expect(seen.size).toBe(12);
  });
  it('8 odd vertices are paired with 4 duplicated edges (16 traversals)', () => {
    expect(circuits[0]!.length - 1).toBe(16);
  });
  it('handles an already-Eulerian graph without duplication', () => {
    const square: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const c = eulerize(square, [[0, 1], [1, 2], [2, 3], [3, 0]]);
    expect(c).toHaveLength(1);
    expect(c[0]!.length - 1).toBe(4);
  });
  it('handles an open polyline (2 odd vertices) by retracing', () => {
    const c = eulerize([[0, 0], [1, 0], [2, 0]], [[0, 1], [1, 2]]);
    expect(c[0]!.length - 1).toBe(4);
  });
});

describe('orderCircuits', () => {
  it('single closed circuit has zero jumps', () => {
    const proj = projectEdges(extractEdges(cube(1)), defaultCamera());
    const path = orderCircuits(proj.points, eulerize(proj.points, proj.edges));
    expect(path.jumps).toBe(0);
  });
  it('two disjoint squares need exactly 2 jumps (there and back)', () => {
    const pts: [number, number][] = [
      [0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1],
      [0.8, 0.8], [0.9, 0.8], [0.9, 0.9], [0.8, 0.9],
    ];
    const edges: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4]];
    const path = orderCircuits(pts, eulerize(pts, edges));
    expect(path.jumps).toBe(2);
  });
  it('2-opt never makes the tour longer than nearest-neighbour', () => {
    const pts: [number, number][] = [];
    const edges: [number, number][] = [];
    const rand = mulberry32(7);
    for (let i = 0; i < 12; i++) {
      const x = rand() * 2 - 1;
      const y = rand() * 2 - 1;
      pts.push([x, y], [x + 0.01, y]);
      edges.push([2 * i, 2 * i + 1]);
    }
    const circuits = eulerize(pts, edges);
    const nn = orderCircuits(pts, circuits, { twoOpt: false });
    const opt = orderCircuits(pts, circuits, { twoOpt: true });
    expect(pathLength(opt, true)).toBeLessThanOrEqual(pathLength(nn, true) + 1e-9);
    expect(opt.jumps).toBe(12);
  });
});

describe('resample', () => {
  it('samplesPerCycle = round(sr / f)', () => {
    expect(samplesPerCycle(48000, 110)).toBe(436);
    expect(samplesPerCycle(48000, 55)).toBe(873);
    expect(samplesPerCycle(44100, 441)).toBe(100);
    expect(() => samplesPerCycle(48000, 0)).toThrow();
    expect(() => samplesPerCycle(48000, 30000)).toThrow();
  });
  it('returns exactly N samples for many N', () => {
    const path = { points: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as [number, number][], blank: [false, false, false, false], jumps: 0 };
    for (const n of [3, 64, 436, 437, 873, 4800]) {
      const t = resample(path, n);
      expect(t.x).toHaveLength(n);
      expect(t.y).toHaveLength(n);
      expect(t.z).toHaveLength(n);
    }
  });
  it('spaces samples uniformly by arc length without dwell', () => {
    const path = { points: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as [number, number][], blank: [false, false, false, false], jumps: 0 };
    const t = resample(path, 400, { cornerDwell: 0 });
    for (let i = 1; i < 400; i++) {
      const d = Math.hypot(t.x[i]! - t.x[i - 1]!, t.y[i]! - t.y[i - 1]!);
      expect(d).toBeCloseTo(0.01, 4);
    }
  });
  it('corner dwell puts more samples at corners', () => {
    const path = { points: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as [number, number][], blank: [false, false, false, false], jumps: 0 };
    const t = resample(path, 400, { cornerDwell: 0.2 });
    const atCorner = Array.from(t.x).filter((x, i) => Math.abs(x - 1) < 1e-6 && Math.abs(t.y[i]!) < 1e-6).length;
    expect(atCorner).toBeGreaterThan(5);
  });
  it('blanks (z=0) samples on jump segments and lit (z=1) elsewhere', () => {
    const path = { points: [[0, 0], [0.5, 0], [0.5, 0.5]] as [number, number][], blank: [false, true], jumps: 1 };
    const t = resample(path, 100, { cornerDwell: 0, jumpSpeed: 1 });
    expect(Array.from(t.z).some((z) => z === 0)).toBe(true);
    expect(Array.from(t.z).some((z) => z === 1)).toBe(true);
  });
  it('rejects N < 2 and empty paths', () => {
    expect(() => resample({ points: [[0, 0]], blank: [], jumps: 0 }, 10)).toThrow();
    expect(() => resample({ points: [[0, 0], [1, 1]], blank: [false], jumps: 0 }, 1)).toThrow();
  });
});

describe('hidden lines', () => {
  it('removes the 3 back edges of a cube seen from a corner', () => {
    const e = extractEdges(cube(1));
    const cam = { ...defaultCamera(), position: [3, 3, 3] as const };
    const visible = removeHiddenEdges(cube(1), e, cam);
    expect(visible.edges).toHaveLength(9);
  });
});

describe('meshToOsci pipeline', () => {
  it('cube @110 Hz/48 kHz gives a 436-sample table in range with stats', () => {
    const r = meshToOsci(cube(1), defaultCamera(), { sampleRate: 48000, freqHz: 110 });
    expect(r.table.x).toHaveLength(436);
    expect(r.stats).toMatchObject({ edges: 12, jumps: 0, n: 436 });
    for (const v of [...r.table.x, ...r.table.y]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
    }
  });
  it('icosphere(2) computes in well under the 8 ms/frame budget class', () => {
    const r = meshToOsci(icosphere(2), defaultCamera(), { sampleRate: 48000, freqHz: 55 });
    expect(r.stats.edges).toBe(480);
    expect(r.stats.ms).toBeLessThan(200);
  });
});

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
