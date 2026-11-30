import { hexToRgb, PHOSPHOR_GREEN } from '../color.js';
import { encodePng } from './png.js';
import { rasterizeScope, scopeMetrics, type ScopeMetrics } from './raster.js';

/** A rendered scope signal: what the WAV contains and what the beam draws. */
export interface ScopeSignalData {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly owner: Int8Array;
  readonly sampleRate: number;
}

export interface StillOptions {
  /** Width in pixels (the XY picture is size x size; the waveforms sit below). */
  readonly size: number;
  /** Layer colours; omit for a monochrome, real-scope look. */
  readonly colors?: readonly string[];
  /** How much of the window the waveform strip shows. Default 30 ms. */
  readonly waveMs?: number;
}

export interface Still {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly metrics: ScopeMetrics;
}

const GRID: readonly [number, number, number] = [26, 42, 34];

function plot(rgb: Uint8Array, w: number, h: number, x: number, y: number, c: readonly [number, number, number]): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const at = (y * w + x) * 3;
  rgb[at] = Math.max(rgb[at]!, c[0]);
  rgb[at + 1] = Math.max(rgb[at + 1]!, c[1]);
  rgb[at + 2] = Math.max(rgb[at + 2]!, c[2]);
}

function line(rgb: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, c: readonly [number, number, number]): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let s = 0; s <= steps; s++) plot(rgb, w, h, Math.round(x0 + ((x1 - x0) * s) / steps), Math.round(y0 + ((y1 - y0) * s) / steps), c);
}

/**
 * One image a model can judge: the XY picture the signal draws (top) and the left / right
 * waveforms that draw it (bottom, left = X above, right = Y below), plus numbers.
 */
export function composeStill(sig: ScopeSignalData, o: StillOptions): Still {
  const size = Math.floor(o.size);
  const strip = Math.round(size * 0.3);
  const height = size + strip;
  const rgb = new Uint8Array(size * height * 3);
  const colors = o.colors;
  rgb.set(rasterizeScope(sig.x, sig.y, colors && colors.length > 0 ? { size, owner: sig.owner, colors } : { size }));
  // Graticule: centre cross and frame for the picture, a rule above the waveforms.
  const half = Math.floor(size / 2);
  for (let i = 0; i < size; i += 2) {
    plot(rgb, size, height, i, half, GRID);
    plot(rgb, size, height, half, i, GRID);
  }
  for (let i = 0; i < size; i++) plot(rgb, size, height, i, size, GRID);
  const n = Math.min(sig.x.length, Math.max(2, Math.round(((o.waveMs ?? 30) / 1000) * sig.sampleRate)));
  const to255 = (c: string): [number, number, number] => hexToRgb(c).map((v) => Math.round(v * 255)) as [number, number, number];
  const rgbOf = (colors ?? []).map(to255);
  const mono = to255(PHOSPHOR_GREEN);
  const lane = strip / 2;
  [sig.x, sig.y].forEach((ch, ci) => {
    const mid = size + lane * ci + lane / 2;
    for (let i = 0; i < size; i += 4) plot(rgb, size, height, i, Math.round(mid), GRID);
    for (let i = 1; i < n; i++) {
      const c = rgbOf[sig.owner[i]!] ?? mono;
      const x0 = ((i - 1) / (n - 1)) * (size - 1);
      const x1 = (i / (n - 1)) * (size - 1);
      line(rgb, size, height, x0, mid - ch[i - 1]! * lane * 0.45, x1, mid - ch[i]! * lane * 0.45, c);
    }
  });
  return { png: encodePng(rgb, size, height), width: size, height, metrics: scopeMetrics(sig.x, sig.y, sig.owner, Math.max(colors?.length ?? 0, 1 + Math.max(-1, ...sig.owner)), sig.sampleRate) };
}
