/**
 * Markdown ⇄ native document (M1, M6).
 *
 * Import is the word processor's own reader (from-markdown.ts). Export is the
 * canonical Markdown: what the document says, written fresh, never a stored
 * copy. M0 checked that export → import gives the same document back, so the
 * canonical Markdown is a lossless interchange form: the preview, the paged
 * view and the exporters read it, and the Markdown view edits it.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown, blockMarkdown } from '$lib/wysiwyg/to-markdown';
import { parseFrontMatter } from '$lib/frontmatter';
import type { BibEntry } from '$lib/bibliography';

/**
 * Import Markdown. With `previous` (the note's document before the text was
 * edited as Markdown), top-level blocks whose Markdown did not change are the
 * previous document's own nodes, so what Markdown cannot hold (who suggested
 * a change, and when) survives for every paragraph the edit did not touch.
 */
export function importMarkdown(markdown: string, bibEntries?: BibEntry[], previous?: PMNode | null): PMNode {
  const doc = markdownToDoc(markdown, { bibEntries, renderBlocks: false }).doc;
  return previous ? reuseUnchanged(previous, doc) : doc;
}

function reuseUnchanged(previous: PMNode, next: PMNode): PMNode {
  const old: PMNode[] = [];
  const fresh: PMNode[] = [];
  previous.forEach((n) => old.push(n));
  next.forEach((n) => fresh.push(n));
  const same = (a: PMNode, b: PMNode) => a.type === b.type && blockMarkdown(a) === blockMarkdown(b) && a.attrs.gap === b.attrs.gap;
  let head = 0;
  while (head < old.length && head < fresh.length && same(old[head], fresh[head])) head++;
  let tail = 0;
  while (tail < old.length - head && tail < fresh.length - head && same(old[old.length - 1 - tail], fresh[fresh.length - 1 - tail])) tail++;
  if (head === 0 && tail === 0) return next;
  const blocks = [...old.slice(0, head), ...fresh.slice(head, fresh.length - tail), ...old.slice(old.length - tail)];
  return next.type.create(next.attrs, blocks);
}

export function exportMarkdown(doc: PMNode): string {
  return docToMarkdown(doc);
}

/** The summary written beside the document (title, language, layout …). */
export function documentMeta(markdown: string): Record<string, unknown> {
  const { meta } = parseFrontMatter(markdown);
  const out: Record<string, unknown> = { ...meta };
  if (!out.title) {
    const h1 = /^#\s+(.+)$/m.exec(markdown);
    if (h1) out.title = h1[1].trim();
  }
  return out;
}
