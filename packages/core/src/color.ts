/** Design-system stem palette (docs/style.md). Never encode meaning in hue alone: pair with STEM_GLYPHS. */
export const STEM_COLORS = {
  drums: '#ffb020',
  bass: '#00d8ff',
  vocals: '#ff3ea5',
  other: '#b48cff',
  fx: '#f4f7f5',
} as const;

export const STEM_GLYPHS = { drums: '●', bass: '▲', vocals: '◆', other: '■', fx: '✦' } as const;

export type StemName = keyof typeof STEM_COLORS;

export const PHOSPHOR_GREEN = '#39ff88';

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#00ff00', blue: '#0000ff',
  yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', orange: '#ffa500', purple: '#800080',
  violet: '#ee82ee', pink: '#ffc0cb', amber: '#ffbf00', lime: '#00ff00', teal: '#008080',
  phosphor: PHOSPHOR_GREEN,
  ...STEM_COLORS,
};

export const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** Normalise a color name, #rgb or #rrggbb (any case) to lowercase #rrggbb; null if unknown. */
export function colorToHex(input: string): string | null {
  const s = input.trim().toLowerCase();
  if (HEX_COLOR.test(s)) return s;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  return NAMED[s] ?? null;
}

/** '#rrggbb' -> [r, g, b] in 0..1. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
