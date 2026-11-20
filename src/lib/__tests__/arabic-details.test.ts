// @vitest-environment jsdom
/** UE12: shortcuts on an Arabic keyboard layout, digit conversion. */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { comboOf } from '$lib/editor/commands';
import { convertDigits, convertSelectionDigits } from '$lib/wysiwyg/blocks';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';

describe('shortcuts on any layout', () => {
  it('Ctrl+S on an Arabic layout (key "س") is still ctrl+s', () => {
    expect(comboOf(new KeyboardEvent('keydown', { key: 'س', code: 'KeyS', ctrlKey: true }))).toBe('ctrl+s');
    expect(comboOf(new KeyboardEvent('keydown', { key: 'لا', code: 'KeyB', ctrlKey: true }))).toBe('ctrl+لا'); // a two-character key: left as it is
    expect(comboOf(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, shiftKey: true }))).toBe('ctrl+shift+s');
    expect(comboOf(new KeyboardEvent('keydown', { key: 'F11', code: 'F11' }))).toBe('f11');
  });
});

describe('digits', () => {
  it('converts Western to Arabic-Indic, and back when there are only Arabic-Indic ones', () => {
    expect(convertDigits('سنة 1445 هـ')).toBe('سنة ١٤٤٥ هـ');
    expect(convertDigits('سنة ١٤٤٥ هـ')).toBe('سنة 1445 هـ');
  });

  it('converts the selection, leaving code and formulas alone', () => {
    const md = 'العدد 12 و`x1` و$x_2$ و34.\n';
    const { doc } = markdownToDoc(md, { renderBlocks: false });
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, state.doc.child(0).nodeSize - 1)));
    convertSelectionDigits(state, (tr) => (state = state.apply(tr)));
    expect(docToMarkdown(state.doc)).toBe('العدد ١٢ و`x1` و$x_2$ و٣٤.\n');
  });
});
