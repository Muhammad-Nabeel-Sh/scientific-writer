/** CL25: the brush engine — nib physics, pen capture, the `strokes:` fence encoding and composition. */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as hb from 'harfbuzzjs';
import { HbShaper } from '$lib/calligraphy/shaper';
import { compose } from '$lib/calligraphy/compose';
import { calligraphyToTikz } from '$lib/calligraphy/latex-tikz';
import { BUILTIN_FONTS } from '$lib/calligraphy';
import {
  BRUSH_PRESETS,
  StrokeCapture,
  clampNib,
  convexHull,
  getBrushPreset,
  nibFromPreset,
  nibSample,
  nuqtaLadder,
  parseStroke,
  pressureFactor,
  selfIntersects,
  serializeStroke,
  strokeInk,
  tiltAngles,
  type BrushStroke,
  type NibSettings,
  type StrokeSample,
} from '$lib/calligraphy/brush';
import { DEFAULT_SPEC, isOrnamentOnly, parseCalligraphy, serializeCalligraphy, CALLIGRAPHY_VERSION, type CalligraphySpec } from '$lib/calligraphy/spec';

const EM = 1000;
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const isColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c) || ['text', 'accent', 'gold'].includes(c);
const qalam = (over: Partial<NibSettings> = {}): NibSettings => ({ ...nibFromPreset(getBrushPreset('qalam-naskh')!, 'text'), ...over });
const line = (x0: number, y0: number, x1: number, y1: number, n = 20, p = 0.7): StrokeSample[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, p }));
/** Thickness of an ink across its middle: the extent perpendicular to a straight stroke. */
const across = (stroke: BrushStroke, horizontal: boolean) => {
  const ink = strokeInk(stroke, EM)!;
  return horizontal ? ink.maxY - ink.minY : ink.maxX - ink.minX;
};
/** Even-odd test of a point against one filled path's subpaths, nonzero via orientation (all subpaths share it). */
function covered(d: string, x: number, y: number): boolean {
  for (const sub of d.split('Z').filter(Boolean)) {
    const pts = [...sub.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i];
      const b = pts[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

describe('nib physics', () => {
  it('a flat qalam is thick across its edge and a hairline along it', () => {
    // nib at 70°: a horizontal stroke meets the edge nearly square-on, a stroke at 70° runs along it
    const nib = qalam({ angle: 70, size: 0.1, thin: 0.1, pressure: 0 });
    const horizontal = across({ nib, points: line(0, 0, 1000, 0) }, true);
    const along = strokeInk({ nib, points: line(0, 0, Math.cos((70 * Math.PI) / 180) * 1000, -Math.sin((70 * Math.PI) / 180) * 1000) }, EM)!;
    // the stroke along the edge: its width perpendicular to travel is the hairline (thin × size)
    expect(horizontal).toBeGreaterThan(90); // ~ 100 · sin 70°
    expect(horizontal).toBeLessThan(110);
    const dx = along.maxX - along.minX;
    const travelX = Math.cos((70 * Math.PI) / 180) * 1000;
    // only the nib's own projection (cos 70° × width ≈ 34) and the hairline: far thinner than across
    expect(dx - travelX).toBeLessThan(horizontal * 0.6);
  });

  it('turning the nib turns the contrast', () => {
    const vertical = (angle: number) => across({ nib: qalam({ angle, pressure: 0 }), points: line(0, 0, 0, 1000) }, false);
    expect(vertical(0)).toBeGreaterThan(vertical(80) * 3);
  });

  it('pressure swells a pointed brush, along its curve', () => {
    const nib = nibFromPreset(getBrushPreset('brush-pointed')!, 'text');
    const light = across({ nib: { ...nib, taperStart: 0, taperEnd: 0 }, points: line(0, 0, 1000, 0, 20, 0.15) }, true);
    const firm = across({ nib: { ...nib, taperStart: 0, taperEnd: 0 }, points: line(0, 0, 1000, 0, 20, 1) }, true);
    expect(firm).toBeGreaterThan(light * 2.5);
    expect(pressureFactor({ ...nib, curve: 2 }, 0.5)).toBeLessThan(pressureFactor({ ...nib, curve: 1 }, 0.5));
    expect(pressureFactor({ ...nib, pressure: 0 }, 0.1)).toBe(1);
  });

  it('tapers thin the ends of a stroke', () => {
    const nib = { ...nibFromPreset(getBrushPreset('pen-fine')!, 'text'), size: 0.2, taperStart: 0.4, taperEnd: 0.4 };
    const ink = strokeInk({ nib, points: line(0, 0, 2000, 0, 40, 1) }, EM)!;
    expect(covered(ink.d, 1000, 90)).toBe(true); // full width in the middle
    expect(covered(ink.d, 30, 90)).toBe(false); // thin at the start
  });

  it('a laid-down brush spreads along the tilt', () => {
    const nib = { ...nibFromPreset(getBrushPreset('brush-pointed')!, 'text'), taperStart: 0, taperEnd: 0, pressure: 0 };
    const upright = line(0, 0, 1000, 0).map((q) => ({ ...q, alt: 90, az: 90 }));
    const laid = line(0, 0, 1000, 0).map((q) => ({ ...q, alt: 20, az: 90 }));
    expect(across({ nib, points: laid }, true)).toBeGreaterThan(across({ nib, points: upright }, true) * 1.8);
  });

  it('twist turns the nib when the nib follows the barrel', () => {
    const pts = line(0, 0, 1000, 0).map((q) => ({ ...q, tw: 90 }));
    const fixed = across({ nib: qalam({ angle: 0, pressure: 0 }), points: pts }, true);
    const turned = across({ nib: qalam({ angle: 0, pressure: 0, twist: true }), points: pts }, true);
    expect(turned).toBeGreaterThan(fixed * 4);
  });

  it('ink is solid where a stroke crosses itself, and the output stays compact', () => {
    const loop: StrokeSample[] = [];
    for (let i = 0; i <= 80; i++) {
      const t = (i / 80) * Math.PI * 2.3;
      loop.push({ x: 500 * Math.sin(t) + 300 * t, y: -400 * Math.cos(t) + 400, p: 0.7 });
    }
    for (const preset of BRUSH_PRESETS) {
      const ink = strokeInk({ nib: nibFromPreset(preset, 'text'), points: loop }, EM)!;
      expect(ink.d, preset.id).toMatch(/^M[\d.\- ]+L/);
      expect(ink.d.length, preset.id).toBeLessThan(25000);
      // a point on the path is inked
      expect(covered(ink.d, loop[40].x, loop[40].y), preset.id).toBe(true);
    }
  });

  it('a single tap leaves the nib footprint (a nuqta)', () => {
    const ink = strokeInk({ nib: qalam({ angle: 45, size: 0.1 }), points: [{ x: 0, y: 0, p: 1 }] }, EM)!;
    expect(ink.maxX - ink.minX).toBeGreaterThan(60);
  });

  it('geometry helpers', () => {
    expect(convexHull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0.2 }, { x: 0, y: 2 }]).length).toBe(3); // (1,1) is on the edge
    expect(selfIntersects([{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 2, y: 0 }, { x: 0, y: 2 }])).toBe(true);
    expect(selfIntersects([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }])).toBe(false);
    const ladder = nuqtaLadder(100, 5, 0, 0);
    expect(ladder.lines).toHaveLength(5);
    expect(ladder.lines[4]).toBeCloseTo(-5 * 100 * Math.SQRT2, 5);
  });

  it('every preset draws a gallery sample, and nibs are clamped', () => {
    for (const p of BRUSH_PRESETS) expect(nibSample(nibFromPreset(p, 'text')), p.id).not.toBeNull();
    const wild = clampNib({ ...qalam(), size: 99, angle: NaN, opacity: 0, shape: 'nope' as never });
    expect(wild).toMatchObject({ size: 1, angle: 0, opacity: 0.05, shape: 'round' });
  });
});

