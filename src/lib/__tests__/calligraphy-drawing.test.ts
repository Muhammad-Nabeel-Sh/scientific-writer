import { describe, it, expect } from 'vitest';
import { drawBounds, simplifyDraw, strokeHit, strokeOutline, type DrawPoint } from '$lib/calligraphy/drawing';

const pts = (values: [number, number, number][]): DrawPoint[] => values.map(([x, y, pressure]) => ({ x, y, pressure }));

describe('freehand drawing (CL24)', () => {
  it('simplifies dense samples and keeps the strongest pressure', () => {
    const out = simplifyDraw(pts([[0, 0, 0.2], [0.1, 0, 0.8], [20, 0, 0.4], [20.1, 0, 0.4]]), 1);
    expect(out).toHaveLength(2);
    expect(out[0].pressure).toBe(0.8);
  });

  it('makes a filled outline, with pressure changing the ribbon width', () => {
    const thin = strokeOutline(pts([[0, 0, 0.1], [10, 0, 0.1], [20, 0, 0.1]]), 10);
    const thick = strokeOutline(pts([[0, 0, 0.9], [10, 0, 0.9], [20, 0, 0.9]]), 10);
    expect(thin).toMatch(/^M/);
    expect(thin.endsWith('Z')).toBe(true);
    expect(thick).not.toBe(thin);
    const dot = strokeOutline(pts([[5, 5, 0.5]]), 10);
    expect(dot).toContain('Q');
    expect(dot.endsWith('Z')).toBe(true);
  });

  it('hit-tests strokes and reports bounds', () => {
    const line = pts([[0, 0, 0.5], [100, 0, 0.5]]);
    expect(strokeHit(line, 10, 50, 2)).toBe(true);
    expect(strokeHit(line, 10, 50, 30)).toBe(false);
    expect(drawBounds(line, 5)).toEqual({ minX: -5, minY: -5, maxX: 105, maxY: 5 });
  });
});
