// @vitest-environment jsdom
/** UE1–UE3: the word processor's slash menu, dialog bridge and block handle commands, on a real view. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { wordProcessorApi } from '$lib/wysiwyg/editor-api';
import { filterSlashItems, slashKey, type SlashItem } from '$lib/wysiwyg/slash-menu';
import { TextSelection } from 'prosemirror-state';

// jsdom has no layout: give ProseMirror the few measurements it asks for
beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
});

let host: HTMLElement;
let wp: WordProcessor;
let written = '';
const opened: string[] = [];

function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  written = md;
  wp = new WordProcessor(host, md, {
    onMarkdown: (m) => (written = m),
    isSuggesting: () => false,
    onOpenDialog: (id) => opened.push(id),
  });
  return wp;
}

/** Caret at `offset` inside top-level block `index`. */
function caret(index: number, offset = 0) {
  const doc = wp.view.state.doc;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(doc, pos + 1 + offset)));
}

/** Type like the keyboard does (input rules and the slash menu see it). */
function type(text: string) {
  for (const ch of text) {
    const { from, to } = wp.view.state.selection;
    const handled = wp.view.someProp('handleTextInput', (f) => f(wp.view, from, to, ch, () => wp.view.state.tr.insertText(ch, from, to)));
    if (!handled) wp.view.dispatch(wp.view.state.tr.insertText(ch, from, to));
  }
}

function key(k: string) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  wp.view.someProp('handleKeyDown', (f) => f(wp.view, e));
}

afterEach(() => {
  wp?.destroy();
  host?.remove();
  document.querySelectorAll('.wp-menu, .wp-bubble').forEach((e) => e.remove());
  opened.length = 0;
});

describe('slash menu (UE2)', () => {
  const items = (): SlashItem[] => [
    { id: 'h1', label: 'عنوان ١', keywords: 'heading h1', run() {} },
    { id: 'quran', label: 'آية قرآنية', keywords: 'quran ayah verse قرآن', run() {} },
    { id: 'table', label: 'جدول', keywords: 'table grid', run() {} },
  ];

  it('finds items by Arabic label or English keyword', () => {
    expect(filterSlashItems(items(), 'جدو')[0].id).toBe('table');
    expect(filterSlashItems(items(), 'verse')[0].id).toBe('quran');
    expect(filterSlashItems(items(), 'head')[0].id).toBe('h1');
    expect(filterSlashItems(items(), 'zzzz')).toEqual([]);
  });

  it('“+” on a block adds a paragraph with the menu open; the query filters; Enter runs the item', () => {
    make('فقرة أولى\n');
    wp.addBelow(0);
    expect(slashKey.getState(wp.view.state)).toMatchObject({ query: '' });
    type('عنو');
    expect(slashKey.getState(wp.view.state)).toMatchObject({ query: 'عنو' });
    const menu = document.querySelector('.wp-slash-menu') as HTMLElement;
    expect(menu.hidden).toBe(false);
    expect(menu.querySelector('.wp-menu-item.active')?.textContent).toContain('عنوان');
    key('Enter');
    // the “/عنو” is gone and the block became a heading
    expect(slashKey.getState(wp.view.state)).toBeNull();
    wp.flush();
    expect(written).toBe('فقرة أولى\n\n# \n');
  });

  it('a slash inside a word stays text', () => {
    make('و\n');
    caret(0, 1);
    type('/أو');
    expect(slashKey.getState(wp.view.state)).toBeNull();
    wp.flush();
    expect(written).toBe('و/أو\n');
  });

  it('opens after a space; Esc closes it and leaves the slash', () => {
    make('نص و\n');
    caret(0, 3);
    type('/');
    expect(slashKey.getState(wp.view.state)).toMatchObject({ query: '' });
    key('Escape');
    expect(slashKey.getState(wp.view.state)).toBeNull();
    wp.flush();
    expect(written).toBe('نص /و\n');
  });

  it('dialog items open the app dialog', () => {
    make('نص\n');
    caret(0, 2);
    type(' /قرآن');
    key('Enter');
    expect(opened).toEqual(['quran']);
  });
});

describe('dialogs insert into the word processor (UE2)', () => {
  it('a one-line snippet goes into the text at the caret', () => {
    make('قال الباحث هنا.\n');
    caret(0, 10);
    wordProcessorApi(wp, null).insertAtCursor(' [@ibn-khaldun, ص 12]');
    wp.flush();
    expect(written).toBe('قال الباحث [@ibn-khaldun, ص 12] هنا.\n');
  });

  it('a block (a verse) goes after the caret’s paragraph', () => {
    make('قبل\n\nبعد\n');
    caret(0, 1);
    wordProcessorApi(wp, null).appendText('\n﴿الحمد لله رب العالمين﴾ [الفاتحة: ٢]\n');
    wp.flush();
    expect(written).toBe('قبل\n\n﴿الحمد لله رب العالمين﴾ [الفاتحة: ٢]\n\nبعد\n');
  });

  it('…and replaces the caret’s paragraph when it is empty', () => {
    make('قبل\n\nبعد\n');
    caret(0, 3);
    wp.view.dispatch(wp.view.state.tr.split(wp.view.state.selection.from)); // Enter at the end: an empty paragraph
    wordProcessorApi(wp, null).appendText('﴿الحمد لله﴾');
    wp.flush();
    expect(written).toBe('قبل\n\n﴿الحمد لله﴾\n\nبعد\n');
  });

  it('a protected block keeps its exact source', () => {
    make('نص\n');
    caret(0, 2);
    wordProcessorApi(wp, null).insertAtCursor('\n::: نظرية\nإذا كانت $س > 0$\n:::\n');
    wp.flush();
    expect(written).toBe('نص\n\n::: نظرية\nإذا كانت $س > 0$\n:::\n');
  });

  it('line-start markers become block kinds', () => {
    make('سطر\n');
    caret(0, 1);
    const api = wordProcessorApi(wp, null);
    api.insertAtLineStart('> ');
    wp.flush();
    expect(written).toBe('> سطر\n');
    api.insertAtLineStart('## ');
    wp.flush();
    expect(written).toBe('## سطر\n');
  });
});

describe('block shortcuts and the selection toolbar commands (UE1, UE3)', () => {
  it('Ctrl+Shift+↓ moves the caret’s block, Ctrl+D duplicates it', () => {
    make('أ\n\nب\n');
    caret(0, 1);
    wp.view.someProp('handleKeyDown', (f) => f(wp.view, new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, shiftKey: true })));
    wp.flush();
    expect(written).toBe('ب\n\nأ\n');
    wp.view.someProp('handleKeyDown', (f) => f(wp.view, new KeyboardEvent('keydown', { key: 'd', ctrlKey: true })));
    wp.flush();
    expect(written).toBe('ب\n\nأ\n\nأ\n');
  });

  it('a selection becomes a formula; a link is set and removed', () => {
    make('قيمة x^2 هنا\n');
    const doc = wp.view.state.doc;
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(doc, 6, 9)));
    wp.selectionToFormula();
    wp.flush();
    expect(written).toBe('قيمة $x^2$ هنا\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 1, 5)));
    wp.setLink('https://example.org');
    wp.flush();
    expect(written).toBe('[قيمة](https://example.org) $x^2$ هنا\n');
    wp.setLink('');
    wp.flush();
    expect(written).toBe('قيمة $x^2$ هنا\n');
  });

  it('the block handle is in the page, beside the document', () => {
    make('أ\n');
    expect(host.querySelector('.wp-handle .wp-handle-grip')?.getAttribute('draggable')).toBe('true');
  });
});
