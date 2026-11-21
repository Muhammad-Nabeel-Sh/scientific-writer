/**
 * Rendering and exporting a native document (M3, M4).
 *
 * As decided in the M0 spike (docs/m0-native-document-spike.md), the preview,
 * the paged view and the exporters read the document's canonical Markdown —
 * generated from the document, never stored — through the one parser and its
 * plugins. HTML and exports are therefore the same as before the migration,
 * and there is one numbering pass (equations, figures, footnotes) for all.
 */
import type { Node as PMNode } from 'prosemirror-model';
import type { BibEntry } from '$lib/bibliography';
import { renderDocument, type RenderOptions, type RenderResult } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import type { DocumentModel } from '$lib/publishing/ast';
import { exportMarkdown } from './convert';

/** Preview / paged-view HTML of a document (M3). */
export function renderNoteDocument(doc: PMNode, options: RenderOptions = {}): RenderResult {
  return renderDocument(exportMarkdown(doc), options);
}

/** The exporters' document model of a native document (M4). */
export function exportModel(doc: PMNode, bibEntries: BibEntry[] = []): DocumentModel {
  return parseDocument(exportMarkdown(doc), bibEntries);
}
