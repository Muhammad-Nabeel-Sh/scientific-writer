/** M2: tables with merged cells, from the editor to every output. */
import { describe, it, expect } from 'vitest';
import { EditorState } from 'prosemirror-state';
import { CellSelection, mergeCells, TableMap } from 'prosemirror-tables';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { documentToPandocMarkdown } from '$lib/publishing/pandoc-markdown';
import { displayWidth } from '$lib/publishing/grid-table';

// "المجموع" spans two columns; "أ" spans two rows
const MERGED = '| البند | الكمية | السعر |\n|---|---|---|\n| أ | 1 | 10 |\n| ^ | 2 | 20 |\n| المجموع | < | 30 |\n';

describe('merged cells (M2)', () => {
  it('render with colspan and rowspan in the preview', () => {
    const html = renderDocument(MERGED, {}).html;
    expect(html).toMatch(/<td[^>]*rowspan="2"[^>]*>أ<\/td>/);
    expect(html).toMatch(/<td[^>]*colspan="2"[^>]*>المجموع<\/td>/);
    expect(html).not.toContain('>^<');
    expect(html).not.toContain('>&lt;<');
  });

  it('a lone ^ or < written as text stays text; non-rectangular marks are left alone', () => {
    expect(renderDocument('| a | b |\n|---|---|\n| \\^ | \\< |\n', {}).html).toMatch(/>\^<\/td>\s*<td[^>]*>&lt;<\/td>/);
    const odd = '| a | b |\n|---|---|\n| x | < |\n| ^ | y |\n';
    expect(renderDocument(odd, {}).html).not.toContain('span=');
  });

  it('open in the editor as merged cells and come back unchanged', () => {
    const { doc, sources } = markdownToDoc(MERGED, { renderBlocks: false });
    const table = doc.child(0);
    expect(table.type.name).toBe('table');
    const map = TableMap.get(table);
    expect([map.width, map.height]).toEqual([3, 4]);
    expect(table.child(1).child(0).attrs.rowspan).toBe(2);
    expect(table.child(3).child(0).attrs.colspan).toBe(2);
    expect(docToMarkdown(doc, sources)).toBe(MERGED);
    expect(docToMarkdown(doc)).toBe(MERGED);
  });

  it('cells merged in the editor are written with < and ^', () => {
    const { doc } = markdownToDoc('| a | b |\n|---|---|\n| c | d |\n| e | f |\n', { renderBlocks: false });
    const map = TableMap.get(doc.child(0));
    // select c..f (two rows, both columns) and merge
    const start = 1 + map.map[2];
    const end = 1 + map.map[5];
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(CellSelection.create(state.doc, start, end)));
    expect(mergeCells(state, (tr) => (state = state.apply(tr)))).toBe(true);
    const md = docToMarkdown(state.doc);
    expect(md).toBe('| a | b |\n|---|---|\n| cdef | < |\n| ^ | ^ |\n');
    expect(renderDocument(md, {}).html).toMatch(/colspan="2" rowspan="2"|rowspan="2" colspan="2"/);
  });

  it('reach the exporters: Typst cells, LaTeX \\multicolumn / \\multirow, a Pandoc grid table', () => {
    const model = parseDocument(MERGED);
    const t = model.blocks[0] as any;
    expect(t.body[0].cells[0].rowspan).toBe(2);
    expect(t.body[2].cells[0].colspan).toBe(2);
    const typst = new TypstExporter().export(model).content as string;
    expect(typst).toContain('table.cell(rowspan: 2)[');
    expect(typst).toContain('table.cell(colspan: 2)[');
    const latex = new LatexExporter().export(model).content as string;
    expect(latex).toContain('\\multirow{2}{*}{');
    expect(latex).toContain('\\multicolumn{2}{|l|}{');
    expect(latex).toContain('\\usepackage{multirow}');
    const pandoc = documentToPandocMarkdown(model);
    const grid = pandoc.slice(pandoc.indexOf('+-'));
    const lines = grid.split('\n').filter((l) => /^[+|]/.test(l));
    // every line of the grid has the same width (Pandoc requires it)
    expect(new Set(lines.map(displayWidth)).size).toBe(1);
    expect(lines.some((l) => l.startsWith('+==='))).toBe(true);
  });

  it('measures Arabic text as Pandoc does (diacritics take no column)', () => {
    expect(displayWidth('كَتَبَ')).toBe(3);
  });
});
