// @vitest-environment jsdom
/** Publish: previewing the whole book or thesis (book.ts). */
import { describe, it, expect } from 'vitest';
import { assembleBook, pagesOf, projectOf } from '$lib/publish/book';
import { renderDocument } from '$lib/markdown';
import type { TreeNode } from '$lib/stores';

const tree: TreeNode[] = [
  { id: 'old', name: 'مشروع قديم', type: 'folder', children: [{ id: 'o1', name: 'أ.md', type: 'note' }] },
  {
    id: 'thesis',
    name: 'رسالة',
    type: 'folder',
    children: [
      { id: 'intro', name: 'المقدمة.md', type: 'note' },
      { id: 'part', name: 'الباب الأول', type: 'folder', children: [{ id: 'ch1', name: 'الفصل الأول.md', type: 'note' }, { id: 'ch2', name: 'الفصل الثاني.md', type: 'note' }] },
      { id: 'refs', name: 'الخاتمة.md', type: 'note' },
    ],
  },
  { id: 'loose', name: 'ملاحظة.md', type: 'note' },
];

describe('the whole book', () => {
  it('is the project holding the open page, its pages in tree order', () => {
    expect(projectOf(tree, 'ch2')?.id).toBe('thesis');
    expect(projectOf(tree, 'loose')).toBeNull();
    expect(pagesOf(projectOf(tree, 'ch1')!)).toEqual(['intro', 'ch1', 'ch2', 'refs']);
  });

  it('keeps the first front matter only, and each chapter’s footnotes its own', () => {
    const book = assembleBook([
      { id: 'intro', text: '---\ntitle: رسالة\n---\n\n# المقدمة\n\nنص[^1].\n\n[^1]: حاشية المقدمة.\n' },
      { id: 'ch1', text: '---\nlayout: thesis\n---\n# الفصل الأول\n\nنص آخر[^1].\n\n[^1]: حاشية الفصل.\n' },
    ]);
    expect(book.markdown.match(/^---/gm)?.length).toBe(2); // one front matter block (open + close)
    expect(book.markdown).not.toContain('layout: thesis');
    const html = renderDocument(book.markdown, {}).html;
    expect(html).toContain('حاشية المقدمة');
    expect(html).toContain('حاشية الفصل');
    expect(book.markdown.slice(book.starts.get('ch1')!)).toMatch(/^# الفصل الأول/);
  });

  it('a single page is shown as it is', () => {
    const text = 'نص[^1]\n\n[^1]: ح\n';
    expect(assembleBook([{ id: 'a', text }]).markdown).toBe(text);
  });
});
