import type { Layer } from '@phosphor/core';
import { FrameRenderer } from './frame-renderer.js';

export interface LayerSignalOptions {
  readonly sampleRate: number;
  readonly bpm: number;
  readonly seconds: number;
  /** Story Mode: the layers at a song time (see FrameRendererOptions.layersAt). */
  readonly layersAt?: (seconds: number) => readonly Layer[];
}

export interface LayerSignals {
  /** 2 per layer: X (= its left channel) then Y (= its right), position included. */
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
}

/**
 * Every layer's own trace as an X/Y pair, offline: exactly what each colored layer draws and
 * plays (ADR 0016), for a multichannel WAV. A silent layer rests at its place.
 */
export function renderLayerSignals(layers: readonly Layer[], o: LayerSignalOptions): LayerSignals {
  const total = Math.max(0, Math.round(o.seconds * o.sampleRate));
  const channels = layers.flatMap(() => [new Float32Array(total), new Float32Array(total)]);
  const r = new FrameRenderer(layers, { sampleRate: o.sampleRate, fps: 50, bpm: o.bpm, ...(o.layersAt ? { layersAt: o.layersAt } : {}) });
  let at = 0;
  for (let f = 0; at < total; f++) {
    const fr = r.renderFrame(f);
    const n = Math.min(fr.frames, total - at);
    fr.xyz.forEach((xyz, li) => {
      const pic = fr.layers[li]!.picture;
      const cx = channels[2 * li]!;
      const cy = channels[2 * li + 1]!;
      for (let i = 0; i < n; i++) {
        const x = xyz[i * 3]!;
        const y = xyz[i * 3 + 1]!;
        cx[at + i] = Number.isNaN(x) ? pic.x : x;
        cy[at + i] = Number.isNaN(y) ? pic.y : y;
      }
    });
    at += n;
  }
  return { channels, sampleRate: o.sampleRate };
}
