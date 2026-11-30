import { z } from 'zod';
import { defineTool } from './registry.js';

export const projectGetState = defineTool({
  name: 'project_get_state',
  description: 'Read the current project: name, bpm, key, and optionally layers, stems and story.',
  input: z.object({ include: z.array(z.enum(['layers', 'story', 'stems'])).optional() }).strict(),
  mutating: false,
  example: { include: ['layers'] },
  run({ bus }, { include }) {
    const s = bus.state;
    const want = new Set(include ?? ['layers', 'stems', 'story']);
    const result: Record<string, unknown> = { name: s.name, bpm: s.bpm, key: s.key, schemaVersion: s.schemaVersion };
    if (want.has('layers')) result.layers = s.layers;
    if (want.has('stems')) result.stems = s.stems;
    if (want.has('story')) result.story = null; // Story Mode lands in Phase 2.
    return { result, summary: `"${s.name}" @ ${s.bpm} BPM, ${s.layers.length} layers, ${s.stems.length} stems` };
  },
});

export const projectSetTempo = defineTool({
  name: 'project_set_tempo',
  description: 'Set the project tempo in BPM (drives patterns, beat-locked spin and video grids). Optionally rename the project (also the video title).',
  input: z.object({ bpm: z.number().min(20).max(400), name: z.string().min(1).max(80).optional() }).strict(),
  mutating: true,
  example: { bpm: 138 },
  run({ bus }, { bpm, name }) {
    const { historyId } = bus.execute((s) => ({
      label: `project_set_tempo ${bpm}`,
      state: { ...s, bpm, ...(name ? { name, video: { ...s.video, title: name } } : {}) },
      result: null,
    }));
    return { result: { bpm, name: name ?? bus.state.name }, summary: `Tempo ${bpm} BPM${name ? `, project "${name}"` : ''}`, historyId };
  },
});
