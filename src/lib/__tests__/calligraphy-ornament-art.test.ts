/** CL27: illuminated frames and separators — drawable everywhere, enclosing the text, exportable to TikZ. */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as hb from 'harfbuzzjs';
import { HbShaper } from '$lib/calligraphy/shaper';
import { compose } from '$lib/calligraphy/compose';
import { calligraphyToTikz } from '$lib/calligraphy/latex-tikz';
import { ART_DIVIDERS, ART_FRAMES, drawArtFrame } from '$lib/calligraphy/ornament-art';
import { ORNAMENTS, PLACEABLE_ORNAMENTS, dividerSvg, drawFrame, framePreviewSvg } from '$lib/calligraphy/ornaments';
import { isPathData, parseCalligraphy } from '$lib/calligraphy/spec';
import { BUILTIN_FONTS } from '$lib/calligraphy';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const shaper = new HbShaper(hb);
beforeAll(() => {
  const f = BUILTIN_FONTS.find((x) => x.id === 'ruqaa')!;
  shaper.addFont(f.id, new Uint8Array(readFileSync(ROOT + 'static' + f.file)));
});
const base = () => parseCalligraphy('font: ruqaa\n---\nبسم الله الرحمن الرحيم').spec;

/** Every element is one TikZ understands, with no transforms and plain path data. */
function exportSafe(svg: string) {
  const tags = [...svg.matchAll(/<([a-z]+)\b/g)].map((m) => m[1]);
  for (const tag of tags) expect(['path', 'circle', 'ellipse', 'rect', 'line', 'svg', 'desc', 'g', 'defs', 'linearGradient', 'stop']).toContain(tag);
  expect(svg).not.toMatch(/transform=/);
  for (const m of svg.matchAll(/ d="([^"]+)"/g)) expect(isPathData(m[1], 60000, 6000), m[1].slice(0, 40)).toBe(true);
  expect(svg).not.toContain('NaN');
}

describe('illuminated frames (CL27)', () => {
  const box = { minX: 0, minY: -800, maxX: 4000, maxY: 200 };

  it('are listed as frames and draw around the text', () => {
    for (const f of ART_FRAMES) {
      expect(ORNAMENTS.find((o) => o.id === f.id)?.kind, f.id).toBe('frame');
      const out = drawArtFrame(f.id, box, '#a67c00', 1000, 25)!;
      expect(out, f.id).not.toBeNull();
      exportSafe(out.svg);
      expect(out.box.minX, f.id).toBeLessThan(box.minX);
      expect(out.box.maxX, f.id).toBeGreaterThan(box.maxX);
      expect(out.box.minY, f.id).toBeLessThan(box.minY);
      expect(out.box.maxY, f.id).toBeGreaterThan(box.maxY);
    }
    expect(drawArtFrame('nope', box, '#000000', 1000, 25)).toBeNull();
  });

  it('every frame reaches drawFrame, composes, and survives TikZ', () => {
    for (const o of ORNAMENTS.filter((x) => x.kind === 'frame')) {
      expect(drawFrame(o.id, box, '#a67c00', 1000), o.id).not.toBeNull();
      const c = compose({ ...base(), frame: o.id, frameColor: '#a67c00' }, shaper)!;
      expect(c.svg, o.id).toContain('<path');
      const tikz = calligraphyToTikz(c.svg);
      expect(tikz?.picture, o.id).toMatch(/\\(fill|draw|filldraw)/);
    }
  });

  it('the oval seal stays an oval stamp, not a sliver, and hugs it', () => {
    const wide = { minX: 0, minY: -300, maxX: 8000, maxY: 100 };
    const seal = drawFrame('seal', wide, '#000000', 1000)!;
    const h = seal.box.maxY - seal.box.minY;
    const w = seal.box.maxX - seal.box.minX;
    expect(h / w).toBeGreaterThan(0.4);
    expect(h / w).toBeLessThan(0.6); // its box is the oval, not a square around it
  });
});

describe('illuminated separators (CL27)', () => {
  it('are listed, placeable and draw at the divider size', () => {
    for (const d of ART_DIVIDERS) {
      expect(ORNAMENTS.find((o) => o.id === d.id)?.kind, d.id).toBe('divider');
      expect(PLACEABLE_ORNAMENTS.some((p) => p.id === d.id), d.id).toBe(true);
      const svg = dividerSvg(d.id, '#a67c00', d.labelAr)!;
      expect(svg, d.id).toMatch(/^<svg [^>]*viewBox="0 0 1200 100"/);
      exportSafe(svg);
      expect(calligraphyToTikz(svg)?.picture, d.id).toMatch(/\\(fill|draw|filldraw)/);
    }
  });
});

describe('the Arabic book ornaments and the gallery (CL28)', () => {
  it('every ornament has a gallery category matching its kind', () => {
    for (const o of ORNAMENTS) {
      expect(['frame', 'separator', 'motif'], o.id).toContain(o.category);
      expect(o.kind === 'frame', o.id).toBe(o.category === 'frame');
    }
    const ids = (c: string) => ORNAMENTS.filter((o) => o.category === c).map((o) => o.id);
    expect(ids('frame')).toEqual(expect.arrayContaining(['jadwal', 'jadwal-red', 'hashiya', 'mihrab-lobed', 'cartouche', 'mihrab']));
    expect(ids('separator')).toEqual(expect.arrayContaining(['divider-dafira', 'divider-tawriq', 'divider-fleurons', 'divider-bulaq']));
    expect(ids('motif')).toEqual(expect.arrayContaining(['divider-khatima', 'divider-rosette', 'divider-palmette', 'divider-spandrel', 'divider-asterism', 'divider-manicule']));
  });

  it('motifs draw at their own proportions; separators are wide bands', () => {
    for (const o of ORNAMENTS.filter((x) => x.kind === 'divider')) {
      const svg = dividerSvg(o.id, '#a67c00', o.labelAr)!;
      expect(svg, o.id).not.toBeNull();
      exportSafe(svg);
      const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number);
      if (o.category === 'motif') expect(w / h, o.id).toBeLessThan(3);
      else expect(w / h, o.id).toBeGreaterThan(8);
    }
  });

  it('the rubricated jadwal keeps its red inner rules whatever the frame ink', () => {
    const out = drawFrame('jadwal-red', { minX: 0, minY: -500, maxX: 3000, maxY: 100 }, '#1a1a1a', 1000)!;
    expect(out.svg).toContain('stroke="#b71c1c"');
    expect(out.svg).toContain('stroke="#1a1a1a"');
  });

  it('every frame has a gallery preview (no font needed)', () => {
    for (const o of ORNAMENTS.filter((x) => x.kind === 'frame')) {
      const svg = framePreviewSvg(o.id, '#a67c00', o.labelAr);
      expect(svg, o.id).toMatch(/^<svg [^>]*viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/);
    }
    expect(framePreviewSvg('nope', '#000000', 'x')).toBeNull();
  });
});
