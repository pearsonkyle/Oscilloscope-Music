import { describe, expect, it } from 'vitest';
import { composeStill, crc32, encodePng, rasterizeScope, scopeMetrics, toBase64 } from '../src/scope/index.js';
import { CommandBus, memoryStore } from '../src/commands/bus.js';
import { demoProject } from '../src/project/schema.js';
import { coreTools, createRegistry, ToolError, type ScopeRender } from '../src/tools/index.js';

// Core has no Node typings (it is DOM- and Node-free); the tests borrow zlib to check the PNG.
const zlibName = 'node:zlib';
const { inflateSync } = (await import(/* @vite-ignore */ zlibName)) as { inflateSync: (b: Uint8Array) => Uint8Array };
const platformBase64 = (b: Uint8Array): string => (globalThis as unknown as { btoa: (s: string) => string }).btoa(String.fromCharCode(...b));

/** Minimal PNG reader for the tests: returns size and raw RGB rows. */
function readPng(png: Uint8Array) {
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let o = 8;
  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const body = png.subarray(o + 8, o + 8 + len);
    expect(v.getUint32(o + 8 + len)).toBe(crc32(png.subarray(o + 4, o + 8 + len)));
    if (type === 'IHDR') {
      width = v.getUint32(o + 8);
      height = v.getUint32(o + 12);
      expect([body[8], body[9]]).toEqual([8, 2]);
    }
    if (type === 'IDAT') idat.push(body);
    o += 12 + len;
  }
  expect(idat.length).toBe(1);
  const raw = inflateSync(idat[0]!);
  expect(raw.length).toBe(height * (1 + width * 3));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (1 + width * 3)]).toBe(0);
    rgb.set(raw.subarray(y * (1 + width * 3) + 1, (y + 1) * (1 + width * 3)), y * width * 3);
  }
  return { width, height, rgb };
}

const circle = (n: number, r: number, cx = 0, cy = 0) => {
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = cx + r * Math.cos((2 * Math.PI * i * 100) / n);
    y[i] = cy + r * Math.sin((2 * Math.PI * i * 100) / n);
  }
  return { x, y };
};

describe('PNG encoder', () => {
  it('round-trips through a real inflater and compresses flat areas', () => {
    const w = 64;
    const h = 48;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < 300; i++) rgb[(i * 7919) % rgb.length] = (i * 31) & 255;
    const png = encodePng(rgb, w, h);
    const back = readPng(png);
    expect(back.width).toBe(w);
    expect(back.height).toBe(h);
    expect([...back.rgb]).toEqual([...rgb]);
    expect(png.length).toBeLessThan(rgb.length / 3);
  });

  it('rejects sizes that do not match the pixel data', () => {
    expect(() => encodePng(new Uint8Array(10), 4, 4)).toThrow(RangeError);
  });

  it('base64 matches the platform encoder', () => {
    const bytes = Uint8Array.from({ length: 301 }, (_, i) => (i * 37) & 255);
    expect(toBase64(bytes)).toBe(platformBase64(bytes));
  });
});

describe('scope rasteriser', () => {
  it('lights the pixels the beam passes over, with +Y up, and leaves the rest dark', () => {
    const { x, y } = circle(4800, 0.5);
    const size = 128;
    const img = rasterizeScope(x, y, { size });
    const lum = (px: number, py: number) => img[(py * size + px) * 3 + 1]!;
    expect(lum(Math.round(size / 2 + 0.5 * (size / 2) * 0.92), size / 2)).toBeGreaterThan(120);
    expect(lum(size / 2, size / 2)).toBeLessThan(10);
    expect(lum(2, 2)).toBeLessThan(10);
    // A dot above centre lands in the top half.
    const up = rasterizeScope(new Float32Array(100).fill(0), new Float32Array(100).fill(0.5), { size });
    let top = 0;
    let bottom = 0;
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const v = up[(py * size + px) * 3 + 1]!;
        if (py < size / 2) top += v;
        else bottom += v;
      }
    }
    expect(top).toBeGreaterThan(0);
    expect(bottom).toBe(0);
  });

  it('a fast jump between shapes is much fainter than the shapes', () => {
    const n = 4800;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const owner = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const right = Math.floor(i / 480) % 2 === 1;
      const a = (2 * Math.PI * i) / 96;
      x[i] = (right ? 0.6 : -0.6) + 0.2 * Math.cos(a);
      y[i] = 0.2 * Math.sin(a);
      owner[i] = right ? 1 : 0;
    }
    const size = 128;
    const img = rasterizeScope(x, y, { size, owner, colors: ['#ff0000', '#0000ff'] });
    const at = (sx: number, sy: number, c: number) => img[(Math.round(size / 2 - sy * (size / 2) * 0.92) * size + Math.round(size / 2 + sx * (size / 2) * 0.92)) * 3 + c]!;
    expect(at(-0.6, 0.2, 0)).toBeGreaterThan(100); // left circle, red
    expect(at(0.6, 0.2, 2)).toBeGreaterThan(100); // right circle, blue
    expect(at(0.6, 0.2, 0)).toBeLessThan(40);
    expect(Math.max(at(0, 0, 0), at(0, 0, 2))).toBeLessThan(at(-0.6, 0.2, 0) / 2);
  });
});

