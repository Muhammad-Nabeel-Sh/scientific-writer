/**
 * Find and replace in the word processor (Word's Ctrl+F / Ctrl+H), Arabic-aware:
 * by default diacritics and tatweel are ignored and the alef / yaa / taa-marbuta
 * forms match each other, so «علم» finds «عِلْم» and «العلـم». "Match diacritics"
 * searches the text exactly as written. Matches are highlighted as decorations
 * (never written into the note); replacing is one undo step.
 */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

export interface FindOptions {
  exact: boolean;
  wholeWord: boolean;
}

export interface Match {
  from: number;
  to: number;
}

const IGNORED = /[ً-ٰٟـۖ-ۭ]/;
const FOLD: Record<string, string> = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي' };

/** The folded text of a string and, for each folded character, its index in the original. */
export function foldText(s: string, exact: boolean): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!exact && IGNORED.test(c)) continue;
    text += exact ? c : (FOLD[c] ?? c).toLowerCase();
    map.push(i);
  }
  return { text, map };
}

const WORD = /[\p{L}\p{N}\p{M}_]/u;

/** All matches of `query` in the document's text blocks, in order. */
export function findAll(doc: PMNode, query: string, o: FindOptions): Match[] {
  const q = foldText(query, o.exact).text;
  if (!q) return [];
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // the block's text with atoms as one placeholder character, and each character's document position
    let raw = '';
    const at: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) {
          raw += child.text![i];
          at.push(pos + 1 + offset + i);
        }
      } else {
        raw += '￼';
        at.push(pos + 1 + offset);
      }
    });
    const { text, map } = foldText(raw, o.exact);
    let from = 0;
    for (;;) {
      const k = text.indexOf(q, from);
      if (k < 0) break;
      const a = map[k];
      const b = map[k + q.length - 1];
      // a trailing diacritic belongs to the last letter found
      let end = b + 1;
      while (!o.exact && end < raw.length && IGNORED.test(raw[end])) end++;
      const before = raw[a - 1];
      const after = raw[end];
      if (!o.wholeWord || ((!before || !WORD.test(before)) && (!after || !WORD.test(after)))) {
        out.push({ from: at[a], to: (at[end - 1] ?? at[b]) + 1 });
      }
      from = k + Math.max(1, q.length);
    }
    return false;
  });
  return out;
}

interface FindState {
  matches: Match[];
  current: number;
  deco: DecorationSet;
}

export const findKey = new PluginKey<FindState>('find');

function decorate(doc: PMNode, matches: Match[], current: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? 'wp-find wp-find-current' : 'wp-find' })),
  );
}

export function findPlugin(): Plugin<FindState> {
  return new Plugin<FindState>({
    key: findKey,
    state: {
      init: () => ({ matches: [], current: -1, deco: DecorationSet.empty }),
      apply(tr, value) {
        const meta = tr.getMeta(findKey) as { matches: Match[]; current: number } | undefined;
        if (meta) return { ...meta, deco: decorate(tr.doc, meta.matches, meta.current) };
        if (!tr.docChanged) return value;
        // edits move the matches with the text; a later search refreshes them
        const matches = value.matches.map((m) => ({ from: tr.mapping.map(m.from), to: tr.mapping.map(m.to) })).filter((m) => m.to > m.from);
        return { matches, current: Math.min(value.current, matches.length - 1), deco: value.deco.map(tr.mapping, tr.doc) };
      },
    },
    props: { decorations: (state) => findKey.getState(state)?.deco },
  });
}

/** Search and show the matches; the current one is the first at or after the caret. */
export function setSearch(state: EditorState, query: string, o: FindOptions): Transaction {
  const matches = findAll(state.doc, query, o);
  const caret = state.selection.from;
  const current = matches.length ? Math.max(0, matches.findIndex((m) => m.from >= caret)) : -1;
  return state.tr.setMeta(findKey, { matches, current: current < 0 && matches.length ? 0 : current });
}

/** Go to the next (+1) or previous (-1) match, selecting it. */
export function step(state: EditorState, dir: 1 | -1): Transaction | null {
  const s = findKey.getState(state);
  if (!s || !s.matches.length) return null;
  const current = (s.current + dir + s.matches.length) % s.matches.length;
  const m = s.matches[current];
  return state.tr
    .setMeta(findKey, { matches: s.matches, current })
    .setSelection(TextSelection.create(state.doc, m.from, m.to))
    .scrollIntoView();
}

/** Replace the current match (then the next one is current). */
export function replaceCurrent(state: EditorState, replacement: string): Transaction | null {
  const s = findKey.getState(state);
  if (!s || s.current < 0 || !s.matches[s.current]) return null;
  const m = s.matches[s.current];
  const tr = state.tr.insertText(replacement, m.from, m.to);
  const matches = s.matches
    .filter((_, i) => i !== s.current)
    .map((x) => ({ from: tr.mapping.map(x.from), to: tr.mapping.map(x.to) }));
  const current = matches.length ? Math.min(s.current, matches.length - 1) : -1;
  return tr.setMeta(findKey, { matches, current });
}

/** Replace every match, as one undo step; returns how many were replaced. */
export function replaceAll(state: EditorState, replacement: string): { tr: Transaction; count: number } | null {
  const s = findKey.getState(state);
  if (!s || !s.matches.length) return null;
  const tr = state.tr;
  for (let i = s.matches.length - 1; i >= 0; i--) tr.insertText(replacement, s.matches[i].from, s.matches[i].to);
  return { tr: tr.setMeta(findKey, { matches: [], current: -1 }), count: s.matches.length };
}

export function clearSearch(state: EditorState): Transaction {
  return state.tr.setMeta(findKey, { matches: [], current: -1 });
}
