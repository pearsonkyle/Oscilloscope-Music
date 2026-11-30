import { z } from 'zod';
import { bandForLayer } from '../music/follow.js';
import { applyLook, characterFromEnvelope, characterFromLayer, describeCharacter, lookById, LOOKS, matchLooks, type LayerCharacter } from '../visual/index.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

const round = (c: LayerCharacter): LayerCharacter => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v * 100) / 100])) as unknown as LayerCharacter;

export const visualMatch = defineTool({
  name: 'visual_match',
  description:
    'Suggest how a layer should look from how it sounds. Measures the layer (register, punch, density, sustain, noise, pitch motion; from its band of the imported track when one is loaded, else from its own pattern) and ranks the hand-made look table (pulse_ring, heavy_cube, rolling_torus, acid_figure, melody_lissajous, star_hit, spiral_bloom, icosphere_pad, hat_fuzz). apply=true draws the layer with the best look, or lookId if given; it changes shape, spin and trail only (a new shape is also a new timbre, since the trace is the sound), keeping position, size, color, notes and synth settings. Check the result with scope_still.',
  input: z
    .object({
      layerId: z.string().min(1).max(64),
      k: z.number().int().min(1).max(LOOKS.length).default(3),
      apply: z.boolean().default(false),
      lookId: z.string().min(1).max(64).optional(),
    })
    .strict(),
  mutating: true,
  example: { layerId: 'layer_drums', apply: true },
  run({ bus, track }, { layerId, k, apply, lookId }) {
    const ex = exampleCall(visualMatch);
    const p = bus.state;
    const index = p.layers.findIndex((l) => l.id === layerId);
    if (index < 0) throw new ToolError(`No layer "${layerId}"`, layerId, `an existing layerId: ${p.layers.map((l) => l.id).join(', ') || '(none)'}`, ex);
    if (lookId !== undefined && !lookById(lookId)) throw new ToolError(`No look "${lookId}"`, lookId, `a look id: ${LOOKS.map((l) => l.id).join(', ')}`, ex);
    const layer = p.layers[index]!;
    const own = characterFromLayer(layer);
    const song = track?.() ?? null;
    const band = bandForLayer(layer.id, index);
    const env = song?.bands[band];
    // The track gives timing and feel; pitch motion only the pattern knows.
    const character = env && env.length ? { ...characterFromEnvelope(env, song!.hopSec, p.bpm, band), motion: own.motion } : own;
    const source = env && env.length ? 'track' : 'pattern';
    const matches = matchLooks(character, k);
    const suggestions = matches.map((m) => ({ lookId: m.look.id, name: m.look.name, score: m.score, reason: m.reason }));
    const traits = describeCharacter(character);
    if (!apply) {
      return {
        result: { layerId, source, character: round(character), suggestions },
        summary: `${layer.name} sounds ${traits}: ${suggestions.map((s) => `${s.lookId} (${s.score.toFixed(2)})`).join(', ')}`,
      };
    }
    const look = lookById(lookId ?? matches[0]!.look.id)!;
    const { historyId } = bus.execute((s) => ({
      label: `visual_match ${layerId} ${look.id}`,
      state: { ...s, layers: s.layers.map((l) => (l.id === layerId ? applyLook(l, look) : l)) },
      result: null,
    }));
    return {
      result: { layerId, source, character: round(character), applied: look.id, suggestions },
      summary: `${layer.name} (${traits}) now drawn as ${look.name}`,
      historyId,
    };
  },
});
