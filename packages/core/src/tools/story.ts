import { z } from 'zod';
import { ArcRole, MotifSchema, PaletteKind, SectionLayerSchema, TransitionKind, type Project, type Section, type Story } from '../project/schema.js';
import { detectSections, estimateBeatOffset } from '../story/detect.js';
import { nextSectionId, SNAP_UNITS, snapSections, sectionSpans, storyLengthBars, barSeconds } from '../story/sections.js';
import { roleSection, storyTemplate } from '../story/template.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

const SnapUnit = z.union(SNAP_UNITS.map((u) => z.literal(u)) as unknown as [z.ZodLiteral<1>, z.ZodLiteral<4>, z.ZodLiteral<8>, z.ZodLiteral<16>, z.ZodLiteral<32>]);

const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** One line per section for summaries: "intro 0:00 (16 bars)". */
function outline(p: Project, sections: readonly Section[]): string {
  const bar = barSeconds(p.bpm);
  return sectionSpans(sections)
    .map((s) => `${s.section.label || s.section.role} ${clock(p.story.offsetSec + s.startBar * bar)} (${s.section.bars} bars)`)
    .join(', ');
}

const checkLayers = (p: Project, ids: Iterable<string>, example: string): void => {
  const known = new Set(p.layers.map((l) => l.id));
  for (const id of ids) {
    if (!known.has(id)) throw new ToolError(`No layer "${id}"`, id, `layer ids: ${[...known].join(', ') || '(none)'}`, example);
  }
};

const setStory = (s: Project, story: Partial<Story>): Project => ({ ...s, story: { ...s.story, ...story } });

export const storySetSections = defineTool({
  name: 'story_set_sections',
  description:
    'Replace the story arc: an ordered list of sections that play back to back from the first downbeat. Each has role (intro|build|drop|breakdown|drop2|outro), bars (length) and optional label. Pass an existing id to keep that section\'s card. New sections get the role\'s default card (which stems are on screen, energy, transition). snap rounds boundaries to 1/4/8/16/32 bars (default 8). An empty list clears the story.',
  input: z
    .object({
      sections: z.array(z.object({ id: z.string().min(1).max(64).optional(), role: ArcRole, bars: z.number().min(1).max(512), label: z.string().max(60).optional() }).strict()).max(48),
      snap: SnapUnit.default(8),
    })
    .strict(),
  mutating: true,
  example: { sections: [{ role: 'intro', bars: 16 }, { role: 'build', bars: 16 }, { role: 'drop', bars: 32, label: 'The city wakes' }], snap: 8 },
  run({ bus }, { sections, snap }) {
    const { result, historyId } = bus.execute((s) => {
      const old = new Map(s.story.sections.map((x) => [x.id, x]));
      const used = new Set<string>();
      const built = sections.map((x) => {
        const keep = x.id ? old.get(x.id) : undefined;
        const id = keep && !used.has(keep.id) ? keep.id : nextSectionId([...used, ...old.keys()]);
        used.add(id);
        const base = keep ? { ...keep, role: x.role } : roleSection(id, x.role, x.bars, s.layers);
        return { ...base, id, bars: Math.max(1, Math.round(x.bars)), label: x.label ?? base.label };
      });
      const next = snapSections(built, snap);
      return { label: `story_set_sections ${next.length}`, state: setStory(s, { sections: next }), result: next };
    });
    const p = bus.state;
    return {
      result: { sections: result.map(({ id, role, label, bars }) => ({ id, role, label, bars })), totalBars: storyLengthBars(result) },
      summary: result.length ? `Story: ${result.length} sections, ${storyLengthBars(result)} bars: ${outline(p, result)}` : 'Story cleared',
      historyId,
    };
  },
});

const SectionPatch = z
  .object({
    label: z.string().max(60),
    role: ArcRole,
    bars: z.number().int().min(1).max(512),
    energy: z.number().min(0).max(1),
    transition: TransitionKind,
    palette: PaletteKind,
    note: z.string().max(600),
    layers: z.record(z.string().min(1).max(64), SectionLayerSchema),
  })
  .partial()
  .strict();

export const storyUpdateSection = defineTool({
  name: 'story_update_section',
  description:
    'Edit one section card: label, role, bars, energy (0..1, planned visual intensity; 0.5 = as set), transition (cut | morph = blend over one bar | flash = one flash-safe swell), palette (full | mono = phosphor green | rotate = colors pass along one layer), note (the scene / story beat), layers {layerId: {visible, intensity, picture {x, y, scale, pulse, warp, spin}}} (merged into the card; per layer, fields you leave out keep their value).',
  input: z.object({ sectionId: z.string().min(1).max(64), patch: SectionPatch }).strict(),
  mutating: true,
  example: { sectionId: 'sec_3', patch: { energy: 0.9, note: 'The city wakes', layers: { layer_bass: { visible: true, picture: { scale: 0.8 } } } } },
  run({ bus }, { sectionId, patch }) {
    const ex = exampleCall(storyUpdateSection);
    const s0 = bus.state;
    if (!s0.story.sections.some((x) => x.id === sectionId)) {
      throw new ToolError(`No section "${sectionId}"`, sectionId, `a section id: ${s0.story.sections.map((x) => x.id).join(', ') || '(no sections yet: call story_template or story_set_sections first)'}`, ex);
    }
    if (patch.layers) checkLayers(s0, Object.keys(patch.layers), ex);
    const keys = Object.keys(patch);
    if (!keys.length) throw new ToolError('patch is empty', patch, 'at least one field to change', ex);
    const { result, historyId } = bus.execute((s) => {
      const sections = s.story.sections.map((x) => {
        if (x.id !== sectionId) return x;
        const layers = { ...x.layers };
        for (const [id, st] of Object.entries(patch.layers ?? {})) {
          const prev = layers[id] ?? {};
          layers[id] = { ...prev, ...st, ...(st.picture || prev.picture ? { picture: { ...prev.picture, ...st.picture } } : {}) };
        }
        return { ...x, ...patch, layers };
      });
      return { label: `story_update_section ${sectionId} ${keys.join(',')}`, state: setStory(s, { sections }), result: sections.find((x) => x.id === sectionId)! };
    });
    return { result: { section: result }, summary: `Section ${result.label || result.role} (${sectionId}): ${keys.join(', ')} updated`, historyId };
  },
});

