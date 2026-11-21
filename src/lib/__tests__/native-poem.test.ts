/** M2: poems as native blocks (verses of one or two hemistichs). */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { poemEnter, poemBackspace, newPoem } from '$lib/wysiwyg/poem';
import { wpSchema as S } from '$lib/wysiwyg/schema';

const POEM = 'قبل\n\n```poetry\nقفا نبك من ذكرى حبيب ومنزل || بسقط اللوى بين الدخول فحومل\nبيت مفرد\n```\n\nبعد\n';

describe('poems (M2)', () => {
  it('a poetry fence becomes a poem of verses and hemistichs', () => {
    const { doc } = markdownToDoc(POEM, { renderBlocks: false });
    const poem = doc.child(1);
    expect(poem.type.name).toBe('poem');
    expect(poem.childCount).toBe(2);
    expect(poem.child(0).childCount).toBe(2);
    expect(poem.child(0).child(1).textContent).toBe('بسقط اللوى بين الدخول فحومل');
    expect(poem.child(1).childCount).toBe(1);
  });

  it('comes back unchanged, and renders exactly as before', () => {
    const { doc, sources } = markdownToDoc(POEM, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(POEM);
    const fresh = docToMarkdown(doc);
    expect(fresh).toBe(POEM);
    expect(renderDocument(fresh, {}).html).toBe(renderDocument(POEM, {}).html);
    expect(parseDocument(fresh).blocks[1].type).toBe('poetry');
  });

  const stateAt = (doc: ReturnType<typeof S.node>, pos: number) =>
    EditorState.create({ doc, selection: TextSelection.create(doc, pos) });

  it('Enter moves from the first hemistich to the second, then starts a new verse', () => {
    const doc = S.node('doc', null, [newPoem()]);
    let state = stateAt(doc, 3); // in the first hemistich
    state = state.apply(state.tr.insertText('صدر'));
    poemEnter(state, (tr) => (state = state.apply(tr)));
    expect(state.selection.$from.index(state.selection.$from.depth - 1)).toBe(1);
    state = state.apply(state.tr.insertText('عجز'));
    poemEnter(state, (tr) => (state = state.apply(tr)));
    const poem = state.doc.child(0);
    expect(poem.childCount).toBe(2);
    expect(docToMarkdown(state.doc).trim()).toBe('```poetry\nصدر || عجز\n || \n```');
  });

  it('Enter on an empty last verse leaves the poem for a new paragraph', () => {
    const { doc } = markdownToDoc('```poetry\nصدر || عجز\n```\n', { renderBlocks: false });
    let state = stateAt(doc, 1);
    // to the end of the second hemistich, Enter (new verse), Enter (leave)
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    poemEnter(state, (tr) => (state = state.apply(tr)));
    poemEnter(state, (tr) => (state = state.apply(tr)));
    expect(state.doc.child(0).childCount).toBe(1);
    expect(state.doc.child(1).type.name).toBe('paragraph');
    expect(state.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('Backspace at the start of the second hemistich joins it into the first', () => {
    const { doc } = markdownToDoc('```poetry\nأ || ب\n```\n', { renderBlocks: false });
    // positions: poem(0) verse(1) hemistich(2) "أ"(3) /h(4) hemistich(5) "ب"(6)
    let state = stateAt(doc, 6);
    poemBackspace(state, (tr) => (state = state.apply(tr)));
    expect(state.doc.child(0).child(0).childCount).toBe(1);
    expect(state.doc.child(0).child(0).textContent).toBe('أب');
  });
});
