import { describe, expect, it } from 'vitest';
import { applyPreset, demoProject, presetById, type Project } from '../src/index.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { createRegistry, ToolError } from '../src/tools/registry.js';
import { coreTools, PAGE_TOOLS } from '../src/tools/index.js';
import { formatPattern, parsePattern, resizeSteps, transposeSteps } from '../src/music/sequence.js';

describe('pattern helpers', () => {
  it('formatPattern writes the notation parsePattern reads (round trip)', () => {
    const src = 'A1 A2~ . C#2> Bb1 . G1>~ A1';
    expect(formatPattern(parsePattern(src))).toBe('A1 A2~ . C#2> A#1 . G1>~ A1');
    expect(parsePattern(formatPattern(parsePattern(src)))).toEqual(parsePattern(src));
  });
  it('formatPattern marks every 16 steps with a bar line', () => {
    const steps = parsePattern(Array(32).fill('.').join(' '));
    expect(formatPattern(steps).split(' | ')).toHaveLength(2);
  });
  it('transposeSteps moves every note and refuses to leave the playable range', () => {
    expect(transposeSteps(parsePattern('A1 . C2>'), 12)).toEqual(parsePattern('A2 . C3>'));
    expect(() => transposeSteps(parsePattern('C8'), 1)).toThrow(/range/);
  });
  it('resizeSteps repeats the pattern to grow and cuts it to shrink', () => {
    expect(resizeSteps(parsePattern('A1 . C2 .'), 8)).toEqual(parsePattern('A1 . C2 . A1 . C2 .'));
    expect(resizeSteps(parsePattern('A1 . C2 . D2 . E2 .'), 4)).toEqual(parsePattern('A1 . C2 .'));
  });
});

describe('sequencer tools', () => {
  const setup = (p: Project = applyPreset(demoProject(), presetById('night_hunter')!)) => {
    const bus = new CommandBus(memoryStore(p));
    return { bus, registry: createRegistry(coreTools), seq: (id = 'layer_bass') => bus.state.layers.find((l) => l.id === id)!.seq };
  };

  it('seq_set_pattern replaces a pattern (and turns a drone into a pattern), undoably', () => {
    const { bus, registry, seq } = setup();
    const before = bus.state;
    const out = registry.call({ bus }, 'seq_set_pattern', { layerId: 'layer_bass', pattern: 'A1 . A2~ C2>', gate: 0.4 });
    expect(seq()!.steps).toEqual(parsePattern('A1 . A2~ C2>'));
    expect(seq()!.gate).toBe(0.4);
    expect(out.summary).toContain('A1 . A2~ C2>');
    bus.undo();
    expect(bus.state).toBe(before);
    const drone = setup(demoProject());
    drone.registry.call({ bus: drone.bus }, 'seq_set_pattern', { layerId: 'layer_bass', pattern: 'E2 . . E3' });
    expect(drone.seq()!.gate).toBeGreaterThan(0);
  });

  it('seq_set_pattern says what was wrong with a bad pattern', () => {
    const { bus, registry } = setup();
    try {
      registry.call({ bus }, 'seq_set_pattern', { layerId: 'layer_bass', pattern: 'A1 H2' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ToolError);
      expect((e as ToolError).toJSON()).toMatchObject({ received: 'A1 H2' });
      expect((e as ToolError).message).toMatch(/H2/);
    }
  });

  it('seq_set_step sets, clears and flags one step', () => {
    const { bus, registry, seq } = setup();
    registry.call({ bus }, 'seq_set_step', { layerId: 'layer_bass', step: 3, note: 'E2', accent: true });
    expect(seq()!.steps[3]).toEqual({ n: 40, a: true });
    registry.call({ bus }, 'seq_set_step', { layerId: 'layer_bass', step: 3, note: 52, slide: true });
    expect(seq()!.steps[3]).toEqual({ n: 52, a: true, s: true });
    registry.call({ bus }, 'seq_set_step', { layerId: 'layer_bass', step: 3, note: null });
    expect(seq()!.steps[3]).toEqual({ n: null });
    expect(() => registry.call({ bus }, 'seq_set_step', { layerId: 'layer_bass', step: 99, note: 'E2' })).toThrow(ToolError);
  });

  it('seq_transpose and seq_set_length reshape the whole pattern', () => {
    const { bus, registry, seq } = setup();
    const first = seq()!.steps[0]!.n!;
    registry.call({ bus }, 'seq_transpose', { layerId: 'layer_bass', semitones: -12 });
    expect(seq()!.steps[0]!.n).toBe(first - 12);
    registry.call({ bus }, 'seq_set_length', { layerId: 'layer_bass', steps: 16 });
    expect(seq()!.steps).toHaveLength(16);
    expect(() => registry.call({ bus }, 'seq_transpose', { layerId: 'layer_drums_x', semitones: 1 })).toThrow(/layer_drums_x/);
  });

  it('the sequencer page exposes these tools', () => {
    expect(PAGE_TOOLS.sequencer).toEqual(expect.arrayContaining(['seq_set_pattern', 'seq_set_step', 'seq_transpose', 'seq_set_length', 'layer_update']));
  });
});
