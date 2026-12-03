/** CL30: editable stroke skeletons — handles, corners, local bends that keep how the stroke was written. */
import { describe, it, expect } from 'vitest';
import { addHandle, handleAt, handleWeights, moveHandle, sampleAt, skeletonHandles, skeletonPath, turnAt } from '$lib/calligraphy/skeleton';
import { getBrushPreset, nibFromPreset, strokeInk, type StrokeSample } from '$lib/calligraphy/brush';
import { planReplay } from '$lib/calligraphy/replay';

const EM = 1000;

/** A rāʾ-like stroke: a short descent, a sharp corner, then a long curved tail. */
function hookedStroke(): StrokeSample[] {
  const pts: StrokeSample[] = [];
  for (let i = 0; i <= 10; i++) pts.push({ x: 0, y: i * 30, p: 0.8, t: i * 10, alt: 60, az: 200, tw: 5 }); // down 300
  for (let i = 1; i <= 40; i++) {
    const a = (i / 40) * (Math.PI / 2);
    pts.push({ x: -Math.sin(a) * 600, y: 300 + (1 - Math.cos(a)) * 150, p: 0.8 - i * 0.01, t: 100 + i * 12, alt: 55, az: 205, tw: 6 });
  }
  return pts;
}

describe('skeleton handles (CL30)', () => {
  it('include both ends and the sharp corner, but stay few', () => {
    const pts = hookedStroke();
    const h = skeletonHandles(pts, { em: EM });
    expect(h[0]).toBe(0);
    expect(h[h.length - 1]).toBe(pts.length - 1);
    expect(h).toContain(10); // the corner where the descent turns into the tail
    expect(h.length).toBeGreaterThanOrEqual(3);
    expect(h.length).toBeLessThanOrEqual(24);
    expect([...h].sort((a, b) => a - b)).toEqual(h);
  });

  it('a straight stroke needs only its ends; jitter is not a corner', () => {
    const straight = Array.from({ length: 50 }, (_, i) => ({ x: i * 20, y: (i % 2) * 2, p: 0.5 }));
    expect(skeletonHandles(straight, { em: EM })).toEqual([0, 49]);
    expect(turnAt(straight, 25, EM * 0.03)).toBeLessThan(20);
    expect(skeletonHandles([{ x: 0, y: 0, p: 1 }], { em: EM })).toEqual([0]);
    expect(skeletonHandles([], { em: EM })).toEqual([]);
  });

  it('respect the maximum by coarsening', () => {
    const wavy = Array.from({ length: 400 }, (_, i) => ({ x: i * 10, y: Math.sin(i / 6) * 120, p: 0.5 }));
    expect(skeletonHandles(wavy, { em: EM, max: 12 }).length).toBeLessThanOrEqual(12 + 4);
  });
});

describe('moving a handle (CL30)', () => {
  it('bends only between the neighbouring handles, smoothly', () => {
    const pts = Array.from({ length: 41 }, (_, i) => ({ x: i * 25, y: 0, p: 0.5, t: i * 8 }));
    const handles = [0, 20, 40];
    const w = handleWeights(pts, handles, 1);
    expect(w[0]).toBe(0);
    expect(w[40]).toBe(0);
    expect(w[20]).toBe(1);
    expect(w[10]).toBeCloseTo(0.5, 5);
    // monotone towards the handle: no kink, no overshoot
    for (let i = 1; i <= 20; i++) expect(w[i]).toBeGreaterThanOrEqual(w[i - 1]);
    const moved = moveHandle(pts, handles, 1, 0, -200);
    expect(moved[20].y).toBe(-200);
    expect(moved[0]).toBe(pts[0]); // untouched samples are the same objects
    expect(moved[40]).toBe(pts[40]);
    expect(moved[10].y).toBeCloseTo(-100, 5);
  });

  it('an end handle carries the tip of the stroke', () => {
    const pts = Array.from({ length: 11 }, (_, i) => ({ x: i * 10, y: 0, p: 0.5 }));
    const moved = moveHandle(pts, [0, 5, 10], 2, 30, 40);
    expect(moved[10]).toMatchObject({ x: 130, y: 40 });
    expect(moved[5]).toBe(pts[5]);
  });

  it('keeps pressure, time, tilt and twist: the ink treatment and the replay survive', () => {
    const pts = hookedStroke();
    const handles = skeletonHandles(pts, { em: EM });
    const mid = Math.floor(handles.length / 2);
    const moved = moveHandle(pts, handles, mid, 80, -60);
    moved.forEach((q, i) => {
      expect(q.p).toBe(pts[i].p);
      expect(q.t).toBe(pts[i].t);
      expect([q.alt, q.az, q.tw]).toEqual([pts[i].alt, pts[i].az, pts[i].tw]);
    });
    const nib = nibFromPreset(getBrushPreset('qalam-thuluth')!, 'text');
    expect(strokeInk({ nib, points: moved }, EM)!.d).not.toBe(strokeInk({ nib, points: pts }, EM)!.d);
    expect(planReplay([{ nib, points: moved }], { em: EM }).duration).toBe(planReplay([{ nib, points: pts }], { em: EM }).duration);
  });

  it('ignores a zero move and a bad handle', () => {
    const pts = hookedStroke();
    expect(moveHandle(pts, [0, 10], 1, 0, 0)).toBe(pts);
    expect(moveHandle(pts, [0, 10], 5, 10, 10)).toBe(pts);
  });
});

describe('picking (CL30)', () => {
  const pts = Array.from({ length: 11 }, (_, i) => ({ x: i * 100, y: 0, p: 0.5 }));
  it('finds handles and samples near the pointer; adds a handle in order', () => {
    expect(handleAt(pts, [0, 5, 10], 505, 8, 30)).toBe(1);
    expect(handleAt(pts, [0, 5, 10], 250, 0, 30)).toBe(-1);
    expect(sampleAt(pts, 310, 5, 30)).toBe(3);
    expect(sampleAt(pts, 350, 200, 30)).toBe(-1);
    expect(addHandle([0, 5, 10], 3)).toEqual({ handles: [0, 3, 5, 10], h: 1 });
    expect(addHandle([0, 5, 10], 5)).toEqual({ handles: [0, 5, 10], h: 1 });
    expect(skeletonPath(pts.slice(0, 2))).toBe('M0.0 0.0L100.0 0.0');
  });
});
