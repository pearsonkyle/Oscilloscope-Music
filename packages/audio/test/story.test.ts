import { describe, expect, it } from 'vitest';
import { demoProject, emptyStory, newSection, storyLayersAt, type Project } from '@phosphor/core';
import { FrameRenderer } from '../src/frame-renderer.js';
import { renderScopeSignal } from '../src/scope-signal.js';

/** Two 1-bar sections at 120 BPM (2 s each): vocals hidden, then everything. */
const project = (): Project => {
  const p = demoProject();
  return {
    ...p,
    bpm: 120,
    story: {
      ...emptyStory(),
      sections: [
        { ...newSection('a', 'intro', 1), layers: { layer_vocals: { visible: false } } },
        { ...newSection('b', 'drop', 1), transition: 'cut' },
      ],
    },
  };
};

describe('Story Mode in the offline renderer', () => {
  it('the scope-true signal follows the sections: a hidden layer never holds the beam', () => {
    const p = project();
    const vocals = p.layers.findIndex((l) => l.id === 'layer_vocals');
    const sig = renderScopeSignal(p.layers, { sampleRate: 48000, bpm: p.bpm, seconds: 4, layersAt: (s) => storyLayersAt(p, s).layers });
    const share = (from: number, to: number) => {
      let n = 0;
      for (let i = from * 48000; i < to * 48000; i++) if (sig.owner[i] === vocals) n++;
      return n / ((to - from) * 48000);
    };
    expect(share(0, 1.9)).toBe(0);
    expect(share(2.1, 4)).toBeGreaterThan(0.05);
  });

  it('reports the story state of each frame for the picture', () => {
    const p = project();
    const r = new FrameRenderer(p.layers, { sampleRate: 48000, fps: 30, bpm: p.bpm, layersAt: (s) => storyLayersAt(p, s).layers });
    const first = r.renderFrame(0);
    expect(first.layers.find((l) => l.id === 'layer_vocals')!.visible).toBe(false);
    expect(first.active[2]).toBe(false);
    let f = first;
    for (let i = 1; i <= 75; i++) f = r.renderFrame(i);
    expect(f.layers.find((l) => l.id === 'layer_vocals')!.visible).toBe(true);
    expect(f.active[2]).toBe(true);
  });

  it('a layer switched on at a section boundary does not click (studio mix)', () => {
    const p = project();
    const r = new FrameRenderer(p.layers, { sampleRate: 48000, fps: 30, bpm: p.bpm, gain: 0.5, layersAt: (s) => storyLayersAt(p, s).layers });
    // Compare the largest step across the boundary with the largest step elsewhere.
    let prev = 0;
    let atSwitch = 0;
    let elsewhere = 0;
    for (let i = 0; i < 90; i++) {
      const fr = r.renderFrame(i);
      for (let k = 0; k < fr.frames; k++) {
        const t = (i * 1600 + k) / 48000;
        const d = Math.abs(fr.left[k]! - prev);
        prev = fr.left[k]!;
        if (Math.abs(t - 2) < 0.01) atSwitch = Math.max(atSwitch, d);
        else elsewhere = Math.max(elsewhere, d);
      }
    }
    expect(atSwitch).toBeLessThanOrEqual(elsewhere + 1e-6);
  });

  it('a solo export keeps its layer on screen whatever the story says', () => {
    const p = project();
    const vocals = p.layers.findIndex((l) => l.id === 'layer_vocals');
    const sig = renderScopeSignal(p.layers, { sampleRate: 48000, bpm: p.bpm, seconds: 1, solo: vocals, layersAt: (s) => storyLayersAt(p, s).layers });
    expect(sig.owner.some((o) => o === vocals)).toBe(true);
  });

  it('layersAt must keep the layer count', () => {
    const p = project();
    const r = new FrameRenderer(p.layers, { sampleRate: 48000, fps: 30, layersAt: () => p.layers.slice(1) });
    expect(() => r.renderFrame(0)).toThrow(RangeError);
  });
});
