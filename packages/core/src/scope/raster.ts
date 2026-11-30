import { hexToRgb } from '../color.js';

export interface RasterOptions {
  /** Square output, pixels. */
  readonly size: number;
  /** Per-sample layer index; with `colors`, each layer is drawn in its colour. */
  readonly owner?: Int8Array;
  /** Layer colours (#rrggbb). Without them the picture is phosphor green, as on a real scope. */
  readonly colors?: readonly string[];
  /** Brightness. 1 = a typical figure is clearly lit without burning out. */
  readonly exposure?: number;
  readonly from?: number;
  readonly to?: number;
}

const PHOSPHOR: readonly [number, number, number] = [0x39 / 255, 1, 0x88 / 255];
/** The picture uses this fraction of the half-size, leaving a margin like a scope bezel. */
export const RASTER_FILL = 0.92;

/**
 * Draw a stereo signal the way an XY oscilloscope does: left = X, right = Y (up), and the
 * beam leaves light in proportion to the time it spends on each spot, so slow strokes are
 * bright and fast jumps between shapes are faint. Returns packed RGB, top row first.
 */
export function rasterizeScope(x: Float32Array, y: Float32Array, o: RasterOptions): Uint8Array {
  const size = Math.floor(o.size);
  if (!(size >= 16 && size <= 2048)) throw new RangeError(`size must be 16..2048, received ${o.size}`);
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(x.length, y.length, o.to ?? x.length);
  const acc = new Float32Array(size * size * 3);
  const half = size / 2;
  const k = half * RASTER_FILL;
  const colours = (o.colors ?? []).map((c) => hexToRgb(c));
  const tinted = o.owner !== undefined && colours.length > 0;
  let px = Number.NaN;
  let py = Number.NaN;
  for (let i = from; i < to; i++) {
    const cx = half + x[i]! * k;
    const cy = half - y[i]! * k;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
      px = Number.NaN;
      continue;
    }
    const own = tinted ? o.owner![i]! : -1;
    const col = own >= 0 && colours[own] ? colours[own] : tinted && own < 0 ? null : PHOSPHOR;
    if (col) {
      const sx = Number.isFinite(px) ? px : cx;
      const sy = Number.isFinite(px) ? py : cy;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(cx - sx), Math.abs(cy - sy)) * 1.5));
      const e = 1 / steps;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const fx = sx + (cx - sx) * t - 0.5;
        const fy = sy + (cy - sy) * t - 0.5;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const ax = fx - ix;
        const ay = fy - iy;
        for (let q = 0; q < 4; q++) {
          const qx = ix + (q & 1);
          const qy = iy + (q >> 1);
          if (qx < 0 || qy < 0 || qx >= size || qy >= size) continue;
          const wgt = e * (q & 1 ? ax : 1 - ax) * (q >> 1 ? ay : 1 - ay);
          const at = (qy * size + qx) * 3;
          acc[at]! += wgt * col[0];
          acc[at + 1]! += wgt * col[1];
          acc[at + 2]! += wgt * col[2];
        }
      }
    }
    px = cx;
    py = cy;
  }
  // A figure about two widths long gets `exposure` units of light per pixel.
  const gain = ((o.exposure ?? 1.6) * size * 2) / Math.max(1, to - from);
  const out = new Uint8Array(size * size * 3);
  for (let i = 0; i < acc.length; i++) out[i] = Math.round(255 * (1 - Math.exp(-acc[i]! * gain * 2.2)));
  return out;
}

export interface ScopeMetrics {
  /** Largest |sample| on either channel. */
  readonly peak: number;
  /** Mean of each channel: where the picture's centre of light sits. */
  readonly dcX: number;
  readonly dcY: number;
  readonly bbox: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };
  /** Fraction of the screen (32 x 32 cells) the beam visits. */
  readonly coverage: number;
  /** Fraction of samples at full scale (a clipped signal draws flat edges). */
  readonly clipped: number;
  /** Fraction of the time each layer holds the beam. */
  readonly layerShare: readonly number[];
  /** How often each layer is redrawn per second (median). Below ~25 it flickers. */
  readonly refreshHz: readonly number[];
  /** Fraction of the beam's travel spent jumping between layers (faint connecting lines). */
  readonly jumpShare: number;
  /** Fraction of the time the beam is parked because nothing is drawing. */
  readonly idle: number;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Numbers a model (or a fitting loop) can judge a scope signal by. */
export function scopeMetrics(x: Float32Array, y: Float32Array, owner: Int8Array, layerCount: number, sampleRate: number): ScopeMetrics {
  const n = Math.min(x.length, y.length, owner.length);
  let peak = 0;
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let clipped = 0;
  let idle = 0;
  let travel = 0;
  let jump = 0;
  const GRID = 32;
  const cells = new Uint8Array(GRID * GRID);
  const share = new Array<number>(layerCount).fill(0);
  const gaps: number[][] = Array.from({ length: layerCount }, () => []);
  const lastStart = new Array<number>(layerCount).fill(-1);
  let prev = -2;
  for (let i = 0; i < n; i++) {
    const vx = x[i]!;
    const vy = y[i]!;
    const a = Math.max(Math.abs(vx), Math.abs(vy));
    if (a > peak) peak = a;
    if (a >= 0.999) clipped++;
    sx += vx;
    sy += vy;
    if (vx < minX) minX = vx;
    if (vx > maxX) maxX = vx;
    if (vy < minY) minY = vy;
    if (vy > maxY) maxY = vy;
    const gx = Math.min(GRID - 1, Math.max(0, Math.floor(((vx + 1) / 2) * GRID)));
    const gy = Math.min(GRID - 1, Math.max(0, Math.floor(((vy + 1) / 2) * GRID)));
    cells[gy * GRID + gx] = 1;
    const o = owner[i]!;
    if (o < 0) idle++;
    else if (o < layerCount) {
      share[o]!++;
      if (o !== prev) {
        if (lastStart[o]! >= 0) gaps[o]!.push(i - lastStart[o]!);
        lastStart[o] = i;
      }
    }
    if (i > 0) {
      const d = Math.hypot(vx - x[i - 1]!, vy - y[i - 1]!);
      travel += d;
      if (o !== prev) jump += d;
    }
    prev = o;
  }
  const m = Math.max(1, n);
  let lit = 0;
  for (const c of cells) lit += c;
  return {
    peak: r3(peak),
    dcX: r3(sx / m),
    dcY: r3(sy / m),
    bbox: n ? { minX: r3(minX), maxX: r3(maxX), minY: r3(minY), maxY: r3(maxY) } : { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    coverage: r3(lit / cells.length),
    clipped: r3(clipped / m),
    layerShare: share.map((s) => r3(s / m)),
    refreshHz: gaps.map((g) => {
      if (g.length === 0) return 0;
      g.sort((p, q) => p - q);
      return Math.round((sampleRate / g[g.length >> 1]!) * 10) / 10;
    }),
    jumpShare: r3(travel > 0 ? jump / travel : 0),
    idle: r3(idle / m),
  };
}
