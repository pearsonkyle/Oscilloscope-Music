import type { OsciPath, Vec2 } from './types.js';
import { dist2 } from './vec.js';

export interface OrderOptions {
  /** Improve the nearest-neighbour component order with 2-opt. Default true. */
  readonly twoOpt?: boolean;
}

interface Placed {
  readonly circuit: number;
  readonly entry: number; // index into circuit (rotation)
}

const point = (points: readonly Vec2[], circuits: readonly number[][], p: Placed): Vec2 =>
  points[circuits[p.circuit]![p.entry]!]!;

function nearestNeighbour(points: readonly Vec2[], circuits: readonly number[][]): Placed[] {
  const remaining = new Set(circuits.map((_, i) => i));
  const order: Placed[] = [{ circuit: 0, entry: 0 }];
  remaining.delete(0);
  let at = points[circuits[0]![0]!]!;
  while (remaining.size) {
    let best: Placed | null = null;
    let bestD = Infinity;
    for (const ci of remaining) {
      const c = circuits[ci]!;
      for (let k = 0; k < c.length - 1; k++) {
        const d = dist2(at, points[c[k]!]!);
        if (d < bestD) {
          bestD = d;
          best = { circuit: ci, entry: k };
        }
      }
    }
    order.push(best!);
    remaining.delete(best!.circuit);
    at = point(points, circuits, best!);
  }
  return order;
}

function twoOpt(points: readonly Vec2[], circuits: readonly number[][], order: Placed[]): Placed[] {
  const n = order.length;
  if (n < 4) return order;
  const p = (i: number): Vec2 => point(points, circuits, order[((i % n) + n) % n]!);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const before = dist2(p(i), p(i + 1)) + dist2(p(j), p(j + 1));
        const after = dist2(p(i), p(j)) + dist2(p(i + 1), p(j + 1));
        if (after < before - 1e-12) {
          const seg = order.slice(i + 1, j + 1).reverse();
          order.splice(i + 1, seg.length, ...seg);
          improved = true;
        }
      }
    }
  }
  return order;
}

/**
 * Order closed circuits into one closed drawing path. Circuits are entered (and left) at the
 * vertex nearest the previous exit; jumps between circuits, and the return jump, are blanked.
 */
export function orderCircuits(points: readonly Vec2[], circuits: readonly number[][], opts: OrderOptions = {}): OsciPath {
  if (circuits.length === 0) return { points: [], blank: [], jumps: 0 };
  let order = nearestNeighbour(points, circuits);
  if (opts.twoOpt ?? true) order = twoOpt(points, circuits, order);
  const out: Vec2[] = [];
  const blank: boolean[] = [];
  for (const placed of order) {
    const c = circuits[placed.circuit]!;
    const ring = c.slice(0, -1);
    const rotated = [...ring.slice(placed.entry), ...ring.slice(0, placed.entry), ring[placed.entry]!];
    if (out.length) blank.push(true);
    rotated.forEach((v, k) => {
      out.push(points[v]!);
      if (k > 0) blank.push(false);
    });
  }
  if (order.length > 1) {
    out.push(out[0]!);
    blank.push(true);
  }
  return { points: out, blank, jumps: blank.filter(Boolean).length };
}

/** Total length of a path, optionally including blanked jump segments. */
export function pathLength(path: OsciPath, includeJumps = false): number {
  let total = 0;
  for (let i = 0; i + 1 < path.points.length; i++) {
    if (path.blank[i] && !includeJumps) continue;
    total += dist2(path.points[i]!, path.points[i + 1]!);
  }
  return total;
}
