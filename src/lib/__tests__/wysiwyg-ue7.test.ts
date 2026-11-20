// @vitest-environment jsdom
/** UE7: one list behaviour — the keys, checklists, abjad numbering. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
  (window as unknown as { scrollBy: () => void }).scrollBy = () => {};
});

let host: HTMLElement;
let wp: WordProcessor;
let written = '';
function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  wp = new WordProcessor(host, md, { onMarkdown: (m) => (written = m), isSuggesting: () => false });
}
const md = () => {
  wp.flush();
  return written;
};
/** Caret in the n-th textblock (0-based, document order), at `offset`. */
function caretIn(n: number, offset = 0) {
  let k = -1;
  let at = -1;
  wp.view.state.doc.descendants((node, pos) => {
    if (at !== -1) return false;
    if (node.isTextblock && ++k === n) at = pos + 1 + offset;
    return true;
  });
  wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, at)));
}
function key(k: string, mods: KeyboardEventInit = {}) {
  return wp.view.someProp('handleKeyDown', (f) => f(wp.view, new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })));
}
function type(text: string) {
  for (const ch of text) {
    const { from, to } = wp.view.state.selection;
    const handled = wp.view.someProp('handleTextInput', (f) => f(wp.view, from, to, ch, () => wp.view.state.tr.insertText(ch, from, to)));
    if (!handled) wp.view.dispatch(wp.view.state.tr.insertText(ch, from, to));
  }
}
afterEach(() => {
  wp?.destroy();
  host?.remove();
});

describe('list keys', () => {
  it('Enter adds an item; Enter on an empty item leaves the list', () => {
    make('1. أول\n');
    caretIn(0, 3);
    key('Enter');
    type('ثان');
    expect(md()).toBe('1. أول\n2. ثان\n');
    key('Enter');
    key('Enter');
    type('بعد');
    expect(md()).toBe('1. أول\n2. ثان\n\nبعد\n');
  });

  it('Tab nests an item, Shift+Tab brings it back', () => {
    make('- أ\n- ب\n');
    caretIn(1, 1);
    key('Tab');
    expect(md()).toBe('- أ\n  - ب\n');
    key('Tab', { shiftKey: true });
    expect(md()).toBe('- أ\n- ب\n');
  });

  it('Backspace at the start of an item outdents it instead of merging it', () => {
    make('- أ\n- ب\n');
    caretIn(1, 0);
    key('Backspace');
    expect(md()).toBe('- أ\n\nب\n');
  });
});

describe('checklists', () => {
  const NOTE = '- [ ] مهمة\n- [x] منجزة\n- عادي\n';

  it('round-trip, and the preview shows boxes', () => {
    const { doc, sources } = markdownToDoc(NOTE, { renderBlocks: false });
    const list = doc.child(0);
    expect([0, 1, 2].map((i) => list.child(i).attrs.checked)).toEqual([false, true, null]);
    expect(list.child(0).textContent).toBe('مهمة');
    expect(docToMarkdown(doc, sources)).toBe(NOTE);
    expect(docToMarkdown(doc)).toBe(NOTE);
    const html = renderDocument(NOTE, {}).html;
    expect(html).toContain('<input type="checkbox" class="sw-task" disabled> مهمة');
    expect(html).toContain('<input type="checkbox" class="sw-task" disabled checked> منجزة');
    expect(html).toContain('class="sw-task-item"');
  });

  it('"[] " at the start of an item makes a task; the box toggles it', () => {
    make('- شيء\n');
    caretIn(0, 0);
    type('[] ');
    expect(md()).toBe('- [ ] شيء\n');
    const box = host.querySelector('.wp-task-box') as HTMLElement;
    box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(md()).toBe('- [x] شيء\n');
  });

  it('/ → checklist turns a paragraph into a task', () => {
    make('افعل هذا\n');
    caretIn(0, 2);
    wp.makeTaskList();
    expect(md()).toBe('- [ ] افعل هذا\n');
  });
});

describe('abjad numbering', () => {
  const NOTE = '---\nlist-numbering: abjad\n---\n1. أ\n2. ب\n';
  it('the preview and the editor both number in abjad letters', () => {
    expect(renderDocument(NOTE, {}).html).toContain('class="sw-num-abjad"');
    make(NOTE);
    expect(wp.view.dom.classList.contains('wp-num-abjad')).toBe(true);
    expect(wp.view.dom.classList.contains('wp-num-ai')).toBe(false);
  });
});
