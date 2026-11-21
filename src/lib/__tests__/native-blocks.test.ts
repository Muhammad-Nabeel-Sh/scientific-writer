/** M2: native nodes — underline, combined character styles, page breaks. */
import { describe, it, expect } from 'vitest';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { wpSchema as S } from '$lib/wysiwyg/schema';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { paginate } from '$lib/publish/paginate';

const marksOf = (md: string) => {
  const doc = importMarkdown(md);
  const out: string[][] = [];
  doc.descendants((n) => {
    if (n.isText) out.push(n.marks.map((m) => (m.type.name === 'char_style' ? `style:${[m.attrs.name, ...(m.attrs.extra?.classes ?? [])].join('+')}` : m.type.name)));
    return true;
  });
  return { doc, out };
};

describe('underline (M2)', () => {
  it('is a mark of its own, written as the تسطير style', () => {
    const { doc, out } = marksOf('قبل [مسطّر]{.تسطير} بعد\n');
    expect(out[1]).toEqual(['underline']);
    expect(exportMarkdown(doc).trimEnd()).toBe('قبل [مسطّر]{.تسطير} بعد');
  });

  it('combines with a character style in one span', () => {
    const { doc, out } = marksOf('[كلمة]{.مصطلح .تسطير}\n');
    expect(out[0].sort()).toEqual(['style:مصطلح', 'underline']);
    expect(exportMarkdown(doc).trimEnd()).toBe('[كلمة]{.مصطلح .تسطير}');
  });

  it('typed in the editor, it renders as underlined text', () => {
    const p = S.node('paragraph', null, [S.text('نص', [S.marks.underline.create(), S.marks.strong.create()])]);
    const md = docToMarkdown(S.node('doc', null, [p]));
    expect(renderDocument(md, {}).html).toContain('تسطير');
    expect(exportMarkdown(importMarkdown(md))).toBe(md);
  });
});

describe('combined character styles (M2)', () => {
  it('several styles on one word survive the round trip and render as classes', () => {
    const { doc, out } = marksOf('[word]{.أجنبي .مصطلح}\n');
    expect(out[0]).toEqual(['style:أجنبي+مصطلح']);
    const md = exportMarkdown(doc);
    expect(md.trimEnd()).toBe('[word]{.أجنبي .مصطلح}');
    const html = renderDocument(md, {}).html;
    expect(html).toMatch(/class="[^"]*أجنبي[^"]*مصطلح/);
  });
});

describe('page breaks (M2)', () => {
  const MD = 'الأولى\n\n\\pagebreak\n\nالثانية\n';

  it('a \\pagebreak line becomes a page-break node and comes back unchanged', () => {
    const { doc, sources } = markdownToDoc(MD, { renderBlocks: false });
    expect(doc.child(1).type.name).toBe('page_break');
    expect(docToMarkdown(doc, sources)).toBe(MD);
    expect(docToMarkdown(doc)).toBe(MD.trimEnd() + '\n');
  });

  it('renders as a page break in the preview', () => {
    const html = renderDocument(MD, {}).html;
    expect(html).toContain('class="page-break"');
    expect(renderDocument('a \\pagebreak b\n', {}).html).not.toContain('page-break');
  });

  it('reaches the exporters as a page break', () => {
    const doc = parseDocument(MD);
    expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'pageBreak', 'paragraph']);
  });

  it('the paged view starts a new page after it, with no blank page at a page top', () => {
    const { pages } = paginate([{ height: 100 }, { height: 0, pageBreak: true }, { height: 100 }], { pageHeight: 1000 } as any);
    expect(pages.map((p) => [p.first, p.end])).toEqual([[0, 2], [2, 3]]);
    const top = paginate([{ height: 0, pageBreak: true }, { height: 100 }], { pageHeight: 1000 } as any);
    expect(top.pages.length).toBe(1);
  });
});

describe('suggestions remember who and when (M2)', () => {
  it('the author and date are kept in the document file, not in the Markdown', async () => {
    const { serializeDocument, parseDocumentFile } = await import('$lib/document/format');
    const mark = S.marks.ins.create({ author: 'سارة', date: '2026-11-21' });
    const doc = S.node('doc', null, [S.node('paragraph', null, [S.text('مضاف', [mark])])]);
    const back = parseDocumentFile(serializeDocument(doc)).doc;
    expect(back.child(0).child(0).marks[0].attrs).toEqual({ author: 'سارة', date: '2026-11-21' });
    expect(docToMarkdown(back).trim()).toBe('{++مضاف++}');
  });
});
