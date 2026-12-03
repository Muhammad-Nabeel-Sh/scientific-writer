/** CL33: edge softness, ink load, chisel marker and display brush presets, cut and restore erasers. */
import { describe, it, expect } from 'vitest';
import {
  BRUSH_PRESETS,
  clampNib,
  getBrushPreset,
  inkLeft,
  nibFromPreset,
  parseStroke,
  serializeStroke,
  strokeInk,
  strokeLayers,
  type BrushStroke,
  type StrokeSample,
} from '$lib/calligraphy/brush';
import { cutStroke, cutStrokes, hasTexture, restoreStrokes, touches } from '$lib/calligraphy/erase';
import { planReplay } from '$lib/calligraphy/replay';

const EM = 1000;
const isColor = (c: string) => c === 'text' || /^#[0-9a-f]{6}$/i.test(c);
const naskh = nibFromPreset(getBrushPreset('qalam-naskh')!, 'text');

/** A straight, timed stroke along y = 0 from x = 0 to x = 2000 (2 em). */
function line(nib = naskh, n = 80): BrushStroke {
  const points: StrokeSample[] = Array.from({ length: n + 1 }, (_, i) => ({ x: (2000 * i) / n, y: 0, p: 0.7, t: i * 10, alt: 50, az: 180, tw: 4 }));
  return { id: 'line0001', preset: 'qalam-naskh', startedAt: 1_700_000_000_000, nib, points };
}

/** The ink's height at x (from its outline's vertices near x). */
function heightAt(stroke: BrushStroke, x: number): number {
  const ink = strokeInk(stroke, EM)!;
  const nums = [...ink.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) })).filter((p) => Math.abs(p.x - x) < 40);
  return Math.max(...nums.map((p) => p.y)) - Math.min(...nums.map((p) => p.y));
}

describe('ink load (CL33)', () => {
  it('is full at pen-down and runs thin along the stroke', () => {
    expect(inkLeft(1, 5000, EM)).toBe(1);
    expect(inkLeft(0.3, 0, EM)).toBe(1);
    expect(inkLeft(0.3, 1500, EM)).toBeCloseTo(1 - 0.7 * 0.6);
    expect(inkLeft(0.3, 9000, EM)).toBeCloseTo(inkLeft(0.3, 1500, EM)); // never below the floor
  });

  it('thins a long stroke towards its end, and a full pen does not', () => {
    const full = line();
    const dry = line({ ...naskh, load: 0.3 });
    expect(heightAt(full, 1800)).toBeCloseTo(heightAt(full, 200), 0);
    expect(heightAt(dry, 1800)).toBeLessThan(heightAt(dry, 200) * 0.75);
  });
});

describe('edge softness (CL33)', () => {
  it('is one crisp layer by default', () => {
    const layers = strokeLayers(line(), EM);
    expect(layers).toHaveLength(1);
    expect(layers[0].opacity).toBe(1);
    expect(layers[0].ink.d).toBe(strokeInk(line(), EM)!.d);
  });

  it('adds translucent, widening layers beneath the stroke', () => {
    const layers = strokeLayers(line({ ...naskh, soft: 0.8 }), EM);
    expect(layers).toHaveLength(4);
    const core = layers[3];
    expect(core.opacity).toBe(1);
    for (const l of layers.slice(0, 3)) {
      expect(l.opacity).toBeGreaterThan(0);
      expect(l.opacity).toBeLessThan(0.3);
      expect(l.ink.maxY - l.ink.minY).toBeGreaterThan(core.ink.maxY - core.ink.minY);
    }
    // outermost first
    expect(layers[0].ink.maxY - layers[0].ink.minY).toBeGreaterThan(layers[2].ink.maxY - layers[2].ink.minY);
    // export-safe: plain M/L/Z path data only
    for (const l of layers) expect(l.ink.d).toMatch(/^[MLZ\d\s.\-]+$/);
  });
});

describe('storage of the new nib fields (CL33)', () => {
  it('writes softness and load only when set, and reads them back', () => {
    const plain = line();
    expect(serializeStroke(plain)).not.toMatch(/\bsf=|\bld=/);
    const s = line({ ...naskh, soft: 0.35, load: 0.6 });
    const back = parseStroke(serializeStroke(s), isColor)!;
    expect(back.nib.soft).toBe(0.35);
    expect(back.nib.load).toBe(0.6);
    expect(serializeStroke(back)).toBe(serializeStroke(s));
    expect(parseStroke(serializeStroke(s).replace('sf=0.35', 'sf=x'), isColor)).toBeNull();
  });

  it('keeps old ink byte-identical and clamps nonsense', () => {
    const old = serializeStroke(line());
    expect(serializeStroke(parseStroke(old, isColor)!)).toBe(old);
    const n = clampNib({ ...naskh, soft: 7, load: -2 });
    expect(n.soft).toBe(1);
    expect(n.load).toBe(0.1);
    expect('soft' in clampNib({ ...naskh, soft: 0 })).toBe(false);
    expect('load' in clampNib({ ...naskh, load: 1 })).toBe(false);
  });
});

