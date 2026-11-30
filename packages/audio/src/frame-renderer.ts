import { frameSampleRange, tableForShape, type Layer } from '@phosphor/core';
import { createVoice, renderVoice, setVoiceTable, type Voice } from './osci-dsp.js';

export interface FrameRendererOptions {
  readonly sampleRate: number;
  readonly fps: number;
  /** Mix gain after averaging the visible layers. Default 0.5 (XY audio is loud). */
  readonly gain?: number;
  /** Rotation speed of mesh layers, radians per second (the live view uses 0.6). */
  readonly spin?: number;
  /** How often wavetables are recomputed while spinning. Default 30 Hz, as live. */
  readonly retableHz?: number;
}

export interface RenderedFrame {
  /** Samples in this frame. */
  readonly frames: number;
  /** Per-layer interleaved X, Y, Z for the beam renderer (valid up to frames * 3). */
  readonly xyz: readonly Float32Array[];
  /** Stereo mix of the visible layers (valid up to frames). */
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly active: readonly boolean[];
}

/**
 * Deterministic, frame-locked render of every layer for video export: the same DSP and
 * wavetables as the live view, stepped exactly one video frame of samples at a time,
 * so the picture and the soundtrack match sample for sample.
 */
export class FrameRenderer {
  private readonly voices: Voice[];
  private readonly l: Float32Array;
  private readonly r: Float32Array;
  private readonly z: Float32Array;
  private readonly xyz: Float32Array[];
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly gain: number;
  private readonly spin: number;
  private readonly retableEvery: number;
  private nextRetable = 0;

  constructor(
    private readonly layers: readonly Layer[],
    private readonly opts: FrameRendererOptions,
  ) {
    if (!(opts.fps > 0) || !(opts.sampleRate > 0)) throw new RangeError('fps and sampleRate must be positive');
    const cap = Math.ceil(opts.sampleRate / opts.fps) + 1;
    this.voices = layers.map((l) => {
      const v = createVoice(opts.sampleRate);
      v.freqHz = l.freqHz;
      return v;
    });
    this.l = new Float32Array(cap);
    this.r = new Float32Array(cap);
    this.z = new Float32Array(cap);
    this.xyz = layers.map(() => new Float32Array(cap * 3));
    this.left = new Float32Array(cap);
    this.right = new Float32Array(cap);
    this.gain = opts.gain ?? 0.5;
    this.spin = opts.spin ?? 0.6;
    this.retableEvery = Math.max(1, Math.round(opts.sampleRate / (opts.retableHz ?? 30)));
  }

  private retable(sampleIndex: number): void {
    const angle = (sampleIndex / this.opts.sampleRate) * this.spin;
    this.layers.forEach((layer, i) => {
      const { table } = tableForShape(layer.shape, this.opts.sampleRate, layer.freqHz, angle);
      setVoiceTable(this.voices[i]!, table, sampleIndex === 0 ? 0 : 256);
    });
  }

  /** Render frame i. Frames must be rendered in order, starting at 0. */
  renderFrame(i: number): RenderedFrame {
    const [start, end] = frameSampleRange(i, this.opts.fps, this.opts.sampleRate);
    const n = end - start;
    this.left.fill(0, 0, n);
    this.right.fill(0, 0, n);
    const active = this.layers.map((l) => l.visible);
    const count = active.filter(Boolean).length;
    const g = count > 0 ? this.gain / count : 0;
    // Retable on a fixed sample grid, splitting the frame at each retable point.
    let pos = 0;
    while (pos < n) {
      if (start + pos >= this.nextRetable) {
        this.retable(start + pos);
        this.nextRetable = start + pos + this.retableEvery;
      }
      const chunk = Math.min(n - pos, this.nextRetable - (start + pos));
      this.layers.forEach((layer, li) => {
        renderVoice(this.voices[li]!, this.l, this.r, this.z, 0, chunk);
        const out = this.xyz[li]!;
        for (let k = 0; k < chunk; k++) {
          const o = (pos + k) * 3;
          out[o] = this.l[k]!;
          out[o + 1] = this.r[k]!;
          out[o + 2] = this.z[k]!;
        }
        if (layer.visible)
          for (let k = 0; k < chunk; k++) {
            this.left[pos + k]! += this.l[k]! * g;
            this.right[pos + k]! += this.r[k]! * g;
          }
      });
      pos += chunk;
    }
    return { frames: n, xyz: this.xyz, left: this.left, right: this.right, active };
  }
}