describe('pen capture', () => {
  const ev = (x: number, y: number, extra: Partial<Parameters<StrokeCapture['add']>[0]> = {}) => ({ x, y, pressure: 0.5, pointerType: 'mouse', time: x, ...extra });

  it('keeps real pen pressure, tilt and twist', () => {
    const c = new StrokeCapture({ smoothing: 0, simulatePressure: true, em: EM });
    c.add(ev(0, 0, { pointerType: 'pen', pressure: 0.2, altitude: Math.PI / 4, azimuth: Math.PI, twist: 30 }));
    c.add(ev(50, 0, { pointerType: 'pen', pressure: 0.9, altitude: Math.PI / 4, azimuth: Math.PI, twist: 40 }));
    expect(c.points.map((q) => q.p)).toEqual([0.2, 0.9]);
    expect(c.points[0].alt).toBeCloseTo(45);
    expect(c.points[0].az).toBeCloseTo(180);
    expect(c.points[1].tw).toBe(40);
    expect([c.sawPressure, c.sawTilt, c.sawTwist]).toEqual([true, true, true]);
  });

  it('a mouse gets simulated pressure: fast movement thins the line', () => {
    const c = new StrokeCapture({ smoothing: 0, simulatePressure: true, em: EM });
    c.add({ ...ev(0, 0), time: 0 });
    c.add({ ...ev(5, 0), time: 16 }); // slow
    c.add({ ...ev(6, 0), time: 32 });
    for (let i = 1; i <= 6; i++) c.add({ ...ev(6 + i * 200, 0), time: 32 + i * 16 }); // a flick
    const ps = c.points.map((q) => q.p);
    expect(ps[ps.length - 1]).toBeLessThan(ps[1]);
    expect(c.sawPressure).toBe(false);
  });

  it('the stabiliser smooths a shaky hand and catches up on lift', () => {
    const c = new StrokeCapture({ smoothing: 0.8, simulatePressure: false, em: EM });
    for (let i = 0; i <= 20; i++) c.add(ev(i * 20, i % 2 ? 40 : -40));
    const ys = c.points.map((q) => q.y);
    expect(Math.max(...ys.slice(5)) - Math.min(...ys.slice(5))).toBeLessThan(40);
    const end = c.finish(ev(400, 0));
    expect(end[end.length - 1].x).toBe(400);
  });

  it('reads tilt from tiltX/tiltY when altitude is missing; ignores mice', () => {
    expect(tiltAngles({ ...ev(0, 0), pointerType: 'pen', tiltX: 45, tiltY: 0 })!.alt).toBeCloseTo(45);
    expect(tiltAngles({ ...ev(0, 0), tiltX: 45 })).toBeNull();
  });
});

