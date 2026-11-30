const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

export interface Note {
  /** Scientific pitch name, e.g. "A4". */
  readonly name: string;
  readonly midi: number;
  /** Offset from the named note, rounded to whole cents. */
  readonly cents: number;
}

/** Nearest equal-tempered note (A4 = 440 Hz). */
export function freqToNote(freqHz: number, a4 = 440): Note {
  const exact = 69 + 12 * Math.log2(freqHz / a4);
  const midi = Math.round(exact);
  const cents = Math.round((exact - midi) * 100) + 0; // + 0 turns -0 into 0
  return { name: `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`, midi, cents };
}

/** MIDI note number to name, e.g. 69 → A4. */
export const noteName = (midi: number): string => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

export const midiToFreq = (midi: number, a4 = 440): number => a4 * Math.pow(2, (midi - 69) / 12);
