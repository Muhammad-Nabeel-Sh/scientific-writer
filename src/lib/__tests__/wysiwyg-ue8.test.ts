// @vitest-environment jsdom
/** UE8: collapsible sections. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { foldKey, foldRange, headingIds, toggleFoldAtCaret } from '$lib/wysiwyg/fold-plugin';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
  (window as unknown as { scrollBy: () => void }).scrollBy = () => {};
});

const NOTE = '# الفصل الأول\n\nفقرة ١\n\n## قسم\n\nفقرة ٢\n\n# الفصل الثاني\n\nفقرة ٣\n';

describe('fold ranges', () => {
  it('a heading folds up to the next heading of the same or a higher level', () => {
    const { doc } = markdownToDoc(NOTE, { renderBlocks: false });
    const [from, to] = foldRange(doc, 0)!;
    const hidden: string[] = [];
    doc.forEach((n, p) => {
      if (p >= from && p < to) hidden.push(n.textContent);
    });
    expect(hidden).toEqual(['فقرة ١', 'قسم', 'فقرة ٢']);
    expect([...headingIds(doc).values()]).toEqual(['1|الفصل الأول|1', '2|قسم|1', '1|الفصل الثاني|1']);
  });
});

let host: HTMLElement;
let wp: WordProcessor;
let saved: string[] = [];
function make(md: string, load: string[] = []) {
  host = document.createElement('div');
  document.body.appendChild(host);
  wp = new WordProcessor(host, md, {
    onMarkdown: () => {},
    isSuggesting: () => false,
    folds: { load: () => load, save: (ids) => (saved = ids) },
  });
}
afterEach(() => {
  wp?.destroy();
  host?.remove();
  saved = [];
});

describe('folding in the editor', () => {
  it('Ctrl+. folds the caret’s section: its blocks are hidden, the note unchanged; again unfolds', () => {
    make(NOTE);
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 2)));
    toggleFoldAtCaret(wp.view.state, wp.view.dispatch);
    expect(host.querySelectorAll('.wp-folded').length).toBe(3);
    expect(saved).toEqual(['1|الفصل الأول|1']);
    expect(wp.computeMarkdown()).toBe(NOTE);
    toggleFoldAtCaret(wp.view.state, wp.view.dispatch);
    expect(host.querySelectorAll('.wp-folded').length).toBe(0);
    expect(saved).toEqual([]);
  });

  it('folds are restored when the note opens, and follow edits above them', () => {
    make(NOTE, ['2|قسم|1']);
    expect(host.querySelectorAll('.wp-folded').length).toBe(1);
    wp.view.dispatch(wp.view.state.tr.insertText('زيادة ', 2));
    expect(foldKey.getState(wp.view.state)!.folded.length).toBe(1);
    expect(host.querySelectorAll('.wp-folded').length).toBe(1);
  });
});
