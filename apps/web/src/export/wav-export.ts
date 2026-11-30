import { composeStill, storyActive, storyLayersAt, type Layer, type Project } from '@phosphor/core';
import { encodeWav, renderLayerSignals, renderScopeSignal } from '@phosphor/audio';

const MAX_LAYERS = 4;

/** Story Mode for offline renders: the first MAX_LAYERS layers as the story shows them at a song time. */
export const storyLayersFn = (project: Project, startSec = 0): ((sec: number) => readonly Layer[]) | undefined =>
  storyActive(project.story) ? (sec) => storyLayersAt(project, sec + startSec).layers.slice(0, MAX_LAYERS) : undefined;

/** Index of a layer among the drawable ones, or undefined for "all layers". */
const soloIndex = (project: Project, layerId: string | null | undefined): number | undefined => {
  if (!layerId) return undefined;
  const i = project.layers.slice(0, MAX_LAYERS).findIndex((l) => l.id === layerId);
  if (i < 0) throw new RangeError(`layer ${layerId} cannot be exported (only the first ${MAX_LAYERS} layers are drawn)`);
  return i;
};

/**
 * One X/Y pair per layer (2N channels, 48 kHz float) plus a layers.json manifest: each pair is
 * exactly what that layer draws and plays, with its pattern, synth, size, place and the story.
 */
export function layersToMultichannel(project: Project, seconds: number, sampleRate = 48000): { wav: Blob; manifest: string } {
  const layers = project.layers.slice(0, MAX_LAYERS);
  const layersAt = storyLayersFn(project);
  const sig = renderLayerSignals(layers, { sampleRate, bpm: project.bpm, seconds: Math.min(600, Math.max(1, seconds)), ...(layersAt ? { layersAt } : {}) });
  const manifest = JSON.stringify(
    {
      version: '0.2.0',
      sampleRate,
      bpm: project.bpm,
      note: 'Each layer is an X/Y pair: X = its left channel, Y = its right. Silent stretches rest at the layer position.',
      layers: layers.map((l, i) => ({ id: l.id, name: l.name, color: l.color, channels: [2 * i, 2 * i + 1], position: [l.picture.x, l.picture.y], size: l.picture.scale, zChannel: null })),
    },
    null,
    2,
  );
  return { wav: new Blob([encodeWav({ channels: [...sig.channels], sampleRate, format: 'float32' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), manifest };
}

/**
 * The scope-true song as a stereo WAV (L = X, R = Y, 48 kHz / 24-bit, full scale, no
 * processing): play it into an oscilloscope in XY mode and it draws the scene. With a
 * layerId it holds that layer alone (its pattern, size and place), hidden or not.
 */
export function scopeWav(project: Project, seconds: number, layerId?: string | null, sampleRate = 48000): Blob {
  const solo = soloIndex(project, layerId);
  const layersAt = storyLayersFn(project);
  const sig = renderScopeSignal(project.layers.slice(0, MAX_LAYERS), { sampleRate, bpm: project.bpm, seconds: Math.min(600, Math.max(1, seconds)), ...(solo !== undefined ? { solo } : {}), ...(layersAt ? { layersAt } : {}) });
  return new Blob([encodeWav({ channels: [sig.x, sig.y], sampleRate, format: 'pcm24' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
}

/**
 * A PNG still of the scope signal at a song time (default: the downbeat of bar 2, when every
 * part hits): the picture and the waveforms that draw it. With a layerId, that layer alone.
 */
export function scopeStillPng(project: Project, layerId?: string | null, atSec: number = 240 / project.bpm, size = 768): Blob {
  const layers = project.layers.slice(0, MAX_LAYERS);
  const solo = soloIndex(project, layerId);
  const layersAt = storyLayersFn(project);
  const sig = renderScopeSignal(layers, { sampleRate: 48000, bpm: project.bpm, seconds: 0.1, startSec: Math.max(0, atSec), ...(solo !== undefined ? { solo } : {}), ...(layersAt ? { layersAt } : {}) });
  const shown = layersAt ? layersAt(Math.max(0, atSec)) : layers;
  const still = composeStill(sig, { size, colors: shown.map((l) => l.color) });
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
