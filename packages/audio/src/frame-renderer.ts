import { barAngle, frameSampleRange, tableForShape, type Layer } from '@phosphor/core';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, type SeqVoice, type SeqVoiceOut } from './synth.js';
import { mixSample } from './mix.js';

export interface FrameRendererOptions {
  readonly sampleRate: number;
  readonly fps: number;
  /** Tempo for sequenced layers. Default 128. */
  readonly bpm?: number;
  /** Master gain before the soft clipper. Default 0.5 (XY audio is loud). */
  readonly gain?: number;
  readonly follow?: FollowTrack;
  /** How often wavetables are recomputed while spinning. Default 30 Hz, as live. */
  readonly retableHz?: number;
}

/** An imported track: it is the soundtrack, and its band levels drive each layer's size. */
export interface FollowTrack {
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** Track sample that plays at video time 0. */
  readonly startSample: number;
  /** Level (0..1) for each layer at a track time in seconds. */
  readonly levelsAt: (seconds: number) => readonly number[];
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
  private readonly voices: SeqVoice[];
  private readonly buf: SeqVoiceOut;
  private readonly xyz: Float32Array[];
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly gain: number;
  private readonly retableEvery: number;
  private nextRetable = 0;

  constructor(
    private readonly layers: readonly Layer[],
    private readonly opts: FrameRendererOptions,
  ) {
    if (!(opts.fps > 0) || !(opts.sampleRate > 0)) throw new RangeError('fps and sampleRate must be positive');
    const cap = Math.ceil(opts.sampleRate / opts.fps) + 1;
    this.voices = layers.map((_, i) => createSeqVoice(opts.sampleRate, 0x9e3779b9 ^ (i + 1)));
    this.buf = { l: new Float32Array(cap), r: new Float32Array(cap), vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap) };
    this.xyz = layers.map(() => new Float32Array(cap * 3));
    this.left = new Float32Array(cap);
    this.right = new Float32Array(cap);
    this.gain = opts.gain ?? 0.5;
    this.retableEvery = Math.max(1, Math.round(opts.sampleRate / (opts.retableHz ?? 30)));
  }

  private retable(sampleIndex: number): void {
    const bar = barAngle(sampleIndex / this.opts.sampleRate, this.opts.bpm ?? 128);
    this.layers.forEach((layer, i) => {
      const { table } = tableForShape(layer.shape, this.opts.sampleRate, layer.freqHz, bar * layer.picture.spin);
      setSeqVoiceTable(this.voices[i]!, table, sampleIndex === 0 ? 0 : 256);
    });
  }

  /** Render frame i. Frames must be rendered in order, starting at 0. */
  renderFrame(i: number): RenderedFrame {
    const [start, end] = frameSampleRange(i, this.opts.fps, this.opts.sampleRate);
    const n = end - start;
    this.left.fill(0, 0, n);
    this.right.fill(0, 0, n);
    const active = this.layers.map((l) => l.visible);
    const bpm = this.opts.bpm ?? 128;
    const follow = this.opts.follow;
    const levels = follow ? follow.levelsAt((follow.startSample + start) / this.opts.sampleRate) : null;
    // Retable on a fixed sample grid, splitting the frame at each retable point.
    let pos = 0;
    while (pos < n) {
      if (start + pos >= this.nextRetable) {
        this.retable(start + pos);
        this.nextRetable = start + pos + this.retableEvery;
      }
      const chunk = Math.min(n - pos, this.nextRetable - (start + pos));
      const b = this.buf;
      this.layers.forEach((layer, li) => {
        const params = { seq: layer.seq ?? null, synth: layer.synth, baseFreq: layer.freqHz, gain: layer.visible ? 1 : 0, picture: layer.picture, followLevel: levels ? (levels[li] ?? 0) : undefined };
        renderSeqVoice(this.voices[li]!, params, { bpm, sample: start + pos, playing: true }, b, 0, chunk);
        const out = this.xyz[li]!;
        for (let k = 0; k < chunk; k++) {
          const o = (pos + k) * 3;
          out[o] = b.vx[k]!;
          out[o + 1] = b.vy[k]!;
          out[o + 2] = b.vz[k]!;
          this.left[pos + k]! += b.l[k]!;
          this.right[pos + k]! += b.r[k]!;
        }
      });
      pos += chunk;
    }
    if (follow) {
      const o = follow.startSample + start;
      for (let k = 0; k < n; k++) {
        this.left[k] = follow.left[o + k] ?? 0;
        this.right[k] = follow.right[o + k] ?? 0;
      }
    } else {
      for (let k = 0; k < n; k++) {
        this.left[k] = mixSample(this.left[k]!, this.gain);
        this.right[k] = mixSample(this.right[k]!, this.gain);
      }
    }
    return { frames: n, xyz: this.xyz, left: this.left, right: this.right, active };
  }
}
