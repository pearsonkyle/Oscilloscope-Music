/** Rolling frame-time meter for the FPS overlay and benchmark logging. */
export class FpsMeter {
  private readonly times: number[] = [];
  constructor(private readonly window = 120) {}

  tick(dtMs: number): void {
    this.times.push(dtMs);
    if (this.times.length > this.window) this.times.shift();
  }

  get fps(): number {
    if (this.times.length === 0) return 0;
    const avg = this.times.reduce((s, t) => s + t, 0) / this.times.length;
    return avg > 0 ? 1000 / avg : 0;
  }

  /** 1% low FPS (worst frame time in window). */
  get low(): number {
    if (this.times.length === 0) return 0;
    return 1000 / Math.max(...this.times);
  }
}
