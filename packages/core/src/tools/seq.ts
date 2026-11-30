import { z } from 'zod';
import type { Layer, Project, Sequence, Step } from '../project/schema.js';
import { formatPattern, parsePattern, resizeSteps, STEP_NOTE_MAX, STEP_NOTE_MIN, transposeSteps } from '../music/sequence.js';
import { defineTool, exampleCall, ToolError, type ToolDef } from './registry.js';

/**
 * Step sequencer tools. Every layer's trace is its own sound (ADR 0016), so a note change is
 * heard and seen at once: pitch sets how often the shape is redrawn, the envelope how it breathes.
 */

const NoteArg = z.union([z.number().int().min(STEP_NOTE_MIN).max(STEP_NOTE_MAX), z.string().min(2).max(5), z.null()]);

function findLayer(state: Project, layerId: string, tool: Pick<ToolDef, 'name' | 'example'>): Layer {
  const layer = state.layers.find((l) => l.id === layerId);
  if (!layer) throw new ToolError(`No layer "${layerId}"`, layerId, `an existing layerId: ${state.layers.map((l) => l.id).join(', ') || '(none)'}`, exampleCall(tool));
  return layer;
}

function withSeq(state: Project, layerId: string, seq: Sequence): Project {
  return { ...state, layers: state.layers.map((l) => (l.id === layerId ? { ...l, seq } : l)) };
}

/** A drone that gets a pattern needs notes that end: give it a plucked envelope. */
function patterned(layer: Layer): Layer['synth'] {
  return layer.seq === null && layer.synth.sustain >= 1 ? { ...layer.synth, sustain: 0.3, decay: Math.min(layer.synth.decay, 0.25) } : layer.synth;
}

const parse = (pattern: string, tool: Pick<ToolDef, 'name' | 'example'>): Step[] => {
  try {
    const steps = parsePattern(pattern);
    if (steps.length < 1 || steps.length > 64) throw new Error(`a pattern has 1 to 64 steps, received ${steps.length}`);
    for (const s of steps) if (s.n !== null && (s.n < STEP_NOTE_MIN || s.n > STEP_NOTE_MAX)) throw new Error(`notes must be within C0..C8`);
    return steps;
  } catch (e) {
    throw new ToolError(e instanceof Error ? e.message : String(e), pattern, 'space-separated steps: a note like A2, C#3 or Bb1 (add > for accent, ~ to slide into the next step), or . for a rest; | between bars is optional', exampleCall(tool));
  }
};

export const seqSetPattern = defineTool({
  name: 'seq_set_pattern',
  description:
    'Replace a layer\'s looping 16th-note pattern. pattern: space-separated steps, a note like A2, C#3 or Bb1 (> accent, ~ slide into the next step) or . for a rest; | between bars is optional; 1-64 steps. gate (0.05-1) is how much of each step a note sounds. A drone becomes a pattern. The trace is the sound, so the picture changes with it.',
  input: z.object({ layerId: z.string().min(1).max(64), pattern: z.string().min(1).max(600), gate: z.number().min(0.05).max(1).optional() }).strict(),
  mutating: true,
  example: { layerId: 'layer_bass', pattern: 'A1 . A2~ A1 C2> . A1 .', gate: 0.5 },
  run({ bus }, args) {
    const layer = findLayer(bus.state, args.layerId, seqSetPattern);
    const steps = parse(args.pattern, seqSetPattern);
    const seq: Sequence = { steps, gate: args.gate ?? layer.seq?.gate ?? 0.5 };
    const { historyId } = bus.execute((s) => ({
      label: `seq_set_pattern ${args.layerId}`,
      state: { ...s, layers: s.layers.map((l) => (l.id === args.layerId ? { ...l, seq, synth: patterned(l) } : l)) },
      result: null,
    }));
    return { result: { layerId: args.layerId, steps: steps.length, gate: seq.gate, pattern: formatPattern(steps) }, summary: `${layer.name}: ${formatPattern(steps)}`, historyId };
  },
});

