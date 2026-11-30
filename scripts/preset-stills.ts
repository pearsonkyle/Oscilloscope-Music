// Render a scope-true still of every preset (and a contact sheet of each layer alone) into a folder.
// Usage: pnpm exec tsx scripts/preset-stills.ts <out-dir> [seconds]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRESETS, applyPreset, composeStill, createProject } from '@phosphor/core';
import { renderScopeSignal } from '@phosphor/audio';

const out = process.argv[2] ?? 'stills';
const seconds = Number(process.argv[3] ?? 0.25);
mkdirSync(out, { recursive: true });
for (const p of PRESETS) {
  const layers = applyPreset(createProject(p.name), p).layers.slice(0, 4);
  const at = 240 / p.bpm;
  const sig = renderScopeSignal(layers, { sampleRate: 48000, bpm: p.bpm, seconds, startSec: at });
  const still = composeStill(sig, { size: 512, colors: layers.map((l) => l.color) });
  writeFileSync(join(out, `${p.id}.png`), still.png);
  console.log(p.id, JSON.stringify(still.metrics.layers?.map((m: { refreshHz?: number }) => m.refreshHz) ?? ''));
}
