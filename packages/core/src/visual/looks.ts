import type { Layer, Picture, Shape } from '../project/schema.js';
import { CHARACTER_KEYS, type LayerCharacter } from './character.js';

/**
 * One entry of the hand-made look table: the sound it suits (profile), how much each trait
 * matters (weights) and the picture it gives. A look changes only how a layer is drawn (shape,
 * pulse, warp, spin, persistence); never where it sits, its size, its color or its sound.
 */
export interface Look {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly profile: LayerCharacter;
  readonly weights?: Partial<LayerCharacter>;
  readonly patch: { readonly shape: Shape; readonly picture: Partial<Omit<Picture, 'x' | 'y' | 'scale'>>; readonly persistence?: number };
}

const liss = (a: number, b: number): Shape => ({ kind: 'lissajous', a, b, phase: Math.PI / 2 });
const mesh = (primitive: 'cube' | 'icosphere' | 'mushroom' | 'torus' | 'pyramid' | 'star'): Shape => ({ kind: 'mesh', primitive, subdivisions: 0 });

const c = (register: number, punch: number, density: number, sustain: number, noise: number, motion: number): LayerCharacter => ({ register, punch, density, sustain, noise, motion });

/** The look table. Edit freely: matching is just nearest profile. */
export const LOOKS: readonly Look[] = [
  {
    id: 'pulse_ring',
    name: 'Pulse ring',
    description: 'A clean circle that kicks outward on every hit: frames the scene for the kick.',
    profile: c(0.05, 0.9, 0.25, 0.25, 0, 0),
    weights: { punch: 1.5 },
    patch: { shape: liss(1, 1), picture: { pulse: 0.3, warp: 0, spin: 0 }, persistence: 0.12 },
  },
  {
    id: 'heavy_cube',
    name: 'Heavy cube',
    description: 'A slow-turning cube for steady low bass.',
    profile: c(0.2, 0.4, 0.4, 0.5, 0, 0.1),
    patch: { shape: mesh('cube'), picture: { pulse: 0.4, warp: 0.1, spin: 0.125 } },
  },
  {
    id: 'rolling_torus',
    name: 'Rolling torus',
    description: 'A torus that rolls with busy, rolling bass lines.',
    profile: c(0.25, 0.3, 0.75, 0.3, 0, 0.2),
    patch: { shape: mesh('torus'), picture: { pulse: 0.35, warp: 0.1, spin: 0.25 } },
  },
  {
    id: 'acid_figure',
    name: 'Acid figure',
    description: 'A 1:2 figure bent by the filter: squelchy lines that slide.',
    profile: c(0.3, 0.35, 0.7, 0.3, 0, 0.85),
    weights: { motion: 1.5 },
    patch: { shape: liss(1, 2), picture: { pulse: 0.4, warp: 0.8, spin: 0.25 } },
  },
  {
    id: 'melody_lissajous',
    name: 'Melody knot',
    description: 'A 3:2 Lissajous knot for leads and melodies.',
    profile: c(0.6, 0.2, 0.5, 0.5, 0, 0.7),
    patch: { shape: liss(3, 2), picture: { pulse: 0.4, warp: 0.2, spin: 0.125 } },
  },
  {
    id: 'star_hit',
    name: 'Star hit',
    description: 'A star that flashes on short, punchy stabs.',
    profile: c(0.5, 0.6, 0.2, 0.15, 0.15, 0.2),
    patch: { shape: mesh('star'), picture: { pulse: 0.55, warp: 0.1, spin: -0.25 } },
  },
  {
    id: 'spiral_bloom',
    name: 'Spiral bloom',
    description: 'A twin spiral that breathes with long, high pads.',
    profile: c(0.7, 0.05, 0.3, 0.9, 0, 0.3),
    patch: { shape: { kind: 'spiral', turns: 6, arms: 2, lobes: 0, depth: 0 }, picture: { pulse: 0.2, warp: 0, spin: 0.25 } },
  },
  {
    id: 'icosphere_pad',
    name: 'Glass sphere',
    description: 'A slow icosphere with a long trail for drones and held chords.',
    profile: c(0.5, 0, 0.1, 1, 0, 0.1),
    patch: { shape: mesh('icosphere'), picture: { pulse: 0.1, warp: 0.1, spin: 0.06 }, persistence: 0.6 },
  },
  {
    id: 'hat_fuzz',
    name: 'Hat fuzz',
    description: 'A fast 5:4 figure fuzzed by the noise: hats and shakers.',
    profile: c(0.85, 0.3, 0.5, 0.05, 0.8, 0),
    weights: { noise: 1.5 },
    patch: { shape: liss(5, 4), picture: { pulse: 0.5, warp: 0.7, spin: 0.5 }, persistence: 0.1 },
  },
];

export const lookById = (id: string): Look | undefined => LOOKS.find((l) => l.id === id);

export interface LookMatch {
  readonly look: Look;
  /** 1 = the sound matches the look's profile exactly. */
  readonly score: number;
  readonly reason: string;
}

/** Short words for a character: "low, punchy, sparse". */
export function describeCharacter(ch: LayerCharacter): string {
  const words: string[] = [];
  words.push(ch.register < 0.25 ? 'low' : ch.register > 0.7 ? 'high' : 'mid');
  if (ch.punch > 0.6) words.push('punchy');
  if (ch.noise > 0.4) words.push('noisy');
  if (ch.sustain > 0.7) words.push('sustained');
  else if (ch.sustain < 0.15) words.push('short');
  if (ch.density > 0.6) words.push('busy');
  else if (ch.density < 0.3 && ch.sustain <= 0.7) words.push('sparse');
  if (ch.motion > 0.5) words.push('moving pitch');
  return words.join(', ');
}

/** The k looks nearest the character (weighted distance), best first; ties keep table order. */
export function matchLooks(ch: LayerCharacter, k = 3): LookMatch[] {
  const traits = describeCharacter(ch);
  return LOOKS.map((look, i) => {
    let num = 0;
    let den = 0;
    for (const key of CHARACTER_KEYS) {
      const w = look.weights?.[key] ?? 1;
      num += w * (ch[key] - look.profile[key]) ** 2;
      den += w;
    }
    const score = Math.round((1 - Math.sqrt(num / den)) * 1000) / 1000;
    return { look, score, i, reason: `${traits} → ${look.name.toLowerCase()}` };
  })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, Math.max(1, Math.min(LOOKS.length, Math.floor(k))))
    .map(({ look, score, reason }) => ({ look, score, reason }));
}

const typeForShape = (s: Shape): Layer['type'] => (s.kind === 'mesh' ? 'osci_mesh' : s.kind);

/** The layer drawn with a look. Position, size, color and sound are kept. */
export function applyLook(layer: Layer, look: Look): Layer {
  return {
    ...layer,
    type: typeForShape(look.patch.shape),
    shape: look.patch.shape,
    picture: { ...layer.picture, ...look.patch.picture },
    ...(look.patch.persistence !== undefined ? { persistence: look.patch.persistence } : {}),
  };
}
