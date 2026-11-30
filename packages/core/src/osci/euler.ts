import type { Vec2 } from './types.js';
import { dist2 } from './vec.js';

type Edge = readonly [number, number];

interface Graph {
  /** adjacency: vertex -> list of [neighbour, edgeId] */
  readonly adj: [number, number][][];
  readonly edges: Edge[];
}

function buildGraph(vertexCount: number, edges: readonly Edge[]): Graph {
  const adj: [number, number][][] = Array.from({ length: vertexCount }, () => []);
  const kept: Edge[] = [];
  for (const [a, b] of edges) {
    if (a === b) continue;
    if (a < 0 || b < 0 || a >= vertexCount || b >= vertexCount) {
      throw new RangeError(`edge [${a}, ${b}] references a vertex outside 0..${vertexCount - 1}`);
    }
    const id = kept.length;
    kept.push([a, b]);
    adj[a]!.push([b, id]);
    adj[b]!.push([a, id]);
  }
  return { adj, edges: kept };
}

function components(g: Graph): number[][] {
  const seen = new Uint8Array(g.adj.length);
  const out: number[][] = [];
  for (let s = 0; s < g.adj.length; s++) {
    if (seen[s] || g.adj[s]!.length === 0) continue;
    const comp: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const v = stack.pop()!;
      comp.push(v);
      for (const [n] of g.adj[v]!) {
        if (!seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    out.push(comp.sort((a, b) => a - b));
  }
  return out;
}

/** Dijkstra from `src`; returns distances and predecessor edge per vertex. */
function shortestPaths(g: Graph, points: readonly Vec2[], src: number, targets: ReadonlySet<number>): { dist: Float64Array; prevEdge: Int32Array } {
  const n = g.adj.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[src] = 0;
  // Binary heap of [dist, vertex].
  const heap: [number, number][] = [[0, src]];
  const push = (item: [number, number]): void => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  let remaining = targets.size - (targets.has(src) ? 1 : 0);
  while (heap.length) {
    const [d, v] = pop();
    if (done[v]) continue;
    done[v] = 1;
    // Stop once every odd vertex is settled: their distances and paths are final.
    if (v !== src && targets.has(v) && --remaining <= 0) break;
    for (const [nb, eid] of g.adj[v]!) {
      const nd = d + dist2(points[v]!, points[nb]!) + 1e-9; // tiny hop cost breaks zero-length ties
      if (nd < dist[nb]!) {
        dist[nb] = nd;
        prevEdge[nb] = eid;
        push([nd, nb]);
      }
    }
  }
  return { dist, prevEdge };
}

/**
 * Greedy minimum pairing of odd-degree vertices (Chinese-postman approximation),
 * refined with pairwise 2-opt swaps until no swap shortens the total.
 */
function pairOddVertices(odd: number[], dist: Map<number, Float64Array>): [number, number][] {
  const candidates: [number, number, number][] = [];
  for (let i = 0; i < odd.length; i++) {
    for (let j = i + 1; j < odd.length; j++) {
      candidates.push([dist.get(odd[i]!)![odd[j]!]!, odd[i]!, odd[j]!]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const used = new Set<number>();
  const pairs: [number, number][] = [];
  for (const [, a, b] of candidates) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a);
    used.add(b);
    pairs.push([a, b]);
  }
  const d = (a: number, b: number): number => dist.get(a)![b]!;
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const [a, b] = pairs[i]!;
        const [c, e] = pairs[j]!;
        const now = d(a, b) + d(c, e);
        if (d(a, c) + d(b, e) < now - 1e-12) {
          pairs[i] = [a, c];
          pairs[j] = [b, e];
          improved = true;
        } else if (d(a, e) + d(b, c) < now - 1e-12) {
          pairs[i] = [a, e];
          pairs[j] = [b, c];
          improved = true;
        }
      }
    }
  }
  return pairs;
}

/** Iterative Hierholzer over a multigraph given as an edge list; returns a closed vertex walk. */
function hierholzer(vertexCount: number, edges: readonly Edge[], start: number): number[] {
  const adj: [number, number][][] = Array.from({ length: vertexCount }, () => []);
  edges.forEach(([a, b], id) => {
    adj[a]!.push([b, id]);
    adj[b]!.push([a, id]);
  });
  const usedEdge = new Uint8Array(edges.length);
  const ptr = new Int32Array(vertexCount);
  const stack = [start];
  const circuit: number[] = [];
  while (stack.length) {
    const v = stack[stack.length - 1]!;
    const list = adj[v]!;
    while (ptr[v]! < list.length && usedEdge[list[ptr[v]!]![1]]) ptr[v]!++;
    if (ptr[v]! === list.length) {
      circuit.push(stack.pop()!);
    } else {
      const [nb, id] = list[ptr[v]!]!;
      usedEdge[id] = 1;
      stack.push(nb);
    }
  }
  return circuit.reverse();
}

/**
 * Turn an edge graph into closed beam circuits, one per connected component, with no lifts.
 * Odd vertices are paired and the shortest path between each pair is retraced (duplicated).
 */
export function eulerize(points: readonly Vec2[], edges: readonly Edge[]): number[][] {
  const g = buildGraph(points.length, edges);
  const circuits: number[][] = [];
  for (const comp of components(g)) {
    const odd = comp.filter((v) => g.adj[v]!.length % 2 === 1);
    const compEdges: Edge[] = [];
    const inComp = new Set(comp);
    g.edges.forEach((e) => {
      if (inComp.has(e[0])) compEdges.push(e);
    });
    if (odd.length > 0) {
      const oddSet = new Set(odd);
      const sp = new Map(odd.map((v) => [v, shortestPaths(g, points, v, oddSet)] as const));
      const dist = new Map(odd.map((v) => [v, sp.get(v)!.dist] as const));
      for (const [a, b] of pairOddVertices(odd, dist)) {
        const { prevEdge } = sp.get(a)!;
        let v = b;
        while (v !== a) {
          const e = g.edges[prevEdge[v]!]!;
          compEdges.push(e);
          v = e[0] === v ? e[1] : e[0];
        }
      }
    }
    circuits.push(hierholzer(points.length, compEdges, comp[0]!));
  }
  return circuits;
}
