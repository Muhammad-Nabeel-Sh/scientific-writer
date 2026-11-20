/**
 * Footnotes as a word processor treats them (UE4):
 *  - marks are numbered in order (١، ٢ …), as the preview numbers them
 *    (a label keeps the number of its first mark; inline notes ^[…] count too)
 *  - deleting the last mark of a footnote deletes its definition (one undo step)
 *  - a definition removed while its footnote is still used (a selection that
 *    spanned it) comes back, at the end of the note
 *  - definitions leave the text flow: blocks that are only definitions are
 *    hidden, and a “Footnotes” list at the end of the document shows them;
 *    clicking one edits it
 * The work runs only when a transaction touched a mark or a definition.
 */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { t } from '$lib/i18n';
import { wpSchema as S } from './schema';
import { definedLabels, findFootnote, footnoteLabel, onlyFootnotes, removeFootnote } from './footnotes';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

const isMark = (n: PMNode) => n.type === S.nodes.raw_inline && n.attrs.kind === 'footnote';
const isDefs = (n: PMNode) => n.type === S.nodes.raw_block && /^\[\^[^\]\n]+\]:/m.test(n.attrs.source);

/** Did this transaction add, remove or change a footnote mark or definition? */
export function touchesFootnotes(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  let hit = false;
  tr.steps.forEach((step, i) => {
    if (hit) return;
    const before = tr.docs[i];
    const after = i + 1 < tr.docs.length ? tr.docs[i + 1] : tr.doc;
    step.getMap().forEach((oldFrom, oldTo, newFrom, newTo) => {
      if (hit) return;
      const check = (doc: PMNode, from: number, to: number) =>
        doc.nodesBetween(Math.max(0, from), Math.min(doc.content.size, Math.max(from, to)), (n) => {
          if (isMark(n) || isDefs(n)) hit = true;
          return !hit;
        });
      check(before, oldFrom, oldTo);
      if (!hit) check(after, newFrom, newTo);
    });
  });
  return hit;
}

interface Mark {
  pos: number;
  node: PMNode;
  label: string | null;
}

/** Footnote marks in order, and the top-level blocks holding definitions. */
function scan(doc: PMNode): { marks: Mark[]; defs: Map<string, { pos: number; node: PMNode }> } {
  const marks: Mark[] = [];
  const defs = new Map<string, { pos: number; node: PMNode }>();
  doc.forEach((block, offset) => {
    if (block.type === S.nodes.raw_block) {
      if (isDefs(block)) for (const l of definedLabels(block.attrs.source)) if (!defs.has(l)) defs.set(l, { pos: offset, node: block });
      return;
    }
    if (block.isAtom) return;
    block.descendants((n, p) => {
      if (isMark(n)) marks.push({ pos: offset + 1 + p, node: n, label: footnoteLabel(n.attrs.source) });
      return !n.isLeaf;
    });
  });
  return { marks, defs };
}

/** The number each mark shows, like markdown-it-footnote. */
function numbers(marks: Mark[]): number[] {
  const seen = new Map<string, number>();
  let n = 0;
  return marks.map((m) => {
    if (m.label === null) return ++n;
    if (!seen.has(m.label)) seen.set(m.label, ++n);
    return seen.get(m.label)!;
  });
}

export interface FootnoteEntry {
  number: string;
  text: string;
  /** Position of its first mark (to open the editor there). */
  pos: number;
}

/** The list shown at the end of the document. */
export function footnoteEntries(doc: PMNode, arabicNumbers: boolean): FootnoteEntry[] {
  const { marks, defs } = scan(doc);
  const nums = numbers(marks);
  const out: FootnoteEntry[] = [];
  const shown = new Set<string>();
  marks.forEach((m, i) => {
    const key = m.label ?? `inline:${m.pos}`;
    if (shown.has(key)) return;
    shown.add(key);
    let text = '';
    if (m.label === null) text = String(m.node.attrs.source).slice(2, -1);
    else {
      const d = defs.get(m.label);
      text = d ? (findFootnote(d.node.attrs.source, m.label)?.text ?? '') : t('wp.footnoteMissing');
    }
    const n = String(nums[i]);
    out.push({ number: arabicNumbers ? n.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]) : n, text, pos: m.pos });
  });
  return out;
}

/** Renumber, drop definitions of deleted footnotes, bring back lost ones. */
function repair(oldState: EditorState, state: EditorState): Transaction | null {
  const now = scan(state.doc);
  const before = scan(oldState.doc);
  const tr = state.tr;

  // 1. numbers (positions do not move: atoms keep their size)
  numbers(now.marks).forEach((n, i) => {
    const m = now.marks[i];
    if (m.node.attrs.display !== String(n)) tr.setNodeMarkup(m.pos, undefined, { ...m.node.attrs, display: String(n) });
  });

  const usedNow = new Set(now.marks.map((m) => m.label).filter((l): l is string => l !== null));
  const usedBefore = new Set(before.marks.map((m) => m.label).filter((l): l is string => l !== null));

  // 2. the last mark of a footnote was deleted: its definition goes too
  const gone = [...usedBefore].filter((l) => !usedNow.has(l) && now.defs.has(l));
  const edits = new Map<number, string>();
  for (const label of gone) {
    const d = now.defs.get(label)!;
    const src = edits.get(d.pos) ?? d.node.attrs.source;
    const next = removeFootnote(src, label);
    if (next !== null) edits.set(d.pos, next);
  }
  for (const [pos, src] of [...edits].sort((a, b) => b[0] - a[0])) {
    const at = tr.mapping.map(pos);
    const node = tr.doc.nodeAt(at)!;
    if (src.trim() === '') tr.delete(at, at + node.nodeSize);
    else tr.setNodeMarkup(at, undefined, { ...node.attrs, source: src, html: '' });
  }

  // 3. a definition vanished while its footnote is still used: put it back at the end
  const lost: string[] = [];
  for (const label of usedNow) {
    if (now.defs.has(label)) continue;
    const d = before.defs.get(label);
    const f = d && findFootnote(d.node.attrs.source, label);
    if (!f) continue;
    const body = f.text
      .split('\n')
      .map((l, i) => (i === 0 || l === '' ? l : '    ' + l))
      .join('\n');
    lost.push(`[^${label}]: ${body}`);
  }
  if (lost.length) {
    tr.insert(tr.doc.content.size, S.nodes.raw_block.create({ gap: '\n\n', source: lost.join('\n'), html: '', kind: 'footnotes' }));
  }

  return tr.docChanged ? tr : null;
}

