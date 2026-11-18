/** SP1: tables, formulas and the long book through the word processor's document model. */
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { wpSchema as S } from '$lib/wysiwyg/schema';
import { mathSource, MATH_TYPED } from '$lib/wysiwyg/math-source';
import { renderDocument } from '$lib/markdown';
import { usesArabicNumbers } from '$lib/md/parser';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { tableEditing, goToNextCell, addRowAfter } from 'prosemirror-tables';
import { longDocument } from './fixtures/long-document';

const TABLE = 'قبل\n\nجدول: نتائج التجربة\n| أ | ب | ج |\n|:---|:---:|---:|\n| 1 **ب** | $x^2$ | 3 |\n| ٤ | ٥ | ٦ |\n\nبعد\n';

const tableOf = (md: string) => {
  const { doc, sources } = markdownToDoc(md, { renderBlocks: false });
  let table = null as ReturnType<typeof doc.child> | null;
  doc.forEach((n) => {
    if (n.type.name === 'table') table = n;
  });
  return { doc, sources, table: table! };
};

describe('tables (SP1)', () => {
  it('a pipe table with its caption becomes one editable table', () => {
    const { table } = tableOf(TABLE);
    expect(table).toBeTruthy();
    expect(table.attrs.caption).toBe('جدول: نتائج التجربة');
    expect(table.childCount).toBe(3);
    expect(table.child(0).child(0).type.name).toBe('table_header');
    expect(table.child(0).childCount).toBe(3);
    expect([0, 1, 2].map((i) => table.child(1).child(i).attrs.align)).toEqual(['left', 'center', 'right']);
    // a formula in a cell is a formula
    expect(table.child(1).child(1).child(0).attrs.kind).toBe('math');
  });

  it('an untouched table comes back byte-identical', () => {
    const { doc, sources } = tableOf(TABLE);
    expect(docToMarkdown(doc, sources)).toBe(TABLE);
  });

  it('an edited table is written as a pipe table that renders the same', () => {
    const { doc } = tableOf(TABLE);
    const md = docToMarkdown(doc); // as if edited: no sources
    expect(md).toContain('جدول: نتائج التجربة\n| أ | ب | ج |\n|:---|:---:|---:|\n| 1 **ب** | $x^2$ | 3 |');
    const a = renderDocument(TABLE, {}).html;
    const b = renderDocument(md, {}).html;
    expect(b).toBe(a);
  });

  it('a pipe typed in a cell is escaped', () => {
    const cell = (text: string, header = false) => (header ? S.nodes.table_header : S.nodes.table_cell).create({ align: null }, text ? S.text(text) : undefined);
    const table = S.nodes.table.create({ gap: '', caption: null }, [
      S.nodes.table_row.create(null, [cell('أ', true), cell('ب', true)]),
      S.nodes.table_row.create(null, [cell('س | ص'), cell('')]),
    ]);
    const md = docToMarkdown(S.node('doc', null, [table]));
    expect(md).toBe('| أ | ب |\n|---|---|\n| س \\| ص |  |');
    const back = tableOf(md + '\n').table;
    expect(back.child(1).child(0).textContent).toBe('س | ص');
  });

  it('Tab moves between cells, typing and a new row are written back as a pipe table', () => {
    const { doc } = tableOf(TABLE);
    let state = EditorState.create({ doc, plugins: [tableEditing()] });
    const run = (cmd: Command) => cmd(state, (tr) => (state = state.apply(tr)));
    // caret in the first body cell ("1 **ب**")
    let cellPos = -1;
    state.doc.descendants((n, p) => {
      if (cellPos === -1 && n.type.name === 'table_cell') cellPos = p;
      return cellPos === -1;
    });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, cellPos + 1)));
    expect(run(goToNextCell(1))).toBe(true); // → the formula cell
    expect(state.selection.$from.parent.type.name).toBe('table_cell');
    expect(run(goToNextCell(1))).toBe(true); // → "3", selected (as in Word: typing replaces it)
    state = state.apply(state.tr.insertText('٣ | ٤'));
    expect(run(addRowAfter)).toBe(true);
    const md = docToMarkdown(state.doc);
    expect(md).toContain('| 1 **ب** | $x^2$ | ٣ \\| ٤ |\n|  |  |  |\n| ٤ | ٥ | ٦ |');
    // still a table with the same columns when read back
    const back = tableOf(md).table;
    expect(back.childCount).toBe(4);
    expect(back.child(1).child(2).textContent).toBe('٣ | ٤');
  });

  it('tables Markdown cannot express stay protected', () => {
    const html = '<table><tr><td colspan="2">x</td></tr></table>\n';
    const { doc } = markdownToDoc(html, { renderBlocks: false });
    expect(doc.child(0).type.name).toBe('raw_block');
  });
});

describe('inline formulas (SP1)', () => {
  it('writes $…$, \\(…\\) when needed, and [rtl]', () => {
    expect(mathSource('x^2', false)).toBe('$x^2$');
    expect(mathSource('س^2', true)).toBe('$[rtl]س^2$');
    expect(mathSource('\\text{$}', false)).toBe('\\(\\text{$}\\)');
    expect(mathSource('x', false, '\\(y\\)')).toBe('\\(x\\)');
  });

  it('turns typed $tex$ into a formula, but not prices', () => {
    expect(MATH_TYPED.exec('العدد $x^2$')?.[2]).toBe('x^2');
    expect(MATH_TYPED.exec('بين $5 و $')).toBeNull();
    expect(MATH_TYPED.exec('$$')).toBeNull();
    expect(MATH_TYPED.exec('\\$x$')).toBeNull();
  });

  it('an edited formula round-trips through the parser', () => {
    const md = `قيمة ${mathSource('\\frac{1}{س}', true)} هنا\n`;
    const { doc } = markdownToDoc(md, { renderBlocks: false });
    const atom = doc.child(0).child(1);
    expect(atom.attrs).toMatchObject({ kind: 'math', display: '\\frac{1}{س}', dir: 'rtl' });
    expect(docToMarkdown(doc)).toBe(md);
  });
});

describe('list numbering (SP1)', () => {
  it('follows the preview: Arabic-Indic for Arabic notes, the setting wins', () => {
    const ar = '1. البند الأول\n2. البند الثاني\n';
    const en = '1. first item\n2. second item\n';
    expect(usesArabicNumbers(ar)).toBe(true);
    expect(usesArabicNumbers(en)).toBe(false);
    expect(usesArabicNumbers(ar, { digitStyle: 'western' })).toBe(false);
    expect(usesArabicNumbers(en, { digitStyle: 'eastern' })).toBe(true);
    expect(usesArabicNumbers('---\nlang: en\n---\nنص عربي\n')).toBe(false);
    // the same as the preview's decision
    expect(renderDocument(ar, {}).html).toContain('sw-num-ai');
  });
});

describe('the 300-page book (SP1)', () => {
  it('opens as one document, round-trips byte-identically, and keeps its tables editable', () => {
    const md = longDocument(60);
    const { doc, sources } = markdownToDoc(md, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(md);
    let tables = 0;
    doc.forEach((n) => {
      if (n.type.name === 'table') tables++;
    });
    expect(tables).toBe(60);
  });
});
