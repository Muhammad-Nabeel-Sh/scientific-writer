/**
 * Block commands (UE1): every top-level node of the document is a block that
 * can be moved, duplicated, deleted or turned into another kind — the same
 * for paragraphs, headings, lists, tables, equations and protected blocks.
 * Plain ProseMirror commands, so the handle menu, the shortcuts and the tests
 * share them.
 */
import { NodeSelection, Selection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { Node as PMNode, NodeType } from 'prosemirror-model';
import { setBlockType, lift, wrapIn } from 'prosemirror-commands';
import { wrapInList, liftListItem } from 'prosemirror-schema-list';
import { wpSchema as S } from './schema';

export interface BlockRef {
  index: number;
  pos: number;
  node: PMNode;
}

/** The top-level block holding the selection (or the selected block). */
export function currentBlock(state: EditorState): BlockRef | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.$from.depth === 0) {
    return { index: sel.$from.index(0), pos: sel.from, node: sel.node };
  }
  const $from = sel.$from;
  if ($from.depth === 0) return null;
  const index = $from.index(0);
  return { index, pos: $from.before(1), node: state.doc.child(index) };
}

/** The top-level block at `index`. */
export function blockAt(doc: PMNode, index: number): BlockRef | null {
  if (index < 0 || index >= doc.childCount) return null;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return { index, pos, node: doc.child(index) };
}

/** Gaps (the text before a block in the note) belong to positions, not to blocks: keep them in place. */
function withGap(node: PMNode, gap: string): PMNode {
  return node.type.spec.attrs?.gap ? node.type.create({ ...node.attrs, gap }, node.content, node.marks) : node;
}

/** A gap that separates blocks (never glues a moved block to the one before). */
function separatingGap(gap: string | undefined, index: number): string {
  if (index === 0) return gap ?? '';
  return gap && gap.includes('\n') ? gap : '\n\n';
}

