import { z } from 'zod';
import { HexColor, FreqLock, LayerType, defaultShape, ShapeSchema, SequenceSchema, SynthSchema, PictureSchema, DEFAULT_SYNTH, DEFAULT_PICTURE, type Layer, type Project } from '../project/schema.js';
import { PHOSPHOR_GREEN } from '../color.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

const LayerPatch = z
  .object({
    name: z.string().min(1).max(64),
    color: HexColor,
    intensity: z.number().min(0).max(2),
    persistence: z.number().min(0).max(5),
    glow: z.number().min(0).max(1),
    freqHz: z.number().min(20).max(2000),
    freqLock: FreqLock,
    visible: z.boolean(),
    shape: ShapeSchema,
    seq: SequenceSchema.nullable(),
  })
  .partial()
  .extend({ synth: SynthSchema.partial().strict().optional(), picture: PictureSchema.partial().strict().optional() })
  .strict();

export type LayerPatch = z.infer<typeof LayerPatch>;

const findLayer = (state: Project, layerId: string, example: string): Layer => {
  const layer = state.layers.find((l) => l.id === layerId);
  if (!layer) {
    throw new ToolError(`No layer "${layerId}"`, layerId, `an existing layerId: ${state.layers.map((l) => l.id).join(', ') || '(none)'}`, example);
  }
  return layer;
};

export const layerAdd = defineTool({
  name: 'layer_add',
  description: 'Add a beam layer. Optionally bind it to a stem and give it a color.',
  input: z
    .object({
      type: LayerType,
      stemId: z.string().max(64).optional(),
      color: HexColor.optional(),
      name: z.string().min(1).max(64).optional(),
    })
    .strict(),
  mutating: true,
  example: { type: 'lissajous', color: '#39ff88' },
  run({ bus }, args) {
    const { result, historyId } = bus.execute((s) => {
      const id = `layer_${s.nextId}`;
      const layer: Layer = {
        id,
        name: args.name ?? `Layer ${s.nextId}`,
        type: args.type,
        stemId: args.stemId ?? null,
        color: args.color ?? PHOSPHOR_GREEN,
        intensity: 1,
        persistence: 0.35,
        glow: 0.5,
        freqHz: 110,
        freqLock: 'free',
        visible: true,
        shape: defaultShape(args.type),
        seq: null,
        synth: { ...DEFAULT_SYNTH },
        picture: { ...DEFAULT_PICTURE },
      };
      return { label: `layer_add ${id}`, state: { ...s, nextId: s.nextId + 1, layers: [...s.layers, layer] }, result: layer };
    });
    return { result: { layerId: result.id, layer: result }, summary: `Added ${result.type} layer ${result.id}`, historyId };
  },
});

export const layerUpdate = defineTool({
  name: 'layer_update',
  description: 'Change a layer: color, intensity, persistence (s), glow, freqHz, freqLock, visible, name, shape, seq {steps:[{n: midi|null, a?: accent, s?: slide}], gate}, synth {cutoff, resonance, envMod, decay, accent, glide, drive, pitchDrop, noise, level, duck, delay, detune, sub, ...} (partial), picture {x, y, scale, spin} (partial). The trace is the layer\'s own sound (X = left, Y = right), so every synth and shape change is both heard and seen; scale is size and loudness at once; x, y place it (seen, not heard); color, intensity, persistence and glow are the screen only.',
  input: z.object({ layerId: z.string().min(1), patch: LayerPatch }).strict(),
  mutating: true,
  example: { layerId: 'layer_bass', patch: { color: '#00d8ff', persistence: 0.5 } },
  run({ bus }, { layerId, patch }) {
    const ex = exampleCall(layerUpdate);
    findLayer(bus.state, layerId, ex);
    const keys = Object.keys(patch);
    if (keys.length === 0) throw new ToolError('patch is empty', patch, 'at least one field to change', ex);
    const { result, historyId } = bus.execute((s) => {
      const layers = s.layers.map((l) => (l.id === layerId ? { ...l, ...patch, synth: { ...l.synth, ...patch.synth }, picture: { ...l.picture, ...patch.picture } } : l));
      return { label: `layer_update ${layerId} ${keys.join(',')}`, state: { ...s, layers }, result: layers.find((l) => l.id === layerId)! };
    });
    return { result: { layer: result }, summary: `Updated ${layerId}: ${keys.map((k) => `${k}=${JSON.stringify(patch[k as keyof LayerPatch])}`).join(', ')}`, historyId };
  },
});
