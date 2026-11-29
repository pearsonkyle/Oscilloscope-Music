import type { Edges2D, Mesh, OsciPath, Wavetable } from './types.js';
import type { Camera } from './project.js';
import { extractEdges } from './edges.js';
import { removeHiddenEdges } from './hiddenline.js';
import { projectEdges } from './project.js';
import { eulerize } from './euler.js';
import { orderCircuits } from './tsp.js';
import { resample, samplesPerCycle } from './resample.js';
import { now } from '../time.js';

export interface MeshToOsciOptions {
  readonly sampleRate: number;
  readonly freqHz: number;
  readonly optimize?: 'euler_tsp' | 'none';
  readonly hiddenLines?: boolean;
  readonly thresholdDeg?: number;
  readonly cornerDwell?: number;
}

export interface OsciStats {
  readonly edges: number;
  readonly jumps: number;
  readonly n: number;
  readonly ms: number;
}

export interface OsciResult {
  readonly table: Wavetable;
  readonly path: OsciPath;
  readonly stats: OsciStats;
}

/** Each edge drawn on its own with a jump between: the unoptimised baseline. */
function naivePath(e: Edges2D): OsciPath {
  return orderCircuits(e.points, e.edges.map(([a, b]) => [a, b, a]), { twoOpt: false });
}

/** Mesh -> edges -> projection -> Euler/TSP path -> N = sr/f sample wavetable. */
export function meshToOsci(mesh: Mesh, cam: Camera, opts: MeshToOsciOptions): OsciResult {
  const t0 = now();
  const n = samplesPerCycle(opts.sampleRate, opts.freqHz);
  let edges = extractEdges(mesh, opts.thresholdDeg ?? 1);
  if (opts.hiddenLines) edges = removeHiddenEdges(mesh, edges, cam);
  const projected = projectEdges(edges, cam);
  const path =
    (opts.optimize ?? 'euler_tsp') === 'euler_tsp'
      ? orderCircuits(projected.points, eulerize(projected.points, projected.edges))
      : naivePath(projected);
  const table = resample(path, n, { cornerDwell: opts.cornerDwell ?? 0.1 });
  return { table, path, stats: { edges: projected.edges.length, jumps: path.jumps, n, ms: now() - t0 } };
}
