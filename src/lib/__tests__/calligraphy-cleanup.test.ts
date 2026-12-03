/** CL31: character-preserving cleanup — tremor out, corners and ends in place, timing kept. */
import { describe, it, expect } from 'vitest';
import { cleanStroke, cleanupAnchors, cleanupReport } from '$lib/calligraphy/cleanup';
import { planReplay } from '$lib/calligraphy/replay';
import { getBrushPreset, nibFromPreset, type StrokeSample } from '$lib/calligraphy/brush';

const EM = 1000;

/** A deterministic pseudo-random sequence (tests must not flake). */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
  };
}

/** A smooth arc with hand tremor in position and pressure, timed. */
function shakyArc(n = 120, tremor = 12): { clean: (t: number) => { x: number; y: number }; points: StrokeSample[] } {
  const r = rng(7);
  const clean = (t: number) => ({ x: 1500 * t, y: -300 * Math.sin(Math.PI * t) });
  const points = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const c = clean(t);
    return { x: c.x + r() * tremor * 2, y: c.y + r() * tremor * 2, p: 0.6 + r() * 0.3, t: i * 9, alt: 60, az: 200, tw: 3 };
  });
  // the true ends: no tremor where the pen landed and lifted
  Object.assign(points[0], clean(0));
  Object.assign(points[n], clean(1));
  return { clean, points };
}

/** Mean distance from the samples to the true curve (by nearest point). */
function errorTo(clean: (t: number) => { x: number; y: number }, pts: StrokeSample[]): number {
  const ref = Array.from({ length: 601 }, (_, i) => clean(i / 600));
  return pts.reduce((sum, q) => sum + Math.min(...ref.map((c) => Math.hypot(c.x - q.x, c.y - q.y))), 0) / pts.length;
}

describe('cleanup removes wobble (CL31)', () => {
  it('brings a shaky arc closer to its true shape, with fewer samples', () => {
    const { clean, points } = shakyArc();
    const out = cleanStroke(points, { em: EM, strength: 0.6 });
    expect(errorTo(clean, out)).toBeLessThan(errorTo(clean, points) * 0.6);
    expect(out.length).toBeLessThan(points.length);
  });

  it('is stronger as strength rises, and does nothing at 0 or on tiny strokes', () => {
    const { clean, points } = shakyArc();
    const light = errorTo(clean, cleanStroke(points, { em: EM, strength: 0.3 }));
    const strong = errorTo(clean, cleanStroke(points, { em: EM, strength: 1 }));
    expect(strong).toBeLessThan(light);
    expect(cleanStroke(points, { em: EM, strength: 0 })).toBe(points);
    const tiny = points.slice(0, 3);
    expect(cleanStroke(tiny, { em: EM, strength: 1 })).toBe(tiny);
  });

  it('smooths pressure flicker', () => {
    const { points } = shakyArc();
    const flicker = (pts: StrokeSample[]) => pts.slice(1).reduce((s, q, i) => s + Math.abs(q.p - pts[i].p), 0) / (pts.length - 1);
    expect(flicker(cleanStroke(points, { em: EM, strength: 0.6 }))).toBeLessThan(flicker(points) * 0.6);
  });
});

describe('cleanup preserves character (CL31)', () => {
  /** A dāl-like stroke: a straight descent, a sharp corner, a straight base — with tremor. */
  function cornered(): StrokeSample[] {
    const r = rng(3);
    const pts: StrokeSample[] = [];
    for (let i = 0; i <= 30; i++) pts.push({ x: r() * 10, y: i * 20 + r() * 10, p: 0.7, t: i * 10 });
    for (let i = 1; i <= 30; i++) pts.push({ x: -i * 25 + r() * 10, y: 600 + r() * 10, p: 0.7, t: 300 + i * 10 });
    pts[30] = { x: 0, y: 600, p: 0.7, t: 300 }; // the corner
    return pts;
  }

  it('keeps the ends and every corner exactly where they were', () => {
    const pts = cornered();
    const anchors = cleanupAnchors(pts, EM);
    expect(anchors).toContain(0);
    expect(anchors).toContain(pts.length - 1);
    expect(anchors.some((i) => Math.abs(i - 30) <= 1)).toBe(true);
    const out = cleanStroke(pts, { em: EM, strength: 1 });
    expect(out[0]).toMatchObject({ x: pts[0].x, y: pts[0].y });
    expect(out[out.length - 1]).toMatchObject({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
    // the corner is still a sample, unmoved
    const corner = pts[anchors.find((i) => Math.abs(i - 30) <= 1)!];
    expect(out.some((q) => q.x === corner.x && q.y === corner.y)).toBe(true);
  });

  it('keeps time, tilt and twist on kept samples, so replay keeps its length and rhythm', () => {
    const { points } = shakyArc();
    const out = cleanStroke(points, { em: EM, strength: 0.6 });
    for (const q of out) {
      const src = points.find((p) => p.t === q.t)!;
      expect(src).toBeDefined();
      expect([q.alt, q.az, q.tw]).toEqual([src.alt, src.az, src.tw]);
    }
    const nib = nibFromPreset(getBrushPreset('qalam-naskh')!, 'text');
    expect(planReplay([{ nib, points: out }], { em: EM }).duration).toBe(planReplay([{ nib, points }], { em: EM }).duration);
    // times still run forward
    for (let i = 1; i < out.length; i++) expect(out[i].t!).toBeGreaterThanOrEqual(out[i - 1].t!);
  });

  it('balances a skidding landing and an abrupt lift', () => {
    const pts: StrokeSample[] = Array.from({ length: 61 }, (_, i) => ({ x: i * 25, y: 0, p: 0.6, t: i * 10 }));
    pts[0].p = 1; // a hard landing
    pts[1].p = 1;
    pts[60].p = 0.05; // an abrupt lift
    const out = cleanStroke(pts, { em: EM, strength: 1 });
    expect(out[0].p).toBeLessThan(0.75);
    expect(out[out.length - 1].p).toBeGreaterThan(0.4);
  });

  it('reports what changed', () => {
    const { points } = shakyArc();
    const out = cleanStroke(points, { em: EM, strength: 0.6 });
    const r = cleanupReport(points, out, EM);
    expect(r.removed).toBe(points.length - out.length);
    expect(r.meanShift).toBeGreaterThan(0);
    expect(r.maxShift).toBeLessThan(0.05); // never more than a twentieth of an em
  });

  it('is fast on a long stroke', () => {
    const long = Array.from({ length: 4000 }, (_, i) => ({ x: i * 2, y: Math.sin(i / 50) * 100, p: 0.5, t: i }));
    const t0 = performance.now();
    cleanStroke(long, { em: EM, strength: 1 });
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
