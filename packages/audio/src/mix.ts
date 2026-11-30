/**
 * Master bus for summed layers: gain, then a soft clipper that is linear up to ±0.5 and
 * never exceeds ±1, so stacked layers saturate gently instead of wrapping or clicking.
 */
export function mixSample(sum: number, gain: number): number {
  const x = sum * gain;
  const a = Math.abs(x);
  if (a <= 0.5) return x;
  const y = 0.5 + 0.5 * Math.tanh((a - 0.5) * 2);
  return x < 0 ? -y : y;
}
