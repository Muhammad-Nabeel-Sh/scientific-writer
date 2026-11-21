/**
 * Open documents and the Markdown the app shows for them (M1).
 *
 * The app's panels (preview, outline, statistics, search, the Markdown view)
 * read a note's canonical Markdown. When a note is opened from its document
 * file, or the word processor writes, the document and that Markdown are
 * remembered together here, so saving the same Markdown writes the same
 * document — with no Markdown parse — and the word processor reopens it the
 * same way. Text changed elsewhere (the Markdown view, a fix from the checks)
 * no longer matches and is imported.
 */
import type { Node as PMNode } from 'prosemirror-model';

export interface OpenDocument {
  doc: PMNode;
  markdown: string;
  /** Blocks' original Markdown, for a note imported from a `.md` file (written back byte-identical). */
  sources?: WeakMap<PMNode, string>;
}

const LIMIT = 12;
const entries = new Map<string, OpenDocument>();

export function rememberDocument(id: string, doc: PMNode, markdown: string, sources?: WeakMap<PMNode, string>): void {
  entries.delete(id);
  entries.set(id, { doc, markdown, sources });
  while (entries.size > LIMIT) entries.delete(entries.keys().next().value as string);
}

/** The open document whose Markdown is `markdown`, if this note has one. */
export function openDocumentFor(id: string, markdown: string): OpenDocument | null {
  const e = entries.get(id);
  return e && e.markdown === markdown ? e : null;
}

export function documentFor(id: string, markdown: string): PMNode | null {
  return openDocumentFor(id, markdown)?.doc ?? null;
}

export function forgetDocument(id?: string): void {
  if (id === undefined) entries.clear();
  else entries.delete(id);
}

/** The document last remembered for this note, whatever its Markdown. */
export function previousDocument(id: string): PMNode | null {
  return entries.get(id)?.doc ?? null;
}

/** The Markdown last remembered for this note, if any. */
export function cachedMarkdown(id: string): string | null {
  return entries.get(id)?.markdown ?? null;
}
