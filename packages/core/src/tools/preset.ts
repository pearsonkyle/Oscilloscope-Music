import { z } from 'zod';
import { applyPreset, presetById, PRESETS } from '../presets/index.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

export const presetList = defineTool({
  name: 'preset_list',
  description: 'List the factory presets (sound + visuals): id, name, genre, BPM, key, description.',
  input: z.object({}).strict(),
  mutating: false,
  example: {},
  run() {
    const presets = PRESETS.map(({ id, name, genre, bpm, key, description }) => ({ id, name, genre, bpm, key, description }));
    return { result: { presets }, summary: `${presets.length} presets: ${presets.map((p) => p.name).join(', ')}` };
  },
});

export const presetLoad = defineTool({
  name: 'preset_load',
  description: 'Load a factory preset: replaces the layers, tempo, key and video title in one undoable step.',
  input: z.object({ presetId: z.string().min(1).max(64) }).strict(),
  mutating: true,
  example: { presetId: PRESETS[0]!.id },
  run({ bus }, { presetId }) {
    const preset = presetById(presetId);
    if (!preset) throw new ToolError(`No preset "${presetId}"`, presetId, `one of: ${PRESETS.map((p) => p.id).join(', ')}`, exampleCall(presetLoad));
    const { historyId } = bus.execute((s) => ({ label: `preset_load ${preset.id}`, state: applyPreset(s, preset), result: null }));
    return { result: { presetId: preset.id, bpm: preset.bpm, layers: preset.layers.map((l) => l.name) }, summary: `Loaded ${preset.name} (${preset.genre}, ${preset.bpm} BPM)`, historyId };
  },
});
