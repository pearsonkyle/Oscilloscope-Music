import { z } from 'zod';
import { SignalMode } from '../project/schema.js';
import { toBase64 } from '../scope/png.js';
import { composeStill } from '../scope/still.js';
import { storyActive, storyLayersAt } from '../story/index.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

const MAX_LAYERS = 4;

export const scopeSetSignal = defineTool({
  name: 'scope_set_signal',
  description:
    'Choose what the project outputs. "scope": one stereo X/Y signal draws every layer in turn and is also the sound, so the exported WAV draws the same scene on a real oscilloscope. "studio" (default): every layer is drawn continuously and the sound is the full synth mix (fuller, but a WAV of it does not draw the picture).',
  input: z.object({ mode: SignalMode }).strict(),
  mutating: true,
  example: { mode: 'scope' },
  run({ bus }, { mode }) {
    const { historyId } = bus.execute((s) => ({ label: `scope_set_signal ${mode}`, state: { ...s, signal: mode }, result: null }));
    return { result: { signal: mode }, summary: mode === 'scope' ? 'Scope-true: the sound is the drawing' : 'Studio mix: full sound, layered picture', historyId };
  },
});

export const scopeStill = defineTool({
  name: 'scope_still',
  description:
    'Take a still of the scope-true signal so you can judge sound and picture together: a PNG with the XY picture the stereo signal draws (top) and its left/right waveforms (bottom), plus metrics (peak, offset, bounding box, coverage, clipping, per-layer beam share and refresh rate, jump share). atSec = song time, windowMs = exposure (how long the beam is integrated). color "layers" tints each layer; "mono" is what a real scope shows. layerId draws one layer alone (what its single-layer WAV export contains).',
  input: z
    .object({
      atSec: z.number().min(0).max(600).default(0.5),
      windowMs: z.number().min(10).max(1000).default(100),
      size: z.number().int().min(128).max(768).default(384),
      color: z.enum(['layers', 'mono']).default('layers'),
      /** Added in 0.6.0: draw only this layer. */
      layerId: z.string().min(1).max(64).optional(),
    })
    .strict(),
  mutating: false,
  example: { atSec: 2, windowMs: 100, color: 'layers' },
  run({ bus, renderScope }, { atSec, windowMs, size, color, layerId }) {
    if (!renderScope) throw new ToolError('This host cannot render the scope signal', null, 'a host with the audio engine (the PHOSPHOR tab or the MCP server)', exampleCall(scopeStill));
    const s = bus.state;
    const layers = s.layers.slice(0, MAX_LAYERS);
    const solo = layerId === undefined ? -1 : layers.findIndex((l) => l.id === layerId);
    if (layerId !== undefined && solo < 0) throw new ToolError(`No layer "${layerId}"`, layerId, `one of: ${layers.map((l) => l.id).join(', ')}`, exampleCall(scopeStill));
    const layersAt = storyActive(s.story) ? (sec: number) => storyLayersAt(s, sec).layers.slice(0, MAX_LAYERS) : undefined;
    const sig = renderScope(layers, { sampleRate: 48000, bpm: s.bpm, seconds: windowMs / 1000, startSec: atSec, ...(solo >= 0 ? { solo } : {}), ...(layersAt ? { layersAt } : {}) });
    const shown = layersAt ? layersAt(atSec) : layers;
    const still = composeStill(sig, { size, ...(color === 'layers' ? { colors: shown.map((l) => l.color) } : {}) });
    const m = still.metrics;
    const drawn = layers.filter((_, i) => (m.layerShare[i] ?? 0) > 0).map((l) => l.name);
    return {
      result: {
        atSec,
        windowMs,
        signal: s.signal,
        ...(layerId !== undefined ? { layerId } : {}),
        width: still.width,
        height: still.height,
        layers: layers.map((l, i) => ({ name: l.name, color: l.color, beamShare: m.layerShare[i] ?? 0, refreshHz: m.refreshHz[i] ?? 0 })),
        metrics: m,
        ...(s.signal === 'studio' ? { note: 'Project is in studio mode; this still shows what scope mode would output.' } : {}),
      },
      summary: `Still at ${atSec} s (${windowMs} ms): ${drawn.length ? drawn.join(', ') : 'nothing drawn'}; peak ${m.peak}, coverage ${Math.round(m.coverage * 100)}%`,
      image: { mime: 'image/png' as const, base64: toBase64(still.png), width: still.width, height: still.height },
    };
  },
});
