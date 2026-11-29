/**
 * Writes self-generated (CC0) fixtures for manual checks:
 *  - cube-110hz-48k-24bit.wav : the S2 cube as stereo XY (load into any XY scope emulator)
 *  - demo-multichannel.wav + layers.json : the 4 demo layers as 8 channels (32f)
 *  - techno-4min-44k.wav : a synthetic 4-minute 44.1 kHz stereo techno track for S3 timing
 * Usage: pnpm fixtures [outDir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cube, defaultCamera, demoProject, meshToOsci, tableForShape } from '@phosphor/core';
import { encodeWav, renderOffline } from '@phosphor/audio';

const out = path.resolve(process.argv[2] ?? 'fixtures-local');
mkdirSync(out, { recursive: true });

const sr = 48000;
const cubeOsci = meshToOsci(cube(1.4), defaultCamera(), { sampleRate: sr, freqHz: 110 });
const cubeAudio = renderOffline({ table: cubeOsci.table, freqHz: 110, sampleRate: sr, seconds: 10 });
writeFileSync(path.join(out, 'cube-110hz-48k-24bit.wav'), encodeWav({ channels: [cubeAudio.left, cubeAudio.right], sampleRate: sr, format: 'pcm24' }));
console.log('cube', cubeOsci.stats);

const layers = demoProject().layers;
const chans: Float32Array[] = [];
for (const l of layers) {
  const { table } = tableForShape(l.shape, sr, l.freqHz, 0.4);
  const a = renderOffline({ table, freqHz: l.freqHz, sampleRate: sr, seconds: 10 });
  chans.push(a.left, a.right);
}
writeFileSync(path.join(out, 'demo-multichannel.wav'), encodeWav({ channels: chans, sampleRate: sr, format: 'float32' }));
writeFileSync(
  path.join(out, 'layers.json'),
  JSON.stringify({ version: '0.1.0', sampleRate: sr, layers: layers.map((l, i) => ({ id: l.id, name: l.name, color: l.color, channels: [2 * i, 2 * i + 1], zChannel: null })) }, null, 2),
);

// Synthetic 128 BPM techno: kick, offbeat hat, acid-ish bass, pad. Deterministic.
const tsr = 44100;
const secs = 240;
const n = tsr * secs;
const L = new Float32Array(n);
const R = new Float32Array(n);
const beat = (60 / 128) * tsr;
let seed = 1;
const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const bassNotes = [36, 36, 48, 36, 39, 36, 43, 41];
let bassPhase = 0;
let lp = 0;
for (let i = 0; i < n; i++) {
  const t = i / tsr;
  const bi = i % beat;
  const kickEnv = Math.exp(-bi / (0.12 * tsr));
  const kick = Math.sin(2 * Math.PI * (50 + 120 * Math.exp(-bi / (0.03 * tsr))) * (bi / tsr)) * kickEnv;
  const hb = (i + beat / 2) % beat;
  const hat = rnd() * Math.exp(-hb / (0.015 * tsr)) * 0.25;
  const step = Math.floor(i / (beat / 4)) % 8;
  const f = 440 * 2 ** ((bassNotes[step]! - 69) / 12);
  bassPhase = (bassPhase + f / tsr) % 1;
  const saw = 2 * bassPhase - 1;
  const cutoff = 0.05 + 0.04 * Math.sin(2 * Math.PI * t / 8);
  lp += cutoff * (saw - lp);
  const pad = 0.08 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.18 * t) + Math.sin(2 * Math.PI * 329.63 * t)) * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / 16));
  const section = Math.floor(t / 30) % 4; // breakdowns drop the kick
  const k = section === 2 ? 0 : 0.8 * kick;
  L[i] = Math.tanh(k + 0.35 * lp + hat * 0.9 + pad * 1.1);
  R[i] = Math.tanh(k + 0.35 * lp + hat * 1.1 + pad * 0.9);
}
writeFileSync(path.join(out, 'techno-4min-44k.wav'), encodeWav({ channels: [L, R], sampleRate: tsr, format: 'pcm16' }));
console.log(`wrote fixtures to ${out}`);
