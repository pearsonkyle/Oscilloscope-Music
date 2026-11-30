/** Per-segment GPU layout: x0, y0, x1, y1, z (brightness; 0 = blanked). */
export const SEG_STRIDE = 5;

/**
 * CPU staging buffer that turns a stream of XYZ frames into beam segments
 * (one per consecutive sample pair), keeping only the newest `capacity`.
 */
export class SegmentBuffer {
  readonly data: Float32Array;
  count = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastZ = 0;

  constructor(readonly capacity: number) {
    this.data = new Float32Array(capacity * SEG_STRIDE);
  }

  clear(): void {
    this.count = 0;
  }

  /**
   * Append frames (x,y,z interleaved). A non-finite frame lifts the pen: no segment is drawn
   * across it (scope-true layers only own the beam part of the time).
   */
  push(frames: Float32Array, n: number): void {
    const start = Math.max(0, n - this.capacity - 1);
    for (let i = start; i < n; i++) {
      const x = frames[i * 3]!;
      const y = frames[i * 3 + 1]!;
      const z = frames[i * 3 + 2]!;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        this.lastX = Number.NaN;
        continue;
      }
      if (Number.isFinite(this.lastX)) this.add(this.lastX, this.lastY, x, y, Math.min(this.lastZ, z));
      this.lastX = x;
      this.lastY = y;
      this.lastZ = z;
    }
  }

  private add(x0: number, y0: number, x1: number, y1: number, z: number): void {
    if (this.count === this.capacity) {
      this.data.copyWithin(0, SEG_STRIDE);
      this.count--;
    }
    const o = this.count * SEG_STRIDE;
    this.data[o] = x0;
    this.data[o + 1] = y0;
    this.data[o + 2] = x1;
    this.data[o + 3] = y1;
    this.data[o + 4] = z;
    this.count++;
  }
}

/** Phosphor persistence: fraction of last frame's glow that survives dt seconds. */
export function decayFactor(tauSec: number, dtSec: number): number {
  if (!(tauSec > 0)) return 0;
  return Math.min(1, Math.exp(-Math.max(0, dtSec) / tauSec));
}
