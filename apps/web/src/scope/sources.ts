import { tableForShape, type Layer } from '@phosphor/core';
import { createScopeMux, createSeqVoice, FLAG_IDLE, muxScope, renderSeqVoice, setSeqVoiceTable, ringReadDelayed, RING_FRAME, type SeqVoice, type SeqVoiceOut } from '@phosphor/audio';
import type { OsciPlayer } from '../audio/player';

/** Supplies each layer's newest XYZ frames to the renderer once per animation frame. */
export interface SampleSource {
  read(layer: number, out: Float32Array): number;
}

const MAX_FRAMES_PER_READ = 4096;
export const frameScratch = (): Float32Array => new Float32Array(MAX_FRAMES_PER_READ * RING_FRAME);

/** Live audio: read what the worklet played, held back by the output latency so picture and sound land together. */
export const ringSource = (player: OsciPlayer): SampleSource => ({
  read: (layer, out) => {
    const ring = player.rings[layer];
    return ring ? ringReadDelayed(ring, out, MAX_FRAMES_PER_READ, player.pictureDelayFrames) : 0;
  },
});

/**
 * Silent preview (before the user starts audio, or headless benchmarks): the same DSP
 * as the worklet, run on the main thread for exactly dt seconds of samples per frame.
 */
export class LocalSource implements SampleSource {
  private readonly voices: SeqVoice[];
  private readonly bufs: Required<SeqVoiceOut>[];
  private readonly active: boolean[];
  private readonly owner = new Int8Array(MAX_FRAMES_PER_READ);
  private readonly muxX = new Float32Array(MAX_FRAMES_PER_READ);
  private readonly muxY = new Float32Array(MAX_FRAMES_PER_READ);
  private readonly mux = createScopeMux();
  private layers: readonly Layer[] = [];
  private bpm = 128;
  /** Sample clock of the silent preview, so sequenced layers pulse even before audio starts. */
  private sample = 0;
  private rendered = false;
  private follow: readonly number[] | null = null;
  private dt = 1 / 60;
  /** Scope-true: one beam, layers drawn in turn (see muxScope). Ignored while following a track. */
  scope = false;

  constructor(
    layerCount: number,
    readonly sampleRate = 48000,
  ) {
    this.voices = Array.from({ length: layerCount }, (_, i) => createSeqVoice(sampleRate, 0x9e3779b9 ^ (i + 1)));
    const buf = (): Float32Array => new Float32Array(MAX_FRAMES_PER_READ);
    this.bufs = this.voices.map(() => ({ l: buf(), r: buf(), vx: buf(), vy: buf(), vz: buf(), flag: new Uint8Array(MAX_FRAMES_PER_READ) }));
    this.active = this.voices.map(() => false);
  }

  /** Start a new animation frame of dt seconds (all layers read the same span). */
  setFrameTime(dtSec: number): void {
    if (this.rendered) this.sample += this.frames();
    this.rendered = false;
    this.dt = Math.min(0.1, Math.max(0, dtSec));
  }

  /** Levels (0..1 per layer) from an imported track, or null to play the layers' own patterns. */
  setFollow(levels: readonly number[] | null): void {
    this.follow = levels;
  }

  setBpm(bpm: number): void {
    this.bpm = bpm;
  }

  /** Song time of the silent preview, seconds. */
  get seconds(): number {
    return this.sample / this.sampleRate;
  }

  /** Jump the silent preview to a song time. */
  seek(sec: number): void {
    this.sample = Math.max(0, Math.round(sec * this.sampleRate));
    this.rendered = false;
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

  /** Render every layer for this frame once; read() then hands out each layer's part. */
  private renderAll(): void {
    const n = this.frames();
    const t = { bpm: this.bpm, sample: this.sample, playing: true };
    this.voices.forEach((v, i) => {
      const l = this.layers[i];
      this.active[i] = Boolean(l?.visible && v.osc.table);
      if (!l || !v.osc.table) {
        this.bufs[i]!.flag.fill(FLAG_IDLE, 0, n);
        return;
      }
      renderSeqVoice(v, { seq: l.seq ?? null, synth: l.synth, baseFreq: l.freqHz, gain: l.visible ? 1 : 0, picture: l.picture, followLevel: this.follow ? (this.follow[i] ?? 0) : undefined }, t, this.bufs[i]!, 0, n);
    });
    if (this.scope && !this.follow) muxScope(this.mux, this.bufs, this.active, n, this.muxX, this.muxY, this.owner, 0);
    this.rendered = true;
  }

  read(layer: number, out: Float32Array): number {
    const v = this.voices[layer];
    if (!v?.osc.table || !this.layers[layer]) return 0;
    if (!this.rendered) this.renderAll();
    const n = this.frames();
    const b = this.bufs[layer]!;
    const masked = this.scope && !this.follow;
    for (let i = 0; i < n; i++) {
      const mine = !masked || this.owner[i] === layer;
      out[i * 3] = mine ? b.vx[i]! : Number.NaN;
      out[i * 3 + 1] = mine ? b.vy[i]! : Number.NaN;
      out[i * 3 + 2] = b.vz[i]!;
    }
    return n;
  }
}
