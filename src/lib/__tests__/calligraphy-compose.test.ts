import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as hb from 'harfbuzzjs';
import { HbShaper, offsetPath } from '$lib/calligraphy/shaper';
import { calligraphyToTikz } from '$lib/calligraphy/latex-tikz';
import { compose, balanceTiers, transformPath, emptyBox, rotate, mul, translate, samplePath, pointOf } from '$lib/calligraphy/compose';
import { DEFAULT_SPEC, LAYOUTS, isPathData, type CalligraphySpec } from '$lib/calligraphy/spec';
import { ORNAMENTS } from '$lib/calligraphy/ornaments';
import { BUILTIN_FONTS, shapeFontId } from '$lib/calligraphy';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const shaper = new HbShaper(hb);
const BASMALA = 'بسم الله الرحمن الرحيم';
const spec = (over: Partial<CalligraphySpec> = {}): CalligraphySpec => ({ ...DEFAULT_SPEC, features: [], adjust: [], text: BASMALA, ...over });

beforeAll(() => {
  for (const f of BUILTIN_FONTS.filter((f) => f.file.endsWith('.ttf'))) {
    shaper.addFont(f.id, new Uint8Array(readFileSync(ROOT + 'static' + f.file)));
    if (f.boldFile) {
      shaper.addFont(shapeFontId({ font: f.id, weight: 700 }), new Uint8Array(readFileSync(ROOT + 'static' + f.boldFile)));
    }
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

  it('is null when the font is not loaded', () => {
    expect(compose(spec({ font: 'not-loaded' }), shaper)).toBeNull();
  });

  it('draws Naskh now that Amiri ships as a TTF', () => {
    expect(compose(spec({ font: 'naskh' }), shaper)).not.toBeNull();
  });

  it('refuses a composition above the word limit', () => {
    expect(compose(spec({ text: Array.from({ length: 201 }, () => 'كلمة').join(' ') }), shaper)).toBeNull();
  });

  it('converts a real framed composition to TikZ without losing geometry', () => {
    const composition = compose(spec({ font: 'ruqaa', layout: 'circle', frame: 'border', color: 'gold' }), shaper)!;
    const tikz = calligraphyToTikz(composition.svg)!;
    expect(tikz.definitions).toContain(String.raw`\definecolor{swcaliA}{RGB}{166,124,0}`);
    expect(tikz.picture).toContain(String.raw`\begin{tikzpicture}`);
    expect(tikz.picture).toContain(String.raw`\fill[swcaliA]`);
    expect(tikz.picture).toContain(String.raw`\draw[swcaliA,line width=`);
    expect(tikz.picture).not.toContain('NaN');
  });

  it('shapes a variable font at the requested weight', () => {
    const regular = compose(spec({ font: 'kufi', weight: 400 }), shaper)!;
    const bold = compose(spec({ font: 'kufi', weight: 700 }), shaper)!;
    expect(bold.svg).not.toBe(regular.svg);
    // a call without options returns to the axis default, not the last weight
    const again = shaper.shapeWord('kufi', 'بسم', [])!;
    const regularWord = shaper.shapeWord('kufi', 'بسم', [], { weight: 400 })!;
    expect(again.path).toBe(regularWord.path);
  });

  it('uses a static font’s bold file at weight 600 and above', () => {
    const regular = compose(spec({ font: 'ruqaa', weight: 400 }), shaper)!;
    const bold = compose(spec({ font: 'ruqaa', weight: 700 }), shaper)!;
    expect(bold.svg).not.toBe(regular.svg);
    expect(compose(spec({ font: 'ruqaa', weight: 599 }), shaper)!.svg).toBe(regular.svg);
  });

  it('lays words in the requested reading direction', () => {
    const rtl = compose(spec({ text: 'بسم الله', dir: 'rtl' }), shaper)!;
    const ltr = compose(spec({ text: 'بسم الله', dir: 'ltr' }), shaper)!;
    expect(ltr.width).toBeGreaterThan(0);
    expect(ltr.svg).not.toBe(rtl.svg);
  });

  it('escapes the text in the label', () => {
    expect(compose(spec({ text: 'بسم "<الله>"' }), shaper)!.svg).toContain('aria-label="بسم &quot;&lt;الله&gt;&quot;"');
    expect(compose(spec({ text: 'نص', alt: 'وصف بديل' }), shaper)!.svg).toContain('aria-label="وصف بديل"');
    expect(compose(spec({ text: 'نص' }), shaper)!.svg).toContain('<desc>نص</desc>');
  });

  it('exposes one glyph group per letter and applies letter-level adjustment', () => {
    const plain = compose(spec(), shaper)!;
    const adjusted = compose(
      spec({ letters: [{ word: 0, letter: 1, dx: 0.4, dy: -0.6, scale: 1.3, rotate: 18 }] }),
      shaper,
    )!;
    expect(plain.glyphs.length).toBe(4);
    expect(plain.glyphs.every((n) => n > 0)).toBe(true);
    expect(plain.svg).toContain('class="cali-letter" data-word="0" data-letter="0"');
    expect(adjusted.svg).not.toBe(plain.svg);
    expect(adjusted.svg).toContain('data-letter="1"');
  });

  it('flows words along a custom path', () => {
    const line = compose(spec({ layout: 'line' }), shaper)!;
    const path = compose(spec({ layout: 'path', path: 'M0 -5 L0 5' }), shaper)!;
    expect(path.height).toBeGreaterThan(path.width);
    expect(path.height).toBeGreaterThan(line.height * 4);
    // an invalid path falls back to a line rather than failing
    expect(compose(spec({ layout: 'path', path: 'M0 0 L1 1' }), shaper)).not.toBeNull();
  });

  it('draws the new flat layouts with sensible proportions', () => {
    const line = compose(spec({ layout: 'line' }), shaper)!;
    const vertical = compose(spec({ layout: 'vertical' }), shaper)!;
    const lines = compose(spec({ layout: 'lines', text: 'بسم الله\nالرحمن الرحيم' }), shaper)!;
    const poem = compose(spec({ layout: 'poem' }), shaper)!;
    const diamond = compose(spec({ layout: 'diamond' }), shaper)!;
    const spiral = compose(spec({ layout: 'spiral' }), shaper)!;
    expect(vertical.height).toBeGreaterThan(line.height * 2);
    expect(lines.height).toBeGreaterThan(line.height * 1.5);
    expect(poem.width).toBeGreaterThan(line.width * 0.9);
    expect(diamond.width).toBeGreaterThan(0);
    expect(spiral.width).toBeGreaterThan(0);
  });

  it('supports a custom frame, its own colour, padding and a background wash', () => {
    const bare = compose(spec(), shaper)!;
    const custom = compose(
      spec({
        frame: 'custom',
        framePath: 'M0 0L100 0L100 100L0 100Z',
        frameColor: 'gold',
        frameWidth: 4,
        framePadding: 0.5,
        background: '#fff8e1',
      }),
      shaper,
    )!;
    expect(custom.svg).toContain('stroke="#a67c00"');
    expect(custom.svg).toContain('stroke-width="40"');
    expect(custom.svg).toContain('fill="#fff8e1"');
    expect(custom.width).toBeGreaterThan(bare.width);
    expect(custom.height).toBeGreaterThan(bare.height);
    // a custom frame can stand alone, with no text
    expect(compose(spec({ text: '', frame: 'custom', framePath: 'M0 0L100 0L100 100Z' }), shaper)).not.toBeNull();
  });

  it('samples absolute paths by distance and keeps the tangent direction', () => {
    const points = samplePath('M0 0L10 0Q15 5 10 10', 2);
    expect(points[0]).toMatchObject({ x: 0, y: 0, s: 0 });
    expect(points[points.length - 1]).toMatchObject({ x: 20, y: 20 });
    expect(points[points.length - 1].s).toBeGreaterThan(40);
    expect(pointOf(translate(1, 2), 3, 4)).toEqual({ x: 4, y: 6 });
  });

  it('draws freehand strokes above the text', () => {
    const c = compose(spec({ draw: [{ color: 'accent', d: 'M0 -500L5000 -500L5000 500L0 500Z' }] }), shaper)!;
    expect(c.svg).toContain('class="cali-draw"');
    expect(c.svg).toContain('data-draw-index="0"');
    expect(c.svg).toContain('fill="#8e244d"');
  });

  it('moves a diacritic independently of its letter', () => {
    const text = 'بِسْمِ';
    const base = compose(spec({ text }), shaper)!;
    const markIndex = base.glyphAdvances[0].findIndex((a) => a === 0);
    expect(markIndex).toBeGreaterThanOrEqual(0);
    const letterIndex = base.glyphAdvances[0].findIndex((a) => a !== 0);
    expect(letterIndex).toBeGreaterThanOrEqual(0);
    const moved = compose(
      spec({ text, marks: [{ word: 0, letter: markIndex, dx: 0.2, dy: -0.2, scale: 1.3, rotate: 10 }] }),
      shaper,
    )!;
    const groupAt = (svg: string, index: number) =>
      svg.match(new RegExp(`data-word="0" data-letter="${index}"><path[^>]* d="([^"]+)"`))?.[1];
    expect(groupAt(moved.svg, markIndex)).not.toBe(groupAt(base.svg, markIndex));
    expect(groupAt(moved.svg, letterIndex)).toBe(groupAt(base.svg, letterIndex));
    // a letter adjustment on the same glyph still applies when no mark adjustment exists
    const letterMoved = compose(
      spec({ text, letters: [{ word: 0, letter: markIndex, dx: 0.2, dy: 0, scale: 1, rotate: 0 }] }),
      shaper,
    )!;
    expect(groupAt(letterMoved.svg, markIndex)).not.toBe(groupAt(base.svg, markIndex));
  });

  it('places independent ornaments behind or above the text and sizes the box', () => {
    const base = { id: 'star-eight', x: 3, y: 0, scale: 1, rotate: 0, color: '', opacity: 1, layer: 'front' as const };
    const plain = compose(spec({ text: 'نص' }), shaper)!;
    const front = compose(spec({ text: 'نص', ornaments: [base] }), shaper)!;
    const behind = compose(spec({ text: 'نص', ornaments: [{ ...base, layer: 'behind' }] }), shaper)!;
    expect(front.svg).toContain('class="cali-ornament"');
    expect(front.width).toBeGreaterThan(plain.width);
    expect(front.svg.indexOf('cali-ornament')).toBeGreaterThan(front.svg.lastIndexOf('cali-word'));
    expect(behind.svg.indexOf('cali-ornament')).toBeLessThan(behind.svg.indexOf('cali-word'));
    expect(behind.svg).toContain('data-ornament="star-eight"');
  });

  it('draws gradient ink, outlines and a shadow', () => {
    const gradient = compose(spec({ color: 'gold', color2: 'accent' }), shaper)!;
    expect(gradient.svg).toContain('<linearGradient id="caliInk');
    expect(gradient.svg).toMatch(/fill="url\(#caliInk\d+\)"/);
    const second = compose(spec({ color: 'gold', color2: 'accent' }), shaper)!;
    expect(second.svg.match(/id="(caliInk\d+)"/)?.[1]).not.toBe(gradient.svg.match(/id="(caliInk\d+)"/)?.[1]);
    const outlined = compose(spec({ color: 'gold', outlineColor: '#123456', outlineWidth: 4, shadowColor: 'green' }), shaper)!;
    expect(outlined.svg).toContain('stroke="#123456"');
    expect(outlined.svg).toContain('stroke-width="40"');
    expect(outlined.svg).toContain('fill="#1b5e20"');
    expect(outlined.svg).toContain('fill-opacity="0.45"');
    const palette = compose(spec({ color: 'text', palette: ['gold', 'green'] }), shaper)!;
    expect(palette.svg).toContain('fill="#a67c00"');
    expect(palette.svg).toContain('fill="#1b5e20"');
    // TikZ keeps the gradient and the translucent shadow
    const tikz = calligraphyToTikz(outlined.svg)!;
    expect(tikz.picture).toContain('\\fill[swcali');
    expect(calligraphyToTikz(gradient.svg)!.picture).toContain('\\shade[');
  });
});
