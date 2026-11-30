import { freqToNote, midiToFreq, notesInWindow, type Layer, type Rect } from '@phosphor/core';
import { glyphFor } from '../components/glyphs';

/** Canvas 2D drawing for video overlays. Each function draws one element inside its rect. */
type Ctx = CanvasRenderingContext2D;

const BG = '#05070a';
const PHOSPHOR = '#39ff88';
const TEXT = '#e6f2ec';
const DIM = '#7d8f88';
const LINE = '#1e2a33';
const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

export interface FrameInfo {
  /** Seconds since the start of the video. */
  readonly t: number;
  readonly duration: number;
  readonly bpm: number;
  readonly key: string | null;
}

const panel = (ctx: Ctx, r: Rect, radius: number) => {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radius);
  ctx.fillStyle = 'rgba(11, 16, 22, 0.72)';
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = Math.max(1, r.h * 0.01);
  ctx.stroke();
};

const fit = (ctx: Ctx, text: string, maxW: number): string => {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
};

/** Background: near-black with a soft phosphor vignette. */
export function drawBackground(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.7);
  g.addColorStop(0, 'rgba(57, 255, 136, 0.06)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Scope bezel and graticule, drawn under the beam image. */
export function drawGraticule(ctx: Ctx, r: Rect): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, r.w * 0.03);
  ctx.fillStyle = '#020304';
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = 'rgba(57, 255, 136, 0.07)';
  ctx.lineWidth = Math.max(1, r.w / 900);
  for (let i = 1; i < 8; i++) {
    const x = r.x + (r.w * i) / 8;
    const y = r.y + (r.h * i) / 8;
    ctx.beginPath();
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawScopeFrame(ctx: Ctx, r: Rect): void {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, r.w * 0.03);
  ctx.strokeStyle = 'rgba(57, 255, 136, 0.22)';
  ctx.lineWidth = Math.max(1, r.w / 500);
  ctx.stroke();
}

/** Title card: track title and artist, with tempo and key chips. Fades in once, no flashing. */
export function drawTitle(ctx: Ctx, r: Rect, title: string, artist: string, info: FrameInfo): void {
  const alpha = Math.min(1, info.t / 0.8);
  ctx.save();
  ctx.globalAlpha = alpha;
  const big = r.h * 0.5;
  const small = r.h * 0.26;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = TEXT;
  ctx.font = `700 ${big}px ${SANS}`;
  const chips = [`${Math.round(info.bpm)} BPM`, ...(info.key ? [info.key] : [])];
  ctx.font = `600 ${small}px ${MONO}`;
  const chipW = chips.reduce((s, c) => s + ctx.measureText(c).width + small * 1.6, 0);
  ctx.font = `700 ${big}px ${SANS}`;
  ctx.shadowColor = 'rgba(57, 255, 136, 0.45)';
  ctx.shadowBlur = big * 0.35;
  ctx.fillText(fit(ctx, title || 'Untitled', r.w - chipW - small), r.x, r.y + big * 1.0);
  ctx.shadowBlur = 0;
  if (artist) {
    ctx.fillStyle = DIM;
    ctx.font = `500 ${small * 1.15}px ${SANS}`;
    ctx.fillText(fit(ctx, artist, r.w - chipW - small), r.x, r.y + big * 1.0 + small * 1.55);
  }
  ctx.font = `600 ${small}px ${MONO}`;
  let x = r.x + r.w;
  for (const c of chips.reverse()) {
    const w = ctx.measureText(c).width + small * 1.2;
    x -= w;
    ctx.beginPath();
    ctx.roundRect(x, r.y + big * 0.25, w, small * 1.6, small * 0.8);
    ctx.strokeStyle = PHOSPHOR;
    ctx.lineWidth = Math.max(1, small * 0.08);
    ctx.stroke();
    ctx.fillStyle = PHOSPHOR;
    ctx.fillText(c, x + small * 0.6, r.y + big * 0.25 + small * 1.15);
    x -= small * 0.4;
  }
  ctx.restore();
}

