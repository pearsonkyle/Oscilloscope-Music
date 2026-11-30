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
    expect(DEFAULT_PICTURE).toEqual({ x: 0, y: 0, scale: 1, spin: 0.125 });
    expect(SCHEMA_VERSION).toBe('0.7.0');
  });
  it('0.6.0 layers with pulse and warp still load (the fields are dropped: the trace is the sound now)', () => {
    const l = demoProject().layers[0]!;
    const old = { ...l, picture: { x: 0.2, y: -0.1, scale: 0.5, pulse: 0.7, warp: 0.3, spin: 0.25 } };
    expect(LayerSchema.parse(old).picture).toEqual({ x: 0.2, y: -0.1, scale: 0.5, spin: 0.25 });
  });
  it('every preset is a composed scene: shapes fit the screen, stay mostly clean, and accents do not pile on the subject', () => {
    for (const p of PRESETS) {
      const layers = applyPreset(demoProject(), p).layers;
      for (const l of layers) {
        const pic = l.picture;
        expect(Math.abs(pic.x) + pic.scale, `${p.id}/${l.name} fits horizontally`).toBeLessThanOrEqual(1.0001);
        expect(Math.abs(pic.y) + pic.scale, `${p.id}/${l.name} fits vertically`).toBeLessThanOrEqual(1.0001);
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

describe('track import support', () => {
  it('project_set_tempo sets bpm (and name) undoably and validates', () => {
    const bus = new CommandBus(memoryStore(demoProject()));
    const reg = createRegistry(coreTools);
    reg.call({ bus }, 'project_set_tempo', { bpm: 136, name: 'My Track' });
    expect(bus.state.bpm).toBe(136);
    expect(bus.state.name).toBe('My Track');
    expect(bus.state.video.title).toBe('My Track');
    bus.undo();
    expect(bus.state.bpm).toBe(128);
    expect(() => reg.call({ bus }, 'project_set_tempo', { bpm: 5 })).toThrow();
  });
  it('layers follow bands by role, falling back to their order', async () => {
    const { bandForLayer } = await import('../src/index.js');
    expect(bandForLayer('layer_drums', 3)).toBe(0);
    expect(bandForLayer('layer_bass', 0)).toBe(1);
    expect(bandForLayer('layer_vocals', 0)).toBe(2);
    expect(bandForLayer('layer_other', 0)).toBe(3);
    expect(bandForLayer('layer_7', 2)).toBe(2);
    expect(bandForLayer('layer_9', 5)).toBe(1);
  });
  it('every band of an imported track is drawn by exactly one layer (nothing heard goes undrawn)', async () => {
    const { trackBandOwners } = await import('../src/index.js');
    const L = (id: string) => ({ id });
    // One layer per role: each takes its own band.
    expect(Array.from(trackBandOwners([L('layer_drums'), L('layer_bass'), L('layer_vocals'), L('layer_other')]))).toEqual([0, 1, 2, 3]);
    // Order does not matter.
    expect(Array.from(trackBandOwners([L('layer_other'), L('layer_drums'), L('layer_vocals'), L('layer_bass')]))).toEqual([1, 3, 2, 0]);
    // Missing roles: the nearest layer below (else above) takes the band.
    expect(Array.from(trackBandOwners([L('layer_drums'), L('layer_vocals')]))).toEqual([0, 0, 1, 1]);
    expect(Array.from(trackBandOwners([L('layer_other')]))).toEqual([0, 0, 0, 0]);
    // Two layers on one band: the first keeps it.
    expect(Array.from(trackBandOwners([L('layer_bass'), L('layer_bass_2')]))).toEqual([0, 0, 0, 0]);
    expect(Array.from(trackBandOwners([]))).toEqual([-1, -1, -1, -1]);
  });
});

describe('spiral shapes', () => {
  const table = (shape: Shape, angle = 0) => tableForShape(shape, 48000, 110, angle).table;
  it('a spiral is a closed, continuous path that winds out from the centre and back', () => {
    const t = table({ kind: 'spiral', turns: 6, arms: 1, lobes: 0, depth: 0 });
    const n = t.x.length;
    expect(n).toBe(436);
    expect(Math.hypot(t.x[0]!, t.y[0]!)).toBeLessThan(0.02);
    const mid = Math.hypot(t.x[n / 2]!, t.y[n / 2]!);
    expect(mid).toBeGreaterThan(0.8);
    expect(mid).toBeLessThanOrEqual(1);
    let maxStep = 0;
    for (let i = 0; i < n; i++) maxStep = Math.max(maxStep, Math.hypot(t.x[(i + 1) % n]! - t.x[i]!, t.y[(i + 1) % n]! - t.y[i]!));
    expect(maxStep).toBeLessThan(0.2); // no jumps: nothing to blank
    expect(t.z.every((z) => z === 1)).toBe(true);
    // Radius grows monotonically on the way out.
    for (let i = 1; i < n / 2; i++) expect(Math.hypot(t.x[i]!, t.y[i]!)).toBeGreaterThanOrEqual(Math.hypot(t.x[i - 1]!, t.y[i - 1]!) - 1e-6);
  });
  it('one arm retraces itself; two arms return mirrored', () => {
    const one = table({ kind: 'spiral', turns: 5, arms: 1, lobes: 0, depth: 0 });
    const two = table({ kind: 'spiral', turns: 5, arms: 2, lobes: 0, depth: 0 });
    const n = one.x.length;
    const k = 100;
    expect(one.x[n - k]!).toBeCloseTo(one.x[k]!, 5);
    expect(one.y[n - k]!).toBeCloseTo(one.y[k]!, 5);
    expect(two.x[n - k]!).toBeCloseTo(two.x[k]!, 5);
    expect(two.y[n - k]!).toBeCloseTo(-two.y[k]!, 5);
  });
  it('spin rotates it rigidly; lobes modulate the radius', () => {
    const a = table({ kind: 'spiral', turns: 4, arms: 1, lobes: 0, depth: 0 }, 0);
    const b = table({ kind: 'spiral', turns: 4, arms: 1, lobes: 0, depth: 0 }, Math.PI / 2);
    expect(b.x[150]!).toBeCloseTo(-a.y[150]!, 5);
    expect(b.y[150]!).toBeCloseTo(a.x[150]!, 5);
    const rose = table({ kind: 'spiral', turns: 4, arms: 1, lobes: 5, depth: 0.6 });
    const n = rose.x.length;
    let differs = false;
    for (let i = 0; i < n; i++) if (Math.abs(Math.hypot(rose.x[i]!, rose.y[i]!) - Math.hypot(a.x[i]!, a.y[i]!)) > 0.05) differs = true;
    expect(differs).toBe(true);
    expect(rose.x.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
  it('there is a spiral preset', () => {
    const p = PRESETS.find((x) => x.id === 'spiral_bloom')!;
    expect(p.layers.filter((l) => l.shape.kind === 'spiral').length).toBeGreaterThanOrEqual(3);
  });
});
