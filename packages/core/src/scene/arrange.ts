import type { Layer, Picture } from '../project/schema.js';

/** Ready-made scene layouts. Only position and size change; size is also volume (ADR 0016). */
export const SCENE_LAYOUTS = ['frame', 'grid', 'row', 'centre'] as const;
export type SceneLayout = (typeof SCENE_LAYOUTS)[number];

const ROLE_ORDER = ['drums', 'bass', 'vocals', 'other', 'fx'];
const roleRank = (l: Layer, i: number): number => {
  const r = ROLE_ORDER.findIndex((role) => l.id.includes(role));
  return r < 0 ? ROLE_ORDER.length + i : r;
};

/** Size that keeps a shape centred at (x, y) on screen. */
const fit = (x: number, y: number, want: number): number => Math.max(0.02, Math.min(want, 1 - Math.abs(x), 1 - Math.abs(y)));

function place(layout: SceneLayout, slot: number, count: number, scale: number): Pick<Picture, 'x' | 'y' | 'scale'> {
  switch (layout) {
    case 'centre':
      return { x: 0, y: 0, scale };
    case 'row': {
      const x = count === 1 ? 0 : -0.66 + (1.32 * slot) / (count - 1);
      const r = Math.min(0.9 / Math.max(1, count), 0.45);
      return { x, y: 0, scale: fit(x, 0, r) };
    }
    case 'grid': {
      const x = slot % 2 === 0 ? -0.5 : 0.5;
      const y = slot < 2 ? 0.5 : -0.5;
      return { x, y, scale: fit(x, y, 0.45) };
    }
    case 'frame': {
      // The kick rings the scene, the bass is the centre subject, the rest sit above and below.
      const slots = [
        { x: 0, y: 0, scale: 0.97 },
        { x: 0, y: 0, scale: 0.5 },
        { x: 0, y: 0.62, scale: 0.26 },
        { x: 0, y: -0.62, scale: 0.26 },
        { x: -0.62, y: 0, scale: 0.26 },
        { x: 0.62, y: 0, scale: 0.26 },
      ];
      return slots[slot] ?? { x: 0, y: 0, scale: 0.2 };
    }
  }
}

/** The layers placed in a layout (by role: drums, bass, vocals, other; then in order). */
export function arrangeLayers(layers: readonly Layer[], layout: SceneLayout): Layer[] {
  const order = layers.map((l, i) => ({ l, i, rank: roleRank(l, i) })).sort((a, b) => a.rank - b.rank || a.i - b.i);
  const slotOf = new Map(order.map((o, slot) => [o.l.id, slot]));
  return layers.map((l) => ({ ...l, picture: { ...l.picture, ...place(layout, slotOf.get(l.id)!, layers.length, l.picture.scale) } }));
}
