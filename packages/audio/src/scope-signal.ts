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
}

/** Render the scope-true signal of a scene offline: exactly what the video export draws. */
export function renderScopeSignal(layers: readonly Layer[], o: ScopeSignalOptions): ScopeSignal {
  const fps = 50;
  const r = new FrameRenderer(layers, { sampleRate: o.sampleRate, fps, bpm: o.bpm, scope: true, scopeGain: 1 });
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