describe('chisel marker and display brush presets (CL33)', () => {
  it('a chisel marker is a fixed-angle flat tip with no pressure and a steady hand', () => {
    const p = getBrushPreset('marker-chisel')!;
    expect(p.nib).toMatchObject({ shape: 'flat', angle: 45, pressure: 0 });
    expect(p.smoothing).toBeGreaterThan(0.3);
    // the same stroke at any pressure: mouse, trackpad or pen alike
    const nib = nibFromPreset(p, 'text');
    const light = { ...line(nib), points: line(nib).points.map((q) => ({ ...q, p: 0.1 })) };
    const hard = { ...line(nib), points: line(nib).points.map((q) => ({ ...q, p: 1 })) };
    expect(strokeInk(light, EM)!.d).toBe(strokeInk(hard, EM)!.d);
  });

  it('the display brush swells with pressure, tapers and is soft', () => {
    const p = getBrushPreset('brush-display')!;
    expect(p.nib.shape).not.toBe('flat');
    expect(p.nib.pressure).toBeGreaterThan(0.5);
    expect(p.nib.taperStart).toBeGreaterThan(0);
    expect(p.nib.taperEnd).toBeGreaterThan(0);
    expect(p.nib.soft).toBeGreaterThan(0);
  });

  it('every preset is a valid nib', () => {
    for (const p of BRUSH_PRESETS) expect(clampNib({ ...p.nib, color: 'text' })).toEqual({ ...p.nib, color: 'text' });
  });
});

describe('cut eraser (CL33)', () => {
  it('splits a stroke crossed in its middle, keeping nib, preset and samples', () => {
    const s = line();
    let n = 0;
    const pieces = cutStroke(s, 1000, 0, 60, () => `piece${++n}`);
    expect(pieces).toHaveLength(2);
    const [a, b] = pieces;
    expect(a.id).toBe(s.id);
    expect(b.id).toBe('piece1');
    expect(Math.max(...a.points.map((q) => q.x))).toBeLessThan(940 + 1);
    expect(Math.min(...b.points.map((q) => q.x))).toBeGreaterThan(1060 - 1);
    for (const piece of pieces) {
      expect(piece.nib).toEqual(s.nib);
      expect(piece.preset).toBe(s.preset);
      expect(piece.points.every((q) => q.alt === 50 && q.az === 180 && q.tw === 4)).toBe(true);
    }
  });

  it('moves the later piece’s clock so replay keeps the timing', () => {
    const s = line();
    const [a, b] = cutStroke(s, 1000, 0, 60, () => 'piece0001');
    expect(b.points[0].t).toBe(0);
    const firstT = s.points.find((q) => q.x === b.points[0].x)!.t!;
    expect(b.startedAt).toBe(s.startedAt! + firstT);
    const whole = planReplay([s], { em: EM });
    const split = planReplay([a, b], { em: EM });
    // the same length, give or take the replay's minimum pause between strokes (150 ms)
    expect(Math.abs(split.duration - whole.duration)).toBeLessThanOrEqual(150);
  });

  it('cuts a long step that passes through the disc with both ends outside', () => {
    const s: BrushStroke = { nib: naskh, points: [{ x: 0, y: 0, p: 0.5 }, { x: 10, y: 0, p: 0.5 }, { x: 1000, y: 0, p: 0.5 }, { x: 1010, y: 0, p: 0.5 }] };
    expect(touches(s, 500, 0, 20)).toBe(true);
    expect(cutStroke(s, 500, 0, 20, () => 'piece0002')).toHaveLength(2);
  });

  it('trims an end, erases a whole small stroke, and leaves untouched strokes as they are', () => {
    const s = line();
    const trimmed = cutStroke(s, 0, 0, 100);
    expect(trimmed).toHaveLength(1);
    expect(trimmed[0].points[0].x).toBeGreaterThan(100);
    const tiny: BrushStroke = { nib: naskh, points: [{ x: 0, y: 500, p: 0.5 }, { x: 20, y: 500, p: 0.5 }] };
    expect(cutStroke(tiny, 10, 500, 50)).toEqual([]);
    const strokes = [s, tiny];
    expect(cutStrokes(strokes, 5000, 5000, 50)).toBe(strokes);
  });
});

describe('restore brush (CL33)', () => {
  it('removes softness and ink load from what it touches, never the path', () => {
    const soft = line({ ...naskh, soft: 0.5, load: 0.4 });
    const other: BrushStroke = { ...line({ ...naskh, soft: 0.5 }), points: line().points.map((q) => ({ ...q, y: 3000 })) };
    const out = restoreStrokes([soft, other], 1000, 0, 50);
    expect(hasTexture(out[0])).toBe(false);
    expect(out[0].points).toBe(soft.points);
    expect(out[1]).toBe(other); // not touched
    const again = restoreStrokes(out, 1000, 0, 50);
    expect(again).toBe(out); // nothing left to restore: no change, no undo step
  });
});
