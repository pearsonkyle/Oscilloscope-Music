const ROLE_BAND: readonly (readonly [string, number])[] = [
  ['drums', 0],
  ['bass', 1],
  ['vocals', 2],
  ['other', 3],
  ['fx', 3],
];

/**
 * Which analysis band (0 kick, 1 bass, 2 mid, 3 high) a layer follows when an imported
 * track drives the picture: by the stem role in its id, else by its position.
 */
export function bandForLayer(layerId: string, index: number): number {
  for (const [role, band] of ROLE_BAND) if (layerId.includes(role)) return band;
  return index % 4;
}
