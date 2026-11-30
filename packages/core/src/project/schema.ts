import { z } from 'zod';
import { HEX_COLOR, STEM_COLORS } from '../color.js';
import { VIDEO_FORMAT_IDS } from '../video/formats.js';

/** Project file schema version (semver). Bump MAJOR on breaking changes. */
export const SCHEMA_VERSION = '0.2.0';

export const LayerType = z.enum(['osci_mesh', 'lissajous', 'svg', 'image_trace', 'shader', 'video']);
export const FreqLock = z.enum(['note', 'stem_pitch', 'free']);
export const HexColor = z.string().regex(HEX_COLOR, 'color must be lowercase #rrggbb');

export const ShapeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mesh'), primitive: z.enum(['cube', 'icosphere']), subdivisions: z.number().int().min(0).max(3) }),
  z.object({ kind: z.literal('lissajous'), a: z.number().int().min(1).max(16), b: z.number().int().min(1).max(16), phase: z.number() }),
]);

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
});

export type Layer = z.infer<typeof LayerSchema>;
export type Stem = z.infer<typeof StemSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Shape = z.infer<typeof ShapeSchema>;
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
});

export const defaultShape = (type: Layer['type']): Shape =>
  type === 'lissajous' ? { kind: 'lissajous', a: 3, b: 2, phase: Math.PI / 2 } : { kind: 'mesh', primitive: 'cube', subdivisions: 0 };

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
