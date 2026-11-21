// @vitest-environment jsdom
/** UE5: code blocks, dividers, display equations and protected blocks edited in place. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { wpSchema as S } from '$lib/wysiwyg/schema';
import { parseDisplayMath, displayMathSource } from '$lib/wysiwyg/math-source';
import { WordProcessor } from '$lib/wysiwyg/editor';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
  (window as unknown as { scrollBy: () => void }).scrollBy = () => {};
});

const kinds = (md: string) => {
  const out: string[] = [];
  markdownToDoc(md, { renderBlocks: false }).doc.forEach((n) => out.push(n.type.name === 'raw_block' ? `raw:${n.attrs.kind}` : n.type.name));
  return out;
};

describe('code blocks and dividers', () => {
  const NOTE = 'قبل\n\n```js\nconst a = 1;\n```\n\n---\n\n```mermaid\ngraph TD; A-->B\n```\n';

  it('code and dividers are editable; a mermaid diagram stays protected (poems are native, M2)', () => {
    expect(kinds(NOTE)).toEqual(['paragraph', 'code_block', 'horizontal_rule', 'raw:fence']);
  });

  it('round-trip byte-identically, and re-serialise the same', () => {
    const { doc, sources } = markdownToDoc(NOTE, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(NOTE);
    expect(docToMarkdown(doc)).toBe(NOTE);
  });

  it('a fence longer than the backticks inside the code', () => {
    const code = S.nodes.code_block.create({ gap: '', lang: 'md', fence: '```' }, S.text('مثال ``` داخل'));
    const md = docToMarkdown(S.node('doc', null, [code]));
    expect(md).toBe('````md\nمثال ``` داخل\n````');
    expect(markdownToDoc(md + '\n', { renderBlocks: false }).doc.child(0).textContent).toBe('مثال ``` داخل');
  });
});

describe('display equations', () => {
  it('reads and writes $$ … $$ with a label and RTL', () => {
    expect(parseDisplayMath('$$\nx^2\n$$ {#eq:sq}')).toEqual({ tex: 'x^2', rtl: false, label: 'sq' });
    expect(parseDisplayMath('$$[rtl]\nس^2\n$$')).toEqual({ tex: 'س^2', rtl: true, label: '' });
    expect(parseDisplayMath('$$a$$ $$b$$')).toBeNull();
    expect(displayMathSource('x^2', false, 'eq:sq')).toBe('$$\nx^2\n$$ {#eq:sq}');
    expect(displayMathSource('س', true, 'my label')).toBe('$$[rtl]\nس\n$$ {#eq:my-label}');
  });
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
function popover(value: string | null, label?: string, k = 'Enter', ctrl = false) {
  const input = document.querySelector('.wp-popover textarea') as HTMLTextAreaElement;
  if (value !== null) input.value = value;
  if (label !== undefined) (document.querySelector('.wp-popover-label') as HTMLInputElement).value = label;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: ctrl, bubbles: true, cancelable: true }));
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
  document.querySelectorAll('.wp-popover, .wp-menu, .wp-bubble').forEach((e) => e.remove());
});

describe('editing in the word processor', () => {
  it('``` and a space start a code block; --- makes a divider', () => {
    make('أ\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 2)));
    wp.view.dispatch(wp.view.state.tr.split(2));
    type('```js ');
    type('x = 1');
    expect(md()).toBe('أ\n\n```js\nx = 1\n```\n');
    make('أ\n\nب\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 2)));
    wp.view.dispatch(wp.view.state.tr.split(2));
    type('---');
    expect(md()).toBe('أ\n\n---\n\n\n\nب\n');
  });

  it('a display equation is edited in the formula popover, with its label', () => {
    make('نص\n\n$$\nx = 1\n$$\n');
    wp.editBlock(wp.view.state.doc.child(0).nodeSize);
    popover('x = 2', 'eq:two', 'Enter', true);
    expect(md()).toBe('نص\n\n$$\nx = 2\n$$ {#eq:two}\n');
  });

  it('a new display equation left empty is removed again', () => {
    make('نص\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 3)));
    wp.insertDisplayMath();
    popover('', undefined, 'Escape');
    expect(md()).toBe('نص\n');
  });

  it('a protected block is edited as Markdown; turned into plain text it becomes editable', () => {
    make('نص\n\n```mermaid\ngraph TD; A-->B\n```\n');
    const pos = wp.view.state.doc.child(0).nodeSize;
    wp.editBlock(pos);
    expect((document.querySelector('.wp-popover textarea') as HTMLTextAreaElement).value).toBe('```mermaid\ngraph TD; A-->B\n```');
    popover('فقرة عادية الآن.', undefined, 'Enter', true);
    expect(md()).toBe('نص\n\nفقرة عادية الآن.\n');
    expect(wp.view.state.doc.child(1).type.name).toBe('paragraph');
  });
});
