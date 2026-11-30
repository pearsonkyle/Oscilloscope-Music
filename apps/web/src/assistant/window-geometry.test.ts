import { describe, expect, it } from 'vitest';
import { clampRect, defaultRect, MIN_SIZE, parseRect, resizeRect, moveRect, sheetHeight } from './window-geometry';

const vp = { width: 1280, height: 720 };

describe('assistant window geometry', () => {
  it('default sits bottom-right with a margin and a compact size', () => {
    const r = defaultRect(vp);
    expect(r.width).toBe(380);
    expect(r.height).toBe(520);
    expect(r.x + r.width).toBe(1280 - 16);
    expect(r.y + r.height).toBe(720 - 16);
  });

  it('default shrinks to fit a small viewport', () => {
    const r = defaultRect({ width: 500, height: 400 });
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(500);
    expect(r.y + r.height).toBeLessThanOrEqual(400);
  });

  it('clamp keeps the window fully on screen and at least the minimum size', () => {
    expect(clampRect({ x: -50, y: -20, width: 10, height: 10 }, vp)).toEqual({ x: 0, y: 0, width: MIN_SIZE.width, height: MIN_SIZE.height });
    expect(clampRect({ x: 1200, y: 700, width: 380, height: 520 }, vp)).toEqual({ x: 900, y: 200, width: 380, height: 520 });
    expect(clampRect({ x: 0, y: 0, width: 5000, height: 5000 }, vp)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });

  it('move applies a pointer delta, then clamps', () => {
    const r = defaultRect(vp);
    expect(moveRect(r, { dx: -100, dy: -50 }, vp)).toEqual({ ...r, x: r.x - 100, y: r.y - 50 });
    expect(moveRect(r, { dx: 500, dy: 500 }, vp)).toEqual({ ...r, x: 1280 - 380, y: 720 - 520 });
  });

  it('resize from the top-left corner keeps the bottom-right corner fixed', () => {
    const r = defaultRect(vp);
    const out = resizeRect(r, { dx: -40, dy: -60 }, vp);
    expect(out.x + out.width).toBe(r.x + r.width);
    expect(out.y + out.height).toBe(r.y + r.height);
    expect(out.width).toBe(r.width + 40);
    expect(out.height).toBe(r.height + 60);
    const tiny = resizeRect(r, { dx: 1000, dy: 1000 }, vp);
    expect(tiny.width).toBe(MIN_SIZE.width);
    expect(tiny.height).toBe(MIN_SIZE.height);
    expect(tiny.x + tiny.width).toBe(r.x + r.width);
  });

  it('parseRect rejects junk from storage', () => {
    expect(parseRect('{"x":1,"y":2,"width":300,"height":400}')).toEqual({ x: 1, y: 2, width: 300, height: 400 });
    expect(parseRect('{"x":"a"}')).toBeNull();
    expect(parseRect('not json')).toBeNull();
    expect(parseRect(null)).toBeNull();
    expect(parseRect('{"x":1e999,"y":2,"width":300,"height":400}')).toBeNull();
  });

  it('phone sheet height is clamped between 35% and 92% of the viewport', () => {
    expect(sheetHeight(0.6, 844)).toBe(Math.round(0.6 * 844));
    expect(sheetHeight(0.1, 844)).toBe(Math.round(0.35 * 844));
    expect(sheetHeight(2, 844)).toBe(Math.round(0.92 * 844));
  });
});
