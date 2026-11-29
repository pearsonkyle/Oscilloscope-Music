import { describe, expect, it, vi } from 'vitest';
import { fetchModelCached, type CacheLike } from '../src/model-cache.js';
import { HTDEMUCS, planSegments, SplitRequest, splitTiming } from '../src/stems.js';

const fakeCache = (): CacheLike & { store: Map<string, Response> } => {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (url: string) => store.get(url)?.clone(),
    put: async (url: string, res: Response) => void store.set(url, res),
  };
};

describe('fetchModelCached', () => {
  it('downloads once with progress, then serves from cache', async () => {
    const body = new Uint8Array(1000).fill(7);
    const fetchFn = vi.fn(async () => new Response(body, { headers: { 'Content-Length': '1000' } }));
    const cache = fakeCache();
    const progress: number[] = [];
    const a = await fetchModelCached('https://x/model.onnx', { fetchFn, cache, onProgress: (p) => progress.push(p.loaded) });
    expect(a.byteLength).toBe(1000);
    expect(a.fromCache).toBe(false);
    expect(progress.at(-1)).toBe(1000);
    const b = await fetchModelCached('https://x/model.onnx', { fetchFn, cache });
    expect(b.fromCache).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it('fails loudly on HTTP errors and does not cache them', async () => {
    const cache = fakeCache();
    const fetchFn = async () => new Response('nope', { status: 403 });
    await expect(fetchModelCached('https://x/m.onnx', { fetchFn, cache })).rejects.toThrow(/403/);
    expect(cache.store.size).toBe(0);
  });
  it('rejects non-https URLs except localhost', async () => {
    await expect(fetchModelCached('http://evil.example/m.onnx', { fetchFn: fetch, cache: fakeCache() })).rejects.toThrow(/https/);
  });
});

describe('planSegments', () => {
  it('covers the whole track with 25% overlap segments of the training length', () => {
    const total = 4 * 60 * 44100;
    const segs = planSegments(total);
    expect(segs[0]!.start).toBe(0);
    expect(segs.at(-1)!.end).toBe(total);
    for (let i = 1; i < segs.length; i++) expect(segs[i]!.start).toBeLessThan(segs[i - 1]!.end);
    // 4 minutes ≈ 10.58 M samples / 257 985 stride ≈ 41 segments
    expect(segs.length).toBeGreaterThan(38);
    expect(segs.length).toBeLessThan(44);
  });
  it('a short clip is a single segment', () => {
    expect(planSegments(1000)).toEqual([{ start: 0, end: 1000 }]);
  });
});

describe('SplitRequest validation', () => {
  it('requires 44.1 kHz stereo with equal channel lengths', () => {
    const ok = { type: 'split', left: new Float32Array(10), right: new Float32Array(10), sampleRate: 44100, modelUrl: HTDEMUCS.url, backend: 'auto' };
    expect(SplitRequest.safeParse(ok).success).toBe(true);
    expect(SplitRequest.safeParse({ ...ok, sampleRate: 48000 }).success).toBe(false);
    expect(SplitRequest.safeParse({ ...ok, right: new Float32Array(9) }).success).toBe(false);
  });
});

describe('splitTiming', () => {
  it('reports realtime factor', () => {
    expect(splitTiming(240, 1000, 80000, 'webgpu')).toMatchObject({ audioSec: 240, splitMs: 80000, realtimeFactor: 3, backend: 'webgpu' });
  });
});
