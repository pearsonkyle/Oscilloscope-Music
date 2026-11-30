import { bandForLayer, type Layer } from '@phosphor/core';
import { bandsAt, type TrackAnalysis } from '@phosphor/audio';
import { create } from 'zustand';
import { cleanTrackName, validateAudioFile, validateDuration } from '../import/validate';
import type { AnalysisRequest } from '../import/analysis.worker';

export const TRACK_SAMPLE_RATE = 48000;
export type TrackSource = 'own' | 'suno' | 'other';

/** An imported track. It lives only in this tab's memory: never uploaded, never saved to the project. */
export interface LoadedTrack {
  readonly name: string;
  readonly source: TrackSource;
  readonly durationSec: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly buffer: AudioBuffer;
  readonly analysis: TrackAnalysis;
}

interface TrackUi {
  /** Display facts about the loaded track (the audio itself stays outside React state). */
  info: { name: string; source: TrackSource; durationSec: number; bpm: number } | null;
  playing: boolean;
  /** Where video export starts in the track, seconds. */
  exportStartSec: number;
}
export const useTrack = create<TrackUi>(() => ({ info: null, playing: false, exportStartSec: 0 }));

let loaded: LoadedTrack | null = null;
export const getTrack = (): LoadedTrack | null => loaded;

function analyze(mono: Float32Array): Promise<TrackAnalysis> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../import/analysis.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TrackAnalysis>) => {
      resolve(e.data);
      worker.terminate();
    };
    worker.onerror = (e) => {
      reject(new Error(e.message || 'Analysis failed'));
      worker.terminate();
    };
    const req: AnalysisRequest = { mono, sampleRate: TRACK_SAMPLE_RATE };
    worker.postMessage(req, [mono.buffer as ArrayBuffer]);
  });
}

/** Validate, decode (resampled to 48 kHz) and analyse a user's audio file. Throws with a readable reason. */
export async function importTrack(file: File, source: TrackSource): Promise<LoadedTrack> {
  const bad = validateAudioFile(file);
  if (bad) throw new Error(bad);
  let buffer: AudioBuffer;
  try {
    buffer = await new OfflineAudioContext(2, 1, TRACK_SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('This browser could not decode that file. Try MP3 or WAV.');
  }
  const badLength = validateDuration(buffer.duration);
  if (badLength) throw new Error(badLength);
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const mono = new Float32Array(left.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (left[i]! + right[i]!) * 0.5;
  const analysis = await analyze(mono);
  trackPlayer.stop();
  loaded = { name: cleanTrackName(file.name), source, durationSec: buffer.duration, left, right, buffer, analysis };
  useTrack.setState({ info: { name: loaded.name, source, durationSec: loaded.durationSec, bpm: analysis.bpm }, playing: false, exportStartSec: 0 });
  return loaded;
}

export function removeTrack(): void {
  trackPlayer.stop();
  loaded = null;
  useTrack.setState({ info: null, playing: false, exportStartSec: 0 });
}

/** Level (0..1) for each layer at a track time: every layer follows one band. */
export function levelsFor(track: LoadedTrack, layers: readonly Layer[], seconds: number): number[] {
  const bands = bandsAt(track.analysis, seconds);
  return layers.map((l, i) => bands[bandForLayer(l.id, i)] ?? 0);
}

/** Plays the imported track and reports the playback position for the picture. */
class TrackPlayer {
  private ctx: AudioContext | null = null;
  private node: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;

  get playing(): boolean {
    return this.node !== null;
  }

  /** Seconds into the track, compensated for output latency so picture and sound line up. */
  get position(): number {
    if (!this.ctx || !this.node) return this.offset;
    return Math.max(0, this.ctx.currentTime - this.startedAt + this.offset - (this.ctx.outputLatency || 0));
  }

  /**
   * Play into `into` (the scope worklet), which splits the track into the layers' bands and
   * plays their sum, so what is heard is exactly what is drawn (ADR 0016).
   */
  async play(ctx: AudioContext, into: AudioNode, fromSec = 0): Promise<void> {
    const track = loaded;
    if (!track) return;
    this.stop();
    this.ctx = ctx;
    if (ctx.state !== 'running') await ctx.resume();
    const node = ctx.createBufferSource();
    node.buffer = track.buffer;
    node.connect(into);
    node.onended = () => {
      if (this.node === node) this.stop();
    };
    this.offset = Math.min(Math.max(0, fromSec), track.durationSec);
    this.startedAt = this.ctx.currentTime;
    node.start(0, this.offset);
    this.node = node;
    useTrack.setState({ playing: true });
  }

  stop(): void {
    if (this.node) {
      this.offset = this.position;
      this.node.onended = null;
      try {
        this.node.stop();
      } catch {
        // already stopped
      }
      this.node.disconnect();
      this.node = null;
    }
    if (useTrack.getState().playing) useTrack.setState({ playing: false });
  }
}

export const trackPlayer = new TrackPlayer();
