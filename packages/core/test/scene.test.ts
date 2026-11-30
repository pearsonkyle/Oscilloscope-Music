import { describe, expect, it } from 'vitest';
import { demoProject } from '../src/index.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { createRegistry, ToolError } from '../src/tools/registry.js';
import { coreTools, PAGE_TOOLS } from '../src/tools/index.js';
import { arrangeLayers, SCENE_LAYOUTS } from '../src/scene/arrange.js';

describe('scene layouts', () => {
  const layers = demoProject().layers;
  it('every layout keeps every shape on screen', () => {
    for (const layout of SCENE_LAYOUTS) {
      for (const l of arrangeLayers(layers, layout)) {
        expect(Math.abs(l.picture.x) + l.picture.scale, `${layout} ${l.id}`).toBeLessThanOrEqual(1.0001);
        expect(Math.abs(l.picture.y) + l.picture.scale, `${layout} ${l.id}`).toBeLessThanOrEqual(1.0001);
      }
    }
  });
  it('grid puts four layers in four quadrants; row spreads them left to right', () => {
    const grid = arrangeLayers(layers, 'grid').map((l) => [Math.sign(l.picture.x), Math.sign(l.picture.y)].join());
    expect(new Set(grid).size).toBe(4);
    const xs = arrangeLayers(layers, 'row').map((l) => l.picture.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
  it('frame rings the scene with the drums and centres the bass', () => {
    const f = arrangeLayers(layers, 'frame');
    expect(f.find((l) => l.id === 'layer_drums')!.picture).toMatchObject({ x: 0, y: 0, scale: 0.97 });
    expect(f.find((l) => l.id === 'layer_bass')!.picture).toMatchObject({ x: 0, y: 0 });
  });
  it('only the place and size change (size is volume, so the mix follows the layout)', () => {
    const f = arrangeLayers(layers, 'grid');
    f.forEach((l, i) => expect({ ...l, picture: layers[i]!.picture }).toEqual(layers[i]));
  });
});

describe('scene_arrange tool', () => {
  it('arranges undoably and lists the layouts when given a bad one', () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    const reg = createRegistry(coreTools);
    const before = bus.state;
    const out = reg.call({ bus }, 'scene_arrange', { layout: 'grid' });
    expect(out.historyId).toBeDefined();
    expect(bus.state.layers[0]!.picture.x).not.toBe(before.layers[0]!.picture.x);
    bus.undo();
    expect(bus.state).toBe(before);
    expect(() => reg.call({ bus }, 'scene_arrange', { layout: 'spiral' })).toThrow(ToolError);
    expect(PAGE_TOOLS.scene).toEqual(expect.arrayContaining(['scene_arrange', 'layer_update']));
  });
});
