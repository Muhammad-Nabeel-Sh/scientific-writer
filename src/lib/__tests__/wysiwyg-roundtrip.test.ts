// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { wpSchema as S } from '$lib/wysiwyg/schema';

/** Visible text of rendered Markdown (what a reader sees). */
function visible(md: string): string {
  const div = document.createElement('div');
  div.innerHTML = renderDocument(md).html;
  div.querySelectorAll('.katex-mathml').forEach((e) => e.remove());
  return (div.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const SAMPLE = `---
lang: ar
---

# المقدمة {.عنوان-فصل}

كتب [الطالب]{.مصطلح} الدرس في **المكتبة** بعد *العصر*، واستعمل $\\jaa س$ في الحل[^1].
سطر ثان في الفقرة نفسها مع [رابط](https://example.com) و\`كود\`.

نص الحاشية. {.حاشية}

- بند أول
- بند **ثان**
  - بند فرعي

1. أول
2. ثان

> اقتباس فيه ~~شطب~~ و{++إضافة++} و{--حذف--}.

$$
\\rsum_{ك=1}^{ن} ك
$$ {#eq:sum}

| أ | ب |
|---|---|
| ١ | ٢ |

قال تعالى: {إن الصلاة كانت على المؤمنين كتابا موقوتا} وانظر [ref:eq:sum] و[@smith2020] و[[ملاحظة]].

[^1]: حاشية الفقرة.
`;

describe('Markdown ⇄ word-processor document', () => {
  it('an untouched document is written back byte for byte', () => {
    const { doc, sources } = markdownToDoc(SAMPLE, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(SAMPLE);
  });

  it('editable blocks become editable nodes; the rest stay protected', () => {
    const { doc } = markdownToDoc(SAMPLE, { renderBlocks: false });
    const types: string[] = [];
    doc.forEach((n) => types.push(n.type.name === 'raw_block' ? `raw:${n.attrs.kind}` : n.type.name));
    expect(types).toContain('heading');
    expect(types).toContain('bullet_list');
    expect(types).toContain('ordered_list');
    expect(types).toContain('blockquote');
    expect(types).toContain('raw:frontmatter');
    expect(types).toContain('raw:math_block');
    expect(types).toContain('table'); // pipe tables are editable since SP1
    expect(types.some((t) => t === 'raw:footnote_block' || t === 'raw:footnotes')).toBe(true);
    // one paragraph per line, as in the preview
    expect(types.filter((t) => t === 'paragraph').length).toBeGreaterThanOrEqual(4);
  });

  it('re-serialising every block (as if all were edited) keeps what the reader sees', () => {
    const { doc } = markdownToDoc(SAMPLE, { renderBlocks: false });
    const fresh = docToMarkdown(doc); // no sources: every block serialised
    expect(visible(fresh)).toBe(visible(SAMPLE));
    // and is stable from then on
    const again = markdownToDoc(fresh, { renderBlocks: false });
    expect(docToMarkdown(again.doc)).toBe(fresh);
  });

  it('typed text that looks like Markdown stays text', () => {
    const p = S.node('paragraph', { gap: '' }, [S.text('# ليس عنوانًا و*ليس مائلًا* و[ليس رابطًا] و$ {.x}')]);
    const md = docToMarkdown(S.node('doc', null, [p]));
    expect(visible(md)).toBe('# ليس عنوانًا و*ليس مائلًا* و[ليس رابطًا] و$ {.x}');
  });

  it('a style is a short marker, never CSS', () => {
    const p = S.node('paragraph', { gap: '', style: 'حاشية' }, [S.text('نص', [S.marks.char_style.create({ name: 'مصطلح' })]), S.text(' عادي')]);
    expect(docToMarkdown(S.node('doc', null, [p]))).toBe('[نص]{.مصطلح} عادي {.حاشية}');
  });

  it('emphasis around spaces is written validly', () => {
    const p = S.node('paragraph', { gap: '' }, [S.text('أ '), S.text(' عريض ', [S.marks.strong.create()]), S.text('ب')]);
    expect(docToMarkdown(S.node('doc', null, [p]))).toBe('أ  **عريض** ب');
  });

  it('round-trips every golden fixture', () => {
    const dir = 'tests/fixtures';
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
      const text = readFileSync(`${dir}/${f}`, 'utf8');
      const { doc, sources } = markdownToDoc(text, { renderBlocks: false });
      expect(docToMarkdown(doc, sources), f).toBe(text);
      expect(visible(docToMarkdown(doc)), f).toBe(visible(text));
    }
  });
});
