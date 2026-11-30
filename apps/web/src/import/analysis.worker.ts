/// <reference lib="webworker" />
import { analyzeTrack, type TrackAnalysis } from '@phosphor/audio';

export interface AnalysisRequest {
  readonly mono: Float32Array;
  readonly sampleRate: number;
}

/** Track analysis off the main thread (a 5-minute song is ~14 M samples). */
self.onmessage = (e: MessageEvent<AnalysisRequest>) => {
  const a: TrackAnalysis = analyzeTrack(e.data.mono, e.data.sampleRate);
  (self as DedicatedWorkerGlobalScope).postMessage(a, a.bands.map((b) => b.buffer as ArrayBuffer));
};
