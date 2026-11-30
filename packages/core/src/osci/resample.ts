import type { OsciPath, Vec2, Wavetable } from './types.js';
import { dist2 } from './vec.js';

export interface ResampleOptions {
  /** Fraction of the trace time spent dwelling on corners, weighted by turn angle. Default 0.1. */
  readonly cornerDwell?: number;
  /** How much faster the beam crosses blanked jumps than lit lines. Default 4. */
  readonly jumpSpeed?: number;
}

/** Samples per retrace for drawing frequency f at sample rate sr: round(sr / f). */
export function samplesPerCycle(sampleRate: number, freqHz: number): number {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 384000) {
    throw new RangeError(`sampleRate must be 8000..384000 Hz, received ${sampleRate}`);
  }
  if (!Number.isFinite(freqHz) || freqHz <= 0) {
    throw new RangeError(`freqHz must be > 0, received ${freqHz}`);
  }
  const n = Math.round(sampleRate / freqHz);
  if (n < 8) {
    throw new RangeError(`freqHz ${freqHz} leaves ${n} samples per cycle at ${sampleRate} Hz; need >= 8`);
  }
  return n;
}

type Interval = { kind: 'dwell'; at: Vec2; dur: number } | { kind: 'seg'; a: Vec2; b: Vec2; dur: number; lit: boolean };

function turnWeight(a: Vec2, b: Vec2, c: Vec2): number {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const vx = c[0] - b[0];
  const vy = c[1] - b[1];
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-12 || lv < 1e-12) return 0;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
  return Math.acos(cos) / Math.PI;
}

function buildTimeline(path: OsciPath, cornerDwell: number, jumpSpeed: number): Interval[] {
  const pts = path.points;
  const segs = pts.length - 1;
  const segDur = Array.from({ length: segs }, (_, i) => {
    const l = dist2(pts[i]!, pts[i + 1]!);
    return path.blank[i] ? l / jumpSpeed : l;
  });
  const lineTime = segDur.reduce((s, d) => s + d, 0);
  const closed = segs > 1 && dist2(pts[0]!, pts[segs]!) < 1e-12;
  const weights = pts.slice(0, segs).map((p, i) => {
    const prevSeg = i === 0 ? (closed ? segs - 1 : -1) : i - 1;
    if (prevSeg < 0 || path.blank[prevSeg] || path.blank[i]) return 0;
    return turnWeight(pts[prevSeg]!, p, pts[i + 1]!);
  });
  const wSum = weights.reduce((s, w) => s + w, 0);
  const dwellTotal = wSum > 0 ? cornerDwell * lineTime : 0;
  const timeline: Interval[] = [];
  for (let i = 0; i < segs; i++) {
    const dwell = wSum > 0 ? (dwellTotal * weights[i]!) / wSum : 0;
    if (dwell > 0) timeline.push({ kind: 'dwell', at: pts[i]!, dur: dwell });
    timeline.push({ kind: 'seg', a: pts[i]!, b: pts[i + 1]!, dur: segDur[i]!, lit: !path.blank[i] });
  }
  return timeline;
}

/**
 * Resample a path to exactly `n` samples, uniformly in (dwell-weighted) arc length.
 * Z is 1 on lit lines and 0 on blanked jumps.
 */
export function resample(path: OsciPath, n: number, opts: ResampleOptions = {}): Wavetable {
  if (!Number.isInteger(n) || n < 2) throw new RangeError(`n must be an integer >= 2, received ${n}`);
  if (path.points.length < 2) throw new RangeError(`path needs >= 2 points, received ${path.points.length}`);
  const cornerDwell = opts.cornerDwell ?? 0.1;
  const jumpSpeed = opts.jumpSpeed ?? 4;
  if (!(cornerDwell >= 0 && cornerDwell <= 4)) throw new RangeError(`cornerDwell must be 0..4, received ${cornerDwell}`);
  if (!(jumpSpeed > 0)) throw new RangeError(`jumpSpeed must be > 0, received ${jumpSpeed}`);

  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n);
  const timeline = buildTimeline(path, cornerDwell, jumpSpeed);
  const total = timeline.reduce((s, iv) => s + iv.dur, 0);
  if (total <= 0) {
    const p = path.points[0]!;
    x.fill(p[0]);
    y.fill(p[1]);
    z.fill(1);
    return { x, y, z };
  }
  let idx = 0;
  let start = 0;
  for (let k = 0; k < n; k++) {
    const t = (k * total) / n;
    while (idx < timeline.length - 1 && start + timeline[idx]!.dur <= t) {
      start += timeline[idx]!.dur;
      idx++;
    }
    const iv = timeline[idx]!;
    if (iv.kind === 'dwell') {
      x[k] = iv.at[0];
      y[k] = iv.at[1];
      z[k] = 1;
    } else {
      const u = iv.dur > 0 ? Math.min(1, (t - start) / iv.dur) : 0;
      x[k] = iv.a[0] + (iv.b[0] - iv.a[0]) * u;
      y[k] = iv.a[1] + (iv.b[1] - iv.a[1]) * u;
      z[k] = iv.lit ? 1 : 0;
    }
  }
  return { x, y, z };
}
