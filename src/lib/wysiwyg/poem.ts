/**
 * Editing poems (M2): a poem is verses of one or two hemistichs.
 *
 * - Enter in the first hemistich goes to the second (adding it when missing);
 *   in the second it starts a new verse; on an empty last verse it leaves the
 *   poem for a paragraph after it.
 * - Tab / Shift+Tab move between hemistichs.
 * - Backspace at the start of a verse's second hemistich joins it into the
 *   first; at the start of an empty verse it removes the verse.
 */
import { keymap } from 'prosemirror-keymap';
import { TextSelection, type Command, type EditorState } from 'prosemirror-state';
import type { Plugin } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import { wpSchema as S } from './schema';

interface Where {
  poemPos: number;
  poem: PMNode;
  versePos: number;
  verse: PMNode;
  index: number; // hemistich index in its verse
  verseIndex: number;
}

function where(state: EditorState): Where | null {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== S.nodes.hemistich) return null;
  const d = $from.depth;
  return {
    poemPos: $from.before(d - 2),
    poem: $from.node(d - 2),
    versePos: $from.before(d - 1),
    verse: $from.node(d - 1),
    index: $from.index(d - 1),
    verseIndex: $from.index(d - 2),
  };
}

const hemistich = (text = '') => S.node('hemistich', null, text ? [S.text(text)] : []);

/** Position inside hemistich `h` of the verse at `versePos` (start of its text). */
function inside(doc: PMNode, versePos: number, h: number): number {
  const verse = doc.nodeAt(versePos)!;
  let pos = versePos + 1;
  for (let i = 0; i < h; i++) pos += verse.child(i).nodeSize;
  return pos + 1;
}

export const poemEnter: Command = (state, dispatch) => {
  const w = where(state);
  if (!w) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  const { $from } = state.selection;
  const lastVerse = w.verseIndex === w.poem.childCount - 1;
  const verseEmpty = w.verse.textContent === '';
  if (lastVerse && verseEmpty && w.poem.childCount > 1) {
    // leave the poem: drop the empty verse, a paragraph after the poem
    tr.delete(w.versePos, w.versePos + w.verse.nodeSize);
    const after = tr.mapping.map(w.poemPos + w.poem.nodeSize);
    tr.insert(after, S.node('paragraph', { gap: '\n\n' }));
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
    dispatch(tr.scrollIntoView());
    return true;
  }
  if (w.index === 0) {
    // the text after the caret goes to the second hemistich
    const rest = $from.parent.textBetween($from.parentOffset, $from.parent.content.size);
    if (rest) tr.delete($from.pos, $from.end());
    if (w.verse.childCount === 1) {
      tr.insert(tr.mapping.map(w.versePos + w.verse.nodeSize - 1), hemistich(rest));
    } else if (rest) {
      tr.insertText(rest, inside(tr.doc, w.versePos, 1));
    }
    tr.setSelection(TextSelection.create(tr.doc, inside(tr.doc, w.versePos, 1)));
    dispatch(tr.scrollIntoView());
    return true;
  }
  const at = w.versePos + w.verse.nodeSize;
  tr.insert(at, S.node('verse', null, [hemistich(), hemistich()]));
  tr.setSelection(TextSelection.create(tr.doc, at + 2));
  dispatch(tr.scrollIntoView());
  return true;
};

function move(delta: 1 | -1): Command {
  return (state, dispatch) => {
    const w = where(state);
    if (!w) return false;
    let verseIndex = w.verseIndex;
    let h = w.index + delta;
    let verse = w.verse;
    let versePos = w.versePos;
    if (h < 0 || h >= verse.childCount) {
      verseIndex += delta;
      if (verseIndex < 0 || verseIndex >= w.poem.childCount) return true; // stay in the poem
      versePos = w.poemPos + 1;
      for (let i = 0; i < verseIndex; i++) versePos += w.poem.child(i).nodeSize;
      verse = w.poem.child(verseIndex);
      h = delta > 0 ? 0 : verse.childCount - 1;
    }
    if (dispatch) {
      const start = inside(state.doc, versePos, h);
      const end = start + verse.child(h).content.size;
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, delta > 0 ? start : end)));
    }
    return true;
  };
}

export const poemBackspace: Command = (state, dispatch) => {
  const w = where(state);
  if (!w || state.selection.$from.parentOffset !== 0) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  if (w.index === 1) {
    // join the second hemistich into the first
    const text = w.verse.child(1).textContent;
    const firstEnd = w.versePos + 1 + w.verse.child(0).nodeSize - 1;
    tr.delete(firstEnd + 1, firstEnd + 1 + w.verse.child(1).nodeSize);
    if (text) tr.insertText(text, firstEnd);
    tr.setSelection(TextSelection.create(tr.doc, firstEnd));
    dispatch(tr);
    return true;
  }
  if (w.verse.textContent !== '' || w.poem.childCount === 1) return w.verse.textContent === '';
  // an empty verse: remove it, the caret at the end of the verse before (or the next)
  tr.delete(w.versePos, w.versePos + w.verse.nodeSize);
  const target = w.verseIndex > 0 ? w.versePos - 2 : w.versePos + 2;
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(target, tr.doc.content.size))), -1));
  dispatch(tr);
  return true;
};

export function poemKeymap(): Plugin {
  return keymap({ Enter: poemEnter, Tab: move(1), 'Shift-Tab': move(-1), Backspace: poemBackspace });
}

/** An empty two-hemistich poem (the `/` menu). */
export function newPoem(): PMNode {
  return S.node('poem', { gap: '\n\n' }, [S.node('verse', null, [hemistich(), hemistich()])]);
}
