/** In-place iterative radix-2 FFT. re/im length must be a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * wr - im[b]! * wi;
        const xi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
      }
    }
  }
}

/**
 * Log-spaced band levels (0..1) of a block of audio, for a spectrum overlay.
 * Hann window, power-of-two FFT of the newest samples, dB mapped from -72..0 dBFS.
 */
export function spectrumBands(samples: Float32Array, sampleRate: number, bands: number, fMin = 30, fMax = 16000): number[] {
  let n = 1;
  while (n * 2 <= Math.min(samples.length, 4096)) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const off = samples.length - n;
  for (let i = 0; i < n; i++) re[i] = samples[off + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const out: number[] = [];
  const binHz = sampleRate / n;
  for (let b = 0; b < bands; b++) {
    const lo = fMin * Math.pow(fMax / fMin, b / bands);
    const hi = fMin * Math.pow(fMax / fMin, (b + 1) / bands);
    const k0 = Math.max(1, Math.floor(lo / binHz));
    const k1 = Math.min(n / 2, Math.max(k0 + 1, Math.ceil(hi / binHz)));
    let peak = 0;
    for (let k = k0; k < k1; k++) peak = Math.max(peak, Math.hypot(re[k]!, im[k]!));
    // Hann coherent gain is 0.5, so a full-scale sine peaks at n/4.
    const db = 20 * Math.log10(peak / (n / 4) + 1e-12);
    out.push(Math.min(1, Math.max(0, (db + 72) / 72)));
  }
  return out;
}
