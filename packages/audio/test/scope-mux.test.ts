import { describe, expect, it } from 'vitest';
import { applyPreset, demoProject, PRESETS, type Layer } from '@phosphor/core';
import { FrameRenderer } from '../src/frame-renderer.js';
import { createScopeMux, FLAG_IDLE, FLAG_WRAP, muxScope } from '../src/scope-mux.js';
import { renderScopeSignal } from '../src/scope-signal.js';
import { decodeWav, encodeWav } from '../src/wav.js';

const SR = 48000;

/** Two fake layers: constant positions, a wrap every `period` samples. */
function fake(value: number, period: number, n: number, idleFrom = n) {
  const vx = new Float32Array(n).fill(value);
  const vy = new Float32Array(n).fill(-value);
  const flag = new Uint8Array(n);
  for (let i = 0; i < n; i++) flag[i] = ((i + 1) % period === 0 ? FLAG_WRAP : 0) | (i >= idleFrom ? FLAG_IDLE : 0);
  return { vx, vy, flag };
}

describe('scope multiplexer', () => {
  it('draws one layer at a time and moves on when its shape has been traced once', () => {
    const n = 400;
    const layers = [fake(0.25, 100, n), fake(0.75, 50, n)];
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const owner = new Int8Array(n);
    muxScope(createScopeMux(), layers, [true, true], n, x, y, owner, 0, 1);
    expect([...owner.subarray(0, 100)].every((o) => o === 0)).toBe(true);
    expect([...owner.subarray(100, 150)].every((o) => o === 1)).toBe(true);
    expect(owner[150]).toBe(0);
    for (let i = 0; i < n; i++) {
      expect(x[i]).toBe(layers[owner[i]!]!.vx[i]);
      expect(y[i]).toBe(layers[owner[i]!]!.vy[i]);
    }
  });

  it('is independent of block size', () => {
    const n = 600;
    const layers = [fake(0.2, 70, n), fake(0.4, 31, n), fake(0.6, 113, n)];
    const run = (block: number) => {
      const m = createScopeMux();
      const x = new Float32Array(n);
      const y = new Float32Array(n);
      const owner = new Int8Array(n);
      for (let o = 0; o < n; o += block) {
        const k = Math.min(block, n - o);
        const part = layers.map((l) => ({ vx: l.vx.subarray(o, o + k), vy: l.vy.subarray(o, o + k), flag: l.flag.subarray(o, o + k) }));
        muxScope(m, part, [true, true, true], k, x, y, owner, o, 48);
      }
      return owner;
    };
    expect([...run(128)]).toEqual([...run(600)]);
  });

  it('skips hidden layers and layers with nothing to draw; all idle rests at the centre', () => {
    const n = 300;
    const layers = [fake(0.3, 50, n, 100), fake(0.6, 50, n, 200), fake(0.9, 50, n)];
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const owner = new Int8Array(n);
    muxScope(createScopeMux(), layers, [true, true, false], n, x, y, owner, 0, 1);
    expect(new Set(owner.subarray(0, 100))).toEqual(new Set([0, 1]));
    expect(new Set(owner.subarray(100, 200))).toEqual(new Set([1]));
    expect(new Set(owner.subarray(200))).toEqual(new Set([-1]));
    expect(x[250]).toBe(0);
  });
});

const sceneLayers = (): Layer[] => applyPreset(demoProject(), PRESETS[0]!).layers.slice(0, 4);

