/// <reference lib="webworker" />
import type { Picture, Sequence, Synth, Wavetable } from '@phosphor/core';
import { createSeqVoice, renderSeqVoice, setSeqVoiceTable, NEUTRAL_SYNTH, type SeqVoice, type SeqVoiceOut, type SeqVoiceParams } from '../synth.js';
import { mixSample } from '../mix.js';
import { createScopeMux, FLAG_IDLE, muxScope } from '../scope-mux.js';
import { ringFromBuffer, ringWrite, type Ring } from '../ring.js';

// Minimal AudioWorkletGlobalScope typings (not in TS DOM lib).
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

/** scope = one multiplexed X/Y signal that is both the picture and the sound. */
export type OutputMode = 'mix' | 'solo' | 'scope';

/** Worklet -> page, in stream mode: `frames` XYZ frames for each of the first layers. */
export interface OsciFrames {
  readonly type: 'frames';
  readonly frames: number;
  readonly data: Float32Array[];
}

export type OsciMessage =
  | { type: 'table'; layer: number; x: Float32Array; y: Float32Array; z: Float32Array }
  | { type: 'params'; layer: number; seq: Sequence | null; synth: Synth; picture: Picture; baseFreq: number; gain: number }
  | { type: 'ring'; layer: number; buffer: SharedArrayBuffer }
  /** No SharedArrayBuffer (page not cross-origin isolated): post the picture back in chunks instead. */
  | { type: 'stream'; layers: number }
  | { type: 'output'; mode: OutputMode; solo: number }
  /** restart = back to the start of the song, or to atSec when given (Story Mode seeks). */
  | { type: 'transport'; bpm: number; restart: boolean; atSec?: number };

const MAX_LAYERS = 8;
const BLOCK = 128;
const MASTER = 0.7;
const SCOPE_LEVEL = 0.8;
/** Stream mode posts about every 21 ms (8 blocks). */
const STREAM_FRAMES = 1024;

/**
 * Plays up to 8 sequenced osci layers from one sample clock. Audible output is the mixed
 * song (default), one solo layer, or the scope-true signal: every layer's picture multiplexed onto one X/Y
 * pair, which is then both what you hear and what is drawn. Each layer's picture goes to its
 * SharedArrayBuffer ring for the renderer (in scope mode only while it holds the beam; NaN =
 * pen up). process() allocates nothing and never awaits.
 */
