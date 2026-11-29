import { STEM_GLYPHS } from '@phosphor/core';

/** Glyph for a layer/stem so meaning is never hue-only. */
export function glyphFor(id: string): string {
  for (const [k, g] of Object.entries(STEM_GLYPHS)) if (id.includes(k)) return g;
  return STEM_GLYPHS.fx;
}
