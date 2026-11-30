import { z } from 'zod';
import { HEX_COLOR, STEM_COLORS } from '../color.js';
import { VIDEO_FORMAT_IDS } from '../video/formats.js';

/** Project file schema version (semver). Bump MAJOR on breaking changes. */
export const SCHEMA_VERSION = '0.5.0';

export const LayerType = z.enum(['osci_mesh', 'lissajous', 'spiral', 'svg', 'image_trace', 'shader', 'video']);
export const FreqLock = z.enum(['note', 'stem_pitch', 'free']);
export const HexColor = z.string().regex(HEX_COLOR, 'color must be lowercase #rrggbb');

export const ShapeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mesh'), primitive: z.enum(['cube', 'icosphere', 'mushroom', 'torus', 'pyramid', 'star']), subdivisions: z.number().int().min(0).max(3) }),
  z.object({
    kind: z.literal('spiral'),
    turns: z.number().int().min(1).max(24),
    arms: z.union([z.literal(1), z.literal(2)]),
    lobes: z.number().int().min(0).max(12),
    depth: z.number().min(0).max(1),
  }),
  z.object({ kind: z.literal('lissajous'), a: z.number().int().min(1).max(16), b: z.number().int().min(1).max(16), phase: z.number() }),
]);

/** One sequencer step: MIDI note (null = rest), accent, slide into the next step. */
export const StepSchema = z.object({
  n: z.number().int().min(12).max(108).nullable(),
  a: z.boolean().optional(),
  s: z.boolean().optional(),
});

/** 16th-note step pattern that loops. gate = fraction of a step the note sounds. */
export const SequenceSchema = z.object({
  steps: z.array(StepSchema).min(1).max(64),
  gate: z.number().min(0.05).max(1),
});

/** Per-layer synth voice: envelope, resonant low-pass (acid), drive, kick pitch drop, noise. */
export const SynthSchema = z.object({
  /** Filter cutoff, 0..1 (exponential 40 Hz .. 18 kHz). */
  cutoff: z.number().min(0).max(1),
  resonance: z.number().min(0).max(0.97),
  /** How far the envelope opens the filter. */
  envMod: z.number().min(0).max(1),
  attack: z.number().min(0.001).max(1),
  decay: z.number().min(0.01).max(4),
  sustain: z.number().min(0).max(1),
  release: z.number().min(0.005).max(4),
  /** Extra level and filter on accented steps. */
  accent: z.number().min(0).max(1),
  /** Slide time in seconds (303 glide). */
  glide: z.number().min(0).max(0.5),
  drive: z.number().min(0).max(1),
  /** Kick-style pitch sweep, semitones above the note at the start of each hit. */
  pitchDrop: z.number().min(0).max(48),
  pitchDecay: z.number().min(0.005).max(1),
  /** Noise burst on each hit (hats, snares): visible as beam fuzz. */
  noise: z.number().min(0).max(1),
  level: z.number().min(0).max(1.5),
  /** Added in 0.5.0 (sound only; the picture is unaffected). Sidechain-style pump on every beat. */
  duck: z.number().min(0).max(1).default(0),
  /** Ping-pong delay send, a dotted 8th long. */
  delay: z.number().min(0).max(1).default(0),
  /** Detuned unison for stereo width. */
  detune: z.number().min(0).max(1).default(0),
  /** Sine sub-oscillator an octave down. */
  sub: z.number().min(0).max(1).default(0),
});

export const DEFAULT_SYNTH: Synth = {
  cutoff: 1,
  resonance: 0,
  envMod: 0,
  attack: 0.002,
  decay: 0.3,
  sustain: 1,
  release: 0.05,
  accent: 0,
  glide: 0,
  drive: 0,
  pitchDrop: 0,
  pitchDecay: 0.05,
  noise: 0,
  level: 1,
  duck: 0,
  delay: 0,
  detune: 0,
  sub: 0,
};

/** How a layer is drawn in the scene, independent of how it sounds. */
export const PictureSchema = z.object({
  /** Centre in scope space (-1..1). */
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
  /** Size: 1 fills the screen. */
  scale: z.number().min(0.02).max(1),
  /** 0 = steady size, 1 = shrinks to nothing between hits. */
  pulse: z.number().min(0).max(1),
  /** 0 = clean drawn shape, 1 = the filtered / driven / noisy signal. */
  warp: z.number().min(0).max(1),
  /** Turns per bar (negative = the other way). Locked to the tempo, so motion loops with the music. */
  spin: z.number().min(-2).max(2),
});

/** The 0.3.0 look: full screen, processed signal, slow spin. */
export const DEFAULT_PICTURE: Picture = { x: 0, y: 0, scale: 1, pulse: 0.7, warp: 1, spin: 0.125 };

