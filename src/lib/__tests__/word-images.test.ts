/** Pictures: size, placement, wrapping and caption (md/image-attrs.ts, image-view.ts). */
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { parseImageSource, formatImageSource, pictureMarkdown, pictureNode } from '$lib/wysiwyg/image-view';
import { parseImageAttrs } from '$lib/md/image-attrs';

const MD = 'قبل\n\n![مخطط التجربة](assets/a.png){width=50% .صورة-يسار .التفاف}\n\nبعد\n';

describe('pictures', () => {
  it('the attributes are read strictly', () => {
    expect(parseImageAttrs('width=50% .صورة-يسار .التفاف')).toEqual({ width: 50, place: 'end', wrap: true });
    expect(parseImageAttrs('width=500%')).toBeNull();
    expect(parseImageAttrs('.something-else')).toBeNull();
  });

  it('render with their width, placement and wrapping, numbered as figures', () => {
    const html = renderDocument(MD, {}).html;
    expect(html).toMatch(/<figure class="figure img-end img-wrap" id="[^"]+" style="width:50%">/);
    expect(html).not.toContain('{width');
    // other braces after an image stay text
    expect(renderDocument('![a](b.png){لا}\n', {}).html).toContain('{لا}');
  });

  it('are picture blocks in the editor, written back as they were, and rewritten when changed', () => {
    const { doc } = markdownToDoc(MD, { renderBlocks: false });
    const pic = doc.child(1);
    expect(pic.type.name).toBe('image');
    expect(pic.textContent).toBe('مخطط التجربة');
    expect(pic.attrs).toMatchObject({ src: 'assets/a.png', pct: 50, place: 'end', wrap: true });
    expect(docToMarkdown(doc)).toBe(MD);
    // the caption is typed under the picture; the toolbar changes its options
    const S = doc.type.schema;
    const edited = pic.type.create({ ...pic.attrs, pct: 75, wrap: null }, S.text('مخطط جديد'));
    expect(pictureMarkdown(edited)).toBe('![مخطط جديد](assets/a.png){width=75% .صورة-يسار}');
    // an untouched picture keeps its exact source, even written differently
    const odd = '![ ب ](assets/b.png){.إطار width=40%}';
    expect(pictureMarkdown(pictureNode(S, odd)!)).toBe(odd);
    const p = parseImageSource(odd)!;
    expect(formatImageSource({ ...p, alt: 'ب' })).toBe('![ب](assets/b.png){width=40% .إطار}');
  });

  it('pixel sizes stay on screen: the first measuring is no edit, a drag sets the percentage', async () => {
    const { EditorState } = await import('prosemirror-state');
    const { adoptPictureSizes, PICTURE_META } = await import('$lib/wysiwyg/image-view');
    const { doc } = markdownToDoc(MD, { renderBlocks: false });
    let state = EditorState.create({ doc });
    const pos = doc.child(0).nodeSize;
    // the plugin measures: natural 1200×600 in a 600px text column
    let tr = adoptPictureSizes(state, state.tr.setNodeMarkup(pos, undefined, { ...doc.child(1).attrs, width: 1200, height: 600, maxWidth: 600 }))!;
    expect(tr.getMeta(PICTURE_META).kind).toBe('measured');
    expect(tr.getMeta('addToHistory')).toBe(false);
    state = state.apply(tr);
    expect(state.doc.child(1).attrs).toMatchObject({ width: 300, height: 150, pct: 50 });
    expect(docToMarkdown(state.doc)).toBe(MD);
    // the handle is dragged to 450px: 75 %
    tr = adoptPictureSizes(state, state.tr.setNodeMarkup(pos, undefined, { ...state.doc.child(1).attrs, width: 450, height: 225, maxWidth: 600 }))!;
    state = state.apply(tr);
    expect(state.doc.child(1).attrs.pct).toBe(75);
    expect(docToMarkdown(state.doc)).toContain('{width=75% .صورة-يسار .التفاف}');
  });

  it('documents saved before picture blocks get them; pixel sizes are not saved', async () => {
    const { liftPictures } = await import('$lib/wysiwyg/image-view');
    const { wpSchema: S } = await import('$lib/wysiwyg/schema');
    const { compactNode } = await import('$lib/document/format');
    const source = '![مخطط](assets/a.png){width=50%}';
    const old = S.node('doc', null, [S.node('paragraph', { gap: '' }, [S.node('raw_inline', { source, kind: 'image', display: 'مخطط' })])]);
    const lifted = liftPictures(old, new WeakMap());
    expect(lifted.child(0).type.name).toBe('image');
    expect(docToMarkdown(lifted)).toBe(source);
    const shown = lifted.child(0).type.create({ ...lifted.child(0).attrs, width: 300, height: 150, maxWidth: 600, natW: 1200, ratio: 2 }, lifted.child(0).content);
    const json = compactNode(shown.toJSON());
    expect(Object.keys(json.attrs)).not.toContain('width');
    expect(Object.keys(json.attrs)).not.toContain('maxWidth');
    expect(json.attrs.pct).toBe(50);
  });

  it('reach the exporters', () => {
    const model = parseDocument(MD);
    const fig = model.blocks.find((b) => b.type === 'imageFigure') as any;
    expect(fig.look).toEqual({ width: 50, place: 'end', wrap: true });
    expect(new TypstExporter().export(model).content).toContain('width: 50%');
    const latex = new LatexExporter().export(model).content as string;
    expect(latex).toContain('\\begin{wrapfigure}');
    expect(latex).toContain('\\usepackage{wrapfig}');
  });
});

