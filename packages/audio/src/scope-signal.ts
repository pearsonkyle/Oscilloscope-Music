import type { Layer } from '@phosphor/core';
import { FrameRenderer } from './frame-renderer.js';

export interface ScopeSignal {
  /** Left = X, right = Y, full scale. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Which layer the beam was drawing on each sample (-1 = resting). */
  readonly owner: Int8Array;
  readonly sampleRate: number;
}

export interface ScopeSignalOptions {
  readonly sampleRate: number;
  readonly bpm: number;
  readonly seconds: number;
  /** Skip this many seconds first (the song still starts at 0). */
  readonly startSec?: number;
  /** Draw only this layer (by index), whether or not it is visible. Its sound and place are unchanged. */
  readonly solo?: number;
  /** Story Mode: the layers at a song time (see FrameRendererOptions.layersAt). */
  readonly layersAt?: (seconds: number) => readonly Layer[];
}

/** Render the scope-true signal of a scene offline: exactly what the video export draws. */
export function renderScopeSignal(layers: readonly Layer[], o: ScopeSignalOptions): ScopeSignal {
  const fps = 50;
  if (o.solo !== undefined) {
    if (!Number.isInteger(o.solo) || o.solo < 0 || o.solo >= layers.length) throw new RangeError(`solo must be a layer index 0..${layers.length - 1}, received ${o.solo}`);
    const only = o.solo;
    layers = layers.map((l, i) => ({ ...l, visible: i === only }));
    // A solo export holds its layer on screen whatever the story says.
    const at = o.layersAt;
    if (at) o = { ...o, layersAt: (sec) => at(sec).map((l, i) => ({ ...l, visible: i === only })) };
  }
  const layersAt = o.layersAt;
  const r = new FrameRenderer(layers, { sampleRate: o.sampleRate, fps, bpm: o.bpm, scope: true, scopeGain: 1, ...(layersAt ? { layersAt } : {}) });
  const skip = Math.max(0, Math.round((o.startSec ?? 0) * o.sampleRate));
  const total = Math.max(0, Math.round(o.seconds * o.sampleRate));
  const x = new Float32Array(total);
  const y = new Float32Array(total);
  const owner = new Int8Array(total).fill(-1);
  let abs = 0;
  for (let f = 0; abs < skip + total; f++) {
    const fr = r.renderFrame(f);
    for (let i = 0; i < fr.frames; i++, abs++) {
      const at = abs - skip;
      if (at < 0 || at >= total) continue;
      x[at] = fr.left[i]!;
      y[at] = fr.right[i]!;
      owner[at] = fr.owner![i]!;
    }
  }
  return { x, y, owner, sampleRate: o.sampleRate };
}
