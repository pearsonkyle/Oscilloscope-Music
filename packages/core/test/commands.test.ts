import { describe, expect, it } from 'vitest';
import { createProject, demoProject, ProjectSchema, SCHEMA_VERSION } from '../src/project/schema.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { createRegistry, ToolError } from '../src/tools/registry.js';
import { coreTools } from '../src/tools/index.js';
import { STEM_COLORS, colorToHex } from '../src/color.js';

const setup = () => {
  const bus = new CommandBus(memoryStore(demoProject()));
  const registry = createRegistry(coreTools);
  return { bus, registry, ctx: { bus } };
};

describe('project schema', () => {
  it('demo project validates and has 4 stem layers in stem colors', () => {
    const p = ProjectSchema.parse(demoProject());
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.layers.map((l) => l.color)).toEqual([STEM_COLORS.drums, STEM_COLORS.bass, STEM_COLORS.vocals, STEM_COLORS.other]);
  });
  it('rejects bad colors and out-of-range values', () => {
    const p = createProject('x');
    expect(() => ProjectSchema.parse({ ...p, bpm: 9999 })).toThrow();
    expect(() => ProjectSchema.parse({ ...p, layers: [{ ...demoProject().layers[0], color: 'red' }] })).toThrow();
  });
});

describe('colorToHex', () => {
  it('maps names, short hex and stem names; rejects junk', () => {
    expect(colorToHex('#ABC')).toBe('#aabbcc');
    expect(colorToHex('red')).toBe('#ff0000');
    expect(colorToHex('Cyan')).toBe('#00ffff');
    expect(colorToHex('bass')).toBe(STEM_COLORS.bass);
    expect(colorToHex('#00D8FF')).toBe('#00d8ff');
    expect(colorToHex('blurple')).toBeNull();
  });
});

describe('command bus', () => {
  it('every mutation is undoable and redoable', () => {
    const { bus, registry, ctx } = setup();
    const before = bus.state;
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { color: '#ff0000' } });
    expect(bus.state.layers.find((l) => l.id === 'layer_bass')!.color).toBe('#ff0000');
    expect(bus.canUndo).toBe(true);
    bus.undo();
    expect(bus.state).toEqual(before);
    bus.redo();
    expect(bus.state.layers.find((l) => l.id === 'layer_bass')!.color).toBe('#ff0000');
  });
  it('a new command clears the redo stack', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.5 } });
    bus.undo();
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.7 } });
    expect(bus.canRedo).toBe(false);
  });
  it('notifies subscribers and supports unsubscribe', () => {
    const { bus, registry, ctx } = setup();
    let calls = 0;
    const off = bus.subscribe(() => calls++);
    registry.call(ctx, 'layer_add', { type: 'lissajous' });
    off();
    registry.call(ctx, 'layer_add', { type: 'lissajous' });
    expect(calls).toBe(1);
  });
  it('history entries carry labels for the UI', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'layer_add', { type: 'osci_mesh', color: '#ffffff' });
    expect(bus.history.at(-1)!.label).toMatch(/layer_add/);
  });
});

describe('tools', () => {
  it('registry exposes snake_case domain_verb names with JSON schemas', () => {
    const { registry } = setup();
    const names = registry.list().map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['project_get_state', 'layer_add', 'layer_update']));
    for (const n of names) expect(n).toMatch(/^[a-z]+_[a-z_]+$/);
    const schema = registry.jsonSchemas().find((s) => s.name === 'layer_update')!;
    expect(schema.inputSchema).toMatchObject({ type: 'object' });
  });
  it('project_get_state filters by include', () => {
    const { registry, ctx } = setup();
    const r = registry.call(ctx, 'project_get_state', { include: ['layers'] });
    expect(r.result).toHaveProperty('layers');
    expect(r.result).not.toHaveProperty('stems');
    expect(r.summary).toMatch(/4 layers/);
  });
  it('layer_add returns the new id and applies defaults', () => {
    const { bus, registry, ctx } = setup();
    const r = registry.call(ctx, 'layer_add', { type: 'lissajous', color: '#123456' });
    const id = (r.result as { layerId: string }).layerId;
    const layer = bus.state.layers.find((l) => l.id === id)!;
    expect(layer).toMatchObject({ type: 'lissajous', color: '#123456', visible: true });
  });
  it('layer_update on a missing layer throws a ToolError with received/expected/example', () => {
    const { registry, ctx } = setup();
    try {
      registry.call(ctx, 'layer_update', { layerId: 'nope', patch: { color: '#ffffff' } });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ToolError);
      const err = e as ToolError;
      expect(err.received).toBeDefined();
      expect(err.expected).toMatch(/layer_drums/);
      expect(err.example).toMatch(/layer_update/);
    }
  });
  it('invalid args are rejected by Zod with an example call', () => {
    const { registry, ctx } = setup();
    expect(() => registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 'loud' } })).toThrow(ToolError);
    expect(() => registry.call(ctx, 'no_such_tool', {})).toThrow(/Unknown tool/);
  });
  it('read-only tools do not touch history', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'project_get_state', {});
    expect(bus.canUndo).toBe(false);
  });
  it('subsets restrict what a page exposes', () => {
    const { registry } = setup();
    const sub = registry.subset(['project_get_state']);
    expect(sub.list().map((t) => t.name)).toEqual(['project_get_state']);
  });
});

import { makePairingToken, PAIRING_TOKEN } from '../src/bridge/protocol.js';
describe('pairing token', () => {
  it('has the expected shape and uses the supplied RNG', () => {
    const t = makePairingToken((a) => a.forEach((_, i) => (a[i] = i * 37)));
    expect(t).toMatch(PAIRING_TOKEN);
    expect(makePairingToken((a) => a.fill(0))).toBe('AAAA-AAAA-AAAA');
  });
});

describe('gestures (one undo step per drag)', () => {
  it('every change inside a gesture becomes one history entry; undo returns to before the drag', () => {
    const { bus, registry, ctx } = setup();
    const before = bus.state;
    const n = bus.history.length;
    bus.beginGesture();
    for (const scale of [0.9, 0.8, 0.7, 0.6]) registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { picture: { scale } } });
    bus.endGesture();
    expect(bus.history.length).toBe(n + 1);
    expect(bus.state.layers.find((l) => l.id === 'layer_bass')!.picture.scale).toBe(0.6);
    bus.undo();
    expect(bus.state).toBe(before);
    bus.redo();
    expect(bus.state.layers.find((l) => l.id === 'layer_bass')!.picture.scale).toBe(0.6);
  });
  it('changes outside a gesture stay separate, and a new gesture starts a new entry', () => {
    const { bus, registry, ctx } = setup();
    const n = bus.history.length;
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.5 } });
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.6 } });
    bus.beginGesture();
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.7 } });
    bus.endGesture();
    bus.beginGesture();
    registry.call(ctx, 'layer_update', { layerId: 'layer_bass', patch: { intensity: 0.8 } });
    bus.endGesture();
    expect(bus.history.length).toBe(n + 4);
  });
});
