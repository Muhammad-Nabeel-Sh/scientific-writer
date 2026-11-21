/** M5: links follow a renamed page; panels read the document's Markdown. */
import { describe, it, expect } from 'vitest';
import { renameWikiLinks, extractWikiLinks } from '$lib/backlinks';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { analyzeOutline } from '$lib/markdown';

describe('renaming a page (M5)', () => {
  it('renames plain and labelled links to it, and nothing else', () => {
    const md = 'انظر [[الفصل الأول]] و[[ الفصل الأول |المقدمة]] و[[الفصل الثاني]] و`[[الفصل الأول]]` نص.';
    const out = renameWikiLinks(md, 'الفصل الأول', 'التمهيد');
    expect(out).toBe('انظر [[التمهيد]] و[[التمهيد|المقدمة]] و[[الفصل الثاني]] و`[[التمهيد]]` نص.');
    expect(renameWikiLinks(md, 'غير موجود', 'x')).toBe(md);
  });

  it('a renamed link in a stored document survives the document round trip', () => {
    const doc = importMarkdown('مرجع: [[قديم]].\n');
    const next = renameWikiLinks(exportMarkdown(doc), 'قديم', 'جديد');
    expect(extractWikiLinks(exportMarkdown(importMarkdown(next)))).toEqual(['جديد']);
  });
});

describe('panels on documents (M5)', () => {
  it('the outline of a stored document is the outline of its note', () => {
    const md = '# أ\n\nنص\n\n::: نظرية\n## داخل الحاوية\n:::\n\n```js\n# ليس عنوانًا\n```\n';
    const fromDoc = analyzeOutline(exportMarkdown(importMarkdown(md)));
    expect(fromDoc.map((h) => [h.level, h.text])).toEqual([
      [1, 'أ'],
      [2, 'داخل الحاوية'],
    ]);
  });
});