export const seqSetStep = defineTool({
  name: 'seq_set_step',
  description: 'Set one step of a layer\'s pattern (step is 0-based). note: a name like E2, a MIDI number (12-108) or null for a rest; accent and slide set or clear those flags (left out = unchanged; a rest clears both).',
  input: z.object({ layerId: z.string().min(1).max(64), step: z.number().int().min(0).max(63), note: NoteArg.optional(), accent: z.boolean().optional(), slide: z.boolean().optional() }).strict(),
  mutating: true,
  example: { layerId: 'layer_bass', step: 4, note: 'C2', accent: true },
  run({ bus }, args) {
    const layer = findLayer(bus.state, args.layerId, seqSetStep);
    const seq = layer.seq;
    if (!seq) throw new ToolError(`${layer.name} is a drone with no pattern`, args.layerId, 'a layer with a pattern; give this one a pattern first with seq_set_pattern', exampleCall(seqSetPattern));
    if (args.step >= seq.steps.length) throw new ToolError(`Step ${args.step} is past the end of a ${seq.steps.length}-step pattern`, args.step, `a step from 0 to ${seq.steps.length - 1}, or lengthen it with seq_set_length`, exampleCall(seqSetStep));
    const old = seq.steps[args.step]!;
    let n = old.n;
    if (args.note !== undefined) n = typeof args.note === 'string' ? parse(args.note, seqSetStep)[0]!.n : args.note;
    let step: Step = { n };
    if (n !== null) {
      const a = args.accent ?? old.a ?? false;
      const sl = args.slide ?? old.s ?? false;
      if (a) step = { ...step, a: true };
      if (sl) step = { ...step, s: true };
    }
    const steps = seq.steps.map((s, i) => (i === args.step ? step : s));
    const { historyId } = bus.execute((s) => ({ label: `seq_set_step ${args.layerId} ${args.step}`, state: withSeq(s, args.layerId, { ...seq, steps }), result: null }));
    return { result: { layerId: args.layerId, step: args.step, value: formatPattern([step]) }, summary: `${layer.name} step ${args.step + 1}: ${formatPattern([step])}`, historyId };
  },
});

export const seqTranspose = defineTool({
  name: 'seq_transpose',
  description: 'Move every note of a layer\'s pattern up or down by semitones (-24..24). Higher notes redraw the shape faster (more refreshes a second) and sound higher.',
  input: z.object({ layerId: z.string().min(1).max(64), semitones: z.number().int().min(-24).max(24) }).strict(),
  mutating: true,
  example: { layerId: 'layer_bass', semitones: 12 },
  run({ bus }, args) {
    const layer = findLayer(bus.state, args.layerId, seqTranspose);
    if (!layer.seq) throw new ToolError(`${layer.name} is a drone with no pattern`, args.layerId, 'a layer with a pattern (for a drone, change freqHz with layer_update)', exampleCall(seqTranspose));
    let steps: Step[];
    try {
      steps = transposeSteps(layer.seq.steps, args.semitones);
    } catch (e) {
      throw new ToolError(e instanceof Error ? e.message : String(e), args.semitones, 'a smaller shift that keeps every note within C0..C8', exampleCall(seqTranspose));
    }
    const { historyId } = bus.execute((s) => ({ label: `seq_transpose ${args.layerId} ${args.semitones}`, state: withSeq(s, args.layerId, { ...layer.seq!, steps }), result: null }));
    return { result: { layerId: args.layerId, pattern: formatPattern(steps) }, summary: `${layer.name} moved ${args.semitones > 0 ? '+' : ''}${args.semitones}`, historyId };
  },
});

export const seqSetLength = defineTool({
  name: 'seq_set_length',
  description: 'Set how many 16th steps a layer\'s pattern loops over (1-64; 16 = one bar). Growing repeats the pattern; shrinking cuts the end.',
  input: z.object({ layerId: z.string().min(1).max(64), steps: z.number().int().min(1).max(64) }).strict(),
  mutating: true,
  example: { layerId: 'layer_bass', steps: 32 },
  run({ bus }, args) {
    const layer = findLayer(bus.state, args.layerId, seqSetLength);
    if (!layer.seq) throw new ToolError(`${layer.name} is a drone with no pattern`, args.layerId, 'a layer with a pattern', exampleCall(seqSetPattern));
    const steps = resizeSteps(layer.seq.steps, args.steps);
    const { historyId } = bus.execute((s) => ({ label: `seq_set_length ${args.layerId} ${args.steps}`, state: withSeq(s, args.layerId, { ...layer.seq!, steps }), result: null }));
    return { result: { layerId: args.layerId, steps: args.steps, pattern: formatPattern(steps) }, summary: `${layer.name} loops over ${args.steps} steps`, historyId };
  },
});
