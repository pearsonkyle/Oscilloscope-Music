import type { ArcRole, Section } from '../project/schema.js';
import { barSeconds } from './sections.js';

/** Band envelopes of a track (the shape of TrackAnalysis in @phosphor/audio). */
export interface BandEnvelopes {
  readonly hopSec: number;
  /** kick, bass, mid, high; 0..1 per hop. */
  readonly bands: readonly Float32Array[];
  readonly durationSec: number;
}

/** Mean of each band over each whole bar from offsetSec. */
export function barFeatures(a: BandEnvelopes, bpm: number, offsetSec = 0): number[][] {
  const barHops = barSeconds(bpm) / a.hopSec;
  const n = a.bands[0]?.length ?? 0;
  const startHop = offsetSec / a.hopSec;
  const bars = Math.max(0, Math.floor((n - startHop) / barHops));
  const out: number[][] = [];
  for (let b = 0; b < bars; b++) {
    const i0 = Math.round(startHop + b * barHops);
    const i1 = Math.min(n, Math.round(startHop + (b + 1) * barHops));
    out.push(
      a.bands.map((band) => {
        let s = 0;
        for (let i = i0; i < i1; i++) s += band[i]!;
        return i1 > i0 ? s / (i1 - i0) : 0;
      }),
    );
  }
  return out;
}

const mean = (rows: readonly number[][], d: number): number[] => {
  const m = new Array<number>(d).fill(0);
  for (const r of rows) r.forEach((v, k) => (m[k]! += v / rows.length));
  return m;
};

/**
 * Novelty at each bar: how different the `half` bars after it are from the `half` bars before
 * it (distance between the window means). The same idea as a checkerboard kernel along the
 * diagonal of a self-similarity matrix, at bar resolution.
 */
export function noveltyCurve(features: readonly number[][], half = 4): number[] {
  const d = features[0]?.length ?? 0;
  return features.map((_, b) => {
    if (b < 1 || b >= features.length) return 0;
    const w = Math.min(half, b, features.length - b);
    const before = mean(features.slice(b - w, b), d);
    const after = mean(features.slice(b, b + w), d);
    return Math.sqrt(before.reduce((acc, v, k) => acc + (v - after[k]!) ** 2, 0));
  });
}

/** Overall energy of a bar range: kick weighted up (the floor decides drops in techno). */
const energyOf = (rows: readonly number[][]): number => {
  if (!rows.length) return 0;
  const m = mean(rows, rows[0]!.length);
  const w = [1.5, 1.2, 1, 0.8];
  return m.reduce((a, v, k) => a + v * (w[k] ?? 1), 0) / w.reduce((a, v) => a + v, 0);
};

/** Name sections from their energies (any scale): ends that are quiet are intro/outro, quiet middles are breakdowns. */
export function labelSections(energies: readonly number[]): ArcRole[] {
  const n = energies.length;
  if (n === 0) return [];
  const lo = Math.min(...energies);
  const hi = Math.max(...energies);
  const norm = energies.map((e) => (hi - lo < 1e-6 ? 1 : (e - lo) / (hi - lo)));
  if (n === 1) return ['drop'];
  const high = norm.map((e) => e >= 0.7);
  let drops = 0;
  return norm.map((e, i) => {
    if (high[i]) {
      const continuing = i > 0 && high[i - 1];
      if (!continuing) drops++;
      return drops > 1 ? 'drop2' : 'drop';
    }
    if (i === 0) return 'intro';
    if (i === n - 1) return 'outro';
    if (high[i + 1]) return e < 0.35 && high[i - 1] ? 'breakdown' : 'build';
    return e < 0.5 ? 'breakdown' : 'build';
  });
}

export interface DetectOptions {
  /** Grid for boundaries, bars. Default 8. */
  readonly unit?: number;
  /** Song time of bar 0. Default 0. */
  readonly offsetSec?: number;
  /** Most sections to return. Default 12. */
  readonly maxSections?: number;
}

export type DetectedSection = Pick<Section, 'role' | 'bars' | 'energy'>;

/**
 * Sections from a track's band envelopes: novelty on the bar grid, boundaries only on
 * multiples of `unit` bars, each section at least one unit long, named by energy.
 */
export function detectSections(a: BandEnvelopes, bpm: number, o: DetectOptions = {}): DetectedSection[] {
  const unit = o.unit ?? 8;
  const feats = barFeatures(a, bpm, o.offsetSec ?? 0);
  const total = Math.max(1, feats.length);
  if (feats.length < 2 * unit) return [{ role: 'drop', bars: total, energy: 0.5 }];
  const nov = noveltyCurve(feats, Math.max(2, unit / 2));
  const candidates: number[] = [];
  for (let b = unit; b <= total - unit; b += unit) candidates.push(b);
  const vals = candidates.map((b) => Math.max(nov[b - 1] ?? 0, nov[b] ?? 0, nov[b + 1] ?? 0));
  const mu = vals.reduce((x, v) => x + v, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((x, v) => x + (v - mu) ** 2, 0) / vals.length);
  const threshold = Math.max(0.08, mu + 0.25 * sd);
  const ranked = candidates.map((b, i) => ({ b, v: vals[i]! })).filter((c) => c.v >= threshold).sort((x, y) => y.v - x.v);
  const cuts: number[] = [];
  for (const c of ranked) {
    if (cuts.length + 1 >= (o.maxSections ?? 12)) break;
    if (cuts.every((k) => Math.abs(k - c.b) >= unit)) cuts.push(c.b);
  }
  cuts.sort((x, y) => x - y);
  const bounds = [0, ...cuts, total];
  const energies = bounds.slice(1).map((end, i) => energyOf(feats.slice(bounds[i]!, end)));
  const roles = labelSections(energies);
  const lo = Math.min(...energies);
  const hi = Math.max(...energies);
  return roles.map((role, i) => ({
    role,
    bars: bounds[i + 1]! - bounds[i]!,
    energy: Math.round((hi - lo < 1e-6 ? 0.5 : 0.15 + 0.85 * ((energies[i]! - lo) / (hi - lo))) * 100) / 100,
  }));
}

/**
 * Where the beat falls (0..one beat, seconds): the phase whose beat grid collects the most
 * kick-band rise. Good enough to line bar 0 up with a downbeat to within a hop.
 */
export function estimateBeatOffset(a: BandEnvelopes, bpm: number): number {
  const kick = a.bands[0];
  if (!kick || kick.length < 2) return 0;
  const beatHops = 60 / bpm / a.hopSec;
  const onset = new Float32Array(kick.length);
  for (let i = 1; i < kick.length; i++) onset[i] = Math.max(0, kick[i]! - kick[i - 1]!);
  let best = 0;
  let bestScore = -1;
  const steps = Math.max(1, Math.floor(beatHops));
  for (let p = 0; p < steps; p++) {
    let s = 0;
    for (let t = p; t < onset.length; t += beatHops) s += onset[Math.round(t)] ?? 0;
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }
  return best * a.hopSec;
}