class OsciSynth extends AudioWorkletProcessor {
  private readonly voices: SeqVoice[] = Array.from({ length: MAX_LAYERS }, (_, i) => createSeqVoice(sampleRate, 0x9e3779b9 ^ (i + 1)));
  private readonly params: SeqVoiceParams[] = Array.from({ length: MAX_LAYERS }, () => ({ seq: null, synth: NEUTRAL_SYNTH, baseFreq: 110, gain: 1 }));
  private readonly rings: (Ring | null)[] = new Array<Ring | null>(MAX_LAYERS).fill(null);
  private readonly bufs: Required<SeqVoiceOut>[] = Array.from({ length: MAX_LAYERS }, () => ({ l: new Float32Array(BLOCK), r: new Float32Array(BLOCK), vx: new Float32Array(BLOCK), vy: new Float32Array(BLOCK), vz: new Float32Array(BLOCK), flag: new Uint8Array(BLOCK) }));
  private readonly active: boolean[] = new Array<boolean>(MAX_LAYERS).fill(false);
  private readonly owner = new Int8Array(BLOCK);
  private readonly mux = createScopeMux();
  private readonly mixL = new Float32Array(BLOCK);
  private readonly mixR = new Float32Array(BLOCK);
  private readonly transport = { bpm: 128, sample: 0, playing: true };
  private mode: OutputMode = 'mix';
  private solo = 0;
  private stream: Float32Array[] | null = null;
  private streamPos = 0;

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
      case 'stream':
        this.stream = Array.from({ length: Math.min(MAX_LAYERS, Math.max(1, m.layers | 0)) }, () => new Float32Array((STREAM_FRAMES + BLOCK) * 3));
        this.streamPos = 0;
        break;
      case 'output':
        this.mode = m.mode;
        this.solo = Math.min(MAX_LAYERS - 1, Math.max(0, m.solo | 0));
        break;
      case 'transport':
        this.transport.bpm = Math.min(400, Math.max(20, m.bpm));
        if (m.restart) this.transport.sample = Math.max(0, Math.round((m.atSec ?? 0) * sampleRate));
        break;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const frames = Math.min(out[0]!.length, BLOCK);
    const scope = this.mode === 'scope';
    this.mixL.fill(0);
    this.mixR.fill(0);
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      const v = this.voices[layer]!;
      const b = this.bufs[layer]!;
      this.active[layer] = v.osc.table !== null && this.params[layer]!.gain > 0;
      if (!v.osc.table) {
        b.flag.fill(FLAG_IDLE);
        continue;
      }
      renderSeqVoice(v, this.params[layer]!, this.transport, b, 0, frames);
      if (!scope && (this.mode === 'mix' || layer === this.solo)) {
        for (let i = 0; i < frames; i++) {
          this.mixL[i]! += b.l[i]!;
          this.mixR[i]! += b.r[i]!;
        }
      }
    }
    if (scope) muxScope(this.mux, this.bufs, this.active, frames, this.mixL, this.mixR, this.owner, 0);
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      const ring = this.rings[layer];
      if (!ring || !this.voices[layer]!.osc.table) continue;
      const b = this.bufs[layer]!;
      for (let i = 0; i < frames; i++) {
        if (scope && this.owner[i] !== layer) ringWrite(ring, Number.NaN, Number.NaN, 0);
        else ringWrite(ring, b.vx[i]!, b.vy[i]!, b.vz[i]!);
      }
    }
    if (this.stream) this.writeStream(frames, scope);
    if (scope) {
      // The scope signal stays linear: any shaping would bend the picture.
      for (let i = 0; i < frames; i++) {
        out[0]![i] = this.mixL[i]! * SCOPE_LEVEL;
        out[1]![i] = this.mixR[i]! * SCOPE_LEVEL;
      }
    } else {
      const gain = this.mode === 'mix' ? MASTER : 1;
      for (let i = 0; i < frames; i++) {
        out[0]![i] = mixSample(this.mixL[i]!, gain);
        out[1]![i] = mixSample(this.mixR[i]!, gain);
      }
    }
    this.transport.sample += frames;
    return true;
  }

  /**
   * Fallback when the page has no SharedArrayBuffer: collect the picture and post it every
   * STREAM_FRAMES. This is the one place the audio thread allocates (a copy per post, about 47
   * times a second); the ring path stays allocation-free.
   */
  private writeStream(frames: number, scope: boolean): void {
    const stream = this.stream!;
    for (let layer = 0; layer < stream.length; layer++) {
      const dst = stream[layer]!;
      const b = this.bufs[layer]!;
      const live = this.voices[layer]!.osc.table !== null;
      for (let i = 0; i < frames; i++) {
        const o = (this.streamPos + i) * 3;
        const mine = live && (!scope || this.owner[i] === layer);
        dst[o] = mine ? b.vx[i]! : Number.NaN;
        dst[o + 1] = mine ? b.vy[i]! : Number.NaN;
        dst[o + 2] = live ? b.vz[i]! : 0;
      }
    }
    this.streamPos += frames;
    if (this.streamPos >= STREAM_FRAMES) {
      const data = stream.map((a) => a.slice(0, this.streamPos * 3));
      this.port.postMessage({ type: 'frames', frames: this.streamPos, data } satisfies OsciFrames, data.map((d) => d.buffer));
      this.streamPos = 0;
    }
  }
}

registerProcessor('phosphor-osci', OsciSynth);