describe('scope metrics', () => {
  it('reports level, offset, bounding box, layer share and refresh rate', () => {
    const { x, y } = circle(48000, 0.4, 0.1, -0.2);
    const owner = new Int8Array(48000);
    for (let i = 0; i < owner.length; i++) owner[i] = Math.floor(i / 480) % 2;
    const m = scopeMetrics(x, y, owner, 2, 48000);
    expect(m.peak).toBeCloseTo(0.6, 2);
    expect(m.dcX).toBeCloseTo(0.1, 2);
    expect(m.dcY).toBeCloseTo(-0.2, 2);
    expect(m.bbox.minX).toBeCloseTo(-0.3, 2);
    expect(m.bbox.maxY).toBeCloseTo(0.2, 2);
    expect(m.layerShare[0]).toBeCloseTo(0.5, 2);
    expect(m.refreshHz[1]).toBeCloseTo(50, 0);
    expect(m.clipped).toBe(0);
    expect(m.coverage).toBeGreaterThan(0.01);
    expect(m.coverage).toBeLessThan(0.5);
  });
});

describe('still for the assistant', () => {
  it('is a PNG with the XY picture above the two waveforms', () => {
    const { x, y } = circle(9600, 0.5);
    const still = composeStill({ x, y, owner: new Int8Array(9600), sampleRate: 48000 }, { size: 256, colors: ['#39ff88'] });
    const img = readPng(still.png);
    expect(img.width).toBe(256);
    expect(img.height).toBe(still.height);
    expect(still.height).toBeGreaterThan(256);
    let lit = 0;
    for (let i = 256 * 256 * 3; i < img.rgb.length; i++) if (img.rgb[i]! > 80) lit++;
    expect(lit).toBeGreaterThan(200); // waveform strip is drawn
    expect(still.metrics.peak).toBeCloseTo(0.5, 2);
  });
});

describe('scope tools', () => {
  const setup = (renderScope?: ScopeRender) => {
    const bus = new CommandBus(memoryStore(demoProject()));
    return { bus, reg: createRegistry(coreTools), ctx: { bus, ...(renderScope ? { renderScope } : {}) } };
  };
  const fakeRender: ScopeRender = (layers, o) => {
    const n = Math.round(o.seconds * o.sampleRate);
    const { x, y } = circle(n, 0.5);
    return { x, y, owner: new Int8Array(n).fill(layers.length - 1), sampleRate: o.sampleRate };
  };

  it('scope_set_signal switches between scope-true and studio, undoably', () => {
    const { bus, reg, ctx } = setup();
    expect(bus.state.signal).toBe('studio');
    const out = reg.call(ctx, 'scope_set_signal', { mode: 'scope' });
    expect(bus.state.signal).toBe('scope');
    expect(out.historyId).toBeDefined();
    bus.undo();
    expect(bus.state.signal).toBe('studio');
    expect(() => reg.call(ctx, 'scope_set_signal', { mode: 'loud' })).toThrow(ToolError);
  });

  it('scope_still returns a PNG image and metrics from the host renderer', () => {
    const { reg, ctx } = setup(fakeRender);
    const out = reg.call(ctx, 'scope_still', { atSec: 1, windowMs: 100, size: 256 });
    expect(out.image?.mime).toBe('image/png');
    expect(out.image!.base64.length).toBeGreaterThan(500);
    expect(out.image!.base64.length).toBeLessThan(400_000);
    const r = out.result as { metrics: { peak: number }; windowMs: number; signal: string };
    expect(r.metrics.peak).toBeCloseTo(0.5, 2);
    expect(r.windowMs).toBe(100);
    expect(out.historyId).toBeUndefined();
  });

  it('scope_still explains itself when the host cannot render or args are out of range', () => {
    const { reg, ctx } = setup();
    expect(() => reg.call(ctx, 'scope_still', {})).toThrow(/cannot render/i);
    const withRender = setup(fakeRender);
    expect(() => withRender.reg.call(withRender.ctx, 'scope_still', { windowMs: 99999 })).toThrow(ToolError);
  });

  it('scope_still can draw one layer alone, and rejects unknown layers', () => {
    const seen: (number | undefined)[] = [];
    const { reg, ctx, bus } = setup((layers, o) => {
      seen.push(o.solo);
      return fakeRender(layers, o);
    });
    const id = bus.state.layers[1]!.id;
    const out = reg.call(ctx, 'scope_still', { layerId: id });
    expect(seen).toEqual([1]);
    expect((out.result as { layerId: string }).layerId).toBe(id);
    expect(() => reg.call(ctx, 'scope_still', { layerId: 'nope' })).toThrow(/No layer/);
  });
});
