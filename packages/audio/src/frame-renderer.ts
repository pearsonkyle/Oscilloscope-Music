import { barAngle, frameSampleRange, tableForShape, trackBandOwners, type Layer } from '@phosphor/core';
import { createTrackBands, renderTrackBands, type TrackBandParams, type TrackBands } from './bands.js';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, type SeqVoice, type SeqVoiceOut } from './synth.js';
import { mixSample } from './mix.js';
import { createScopeMux, muxScope, type ScopeMux } from './scope-mux.js';

export interface FrameRendererOptions {
  readonly sampleRate: number;
  readonly fps: number;
  /** Tempo for sequenced layers. Default 128. */
  readonly bpm?: number;
  /** Master gain before the soft clipper. Default 0.5 (XY audio is loud). */
  readonly gain?: number;
  readonly follow?: FollowTrack;
  /**
   * Scope-true: the soundtrack is the one X/Y signal that draws every layer in turn, and each
   * layer's picture only has the samples where it held the beam (NaN = pen up elsewhere).
   * Ignored while following an imported track (the track is the soundtrack then).
   */
  readonly scope?: boolean;
  /** Linear level of the scope signal. Default 1 (full scale). */
  readonly scopeGain?: number;
  /** How often wavetables are recomputed while spinning. Default 30 Hz, as live. */
  readonly retableHz?: number;
  /**
   * Story Mode: the layers as they look at a song time (sections, palette, transitions).
   * Read at every retable point, so the picture and the sound change together. Must return
   * the same number of layers, in the same order, as the constructor got.
   */
  readonly layersAt?: (seconds: number) => readonly Layer[];
}

/**
 * An imported track. Each layer plots its band(s) of the track (X = left, Y = right) and its
 * size is that band's volume, so the soundtrack is the sum of the traces (ADR 0016).
 */
export interface FollowTrack {
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** Track sample that plays at video time 0. */
  readonly startSample: number;
}

/** Seconds of track run through the band filters before the start, so they begin settled. */
const BAND_WARMUP_SEC = 0.25;

/** Band gains and places for the layers as drawn now. */
export function trackBandParams(layers: readonly Layer[]): TrackBandParams {
  return {
    owners: trackBandOwners(layers),
    gains: Float32Array.from(layers, (l) => (l.visible ? l.picture.scale * l.synth.level : 0)),
    x: Float32Array.from(layers, (l) => l.picture.x),
    y: Float32Array.from(layers, (l) => l.picture.y),
  };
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
  /** Scope-true only: the layer drawing each sample (-1 = beam at rest). */
  readonly owner: Int8Array | null;
  /** The layers as drawn at the end of this frame (the story's state; else the constructor's). */
  readonly layers: readonly Layer[];
}

/**
 * Deterministic, frame-locked render of every layer for video export: the same DSP and
 * wavetables as the live view, stepped exactly one video frame of samples at a time,
 * so the picture and the soundtrack match sample for sample.
 */
export class FrameRenderer {
  private readonly voices: SeqVoice[];
  private readonly bufs: Required<SeqVoiceOut>[];
  private readonly owner: Int8Array;
  private readonly mux: ScopeMux = createScopeMux();
  private readonly scope: boolean;
  private readonly xyz: Float32Array[];
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly gain: number;
  private readonly retableEvery: number;
  private nextRetable = 0;
  private current: readonly Layer[];
  private readonly bands: TrackBands | null = null;
  private bandParams: TrackBandParams;

