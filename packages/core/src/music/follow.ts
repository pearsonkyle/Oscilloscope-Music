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

/**
 * Which layer draws each band of an imported track (index into `layers`, -1 with no layers).
 * Every band has exactly one owner, so everything you hear is drawn by some layer: a band
 * whose role has no layer goes to the layer on the nearest band below it (else above). When
 * two layers claim one band, the first keeps it.
 */
export function trackBandOwners(layers: readonly { readonly id: string }[]): Int8Array {
  const owners = new Int8Array(4).fill(-1);
  layers.forEach((l, i) => {
    const b = bandForLayer(l.id, i);
    if (owners[b] === -1) owners[b] = i;
  });
  const claimed = Int8Array.from(owners);
  for (let b = 0; b < 4; b++) {
    if (claimed[b] !== -1) continue;
    for (let d = 1; d < 4 && owners[b] === -1; d++) {
      if (b - d >= 0 && claimed[b - d] !== -1) owners[b] = claimed[b - d]!;
      else if (b + d < 4 && claimed[b + d] !== -1) owners[b] = claimed[b + d]!;
    }
  }
  return owners;
}