describe('column sections', () => {
  const COLS = 'قبل\n\n::: أعمدة 3\nفقرة أولى.\n\nفقرة ثانية.\n:::\n\nبعد\n';

  it('render in columns and come back unchanged from the editor', () => {
    expect(renderDocument(COLS, {}).html).toContain('<div class="sw-columns cols-3" style="column-count:3">');
    const { doc } = markdownToDoc(COLS, { renderBlocks: false });
    expect(doc.child(1).type.name).toBe('container');
    expect(doc.child(1).attrs.cls).toBe('sw-columns cols-3');
    expect(docToMarkdown(doc)).toBe(COLS);
  });

  it('reach Typst and LaTeX as columns', () => {
    const model = parseDocument(COLS);
    expect(model.blocks.some((b) => b.type === 'columns')).toBe(true);
    expect(new TypstExporter().export(model).content).toContain('#columns(3)[');
    const latex = new LatexExporter().export(model).content as string;
    expect(latex).toContain('\\begin{multicols}{3}');
    expect(latex).toContain('\\usepackage{multicol}');
  });

  it('the editor wraps the selected paragraphs in columns, changes the count, and lifts them out', async () => {
    const { EditorState, TextSelection } = await import('prosemirror-state');
    const { findWrapping } = await import('prosemirror-transform');
    const { wpSchema: S } = await import('$lib/wysiwyg/schema');
    const { doc } = markdownToDoc('أ\n\nب\n', { renderBlocks: false });
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, doc.content.size - 1) });
    const range = state.selection.$from.blockRange(state.selection.$to)!;
    // as setColumns does: the section keeps the first block's gap (none at the start)
    const w = findWrapping(range, S.nodes.container, { open: '::: أعمدة 2', kind: 'columns', cls: 'sw-columns cols-2', label: '', gap: doc.child(0).attrs.gap })!;
    state = state.apply(state.tr.wrap(range, w));
    expect(docToMarkdown(state.doc)).toBe('::: أعمدة 2\nأ\n\nب\n:::\n');
    expect(renderDocument(docToMarkdown(state.doc), {}).html).toContain('cols-2');
  });
});

describe('picture options: crop, frame, name for cross-references', () => {
  const MD2 = 'انظر [ref:fig:مخطط].\n\n![مخطط التجربة](assets/a.png){width=60% crop=5,0,10,0 #مخطط .صورة-وسط .إطار}\n';

  it('are read strictly and written back in a fixed order', () => {
    expect(parseImageAttrs('crop=5,0,10,0 #مخطط .إطار width=60%')).toEqual({ crop: [5, 0, 10, 0], label: 'مخطط', frame: true, width: 60 });
    expect(parseImageAttrs('crop=50,0,0,0')).toEqual({ crop: [50, 0, 0, 0] });
    expect(parseImageAttrs('crop=60,0,40,0')).toBeNull();
    const { doc } = markdownToDoc(MD2, { renderBlocks: false });
    expect(docToMarkdown(doc)).toBe(MD2);
  });

  it('a named figure can be cross-referenced, and the crop shows', () => {
    const r = renderDocument(MD2, {});
    expect(r.html).toMatch(/<a [^>]*href="#مخطط"[^>]*>الشكل ١<\/a>|الشكل ١/);
    expect(r.warnings.filter((w) => w.kind === 'ref')).toEqual([]);
    expect(r.html).toContain('object-view-box:inset(5% 0% 10% 0%)');
    expect(r.html).toContain('img-frame');
  });

  it('reach LaTeX (trimmed and framed) and the reference picker', async () => {
    const latex = new LatexExporter().export(parseDocument(MD2)).content as string;
    expect(latex).toContain('adjincludegraphics');
    expect(latex).toContain('\\fbox{');
    expect(latex).toContain('\\usepackage{adjustbox}');
    const { refTargets } = await import('$lib/wysiwyg/references');
    expect(refTargets(MD2).some((t) => t.markdown === '[ref:fig:مخطط]')).toBe(true);
  });
});
