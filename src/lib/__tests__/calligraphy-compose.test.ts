import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as hb from 'harfbuzzjs';
import { HbShaper, offsetPath } from '$lib/calligraphy/shaper';
import { compose, balanceTiers, transformPath, emptyBox, rotate, mul, translate } from '$lib/calligraphy/compose';
import { DEFAULT_SPEC, LAYOUTS, type CalligraphySpec } from '$lib/calligraphy/spec';
import { ORNAMENTS } from '$lib/calligraphy/ornaments';
import { BUILTIN_FONTS } from '$lib/calligraphy';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const shaper = new HbShaper(hb);
const BASMALA = 'بسم الله الرحمن الرحيم';
const spec = (over: Partial<CalligraphySpec> = {}): CalligraphySpec => ({ ...DEFAULT_SPEC, features: [], adjust: [], text: BASMALA, ...over });

beforeAll(() => {
  for (const f of BUILTIN_FONTS.filter((f) => f.file.endsWith('.ttf'))) {
    shaper.addFont(f.id, new Uint8Array(readFileSync(ROOT + 'static' + f.file)));
  }
});

const viewBox = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1].split(' ').map(Number);

describe('geometry helpers', () => {
  it('offsetPath and transformPath move every point', () => {
    expect(offsetPath('M0 0L10 5Q1 2 3 4Z', 2, 1)).toBe('M2 1L12 6Q3 3 5 5Z');
    const box = emptyBox();
    expect(transformPath('M1 0L0 1Z', rotate(90), box)).toBe('M0 1L-1 0Z');
    for (const [k, v] of Object.entries({ minX: -1, minY: 0, maxX: 0, maxY: 1 })) expect(box[k as keyof typeof box]).toBeCloseTo(v, 9);
    expect(mul(translate(1, 2), translate(3, 4))).toEqual([1, 0, 0, 1, 4, 6]);
  });

  it('balanceTiers keeps reading order and evens out widths', () => {
    expect(balanceTiers([10, 10, 10, 10], 2, 0)).toEqual([[0, 1], [2, 3]]);
    expect(balanceTiers([30, 5, 5, 5, 5, 5, 5], 2, 0)).toEqual([[0], [1, 2, 3, 4, 5, 6]]);
    expect(balanceTiers([5], 3, 0)).toEqual([[0]]);
  });
});

describe('compose', () => {
  it('draws every layout in every shaped font as one SVG with a real bounding box', () => {
    for (const font of ['ruqaa', 'kufi', 'nastaliq', 'rakkas']) {
      for (const layout of LAYOUTS) {
        const c = compose(spec({ font, layout }), shaper);
        expect(c, `${font}/${layout}`).not.toBeNull();
        expect(c!.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
        expect(c!.svg).toContain(`aria-label="${BASMALA}"`);
        expect(c!.svg).not.toContain('NaN');
        const [, , w, h] = viewBox(c!.svg);
        expect(w).toBeGreaterThan(0);
        expect(h).toBeGreaterThan(0);
      }
    }
  });

  it('a stack is narrower and taller than the line; a mirror twice as wide', () => {
    const line = compose(spec({ layout: 'line' }), shaper)!;
    const stack = compose(spec({ layout: 'stack' }), shaper)!;
    const mirror = compose(spec({ layout: 'mirror' }), shaper)!;
    expect(stack.width).toBeLessThan(line.width * 0.75);
    expect(stack.height).toBeGreaterThan(line.height * 1.5);
    expect(mirror.width).toBeGreaterThan(line.width * 1.8);
  });

  it('a circle is about as tall as it is wide', () => {
    const c = compose(spec({ layout: 'circle' }), shaper)!;
    expect(c.width / c.height).toBeGreaterThan(0.8);
    expect(c.width / c.height).toBeLessThan(1.25);
  });

  it('features change the shapes (Ruqaa stylistic set)', () => {
    const plain = compose(spec({ text: 'كلام' }), shaper)!.svg;
    const alt = compose(spec({ text: 'كلام', features: ['ss01', 'ss02', 'ss03', 'ss04', 'ss05', 'ss06', 'ss07', 'ss08'] }), shaper)!.svg;
    expect(alt).not.toBe(plain);
  });

  it('manual adjustment moves one word only', () => {
    const before = compose(spec({ layout: 'line' }), shaper)!;
    const after = compose(spec({ layout: 'line', adjust: [{ word: 0, dx: 0, dy: -1, scale: 1 }] }), shaper)!;
    expect(after.height).toBeGreaterThan(before.height + 500);
  });

  it('frames enlarge the drawing; unknown frames draw nothing', () => {
    const bare = compose(spec(), shaper)!;
    for (const o of ORNAMENTS.filter((o) => o.kind === 'frame')) {
      const framed = compose(spec({ frame: o.id }), shaper)!;
      expect(framed.width, o.id).toBeGreaterThan(bare.width);
    }
    expect(compose(spec({ frame: 'nope' }), shaper)!.width).toBe(bare.width);
  });

  it('colours are the named colour or the hex value', () => {
    expect(compose(spec({ color: 'gold' }), shaper)!.svg).toContain('fill="#a67c00"');
    expect(compose(spec({ color: '#123456' }), shaper)!.svg).toContain('fill="#123456"');
  });

  it('is null when the font is not loaded (Amiri ships as WOFF2 only)', () => {
    expect(compose(spec({ font: 'naskh' }), shaper)).toBeNull();
  });

  it('escapes the text in the label', () => {
    expect(compose(spec({ text: 'بسم "<الله>"' }), shaper)!.svg).toContain('aria-label="بسم &quot;&lt;الله&gt;&quot;"');
  });
});
