import type { Layer } from '../project/schema.js';

/**
 * What a layer sounds like, in six plain numbers (0..1) we compute ourselves: no model, no
 * download. They are the axes of the look table (looks.ts).
 */
export interface LayerCharacter {
  /** How high it sits: MIDI 24 (C1) → 0, MIDI 96 (C7) → 1. */
  readonly register: number;
  /** Hit strength: sharp attacks, kick pitch drops, accents. */
  readonly punch: number;
  /** Hits per 16th step. */
  readonly density: number;
  /** How long each note rings compared with its step (a drone is 1). */
  readonly sustain: number;
  /** Noise in the voice (hats, snares): beam fuzz. */
  readonly noise: number;
  /** Pitch movement: note range, slides and filter sweep. */
  readonly motion: number;
}

export const CHARACTER_KEYS = ['register', 'punch', 'density', 'sustain', 'noise', 'motion'] as const satisfies readonly (keyof LayerCharacter)[];

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const registerOfMidi = (midi: number): number => clamp01((midi - 24) / 72);
const freqToMidi = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Character of a layer from its own pattern and synth voice (what the app plays). */
export function characterFromLayer(layer: Layer): LayerCharacter {
  const { synth, seq } = layer;
  const noise = clamp01(synth.noise);
  if (!seq) {
    // Drone at freqHz: one endless note.
    return { register: registerOfMidi(freqToMidi(layer.freqHz)), punch: 0, density: 0, sustain: 1, noise, motion: clamp01(0.2 * synth.envMod * synth.resonance * 1.5) };
  }
  const notes = seq.steps.filter((s) => s.n !== null);
  if (!notes.length) return { register: registerOfMidi(freqToMidi(layer.freqHz)), punch: 0, density: 0, sustain: 0, noise, motion: 0 };
  const midis = notes.map((s) => s.n!);
  const range = Math.max(...midis) - Math.min(...midis);
  const slides = notes.filter((s) => s.s).length / notes.length;
  const accents = notes.filter((s) => s.a).length / notes.length;
  // A note rings for the gate if the voice sustains, otherwise roughly for its decay.
  const ring = synth.sustain + (1 - synth.sustain) * clamp01(synth.decay);
  const sharp = synth.attack < 0.01 ? 1 - synth.sustain : 0;
  return {
    register: registerOfMidi(median(midis)),
    punch: clamp01(0.6 * clamp01(synth.pitchDrop / 24) + 0.3 * sharp + 0.15 * accents * synth.accent),
    density: clamp01(notes.length / seq.steps.length),
    sustain: clamp01(seq.gate * ring),
    noise,
    motion: clamp01(0.55 * clamp01(range / 12) + 0.25 * clamp01(slides * 4) + 0.2 * synth.envMod * clamp01(synth.resonance * 1.5)),
  };
}

/** Register of each analysis band (kick, bass, mid, high). */
const BAND_REGISTER = [0.05, 0.3, 0.6, 0.9] as const;

/**
 * Character of one band envelope of an imported track (0..1 per hop). Onsets are fast rises
 * (normalised to the band's own loud level, so quiet stems still count) with a 60 ms refractory
 * window; density is onsets per 16th step at the song tempo. An envelope carries no pitch, so
 * register comes from the band and motion is left neutral.
 */
export function characterFromEnvelope(env: Float32Array, hopSec: number, bpm: number, band: number): LayerCharacter {
  const register = BAND_REGISTER[Math.min(3, Math.max(0, band))] ?? 0.5;
  const noise = band >= 3 ? 0.7 : 0.1;
  const neutral = { register, noise, motion: 0.3 };
  const n = env.length;
  if (n < 3 || !(hopSec > 0)) return { ...neutral, punch: 0, density: 0, sustain: 0 };
  const sorted = Float32Array.from(env).sort();
  const loud = sorted[Math.min(n - 1, Math.floor(n * 0.95))]!;
  if (!(loud > 1e-4)) return { ...neutral, punch: 0, density: 0, sustain: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += env[i]!;
  const refractory = Math.max(1, Math.round(0.06 / hopSec));
  const rises: number[] = [];
  let last = -refractory;
  for (let i = 2; i < n; i++) {
    const v = env[i]! / loud;
    const rise = v - Math.min(env[i - 1]!, env[i - 2]!) / loud;
    if (rise > 0.15 && v > 0.3 && i - last >= refractory) {
      rises.push(Math.min(1, rise));
      last = i;
    }
  }
  const steps = (n * hopSec) / (60 / (bpm * 4));
  return {
    ...neutral,
    punch: rises.length ? clamp01(rises.reduce((a, r) => a + r, 0) / rises.length) : 0,
    density: clamp01(rises.length / steps),
    sustain: clamp01(sum / n / loud),
  };
}
