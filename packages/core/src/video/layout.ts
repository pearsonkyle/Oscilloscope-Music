import type { Size, VideoFormatId } from './formats.js';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface OverlayToggles {
  readonly title: boolean;
  readonly legend: boolean;
  readonly noteRoll: boolean;
  readonly spectrum: boolean;
  readonly progress: boolean;
}

export interface FrameLayout {
  /** Area clear of platform UI (captions, buttons); everything is drawn inside it. */
  readonly safe: Rect;
  readonly scope: Rect;
  readonly title: Rect | null;
  readonly legend: Rect | null;
  readonly noteRoll: Rect | null;
  readonly spectrum: Rect | null;
  readonly progress: Rect | null;
}

/** Safe-area insets as fractions of the frame: [top, right, bottom, left]. */
const INSETS: Record<VideoFormatId, readonly [number, number, number, number]> = {
  portrait_9x16: [0.1, 0.06, 0.18, 0.06],
  feed_4x5: [0.05, 0.05, 0.05, 0.05],
  square_1x1: [0.05, 0.05, 0.05, 0.05],
  landscape_16x9: [0.05, 0.05, 0.05, 0.05],
};

/** Bar heights as fractions of the safe-area height (stacked layouts). */
const BARS: Record<'title' | 'legend' | 'noteRoll' | 'spectrum' | 'progress', number> = {
  title: 0.085,
  legend: 0.045,
  noteRoll: 0.13,
  spectrum: 0.075,
  progress: 0.022,
};

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

function safeArea(id: VideoFormatId, size: Size): Rect {
  const [t, r, b, l] = INSETS[id];
  const x = size.width * l;
  const y = size.height * t;
  return rect(x, y, size.width * (1 - l - r), size.height * (1 - t - b));
}

type Slot = keyof typeof BARS | 'scope';

/** Portrait, feed and square: a vertical stack with the square scope taking what is left. */
function stacked(safe: Rect, on: OverlayToggles, gap: number): Omit<FrameLayout, 'safe'> {
  const order: Slot[] = ['title', 'scope', 'legend', 'noteRoll', 'spectrum', 'progress'];
  const active = order.filter((s) => s === 'scope' || on[s]);
  const fixed = active.reduce((sum, s) => sum + (s === 'scope' ? 0 : BARS[s] * safe.h), 0);
  const gaps = gap * (active.length - 1);
  const side = Math.max(0, Math.min(safe.w, safe.h - fixed - gaps));
  const total = fixed + gaps + side;
  let y = safe.y + (safe.h - total) / 2;
  const out: Record<Slot, Rect | null> = { title: null, scope: null, legend: null, noteRoll: null, spectrum: null, progress: null };
  for (const s of active) {
    const h = s === 'scope' ? side : BARS[s] * safe.h;
    out[s] = s === 'scope' ? rect(safe.x + (safe.w - side) / 2, y, side, side) : rect(safe.x, y, safe.w, h);
    y += h + gap;
  }
  return { ...out, scope: out.scope! };
}

/** Landscape: title on top, progress at the bottom, scope left, info column right. */
function sideBySide(safe: Rect, on: OverlayToggles, gap: number): Omit<FrameLayout, 'safe'> {
  const titleH = on.title ? BARS.title * safe.h : 0;
  const progH = on.progress ? BARS.progress * safe.h : 0;
  const top = safe.y + (on.title ? titleH + gap : 0);
  const midH = safe.h - (on.title ? titleH + gap : 0) - (on.progress ? progH + gap : 0);
  const column = on.legend || on.noteRoll || on.spectrum;
  const side = Math.min(midH, column ? safe.w * 0.5 : safe.w);
  const scopeX = column ? safe.x : safe.x + (safe.w - side) / 2;
  const scope = rect(scopeX, top + (midH - side) / 2, side, side);
  const cx = safe.x + side + gap;
  const cw = safe.w - side - gap;
  const legendH = on.legend ? 0.09 * midH : 0;
  const specH = on.spectrum ? 0.28 * midH : 0;
  const used = [on.legend, on.spectrum].filter(Boolean).length;
  const rollH = on.noteRoll ? midH - legendH - specH - gap * used : 0;
  let y = top;
  const take = (enabled: boolean, h: number): Rect | null => {
    if (!enabled) return null;
    const r = rect(cx, y, cw, h);
    y += h + gap;
    return r;
  };
  const legend = take(on.legend, legendH);
  const noteRoll = take(on.noteRoll, rollH);
  const spectrum = take(on.spectrum, on.noteRoll ? specH : midH - legendH - (on.legend ? gap : 0));
  return {
    title: on.title ? rect(safe.x, safe.y, safe.w, titleH) : null,
    scope,
    legend,
    noteRoll,
    spectrum,
    progress: on.progress ? rect(safe.x, safe.y + safe.h - progH, safe.w, progH) : null,
  };
}

/** Where each element of a video frame goes. Pure; shared by the preview and the encoder. */
export function layoutFrame(id: VideoFormatId, size: Size, on: OverlayToggles): FrameLayout {
  const safe = safeArea(id, size);
  const gap = Math.round(Math.min(size.width, size.height) * 0.012);
  return { safe, ...(id === 'landscape_16x9' ? sideBySide(safe, on, gap) : stacked(safe, on, gap)) };
}
