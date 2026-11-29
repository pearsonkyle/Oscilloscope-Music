import { tableForShape, type Layer } from '@phosphor/core';
import { createVoice, renderVoice, setVoiceTable, ringReadLatest, RING_FRAME, type Voice } from '@phosphor/audio';
import type { OsciPlayer } from '../audio/player';

/** Supplies each layer's newest XYZ frames to the renderer once per animation frame. */
export interface SampleSource {
  read(layer: number, out: Float32Array): number;
}

const MAX_FRAMES_PER_READ = 4096;
export const frameScratch = (): Float32Array => new Float32Array(MAX_FRAMES_PER_READ * RING_FRAME);

/** Live audio: read what the worklet just played. */
export const ringSource = (player: OsciPlayer): SampleSource => ({
  read: (layer, out) => {
    const ring = player.rings[layer];
    return ring ? ringReadLatest(ring, out, MAX_FRAMES_PER_READ) : 0;
  },
});

/**
 * Silent preview (before the user starts audio, or headless benchmarks): the same DSP
 * as the worklet, run on the main thread for exactly dt seconds of samples per frame.
 */
export class LocalSource implements SampleSource {
  private readonly voices: Voice[];
  private readonly l = new Float32Array(MAX_FRAMES_PER_READ);
  private readonly r = new Float32Array(MAX_FRAMES_PER_READ);
  private readonly z = new Float32Array(MAX_FRAMES_PER_READ);
  private dt = 1 / 60;

  constructor(
    layerCount: number,
    readonly sampleRate = 48000,
  ) {
    this.voices = Array.from({ length: layerCount }, () => createVoice(sampleRate));
  }

  setFrameTime(dtSec: number): void {
    this.dt = Math.min(0.1, Math.max(0, dtSec));
  }

  updateLayers(layers: readonly Layer[], angle: number): void {
    layers.slice(0, this.voices.length).forEach((layer, i) => {
      const v = this.voices[i]!;
      v.freqHz = layer.freqHz;
      setVoiceTable(v, tableForShape(layer.shape, this.sampleRate, layer.freqHz, angle).table, 256);
    });
  }

  read(layer: number, out: Float32Array): number {
    const v = this.voices[layer];
    if (!v?.table) return 0;
    const n = Math.min(MAX_FRAMES_PER_READ, Math.round(this.dt * this.sampleRate));
    renderVoice(v, this.l, this.r, this.z, 0, n);
    for (let i = 0; i < n; i++) {
      out[i * 3] = this.l[i]!;
      out[i * 3 + 1] = this.r[i]!;
      out[i * 3 + 2] = this.z[i]!;
    }
    return n;
  }
}
