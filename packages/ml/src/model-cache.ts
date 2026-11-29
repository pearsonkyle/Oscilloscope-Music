/** Minimal Cache API surface, injectable for tests. */
export interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
}

export interface DownloadProgress {
  readonly loaded: number;
  readonly total: number | null;
}

export interface FetchModelOptions {
  readonly fetchFn?: typeof fetch;
  readonly cache?: CacheLike | null;
  readonly onProgress?: (p: DownloadProgress) => void;
  readonly signal?: AbortSignal;
}

export const MODEL_CACHE_NAME = 'phosphor-models-v1';

/** Open the browser Cache API store for models, or null where unavailable. */
export async function openModelCache(): Promise<CacheLike | null> {
  if (typeof caches === 'undefined') return null;
  const c = await caches.open(MODEL_CACHE_NAME);
  return { match: (u) => c.match(u), put: (u, r) => c.put(u, r) };
}

const allowedUrl = (url: string): boolean => {
  const u = new URL(url);
  return u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.protocol === 'blob:';
};

/** Is the model already cached (skip the consent dialog's download size)? */
export async function isModelCached(url: string, cache: CacheLike | null): Promise<boolean> {
  return cache ? (await cache.match(url)) !== undefined : false;
}

/**
 * Fetch a model with streamed progress, storing it in the Cache API after the first
 * download. Callers must show the consent dialog (with size) before calling this.
 */
export async function fetchModelCached(url: string, opts: FetchModelOptions = {}): Promise<{ buffer: ArrayBuffer; byteLength: number; fromCache: boolean }> {
  if (!allowedUrl(url)) throw new Error(`model URL must be https (or localhost), received ${url}`);
  const fetchFn = opts.fetchFn ?? fetch;
  const cache = opts.cache === undefined ? await openModelCache() : opts.cache;
  const hit = cache ? await cache.match(url) : undefined;
  if (hit) {
    const buffer = await hit.arrayBuffer();
    return { buffer, byteLength: buffer.byteLength, fromCache: true };
  }
  const res = await fetchFn(url, { signal: opts.signal ?? null });
  if (!res.ok) throw new Error(`model download failed: HTTP ${res.status} for ${url}`);
  const total = Number(res.headers.get('Content-Length')) || null;
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      opts.onProgress?.({ loaded, total });
    }
  }
  const bytes = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) {
    bytes.set(c, o);
    o += c.byteLength;
  }
  if (cache) await cache.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }));
  return { buffer: bytes.buffer, byteLength: loaded, fromCache: false };
}
