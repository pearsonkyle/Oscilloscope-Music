import { describe, expect, it } from 'vitest';
import { QualityGovernor, TIERS, detectTier, parseTier } from '../src/quality.js';

describe('detectTier', () => {
  it('maps device signals to a starting tier', () => {
    expect(detectTier({ hardwareConcurrency: 8, deviceMemory: 16, coarsePointer: false, screenWidth: 1920 })).toBe('high');
    expect(detectTier({ hardwareConcurrency: 4, coarsePointer: false, screenWidth: 1366 })).toBe('medium');
    expect(detectTier({ hardwareConcurrency: 8, deviceMemory: 8, coarsePointer: true, screenWidth: 390 })).toBe('medium');
    expect(detectTier({ hardwareConcurrency: 4, deviceMemory: 3, coarsePointer: true, screenWidth: 390 })).toBe('low');
    expect(detectTier({ hardwareConcurrency: 16, coarsePointer: false, screenWidth: 2560, saveData: true })).toBe('low');
  });
  it('treats missing signals conservatively but not pessimistically', () => {
    expect(detectTier({ coarsePointer: false, screenWidth: 1280 })).toBe('medium');
  });
});

describe('TIERS', () => {
  it('lower tiers never cost more than higher ones', () => {
    expect(TIERS.low.pixelRatioCap).toBeLessThanOrEqual(TIERS.medium.pixelRatioCap);
    expect(TIERS.medium.pixelRatioCap).toBeLessThanOrEqual(TIERS.high.pixelRatioCap);
    expect(TIERS.low.bufferScale).toBeLessThan(TIERS.high.bufferScale);
    expect(TIERS.low.bloom).toBe(false);
    expect(TIERS.high.bloom).toBe(true);
  });
});

describe('parseTier', () => {
  it('accepts only known tiers', () => {
    expect(parseTier('low')).toBe('low');
    expect(parseTier('HIGH')).toBe('high');
    expect(parseTier('ultra')).toBeNull();
    expect(parseTier(null)).toBeNull();
  });
});

const run = (g: QualityGovernor, fps: number, frames: number): string[] => {
  const changes: string[] = [];
  for (let i = 0; i < frames; i++) {
    const t = g.onFrame(1000 / fps);
    if (t) changes.push(t);
  }
  return changes;
};

describe('QualityGovernor', () => {
  it('steps down one tier at a time when fps stays low, with a cooldown', () => {
    const g = new QualityGovernor('high', { windowFrames: 30, cooldownFrames: 60 });
    expect(run(g, 30, 29)).toEqual([]);
    expect(run(g, 30, 1)).toEqual(['medium']);
    expect(run(g, 30, 59)).toEqual([]); // cooldown
    expect(run(g, 30, 31)).toEqual(['low']);
    expect(run(g, 30, 500)).toEqual([]); // floor
    expect(g.tier).toBe('low');
  });
  it('steps back up when there is sustained headroom, never above maxTier', () => {
    const g = new QualityGovernor('low', { windowFrames: 30, cooldownFrames: 30, maxTier: 'medium' });
    expect(run(g, 60, 60)).toEqual(['medium']);
    expect(run(g, 60, 500)).toEqual([]);
  });
  it('holds steady in the comfortable band', () => {
    const g = new QualityGovernor('medium', { windowFrames: 30, cooldownFrames: 30 });
    expect(run(g, 54, 600)).toEqual([]);
  });
  it('ignores long stalls (tab switch, GC) instead of downgrading', () => {
    const g = new QualityGovernor('high', { windowFrames: 30, cooldownFrames: 30 });
    for (let i = 0; i < 100; i++) expect(g.onFrame(i % 10 === 0 ? 2000 : 16.6)).toBeNull();
  });
  it('still decides quickly on very slow devices (time-bounded windows)', () => {
    const g = new QualityGovernor('high');
    // 3 fps: frame-count windows would take 30 s; time bounds make it ~1.5 s per decision.
    expect(run(g, 3, 40)).toEqual(['medium', 'low']);
  });
  it('can be locked to a tier', () => {
    const g = new QualityGovernor('high', { windowFrames: 10, locked: true });
    expect(run(g, 5, 200)).toEqual([]);
  });
});
