/**
 * Pages (UE9): the note tree seen as nested pages — the path to a page
 * (breadcrumbs), renaming from the page title, a page's icon, and new
 * sub-pages. Pure tree operations; callers save the tree.
 */
import type { TreeNode } from './stores';

/** The folders above note `id`, outermost first, and the note itself; null when it is not in the tree. */
export function pathTo(tree: TreeNode[], id: string): TreeNode[] | null {
  for (const n of tree) {
    if (n.id === id) return [n];
    if (n.children) {
      const sub = pathTo(n.children, id);
      if (sub) return [n, ...sub];
    }
  }
  return null;
}

/** The page's title: the note's name without ".md". */
export function pageTitle(node: TreeNode): string {
  return node.name.replace(/\.md$/i, '');
}

/** A copy of the tree with `fn` applied to node `id`. */
function update(tree: TreeNode[], id: string, fn: (n: TreeNode) => TreeNode): TreeNode[] {
  return tree.map((n) => (n.id === id ? fn(n) : n.children ? { ...n, children: update(n.children, id, fn) } : n));
}

/** Rename a note from its page title (".md" is kept on notes). Null when the title is empty or unchanged. */
export function renamePage(tree: TreeNode[], id: string, title: string): TreeNode[] | null {
  const clean = title.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  const node = pathTo(tree, id)?.at(-1);
  if (!node || !clean || pageTitle(node) === clean) return null;
  return update(tree, id, (n) => ({ ...n, name: n.type === 'note' ? `${clean}.md` : clean }));
}

/** Set (or with '' remove) a page's icon. */
export function setPageIcon(tree: TreeNode[], id: string, icon: string): TreeNode[] {
  return update(tree, id, (n) => {
    const { icon: _old, ...rest } = n as TreeNode & { icon?: string };
    return icon ? { ...rest, icon } : rest;
  });
}

/** A unique title among `siblings` ("صفحة جديدة", "صفحة جديدة ٢" …). */
function uniqueTitle(siblings: TreeNode[], base: string): string {
  const taken = new Set(siblings.map(pageTitle));
  if (!taken.has(base)) return base;
  for (let k = 2; ; k++) {
    const name = `${base} ${k}`;
    if (!taken.has(name)) return name;
  }
}

/**
 * A new page next to page `id` (in the same folder), right after it. Returns
 * the new tree, the new note and its title (for the link to insert).
 */
export function addPageAfter(tree: TreeNode[], id: string, newId: string, base: string): { tree: TreeNode[]; node: TreeNode; title: string } {
  const insert = (list: TreeNode[]): TreeNode[] | null => {
    const i = list.findIndex((n) => n.id === id);
    if (i !== -1) {
      const title = uniqueTitle(list, base);
      const node: TreeNode = { id: newId, name: `${title}.md`, type: 'note' };
      found = { node, title };
      return [...list.slice(0, i + 1), node, ...list.slice(i + 1)];
    }
    for (let k = 0; k < list.length; k++) {
      const c = list[k].children;
      if (!c) continue;
      const sub = insert(c);
      if (sub) return list.map((n, j) => (j === k ? { ...n, children: sub } : n));
    }
    return null;
  };
  let found: { node: TreeNode; title: string } | null = null;
  const next = insert(tree);
  if (next && found) return { tree: next, ...(found as { node: TreeNode; title: string }) };
  // not in the tree (a loose note): at the top level
  const title = uniqueTitle(tree, base);
  const node: TreeNode = { id: newId, name: `${title}.md`, type: 'note' };
  return { tree: [...tree, node], node, title };
}
