import { describe, expect, it } from 'vitest';
import { demoProject, ProjectSchema, SCHEMA_VERSION, PHOSPHOR_GREEN, type Project, type Section } from '../src/index.js';
import {
  ARC_ROLES,
  NARRATIVE_ROLE,
  barSeconds,
  detectSections,
  emptyStory,
  labelSections,
  newSection,
  noveltyCurve,
  sectionAt,
  sectionSpans,
  snapBars,
  snapSections,
  storyActive,
  storyLayersAt,
  storyLengthBars,
  storyTemplate,
  TRANSITION_BARS,
  barFeatures,
  estimateBeatOffset,
} from '../src/story/index.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { createRegistry, ToolError } from '../src/tools/registry.js';
import { coreTools, PAGE_TOOLS } from '../src/tools/index.js';

const BAR = barSeconds(120); // 2 s per bar at 120 BPM

const withStory = (sections: Section[], extra: Partial<Project['story']> = {}): Project => {
  const p = demoProject();
  return { ...p, bpm: 120, story: { ...emptyStory(), ...extra, sections } };
};

describe('story schema', () => {
  it('projects carry an empty story by default and old files migrate', () => {
    const p = demoProject();
    expect(p.story.sections).toEqual([]);
    expect(SCHEMA_VERSION).toBe('0.7.0');
    const { story: _drop, ...old } = p;
    const parsed = ProjectSchema.parse({ ...old, schemaVersion: '0.5.0' });
    expect(parsed.story).toEqual(emptyStory());
  });
  it('every arc role has a narrative role', () => {
    expect(ARC_ROLES).toEqual(['intro', 'build', 'drop', 'breakdown', 'drop2', 'outro']);
    expect(NARRATIVE_ROLE.drop).toBe('climax');
    expect(NARRATIVE_ROLE.breakdown).toMatch(/reflection/);
    for (const r of ARC_ROLES) expect(NARRATIVE_ROLE[r]).toBeTruthy();
  });
  it('rejects bad sections', () => {
    const p = withStory([newSection('s1', 'drop', 16)]);
    expect(() => ProjectSchema.parse(p)).not.toThrow();
    expect(() => ProjectSchema.parse(withStory([{ ...newSection('s1', 'drop', 16), bars: 0 }]))).toThrow();
    expect(() => ProjectSchema.parse(withStory([{ ...newSection('s1', 'drop', 16), energy: 2 }]))).toThrow();
    expect(() => ProjectSchema.parse(withStory([{ ...newSection('s1', 'drop', 16), role: 'chorus' as never }]))).toThrow();
  });
});

describe('section snapping', () => {
  it('rounds to the nearest whole unit, never below one unit', () => {
    expect(snapBars(13, 8)).toBe(16);
    expect(snapBars(11, 8)).toBe(8);
    expect(snapBars(3, 8)).toBe(8);
    expect(snapBars(40, 16)).toBe(48);
    expect(snapBars(23, 1)).toBe(23);
    expect(snapBars(0.4, 1)).toBe(1);
  });
  it('snaps section boundaries (not lengths) so rounding never accumulates', () => {
    // Boundaries 0, 5, 10, 15 snap to 0, 8, 8 -> 16 (each section keeps one unit), 16 -> 24.
    const s = snapSections([newSection('a', 'intro', 5), newSection('b', 'build', 5), newSection('c', 'drop', 5)], 8);
    const spans = sectionSpans(s);
    for (const sp of spans) {
      expect(sp.startBar % 8).toBe(0);
      expect(sp.endBar % 8).toBe(0);
      expect(sp.endBar).toBeGreaterThan(sp.startBar);
    }
    expect(storyLengthBars(s)).toBe(24);
    // 13 + 14 + 13 = boundaries 13, 27, 40 -> 16, 24, 40: rounding does not accumulate.
    expect(sectionSpans(snapSections([newSection('a', 'intro', 13), newSection('b', 'build', 14), newSection('c', 'drop', 13)], 8)).map((x) => x.endBar)).toEqual([16, 24, 40]);
  });
  it('drops nothing: a section squeezed to zero by snapping gets one unit', () => {
    const s = snapSections([newSection('a', 'intro', 2), newSection('b', 'build', 2), newSection('c', 'drop', 2)], 8);
    expect(s).toHaveLength(3);
    expect(s.every((x) => x.bars >= 8)).toBe(true);
  });
  it('spans are contiguous from bar 0', () => {
    const spans = sectionSpans([newSection('a', 'intro', 16), newSection('b', 'drop', 32)]);
    expect(spans.map((s) => [s.startBar, s.endBar])).toEqual([
      [0, 16],
      [16, 48],
    ]);
  });
});

