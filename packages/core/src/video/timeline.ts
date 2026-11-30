/** Number of video frames for a duration (rounded to the nearest frame). */
export const frameCount = (seconds: number, fps: number): number => Math.max(1, Math.round(seconds * fps));

/**
 * Audio samples [start, end) that belong to video frame i. Boundaries are rounded from the
 * exact frame time, so ranges are contiguous and never drift, even when sr/fps is fractional.
 */
export function frameSampleRange(i: number, fps: number, sampleRate: number): [number, number] {
  return [Math.round((i * sampleRate) / fps), Math.round(((i + 1) * sampleRate) / fps)];
}
