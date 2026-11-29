/// <reference lib="webworker" />
import type { Wavetable } from '@phosphor/core';
import { createVoice, renderVoice, setVoiceTable, type Voice } from '../osci-dsp.js';
import { ringFromBuffer, ringWrite, type Ring } from '../ring.js';

// Minimal AudioWorkletGlobalScope typings (not in TS DOM lib).
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type OsciMessage =
  | { type: 'table'; layer: number; x: Float32Array; y: Float32Array; z: Float32Array }
  | { type: 'voice'; layer: number; freqHz: number; gain: number }
  | { type: 'ring'; layer: number; buffer: SharedArrayBuffer }
  | { type: 'output'; mode: 'solo' | 'multiplex'; solo: number };

const MAX_LAYERS = 8;
const BLOCK = 128;

/**
 * Plays up to 8 osci layers. Audible output is one stereo XY pair: either a solo layer or
 * all active layers multiplexed (switching voice at each retrace). Every layer's XYZ is
 * written into its own SharedArrayBuffer ring for the renderer. process() allocates nothing.
 */
class OsciSynth extends AudioWorkletProcessor {
  private readonly voices: Voice[] = Array.from({ length: MAX_LAYERS }, () => createVoice(sampleRate));
  private readonly rings: (Ring | null)[] = new Array<Ring | null>(MAX_LAYERS).fill(null);
  private readonly l = new Float32Array(BLOCK);
  private readonly r = new Float32Array(BLOCK);
  private readonly z = new Float32Array(BLOCK);
  private readonly mixL = new Float32Array(BLOCK);
  private readonly mixR = new Float32Array(BLOCK);
  private mode: 'solo' | 'multiplex' = 'solo';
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
        setVoiceTable(this.voices[m.layer]!, { x: m.x, y: m.y, z: m.z } as Wavetable, 256);
        break;
      case 'voice':
        this.voices[m.layer]!.freqHz = Math.min(2000, Math.max(1, m.freqHz));
        this.voices[m.layer]!.gain = Math.min(1, Math.max(0, m.gain));
        break;
      case 'ring':
        this.rings[m.layer] = ringFromBuffer(m.buffer);
        break;
      case 'output':
        this.mode = m.mode;
        this.solo = Math.min(MAX_LAYERS - 1, Math.max(0, m.solo | 0));
        break;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const frames = Math.min(out[0]!.length, BLOCK);
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      const v = this.voices[layer]!;
      if (!v.table) continue;
      const wrapsBefore = v.wraps;
      renderVoice(v, this.l, this.r, this.z, 0, frames);
      const ring = this.rings[layer];
      if (ring) for (let i = 0; i < frames; i++) ringWrite(ring, this.l[i]!, this.r[i]!, this.z[i]!);
      const audible = this.mode === 'solo' ? layer === this.solo : layer === this.current;
      if (audible) {
        this.mixL.set(this.l.subarray(0, frames));
        this.mixR.set(this.r.subarray(0, frames));
        if (this.mode === 'multiplex' && v.wraps !== wrapsBefore) this.current = this.nextActive(layer);
      }
    }
    if (this.mode === 'multiplex' && !this.voices[this.current]!.table) this.current = this.nextActive(this.current);
    out[0]!.set(this.mixL.subarray(0, frames));
    out[1]!.set(this.mixR.subarray(0, frames));
    this.mixL.fill(0);
    this.mixR.fill(0);
    return true;
  }

  private nextActive(from: number): number {
    for (let k = 1; k <= MAX_LAYERS; k++) {
      const i = (from + k) % MAX_LAYERS;
      if (this.voices[i]!.table) return i;
    }
    return from;
  }
}

registerProcessor('phosphor-osci', OsciSynth);
