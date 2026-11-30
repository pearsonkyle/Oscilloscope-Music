import { create } from 'zustand';
import SplitWorker from '@phosphor/ml/worker?worker';
import { HTDEMUCS, isModelCached, openModelCache, type SplitTiming, type StemTrack, type WorkerEvent } from '@phosphor/ml';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_DURATION_SEC = 15 * 60;
const AUDIO_EXT = /\.(mp3|wav|flac|ogg|m4a|aac)$/i;

export interface StemAudio {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

interface StemState {
  fileName: string | null;
  durationSec: number;
  phase: 'idle' | 'decoding' | 'consent' | 'downloading' | 'splitting' | 'done' | 'error';
  download: { loaded: number; total: number | null };
  progress: { segment: number; segments: number };
  log: string[];
  error: string | null;
  timing: SplitTiming | null;
  stems: Partial<Record<StemTrack, StemAudio>>;
  modelCached: boolean;
}

export const useStems = create<StemState>(() => ({
  fileName: null,
  durationSec: 0,
  phase: 'idle',
  download: { loaded: 0, total: null },
  progress: { segment: 0, segments: 0 },
  log: [],
  error: null,
  timing: null,
  stems: {},
  modelCached: false,
}));

const log = (m: string): void => useStems.setState((s) => ({ log: [...s.log.slice(-200), `${new Date().toISOString().slice(11, 19)} ${m}`] }));

/** Validate an uploaded file before decoding (type, size). */
export function validateAudioFile(f: { name: string; size: number; type: string }): string | null {
  if (!AUDIO_EXT.test(f.name) && !f.type.startsWith('audio/')) return `"${f.name}" is not a supported audio file (mp3, wav, flac, ogg, m4a).`;
  if (f.size <= 0) return 'File is empty.';
  if (f.size > MAX_FILE_BYTES) return `File is ${(f.size / 1e6).toFixed(0)} MB; the limit is ${MAX_FILE_BYTES / 1e6} MB.`;
  return null;
}

let pending: { left: Float32Array; right: Float32Array } | null = null;

/** Decode, resample to 44.1 kHz stereo (HTDemucs rate) and wait for model consent. */
export async function loadFile(file: File): Promise<void> {
  const err = validateAudioFile(file);
  if (err) {
    useStems.setState({ phase: 'error', error: err });
    return;
  }
  useStems.setState({ fileName: file.name, phase: 'decoding', error: null, stems: {}, timing: null, log: [] });
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > MAX_DURATION_SEC) throw new Error(`Track is ${(decoded.duration / 60).toFixed(1)} min; the limit is 15 min.`);
    const frames = Math.ceil(decoded.duration * HTDEMUCS.sampleRate);
    const off = new OfflineAudioContext(2, frames, HTDEMUCS.sampleRate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const t0 = performance.now();
    const rendered = await off.startRendering();
    log(`decoded ${decoded.numberOfChannels} ch @ ${decoded.sampleRate} Hz, ${decoded.duration.toFixed(1)} s; resampled to 44.1 kHz in ${Math.round(performance.now() - t0)} ms`);
    pending = { left: rendered.getChannelData(0).slice(), right: rendered.getChannelData(rendered.numberOfChannels > 1 ? 1 : 0).slice() };
    const cached = await isModelCached(HTDEMUCS.url, await openModelCache());
    useStems.setState({ durationSec: decoded.duration, phase: 'consent', modelCached: cached });
  } catch (e) {
    useStems.setState({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
  } finally {
    await ctx.close();
  }
}

/** Load generated audio directly (tests / benchmarks): 44.1 kHz stereo. */
export function loadPcm(name: string, left: Float32Array, right: Float32Array): void {
  pending = { left, right };
  useStems.setState({ fileName: name, durationSec: left.length / HTDEMUCS.sampleRate, phase: 'consent', error: null, stems: {}, timing: null });
}

let worker: Worker | null = null;

/** User accepted the download (or model is cached): run the split in a Worker. */
export function startSplit(backend: 'auto' | 'webgpu' | 'wasm' = 'auto'): void {
  if (!pending) return;
  worker?.terminate();
  worker = new SplitWorker();
  useStems.setState({ phase: 'downloading', download: { loaded: 0, total: null }, progress: { segment: 0, segments: 0 } });
  worker.onmessage = (ev: MessageEvent<WorkerEvent>) => {
    const e = ev.data;
    if (e.type === 'log') log(e.message);
    else if (e.type === 'download') useStems.setState({ download: { loaded: e.loaded, total: e.total } });
    else if (e.type === 'progress') useStems.setState({ phase: 'splitting', progress: { segment: e.segment, segments: e.segments } });
    else if (e.type === 'done') {
      log(`split done on ${e.timing.backend}: ${(e.timing.splitMs / 1000).toFixed(1)} s for ${e.timing.audioSec.toFixed(1)} s audio (${e.timing.realtimeFactor.toFixed(2)}× realtime), model load ${Math.round(e.timing.modelLoadMs)} ms`);
      console.info('[phosphor] stem split timing', JSON.stringify(e.timing));
      useStems.setState({ phase: 'done', stems: e.stems, timing: e.timing });
      worker?.terminate();
      worker = null;
    } else if (e.type === 'error') {
      log(`error: ${e.message}`);
      useStems.setState({ phase: 'error', error: e.message });
    }
  };
  const { left, right } = pending;
  worker.postMessage({ type: 'split', left, right, sampleRate: HTDEMUCS.sampleRate, modelUrl: HTDEMUCS.url, backend });
}

export function cancelSplit(): void {
  worker?.terminate();
  worker = null;
  useStems.setState({ phase: pending ? 'consent' : 'idle' });
}
