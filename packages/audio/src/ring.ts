/**
 * Single-producer ring of XYZ frames over a SharedArrayBuffer. The AudioWorklet writes,
 * the renderer reads the most recent window each animation frame. Lock-free: the write
 * counter is published with Atomics.store after the frame data is written.
 */
export const RING_FRAME = 3; // x, y, z

const HEADER_BYTES = 8; // [writeCount, readCount] Int32

export interface Ring {
  readonly buffer: SharedArrayBuffer | ArrayBuffer;
  readonly header: Int32Array;
  readonly data: Float32Array;
  readonly capacity: number;
  readonly mask: number;
}

export function createRing(capacity: number): Ring {
  if (!Number.isInteger(capacity) || capacity < 2 || (capacity & (capacity - 1)) !== 0) {
    throw new RangeError(`ring capacity must be a power of two >= 2, received ${capacity}`);
  }
  const bytes = HEADER_BYTES + capacity * RING_FRAME * 4;
  const buffer = typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
  return ringFromBuffer(buffer);
}

/** Attach to a buffer made by createRing (e.g. on the worklet side after postMessage). */
export function ringFromBuffer(buffer: SharedArrayBuffer | ArrayBuffer): Ring {
  const capacity = (buffer.byteLength - HEADER_BYTES) / (RING_FRAME * 4);
  return {
    buffer,
    header: new Int32Array(buffer, 0, 2),
    data: new Float32Array(buffer, HEADER_BYTES),
    capacity,
    mask: capacity - 1,
  };
}

/** Producer: append one frame. Allocation-free. */
export function ringWrite(ring: Ring, x: number, y: number, z: number): void {
  const w = Atomics.load(ring.header, 0);
  const o = (w & ring.mask) * RING_FRAME;
  ring.data[o] = x;
  ring.data[o + 1] = y;
  ring.data[o + 2] = z;
  Atomics.store(ring.header, 0, (w + 1) | 0);
}

/** Frames written since the consumer last read (capped at capacity). */
export function ringAvailable(ring: Ring): number {
  const diff = (Atomics.load(ring.header, 0) - Atomics.load(ring.header, 1)) | 0;
  return Math.min(Math.max(diff, 0), ring.capacity);
}

/**
 * Consumer: copy up to `max` of the newest unread frames, oldest first, into `out`
 * (x,y,z interleaved). Older unread frames are skipped. Returns frames copied.
 */
export function ringReadLatest(ring: Ring, out: Float32Array, max: number): number {
  const w = Atomics.load(ring.header, 0);
  const n = Math.min(ringAvailable(ring), max, Math.floor(out.length / RING_FRAME));
  for (let i = 0; i < n; i++) {
    const src = ((w - n + i) & ring.mask) * RING_FRAME;
    out[i * RING_FRAME] = ring.data[src]!;
    out[i * RING_FRAME + 1] = ring.data[src + 1]!;
    out[i * RING_FRAME + 2] = ring.data[src + 2]!;
  }
  Atomics.store(ring.header, 1, w);
  return n;
}

/**
 * Consumer: like ringReadLatest, but stops `delay` frames short of the newest one, so the
 * picture can wait for the sound card (output latency) and stay in step with what is heard.
 * Frames are never returned twice; if the reader has fallen more than `max` behind the
 * delayed point, the oldest are skipped.
 */
export function ringReadDelayed(ring: Ring, out: Float32Array, max: number, delay: number): number {
  const w = Atomics.load(ring.header, 0);
  const r = Atomics.load(ring.header, 1);
  const hold = Math.min(Math.max(0, Math.floor(delay)), ring.capacity >> 1);
  const end = (w - hold) | 0;
  const unread = (end - r) | 0;
  if (unread <= 0) return 0;
  const n = Math.min(unread, max, Math.floor(out.length / RING_FRAME), ring.capacity - hold);
  for (let i = 0; i < n; i++) {
    const src = ((end - n + i) & ring.mask) * RING_FRAME;
    out[i * RING_FRAME] = ring.data[src]!;
    out[i * RING_FRAME + 1] = ring.data[src + 1]!;
    out[i * RING_FRAME + 2] = ring.data[src + 2]!;
  }
  Atomics.store(ring.header, 1, end);
  return n;
}