/** Legend: glyph + name + note for each visible layer (never colour alone). */
export function drawLegend(ctx: Ctx, r: Rect, layers: readonly Layer[]): void {
  const shown = layers.filter((l) => l.visible);
  if (!shown.length) return;
  const cell = r.w / shown.length;
  const size = Math.min(r.h * 0.5, cell / 6.5);
  ctx.save();
  ctx.textBaseline = 'middle';
  shown.forEach((l, i) => {
    const x = r.x + cell * i;
    const cy = r.y + r.h / 2;
    ctx.font = `700 ${size}px ${SANS}`;
    ctx.fillStyle = l.color;
    ctx.fillText(glyphFor(l.id), x, cy);
    const gw = ctx.measureText(glyphFor(l.id)).width + size * 0.35;
    const first = l.seq?.steps.find((st) => st.n !== null)?.n;
    const note = first !== undefined && first !== null ? freqToNote(midiToFreq(first)).name : freqToNote(l.freqHz).name;
    ctx.font = `500 ${size * 0.7}px ${MONO}`;
    const noteW = ctx.measureText(note).width + size * 0.6;
    ctx.font = `600 ${size * 0.8}px ${SANS}`;
    ctx.fillStyle = TEXT;
    const name = fit(ctx, l.name, cell - gw - noteW);
    ctx.fillText(name, x + gw, cy);
    const nw = ctx.measureText(name).width + size * 0.35;
    ctx.font = `500 ${size * 0.7}px ${MONO}`;
    ctx.fillStyle = DIM;
    ctx.fillText(note, x + gw + nw, cy);
  });
  ctx.restore();
}

const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

/** Kicks and noise hits read better as drum lanes than as pitches. */
const isPercussive = (l: Layer): boolean => l.synth.noise >= 0.5 || l.synth.pitchDrop >= 12;
const layerNotes = (l: Layer): number[] => (l.seq ? l.seq.steps.flatMap((s) => (s.n === null ? [] : [s.n])) : [freqToNote(l.freqHz).midi]);

/**
 * Note roll: a scrolling piano roll of the actual patterns. Pitched layers get semitone rows
 * (black keys shaded, octaves labelled); kicks and noise hits get drum lanes at the bottom.
 * The playhead sits at 75% width; notes ahead of it are dimmed; beats and bars scroll past.
 */