/** Move the block at `index` (default: the selection's) one place up (-1) or down (1). */
export function moveBlock(dir: -1 | 1, index?: number): Command {
  return (state, dispatch) => {
    const a = index === undefined ? currentBlock(state) : blockAt(state.doc, index);
    if (!a) return false;
    const b = blockAt(state.doc, a.index + dir);
    if (!b) return false;
    if (!dispatch) return true;
    const [first, second] = dir === 1 ? [a, b] : [b, a];
    const gapFirst = separatingGap(first.node.attrs.gap, first.index);
    const gapSecond = separatingGap(second.node.attrs.gap, second.index);
    const tr = state.tr.replaceWith(first.pos, second.pos + second.node.nodeSize, [
      withGap(second.node, gapFirst),
      withGap(first.node, gapSecond),
    ]);
    // keep the selection on the moved block, at the same offset inside it
    const moved = dir === 1 ? first.pos + second.node.nodeSize : first.pos;
    const sel = state.selection;
    if (sel instanceof NodeSelection && sel.from === a.pos) tr.setSelection(NodeSelection.create(tr.doc, moved));
    else {
      const off = sel.from - a.pos;
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(moved + off, tr.doc.content.size))));
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Insert a copy of the block right after it; the caret goes into the copy. */
export function duplicateBlock(index?: number): Command {
  return (state, dispatch) => {
    const a = index === undefined ? currentBlock(state) : blockAt(state.doc, index);
    if (!a) return false;
    if (!dispatch) return true;
    const after = a.pos + a.node.nodeSize;
    const copy = withGap(a.node, separatingGap(a.node.attrs.gap, 1));
    const tr = state.tr.insert(after, copy);
    tr.setSelection(Selection.near(tr.doc.resolve(after + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Delete the block (the last one becomes an empty paragraph). */
export function deleteBlock(index?: number): Command {
  return (state, dispatch) => {
    const a = index === undefined ? currentBlock(state) : blockAt(state.doc, index);
    if (!a) return false;
    if (!dispatch) return true;
    let tr: Transaction;
    if (state.doc.childCount === 1) {
      tr = state.tr.replaceWith(0, state.doc.content.size, S.nodes.paragraph.create({ gap: a.node.attrs.gap ?? '' }));
    } else {
      tr = state.tr.delete(a.pos, a.pos + a.node.nodeSize);
      // the block that moves up keeps the deleted block's gap (start of note: none)
      const next = tr.doc.nodeAt(a.pos);
      if (next && a.index === 0 && next.type.spec.attrs?.gap) tr.setNodeMarkup(a.pos, undefined, { ...next.attrs, gap: a.node.attrs.gap ?? '' });
    }
    // the caret goes to the end of the block before (the next one when the first block was deleted)
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(a.pos, tr.doc.content.size)), a.index > 0 ? -1 : 1));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

export type BlockKind = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'quote' | 'code';

/**
 * Run commands one after another, each on the state the previous one left,
 * as ONE transaction (one undo step). Null when none of them changed anything.
 */
export function sequence(state: EditorState, cmds: Command[]): Transaction | null {
  let s = state;
  const tr = state.tr;
  let changed = false;
  for (const cmd of cmds) {
    cmd(s, (t) => {
      for (const step of t.steps) tr.step(step);
      s = s.apply(t);
      changed = true;
    });
  }
  if (!changed) return null;
  tr.setSelection(Selection.fromJSON(tr.doc, s.selection.toJSON()));
  return tr;
}

/** Lift the selection out of lists and quotes, one level at a time (back to a top-level textblock). */
function unwrapAll(): Command {
  return (state, dispatch) => {
    const lifts: Command[] = [];
    const $f = state.selection.$from;
    for (let d = $f.depth; d > 0; d--) {
      const t: NodeType = $f.node(d).type;
      if (t === S.nodes.list_item) lifts.push(liftListItem(S.nodes.list_item));
      else if (t === S.nodes.blockquote) lifts.push(lift);
    }
    if (!lifts.length) return false;
    const tr = sequence(state, lifts);
    if (tr && dispatch) dispatch(tr);
    return !!tr;
  };
}

/** Turn the selection's block into another kind; text and inline formatting are kept. */
export function turnInto(kind: BlockKind): Command {
  return (state, dispatch) => {
    if (!state.selection.$from.parent.isTextblock) return false;
    if (state.selection.$from.parent.type.spec.tableRole) return false; // not inside a table cell
    const textType =
      kind === 'h1' || kind === 'h2' || kind === 'h3'
        ? setBlockType(S.nodes.heading, { level: Number(kind[1]) })
        : kind === 'code'
          ? setBlockType(S.nodes.code_block)
          : setBlockType(S.nodes.paragraph);
    const cmds: Command[] = [unwrapAll(), textType];
    if (kind === 'bullet') cmds.push(wrapInList(S.nodes.bullet_list));
    if (kind === 'ordered') cmds.push(wrapInList(S.nodes.ordered_list));
    if (kind === 'quote') cmds.push(wrapIn(S.nodes.blockquote));
    const before = currentBlock(state);
    const tr = sequence(state, cmds);
    if (!tr) return true; // already that kind
    // a new wrapper (list, quote) or an unwrapped item takes the block's place in the note:
    // it keeps the gap that was before the block (none at the start of the note)
    const $after = tr.selection.$from;
    if (before && $after.depth > 0) {
      const index = $after.index(0);
      const pos = $after.before(1);
      const node = tr.doc.child(index);
      const gap = index === before.index ? (before.node.attrs.gap ?? '') : separatingGap(node.attrs.gap, index);
      if (node.type.spec.attrs?.gap && node.attrs.gap !== gap) tr.setNodeMarkup(pos, undefined, { ...node.attrs, gap });
    }
    if (dispatch) dispatch(tr.scrollIntoView());
    return true;
  };
}

/** The kind of the selection's block, for the menu's check mark. */
export function blockKind(state: EditorState): BlockKind | null {
  const $f = state.selection.$from;
  for (let d = $f.depth; d > 0; d--) {
    const t = $f.node(d).type;
    if (t === S.nodes.bullet_list) return 'bullet';
    if (t === S.nodes.ordered_list) return 'ordered';
    if (t === S.nodes.blockquote) return 'quote';
  }
  const p = $f.parent;
  if (p.type === S.nodes.heading) return p.attrs.level <= 3 ? (`h${p.attrs.level}` as BlockKind) : null;
  if (p.type === S.nodes.paragraph) return 'paragraph';
  if (p.type === S.nodes.code_block) return 'code';
  return null;
}

/* ── Arabic details (UE12) ── */

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/** Western digits → Arabic-Indic, or back when the text already has Arabic-Indic ones (and no Western). */
export function convertDigits(text: string): string {
  const hasWestern = /[0-9]/.test(text);
  if (hasWestern) return text.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]);
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)));
}

/** Convert the digits of the selected text (formulas, code and other inline items are left alone). */
export const convertSelectionDigits: Command = (state, dispatch) => {
  const { from, to, empty } = state.selection;
  if (empty) return false;
  const selected = state.doc.textBetween(from, to, ' ', ' ');
  const toArabic = /[0-9]/.test(selected);
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (!n.isText || n.marks.some((m) => m.type === S.marks.code)) return true;
    const a = Math.max(from, pos);
    const b = Math.min(to, pos + n.nodeSize);
    const part = n.text!.slice(a - pos, b - pos);
    const next = toArabic ? part.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]) : part.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)));
    if (next !== part) tr.replaceWith(tr.mapping.map(a), tr.mapping.map(b), S.text(next, n.marks));
    return true;
  });
  if (!tr.docChanged) return false;
  dispatch?.(tr);
  return true;
};
