import { tableForShape, type Layer, type OsciStats } from '@phosphor/core';
import { createRing, ringWrite, type OsciFrames, type OsciMessage, type OutputMode, type Ring } from '@phosphor/audio';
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
  /** Context time when the song was at 0 (the worklet's transport runs from there). */
  private songZero = 0;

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
    // Ask for 48 kHz; a device that refuses runs at its own rate. Everything downstream uses
    // the context's real rate, so pitch and tempo are the same either way.
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    } catch {
      ctx = new AudioContext();
    }
    await ctx.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(ctx, 'phosphor-osci', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    const gain = ctx.createGain();
    gain.gain.value = volume;
    node.connect(gain).connect(ctx.destination);
    this.ctx = ctx;
    this.node = node;
    this.gain = gain;
    if (this.shared) {
      this.rings.forEach((ring, layer) => this.post({ type: 'ring', layer, buffer: ring.buffer as SharedArrayBuffer }));
    } else {
      // Not cross-origin isolated (no SharedArrayBuffer): the worklet posts the picture back
      // and we fill the same rings here. Sound is identical; the picture runs ~20 ms behind.
      node.port.onmessage = (e: MessageEvent<OsciFrames>) => this.onFrames(e.data);
      this.post({ type: 'stream', layers: this.layerCount });
    }
    // iOS starts contexts suspended even inside a tap.
    if (ctx.state !== 'running') await ctx.resume();
  }

  /**
   * How many frames the picture should wait so it lands with the sound: the output latency
   * (large on Bluetooth and phones), less the delay the stream fallback already adds.
   */
  get pictureDelayFrames(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0) - (this.shared ? 0 : 0.03);
    return Math.round(Math.min(0.17, Math.max(0, latency)) * ctx.sampleRate);
  }

  /** True when the rings are shared with the audio thread (the page is cross-origin isolated). */
  get shared(): boolean {
    return typeof SharedArrayBuffer !== 'undefined' && this.rings[0]?.buffer instanceof SharedArrayBuffer;
  }

  private onFrames(m: OsciFrames): void {
    if (m?.type !== 'frames' || !Array.isArray(m.data)) return;
    m.data.slice(0, this.rings.length).forEach((d, layer) => {
      const ring = this.rings[layer]!;
      const n = Math.min(m.frames, Math.floor(d.length / 3));
      for (let i = 0; i < n; i++) ringWrite(ring, d[i * 3]!, d[i * 3 + 1]!, d[i * 3 + 2]!);
    });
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

  /** Tempo for sequenced layers; restart puts the song back at step 1, or at atSec. */
  setTransport(bpm: number, restart = false, atSec = 0): void {
    this.post({ type: 'transport', bpm, restart, atSec });
    if (restart && this.ctx) this.songZero = this.ctx.currentTime - atSec;
  }

  /** Song time being heard now (output latency taken off), seconds. */
  get songSeconds(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    return Math.max(0, ctx.currentTime - this.songZero - (ctx.outputLatency || 0) - (ctx.baseLatency || 0));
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