export const footnoteKey = new PluginKey<{ entries: FootnoteEntry[] }>('footnotes');

/**
 * `edit(pos)` opens the editor for the mark at `pos` (a click in the list);
 * `arabicNumbers()` says how the list numbers its entries.
 */
export function footnotePlugin(edit: (pos: number) => void, arabicNumbers: () => boolean): Plugin {
  return new Plugin<{ entries: FootnoteEntry[] }>({
    key: footnoteKey,
    state: {
      init: (_c, state) => ({ entries: footnoteEntries(state.doc, arabicNumbers()) }),
      apply(tr, value, _old, state) {
        if (!tr.docChanged) return value;
        if (!touchesFootnotes(tr)) {
          // positions shift with the text
          return { entries: value.entries.map((e) => ({ ...e, pos: tr.mapping.map(e.pos) })) };
        }
        return { entries: footnoteEntries(state.doc, arabicNumbers()) };
      },
    },
    appendTransaction(trs, oldState, state) {
      if (!trs.some((tr) => touchesFootnotes(tr))) return null;
      return repair(oldState, state);
    },
    props: {
      decorations(state) {
        const { entries } = footnoteKey.getState(state)!;
        if (!entries.length) return DecorationSet.empty;
        const key = 'fn:' + entries.map((e) => `${e.number}\u0001${e.text}`).join('\u0002');
        const widget = Decoration.widget(
          state.doc.content.size,
          (view) => {
            const box = document.createElement('section');
            box.className = 'wp-footnotes';
            box.contentEditable = 'false';
            box.dir = 'rtl';
            const h = document.createElement('div');
            h.className = 'wp-footnotes-title';
            h.textContent = t('wp.footnotesTitle');
            box.appendChild(h);
            const ol = document.createElement('ol');
            for (const e of footnoteKey.getState(view.state)!.entries) {
              const li = document.createElement('li');
              const num = document.createElement('span');
              num.className = 'wp-footnotes-num';
              num.textContent = e.number;
              const text = document.createElement('span');
              text.textContent = e.text || '…';
              li.append(num, text);
              li.title = t('wp.footnoteEdit');
              li.addEventListener('mousedown', (ev) => ev.preventDefault());
              li.addEventListener('click', () => {
                const cur = footnoteKey.getState(view.state)!.entries.find((x) => x.number === e.number);
                if (cur) edit(cur.pos);
              });
              ol.appendChild(li);
            }
            box.appendChild(ol);
            return box;
          },
          { side: 1, key, ignoreSelection: true, stopEvent: () => true },
        );
        return DecorationSet.create(state.doc, [widget]);
      },
    },
  });
}

/** Hidden definition blocks are skipped by Backspace / Delete: the paragraphs around them join. */
export function joinOverHiddenDefs(dir: -1 | 1) {
  return (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
    const sel = state.selection;
    if (!sel.empty || sel.$from.depth !== 1) return false;
    const $p = sel.$from;
    const atEdge = dir === -1 ? $p.parentOffset === 0 : $p.parentOffset === $p.parent.content.size;
    if (!atEdge || !$p.parent.isTextblock) return false;
    const index = $p.index(0);
    const doc = state.doc;
    let k = index + dir;
    while (k >= 0 && k < doc.childCount && isHidden(doc.child(k))) k += dir;
    if (k === index + dir) return false; // nothing hidden in between: the usual keys
    if (k < 0 || k >= doc.childCount) return true; // only hidden blocks there: nothing to do
    const other = doc.child(k);
    if (!other.isTextblock) return false;
    if (dispatch) {
      // the later paragraph's text moves to the end of the earlier one; hidden blocks stay put
      const starts: number[] = [];
      doc.forEach((_n, o) => starts.push(o));
      const pos = starts[Math.min(index, k)];
      const first = doc.child(Math.min(index, k));
      const secondIdx = Math.max(index, k);
      const second = doc.child(secondIdx);
      const end = pos + 1 + first.content.size;
      const tr = state.tr.delete(starts[secondIdx], starts[secondIdx] + second.nodeSize);
      tr.insert(end, second.content);
      tr.setSelection(TextSelection.create(tr.doc, end));
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/** A block of definitions only: hidden from the text (the footnote list shows it). */
export function isHidden(node: PMNode): boolean {
  // by content: definitions come as `footnote_block` (parsed) or `footnotes` (between blocks)
  return node.type === S.nodes.raw_block && onlyFootnotes(node.attrs.source);
}