export function drawNoteRoll(ctx: Ctx, r: Rect, layers: readonly Layer[], info: FrameInfo, level: readonly number[]): void {
  panel(ctx, r, r.h * 0.08);
  const shown = layers.map((l, i) => ({ l, i })).filter(({ l }) => l.visible);
  const drums = shown.filter(({ l }) => isPercussive(l));
  const pitched = shown.filter(({ l }) => !isPercussive(l));
  const notes = pitched.flatMap(({ l }) => layerNotes(l));
  const lo = (notes.length ? Math.min(...notes) : 48) - 2;
  const hi = Math.max(notes.length ? Math.max(...notes) : 60, lo + 10) + 2;
  const rows = hi - lo + 1;
  const pad = r.h * 0.08;
  const inner = { x: r.x + pad * 3.2, y: r.y + pad, w: r.w - pad * 4.2, h: r.h - pad * 2 };
  const laneH = drums.length ? Math.min(inner.h * 0.14, inner.h / (4 + drums.length)) : 0;
  const pitchH = inner.h - laneH * drums.length;
  const rowH = pitchH / rows;
  const rowY = (midi: number) => inner.y + (hi - midi) * rowH;
  const laneY = (k: number) => inner.y + pitchH + k * laneH;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  for (let m = lo; m <= hi; m++) {
    ctx.fillStyle = BLACK_KEYS.has(((m % 12) + 12) % 12) ? 'rgba(0, 0, 0, 0.35)' : 'rgba(255, 255, 255, 0.015)';
    ctx.fillRect(inner.x, rowY(m), inner.w, rowH);
    if (m % 12 === 0) {
      ctx.fillStyle = DIM;
      ctx.font = `500 ${Math.min(r.h * 0.09, Math.max(rowH * 1.4, r.h * 0.06))}px ${MONO}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(freqToNote(midiToFreq(m)).name, r.x + pad * 0.6, rowY(m) + rowH / 2);
    }
  }
  drums.forEach(({ l }, k) => {
    ctx.fillStyle = k % 2 ? 'rgba(255, 255, 255, 0.02)' : 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(inner.x, laneY(k), inner.w, laneH);
    ctx.fillStyle = l.color;
    ctx.font = `700 ${laneH * 0.7}px ${SANS}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(glyphFor(l.id), r.x + pad * 1.2, laneY(k) + laneH / 2);
  });
  // Beat grid: 2 bars behind the playhead, half a bar ahead.
  const beat = 60 / info.bpm;
  const span = beat * 4 * 2;
  const head = inner.x + inner.w * 0.75;
  const pxPerSec = inner.w / span;
  const t0 = info.t - span * 0.75;
  const t1 = info.t + span * 0.25;
  for (let b = Math.floor(t0 / beat); b * beat <= t1; b++) {
    const x = head + (b * beat - info.t) * pxPerSec;
    if (x < inner.x || x > inner.x + inner.w) continue;
    ctx.strokeStyle = b % 4 === 0 ? 'rgba(57, 255, 136, 0.22)' : 'rgba(57, 255, 136, 0.07)';
    ctx.lineWidth = Math.max(1, r.h * (b % 4 === 0 ? 0.012 : 0.006));
    ctx.beginPath();
    ctx.moveTo(x, inner.y);
    ctx.lineTo(x, inner.y + inner.h);
    ctx.stroke();
  }
  const xAt = (sec: number) => head + (sec - info.t) * pxPerSec;
  const drawNotes = (l: Layer, i: number, yFor: (n: number) => number, h: number) => {
    if (!l.seq) {
      // Drone: one sustained bar.
      const x0 = Math.max(inner.x, xAt(0));
      ctx.globalAlpha = 0.45 + 0.55 * (level[i] ?? 1);
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.roundRect(x0, yFor(freqToNote(l.freqHz).midi), head - x0, h, h * 0.4);
      ctx.fill();
      return;
    }
    for (const note of notesInWindow(l.seq, info.bpm, t0 - 1, t1)) {
      const x0 = Math.max(inner.x, xAt(note.start));
      const x1 = Math.min(inner.x + inner.w, xAt(note.start + note.dur));
      if (x1 <= inner.x || x0 >= inner.x + inner.w) continue;
      const playing = note.start <= info.t && info.t < note.start + note.dur;
      ctx.globalAlpha = note.start > info.t ? 0.3 : playing ? 1 : note.accent ? 0.95 : 0.7;
      ctx.fillStyle = l.color;
      ctx.shadowColor = l.color;
      ctx.shadowBlur = playing ? h * 1.5 : 0;
      ctx.beginPath();
      ctx.roundRect(x0, yFor(note.n), Math.max(2, x1 - x0), h, Math.min(h * 0.4, (x1 - x0) / 2));
      ctx.fill();
      if (note.accent) ctx.fillRect(x0, yFor(note.n) - h * 0.35, Math.max(2, x1 - x0), Math.max(1, h * 0.18));
      ctx.shadowBlur = 0;
    }
  };
  pitched.forEach(({ l, i }) => drawNotes(l, i, (n) => rowY(n) + rowH * 0.1, Math.max(2, rowH * 0.8)));
  drums.forEach(({ l, i }, k) => drawNotes(l, i, () => laneY(k) + laneH * 0.2, laneH * 0.6));
  ctx.globalAlpha = 1;
  // Playhead.
  ctx.strokeStyle = 'rgba(230, 242, 236, 0.75)';
  ctx.lineWidth = Math.max(1, r.h * 0.012);
  ctx.beginPath();
  ctx.moveTo(head, inner.y);
  ctx.lineTo(head, inner.y + inner.h);
  ctx.stroke();
  ctx.restore();
}

/**
 * Track lanes: with an imported track there are no notes to show, so each layer gets a lane
 * with the level of the band it follows, scrolling past the same playhead and beat grid.
 */
