import type { Sequence, Step } from '../project/schema.js';

/** Samples per 16th-note step. */
export const samplesPerStep = (bpm: number, sampleRate: number): number => (sampleRate * 60) / (bpm * 4);

/** Absolute 16th-step index that contains `sample`. */
export const stepAt = (sample: number, bpm: number, sampleRate: number): number => Math.floor(sample / samplesPerStep(bpm, sampleRate));

const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * Compact pattern notation for presets and tools: space-separated steps.
 * `A2` note, `.` rest, `>` accent, `~` slide into the next step; `#`/`b` sharps and flats.
 * Example: "A1 A2~ A1 . C2> ".
 */
export function parsePattern(src: string): Step[] {
  return src
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '|')
    .map((tok) => {
      if (tok === '.') return { n: null };
      const m = /^([A-G])([#b]?)(-?\d)([>~]*)$/.exec(tok);
      if (!m) throw new Error(`Bad step "${tok}": expected a note like A2, C#3, Bb1 (optionally > accent, ~ slide) or "."`);
      const [, letter, acc, oct, flags] = m;
      const n = PITCH[letter!]! + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + (Number(oct) + 1) * 12;
      const step: Step = { n };
      if (flags!.includes('>')) step.a = true;
      if (flags!.includes('~')) step.s = true;
      return step;
    });
}

export interface RollNote {
  readonly step: number;
  readonly n: number;
  /** Seconds from the song start. */
  readonly start: number;
  readonly dur: number;
  readonly accent: boolean;
  readonly slide: boolean;
}

/** Notes of a looping sequence that start inside [t0, t1) seconds (negative time has none). */
export function notesInWindow(seq: Sequence, bpm: number, t0: number, t1: number): RollNote[] {
  const stepSec = 60 / (bpm * 4);
  const out: RollNote[] = [];
  const len = seq.steps.length;
  for (let s = Math.max(0, Math.ceil(t0 / stepSec - 1e-9)); s * stepSec < t1; s++) {
    const st = seq.steps[s % len]!;
    if (st.n === null) continue;
    out.push({ step: s, n: st.n, start: s * stepSec, dur: (st.s ? 1 : seq.gate) * stepSec, accent: st.a === true, slide: st.s === true });
  }
  return out;
}

/** Radians of one-turn-per-bar rotation at `seconds` into the song (4/4). */
export const barAngle = (seconds: number, bpm: number): number => (seconds * bpm * 2 * Math.PI) / 240;
