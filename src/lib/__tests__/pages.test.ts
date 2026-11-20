/** UE9: the note tree as pages. */
import { describe, it, expect } from 'vitest';
import { pathTo, pageTitle, renamePage, setPageIcon, addPageAfter } from '$lib/pages';
import type { TreeNode } from '$lib/stores';

const TREE: TreeNode[] = [
  {
    id: 'f1',
    name: 'الباب الأول',
    type: 'folder',
    children: [
      { id: 'n1', name: 'الفصل الأول.md', type: 'note' },
      { id: 'n2', name: 'صفحة جديدة.md', type: 'note' },
    ],
  },
  { id: 'n3', name: 'الخاتمة.md', type: 'note' },
];

describe('pages', () => {
  it('finds the path to a page (breadcrumbs)', () => {
    expect(pathTo(TREE, 'n1')!.map(pageTitle)).toEqual(['الباب الأول', 'الفصل الأول']);
    expect(pathTo(TREE, 'n3')!.map(pageTitle)).toEqual(['الخاتمة']);
    expect(pathTo(TREE, 'zz')).toBeNull();
  });

  it('renames from the title (keeps .md, drops characters a file name cannot have)', () => {
    const t = renamePage(TREE, 'n1', 'مقدمة: البحث')!;
    expect(pathTo(t, 'n1')!.at(-1)!.name).toBe('مقدمة البحث.md');
    expect(renamePage(TREE, 'n1', '  ')).toBeNull();
    expect(renamePage(TREE, 'n1', 'الفصل الأول')).toBeNull();
    expect(pathTo(TREE, 'n1')!.at(-1)!.name).toBe('الفصل الأول.md'); // the original is untouched
  });

  it('sets and removes an icon', () => {
    const t = setPageIcon(TREE, 'n3', '📜');
    expect(pathTo(t, 'n3')!.at(-1)!.icon).toBe('📜');
    expect('icon' in pathTo(setPageIcon(t, 'n3', ''), 'n3')!.at(-1)!).toBe(false);
  });

  it('adds a page right after another, with a free title', () => {
    const r = addPageAfter(TREE, 'n1', 'new', 'صفحة جديدة');
    expect(r.title).toBe('صفحة جديدة 2');
    expect(r.tree[0].children!.map((n) => n.id)).toEqual(['n1', 'new', 'n2']);
    expect(r.node).toMatchObject({ id: 'new', name: 'صفحة جديدة 2.md', type: 'note' });
  });
});
