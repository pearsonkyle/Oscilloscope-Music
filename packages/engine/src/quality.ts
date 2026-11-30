/** Render-quality tiers and an fps-driven governor (pure; no DOM). */
export type Tier = 'low' | 'medium' | 'high';
export const TIER_ORDER: readonly Tier[] = ['low', 'medium', 'high'];

export interface TierSettings {
  /** Max device-pixel ratio for the canvas. */
  readonly pixelRatioCap: number;
  /** Persistence buffer resolution relative to the canvas. */
  readonly bufferScale: number;
  readonly bloom: boolean;
}

/** Cost knobs per tier, lowered in the order the design guide asks (buffers first). */
export const TIERS: Record<Tier, TierSettings> = {
  high: { pixelRatioCap: 2, bufferScale: 1, bloom: true },
  medium: { pixelRatioCap: 1.5, bufferScale: 0.75, bloom: true },
  low: { pixelRatioCap: 1, bufferScale: 0.5, bloom: false },
};

export interface DeviceSignals {
  readonly hardwareConcurrency?: number;
  /** navigator.deviceMemory in GB (Chromium only). */
  readonly deviceMemory?: number;
  /** matchMedia('(pointer: coarse)'): phones and tablets. */
  readonly coarsePointer: boolean;
  readonly screenWidth: number;
  /** navigator.connection.saveData */
  readonly saveData?: boolean;
}

/** Starting tier from device hints; the governor corrects it from measured fps. */
export function detectTier(d: DeviceSignals): Tier {
  if (d.saveData) return 'low';
  const cores = d.hardwareConcurrency ?? 4;
  const mem = d.deviceMemory ?? 4;
  if (d.coarsePointer) return cores <= 4 || mem <= 3 ? 'low' : 'medium';
  if (cores <= 4 || mem <= 4 || d.hardwareConcurrency === undefined) return 'medium';
  return 'high';
}

export function parseTier(v: string | null | undefined): Tier | null {
  const t = (v ?? '').toLowerCase();
  return (TIER_ORDER as readonly string[]).includes(t) ? (t as Tier) : null;
}

export interface GovernorOptions {
  /** Step down when the window's average fps is below this. Default 48. */
  readonly downFps?: number;
  /** Step up when the window's average fps is above this. Default 58. */
  readonly upFps?: number;
  /** Frames per decision window. Default 90 (~1.5 s at 60 fps). */
  readonly windowFrames?: number;
  /** Frames to wait after a change before measuring again. Default 180. */
  readonly cooldownFrames?: number;
  /** A window also closes after this much time, so very slow devices still get decisions. Default 1500. */
  readonly windowMs?: number;
  /** Cooldown also ends after this much time. Default 3000. */
  readonly cooldownMs?: number;
  readonly maxTier?: Tier;
  /** Never change tier (user forced one). */
  readonly locked?: boolean;
}

/** Longer frames are tab switches or debugger pauses, not load: ignore them. */
const STALL_MS = 1000;

/**
 * Hysteresis controller: one tier per decision, a cooldown after every change, and
 * stalls (tab switches, GC pauses) ignored so they don't trigger downgrades.
 */
export class QualityGovernor {
  private sum = 0;
  private count = 0;
  private cooldown = 0;
  private cooldownElapsed = 0;
  private readonly o: Required<Omit<GovernorOptions, 'maxTier'>> & { maxTier: Tier };

  constructor(
    public tier: Tier,
    opts: GovernorOptions = {},
  ) {
    this.o = {
      downFps: opts.downFps ?? 48,
      upFps: opts.upFps ?? 58,
      windowFrames: opts.windowFrames ?? 90,
      cooldownFrames: opts.cooldownFrames ?? 180,
      windowMs: opts.windowMs ?? 1500,
      cooldownMs: opts.cooldownMs ?? 3000,
      maxTier: opts.maxTier ?? 'high',
      locked: opts.locked ?? false,
    };
  }

  /** Feed one frame time; returns the new tier when it changes, else null. */
  onFrame(dtMs: number): Tier | null {
    if (this.o.locked || !(dtMs > 0) || dtMs > STALL_MS) return null;
    if (this.cooldown > 0) {
      this.cooldown--;
      this.cooldownElapsed += dtMs;
      if (this.cooldownElapsed >= this.o.cooldownMs) this.cooldown = 0;
      return null;
    }
    this.sum += dtMs;
    if (++this.count < this.o.windowFrames && this.sum < this.o.windowMs) return null;
    const fps = (1000 * this.count) / this.sum;
    this.sum = 0;
    this.count = 0;
    const i = TIER_ORDER.indexOf(this.tier);
    const max = TIER_ORDER.indexOf(this.o.maxTier);
    let next = i;
    if (fps < this.o.downFps && i > 0) next = i - 1;
    else if (fps > this.o.upFps && i < max) next = i + 1;
    if (next === i) return null;
    this.tier = TIER_ORDER[next]!;
    this.cooldown = this.o.cooldownFrames;
    this.cooldownElapsed = 0;
    return this.tier;
  }
}
