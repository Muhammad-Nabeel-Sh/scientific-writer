/**
 * Previewing the whole book or thesis in Publish (not only the open page).
 *
 * The project is the top-level folder holding the open page; its pages, in
 * the tree's order, are joined into one document for the paged view, so page
 * numbers, chapter starts, footnotes and equation numbers run through the
 * whole book. The open page is taken live from the editor; the others are
 * read once and kept.
 *
 * - Only the first page keeps its front matter (title, layout, cover …).
 * - Footnote labels are made unique per page (`[^1]` in two chapters would
 *   otherwise be one footnote).
 * - `starts` gives each page's offset in the joined text, so a place in the
 *   open page can be found in the book.
 */
import { derived, get, writable } from 'svelte/store';
import type { TreeNode } from '$lib/stores';
import { hierarchy, activeNoteId, noteContent, openTabs } from '$lib/stores';
import { appMode } from '$lib/modes';
import { readNote } from '$lib/fs';

export interface BookPage {
  id: string;
  text: string;
}

export interface Book {
  markdown: string;
  /** Offset of each page's text in `markdown`. */
  starts: Map<string, number>;
}

/** The project (top-level folder) holding page `id`, or null when it is at the root. */
export function projectOf(tree: TreeNode[], id: string): TreeNode | null {
  const holds = (n: TreeNode): boolean => n.id === id || !!n.children?.some(holds);
  return tree.find((n) => n.type === 'folder' && holds(n)) ?? null;
}

/** The pages of a folder, depth first, in the tree's order. */
export function pagesOf(node: TreeNode): string[] {
  if (node.type === 'note') return [node.id];
  return (node.children ?? []).flatMap(pagesOf);
}

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;

/** Footnote labels `[^x]` / `[^x]:` of one page, prefixed so they stay its own. */
function ownFootnotes(text: string, prefix: string): string {
  return text.replace(/\[\^([^\]\s]+)\]/g, (_m, label: string) => `[^${prefix}${label}]`);
}

export function assembleBook(pages: BookPage[]): Book {
  const starts = new Map<string, number>();
  let markdown = '';
  pages.forEach((p, k) => {
    let text = p.text;
    if (k > 0) text = text.replace(FRONT_MATTER, '');
    text = pages.length > 1 ? ownFootnotes(text, `p${k + 1}-`) : text;
    if (markdown && !markdown.endsWith('\n\n')) markdown += markdown.endsWith('\n') ? '\n' : '\n\n';
    starts.set(p.id, markdown.length);
    markdown += text;
  });
  return { markdown, starts };
}

/* ── the live book for the paged view ── */

/** Show the whole project in Publish (the ribbon's "whole book"). */
export const bookMode = writable(false);

const loaded = new Map<string, string>();
const loadedVersion = writable(0);

async function loadPages(ids: string[]): Promise<void> {
  const tabs = get(openTabs);
  const missing = ids.filter((id) => !loaded.has(id) && id !== get(activeNoteId) && !tabs.has(id));
  if (!missing.length) return;
  for (const id of missing) {
    try {
      loaded.set(id, await readNote(id));
    } catch {
      loaded.set(id, '');
    }
  }
  loadedVersion.update((n) => n + 1);
}

/** Pages re-read next time (after a save elsewhere, a workspace switch). */
export function forgetBookPages(): void {
  loaded.clear();
}

/** The book the paged view shows, or null when it shows the open page. */
export const currentBook = derived(
  [bookMode, appMode, hierarchy, activeNoteId, noteContent, openTabs, loadedVersion],
  ([$on, $mode, $tree, $id, $text, $tabs]) => {
    if (!$on || $mode !== 'publish' || !$id) return null;
    const project = projectOf($tree, $id);
    if (!project) return null;
    const ids = pagesOf(project);
    void loadPages(ids);
    // the open page as it is in the editor; the others as read (a page being read shows empty for a moment)
    // pages open in tabs as they are now (they may not be saved yet)
    const text = (id: string) => (id === $id ? $text : ($tabs.get(id)?.content ?? loaded.get(id) ?? ''));
    return assembleBook(ids.map((id) => ({ id, text: text(id) })));
  },
  null as Book | null,
);

// pages written while the book is open are read again when it is next built
activeNoteId.subscribe((id) => {
  if (id) loaded.delete(id);
});
