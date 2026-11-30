import { describe, expect, it } from 'vitest';
import { cube, defaultCamera, icosphere, lissajous, meshToOsci } from '@phosphor/core';
import { RING_FRAME, createRing, ringReadLatest, ringWrite, ringAvailable } from '../src/ring.js';
import { createVoice, renderVoice, setVoiceTable } from '../src/osci-dsp.js';
import { decodeWav, encodeWav } from '../src/wav.js';
import { renderOffline } from '../src/offline.js';

const cubeTable = () => meshToOsci(cube(1), defaultCamera(), { sampleRate: 48000, freqHz: 110 }).table;

describe('SharedArrayBuffer ring', () => {
  it('writes frames and reads back the latest window in order', () => {
    const ring = createRing(16);
    for (let i = 0; i < 10; i++) ringWrite(ring, i, -i, 1);
    expect(ringAvailable(ring)).toBe(10);
    const out = new Float32Array(4 * RING_FRAME);
    const n = ringReadLatest(ring, out, 4);
    expect(n).toBe(4);
    expect(Array.from(out.subarray(0, 3))).toEqual([6, -6, 1]);
    expect(Array.from(out.subarray(9, 12))).toEqual([9, -9, 1]);
  });
  it('overwrites the oldest frames when the consumer falls behind', () => {
    const ring = createRing(8);
    for (let i = 0; i < 20; i++) ringWrite(ring, i, 0, 1);
    const out = new Float32Array(8 * RING_FRAME);
    expect(ringReadLatest(ring, out, 100)).toBe(8);
    expect(out[0]).toBe(12);
    expect(out[7 * RING_FRAME]).toBe(19);
  });
  it('requires power-of-two capacity', () => {
    expect(() => createRing(10)).toThrow();
  });
});

describe('osci voice DSP', () => {
  it('plays a table at the requested frequency (one retrace per sr/f samples)', () => {
    const v = createVoice(48000);
    setVoiceTable(v, cubeTable(), 0);
    v.freqHz = 110;
    const n = 48000;
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    renderVoice(v, l, r, null, 0, n);
    // Retraces = number of phase wraps; 110 per second.
    expect(Math.abs(v.wraps - 110)).toBeLessThanOrEqual(1);
    for (const s of [...l, ...r]) {
      expect(Number.isFinite(s)).toBe(true);
      expect(Math.abs(s)).toBeLessThanOrEqual(1);
    }
  });
  it('crossfades between tables without clicks', () => {
    const v = createVoice(48000);
    setVoiceTable(v, cubeTable(), 0);
    v.freqHz = 110;
    const l = new Float32Array(4800);
    const r = new Float32Array(4800);
    renderVoice(v, l, r, null, 0, 2400);
    setVoiceTable(v, lissajous(436, 3, 2, Math.PI / 2, 0.9), 256);
    renderVoice(v, l, r, null, 2400, 2400);
    let maxStepAtSwitch = 0;
    for (let i = 2390; i < 2400 + 300; i++) maxStepAtSwitch = Math.max(maxStepAtSwitch, Math.abs(l[i]! - l[i - 1]!), Math.abs(r[i]! - r[i - 1]!));
    let maxStepSteady = 0;
    for (let i = 1; i < 2390; i++) maxStepSteady = Math.max(maxStepSteady, Math.abs(l[i]! - l[i - 1]!), Math.abs(r[i]! - r[i - 1]!));
    expect(maxStepAtSwitch).toBeLessThan(Math.max(0.1, maxStepSteady * 1.5));
  });
  it('writes Z (blanking) when asked', () => {
    const v = createVoice(48000);
    setVoiceTable(v, meshToOsci(icosphere(0), defaultCamera(), { sampleRate: 48000, freqHz: 110 }).table, 0);
    const z = new Float32Array(436);
    renderVoice(v, new Float32Array(436), new Float32Array(436), z, 0, 436);
    expect(Math.max(...z)).toBe(1);
  });
});

describe('WAV', () => {
  it('round-trips 24-bit PCM within quantisation error', () => {
    const a = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10) * 0.9);
    const b = Float32Array.from({ length: 1000 }, (_, i) => Math.cos(i / 10) * 0.9);
    const bytes = encodeWav({ channels: [a, b], sampleRate: 48000, format: 'pcm24' });
    const dec = decodeWav(bytes);
    expect(dec.sampleRate).toBe(48000);
    expect(dec.channels).toHaveLength(2);
    for (let i = 0; i < 1000; i++) expect(Math.abs(dec.channels[0]![i]! - a[i]!)).toBeLessThan(1e-6);
  });
  it('round-trips 32-bit float exactly and supports 2N channels', () => {
    const chans = Array.from({ length: 8 }, (_, c) => Float32Array.from({ length: 64 }, (_, i) => (c - 4 + i / 64) / 8));
    const dec = decodeWav(encodeWav({ channels: chans, sampleRate: 48000, format: 'float32' }));
    expect(dec.channels).toHaveLength(8);
    expect(Array.from(dec.channels[5]!)).toEqual(Array.from(chans[5]!));
  });
  it('clips out-of-range input instead of wrapping', () => {
    const dec = decodeWav(encodeWav({ channels: [Float32Array.of(2, -2)], sampleRate: 44100, format: 'pcm24' }));
    expect(dec.channels[0]![0]).toBeCloseTo(1, 5);
    expect(dec.channels[0]![1]).toBeCloseTo(-1, 5);
  });
  it('rejects mismatched channel lengths and bad rates', () => {
    expect(() => encodeWav({ channels: [new Float32Array(2), new Float32Array(3)], sampleRate: 48000, format: 'pcm24' })).toThrow();
    expect(() => encodeWav({ channels: [new Float32Array(2)], sampleRate: 0, format: 'pcm24' })).toThrow();
  });
});

describe('renderOffline', () => {
  it('renders the cube for 1 s as stereo XY inside the unit square', () => {
    const { left, right } = renderOffline({ table: cubeTable(), freqHz: 110, sampleRate: 48000, seconds: 1 });
    expect(left).toHaveLength(48000);
    const maxAbs = Math.max(...left.map(Math.abs), ...right.map(Math.abs));
    expect(maxAbs).toBeLessThanOrEqual(1);
    expect(maxAbs).toBeGreaterThan(0.2);
  });
});
