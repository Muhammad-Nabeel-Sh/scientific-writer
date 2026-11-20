// @vitest-environment jsdom
/** UE4: inline items edited in place — citations, cross-references, internal links, footnotes. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { WordProcessor, citeKey, wikiKey } from '$lib/wysiwyg/editor';
import { footnoteKey } from '$lib/wysiwyg/footnote-plugin';
import type { BibEntry } from '$lib/bibliography';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
  (window as unknown as { scrollBy: () => void }).scrollBy = () => {};
});

const BIB: BibEntry[] = [
  { key: 'ibn-khaldun', type: 'book', fields: { author: 'ابن خلدون', title: 'المقدمة', year: '1377' } },
  { key: 'sibawayh', type: 'book', fields: { author: 'سيبويه', title: 'الكتاب', year: '180' } },
];

let host: HTMLElement;
let wp: WordProcessor;
let written = '';
const opened: string[] = [];

function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  written = md;
  wp = new WordProcessor(host, md, {
    bibEntries: BIB,
    onMarkdown: (m) => (written = m),
    isSuggesting: () => false,
    notes: () => [
      { id: 'n1', name: 'الفصل الأول' },
      { id: 'n2', name: 'الخاتمة' },
    ],
    onOpenNote: (name) => opened.push(name),
  });
}

const md = () => {
  wp.flush();
  return written;
};

function caret(index: number, offset = 0) {
  const doc = wp.view.state.doc;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(doc, pos + 1 + offset)));
}

function type(text: string) {
  for (const ch of text) {
    const { from, to } = wp.view.state.selection;
    const handled = wp.view.someProp('handleTextInput', (f) => f(wp.view, from, to, ch, () => wp.view.state.tr.insertText(ch, from, to)));
    if (!handled) wp.view.dispatch(wp.view.state.tr.insertText(ch, from, to));
  }
}

function key(k: string, mods: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  return wp.view.someProp('handleKeyDown', (f) => f(wp.view, e));
}

/** Position of the first inline item of `kind`. */
function atomPos(kind: string): number {
  let at = -1;
  wp.view.state.doc.descendants((n, p) => {
    if (at === -1 && n.type.name === 'raw_inline' && n.attrs.kind === kind) at = p;
    return at === -1;
  });
  return at;
}