export function drawTrackLanes(ctx: Ctx, r: Rect, layers: readonly Layer[], info: FrameInfo, levelsAt: (videoSec: number) => readonly number[]): void {
  panel(ctx, r, r.h * 0.08);
  const shown = layers.map((l, i) => ({ l, i })).filter(({ l }) => l.visible);
  if (!shown.length) return;
  const pad = r.h * 0.08;
  const inner = { x: r.x + pad * 3.2, y: r.y + pad, w: r.w - pad * 4.2, h: r.h - pad * 2 };
  const laneH = inner.h / shown.length;
  const beat = 60 / info.bpm;
  const span = beat * 8;
  const head = inner.x + inner.w * 0.75;
  const pxPerSec = inner.w / span;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  for (let b = Math.floor((info.t - span * 0.75) / beat); b * beat <= info.t + span * 0.25; b++) {
    const x = head + (b * beat - info.t) * pxPerSec;
    if (x < inner.x || x > inner.x + inner.w || b < 0) continue;
    ctx.strokeStyle = b % 4 === 0 ? 'rgba(57, 255, 136, 0.22)' : 'rgba(57, 255, 136, 0.07)';
    ctx.lineWidth = Math.max(1, r.h * (b % 4 === 0 ? 0.012 : 0.006));
    ctx.beginPath();
    ctx.moveTo(x, inner.y);
    ctx.lineTo(x, inner.y + inner.h);
    ctx.stroke();
  }
  const cols = Math.max(32, Math.round(inner.w / Math.max(2, r.h * 0.02)));
  const samples = Array.from({ length: cols + 1 }, (_, c) => {
    const sec = info.t + ((inner.x + (c / cols) * inner.w - head) / pxPerSec);
    return sec < 0 ? null : levelsAt(sec);
  });
  shown.forEach(({ l, i }, k) => {
    const mid = inner.y + (k + 0.5) * laneH;
    ctx.fillStyle = l.color;
    ctx.font = `700 ${Math.min(laneH * 0.5, r.h * 0.12)}px ${SANS}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(glyphFor(l.id), r.x + pad * 1.2, mid);
    // Mirrored envelope, dimmer ahead of the playhead.
    for (const [from, to, alpha] of [
      [0, Math.round(cols * 0.75), 0.9],
      [Math.round(cols * 0.75), cols, 0.3],
    ] as const) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let c = from; c <= to; c++) {
        const v = samples[c]?.[i] ?? 0;
        const x = inner.x + (c / cols) * inner.w;
        if (c === from) ctx.moveTo(x, mid - v * laneH * 0.42);
        else ctx.lineTo(x, mid - v * laneH * 0.42);
      }
      for (let c = to; c >= from; c--) ctx.lineTo(inner.x + (c / cols) * inner.w, mid + (samples[c]?.[i] ?? 0) * laneH * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });
  ctx.strokeStyle = 'rgba(230, 242, 236, 0.75)';
  ctx.lineWidth = Math.max(1, r.h * 0.012);
  ctx.beginPath();
  ctx.moveTo(head, inner.y);
  ctx.lineTo(head, inner.y + inner.h);
  ctx.stroke();
  ctx.restore();
}

/** Spectrum: log-frequency bars with falling peak caps. */
export function drawSpectrum(ctx: Ctx, r: Rect, bands: readonly number[], peaks: readonly number[]): void {
  const n = bands.length;
  if (!n) return;
  const gap = (r.w / n) * 0.25;
  const bw = r.w / n - gap;
  const grad = ctx.createLinearGradient(0, r.y + r.h, 0, r.y);
  grad.addColorStop(0, 'rgba(57, 255, 136, 0.25)');
  grad.addColorStop(1, PHOSPHOR);
  ctx.save();
  for (let i = 0; i < n; i++) {
    const x = r.x + i * (bw + gap) + gap / 2;
    const h = Math.max(r.h * 0.02, bands[i]! * r.h);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, r.y + r.h - h, bw, h, Math.min(bw / 3, 6));
    ctx.fill();
    const p = r.y + r.h - Math.max(r.h * 0.02, (peaks[i] ?? 0) * r.h);
    ctx.fillStyle = TEXT;
    ctx.fillRect(x, p - r.h * 0.03, bw, Math.max(1, r.h * 0.025));
  }
  ctx.restore();
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Progress: elapsed / total with bar ticks. */
export function drawProgress(ctx: Ctx, r: Rect, info: FrameInfo): void {
  const label = r.h * 0.9;
  ctx.save();
  ctx.font = `500 ${label}px ${MONO}`;
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText('00:00').width + label;
  const track = { x: r.x + tw, y: r.y + r.h * 0.4, w: r.w - tw * 2, h: r.h * 0.2 };
  ctx.fillStyle = DIM;
  ctx.fillText(clock(info.t), r.x, r.y + r.h / 2);
  ctx.textAlign = 'right';
  ctx.fillText(clock(info.duration), r.x + r.w, r.y + r.h / 2);
  ctx.fillStyle = LINE;
  ctx.fillRect(track.x, track.y, track.w, track.h);
  const bar = (60 / info.bpm) * 4;
  ctx.fillStyle = 'rgba(125, 143, 136, 0.6)';
  for (let b = bar; b < info.duration; b += bar) ctx.fillRect(track.x + (b / info.duration) * track.w, track.y - track.h, Math.max(1, track.h * 0.25), track.h * 3);
  ctx.fillStyle = PHOSPHOR;
  ctx.fillRect(track.x, track.y, track.w * Math.min(1, info.t / info.duration), track.h);
  ctx.restore();
}
