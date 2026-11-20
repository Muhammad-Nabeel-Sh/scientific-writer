/** PB7: preflight checks. */
import { describe, it, expect } from 'vitest';
import { preflight, pixelsFor300dpi, type PreflightFacts } from '$lib/publish/preflight';

const base: PreflightFacts = { pageCount: 8, overfullPages: [], blankPages: [], references: [], images: [], fonts: [], booklet: false };
const text = (kind: string, data: Record<string, string | number>) => `${kind}:${JSON.stringify(data)}`;

describe('preflight', () => {
  it('passes a clean document', () => {
    expect(preflight(base, text)).toEqual([]);
  });

  it('flags overfull and blank pages, unknown references and missing fonts', () => {
    const r = preflight({ ...base, overfullPages: [3], blankPages: [4], references: ['[ref:eq:x]'], fonts: [{ family: 'Mazeri', available: false }, { family: 'Amiri', available: true }] }, text);
    expect(r.map((i) => [i.kind, i.severity, i.page ?? null])).toEqual([
      ['overfull', 'error', 3],
      ['blank', 'warning', 4],
      ['reference', 'error', null],
      ['font', 'error', null],
    ]);
  });

  it('flags images under 300 dpi at their placed size', () => {
    expect(pixelsFor300dpi(25.4)).toBe(300);
    const r = preflight({ ...base, images: [{ src: 'a.png', naturalWidth: 600, placedMm: 100, page: 2 }, { src: 'b.png', naturalWidth: 1300, placedMm: 100 }] }, text);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'image', page: 2 });
    expect(r[0].detail).toContain('"dpi":152');
  });

  it('asks a booklet for a multiple of 4 pages', () => {
    expect(preflight({ ...base, booklet: true, pageCount: 10 }, text)[0].detail).toContain('"add":2');
    expect(preflight({ ...base, booklet: true, pageCount: 12 }, text)).toEqual([]);
  });
});
