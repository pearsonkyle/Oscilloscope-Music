import type { Wavetable } from '@phosphor/core';
import { createVoice, renderVoice, setVoiceTable } from './osci-dsp.js';

export interface OfflineRequest {
  readonly table: Wavetable;
  readonly freqHz: number;
  readonly sampleRate: number;
  readonly seconds: number;
}

/** Deterministic render of one layer to stereo XY (+Z), the same DSP as the worklet. */
export function renderOffline({ table, freqHz, sampleRate, seconds }: OfflineRequest): { left: Float32Array; right: Float32Array; z: Float32Array } {
  if (!(seconds > 0 && seconds <= 600)) throw new RangeError(`seconds must be in (0, 600], received ${seconds}`);
  const frames = Math.round(seconds * sampleRate);
  const v = createVoice(sampleRate);
  v.freqHz = freqHz;
  setVoiceTable(v, table, 0);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const z = new Float32Array(frames);
  renderVoice(v, left, right, z, 0, frames);
  return { left, right, z };
}
