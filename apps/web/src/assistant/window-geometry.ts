/** Geometry for the floating assistant window. Pure, so it is unit tested. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Delta {
  dx: number;
  dy: number;
}

export const MIN_SIZE: Size = { width: 280, height: 260 };
const DEFAULT_SIZE: Size = { width: 380, height: 520 };
const MARGIN = 16;
export const STORAGE_KEY = 'phosphor.ui.assistantRect';

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Keep the window inside the viewport and no smaller than MIN_SIZE (or the viewport). */
export function clampRect(r: Rect, vp: Size): Rect {
  const width = Math.round(clamp(r.width, Math.min(MIN_SIZE.width, vp.width), vp.width));
  const height = Math.round(clamp(r.height, Math.min(MIN_SIZE.height, vp.height), vp.height));
  return { x: Math.round(clamp(r.x, 0, vp.width - width)), y: Math.round(clamp(r.y, 0, vp.height - height)), width, height };
}

export function defaultRect(vp: Size): Rect {
  const width = Math.min(DEFAULT_SIZE.width, vp.width - 2 * MARGIN);
  const height = Math.min(DEFAULT_SIZE.height, vp.height - 2 * MARGIN);
  return clampRect({ x: vp.width - MARGIN - width, y: vp.height - MARGIN - height, width, height }, vp);
}

export const moveRect = (r: Rect, d: Delta, vp: Size): Rect => clampRect({ ...r, x: r.x + d.dx, y: r.y + d.dy }, vp);

/** Resize from the top-left grip: the bottom-right corner stays put. */
export function resizeRect(r: Rect, d: Delta, vp: Size): Rect {
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  const width = clamp(r.width - d.dx, MIN_SIZE.width, right);
  const height = clamp(r.height - d.dy, MIN_SIZE.height, bottom);
  return clampRect({ x: right - width, y: bottom - height, width, height }, vp);
}

/** Validate a stored rect (localStorage is user-controlled input). */
export function parseRect(raw: string | null): Rect | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Record<string, unknown>;
    const keys = ['x', 'y', 'width', 'height'] as const;
    if (!keys.every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]))) return null;
    return { x: o.x as number, y: o.y as number, width: o.width as number, height: o.height as number };
  } catch {
    return null;
  }
}

/** Phone bottom sheet: a fraction of the viewport height, kept usable. */
export const sheetHeight = (fraction: number, vh: number): number => Math.round(clamp(fraction, 0.35, 0.92) * vh);