describe('section lookup and time', () => {
  const p = withStory([newSection('a', 'intro', 16), newSection('b', 'drop', 32)], { offsetSec: 1 });
  it('maps song time to a section with the downbeat offset', () => {
    expect(sectionAt(p.story, p.bpm, 0)?.index).toBe(0); // pre-roll belongs to the first section
    expect(sectionAt(p.story, p.bpm, 1 + 15.9 * BAR)?.index).toBe(0);
    expect(sectionAt(p.story, p.bpm, 1 + 16 * BAR)?.index).toBe(1);
    const at = sectionAt(p.story, p.bpm, 1 + 18 * BAR)!;
    expect(at.barInSection).toBeCloseTo(2, 6);
  });
  it('holds the last section after the story ends', () => {
    expect(sectionAt(p.story, p.bpm, 1 + 500 * BAR)?.index).toBe(1);
  });
  it('is inactive when disabled or empty', () => {
    expect(storyActive(p.story)).toBe(true);
    expect(storyActive({ ...p.story, enabled: false })).toBe(false);
    expect(storyActive(emptyStory())).toBe(false);
    expect(sectionAt(emptyStory(), 120, 3)).toBeNull();
  });
});

describe('storyLayersAt', () => {
  const intro = { ...newSection('a', 'intro', 8), transition: 'cut' as const, energy: 0.5, layers: { layer_vocals: { visible: false }, layer_bass: { intensity: 0.5, picture: { scale: 0.4 } } } };
  const drop = { ...newSection('b', 'drop', 8), transition: 'cut' as const, energy: 0.5, palette: 'mono' as const };
  const p = withStory([intro, drop]);

  it('returns the base layers untouched when there is no story', () => {
    const plain = demoProject();
    expect(storyLayersAt(plain, 3).layers).toBe(plain.layers);
  });
  it('applies per-section layer states', () => {
    const { layers, section } = storyLayersAt(p, 1);
    expect(section).toBe(0);
    expect(layers.find((l) => l.id === 'layer_vocals')!.visible).toBe(false);
    const bass = layers.find((l) => l.id === 'layer_bass')!;
    expect(bass.intensity).toBeCloseTo(0.5, 6);
    expect(bass.picture.scale).toBeCloseTo(0.4, 6);
    // Untouched picture fields keep the base values.
    expect(bass.picture.spin).toBe(p.layers.find((l) => l.id === 'layer_bass')!.picture.spin);
  });
  it('mono palette paints every layer phosphor green', () => {
    const { layers } = storyLayersAt(p, 9 * BAR);
    expect(layers.every((l) => l.color === PHOSPHOR_GREEN)).toBe(true);
    expect(layers.find((l) => l.id === 'layer_vocals')!.visible).toBe(true);
  });
  it('rotate palette passes colors along one layer', () => {
    const q = withStory([{ ...drop, palette: 'rotate' }]);
    const cols = storyLayersAt(q, 1).layers.map((l) => l.color);
    const base = q.layers.map((l) => l.color);
    expect(cols).toEqual([...base.slice(1), base[0]]);
  });
  it('energy scales brightness: 0.5 is neutral, 1 is brighter, 0 is dimmer', () => {
    const at = (energy: number) => storyLayersAt(withStory([{ ...drop, palette: 'full', energy }]), 1).layers[0]!.intensity;
    expect(at(0.5)).toBeCloseTo(1, 6);
    expect(at(1)).toBeGreaterThan(1.2);
    expect(at(0)).toBeLessThan(0.7);
    expect(at(1)).toBeLessThanOrEqual(2);
  });
  it('morph blends from the previous section over the first bar', () => {
    const q = withStory([
      { ...newSection('a', 'intro', 8), transition: 'cut', energy: 0.5, layers: { layer_bass: { picture: { scale: 0.2 } } } },
      { ...newSection('b', 'build', 8), transition: 'morph', energy: 0.5, layers: { layer_bass: { picture: { scale: 0.6 } } } },
    ]);
    const scaleAt = (bar: number) => storyLayersAt(q, bar * BAR).layers.find((l) => l.id === 'layer_bass')!.picture.scale;
    expect(scaleAt(7.9)).toBeCloseTo(0.2, 6);
    expect(scaleAt(8)).toBeCloseTo(0.2, 6);
    expect(scaleAt(8 + TRANSITION_BARS / 2)).toBeCloseTo(0.4, 2);
    expect(scaleAt(8 + TRANSITION_BARS)).toBeCloseTo(0.6, 6);
  });
  it('morph fades a layer in rather than popping it on', () => {
    const q = withStory([
      { ...newSection('a', 'intro', 8), transition: 'cut', energy: 0.5, layers: { layer_vocals: { visible: false } } },
      { ...newSection('b', 'build', 8), transition: 'morph', energy: 0.5 },
    ]);
    const v = (bar: number) => storyLayersAt(q, bar * BAR).layers.find((l) => l.id === 'layer_vocals')!;
    expect(v(8.1).visible).toBe(true);
    expect(v(8.1).intensity).toBeLessThan(0.3);
    expect(v(8 + TRANSITION_BARS).intensity).toBeCloseTo(1, 6);
  });
  it('morph grows a layer in from nothing, so its sound fades in with its picture (size = volume)', () => {
    const q = withStory([
      { ...newSection('a', 'intro', 8), transition: 'cut', energy: 0.5, layers: { layer_vocals: { visible: false } } },
      { ...newSection('b', 'build', 8), transition: 'morph', energy: 0.5 },
      { ...newSection('c', 'drop', 8), transition: 'morph', energy: 0.5, layers: { layer_vocals: { visible: false } } },
    ]);
    const v = (bar: number) => storyLayersAt(q, bar * BAR).layers.find((l) => l.id === 'layer_vocals')!;
    const full = v(12).picture.scale;
    expect(v(8.1).picture.scale).toBeLessThan(0.2 * full);
    expect(v(8.5).picture.scale).toBeCloseTo(0.5 * full, 1);
    // And it shrinks away when it leaves.
    expect(v(16.9).visible).toBe(true);
    expect(v(16.9).picture.scale).toBeLessThan(0.2 * full);
  });
  it('flash is a single brief swell per section start (never more than 3 per second)', () => {
    const q = withStory([
      { ...newSection('a', 'intro', 1), transition: 'cut', energy: 0.5 },
      { ...newSection('b', 'drop', 1), transition: 'flash', energy: 0.5 },
    ]);
    const i = (sec: number) => storyLayersAt(q, sec).layers[0]!.intensity;
    expect(i(BAR + 0.01)).toBeGreaterThan(1.5);
    expect(i(BAR + 0.75 * BAR)).toBeCloseTo(1, 1);
    // Count swells over a story of 1-bar flash sections at the fastest tempo.
    const fast: Project = { ...withStory(Array.from({ length: 8 }, (_, k) => ({ ...newSection(`s${k}`, 'drop', 1), transition: 'flash' as const, energy: 0.5 }))), bpm: 400 };
    let rises = 0;
    let prev = 0;
    let rising = false;
    for (let t = 0; t < 4; t += 0.002) {
      const v = storyLayersAt(fast, t).layers[0]!.intensity;
      if (v > prev + 1e-6 && !rising && v > 1.2) {
        rises++;
        rising = true;
      }
      if (v < prev) rising = false;
      prev = v;
    }
    expect(rises / 4).toBeLessThanOrEqual(3);
  });
  it('is pure: same inputs, same output, base project untouched', () => {
    const before = JSON.stringify(p);
    expect(storyLayersAt(p, 5)).toEqual(storyLayersAt(p, 5));
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('storyTemplate', () => {
  it('builds the classic techno arc, 8-bar aligned, with stems entering in order', () => {
    const p = demoProject();
    const s = storyTemplate(p.layers);
    expect(s.map((x) => x.role)).toEqual(['intro', 'build', 'drop', 'breakdown', 'drop2', 'outro']);
    expect(s.every((x) => x.bars % 8 === 0)).toBe(true);
    const visible = (i: number, id: string) => s[i]!.layers[id]?.visible ?? true;
    expect(visible(0, 'layer_drums')).toBe(true);
    expect(visible(0, 'layer_vocals')).toBe(false);
    expect(p.layers.every((l) => visible(2, l.id))).toBe(true);
    expect(visible(3, 'layer_drums')).toBe(false);
    expect(s[2]!.energy).toBeGreaterThan(s[0]!.energy);
    expect(s[4]!.palette).toBe('rotate');
  });
  it('stretches to a requested length', () => {
    const s = storyTemplate(demoProject().layers, 256);
    expect(storyLengthBars(s)).toBe(256);
    expect(s.every((x) => x.bars % 8 === 0)).toBe(true);
  });
});

/** Synthetic band envelopes at 100 Hz: one value per band per hop, piecewise by bar. */
function fakeAnalysis(bpm: number, plan: readonly (readonly [number, readonly number[]])[]) {
  const hopSec = 0.01;
  const barHops = Math.round(barSeconds(bpm) / hopSec);
  const totalBars = plan.reduce((a, [bars]) => a + bars, 0);
  const bands = [0, 1, 2, 3].map(() => new Float32Array(totalBars * barHops));
  let bar = 0;
  for (const [bars, levels] of plan) {
    for (let b = 0; b < bars; b++, bar++) {
      for (let h = 0; h < barHops; h++) {
        // A little beat-rate ripple so it is not perfectly flat.
        const ripple = 0.05 * Math.sin((2 * Math.PI * h * 4) / barHops);
        levels.forEach((lv, k) => (bands[k]![bar * barHops + h] = Math.max(0, lv + (lv > 0 ? ripple : 0))));
      }
    }
  }
  return { hopSec, bands, durationSec: (totalBars * barHops * hopSec) as number };
}

describe('section detection', () => {
  const bpm = 128;
  const song = fakeAnalysis(bpm, [
    [16, [0.3, 0.1, 0.05, 0.2]], // intro: kick + hats
    [16, [0.5, 0.5, 0.3, 0.4]], // build
    [32, [0.95, 0.9, 0.8, 0.8]], // drop
    [16, [0.05, 0.1, 0.5, 0.2]], // breakdown
    [32, [1, 0.95, 0.85, 0.9]], // drop 2
    [16, [0.25, 0.1, 0.1, 0.1]], // outro
  ]);

  it('bar features average each band over each bar', () => {
    const f = barFeatures(song, bpm, 0);
    expect(f).toHaveLength(128);
    expect(f[0]![0]).toBeCloseTo(0.3, 1);
    expect(f[40]![0]).toBeCloseTo(0.95, 1);
  });
  it('novelty peaks at the real boundaries', () => {
    const nov = noveltyCurve(barFeatures(song, bpm, 0), 4);
    const peaks = [16, 32, 64, 80, 112];
    for (const b of peaks) expect(nov[b]!).toBeGreaterThan(nov[b - 4]! + 0.05);
  });
  it('finds the six sections on the 8-bar grid and names them', () => {
    const s = detectSections(song, bpm, { unit: 8 });
    expect(sectionSpans(s).map((x) => x.startBar)).toEqual([0, 16, 32, 64, 80, 112]);
    expect(s.map((x) => x.role)).toEqual(['intro', 'build', 'drop', 'breakdown', 'drop2', 'outro']);
    expect(s[2]!.energy).toBeGreaterThan(0.8);
    expect(s[3]!.energy).toBeLessThan(0.4);
  });
  it('a flat track is one section, not noise', () => {
    const flat = fakeAnalysis(bpm, [[64, [0.5, 0.5, 0.5, 0.5]]]);
    expect(detectSections(flat, bpm, { unit: 8 })).toHaveLength(1);
  });
  it('silence and very short tracks do not throw', () => {
    expect(detectSections({ hopSec: 0.01, bands: [0, 1, 2, 3].map(() => new Float32Array(10)), durationSec: 0.1 }, bpm, { unit: 8 })).toHaveLength(1);
  });
  it('labels follow energy: low ends are intro/outro, low middles are breakdowns', () => {
    expect(labelSections([0.2, 0.9, 0.2, 0.95, 0.1])).toEqual(['intro', 'drop', 'breakdown', 'drop2', 'outro']);
    expect(labelSections([0.2, 0.5, 0.9])).toEqual(['intro', 'build', 'drop']);
    expect(labelSections([0.7])).toEqual(['drop']);
  });
  it('estimates where the beat falls from the kick band', () => {
    const hopSec = 0.01;
    const n = 1000;
    const kick = new Float32Array(n);
    // 120 BPM = 0.5 s beat; kicks at 0.13 s + k * 0.5 s.
    for (let k = 0; k < 20; k++) {
      const i = Math.round((0.13 + k * 0.5) / hopSec);
      for (let d = 0; d < 5 && i + d < n; d++) kick[i + d] = 1 - d * 0.2;
    }
    const off = estimateBeatOffset({ hopSec, bands: [kick, new Float32Array(n), new Float32Array(n), new Float32Array(n)], durationSec: n * hopSec }, 120);
    expect(off).toBeCloseTo(0.13, 1);
  });
});

describe('story tools', () => {
  const setup = (p: Project = demoProject()) => {
    const bus = new CommandBus(memoryStore(p));
    return { bus, registry: createRegistry(coreTools), ctx: { bus } };
  };

  it('story_set_sections replaces the arc, snaps it, and is undoable', () => {
    const { bus, registry, ctx } = setup();
    const out = registry.call(ctx, 'story_set_sections', { sections: [{ role: 'intro', bars: 13 }, { role: 'drop', bars: 30, label: 'The city wakes' }], snap: 8 });
    expect(out.historyId).toBeDefined();
    const s = bus.state.story.sections;
    // Boundaries 13, 43 snap to 16, 40.
    expect(s.map((x) => x.bars)).toEqual([16, 24]);
    expect(s[1]!.label).toBe('The city wakes');
    expect(new Set(s.map((x) => x.id)).size).toBe(2);
    bus.undo();
    expect(bus.state.story.sections).toEqual([]);
  });
  it('story_set_sections keeps ids and cards of sections it is given back', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    const first = bus.state.story.sections[0]!;
    registry.call(ctx, 'story_set_sections', { sections: [{ id: first.id, role: 'intro', bars: 8 }, { role: 'drop', bars: 8 }] });
    expect(bus.state.story.sections[0]!.layers).toEqual(first.layers);
  });
  it('story_update_section patches one card', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    const id = bus.state.story.sections[2]!.id;
    registry.call(ctx, 'story_update_section', { sectionId: id, patch: { energy: 0.7, note: 'Strobe-safe pulse', layers: { layer_bass: { picture: { scale: 0.8 } } } } });
    const s = bus.state.story.sections[2]!;
    expect(s.energy).toBe(0.7);
    expect(s.note).toBe('Strobe-safe pulse');
    expect(s.layers.layer_bass?.picture?.scale).toBe(0.8);
    // Other layer states in the card survive a partial patch.
    expect(Object.keys(s.layers).length).toBeGreaterThan(1);
  });
  it('errors say what was received, what was expected and give an example', () => {
    const { registry, ctx } = setup();
    try {
      registry.call(ctx, 'story_update_section', { sectionId: 'nope', patch: { energy: 0.5 } });
      throw new Error('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ToolError);
      const j = (e as ToolError).toJSON();
      expect(j.received).toBe('nope');
      expect(String(j.example)).toMatch(/story_update_section/);
    }
    expect(() => registry.call(ctx, 'story_update_section', { sectionId: 'x', patch: { layers: { layer_nope: { visible: false } } } })).toThrow(ToolError);
  });
  it('story_update_section rejects unknown layers', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    const id = bus.state.story.sections[0]!.id;
    expect(() => registry.call(ctx, 'story_update_section', { sectionId: id, patch: { layers: { layer_nope: { visible: false } } } })).toThrow(/layer_nope/);
  });
  it('story_set_bible sets theme and motifs bound to layers', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_set_bible', { title: 'Dead City', theme: 'A lone signal crossing a dead city', motifs: [{ layerId: 'layer_vocals', name: 'the signal' }] });
    expect(bus.state.story.title).toBe('Dead City');
    expect(bus.state.story.motifs[0]!.layerId).toBe('layer_vocals');
    expect(() => registry.call(ctx, 'story_set_bible', { motifs: [{ layerId: 'layer_x', name: 'x' }] })).toThrow(ToolError);
  });
  it('story_detect_sections needs a track, then writes detected sections', () => {
    const { bus, registry } = setup();
    expect(() => registry.call({ bus }, 'story_detect_sections', {})).toThrow(/track/i);
    const song = fakeAnalysis(128, [
      [16, [0.2, 0.1, 0.1, 0.1]],
      [32, [1, 1, 1, 1]],
    ]);
    const out = registry.call({ bus, track: () => song }, 'story_detect_sections', { unit: 8 });
    expect(bus.state.story.sections.map((s) => s.role)).toEqual(['intro', 'drop']);
    expect(out.summary).toMatch(/2 sections/);
  });
  it('story_set_enabled and offset round-trip', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    registry.call(ctx, 'story_set_timing', { enabled: false, offsetSec: 0.25 });
    expect(bus.state.story.enabled).toBe(false);
    expect(bus.state.story.offsetSec).toBe(0.25);
  });
  it('project_get_state includes the story', () => {
    const { registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    const r = registry.call(ctx, 'project_get_state', { include: ['story'] }).result as { story: { sections: unknown[] } };
    expect(r.story.sections).toHaveLength(6);
  });
  it('the Story page exposes the story tools', () => {
    expect(PAGE_TOOLS.story).toEqual(expect.arrayContaining(['story_set_sections', 'story_update_section', 'story_detect_sections', 'story_template', 'story_set_bible', 'story_set_timing']));
  });
  it('loading a preset keeps the story', () => {
    const { bus, registry, ctx } = setup();
    registry.call(ctx, 'story_template', {});
    registry.call(ctx, 'preset_load', { presetId: 'warehouse' });
    expect(bus.state.story.sections).toHaveLength(6);
  });
});
