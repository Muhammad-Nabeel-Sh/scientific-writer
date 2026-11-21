/** Word-like features: find and replace, alignment styles, keep-with-next. */
import { describe, it, expect } from 'vitest';
import { EditorState } from 'prosemirror-state';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { findAll, findPlugin, setSearch, replaceAll, foldText } from '$lib/wysiwyg/find';
import { renderDocument } from '$lib/markdown';
import { styleToCssDeclarations, DEFAULT_STYLES, ALIGNMENT_STYLES } from '$lib/layout/styles';

const docOf = (md: string) => markdownToDoc(md, { renderBlocks: false }).doc;

describe('find (Arabic-aware)', () => {
  const doc = docOf('طلبُ العِلْمِ فريضة، والعلـم نور. وفي **الأعلام** ذكرٌ.\n\nأحمد وإحسان وآمال.\n');

  it('ignores diacritics and tatweel by default', () => {
    const m = findAll(doc, 'علم', { exact: false, wholeWord: false });
    expect(m.length).toBe(2); // العِلْمِ، العلـم
    expect(doc.textBetween(m[0].from, m[0].to)).toBe('عِلْمِ');
  });

  it('whole words only', () => {
    const m = findAll(doc, 'العلم', { exact: false, wholeWord: true });
    // «والعلـم» carries the conjunction: not the whole word
    expect(m.map((x) => doc.textBetween(x.from, x.to))).toEqual(['العِلْمِ']);
  });

  it('alef forms match each other; exact matching keeps them apart', () => {
    expect(findAll(doc, 'احمد', { exact: false, wholeWord: false }).length).toBe(1);
    expect(findAll(doc, 'احمد', { exact: true, wholeWord: false }).length).toBe(0);
    expect(foldText('إِحْسان', false).text).toBe('احسان');
  });

  it('replace all is one step and keeps the formatting around', () => {
    let state = EditorState.create({ doc, plugins: [findPlugin()] });
    state = state.apply(setSearch(state, 'الاعلام', { exact: false, wholeWord: false }));
    const r = replaceAll(state, 'الأسماء')!;
    expect(r.count).toBe(1);
    state = state.apply(r.tr);
    expect(docToMarkdown(state.doc)).toContain('**الأسماء**');
  });
});

describe('paragraph alignment and keep-with-next', () => {
  it('an alignment style sits beside a paragraph style and both render', () => {
    const md = 'نص {.شرح .توسيط}\n';
    const d = docOf(md);
    expect(d.child(0).attrs.style).toBe('شرح');
    expect(d.child(0).attrs.extra.classes).toEqual(['توسيط']);
    expect(docToMarkdown(d)).toBe(md);
    expect(renderDocument(md, {}).html).toMatch(/class="[^"]*شرح[^"]*توسيط/);
  });

  it('alignment styles are built in, and keep-with-next avoids a page break after', () => {
    for (const name of Object.values(ALIGNMENT_STYLES)) expect(DEFAULT_STYLES.some((s) => s.name === name)).toBe(true);
    expect(styleToCssDeclarations({ name: 'x', kind: 'paragraph', keepWithNext: true })).toContain('break-after: avoid-page');
  });
});

describe('table tools', () => {
  it('column widths: the dashes of the delimiter row, through the editor and back', async () => {
    const { TableMap } = await import('prosemirror-tables');
    // as in Pandoc, dashes are widths only in a delimiter row longer than 72 characters
    const md = `| أ | ب |\n|${'-'.repeat(60)}|${'-'.repeat(20)}|\n| 1 | 2 |\n`;
    const d = docOf(md);
    const table = d.child(0);
    const map = TableMap.get(table);
    expect(table.nodeAt(map.map[0])!.attrs.colwidth[0]).toBe(450);
    // unchanged widths: the dashes as written
    expect(docToMarkdown(d)).toBe(md);
    // a short row with uneven dashes is only tidy Markdown, not a width setting
    expect(docOf('| أ | ب |\n|------|--|\n| 1 | 2 |\n').child(0).child(0).child(0).attrs.colwidth).toBeNull();
    expect(renderDocument(md, {}).html).toMatch(/width:75\.0%/);
    const { parseDocument } = await import('$lib/publishing/document');
    const { TypstExporter } = await import('$lib/publishing/typst-exporter');
    expect((parseDocument(md).blocks[0] as any).widths).toEqual([0.75, 0.25]);
    expect(new TypstExporter().export(parseDocument(md)).content).toContain('columns: (75fr, 25fr)');
  });

  it('sort by the caret column keeps the header row first', async () => {
    const { sortTable } = await import('$lib/wysiwyg/table-tools');
    const { TextSelection } = await import('prosemirror-state');
    const d = docOf('| الاسم | العدد |\n|---|---|\n| ب | ١٠ |\n| أ | ٢ |\n| ج | ٣ |\n');
    // the caret in the second column of the first body row
    let pos = 0;
    d.descendants((n, p) => {
      if (!pos && n.isText && n.text === '١٠') pos = p;
      return true;
    });
    let state = EditorState.create({ doc: d, selection: TextSelection.create(d, pos) });
    sortTable(true)(state, (tr) => (state = state.apply(tr)));
    expect(docToMarkdown(state.doc)).toBe('| الاسم | العدد |\n|---|---|\n| أ | ٢ |\n| ج | ٣ |\n| ب | ١٠ |\n');
  });

  it('a table continued on the next page leaves room for its repeated header', async () => {
    const { paginate } = await import('$lib/publish/paginate');
    const rows = Array.from({ length: 20 }, (_, i) => (i + 1) * 50);
    const { pages } = paginate([{ height: 1000, breaks: rows, repeatHeader: 50 }], { pageHeight: 600 } as any);
    expect(pages.length).toBe(2);
    expect(pages[1].startOffset).toBe(600);
  });
});
