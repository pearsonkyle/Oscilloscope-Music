/// <reference lib="webworker" />
import type { Picture, Sequence, Synth, Wavetable } from '@phosphor/core';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, NEUTRAL_SYNTH, type SeqVoice, type SeqVoiceOut, type SeqVoiceParams } from '../synth.js';
import { mixSample } from '../mix.js';
import { ringFromBuffer, ringWrite, type Ring } from '../ring.js';

// Minimal AudioWorkletGlobalScope typings (not in TS DOM lib).
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type OutputMode = 'mix' | 'solo' | 'multiplex';

export type OsciMessage =
  | { type: 'table'; layer: number; x: Float32Array; y: Float32Array; z: Float32Array }
  | { type: 'params'; layer: number; seq: Sequence | null; synth: Synth; picture: Picture; baseFreq: number; gain: number }
  | { type: 'ring'; layer: number; buffer: SharedArrayBuffer }
  | { type: 'output'; mode: OutputMode; solo: number }
  | { type: 'transport'; bpm: number; restart: boolean };

const MAX_LAYERS = 8;
const BLOCK = 128;
const MASTER = 0.7;

/**
 * Plays up to 8 sequenced osci layers from one sample clock. Audible output is the mixed
 * song (default), one solo layer, or all layers multiplexed per retrace (scope-correct XY).
 * Each layer's picture (shape scaled by its envelope) goes to its SharedArrayBuffer ring for
 * the renderer. process() allocates nothing and never awaits.
 */
class OsciSynth extends AudioWorkletProcessor {
  private readonly voices: SeqVoice[] = Array.from({ length: MAX_LAYERS }, (_, i) => createSeqVoice(sampleRate, 0x9e3779b9 ^ (i + 1)));
  private readonly params: SeqVoiceParams[] = Array.from({ length: MAX_LAYERS }, () => ({ seq: null, synth: NEUTRAL_SYNTH, baseFreq: 110, gain: 1 }));
  private readonly rings: (Ring | null)[] = new Array<Ring | null>(MAX_LAYERS).fill(null);
  private readonly buf: SeqVoiceOut = { l: new Float32Array(BLOCK), r: new Float32Array(BLOCK), vx: new Float32Array(BLOCK), vy: new Float32Array(BLOCK), vz: new Float32Array(BLOCK) };
  private readonly mixL = new Float32Array(BLOCK);
  private readonly mixR = new Float32Array(BLOCK);
  private readonly transport = { bpm: 128, sample: 0, playing: true };
  private mode: OutputMode = 'mix';
  private solo = 0;
  private current = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<OsciMessage>) => this.onMessage(e.data);
  }

  private onMessage(m: OsciMessage): void {
    if ('layer' in m && (m.layer < 0 || m.layer >= MAX_LAYERS || !Number.isInteger(m.layer))) return;
    switch (m.type) {
      case 'table':
        setSeqVoiceTable(this.voices[m.layer]!, { x: m.x, y: m.y, z: m.z } as Wavetable, 256);
        break;
      case 'params':
        this.params[m.layer] = { seq: m.seq, synth: m.synth, picture: m.picture, baseFreq: Math.min(2000, Math.max(1, m.baseFreq)), gain: Math.min(1, Math.max(0, m.gain)) };
        break;
      case 'ring':
        this.rings[m.layer] = ringFromBuffer(m.buffer);
        break;
      case 'output':
        this.mode = m.mode;
        this.solo = Math.min(MAX_LAYERS - 1, Math.max(0, m.solo | 0));
        break;
      case 'transport':
        this.transport.bpm = Math.min(400, Math.max(20, m.bpm));
        if (m.restart) this.transport.sample = 0;
        break;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const frames = Math.min(out[0]!.length, BLOCK);
    const b = this.buf;
    this.mixL.fill(0);
    this.mixR.fill(0);
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      const v = this.voices[layer]!;
      if (!v.osc.table) continue;
      const wrapsBefore = v.osc.wraps;
      renderSeqVoice(v, this.params[layer]!, this.transport, b, 0, frames);
      const ring = this.rings[layer];
      if (ring) for (let i = 0; i < frames; i++) ringWrite(ring, b.vx[i]!, b.vy[i]!, b.vz[i]!);
      const audible = this.mode === 'mix' || (this.mode === 'solo' ? layer === this.solo : layer === this.current);
      if (audible) {
        for (let i = 0; i < frames; i++) {
          this.mixL[i]! += b.l[i]!;
          this.mixR[i]! += b.r[i]!;
        }
        if (this.mode === 'multiplex' && v.osc.wraps !== wrapsBefore) this.current = this.nextActive(layer);
      }
    }
    if (this.mode === 'multiplex' && !this.voices[this.current]!.osc.table) this.current = this.nextActive(this.current);
    const gain = this.mode === 'mix' ? MASTER : 1;
    for (let i = 0; i < frames; i++) {
      out[0]![i] = mixSample(this.mixL[i]!, gain);
      out[1]![i] = mixSample(this.mixR[i]!, gain);
    }
    this.transport.sample += frames;
    return true;
  }

  private nextActive(from: number): number {
    for (let k = 1; k <= MAX_LAYERS; k++) {
      const i = (from + k) % MAX_LAYERS;
      if (this.voices[i]!.osc.table) return i;
    }
    return from;
  }
}

registerProcessor('phosphor-osci', OsciSynth);
