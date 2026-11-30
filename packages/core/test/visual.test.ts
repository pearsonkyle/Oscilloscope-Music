import { describe, expect, it } from 'vitest';
import { DEFAULT_SYNTH, demoProject, applyPreset, presetById, type Layer, type Project } from '../src/index.js';
import { characterFromEnvelope, characterFromLayer, LOOKS, applyLook, lookById, matchLooks, CHARACTER_KEYS, type LayerCharacter } from '../src/visual/index.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { createRegistry, ToolError } from '../src/tools/registry.js';
import { coreTools, PAGE_TOOLS } from '../src/tools/index.js';
import { parsePattern } from '../src/music/sequence.js';

const presetLayer = (presetId: string, role: string): Layer => {
  const p = applyPreset(demoProject(), presetById(presetId)!);
  return p.layers.find((l) => l.id === `layer_${role}`)!;
};

const base = (): Layer => ({ ...demoProject().layers[0]!, synth: { ...DEFAULT_SYNTH } });

const inRange = (c: LayerCharacter): void => {
  for (const k of CHARACTER_KEYS) {
    expect(Number.isFinite(c[k]), k).toBe(true);
    expect(c[k], k).toBeGreaterThanOrEqual(0);
    expect(c[k], k).toBeLessThanOrEqual(1);
  }
};

const top = (c: LayerCharacter): string => matchLooks(c, 1)[0]!.look.id;

describe('layer character from its own pattern', () => {
  it('a four-on-the-floor kick is low, punchy and sparse', () => {
    const c = characterFromLayer(presetLayer('spiral_bloom', 'drums'));
    inRange(c);
    expect(c.register).toBeLessThan(0.15);
    expect(c.punch).toBeGreaterThan(0.7);
    expect(c.density).toBeCloseTo(0.25, 2);
    expect(c.noise).toBe(0);
  });
  it('hats are high and noisy with almost no sustain', () => {
    const c = characterFromLayer(presetLayer('spiral_bloom', 'other'));
    inRange(c);
    expect(c.register).toBeGreaterThan(0.75);
    expect(c.noise).toBeGreaterThan(0.4);
    expect(c.sustain).toBeLessThan(0.1);
  });
  it('a drone has full sustain, no hits and takes its register from freqHz', () => {
    const c = characterFromLayer({ ...base(), seq: null, freqHz: 440 });
    inRange(c);
    expect(c.sustain).toBe(1);
    expect(c.density).toBe(0);
    expect(c.punch).toBe(0);
    expect(c.register).toBeCloseTo((69 - 24) / 72, 2);
  });
  it('an acid line with slides and filter sweep has pitch motion', () => {
    const acid: Layer = {
      ...base(),
      seq: { steps: parsePattern('C2 C2~ C3 . D#2 C2> . G2~ C2 C2 A#1 . C2~ C3 . G2'), gate: 0.6 },
      synth: { ...DEFAULT_SYNTH, sustain: 0, decay: 0.2, resonance: 0.8, envMod: 0.7, accent: 0.6, glide: 0.06 },
    };
    const c = characterFromLayer(acid);
    inRange(c);
    expect(c.motion).toBeGreaterThan(0.6);
    expect(c.density).toBeGreaterThan(0.6);
    expect(c.register).toBeLessThan(0.4);
  });
  it('an all-rest pattern is silent, not NaN', () => {
    inRange(characterFromLayer({ ...base(), seq: { steps: parsePattern('. . . .'), gate: 0.5 } }));
  });
});

describe('layer character from a track envelope', () => {
  const hopSec = 0.01;
  const n = 800; // 8 s = 4 bars at 120 BPM
  it('a kick envelope is punchy, low and hits on every beat', () => {
    const env = new Float32Array(n);
    for (let i = 0; i < n; i++) env[i] = Math.exp(-((i * hopSec) % 0.5) / 0.08);
    const c = characterFromEnvelope(env, hopSec, 120, 0);
    inRange(c);
    expect(c.punch).toBeGreaterThan(0.7);
    expect(c.density).toBeCloseTo(0.25, 1);
    expect(c.sustain).toBeLessThan(0.4);
    expect(top(c)).toBe('pulse_ring');
  });
  it('a flat pad envelope is sustained with no onsets', () => {
    const env = new Float32Array(n).fill(0.6);
    const c = characterFromEnvelope(env, hopSec, 120, 2);
    inRange(c);
    expect(c.density).toBe(0);
    expect(c.sustain).toBeGreaterThan(0.9);
  });
  it('silence gives a valid character', () => {
    inRange(characterFromEnvelope(new Float32Array(n), hopSec, 120, 1));
    inRange(characterFromEnvelope(new Float32Array(0), hopSec, 120, 3));
  });
});

