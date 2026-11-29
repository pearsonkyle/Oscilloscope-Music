import { z } from 'zod';

/** HTDemucs v4 4-stem ONNX export by timcsy/demucs-web (MIT). Size from its README; verify on download. */
export const HTDEMUCS = {
  id: 'htdemucs',
  url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx',
  approxBytes: 172 * 1024 * 1024,
  sampleRate: 44100,
  trainingSamples: 343980,
  overlap: 0.25,
  tracks: ['drums', 'bass', 'other', 'vocals'] as const,
} as const;

export type StemTrack = (typeof HTDEMUCS.tracks)[number];
export type SplitBackend = 'webgpu' | 'wasm';

/** Segment plan identical to demucs-web's loop: training-length windows at 25% overlap. */
export function planSegments(totalSamples: number, seg = HTDEMUCS.trainingSamples, overlap = HTDEMUCS.overlap): { start: number; end: number }[] {
  const stride = Math.floor(seg * (1 - overlap));
  const out: { start: number; end: number }[] = [];
  for (let start = 0; start < totalSamples; start += stride) {
    const end = Math.min(start + seg, totalSamples);
    out.push({ start, end });
    if (end === totalSamples) break;
  }
  return out;
}

const F32 = z.instanceof(Float32Array);

export const SplitRequest = z
  .object({
    type: z.literal('split'),
    left: F32,
    right: F32,
    sampleRate: z.literal(44100),
    modelUrl: z.string().url(),
    backend: z.enum(['auto', 'webgpu', 'wasm']),
  })
  .refine((r) => r.left.length === r.right.length && r.left.length > 0, 'left/right must be non-empty and equal length')
  .refine((r) => r.left.length <= 44100 * 60 * 15, 'audio longer than 15 minutes');

export type SplitRequest = z.infer<typeof SplitRequest>;

export interface SplitTiming {
  readonly backend: SplitBackend;
  readonly audioSec: number;
  readonly modelLoadMs: number;
  readonly splitMs: number;
  /** Seconds of audio processed per wall-clock second. */
  readonly realtimeFactor: number;
}

export const splitTiming = (audioSec: number, modelLoadMs: number, splitMs: number, backend: SplitBackend): SplitTiming => ({
  backend,
  audioSec,
  modelLoadMs,
  splitMs,
  realtimeFactor: splitMs > 0 ? audioSec / (splitMs / 1000) : 0,
});

export type WorkerEvent =
  | { type: 'log'; message: string }
  | { type: 'download'; loaded: number; total: number | null; fromCache?: boolean }
  | { type: 'progress'; segment: number; segments: number }
  | { type: 'done'; stems: Record<StemTrack, { left: Float32Array; right: Float32Array }>; timing: SplitTiming }
  | { type: 'error'; message: string };
