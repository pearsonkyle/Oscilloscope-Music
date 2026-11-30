import { DEFAULT_SYNTH, defaultVideo, type Layer, type Picture, type Project, type Sequence, type Shape, type Synth } from '../project/schema.js';
import { parsePattern } from '../music/sequence.js';
import { midiToFreq } from '../music/notes.js';

export type PresetRole = 'drums' | 'bass' | 'vocals' | 'other' | 'fx';

export interface PresetLayer {
  readonly role: PresetRole;
  readonly name: string;
  readonly color: string;
  readonly shape: Shape;
  /** Base note for the wavetable size (and the drone if seq is null). */
  readonly baseNote: number;
  readonly seq: Sequence | null;
  readonly synth: Partial<Synth>;
  /** Place in the scene. Presets default to a clean, gently pulsing shape. */
  readonly picture: Partial<Picture>;
  readonly intensity?: number;
  readonly persistence?: number;
  readonly glow?: number;
}

export interface Preset {
  readonly id: string;
  readonly name: string;
  readonly genre: 'trance' | 'acid' | 'psytrance' | 'techno' | 'phonk' | 'melodic';
  readonly bpm: number;
  readonly key: string;
  readonly description: string;
  readonly layers: readonly PresetLayer[];
}

const seq = (pattern: string, gate = 0.6): Sequence => ({ steps: parsePattern(pattern), gate });
const liss = (a: number, b: number, phase = Math.PI / 2): Shape => ({ kind: 'lissajous', a, b, phase });
const spiralShape = (turns: number, arms: 1 | 2 = 2, lobes = 0, depth = 0): Shape => ({ kind: 'spiral', turns, arms, lobes, depth });
const mesh = (primitive: 'cube' | 'icosphere' | 'mushroom' | 'torus' | 'pyramid' | 'star'): Shape => ({ kind: 'mesh', primitive, subdivisions: 0 });

/** Preset look: crisp shapes that breathe with the music instead of smearing. */
const PRESET_PICTURE: Picture = { x: 0, y: 0, scale: 1, pulse: 0.3, warp: 0.1, spin: 0.125 };

/**
 * Scene slots. Every preset is composed the same way: the kick is a ring framing the screen,
 * the main voice is the centre subject, and two accents sit above and below (or flank it).
 */
const FRAME: Partial<Picture> = { scale: 0.97, pulse: 0.1, warp: 0, spin: 0 };
const CENTRE: Partial<Picture> = { scale: 0.5 };
const TOP: Partial<Picture> = { y: 0.62, scale: 0.26 };
const BOTTOM: Partial<Picture> = { y: -0.62, scale: 0.26 };
const LEFT: Partial<Picture> = { x: -0.6, y: -0.34, scale: 0.3 };
const RIGHT: Partial<Picture> = { x: 0.6, y: -0.34, scale: 0.3 };

/** Four-on-the-floor kick: a ring around the scene that punches on every hit. */
const kick = (note: string, synth: Partial<Synth> = {}, pattern = `${note} . . . ${note} . . . ${note} . . . ${note} . . .`): PresetLayer => ({
  role: 'drums',
  name: 'Kick',
  color: '#ffb020',
  shape: liss(1, 1),
  baseNote: 33,
  seq: seq(pattern, 0.9),
  synth: { pitchDrop: 30, pitchDecay: 0.045, decay: 0.28, sustain: 0, release: 0.05, drive: 0.35, level: 1.2, sub: 0.35, ...synth },
  picture: FRAME,
  persistence: 0.12,
  glow: 0.35,
});

/**
 * Factory presets. Every pattern here is original, written for PHOSPHOR in the style of
 * its genre; none reproduces an existing track.
 */