  constructor(
    private readonly layers: readonly Layer[],
    private readonly opts: FrameRendererOptions,
  ) {
    this.current = layers;
    if (!(opts.fps > 0) || !(opts.sampleRate > 0)) throw new RangeError('fps and sampleRate must be positive');
    const cap = Math.ceil(opts.sampleRate / opts.fps) + 1;
    this.voices = layers.map((_, i) => createSeqVoice(opts.sampleRate, 0x9e3779b9 ^ (i + 1)));
    this.bufs = layers.map(() => ({ l: new Float32Array(cap), r: new Float32Array(cap), vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap), flag: new Uint8Array(cap) }));
    this.owner = new Int8Array(cap);
    this.scope = opts.scope === true && !opts.follow;
    this.xyz = layers.map(() => new Float32Array(cap * 3));
    this.left = new Float32Array(cap);
    this.right = new Float32Array(cap);
    this.gain = opts.gain ?? 0.5;
    this.retableEvery = Math.max(1, Math.round(opts.sampleRate / (opts.retableHz ?? 30)));
    this.bandParams = trackBandParams(layers);
    const follow = opts.follow;
    if (follow) {
      this.bands = createTrackBands(opts.sampleRate, layers.length);
      const warm = Math.min(follow.startSample, Math.round(BAND_WARMUP_SEC * opts.sampleRate));
      const scratch = { l: new Float32Array(warm), r: new Float32Array(warm), layers: layers.map(() => ({ vx: new Float32Array(warm), vy: new Float32Array(warm) })) };
      renderTrackBands(this.bands, this.bandParams, follow.left, follow.right, follow.startSample - warm, warm, scratch, 0);
    }
  }

  private retable(sampleIndex: number): void {
    const sec = sampleIndex / this.opts.sampleRate;
    const bar = barAngle(sec, this.opts.bpm ?? 128);
    if (this.opts.layersAt) {
      const next = this.opts.layersAt(sec);
      if (next.length !== this.layers.length) throw new RangeError(`layersAt returned ${next.length} layers, expected ${this.layers.length}`);
      this.current = next;
    }
    if (this.bands) this.bandParams = trackBandParams(this.current);
    this.current.forEach((layer, i) => {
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
    let active = this.current.map((l) => l.visible);
    const bpm = this.opts.bpm ?? 128;
    const follow = this.opts.follow;
    // Retable on a fixed sample grid, splitting the frame at each retable point.
    let pos = 0;
    while (pos < n) {
      if (start + pos >= this.nextRetable) {
        this.retable(start + pos);
        this.nextRetable = start + pos + this.retableEvery;
        active = this.current.map((l) => l.visible);
      }
      const chunk = Math.min(n - pos, this.nextRetable - (start + pos));
      const t = { bpm, sample: start + pos, playing: true };
      if (follow && this.bands) {
        // The track's bands are the layers' signals; the voices are not played.
        const out = { l: this.bufs[0]!.l, r: this.bufs[0]!.r, layers: this.bufs };
        renderTrackBands(this.bands, this.bandParams, follow.left, follow.right, follow.startSample + start + pos, chunk, out, 0);
      } else {
        this.current.forEach((layer, li) => {
          const params = { seq: layer.seq ?? null, synth: layer.synth, baseFreq: layer.freqHz, gain: layer.visible ? 1 : 0, picture: layer.picture };
          renderSeqVoice(this.voices[li]!, params, t, this.bufs[li]!, 0, chunk);
        });
      }
      if (this.scope) muxScope(this.mux, this.bufs, active, chunk, this.left, this.right, this.owner, pos);
      this.layers.forEach((_, li) => {
        const b = this.bufs[li]!;
        const out = this.xyz[li]!;
        for (let k = 0; k < chunk; k++) {
          const o = (pos + k) * 3;
          const mine = !this.scope || this.owner[pos + k] === li;
          out[o] = mine ? b.vx[k]! : Number.NaN;
          out[o + 1] = mine ? b.vy[k]! : Number.NaN;
          out[o + 2] = b.vz[k]!;
          if (!this.scope && !follow) {
            this.left[pos + k]! += b.l[k]!;
            this.right[pos + k]! += b.r[k]!;
          }
        }
      });
      if (follow) {
        // The soundtrack is the sum of the band traces (bufs[0].l/r hold the band mix).
        const b = this.bufs[0]!;
        for (let k = 0; k < chunk; k++) {
          this.left[pos + k] = b.l[k]!;
          this.right[pos + k] = b.r[k]!;
        }
      }
      pos += chunk;
    }
    if (follow) {
      // Already the mix of the bands at their sizes.
    } else if (this.scope) {
      const g = this.opts.scopeGain ?? 1;
      if (g !== 1) {
        for (let k = 0; k < n; k++) {
          this.left[k]! *= g;
          this.right[k]! *= g;
        }
      }
    } else {
      for (let k = 0; k < n; k++) {
        this.left[k] = mixSample(this.left[k]!, this.gain);
        this.right[k] = mixSample(this.right[k]!, this.gain);
      }
    }
    return { frames: n, xyz: this.xyz, left: this.left, right: this.right, active, owner: this.scope ? this.owner : null, layers: this.current };
  }
}
