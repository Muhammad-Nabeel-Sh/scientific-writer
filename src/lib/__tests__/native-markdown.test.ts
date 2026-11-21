/** M6: Markdown as import / export / a view of the document. */
import { describe, it, expect } from 'vitest';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { wpSchema as S } from '$lib/wysiwyg/schema';
import { getAllTemplates } from '$lib/templates';

describe('editing the document as Markdown (M6)', () => {
  it('unchanged paragraphs keep their nodes — and what Markdown cannot hold', () => {
    const ins = S.marks.ins.create({ author: 'سارة', date: '2026-11-21' });
    const doc = S.node('doc', null, [
      S.node('paragraph', null, [S.text('أولى ', []), S.text('مضاف', [ins])]),
      S.node('paragraph', { gap: '\n\n' }, [S.text('ثانية')]),
      S.node('paragraph', { gap: '\n\n' }, [S.text('ثالثة')]),
    ]);
    const md = exportMarkdown(doc).replace('ثانية', 'ثانية معدّلة');
    const next = importMarkdown(md, undefined, doc);
    expect(next.child(0)).toBe(doc.child(0)); // same node: the suggestion's author is kept
    expect(next.child(0).child(1).marks[0].attrs.author).toBe('سارة');
    expect(next.child(1).textContent).toBe('ثانية معدّلة');
    expect(next.child(2)).toBe(doc.child(2));
    expect(exportMarkdown(next)).toBe(md);
  });

  it('without an earlier document, import is a plain import', () => {
    const md = 'نص\n';
    expect(exportMarkdown(importMarkdown(md))).toBe(md);
  });

  it('import → export of every template reads the same (nothing silently dropped)', () => {
    for (const tpl of getAllTemplates()) {
      for (const md of Object.values(tpl.generate().samples)) {
        const once = exportMarkdown(importMarkdown(md));
        expect(exportMarkdown(importMarkdown(once))).toBe(once);
        // every word of the note is still there
        const words = (s: string) => s.match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
        expect(words(once)).toBe(words(md));
      }
    }
  });
});