export const PRESETS: readonly Preset[] = [
  {
    id: 'spiral_bloom',
    name: 'Spiral Bloom',
    genre: 'melodic',
    bpm: 124,
    key: 'C minor',
    description: 'Pure spirals, drawn by the sound itself: a counter-wound pair breathing with the bass, a five-petal bloom for the lead and a tight coil for the hats.',
    layers: [
      kick('C1', { drive: 0.25, decay: 0.3 }),
      {
        role: 'bass',
        name: 'Twin spiral',
        color: '#39ff88',
        shape: spiralShape(9, 2),
        baseNote: 36,
        seq: seq('C2 . . C2 . . C2 . . . D#2 . . . C2 . | C2 . . C2 . . C2 . . . G1 . . . A#1 .', 0.85),
        synth: { cutoff: 0.5, resonance: 0.15, envMod: 0.3, attack: 0.005, decay: 0.35, sustain: 0.5, release: 0.12, level: 0.9, duck: 0.5, sub: 0.5 },
        picture: { ...CENTRE, scale: 0.56, pulse: 0.35, warp: 0, spin: 0.25 },
        glow: 0.6,
      },
      {
        role: 'vocals',
        name: 'Bloom lead',
        color: '#ff3ea5',
        shape: spiralShape(5, 1, 5, 0.6),
        baseNote: 60,
        seq: seq('G3 . . D#4 . . D4 . . C4 . . D4 . D#4 . | G3 . . D#4 . . F4 . . D#4 . . D4 . A#3 .', 0.8),
        synth: { cutoff: 0.6, resonance: 0.2, envMod: 0.35, attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.2, glide: 0.02, level: 0.6, duck: 0.3, delay: 0.35, detune: 0.5 },
        picture: { ...TOP, pulse: 0.5, warp: 0, spin: -0.5 },
      },
      {
        role: 'other',
        name: 'Coil hats',
        color: '#00d8ff',
        shape: spiralShape(14, 1),
        baseNote: 84,
        seq: seq('. . C6 . . . C6 . . . C6 . . . C6 C6', 0.3),
        synth: { noise: 0.5, decay: 0.05, sustain: 0, release: 0.02, level: 0.3, delay: 0.12 },
        picture: { ...BOTTOM, pulse: 0.7, warp: 0, spin: 1 },
        persistence: 0.1,
      },
    ],
  },
  {
    id: 'dune_runner',
    name: 'Dune Runner',
    genre: 'trance',
    bpm: 138,
    key: 'E minor',
    description: 'Driving 16th-note trance stabs over an offbeat bass, a pyramid in the dunes and starlight hats.',
    layers: [
      kick('E1'),
      {
        role: 'bass',
        name: 'Offbeat bass',
        color: '#00d8ff',
        shape: mesh('pyramid'),
        baseNote: 40,
        seq: seq('. . E2 . . . E2 . . . E2 . . . G2 . | . . E2 . . . E2 . . . D2 . . . B1 .', 0.7),
        synth: { cutoff: 0.32, resonance: 0.3, envMod: 0.45, decay: 0.16, sustain: 0, release: 0.04, drive: 0.25, duck: 0.5, sub: 0.5 },
        picture: { ...CENTRE, y: -0.08, pulse: 0.35 },
      },
      {
        role: 'vocals',
        name: 'Stab lead',
        color: '#ff3ea5',
        shape: liss(2, 3),
        baseNote: 52,
        seq: seq('E3> E3 E3 . E3 E3 G3 . E3> E3 E3 . D3 D3 B2 . | E3> E3 E3 . E3 E3 A3 . G3> G3 G3 . F#3 F#3 D3 .', 0.55),
        synth: { cutoff: 0.55, resonance: 0.35, envMod: 0.5, decay: 0.12, sustain: 0.15, release: 0.04, accent: 0.45, drive: 0.45, duck: 0.3, delay: 0.35, detune: 0.5 },
        picture: { ...TOP, warp: 0.25, spin: 0.25 },
      },
      {
        role: 'other',
        name: 'Star hats',
        color: '#b48cff',
        shape: mesh('star'),
        baseNote: 76,
        seq: seq('E5 . E5> . E5 . E5> . E5 . E5> . E5 . E5> E5', 0.3),
        synth: { noise: 0.85, decay: 0.035, sustain: 0, release: 0.02, cutoff: 0.95, accent: 0.6, level: 0.45, delay: 0.12 },
        picture: { ...BOTTOM, pulse: 0.6, warp: 0.15, spin: 0.5 },
        persistence: 0.12,
      },
    ],
  },
  {
    id: 'night_hunter',
    name: 'Night Hunter',
    genre: 'acid',
    bpm: 134,
    key: 'A minor',
    description: 'Blood-red acid techno: a squelching 303-style line with slides and accents, a dark stab and a spinning torus.',
    layers: [
      kick('A1', { drive: 0.55, decay: 0.32 }),
      {
        role: 'bass',
        name: 'Acid 303',
        color: '#ff2a3d',
        shape: liss(1, 2),
        baseNote: 45,
        seq: seq('A1 A2~ A1 . C2> A1 A2~ G1 A1 . D#2> A1 C2~ D2 A1> . | A1 A2~ A1 . C2> A1 E2~ G2 A1 . A2> G2~ E2 D2 C2> A1', 0.55),
        synth: { cutoff: 0.16, resonance: 0.86, envMod: 0.75, decay: 0.24, sustain: 0.05, release: 0.03, accent: 0.85, glide: 0.06, drive: 0.6, duck: 0.45, delay: 0.18 },
        picture: { ...CENTRE, scale: 0.55, warp: 0.55, pulse: 0.25, spin: 0.25 },
        glow: 0.7,
      },
      {
        role: 'vocals',
        name: 'Dark stab',
        color: '#ff3ea5',
        shape: mesh('icosphere'),
        baseNote: 45,
        seq: seq('A2 . . A2 . . A2 . . A2 . . A2 . C3 . | A2 . . A2 . . A2 . . A2 . . E3> . D3 .', 0.5),
        synth: { cutoff: 0.38, resonance: 0.55, envMod: 0.55, decay: 0.18, sustain: 0, release: 0.08, drive: 0.4, level: 0.8, duck: 0.4, delay: 0.3, detune: 0.35 },
        picture: { ...TOP, pulse: 0.5 },
      },
      {
        role: 'other',
        name: 'Torus hats',
        color: '#f4f7f5',
        shape: mesh('torus'),
        baseNote: 69,
        seq: seq('A5 A5 A5> A5 A5 A5 A5> A5 A5 A5 A5> A5 A5 A5 A5> A5', 0.25),
        synth: { noise: 0.8, decay: 0.03, sustain: 0, release: 0.015, accent: 0.7, level: 0.35, delay: 0.12 },
        picture: { ...BOTTOM, pulse: 0.5, spin: 0.25 },
        persistence: 0.1,
      },
    ],
  },
  {
    id: 'mushroom_garden',
    name: 'Mushroom Garden',
    genre: 'psytrance',
    bpm: 145,
    key: 'F# minor',
    description: 'Rolling psytrance bass, a gliding acid lead and two spinning mushrooms that pulse with every hit.',
    layers: [
      kick('F#1', { decay: 0.18, pitchDecay: 0.03, drive: 0.15 }),
      {
        role: 'bass',
        name: 'Rolling mushroom',
        color: '#a6ff3e',
        shape: mesh('mushroom'),
        baseNote: 42,
        seq: seq('. F#1 F#1 F#1 . F#1 F#1 F#1 . F#1 F#1 F#1 . F#1 A1 F#1', 0.7),
        synth: { cutoff: 0.8, resonance: 0.2, envMod: 0.15, decay: 0.09, sustain: 0.35, release: 0.03, drive: 0.35, level: 0.8, duck: 0.5, sub: 0.5 },
        picture: { ...LEFT, pulse: 0.4, spin: 0.25 },
        glow: 0.6,
      },
      {
        role: 'vocals',
        name: 'Spore lead',
        color: '#b48cff',
        shape: liss(3, 4),
        baseNote: 54,
        seq: seq('F#3 . A3~ B3 . F#3> . E3 F#3 . C#4~ B3 . A3 F#3> . | F#3 . A3~ B3 . F#3> . E3 D3 . E3~ F#3 . C#3 F#3> .', 0.5),
        synth: { cutoff: 0.28, resonance: 0.78, envMod: 0.7, decay: 0.2, sustain: 0.1, release: 0.05, accent: 0.7, glide: 0.05, drive: 0.4, duck: 0.3, delay: 0.35, detune: 0.5 },
        picture: { ...RIGHT, warp: 0.3, pulse: 0.4, spin: 0.25 },
      },
      {
        role: 'other',
        name: 'Big cap',
        color: '#ff3ea5',
        shape: mesh('mushroom'),
        baseNote: 30,
        seq: seq('F#1 . . . . . . . . . . . . . . . | D1 . . . . . . . . . . . E1 . . .', 1),
        synth: { cutoff: 0.95, attack: 0.05, decay: 1.2, sustain: 0.7, release: 0.4, level: 0.5, duck: 0.7, detune: 0.6 },
        picture: { ...CENTRE, y: 0.12, scale: 0.6, pulse: 0.15 },
        glow: 0.6,
      },
    ],
  },
  {
    id: 'warehouse',
    name: 'Warehouse',
    genre: 'techno',
    bpm: 128,
    key: 'D minor',
    description: 'Hypnotic warehouse techno: rumble bass, a resonant stab on a torus and a ride of starry hats.',
    layers: [
      kick('D1', { drive: 0.6, decay: 0.35 }),
      {
        role: 'bass',
        name: 'Rumble',
        color: '#00d8ff',
        shape: mesh('cube'),
        baseNote: 38,
        seq: seq('. D1 D1 . . D1 D1 . . D1 D1 . . D1 F1 .', 0.8),
        synth: { cutoff: 0.18, resonance: 0.25, envMod: 0.25, decay: 0.2, sustain: 0.1, release: 0.06, drive: 0.5, duck: 0.5, sub: 0.5 },
        picture: { ...CENTRE, pulse: 0.35 },
      },
      {
        role: 'vocals',
        name: 'Torus stab',
        color: '#ff3ea5',
        shape: mesh('torus'),
        baseNote: 50,
        seq: seq('. . . D3 . . D3 . . . . F3> . . D3 . | . . . D3 . . D3 . . . . A3> . . G3 .', 0.45),
        synth: { cutoff: 0.3, resonance: 0.7, envMod: 0.6, decay: 0.25, sustain: 0, release: 0.12, accent: 0.5, drive: 0.3, level: 0.85, duck: 0.4, delay: 0.3, detune: 0.35 },
        picture: { ...TOP, pulse: 0.6, spin: 0.25 },
      },
      {
        role: 'other',
        name: 'Ride',
        color: '#b48cff',
        shape: mesh('star'),
        baseNote: 74,
        seq: seq('. . D5> . . . D5> . . . D5> . . . D5> D5', 0.4),
        synth: { noise: 0.7, decay: 0.12, sustain: 0, release: 0.05, accent: 0.5, level: 0.4, delay: 0.12 },
        picture: { ...BOTTOM, pulse: 0.6, spin: 0.5 },
      },
    ],
  },
  {
    id: 'drift_cowbell',
    name: 'Drift Cowbell',
    genre: 'phonk',
    bpm: 140,
    key: 'D# minor',
    description: 'Half-time phonk: a long, driven 808, a cowbell hook, a clap and rattling hats on a pyramid.',
    layers: [
      {
        ...kick('G1', { pitchDrop: 12, pitchDecay: 0.08, decay: 0.9, sustain: 0.25, release: 0.2, drive: 0.75, level: 1.1 }, 'G1 . . . . . . G1 . . G1 . . . . . | G1 . . . . . . G1 . . . . A#1 . G1 .'),
        name: '808',
      },
      {
        role: 'bass',
        name: 'Clap',
        color: '#00d8ff',
        shape: mesh('star'),
        baseNote: 60,
        seq: seq('. . . . . . . . C4> . . . . . . .', 0.5),
        synth: { noise: 0.95, decay: 0.14, sustain: 0, release: 0.05, cutoff: 0.8, accent: 0.4, level: 0.6 },
        picture: { ...BOTTOM, pulse: 0.8, spin: 0 },
      },
      {
        role: 'vocals',
        name: 'Cowbell',
        color: '#ff3ea5',
        shape: liss(1, 1),
        baseNote: 75,
        seq: seq('D#5> . D#5 . A#4 . D#5 . C#5> . A#4 . G#4 . A#4 . | D#5> . D#5 . A#4 . F#5 . F5> . D#5 . C#5 . A#4 .', 0.4),
        synth: { cutoff: 0.72, resonance: 0.3, envMod: 0.3, decay: 0.12, sustain: 0, release: 0.04, accent: 0.4, drive: 0.6, level: 0.55, duck: 0.3, delay: 0.35, detune: 0.5 },
        picture: { ...CENTRE, scale: 0.42, warp: 0.3, pulse: 0.45, spin: 0.5 },
      },
      {
        role: 'other',
        name: 'Hats',
        color: '#f4f7f5',
        shape: mesh('pyramid'),
        baseNote: 84,
        seq: seq('C6 . C6 C6 C6 . C6 . C6 . C6 C6 C6 C6 C6 .', 0.25),
        synth: { noise: 0.9, decay: 0.03, sustain: 0, release: 0.015, level: 0.3, delay: 0.12 },
        picture: { ...TOP, pulse: 0.6, spin: 0.5 },
        persistence: 0.1,
      },
    ],
  },
];

export const presetById = (id: string): Preset | undefined => PRESETS.find((p) => p.id === id);

/** Build the project for a preset: its layers, tempo, key and video title. */
export function applyPreset(project: Project, preset: Preset): Project {
  const layers: Layer[] = preset.layers.map((l) => ({
    id: `layer_${l.role}`,
    name: l.name,
    type: l.shape.kind === 'mesh' ? 'osci_mesh' : l.shape.kind,
    stemId: null,
    color: l.color,
    intensity: l.intensity ?? 1,
    persistence: l.persistence ?? 0.2,
    glow: l.glow ?? 0.5,
    freqHz: Math.round(midiToFreq(l.baseNote) * 100) / 100,
    freqLock: 'note',
    visible: true,
    shape: l.shape,
    seq: l.seq,
    synth: { ...DEFAULT_SYNTH, ...l.synth },
    picture: { ...PRESET_PICTURE, ...l.picture },
  }));
  return {
    ...project,
    name: preset.name,
    bpm: preset.bpm,
    key: preset.key,
    layers,
    video: { ...(project.video ?? defaultVideo()), title: preset.name },
  };
}
