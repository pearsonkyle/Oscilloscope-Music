/** Social video formats. Sizes are set by the short side and kept even for H.264. */
export const VIDEO_FORMATS = {
  portrait_9x16: { label: 'Portrait 9:16', hint: 'Reels, TikTok, Shorts', aspect: [9, 16] },
  feed_4x5: { label: 'Feed 4:5', hint: 'Instagram / Facebook feed', aspect: [4, 5] },
  square_1x1: { label: 'Square 1:1', hint: 'Feeds, Bandcamp, Spotify Canvas', aspect: [1, 1] },
  landscape_16x9: { label: 'Landscape 16:9', hint: 'YouTube, X, desktop', aspect: [16, 9] },
} as const;

export type VideoFormatId = keyof typeof VIDEO_FORMATS;
export const VIDEO_FORMAT_IDS = Object.keys(VIDEO_FORMATS) as [VideoFormatId, ...VideoFormatId[]];

export interface Size {
  readonly width: number;
  readonly height: number;
}

const even = (v: number): number => 2 * Math.round(v / 2);

export function formatSize(id: VideoFormatId, shortSide: number): Size {
  const [aw, ah] = VIDEO_FORMATS[id].aspect;
  const short = even(shortSide);
  return aw <= ah ? { width: short, height: even((short * ah) / aw) } : { width: even((short * aw) / ah), height: short };
}
