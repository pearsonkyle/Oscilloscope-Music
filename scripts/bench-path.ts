// Path-engine timing (S2). Usage: pnpm bench:path
import { cube, defaultCamera, extractEdges, icosphere, meshToOsci } from '@phosphor/core';

const cases = [
  ['cube', cube(1.4)],
  ['icosphere(2)', icosphere(2)],
  ['icosphere(3)', icosphere(3)],
  ['icosphere(4)', icosphere(4)],
] as const;
for (const [name, mesh] of cases) {
  const edges = extractEdges(mesh).edges.length;
  for (let i = 0; i < 3; i++) meshToOsci(mesh, defaultCamera(), { sampleRate: 48000, freqHz: 55 });
  const runs = 10;
  const t: number[] = [];
  let stats = null;
  for (let i = 0; i < runs; i++) {
    const r = meshToOsci(mesh, defaultCamera(), { sampleRate: 48000, freqHz: 55 });
    t.push(r.stats.ms);
    stats = r.stats;
  }
  t.sort((a, b) => a - b);
  console.log(`${name.padEnd(13)} edges=${String(edges).padStart(5)} jumps=${stats!.jumps} median=${t[runs >> 1]!.toFixed(2)} ms  max=${t.at(-1)!.toFixed(2)} ms`);
}