describe('the strokes: setting', () => {
  const stroke: BrushStroke = {
    nib: qalam({ color: 'accent', opacity: 0.8, taperEnd: 0.3, twist: true }),
    points: [{ x: 1.25, y: -3, p: 0.5 }, { x: 100, y: 20.5, p: 1, alt: 60, az: 200, tw: 15 }],
  };

  it('round-trips through the fence', () => {
    const md = serializeCalligraphy({ ...DEFAULT_SPEC, strokes: [stroke, stroke], text: 'بسم الله' } as CalligraphySpec);
    expect(md).toContain('strokes: s=flat w=0.1 a=70');
    const { spec, problems } = parseCalligraphy(md);
    expect(problems).toEqual([]);
    expect(spec.version).toBe(CALLIGRAPHY_VERSION);
    expect(spec.strokes).toHaveLength(2);
    expect(spec.strokes[0].nib).toEqual(stroke.nib);
    expect(spec.strokes[0].points).toEqual([{ x: 1.3, y: -3, p: 0.5 }, { x: 100, y: 20.5, p: 1, alt: 60, az: 200, tw: 15 }]);
  });

  it('rejects malformed strokes without dropping good ones', () => {
    expect(parseStroke('s=flat c=text | 1,2', isColor)).toBeNull(); // too few numbers
    expect(parseStroke('s=pencil c=text | 1,2,0.5', isColor)).toBeNull();
    expect(parseStroke('s=flat c=red | 1,2,0.5', isColor)).toBeNull();
    expect(parseStroke('s=flat c=text w=abc | 1,2,0.5', isColor)).toBeNull();
    expect(parseStroke('s=flat c=text 1,2,0.5', isColor)).toBeNull();
    expect(parseStroke('s=flat c=text | 1,2,0.5,<script>', isColor)).toBeNull();
    const { spec, problems } = parseCalligraphy(`strokes: ${serializeStroke(stroke)}; s=flat c=text | oops\n---\nنص`);
    expect(spec.strokes).toHaveLength(1);
    expect(problems).toHaveLength(1);
  });

  it('a panel drawn by hand needs no text, and draws', () => {
    const spec = { ...DEFAULT_SPEC, strokes: [stroke], text: '' } as CalligraphySpec;
    expect(isOrnamentOnly(spec)).toBe(true);
    expect(parseCalligraphy(serializeCalligraphy(spec)).problems).toEqual([]);
  });
});

describe('composition', () => {
  const shaper = new HbShaper(hb);
  beforeAll(() => {
    const f = BUILTIN_FONTS.find((x) => x.id === 'ruqaa')!;
    shaper.addFont(f.id, new Uint8Array(readFileSync(ROOT + 'static' + f.file)));
  });
  const spec = (over: Partial<CalligraphySpec>): CalligraphySpec => ({ ...(DEFAULT_SPEC as CalligraphySpec), font: 'ruqaa', features: [], adjust: [], text: 'بسم الله', ...over });
  const sweep: BrushStroke = { nib: qalam({ color: '#123456', opacity: 0.6 }), points: line(-800, 1200, 800, 1200) };

  it('strokes are inked above the letters, in their colour and opacity, and grow the box', () => {
    const bare = compose(spec({}), shaper)!;
    const drawn = compose(spec({ strokes: [sweep] }), shaper)!;
    expect(drawn.svg).toContain('<g class="cali-brush"><path data-stroke-index="0" fill="#123456" fill-opacity="0.6"');
    expect(drawn.height).toBeGreaterThan(bare.height);
  });

  it('a drawing-only panel composes; the whole-turn angle applies to strokes', () => {
    const only = compose(spec({ text: '', strokes: [sweep] }), shaper)!;
    expect(only.svg).toContain('cali-brush');
    const turned = compose(spec({ text: '', strokes: [sweep], angle: 90 }), shaper)!;
    expect(turned.height).toBeGreaterThan(turned.width);
  });

  it('strokes reach LaTeX through TikZ', () => {
    const tikz = calligraphyToTikz(compose(spec({ strokes: [sweep] }), shaper)!.svg)!;
    expect(tikz.picture).toMatch(/opacity=0\.6/);
  });
});