export const LayerSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  type: LayerType,
  stemId: z.string().max(64).nullable(),
  color: HexColor,
  intensity: z.number().min(0).max(2),
  persistence: z.number().min(0).max(5),
  glow: z.number().min(0).max(1),
  freqHz: z.number().min(20).max(2000),
  freqLock: FreqLock,
  visible: z.boolean(),
  shape: ShapeSchema,
  /** Added in 0.3.0. null = drone at freqHz (the 0.2.0 behaviour). */
  seq: SequenceSchema.nullable().default(null),
  synth: SynthSchema.default(() => ({ ...DEFAULT_SYNTH })),
  /** Added in 0.4.0. */
  picture: PictureSchema.default(() => ({ ...DEFAULT_PICTURE })),
});

export const StemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  role: z.enum(['drums', 'bass', 'vocals', 'other', 'guitar', 'piano', 'mix']),
  durationSec: z.number().min(0),
  sampleRate: z.number().int().min(8000).max(384000),
});

export const OverlaysSchema = z.object({
  title: z.boolean(),
  legend: z.boolean(),
  noteRoll: z.boolean(),
  spectrum: z.boolean(),
  progress: z.boolean(),
});

export const VideoSettingsSchema = z.object({
  format: z.enum(VIDEO_FORMAT_IDS),
  /** Short side in pixels: 720 or 1080. */
  resolution: z.union([z.literal(720), z.literal(1080)]),
  fps: z.union([z.literal(30), z.literal(60)]),
  durationSec: z.number().min(1).max(180),
  title: z.string().max(80),
  artist: z.string().max(80),
  overlays: OverlaysSchema,
});

export const DEFAULT_VIDEO: VideoSettings = {
  format: 'portrait_9x16',
  resolution: 1080,
  fps: 30,
  durationSec: 15,
  title: '',
  artist: '',
  overlays: { title: true, legend: true, noteRoll: true, spectrum: true, progress: true },
};

export const defaultVideo = (): VideoSettings => ({ ...DEFAULT_VIDEO, overlays: { ...DEFAULT_VIDEO.overlays } });

export const SignalMode = z.enum(['scope', 'studio']);

export const ProjectSchema = z.object({
  schemaVersion: z.string(),
  name: z.string().min(1).max(128),
  bpm: z.number().min(20).max(400),
  key: z.string().max(16).nullable(),
  nextId: z.number().int().min(1),
  layers: z.array(LayerSchema).max(64),
  stems: z.array(StemSchema).max(16),
  /** Added in 0.2.0; older files load with the defaults. */
  video: VideoSettingsSchema.default(() => defaultVideo()),
  /**
   * Added in 0.5.0; default is studio since app 0.7.0. scope = one X/Y signal draws every layer in turn and is also the sound,
   * so an exported WAV draws the same scene on a real oscilloscope. studio = each layer is
   * drawn continuously and the sound is the full synth mix (not scope-correct).
   */
  signal: SignalMode.default('studio'),
});

export type Layer = z.infer<typeof LayerSchema>;
export type Stem = z.infer<typeof StemSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Shape = z.infer<typeof ShapeSchema>;
export type Step = z.infer<typeof StepSchema>;
export type Sequence = z.infer<typeof SequenceSchema>;
export type Synth = z.infer<typeof SynthSchema>;
export type Picture = z.infer<typeof PictureSchema>;
export type VideoSettings = z.infer<typeof VideoSettingsSchema>;
export type Overlays = z.infer<typeof OverlaysSchema>;

export const createProject = (name: string, bpm = 128): Project => ({
  schemaVersion: SCHEMA_VERSION,
  name,
  bpm,
  key: null,
  nextId: 1,
  layers: [],
  stems: [],
  video: defaultVideo(),
  signal: 'studio',
});

export const defaultShape = (type: Layer['type']): Shape =>
  type === 'spiral' ? { kind: 'spiral', turns: 6, arms: 2, lobes: 0, depth: 0 } : type === 'lissajous' ? { kind: 'lissajous', a: 3, b: 2, phase: Math.PI / 2 } : { kind: 'mesh', primitive: 'cube', subdivisions: 0 };

/** Four stem layers in the stem palette: the Phase 0 demo and the Layers page default. */
export function demoProject(): Project {
  const stem = (role: 'drums' | 'bass' | 'vocals' | 'other', shape: Shape, freqHz: number): Layer => ({
    id: `layer_${role}`,
    name: role[0]!.toUpperCase() + role.slice(1),
    type: shape.kind === 'mesh' ? 'osci_mesh' : 'lissajous',
    stemId: null,
    color: STEM_COLORS[role],
    intensity: 1,
    persistence: 0.35,
    glow: 0.5,
    freqHz,
    freqLock: 'free',
    visible: true,
    shape,
    seq: null,
    synth: { ...DEFAULT_SYNTH },
    picture: { ...DEFAULT_PICTURE },
  });
  return {
    ...createProject('Untitled'),
    layers: [
      stem('drums', { kind: 'lissajous', a: 1, b: 1, phase: Math.PI / 2 }, 110),
      stem('bass', { kind: 'mesh', primitive: 'cube', subdivisions: 0 }, 110),
      stem('vocals', { kind: 'lissajous', a: 3, b: 2, phase: Math.PI / 2 }, 220),
      stem('other', { kind: 'mesh', primitive: 'icosphere', subdivisions: 0 }, 55),
    ],
  };
}
