import { tableForShape, type Layer, type OsciStats } from '@phosphor/core';
import { createRing, type OsciMessage, type OutputMode, type Ring } from '@phosphor/audio';
import workletUrl from '@phosphor/audio/worklets/osci-synth?worker&url';

export const RING_CAPACITY = 16384;

/**
 * Owns the AudioContext + osci worklet. One ring per layer feeds the renderer, so the
 * scope draws exactly the samples being played.
 */
export class OsciPlayer {
  readonly rings: Ring[];
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  lastStats: OsciStats[] = [];

  constructor(readonly layerCount: number) {
    this.rings = Array.from({ length: layerCount }, () => createRing(RING_CAPACITY));
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }
  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  async start(volume = 0.5): Promise<void> {
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    if (!globalThis.crossOriginIsolated) throw new Error('Page is not cross-origin isolated; SharedArrayBuffer audio rings are unavailable.');
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(ctx, 'phosphor-osci', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    const gain = ctx.createGain();
    gain.gain.value = volume;
    node.connect(gain).connect(ctx.destination);
    this.ctx = ctx;
    this.node = node;
    this.gain = gain;
    this.rings.forEach((ring, layer) => this.post({ type: 'ring', layer, buffer: ring.buffer as SharedArrayBuffer }));
  }

  async stop(): Promise<void> {
    await this.ctx?.suspend();
  }

  setVolume(v: number): void {
    if (this.gain) this.gain.gain.value = Math.max(0, Math.min(1, v));
  }

  setOutput(mode: OutputMode, solo: number): void {
    this.post({ type: 'output', mode, solo });
  }

  /** Tempo for sequenced layers; restart puts the song back at step 1. */
  setTransport(bpm: number, restart = false): void {
    this.post({ type: 'transport', bpm, restart });
  }

  /** Recompute layer wavetables and send them to the worklet. `angle` is the bar angle (one turn per bar). */
  updateLayers(layers: readonly Layer[], angle: number): void {
    this.lastStats = [];
    layers.slice(0, this.layerCount).forEach((layer, i) => {
      const { table, stats } = tableForShape(layer.shape, this.sampleRate, layer.freqHz, angle * layer.picture.spin);
      this.lastStats.push(stats);
      this.post({ type: 'params', layer: i, seq: layer.seq, synth: layer.synth, picture: layer.picture, baseFreq: layer.freqHz, gain: layer.visible ? 1 : 0 });
      this.post({ type: 'table', layer: i, x: table.x, y: table.y, z: table.z });
    });
  }

  private post(m: OsciMessage): void {
    if (m.type === 'table') this.node?.port.postMessage(m, [m.x.buffer, m.y.buffer, m.z.buffer] as ArrayBuffer[]);
    else this.node?.port.postMessage(m);
  }

  async close(): Promise<void> {
    await this.ctx?.close();
    this.ctx = null;
    this.node = null;
  }
}