/** The popover's textarea: set its value and press a key. */
function popover(value: string | null, k = 'Enter') {
  const input = document.querySelector('.wp-popover textarea') as HTMLTextAreaElement;
  expect(input).toBeTruthy();
  if (value !== null) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

afterEach(() => {
  wp?.destroy();
  host?.remove();
  document.querySelectorAll('.wp-menu, .wp-bubble, .wp-popover').forEach((e) => e.remove());
  opened.length = 0;
});

describe('citations (@)', () => {
  it('“@” offers the references; choosing one inserts a formatted citation', () => {
    make('قال و\n');
    caret(0, 4);
    type('@خلد');
    expect(citeKey.getState(wp.view.state)).toMatchObject({ query: 'خلد' });
    expect(document.querySelector('.wp-cite-menu .wp-menu-item.active')?.textContent).toContain('ابن خلدون');
    key('Enter');
    expect(md()).toBe('قال [@ibn-khaldun]و\n');
    expect(wp.view.state.doc.nodeAt(atomPos('citation'))?.attrs.display).toBe('(خلدون، 1377)');
  });

  it('“@” inside a word (an e-mail) stays text', () => {
    make('name\n');
    caret(0, 4);
    type('@mail');
    expect(citeKey.getState(wp.view.state)).toBeNull();
    expect(md()).toBe('name@mail\n');
  });

  it('clicking a citation edits its references; the preview formats them', () => {
    make('كما في [@ibn-khaldun].\n');
    wp.editAtom(atomPos('citation'));
    const preview = () => document.querySelector('.wp-popover-preview')?.textContent ?? '';
    popover('@ibn-khaldun; @sibawayh', 'a'); // update the preview without closing
    expect(preview()).toContain('خلدون، 1377');
    expect(preview()).toContain('سيبويه');
    popover(null, 'Enter');
    expect(md()).toBe('كما في [@ibn-khaldun; @sibawayh].\n');
  });

  it('a value that is not a citation is refused (the old one stays)', () => {
    make('[@sibawayh]\n');
    wp.editAtom(atomPos('citation'));
    popover('بلا مفتاح');
    expect(md()).toBe('[@sibawayh]\n');
  });
});

describe('internal links ([[)', () => {
  it('“[[” offers the notes; choosing one inserts the link', () => {
    make('انظر و\n');
    caret(0, 5);
    type('[[خات');
    expect(wikiKey.getState(wp.view.state)).toMatchObject({ query: 'خات' });
    key('Enter');
    expect(md()).toBe('انظر [[الخاتمة]]و\n');
  });

  it('clicking a link opens its note', () => {
    make('انظر [[الفصل الأول|الفصل]].\n');
    wp.editAtom(atomPos('wiki'));
    expect(opened).toEqual(['الفصل الأول']);
  });
});

describe('cross-references', () => {
  const NOTE = '$$\nx^2 = 1\n$$ {#eq:one}\n\nكما في المعادلة .\n';

  it('the picker lists labelled equations; choosing one inserts the reference with its number', () => {
    make(NOTE);
    caret(1, 16);
    wp.pickRef();
    const item = [...document.querySelectorAll('.wp-block-menu .wp-menu-item')].find((b) => b.textContent?.includes('(١)')) as HTMLElement;
    expect(item).toBeTruthy();
    item.click();
    expect(md()).toBe('$$\nx^2 = 1\n$$ {#eq:one}\n\nكما في المعادلة [ref:eq:one].\n');
    expect(wp.view.state.doc.nodeAt(atomPos('xref'))?.attrs.display).toBe('(١)');
  });
});

describe('footnotes', () => {
  it('a new footnote: the next free label, its text written in the popover, the definition at the end (hidden)', () => {
    make('نص أول[^1].\n\n[^1]: الأولى.\n');
    caret(0, 2);
    key('f', { ctrlKey: true, altKey: true });
    popover('الثانية.');
    expect(md()).toBe('نص[^2] أول[^1].\n\n[^1]: الأولى.\n\n[^2]: الثانية.\n');
    // numbered in order of the marks, like the preview
    const marks: string[] = [];
    wp.view.state.doc.descendants((n) => {
      if (n.attrs?.kind === 'footnote') marks.push(`${n.attrs.source}=${n.attrs.display}`);
    });
    expect(marks).toEqual(['[^2]=1', '[^1]=2']);
    // definitions are out of the text, listed at the end
    expect(host.querySelectorAll('.wp-raw-hidden').length).toBe(2);
    expect(footnoteKey.getState(wp.view.state)!.entries.map((e) => e.text)).toEqual(['الثانية.', 'الأولى.']);
    expect(host.querySelector('.wp-footnotes')?.textContent).toContain('الثانية.');
  });

  it('a new footnote left empty is removed again', () => {
    make('نص.\n');
    caret(0, 2);
    wp.insertFootnote();
    popover('', 'Escape');
    expect(md()).toBe('نص.\n');
  });

  it('deleting the last mark of a footnote deletes its definition; undo brings both back', () => {
    make('أ[^x] ب[^y].\n\n[^x]: س.\n[^y]: ص.\n');
    const pos = atomPos('footnote');
    wp.view.dispatch(wp.view.state.tr.delete(pos, pos + 1));
    expect(md()).toBe('أ ب[^y].\n\n[^y]: ص.\n');
    wp.undo();
    expect(md()).toBe('أ[^x] ب[^y].\n\n[^x]: س.\n[^y]: ص.\n');
  });

  it('a selection deleted across a hidden definition brings it back at the end', () => {
    make('أول[^a].\n\n[^a]: الحاشية.\n\nثان.\n\nثالث.\n');
    // from the middle of the first paragraph to the middle of the second: the definition block is in between
    const doc = wp.view.state.doc;
    const from = 5; // after the mark: the footnote stays in use
    let to = 0;
    doc.forEach((n, o, i) => {
      if (i === 2) to = o + 3;
    });
    wp.view.dispatch(wp.view.state.tr.delete(from, to));
    expect(md()).toBe('أول[^a]ن.\n\nثالث.\n\n[^a]: الحاشية.\n');
  });

  it('Backspace at the start of a paragraph after a hidden definition joins the paragraphs around it', () => {
    make('أول[^a].\n\n[^a]: الحاشية.\n\nثان.\n');
    caret(2, 0);
    key('Backspace');
    expect(md()).toBe('أول[^a].ثان.\n\n[^a]: الحاشية.\n');
  });
});
