import { PHOSPHOR_GREEN } from '../color.js';
import type { Layer, Picture, Project, Section } from '../project/schema.js';
import { barSeconds, sectionAt } from './sections.js';

/** Bars a morph takes to blend into a section. */
export const TRANSITION_BARS = 1;
/** A flash is one swell at the section start that dies away within this many beats. */
const FLASH_BEATS = 0.5;
const FLASH_GAIN = 0.9;

/** Beam brightness for a planned energy: 0.5 = as set, 0 = dim, 1 = bright. */
export const energyGain = (energy: number): number => 0.55 + 0.9 * energy;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpColor(a: string, b: string, t: number): string {
  if (a === b || t >= 1) return b;
  if (t <= 0) return a;
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const ch = (shift: number) => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, t));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

/** The layers as one section card sets them (no transition). */
function sectionLayers(base: readonly Layer[], section: Section): Layer[] {
  const gain = energyGain(section.energy);
  return base.map((l, i) => {
    const o = section.layers[l.id];
    const color = section.palette === 'mono' ? PHOSPHOR_GREEN : section.palette === 'rotate' && base.length > 1 ? base[(i + 1) % base.length]!.color : l.color;
    return {
      ...l,
      color,
      visible: o?.visible ?? l.visible,
      intensity: clamp((o?.intensity ?? l.intensity) * gain, 0, 2),
      picture: o?.picture ? { ...l.picture, ...o.picture } : l.picture,
    };
  });
}

const PICTURE_KEYS: readonly (keyof Picture)[] = ['x', 'y', 'scale', 'spin'];

/**
 * Blend two states of the same layer. A layer that appears or disappears grows from (or shrinks
 * to) nothing: size is volume, so its sound fades with its picture instead of popping on.
 */
function blendLayer(from: Layer, to: Layer, t: number): Layer {
  const picture = { ...to.picture };
  for (const k of PICTURE_KEYS) picture[k] = lerp(from.picture[k], to.picture[k], t);
  if (from.visible !== to.visible) picture.scale = to.visible ? to.picture.scale * t : from.picture.scale * (1 - t);
  const fromI = from.visible ? from.intensity : 0;
  const toI = to.visible ? to.intensity : 0;
  return { ...to, visible: from.visible || to.visible, intensity: lerp(fromI, toI, t), color: lerpColor(from.color, to.color, t), picture };
}

export interface StoryFrame {
  readonly layers: readonly Layer[];
  /** Index of the section playing, -1 without a story. */
  readonly section: number;
}

/**
 * The layers at a song time with the story applied: the section's layer states, palette and
 * energy, plus its entry transition. Pure; without an active story the base layers come back
 * as the same array. Only looks (visibility, brightness, color, picture) change, never the
 * sound's notes, so the scope signal and the picture stay one signal.
 */
export function storyLayersAt(project: { readonly layers: readonly Layer[]; readonly bpm: number; readonly story: Project['story'] }, seconds: number): StoryFrame {
  const at = sectionAt(project.story, project.bpm, seconds);
  if (!at) return { layers: project.layers, section: -1 };
  const target = sectionLayers(project.layers, at.section);
  const prev = at.index > 0 ? project.story.sections[at.index - 1] : undefined;
  const { transition } = at.section;
  if (transition === 'morph' && prev && at.barInSection < TRANSITION_BARS) {
    const from = sectionLayers(project.layers, prev);
    const t = at.barInSection / TRANSITION_BARS;
    return { layers: target.map((l, i) => blendLayer(from[i]!, l, t)), section: at.index };
  }
  if (transition === 'flash' && at.index > 0) {
    const beats = (at.barInSection * barSeconds(project.bpm) * project.bpm) / 60;
    if (beats < FLASH_BEATS * 4) {
      const swell = 1 + FLASH_GAIN * Math.exp((-beats / FLASH_BEATS) * 3);
      return { layers: target.map((l) => ({ ...l, intensity: clamp(l.intensity * swell, 0, 2) })), section: at.index };
    }
  }
  return { layers: target, section: at.index };
}
