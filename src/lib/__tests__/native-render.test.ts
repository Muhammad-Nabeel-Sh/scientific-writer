/**
 * M3/M4 golden tests: a note stored as a document renders and exports exactly
 * as the Markdown note did, for every template, the welcome page and the
 * 300-page book.
 */
import { describe, it, expect } from 'vitest';
import { getAllTemplates } from '$lib/templates';
import { WELCOME_NOTE } from '$lib/welcome';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { importMarkdown } from '$lib/document/convert';
import { parseDocumentFile, serializeDocument } from '$lib/document/format';
import { renderNoteDocument, exportModel } from '$lib/document/render';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { MarkdownExporter } from '$lib/publishing/markdown-exporter';
import { documentToPandocMarkdown } from '$lib/publishing/pandoc-markdown';
import { longDocument } from './fixtures/long-document';

const NOTES: [string, string][] = [
  ['welcome', WELCOME_NOTE],
  ...getAllTemplates().flatMap((t) => Object.entries(t.generate().samples).map(([id, md]) => [`${t.id}/${id}`, md] as [string, string])),
  ['long', longDocument(6)],
];

/** Through the file: Markdown → document → file → document. */
const stored = (md: string) => parseDocumentFile(serializeDocument(importMarkdown(md))).doc;

describe('rendering a stored document (M3)', () => {
  it.each(NOTES)('%s: the same HTML, numbering and warnings', (_id, md) => {
    const before = renderDocument(md, {});
    const after = renderNoteDocument(stored(md), {});
    expect(after.html).toBe(before.html);
    expect(after.equations).toEqual(before.equations);
    expect(after.figures).toEqual(before.figures);
    expect(after.tables).toEqual(before.tables);
    expect(after.warnings).toEqual(before.warnings);
  });
});

describe('exporting a stored document (M4)', () => {
  const exporters = [new TypstExporter(), new LatexExporter(), new MarkdownExporter()];
  it.each(NOTES)('%s: the same Typst, LaTeX, Markdown and Pandoc (Word) output', (_id, md) => {
    const before = parseDocument(md);
    const after = exportModel(stored(md));
    for (const e of exporters) expect(e.export(after).content, e.name).toBe(e.export(before).content);
    expect(documentToPandocMarkdown(after)).toBe(documentToPandocMarkdown(before));
  });
});
