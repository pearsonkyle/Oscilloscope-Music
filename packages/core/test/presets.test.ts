import { describe, expect, it } from 'vitest';
import {
  mushroom,
  torus,
  pyramid,
  star,
  extractEdges,
  meshToOsci,
  orbitCamera,
  tableForShape,
  samplesPerStep,
  stepAt,
  noteName,
  PRESETS,
  presetById,
  applyPreset,
  demoProject,
  ProjectSchema,
  LayerSchema,
  DEFAULT_SYNTH,
  CommandBus,
  memoryStore,
  createRegistry,
  coreTools,
  ToolError,
  SCHEMA_VERSION,
  type Shape,
} from '../src/index.js';

describe('new mesh primitives', () => {
  for (const [name, mesh] of [
    ['mushroom', mushroom()],
    ['torus', torus()],
    ['pyramid', pyramid()],
    ['star', star()],
  ] as const) {
    it(`${name}: valid indices, finite, fits the unit cube, closed path`, () => {
      for (const f of mesh.faces) for (const i of f) expect(i).toBeLessThan(mesh.vertices.length);
      for (const v of mesh.vertices) for (const c of v) {
        expect(Number.isFinite(c)).toBe(true);
        expect(Math.abs(c)).toBeLessThanOrEqual(1.0001);
      }
      const edges = extractEdges(mesh).edges.length;
      expect(edges).toBeGreaterThan(5);
      expect(edges).toBeLessThan(260); // keeps the beam path short enough to look solid
      const { table } = meshToOsci(mesh, orbitCamera(0.4), { sampleRate: 48000, freqHz: 110 });
      expect(table.x.length).toBe(436);
      expect(table.x.every((x) => Number.isFinite(x) && Math.abs(x) <= 1)).toBe(true);
    });
  }
  it('pyramid has 8 edges (4 base + 4 sides)', () => {
    expect(extractEdges(pyramid()).edges.length).toBe(8);
  });
  it('mushroom has a cap wider than its stem', () => {
    const m = mushroom();
    const width = (pred: (y: number) => boolean) => Math.max(...m.vertices.filter((v) => pred(v[1])).map((v) => Math.hypot(v[0], v[2])));
    expect(width((y) => y > 0.05)).toBeGreaterThan(2 * width((y) => y < -0.2));
  });
  it('tableForShape renders every mesh primitive', () => {
    for (const primitive of ['cube', 'icosphere', 'mushroom', 'torus', 'pyramid', 'star'] as const) {
      const shape: Shape = { kind: 'mesh', primitive, subdivisions: 0 };
      expect(tableForShape(shape, 48000, 110, 0.3).table.x.length).toBe(436);
    }
  });
});

describe('sequencer timing', () => {
  it('16th-note steps at 120 BPM / 48 kHz are 6000 samples', () => {
    expect(samplesPerStep(120, 48000)).toBe(6000);
    expect(stepAt(0, 120, 48000)).toBe(0);
    expect(stepAt(5999, 120, 48000)).toBe(0);
    expect(stepAt(6000, 120, 48000)).toBe(1);
    expect(stepAt(6000 * 16 + 1, 120, 48000)).toBe(16);
  });
  it('note names', () => {
    expect(noteName(69)).toBe('A4');
    expect(noteName(40)).toBe('E2');
  });
});

