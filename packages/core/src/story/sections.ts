import { type ArcRole, type Section, type Story } from '../project/schema.js';

/** Seconds in one 4/4 bar. */
export const barSeconds = (bpm: number): number => 240 / bpm;

/** Snapping units the UI and tools offer (bars). */
export const SNAP_UNITS = [1, 4, 8, 16, 32] as const;

/** A section with sensible card defaults. */
export function newSection(id: string, role: ArcRole, bars: number, label = ''): Section {
  return { id, label, role, bars: Math.max(1, Math.round(bars)), energy: 0.5, transition: 'cut', palette: 'full', note: '', layers: {} };
}

export interface SectionSpan<T extends Pick<Section, 'bars'> = Section> {
  readonly section: T;
  readonly index: number;
  readonly startBar: number;
  readonly endBar: number;
}

/** Start and end bar of each section (contiguous from bar 0). */
export function sectionSpans<T extends Pick<Section, 'bars'>>(sections: readonly T[]): SectionSpan<T>[] {
  let bar = 0;
  return sections.map((section, index) => {
    const startBar = bar;
    bar += section.bars;
    return { section, index, startBar, endBar: bar };
  });
}

export const storyLengthBars = (sections: readonly Pick<Section, 'bars'>[]): number => sections.reduce((a, s) => a + s.bars, 0);

/** Round a bar count to the nearest whole unit, never below one unit. */
export const snapBars = (bars: number, unit: number): number => Math.max(unit, Math.round(bars / unit) * unit);

/**
 * Snap section boundaries (not lengths) to the unit grid, so rounding never accumulates
 * along the song. Each section keeps at least one unit.
 */
export function snapSections(sections: readonly Section[], unit: number): Section[] {
  let prev = 0;
  let raw = 0;
  return sections.map((s) => {
    raw += s.bars;
    const end = Math.max(prev + unit, Math.round(raw / unit) * unit);
    const out = { ...s, bars: end - prev };
    prev = end;
    return out;
  });
}

export const storyActive = (story: Story | undefined): story is Story => Boolean(story?.enabled && story.sections.length > 0);

export interface SectionAt extends SectionSpan {
  /** Bars since the section started (fractional; negative never, pre-roll counts as 0). */
  readonly barInSection: number;
  /** Bars since bar 0 of the story. */
  readonly bar: number;
}

/** The section playing at a song time. Before bar 0 is the first section; after the end, the last holds. */
export function sectionAt(story: Story, bpm: number, seconds: number): SectionAt | null {
  if (!storyActive(story)) return null;
  const bar = Math.max(0, (seconds - story.offsetSec) / barSeconds(bpm));
  const spans = sectionSpans(story.sections);
  const span = spans.find((s) => bar < s.endBar) ?? spans[spans.length - 1]!;
  return { ...span, bar, barInSection: Math.max(0, bar - span.startBar) };
}

/** Song time where a section starts. */
export const sectionStartSec = (story: Story, bpm: number, index: number): number =>
  story.offsetSec + (sectionSpans(story.sections)[index]?.startBar ?? 0) * barSeconds(bpm);

/** Unique section id not already used. */
export function nextSectionId(taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) if (!used.has(`sec_${i}`)) return `sec_${i}`;
}