export const storyTemplateTool = defineTool({
  name: 'story_template',
  description:
    'Start from the classic techno arc: intro 16, build 16, drop 32, breakdown 16, drop 2 32, outro 16 bars, with stems entering one by one, everything on the drops and the beat stripped out in the breakdown. bars stretches it (8-bar grid). Replaces the current sections.',
  input: z.object({ bars: z.number().int().min(16).max(1024).optional() }).strict(),
  mutating: true,
  example: { bars: 128 },
  run({ bus }, { bars }) {
    const { result, historyId } = bus.execute((s) => {
      const sections = storyTemplate(s.layers, bars);
      return { label: 'story_template', state: setStory(s, { sections, enabled: true }), result: sections };
    });
    return { result: { sections: result.map(({ id, role, bars: b }) => ({ id, role, bars: b })) }, summary: `Classic arc, ${storyLengthBars(result)} bars: ${outline(bus.state, result)}`, historyId };
  },
});

export const storyDetectSections = defineTool({
  name: 'story_detect_sections',
  description:
    'Find the sections of the imported track (energy and novelty across the bar grid at the project tempo), snapped to unit bars (default 8), and name them intro/build/drop/breakdown/drop2/outro. Also finds where the beat falls (offset) unless keepOffset. Replaces the current sections; each gets its role\'s default card and the detected energy.',
  input: z.object({ unit: SnapUnit.default(8), keepOffset: z.boolean().default(false) }).strict(),
  mutating: true,
  example: { unit: 8 },
  run({ bus, track }, { unit, keepOffset }) {
    const a = track?.() ?? null;
    if (!a) throw new ToolError('No imported track to analyse', null, 'import a track on the Import page first (or use story_template / story_set_sections)', exampleCall(storyTemplateTool));
    const { result, historyId } = bus.execute((s) => {
      const offsetSec = keepOffset ? s.story.offsetSec : Math.round(estimateBeatOffset(a, s.bpm) * 1000) / 1000;
      const found = detectSections(a, s.bpm, { unit, offsetSec });
      const sections = found.map((f, i) => ({ ...roleSection(`sec_${i + 1}`, f.role, f.bars, s.layers), energy: f.energy }));
      return { label: 'story_detect_sections', state: setStory(s, { sections, offsetSec, enabled: true }), result: sections };
    });
    return {
      result: { offsetSec: bus.state.story.offsetSec, sections: result.map(({ id, role, bars, energy }) => ({ id, role, bars, energy })) },
      summary: `Detected ${result.length} sections: ${outline(bus.state, result)}`,
      historyId,
    };
  },
});

export const storySetBible = defineTool({
  name: 'story_set_bible',
  description:
    'Set the story bible: title, theme (the world in a sentence) and motifs, each bound to a layer so the stem recurs as a character (e.g. vocals = the protagonist signal, bass = the city pulse). motifs replaces the list.',
  input: z.object({ title: z.string().max(80).optional(), theme: z.string().max(400).optional(), motifs: z.array(MotifSchema).max(8).optional() }).strict(),
  mutating: true,
  example: { title: 'Dead City', theme: 'A lone signal crossing a dead city', motifs: [{ layerId: 'layer_vocals', name: 'the signal' }, { layerId: 'layer_bass', name: 'the city pulse' }] },
  run({ bus }, patch) {
    const ex = exampleCall(storySetBible);
    if (patch.motifs) checkLayers(bus.state, patch.motifs.map((m) => m.layerId), ex);
    const keys = Object.keys(patch);
    if (!keys.length) throw new ToolError('nothing to change', patch, 'title, theme or motifs', ex);
    const { result, historyId } = bus.execute((s) => ({ label: `story_set_bible ${keys.join(',')}`, state: setStory(s, patch), result: { ...s.story, ...patch } }));
    return { result: { title: result.title, theme: result.theme, motifs: result.motifs }, summary: `Story bible: ${result.title || '(untitled)'}${result.motifs.length ? `, motifs ${result.motifs.map((m) => m.name).join(', ')}` : ''}`, historyId };
  },
});

export const storySetTiming = defineTool({
  name: 'story_set_timing',
  description: 'Turn Story Mode playback on or off (enabled), and set offsetSec: the song time of the first downbeat, so section boundaries land on the beat of an imported track.',
  input: z.object({ enabled: z.boolean().optional(), offsetSec: z.number().min(0).max(60).optional() }).strict(),
  mutating: true,
  example: { enabled: true, offsetSec: 0.12 },
  run({ bus }, patch) {
    const keys = Object.keys(patch);
    if (!keys.length) throw new ToolError('nothing to change', patch, 'enabled and/or offsetSec', exampleCall(storySetTiming));
    const { result, historyId } = bus.execute((s) => ({ label: `story_set_timing ${keys.join(',')}`, state: setStory(s, patch), result: { ...s.story, ...patch } }));
    return { result: { enabled: result.enabled, offsetSec: result.offsetSec }, summary: `Story ${result.enabled ? 'on' : 'off'}, first downbeat at ${result.offsetSec} s`, historyId };
  },
});