describe('scope-true rendering', () => {
  it('the soundtrack is the drawing: every sample is one layer’s picture point, the rest have the pen up', () => {
    const layers = sceneLayers();
    const r = new FrameRenderer(layers, { sampleRate: SR, fps: 30, bpm: 128, scope: true, scopeGain: 1 });
    const owned = layers.map(() => 0);
    for (let f = 0; f < 30; f++) {
      const fr = r.renderFrame(f);
      expect(fr.owner).not.toBeNull();
      for (let i = 0; i < fr.frames; i++) {
        const o = fr.owner![i]!;
        layers.forEach((_, li) => {
          const px = fr.xyz[li]![i * 3]!;
          if (li === o) {
            owned[li]!++;
            expect(px).toBe(fr.left[i]);
            expect(fr.xyz[li]![i * 3 + 1]).toBe(fr.right[i]);
          } else expect(Number.isNaN(px)).toBe(true);
        });
        expect(Math.abs(fr.left[i]!)).toBeLessThanOrEqual(1);
      }
    }
    // Every visible layer gets drawn within a second.
    layers.forEach((l, li) => expect(owned[li]! > 0).toBe(l.visible));
  });

  it('the exported WAV decodes to exactly the signal the video draws, at any frame rate', () => {
    const layers = sceneLayers();
    const sig = renderScopeSignal(layers, { sampleRate: SR, bpm: 128, seconds: 0.5 });
    expect(sig.x.length).toBe(SR / 2);
    const wav = decodeWav(encodeWav({ channels: [sig.x, sig.y], sampleRate: SR, format: 'float32' }));
    const r = new FrameRenderer(layers, { sampleRate: SR, fps: 25, bpm: 128, scope: true, scopeGain: 1 });
    let at = 0;
    for (let f = 0; at < sig.x.length; f++) {
      const fr = r.renderFrame(f);
      for (let i = 0; i < fr.frames && at < sig.x.length; i++, at++) {
        expect(wav.channels[0]![at]).toBe(fr.left[i]);
        expect(wav.channels[1]![at]).toBe(fr.right[i]);
        expect(sig.owner[at]).toBe(fr.owner![i]);
      }
    }
  });

  it('redraws every sounding layer at least 20 times a second (median) in every preset', () => {
    for (const p of PRESETS) {
      const layers = applyPreset(demoProject(), p).layers.slice(0, 4);
      const sig = renderScopeSignal(layers, { sampleRate: SR, bpm: p.bpm, seconds: 2 });
      const gaps: number[][] = layers.map(() => []);
      const last = layers.map(() => -1);
      let prev = -2;
      for (let i = 0; i < sig.owner.length; i++) {
        const o = sig.owner[i]!;
        if (o >= 0) {
          if (o !== prev && last[o]! >= 0) gaps[o]!.push(i - last[o]!);
          last[o] = i;
        }
        prev = o;
      }
      gaps.forEach((all, li) => {
        // A silent layer is not drawn at all, so only gaps inside a sounding stretch count.
        const g = all.filter((d) => d < 0.2 * SR).sort((a, b) => a - b);
        expect(g.length, `${p.id} layer ${li} is drawn`).toBeGreaterThan(2);
        expect(g[g.length >> 1]! / SR, `${p.id} layer ${li}`).toBeLessThan(1 / 20);
      });
    }
  });

  it('startSec skips ahead without changing the signal', () => {
    const layers = sceneLayers();
    const a = renderScopeSignal(layers, { sampleRate: SR, bpm: 128, seconds: 0.3 });
    const b = renderScopeSignal(layers, { sampleRate: SR, bpm: 128, seconds: 0.1, startSec: 0.2 });
    expect([...b.x]).toEqual([...a.x.subarray(9600)]);
  });

  it('solo renders one layer alone: the WAV is exactly that layer’s own picture, hidden or not', () => {
    const layers = sceneLayers().map((l, i) => (i === 2 ? { ...l, visible: false } : l));
    const solo = renderScopeSignal(layers, { sampleRate: SR, bpm: 128, seconds: 0.5, solo: 2 });
    expect(new Set(solo.owner).has(0)).toBe(false);
    expect([...new Set(solo.owner)].every((o) => o === 2 || o === -1)).toBe(true);
    expect(solo.owner.filter((o) => o === 2).length).toBeGreaterThan(SR / 4);
    // Same samples as that layer's continuous (studio) picture.
    const r = new FrameRenderer(layers.map((l, i) => ({ ...l, visible: i === 2 })), { sampleRate: SR, fps: 50, bpm: 128 });
    let at = 0;
    for (let f = 0; at < solo.x.length; f++) {
      const fr = r.renderFrame(f);
      for (let i = 0; i < fr.frames && at < solo.x.length; i++, at++) {
        if (solo.owner[at] !== 2) continue;
        expect(solo.x[at]).toBe(fr.xyz[2]![i * 3]);
        expect(solo.y[at]).toBe(fr.xyz[2]![i * 3 + 1]);
      }
    }
    expect(() => renderScopeSignal(layers, { sampleRate: SR, bpm: 128, seconds: 0.1, solo: 9 })).toThrow(RangeError);
  });
});