describe('presets', () => {
  it('there are at least 5, with unique ids, each valid against the schema', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) {
      const project = applyPreset(demoProject(), p);
      expect(() => ProjectSchema.parse(project)).not.toThrow();
      expect(project.layers.length).toBeGreaterThanOrEqual(3);
      expect(project.layers.length).toBeLessThanOrEqual(4);
      expect(project.bpm).toBe(p.bpm);
      // At least one layer is sequenced, so the preset is music, not a drone.
      expect(project.layers.some((l) => l.seq && l.seq.steps.some((s) => s.n !== null))).toBe(true);
      // Never colour alone: each layer id carries a stem role for its glyph.
      for (const l of project.layers) expect(l.id).toMatch(/drums|bass|vocals|other|fx/);
    }
  });
  it('covers the requested styles, including mushrooms', () => {
    const genres = PRESETS.map((p) => p.genre);
    for (const g of ['trance', 'acid', 'psytrance', 'techno', 'phonk']) expect(genres).toContain(g);
    expect(PRESETS.some((p) => p.layers.some((l) => l.shape.kind === 'mesh' && l.shape.primitive === 'mushroom'))).toBe(true);
  });
  it('acid preset uses slides, accents and resonance', () => {
    const acid = PRESETS.find((p) => p.genre === 'acid')!;
    const line = acid.layers.find((l) => l.synth && l.synth.resonance! > 0.6)!;
    expect(line.seq!.steps.some((s) => s.s)).toBe(true);
    expect(line.seq!.steps.some((s) => s.a)).toBe(true);
  });
  it('presetById finds them', () => {
    expect(presetById(PRESETS[0]!.id)).toBe(PRESETS[0]);
    expect(presetById('nope')).toBeUndefined();
  });
});

describe('schema 0.3.0', () => {
  it('layers without seq/synth (0.2.0 files) load with a drone and the default synth', () => {
    const { seq: _s, synth: _y, ...old } = demoProject().layers[0]!;
    const l = LayerSchema.parse(old);
    expect(l.seq).toBeNull();
    expect(l.synth).toEqual(DEFAULT_SYNTH);
  });
});

describe('preset tools', () => {
  const setup = () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    return { bus, reg: createRegistry(coreTools) };
  };
  it('preset_list returns ids, names, genres and BPM', () => {
    const { bus, reg } = setup();
    const out = reg.call({ bus }, 'preset_list', {}) as { result: { presets: { id: string; genre: string; bpm: number }[] } };
    expect(out.result.presets.length).toBe(PRESETS.length);
    expect(out.result.presets[0]).toHaveProperty('bpm');
  });
  it('preset_load swaps the project in one undoable step', () => {
    const { bus, reg } = setup();
    const before = bus.state;
    const id = PRESETS.find((p) => p.genre === 'acid')!.id;
    const out = reg.call({ bus }, 'preset_load', { presetId: id });
    expect(bus.state.bpm).toBe(presetById(id)!.bpm);
    expect(bus.state.video.title).toBe(presetById(id)!.name);
    expect(out.historyId).toBeTypeOf('number');
    bus.undo();
    expect(bus.state).toEqual(before);
  });
  it('preset_load with an unknown id lists the valid ones', () => {
    const { bus, reg } = setup();
    try {
      reg.call({ bus }, 'preset_load', { presetId: 'sandstorm' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ToolError);
      expect((e as ToolError).expected).toContain(PRESETS[0]!.id);
    }
  });
  it('layer_update can change synth knobs partially and set a sequence', () => {
    const { bus, reg } = setup();
    reg.call({ bus }, 'layer_update', { layerId: 'layer_bass', patch: { synth: { cutoff: 0.3, resonance: 0.8 }, seq: { gate: 0.5, steps: [{ n: 45 }, { n: null }] } } });
    const l = bus.state.layers.find((x) => x.id === 'layer_bass')!;
    expect(l.synth.cutoff).toBe(0.3);
    expect(l.synth.resonance).toBe(0.8);
    expect(l.synth.decay).toBe(DEFAULT_SYNTH.decay);
    expect(l.seq!.steps.length).toBe(2);
  });
});

describe('pattern notation', () => {
  it('parses notes, rests, accents and slides', async () => {
    const { parsePattern } = await import('../src/index.js');
    expect(parsePattern('A2> . C3~ D#3 Bb2')).toEqual([{ n: 45, a: true }, { n: null }, { n: 48, s: true }, { n: 51 }, { n: 46 }]);
    expect(() => parsePattern('H2')).toThrow(/H2/);
  });
});

