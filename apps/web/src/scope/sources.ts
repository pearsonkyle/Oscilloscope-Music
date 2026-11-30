import { tableForShape, type Layer } from '@phosphor/core';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, ringReadLatest, RING_FRAME, type SeqVoice, type SeqVoiceOut } from '@phosphor/audio';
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
  private readonly voices: SeqVoice[];
  private readonly buf: SeqVoiceOut = {
    l: new Float32Array(MAX_FRAMES_PER_READ),
    r: new Float32Array(MAX_FRAMES_PER_READ),
    vx: new Float32Array(MAX_FRAMES_PER_READ),
    vy: new Float32Array(MAX_FRAMES_PER_READ),
    vz: new Float32Array(MAX_FRAMES_PER_READ),
  };
  private layers: readonly Layer[] = [];
  private bpm = 128;
  /** Sample clock of the silent preview, so sequenced layers pulse even before audio starts. */
  private sample = 0;
  private advanced = false;
  private follow: readonly number[] | null = null;
  private dt = 1 / 60;

  constructor(
    layerCount: number,
    readonly sampleRate = 48000,
  ) {
    this.voices = Array.from({ length: layerCount }, (_, i) => createSeqVoice(sampleRate, 0x9e3779b9 ^ (i + 1)));
  }

  /** Start a new animation frame of dt seconds (all layers read the same span). */
  setFrameTime(dtSec: number): void {
    if (this.advanced) this.sample += this.frames();
    this.advanced = false;
    this.dt = Math.min(0.1, Math.max(0, dtSec));
  }

  /** Levels (0..1 per layer) from an imported track, or null to play the layers' own patterns. */
  setFollow(levels: readonly number[] | null): void {
    this.follow = levels;
  }

  setBpm(bpm: number): void {
    this.bpm = bpm;
  }

  private frames(): number {
    return Math.min(MAX_FRAMES_PER_READ, Math.round(this.dt * this.sampleRate));
  }

  updateLayers(layers: readonly Layer[], angle: number): void {
    this.layers = layers;
    layers.slice(0, this.voices.length).forEach((layer, i) => {
      setSeqVoiceTable(this.voices[i]!, tableForShape(layer.shape, this.sampleRate, layer.freqHz, angle * layer.picture.spin).table, 256);
    });
  }

  read(layer: number, out: Float32Array): number {
    const v = this.voices[layer];
    const l = this.layers[layer];
    if (!v?.osc.table || !l) return 0;
    const n = this.frames();
    renderSeqVoice(v, { seq: l.seq ?? null, synth: l.synth, baseFreq: l.freqHz, gain: l.visible ? 1 : 0, picture: l.picture, followLevel: this.follow ? (this.follow[layer] ?? 0) : undefined }, { bpm: this.bpm, sample: this.sample, playing: true }, this.buf, 0, n);
    this.advanced = true;
    const b = this.buf;
    for (let i = 0; i < n; i++) {
      out[i * 3] = b.vx[i]!;
      out[i * 3 + 1] = b.vy[i]!;
      out[i * 3 + 2] = b.vz[i]!;
    }
    return n;
  }
}
