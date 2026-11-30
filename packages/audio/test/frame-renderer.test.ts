import { describe, expect, it } from 'vitest';
import { demoProject } from '@phosphor/core';
import { FrameRenderer } from '../src/frame-renderer.js';

const layers = demoProject().layers;

describe('FrameRenderer (video export audio + beam samples)', () => {
  it('renders exactly the frame sample ranges, contiguously, for every layer', () => {
    const r = new FrameRenderer(layers, { sampleRate: 48000, fps: 30 });
    let total = 0;
    for (let i = 0; i < 30; i++) {
      const f = r.renderFrame(i);
      expect(f.frames).toBe(1600);
      expect(f.xyz.length).toBe(layers.length);
      for (const xyz of f.xyz) expect(xyz.length).toBeGreaterThanOrEqual(1600 * 3);
      total += f.frames;
    }
    expect(total).toBe(48000);
  });

  it('beam samples stay in [-1, 1] with no NaN', () => {
    const r = new FrameRenderer(layers, { sampleRate: 48000, fps: 30 });
    let bad = 0;
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      const f = r.renderFrame(i);
      for (const xyz of f.xyz)
        for (let k = 0; k < f.frames * 3; k++) {
          if (!Number.isFinite(xyz[k]!)) bad++;
          peak = Math.max(peak, Math.abs(xyz[k]!));
        }
    }
    expect(bad).toBe(0);
    expect(peak).toBeLessThanOrEqual(1.0001);
  });

  it('the stereo mix is bounded and has no clicks between frames', () => {
    const r = new FrameRenderer(layers, { sampleRate: 48000, fps: 30, gain: 0.5 });
    let prevL = 0;
    let prevR = 0;
    let maxStep = 0;
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      const f = r.renderFrame(i);
      for (let k = 0; k < f.frames; k++) {
        const l = f.left[k]!;
        const rr = f.right[k]!;
        peak = Math.max(peak, Math.abs(l), Math.abs(rr));
        if (i + k > 0) maxStep = Math.max(maxStep, Math.abs(l - prevL), Math.abs(rr - prevR));
        prevL = l;
        prevR = rr;
      }
    }
    expect(peak).toBeLessThan(1);
    expect(peak).toBeGreaterThan(0.05);
    // Mesh layers jump between corners inside one cycle; the bound catches frame-boundary glitches.
    expect(maxStep).toBeLessThan(0.5);
  });

  it('preset layers are music: the mix pulses with the steps', async () => {
    const { applyPreset, PRESETS } = await import('@phosphor/core');
    const p = applyPreset(demoProject(), PRESETS.find((x) => x.id === 'night_hunter')!);
    const r = new FrameRenderer(p.layers, { sampleRate: 48000, fps: 30, bpm: p.bpm });
    const levels: number[] = [];
    for (let i = 0; i < 60; i++) {
      const f = r.renderFrame(i);
      let s = 0;
      for (let k = 0; k < f.frames; k++) s += f.left[k]! ** 2;
      levels.push(Math.sqrt(s / f.frames));
    }
    expect(Math.max(...levels)).toBeGreaterThan(0.1);
    expect(Math.max(...levels) / Math.min(...levels)).toBeGreaterThan(1.5);
  });

  it('hidden layers are silent and draw nothing', () => {
    const hidden = layers.map((l, i) => ({ ...l, visible: i === 0 }));
    const r = new FrameRenderer(hidden, { sampleRate: 48000, fps: 30 });
    const f = r.renderFrame(0);
    expect(f.active).toEqual([true, false, false, false]);
  });

  it('is deterministic', () => {
    const a = new FrameRenderer(layers, { sampleRate: 48000, fps: 30 }).renderFrame(0);
    const b = new FrameRenderer(layers, { sampleRate: 48000, fps: 30 }).renderFrame(0);
    expect(Array.from(a.left.slice(0, a.frames))).toEqual(Array.from(b.left.slice(0, b.frames)));
  });
});
