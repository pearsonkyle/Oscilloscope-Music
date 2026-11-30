/**
 * Offline analysis of an imported track: four band envelopes over time (kick, bass, mid,
 * high) and a tempo estimate. Pure and deterministic; the shapes follow these envelopes.
 */
export const BANDS = { kick: 0, bass: 1, mid: 2, high: 3 } as const;
export type BandName = keyof typeof BANDS;

export interface TrackAnalysis {
  /** Seconds between envelope points. */
  readonly hopSec: number;
  /** Four envelopes, 0..1, one value per hop. */
  readonly bands: readonly Float32Array[];
  /** Estimated tempo, 0 when none was found. */
  readonly bpm: number;
  readonly durationSec: number;
}

/** [low, high] edges in Hz. */
const EDGES: readonly (readonly [number, number])[] = [
  [30, 110],
  [110, 320],
  [320, 3200],
  [5000, 16000],
];
const HOP_HZ = 100;

/** One-pole low-pass coefficient for a cutoff. */
const lp = (hz: number, sr: number): number => 1 - Math.exp((-2 * Math.PI * hz) / sr);

/** RMS per hop of a band-passed signal (two cascaded one-poles each side: cheap and stable). */
function bandRms(x: Float32Array, sr: number, lo: number, hi: number, hop: number): Float32Array {
  const n = Math.floor(x.length / hop);
  const out = new Float32Array(n);
  const a = lp(hi, sr);
  const b = lp(lo, sr);
  let l1 = 0;
  let l2 = 0;
  let h1 = 0;
  let h2 = 0;
  for (let f = 0; f < n; f++) {
    let sum = 0;
    const o = f * hop;
    for (let i = 0; i < hop; i++) {
      const s = x[o + i]!;
      l1 += (s - l1) * a;
      l2 += (l1 - l2) * a;
      h1 += (l2 - h1) * b;
      h2 += (h1 - h2) * b;
      const v = l2 - h2;
      sum += v * v;
    }
    out[f] = Math.sqrt(sum / hop);
  }
  return out;
}

/**
 * Scale to 0..1, then smooth: instant attack, ~120 ms release. The reference is the 95th
 * percentile (so one loud moment does not flatten the rest), but never below half the peak
 * (so sparse hits, like hats, are not blown up from the noise floor).
 */
function shape(env: Float32Array): Float32Array {
  const sorted = Float32Array.from(env).sort();
  const ref = Math.max(sorted[Math.floor(sorted.length * 0.95)] ?? 0, 0.5 * (sorted[sorted.length - 1] ?? 0));
  if (ref < 1e-5) return new Float32Array(env.length);
  const out = new Float32Array(env.length);
  const release = Math.exp(-1 / (0.12 * HOP_HZ));
  let y = 0;
  for (let i = 0; i < env.length; i++) {
    const v = Math.min(1, env[i]! / ref);
    y = v > y ? v : y * release + v * (1 - release);
    out[i] = y;
  }
  return out;
}

/** Tempo from the autocorrelation of onset strength (rises in the raw envelopes), 70..180 BPM. */
function estimateBpm(raw: readonly Float32Array[]): number {
  const n = raw[0]!.length;
  const onset = new Float32Array(n);
  for (const env of raw) {
    let peak = 0;
    for (const v of env) peak = Math.max(peak, v);
    if (peak < 1e-5) continue;
    for (let i = 1; i < n; i++) onset[i]! += Math.max(0, env[i]! - env[i - 1]!) / peak;
  }
  let energy = 0;
  for (const v of onset) energy += v * v;
  if (energy < 1e-6) return 0;
  const score = (lag: number): number => {
    const i0 = Math.floor(lag);
    const t = lag - i0;
    let s = 0;
    for (let i = 0; i + i0 + 1 < n; i++) s += onset[i]! * (onset[i + i0]! * (1 - t) + onset[i + i0 + 1]! * t);
    return s / (n - i0);
  };
  let best = 0;
  let bestBpm = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * HOP_HZ;
    // A real beat also correlates at two and four beats.
    const s = score(lag) + 0.5 * score(lag * 2) + 0.25 * score(lag * 4);
    if (s > best) {
      best = s;
      bestBpm = bpm;
    }
  }
  return Math.round(bestBpm);
}

export function analyzeTrack(mono: Float32Array, sampleRate: number): TrackAnalysis {
  const hop = Math.round(sampleRate / HOP_HZ);
  const raw = EDGES.map(([lo, hi]) => bandRms(mono, sampleRate, lo, hi, hop));
  return { hopSec: hop / sampleRate, bands: raw.map(shape), bpm: estimateBpm(raw), durationSec: mono.length / sampleRate };
}

/** Band levels at a time, linearly interpolated; zeros outside the track. */
export function bandsAt(a: TrackAnalysis, seconds: number): number[] {
  const f = seconds / a.hopSec;
  const i = Math.floor(f);
  const t = f - i;
  return a.bands.map((b) => (i < 0 || i >= b.length ? 0 : b[i]! * (1 - t) + (b[i + 1] ?? b[i]!) * t));
}
