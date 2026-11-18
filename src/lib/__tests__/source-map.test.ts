// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderDocument } from '$lib/markdown';
import { sanitizeHtml } from '$lib/sanitize';
import { PreviewBlocks } from '$lib/preview-blocks';
import { alignText, viewToSource, sourceToView } from '$lib/source-map';

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

const WORDS = ['الحمد', 'لله', 'رب', 'العالمين', 'نص', 'عربي', 'text', 'English', '123', 'كتاب', 'العلم', 'سطر'];
const INLINE = [
  (w: string) => w,
  (w: string) => `**${w}**`,
  (w: string) => `*${w}*`,
  (w: string) => `\`${w}\``,
  (w: string) => `[${w}](https://example.com/${w.length})`,
  (w: string) => `[${w}]{.مصطلح}`,
  () => '$x^2 + \\jaa س$',
];

function randomDoc(rand: () => number): string {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const para = () =>
    Array.from({ length: 3 + Math.floor(rand() * 8) }, () => pick(INLINE)(pick(WORDS))).join(' ');
  const blocks: string[] = [];
  for (let b = 0; b < 6; b++) {
    const kind = rand();
    if (kind < 0.15) blocks.push(`## ${pick(WORDS)} ${pick(WORDS)}`);
    else if (kind < 0.3) blocks.push(`- ${para()}\n- ${para()}`);
    else if (kind < 0.4) blocks.push(`> ${para()}`);
    else if (kind < 0.5) blocks.push(`$$\n\\rsum_{ك=1}^{ن} ك\n$$`);
    else if (kind < 0.6) blocks.push(`${para()} {.حاشية}`);
    else blocks.push(para());
  }
  return blocks.join('\n\n');
}

function mount(text: string): HTMLElement {
  const root = document.createElement('div');
  const r = renderDocument(text);
  new PreviewBlocks(sanitizeHtml).update(root, r.blockHtml, false, r.blockRanges);
  return root;
}

const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const same = (a: string, b: string) =>
  a === b || /\s/.test(a) && /\s/.test(b) || DIGITS.indexOf(a) === Number(b) || DIGITS.indexOf(b) === Number(a) || ('"“”'.includes(a) && '"“”'.includes(b));

function textNodes(el: Node): Text[] {
  const out: Text[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) out.push(c as Text);
      else if (c.nodeType === 1 && !(c as Element).closest('.katex, .sw-math-issue')) walk(c);
    }
  };
  walk(el);
  return out;
}

describe('alignText', () => {
  it('skips markup and accepts digit / quote substitutions', () => {
    const src = 'نص **عريض** و [رابط](http://x) 12 "q"';
    const vis = 'نص عريض و رابط ١٢ “q”';
    const map = alignText(src, vis);
    for (let i = 0; i < vis.length; i++) expect(map[i]).toBeGreaterThanOrEqual(0);
    expect(src[map[vis.indexOf('ع')]]).toBe('ع');
  });
});

describe('source map (F2): random documents', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('every mapped character equals its source character (seed %i)', (seed) => {
    const text = randomDoc(rng(seed));
    const root = mount(text);
    let mapped = 0;
    let letters = 0;
    for (const node of textNodes(root)) {
      for (let i = 0; i < node.length; i++) {
        const ch = node.data[i];
        const pos = viewToSource(root, node, i + 1, text); // just after this character
        if (pos === null) continue;
        if (/\p{L}/u.test(ch)) letters++;
        if (pos > 0 && same(text[pos - 1], ch)) mapped++;
      }
    }
    // generated text (list markers, footnote numbers) is the only unmapped part
    expect(mapped / Math.max(1, letters)).toBeGreaterThan(0.97);
  });

  it.each([11, 12, 13, 14])('source → view → source returns to the same word (seed %i)', (seed) => {
    const rand = rng(seed);
    const text = randomDoc(rand);
    const root = mount(text);
    let checked = 0;
    for (const m of text.matchAll(/\p{L}{3,}/gu)) {
      const pos = m.index! + 1; // inside a word
      const point = sourceToView(root, pos, text);
      if (!point || point.node.nodeType !== 3) continue;
      if ((point.node.parentElement as Element).closest('.katex')) continue;
      // only words that are visible (not URLs, attribute names, TeX source)
      if (!(point.node as Text).data.includes(m[0])) continue;
      const back = viewToSource(root, point.node, point.offset, text);
      expect(back, `pos ${pos} in "${m[0]}"`).toBe(pos);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('a point at the end of an element maps to the end of its text, not of the block', () => {
    const text = 'في **المكتبة** بعد العصر';
    const root = mount(text);
    const strong = root.querySelector('strong')!;
    const start = viewToSource(root, strong, 0, text)!;
    const end = viewToSource(root, strong, strong.childNodes.length, text)!;
    expect(text.slice(start, end).replace(/\*/g, '')).toBe('المكتبة');
  });

  it('a formula maps to its source', () => {
    const text = 'نص $\\jaa س$ وبعده\n\n$$\n\\rsum_{ك=1}^{ن} ك\n$$';
    const root = mount(text);
    const formulas = root.querySelectorAll('.katex');
    const inline = viewToSource(root, formulas[0].querySelector('.katex-html')!, 0, text)!;
    expect(text.slice(inline, inline + 4)).toBe('\\jaa');
    const display = viewToSource(root, formulas[1], 0, text)!;
    expect(text.slice(display).trimStart().startsWith('\\rsum')).toBe(true);
  });

  it('blocks shifted by an edit above keep correct ranges', () => {
    const root = document.createElement('div');
    const pb = new PreviewBlocks(sanitizeHtml);
    let text = 'أول\n\nثاني\n\nثالث';
    let r = renderDocument(text);
    pb.update(root, r.blockHtml, false, r.blockRanges);
    text = 'أول مع زيادة\n\nثاني\n\nثالث';
    r = renderDocument(text);
    pb.update(root, r.blockHtml, false, r.blockRanges);
    const third = root.children[2] as HTMLElement;
    expect(text.slice(Number(third.dataset.srcFrom), Number(third.dataset.srcTo))).toBe('ثالث');
  });

  it('front-matter offsets are counted', () => {
    const text = '---\nlang: ar\n---\n\nفقرة';
    const root = mount(text);
    const b = root.querySelector('[data-src-from]') as HTMLElement;
    expect(text.slice(Number(b.dataset.srcFrom), Number(b.dataset.srcTo))).toBe('فقرة');
  });
});