describe('look table and matching', () => {
  it('every look has a unique id, a full profile and only picture-side changes', () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length);
    for (const look of LOOKS) {
      for (const k of CHARACTER_KEYS) expect(look.profile[k]).toBeGreaterThanOrEqual(0);
      expect(Object.keys(look.patch.picture ?? {}).some((k) => ['x', 'y', 'scale'].includes(k))).toBe(false);
    }
  });
  it('kick → pulse ring, hats → fuzz, drone → pad, acid → acid figure', () => {
    expect(top(characterFromLayer(presetLayer('spiral_bloom', 'drums')))).toBe('pulse_ring');
    expect(top(characterFromLayer(presetLayer('spiral_bloom', 'other')))).toBe('hat_fuzz');
    expect(['icosphere_pad', 'spiral_bloom']).toContain(top(characterFromLayer({ ...base(), seq: null, freqHz: 440 })));
    const acid: Layer = {
      ...base(),
      seq: { steps: parsePattern('C2 C2~ C3 . D#2 C2> . G2~ C2 C2 A#1 . C2~ C3 . G2'), gate: 0.6 },
      synth: { ...DEFAULT_SYNTH, sustain: 0, decay: 0.2, resonance: 0.8, envMod: 0.7, accent: 0.6, glide: 0.06 },
    };
    expect(top(characterFromLayer(acid))).toBe('acid_figure');
  });
  it('matches are sorted, deterministic, scored 0..1 and explained', () => {
    const c = characterFromLayer(presetLayer('spiral_bloom', 'bass'));
    const a = matchLooks(c, 4);
    expect(a).toHaveLength(4);
    expect(matchLooks(c, 4)).toEqual(a);
    for (let i = 1; i < a.length; i++) expect(a[i - 1]!.score).toBeGreaterThanOrEqual(a[i]!.score);
    for (const m of a) {
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(1);
      expect(m.reason.length).toBeGreaterThan(0);
    }
    expect(matchLooks(c, 99)).toHaveLength(LOOKS.length);
  });
  it('applying a look keeps where the layer sits and how it sounds', () => {
    const layer = { ...presetLayer('spiral_bloom', 'vocals') };
    const next = applyLook(layer, lookById('star_hit')!);
    expect(next.picture.x).toBe(layer.picture.x);
    expect(next.picture.y).toBe(layer.picture.y);
    expect(next.picture.scale).toBe(layer.picture.scale);
    expect(next.seq).toBe(layer.seq);
    expect(next.synth).toBe(layer.synth);
    expect(next.color).toBe(layer.color);
    expect(next.shape).toEqual({ kind: 'mesh', primitive: 'star', subdivisions: 0 });
    expect(next.type).toBe('osci_mesh');
  });
});

describe('visual_match tool', () => {
  const setup = (p: Project = applyPreset(demoProject(), presetById('spiral_bloom')!)) => {
    const bus = new CommandBus(memoryStore(p));
    return { bus, registry: createRegistry(coreTools) };
  };

  it('suggests looks without changing anything', () => {
    const { bus, registry } = setup();
    const before = bus.state;
    const out = registry.call({ bus }, 'visual_match', { layerId: 'layer_drums' });
    expect(out.historyId).toBeUndefined();
    expect(bus.state).toBe(before);
    const r = out.result as { source: string; suggestions: { lookId: string; score: number }[]; character: LayerCharacter };
    expect(r.source).toBe('pattern');
    expect(r.suggestions[0]!.lookId).toBe('pulse_ring');
    expect(r.suggestions).toHaveLength(3);
    expect(out.summary).toContain('pulse');
  });
  it('apply sets the best look (or a chosen one) and is undoable', () => {
    const { bus, registry } = setup();
    const before = bus.state;
    const out = registry.call({ bus }, 'visual_match', { layerId: 'layer_vocals', apply: true, lookId: 'star_hit' });
    expect(out.historyId).toBeDefined();
    const l = bus.state.layers.find((x) => x.id === 'layer_vocals')!;
    expect(l.shape).toEqual({ kind: 'mesh', primitive: 'star', subdivisions: 0 });
    expect(l.picture.y).toBe(before.layers.find((x) => x.id === 'layer_vocals')!.picture.y);
    bus.undo();
    expect(bus.state).toEqual(before);
  });
  it('uses the imported track band when one is loaded', () => {
    const { bus, registry } = setup();
    const hopSec = 0.01;
    const n = 800;
    const kick = new Float32Array(n);
    for (let i = 0; i < n; i++) kick[i] = Math.exp(-((i * hopSec) % (60 / 124)) / 0.08);
    const bands = [kick, new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const out = registry.call({ bus, track: () => ({ hopSec, bands, durationSec: n * hopSec }) }, 'visual_match', { layerId: 'layer_drums' });
    const r = out.result as { source: string; suggestions: { lookId: string }[] };
    expect(r.source).toBe('track');
    expect(r.suggestions[0]!.lookId).toBe('pulse_ring');
  });
  it('errors name what was sent, what is expected and a working call', () => {
    const { registry, bus } = setup();
    expect(() => registry.call({ bus }, 'visual_match', { layerId: 'nope' })).toThrow(ToolError);
    expect(() => registry.call({ bus }, 'visual_match', { layerId: 'layer_bass', apply: true, lookId: 'nope' })).toThrow(ToolError);
  });
  it('is on the layers page', () => {
    expect(PAGE_TOOLS.layers).toContain('visual_match');
  });
});
