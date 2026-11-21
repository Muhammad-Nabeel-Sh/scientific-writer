/** PB1/PB2: the block paginator. */
import { describe, it, expect } from 'vitest';
import { paginate, pageOfBlock, type BlockBox } from '$lib/publish/paginate';
import { longDocument } from './fixtures/long-document';

const blocks = (...h: number[]): BlockBox[] => h.map((height) => ({ height }));
const spans = (r: ReturnType<typeof paginate>) => r.pages.map((p) => (p.blank ? 'blank' : `${p.first}-${p.end}`));

describe('paginate', () => {
  it('fills pages and never splits a block', () => {
    expect(spans(paginate(blocks(40, 40, 40, 40, 40), { pageHeight: 100 }))).toEqual(['0-2', '2-4', '4-5']);
  });

  it('keeps a heading with the block after it', () => {
    const b: BlockBox[] = [{ height: 70 }, { height: 20, heading: 2 }, { height: 40 }];
    expect(spans(paginate(b, { pageHeight: 100 }))).toEqual(['0-1', '1-3']);
  });

  it('starts chapters on a new page, and on a recto when asked', () => {
    const b: BlockBox[] = [{ height: 30, heading: 1 }, { height: 30 }, { height: 30, heading: 1 }, { height: 30 }];
    expect(spans(paginate(b, { pageHeight: 100 }))).toEqual(['0-2', '2-4']);
    expect(spans(paginate(b, { pageHeight: 100, chapterStart: 'odd' }))).toEqual(['0-2', 'blank', '2-4']);
  });

  it('makes room for footnotes at the bottom of their page', () => {
    const b: BlockBox[] = [{ height: 40 }, { height: 40, notes: 20 }, { height: 10 }];
    // 40 + 40 + notes 20 + separator 12 = 112 > 100: the second block moves
    expect(spans(paginate(b, { pageHeight: 100 }))).toEqual(['0-1', '1-3']);
  });

  it('reports a block taller than a page (it gets its own page)', () => {
    const r = paginate(blocks(30, 150, 30), { pageHeight: 100 });
    expect(spans(r)).toEqual(['0-1', '1-2', '2-3']);
    expect(r.overfull).toEqual([1]);
  });

  it('finds the page of a block', () => {
    const r = paginate([{ height: 30, heading: 1 }, { height: 30 }, { height: 30, heading: 1 }], { pageHeight: 100, chapterStart: 'odd' });
    expect([0, 1, 2].map((i) => pageOfBlock(r.pages, i))).toEqual([0, 0, 2]);
  });

  it('paginates the 300-page fixture’s blocks in a few milliseconds', () => {
    const md = longDocument(60);
    // ~one box per source line, varied heights
    const boxes: BlockBox[] = md.split('\n').map((l, i) => ({ height: 20 + (l.length % 90), heading: /^## /.test(l) ? 1 : /^### /.test(l) ? 2 : undefined, notes: l.includes('[^') ? 18 : 0 }));
    const t0 = performance.now();
    const r = paginate(boxes, { pageHeight: 900, chapterStart: 'odd' });
    const ms = performance.now() - t0;
    expect(r.pages.length).toBeGreaterThan(60);
    expect(ms).toBeLessThan(50);
  });
});

describe('blocks carried over to the next page', () => {
  it('a paragraph that does not fit is cut at a line and continues on the next page', () => {
    // a 10-line paragraph (20 px lines) after 50 px of text, on 100 px pages
    const lines = Array.from({ length: 10 }, (_, k) => (k + 1) * 20);
    const r = paginate([{ height: 50 }, { height: 200, breaks: lines }], { pageHeight: 100 });
    expect(r.pages.map((p) => [p.first, p.end, p.startOffset ?? 0, p.endOffset ?? null])).toEqual([
      [0, 2, 0, 40], // 50 + two lines
      [1, 2, 40, 140], // five more lines
      [1, 2, 140, null], // the last three
    ]);
    expect(r.overfull).toEqual([]);
  });

  it('asks for the cut points only when a cut is needed', () => {
    let asked = 0;
    const breaks = () => (asked++, [20, 40, 60]);
    paginate([{ height: 60, breaks }], { pageHeight: 100 });
    expect(asked).toBe(0);
    paginate([{ height: 60 }, { height: 60, breaks }], { pageHeight: 100 });
    expect(asked).toBe(1);
  });

  it('headings and blocks without cut points are never split', () => {
    const r = paginate([{ height: 60 }, { height: 60 }], { pageHeight: 100 });
    expect(r.pages.map((p) => p.endOffset ?? null)).toEqual([null, null]);
  });

  it('a split block is found on its first page', () => {
    const r = paginate([{ height: 50 }, { height: 200, breaks: Array.from({ length: 10 }, (_, k) => (k + 1) * 20) }, { height: 10 }], { pageHeight: 100 });
    expect(pageOfBlock(r.pages, 1)).toBe(0);
    expect(pageOfBlock(r.pages, 2)).toBe(2);
  });
});
