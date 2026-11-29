/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import { DemucsProcessor } from 'demucs-web';
import { fetchModelCached } from './model-cache.js';
import { HTDEMUCS, SplitRequest, splitTiming, type SplitBackend, type WorkerEvent } from './stems.js';

declare const self: DedicatedWorkerGlobalScope;

const post = (e: WorkerEvent, transfer: Transferable[] = []): void => self.postMessage(e, transfer);

async function createSession(buffer: ArrayBuffer, want: 'auto' | SplitBackend): Promise<{ processor: DemucsProcessor; backend: SplitBackend }> {
  const order: SplitBackend[] = want === 'auto' ? ('gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm']) : [want];
  let lastErr: unknown = null;
  for (const backend of order) {
    try {
      const processor = new DemucsProcessor({
        ort,
        sessionOptions: { executionProviders: [backend], graphOptimizationLevel: 'basic' },
        onLog: (_phase: string, msg: string) => post({ type: 'log', message: msg }),
      });
      await processor.loadModel(buffer.slice(0));
      return { processor, backend };
    } catch (err) {
      lastErr = err;
      post({ type: 'log', message: `${backend} session failed: ${String(err)}; trying next backend` });
    }
  }
  throw lastErr ?? new Error('no execution provider available');
}

self.onmessage = async (ev: MessageEvent<unknown>) => {
  const parsed = SplitRequest.safeParse(ev.data);
  if (!parsed.success) {
    post({ type: 'error', message: `invalid split request: ${parsed.error.issues.map((i) => i.message).join('; ')}` });
    return;
  }
  const req = parsed.data;
  try {
    ort.env.wasm.numThreads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1));
    const t0 = performance.now();
    const model = await fetchModelCached(req.modelUrl, {
      onProgress: (p) => post({ type: 'download', loaded: p.loaded, total: p.total }),
    });
    post({ type: 'download', loaded: model.byteLength, total: model.byteLength, fromCache: model.fromCache });
    const { processor, backend } = await createSession(model.buffer, req.backend);
    const t1 = performance.now();
    post({ type: 'log', message: `model ready on ${backend} in ${Math.round(t1 - t0)} ms` });
    processor.onProgress = (p: { currentSegment: number; totalSegments: number }) =>
      post({ type: 'progress', segment: p.currentSegment, segments: p.totalSegments });
    const result = await processor.separate(req.left, req.right);
    const t2 = performance.now();
    const timing = splitTiming(req.left.length / HTDEMUCS.sampleRate, t1 - t0, t2 - t1, backend);
    const stems = { drums: result.drums, bass: result.bass, other: result.other, vocals: result.vocals };
    const transfer = Object.values(stems).flatMap((s) => [s.left.buffer, s.right.buffer]);
    post({ type: 'done', stems, timing }, transfer);
  } catch (err) {
    post({ type: 'error', message: String(err instanceof Error ? err.message : err) });
  }
};
