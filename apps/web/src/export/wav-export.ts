import { composeStill, tableForShape, type Layer, type Project } from '@phosphor/core';
import { encodeWav, renderOffline, renderScopeSignal } from '@phosphor/audio';

/** Scope-correct stereo WAV (L = X, R = Y) of one layer: 48 kHz / 24-bit, no processing. */
export function layerToWav(layer: Layer, seconds = 10, sampleRate = 48000): Blob {
  const { table } = tableForShape(layer.shape, sampleRate, layer.freqHz, 0);
  const { left, right } = renderOffline({ table, freqHz: layer.freqHz, sampleRate, seconds });
  return new Blob([encodeWav({ channels: [left, right], sampleRate, format: 'pcm24' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
}

/** 2N-channel WAV (one XY pair per layer) + layers.json colour manifest. */
export function layersToMultichannel(layers: readonly Layer[], seconds = 10, sampleRate = 48000): { wav: Blob; manifest: string } {
  const channels: Float32Array[] = [];
  for (const layer of layers) {
    const { table } = tableForShape(layer.shape, sampleRate, layer.freqHz, 0);
    const { left, right } = renderOffline({ table, freqHz: layer.freqHz, sampleRate, seconds });
    channels.push(left, right);
  }
  const manifest = JSON.stringify(
    { version: '0.1.0', sampleRate, layers: layers.map((l, i) => ({ id: l.id, name: l.name, color: l.color, channels: [2 * i, 2 * i + 1], zChannel: null })) },
    null,
    2,
  );
  return { wav: new Blob([encodeWav({ channels, sampleRate, format: 'float32' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), manifest };
}

const MAX_LAYERS = 4;

/**
 * The scope-true song as a stereo WAV (L = X, R = Y, 48 kHz / 24-bit, full scale, no
 * processing): play it into an oscilloscope in XY mode and it draws the scene.
 */
export function scopeWav(project: Project, seconds: number, sampleRate = 48000): Blob {
  const sig = renderScopeSignal(project.layers.slice(0, MAX_LAYERS), { sampleRate, bpm: project.bpm, seconds: Math.min(600, Math.max(1, seconds)) });
  return new Blob([encodeWav({ channels: [sig.x, sig.y], sampleRate, format: 'pcm24' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
}

/**
 * A PNG still of the scope signal at a song time (default: the downbeat of bar 2, when every
 * part hits): the picture and the waveforms that draw it.
 */
export function scopeStillPng(project: Project, atSec: number = 240 / project.bpm, size = 768): Blob {
  const layers = project.layers.slice(0, MAX_LAYERS);
  const sig = renderScopeSignal(layers, { sampleRate: 48000, bpm: project.bpm, seconds: 0.1, startSec: Math.max(0, atSec) });
  const still = composeStill(sig, { size, colors: layers.map((l) => l.color) });
  return new Blob([still.png as Uint8Array<ArrayBuffer>], { type: 'image/png' });
}

/** A safe file name stem from a project name. */
export const fileStem = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'phosphor';

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