describe('notesInWindow (note roll)', () => {
  it('lists the sounding steps in a time window with start, length, accent and slide', async () => {
    const { notesInWindow, parsePattern } = await import('../src/index.js');
    const seq = { steps: parsePattern('A2> . C3~ D3'), gate: 0.5 };
    // 120 BPM: a 16th is 0.125 s. Window covers steps 0..7 (two loops).
    const notes = notesInWindow(seq, 120, 0, 1);
    expect(notes.map((n) => n.step)).toEqual([0, 2, 3, 4, 6, 7]);
    expect(notes[0]).toEqual({ step: 0, n: 45, start: 0, dur: 0.0625, accent: true, slide: false });
    expect(notes[1]).toMatchObject({ n: 48, start: 0.25, dur: 0.125, slide: true });
    expect(notesInWindow(seq, 120, -1, -0.5)).toEqual([]);
  });
});

describe('scene composition (schema 0.4.0)', () => {
  it('0.3.0 layers load with the old full-screen look', async () => {
    const { DEFAULT_PICTURE } = await import('../src/index.js');
    const { picture: _p, ...old } = demoProject().layers[0]!;
    expect(LayerSchema.parse(old).picture).toEqual(DEFAULT_PICTURE);
    expect(DEFAULT_PICTURE).toMatchObject({ x: 0, y: 0, scale: 1, warp: 1 });
    expect(SCHEMA_VERSION).toBe('0.4.0');
  });
  it('every preset is a composed scene: shapes fit the screen, stay mostly clean, and accents do not pile on the subject', () => {
    for (const p of PRESETS) {
      const layers = applyPreset(demoProject(), p).layers;
      for (const l of layers) {
        const pic = l.picture;
        expect(Math.abs(pic.x) + pic.scale, `${p.id}/${l.name} fits horizontally`).toBeLessThanOrEqual(1.0001);
        expect(Math.abs(pic.y) + pic.scale, `${p.id}/${l.name} fits vertically`).toBeLessThanOrEqual(1.0001);
        if (l.shape.kind === 'mesh') expect(pic.warp, `${p.id}/${l.name} mesh stays readable`).toBeLessThanOrEqual(0.25);
        expect(l.persistence).toBeLessThanOrEqual(0.3);
      }
      // One frame ring at most, and no two non-frame layers share a centre.
      const inner = layers.filter((l) => l.picture.scale < 0.9);
      expect(layers.length - inner.length).toBeLessThanOrEqual(1);
      for (let i = 0; i < inner.length; i++)
        for (let j = i + 1; j < inner.length; j++) {
          const a = inner[i]!.picture;
          const b = inner[j]!.picture;
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${p.id}: ${inner[i]!.name} vs ${inner[j]!.name}`).toBeGreaterThan(0.3);
        }
      // Scenes are left-right balanced.
      const cx = inner.reduce((s, l) => s + l.picture.x * l.picture.scale, 0);
      expect(Math.abs(cx)).toBeLessThan(0.05);
    }
  });
  it('spin is locked to the bar: barAngle advances one turn per bar', async () => {
    const { barAngle } = await import('../src/index.js');
    expect(barAngle(0, 120)).toBe(0);
    expect(barAngle(2, 120)).toBeCloseTo(2 * Math.PI, 10); // a bar at 120 BPM is 2 s
    expect(barAngle(1, 240)).toBeCloseTo(2 * Math.PI, 10);
  });
  it('layer_update patches picture partially', () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    const reg = createRegistry(coreTools);
    reg.call({ bus }, 'layer_update', { layerId: 'layer_bass', patch: { picture: { x: 0.4, scale: 0.3 } } });
    const pic = bus.state.layers.find((l) => l.id === 'layer_bass')!.picture;
    expect(pic).toMatchObject({ x: 0.4, y: 0, scale: 0.3 });
  });
});
