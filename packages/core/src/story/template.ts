import type { ArcRole, Layer, PaletteKind, Section, SectionLayer, TransitionKind } from '../project/schema.js';
import { newSection, snapSections } from './sections.js';

type StemRole = 'drums' | 'bass' | 'vocals' | 'other';
const STEM_ORDER: readonly StemRole[] = ['drums', 'bass', 'vocals', 'other'];

/** The stem a layer stands for: from its id (layer_bass), else by position. */
export function stemRoleOf(layer: Pick<Layer, 'id'>, index: number): StemRole {
  return STEM_ORDER.find((r) => layer.id.includes(r)) ?? STEM_ORDER[index % 4]!;
}

interface RoleLook {
  readonly bars: number;
  readonly energy: number;
  readonly transition: TransitionKind;
  readonly palette: PaletteKind;
  /** Stems on screen in this section. */
  readonly stems: readonly StemRole[];
  readonly note: string;
}

/** The classic techno arc: stems enter one by one, all play on the drop, the breakdown strips back. */
export const ROLE_LOOK: Record<ArcRole, RoleLook> = {
  intro: { bars: 16, energy: 0.3, transition: 'cut', palette: 'full', stems: ['drums', 'bass'], note: 'Exposition: the pulse alone. Set the world.' },
  build: { bars: 16, energy: 0.6, transition: 'morph', palette: 'full', stems: ['drums', 'bass', 'vocals'], note: 'Rising action: the protagonist appears, tension climbs.' },
  drop: { bars: 32, energy: 0.95, transition: 'flash', palette: 'full', stems: ['drums', 'bass', 'vocals', 'other'], note: 'Climax: everything at once.' },
  breakdown: { bars: 16, energy: 0.25, transition: 'morph', palette: 'full', stems: ['vocals', 'other'], note: 'Reflection: the beat drops out, the motif is alone.' },
  drop2: { bars: 32, energy: 1, transition: 'flash', palette: 'rotate', stems: ['drums', 'bass', 'vocals', 'other'], note: 'Transformed climax: the same motifs, changed.' },
  outro: { bars: 16, energy: 0.2, transition: 'morph', palette: 'full', stems: ['vocals'], note: 'Resolution: the signal fades out.' },
};

/** Layer states for a role: which stems are on screen. */
export function roleLayers(layers: readonly Layer[], role: ArcRole): Record<string, SectionLayer> {
  const on = ROLE_LOOK[role].stems;
  return Object.fromEntries(layers.map((l, i) => [l.id, { visible: on.includes(stemRoleOf(l, i)) }]));
}

/** A section with the role's default card. */
export function roleSection(id: string, role: ArcRole, bars: number, layers: readonly Layer[], label = ''): Section {
  const look = ROLE_LOOK[role];
  return { ...newSection(id, role, bars, label), energy: look.energy, transition: look.transition, palette: look.palette, note: `${look.note}`, layers: roleLayers(layers, role) };
}

const CLASSIC: readonly ArcRole[] = ['intro', 'build', 'drop', 'breakdown', 'drop2', 'outro'];

/** The classic arc for these layers, 128 bars by default, stretched (on the 8-bar grid) to totalBars. */
export function storyTemplate(layers: readonly Layer[], totalBars?: number): Section[] {
  const base = CLASSIC.map((role, i) => roleSection(`sec_${i + 1}`, role, ROLE_LOOK[role].bars, layers));
  if (!totalBars) return base;
  const scale = totalBars / 128;
  const scaled = snapSections(base.map((s) => ({ ...s, bars: s.bars * scale })), 8);
  // Land exactly on the requested length: the outro absorbs the remainder.
  const sum = scaled.reduce((a, s) => a + s.bars, 0);
  const last = scaled[scaled.length - 1]!;
  last.bars = Math.max(1, last.bars + Math.round(totalBars) - sum);
  return scaled;
}

