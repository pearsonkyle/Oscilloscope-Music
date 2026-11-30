import { describe, expect, it } from 'vitest';
import { applyPreset, demoProject, presetById } from '@phosphor/core';
import { renderLayerSignals } from '../src/layer-signals.js';
import { FrameRenderer } from '../src/frame-renderer.js';

const SR = 48000;

describe('multichannel export: one X/Y pair per layer', () => {
  const layers = applyPreset(demoProject(), presetById('warehouse')!).layers;
  it('each pair is exactly that layer\'s trace (its pattern, synth, size and place)', () => {
    const sig = renderLayerSignals(layers, { sampleRate: SR, bpm: 128, seconds: 0.5 });
    expect(sig.channels).toHaveLength(layers.length * 2);
    const r = new FrameRenderer(layers, { sampleRate: SR, fps: 50, bpm: 128 });
    let at = 0;
    for (let f = 0; at < SR * 0.5; f++) {
      const fr = r.renderFrame(f);
      for (let i = 0; i < fr.frames && at < SR * 0.5; i++, at++) {
        layers.forEach((l, li) => {
          const x = fr.xyz[li]![i * 3]!;
          const y = fr.xyz[li]![i * 3 + 1]!;
          // A silent layer rests at its place.
          expect(sig.channels[2 * li]![at]).toBeCloseTo(Number.isNaN(x) ? l.picture.x : x, 6);
          expect(sig.channels[2 * li + 1]![at]).toBeCloseTo(Number.isNaN(y) ? l.picture.y : y, 6);
        });
      }
    }
  });
  it('the pattern is in it: the kick pair pulses on the beat', () => {
    const sig = renderLayerSignals(layers, { sampleRate: SR, bpm: 128, seconds: 1 });
    const beat = Math.round((60 / 128) * SR);
    const k = sig.channels[0]!;
    const rms = (a: number, b: number) => Math.sqrt(k.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
    expect(rms(0, 2000)).toBeGreaterThan(3 * rms(beat - 3000, beat - 1000));
  });
  it('never contains NaN and stays within full scale', () => {
    const sig = renderLayerSignals(layers, { sampleRate: SR, bpm: 128, seconds: 0.3 });
    for (const c of sig.channels) expect(c.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
  });
});
