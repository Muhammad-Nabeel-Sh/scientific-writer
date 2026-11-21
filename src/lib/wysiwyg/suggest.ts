/**
 * Suggestion mode for the word processor (Phase 8.2, ED4): typing inserts
 * text marked as a suggested insertion; deleting marks text as a suggested
 * deletion instead of removing it (text that was itself a suggestion is
 * really removed). Written to Markdown as CriticMarkup {++ ++} / {-- --}.
 */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { wpSchema as S, suggestionAttrs } from './schema';

export const suggestKey = new PluginKey<boolean>('suggest');

/** Mark [from, to) as deleted; parts that are pending insertions are removed outright. */
function markDeleted(tr: Transaction, from: number, to: number): void {
  const segments: { from: number; to: number; inserted: boolean }[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline) return true;
    const a = Math.max(from, pos);
    const b = Math.min(to, pos + node.nodeSize);
    if (a < b) segments.push({ from: a, to: b, inserted: S.marks.ins.isInSet(node.marks) !== undefined });
    return false;
  });
  for (const s of segments.reverse()) {
    if (s.inserted) tr.delete(s.from, s.to);
    else tr.addMark(s.from, s.to, S.marks.del.create(suggestionAttrs()));
  }
}

function insertSuggested(state: EditorState, from: number, to: number, text: string): Transaction {
  const tr = state.tr;
  // what the new text replaces is suggested for deletion, kept before it
  if (from < to) markDeleted(tr, from, to);
  const at = tr.mapping.map(to);
  const marks = (state.storedMarks ?? state.doc.resolve(from).marks()).filter((m) => m.type !== S.marks.del);
  tr.insert(at, S.text(text, S.marks.ins.create(suggestionAttrs()).addToSet(marks)));
  tr.setSelection(TextSelection.create(tr.doc, at + text.length));
  return tr;
}

export function suggestionPlugin(isOn: () => boolean): Plugin {
  return new Plugin({
    key: suggestKey,
    props: {
      handleTextInput(view: EditorView, from: number, to: number, text: string) {
        if (!isOn()) return false;
        view.dispatch(insertSuggested(view.state, from, to, text));
        return true;
      },
      handleKeyDown(view: EditorView, e: KeyboardEvent) {
        if (!isOn() || (e.key !== 'Backspace' && e.key !== 'Delete')) return false;
        const { state } = view;
        const sel = state.selection;
        let from = sel.from;
        let to = sel.to;
        if (sel.empty) {
          const $pos = sel.$from;
          if (e.key === 'Backspace') {
            if ($pos.parentOffset === 0) return false; // joining paragraphs stays a real edit
            from = to - 1;
          } else {
            if ($pos.parentOffset === $pos.parent.content.size) return false;
            to = from + 1;
          }
        }
        const tr = state.tr;
        markDeleted(tr, from, to);
        const caret = e.key === 'Backspace' ? tr.mapping.map(from, -1) : tr.mapping.map(to);
        tr.setSelection(TextSelection.create(tr.doc, caret));
        view.dispatch(tr);
        return true;
      },
      handlePaste(view: EditorView, e: ClipboardEvent) {
        if (!isOn()) return false;
        const text = e.clipboardData?.getData('text/plain');
        if (!text) return false;
        const { from, to } = view.state.selection;
        view.dispatch(insertSuggested(view.state, from, to, text.replace(/\s*\n\s*/g, ' ')));
        return true;
      },
    },
  });
}

export interface Suggestion {
  kind: 'insert' | 'delete';
  from: number;
  to: number;
  text: string;
  /** Who suggested it and when (M2), when known. */
  author?: string | null;
  date?: string | null;
}

/** Contiguous suggested insertions and deletions in the document, in order. */
export function listSuggestions(doc: EditorState['doc']): Suggestion[] {
  const out: Suggestion[] = [];
  doc.descendants((node, pos) => {
    if (!node.isInline) return true;
    for (const kind of ['insert', 'delete'] as const) {
      const mark = kind === 'insert' ? S.marks.ins : S.marks.del;
      const m = mark.isInSet(node.marks);
      if (!m) continue;
      const text = node.isText ? node.text! : '◆';
      const last = out[out.length - 1];
      if (last && last.kind === kind && last.to === pos) {
        last.to = pos + node.nodeSize;
        last.text += text;
      } else {
        out.push({ kind, from: pos, to: pos + node.nodeSize, text, author: m.attrs.author ?? null, date: m.attrs.date ?? null });
      }
    }
    return false;
  });
  return out;
}

/** Accept (true) or reject (false) one suggestion. */
export function decide(state: EditorState, s: Suggestion, accept: boolean): Transaction {
  const tr = state.tr;
  const keep = (s.kind === 'insert') === accept;
  if (keep) tr.removeMark(s.from, s.to, s.kind === 'insert' ? S.marks.ins : S.marks.del);
  else tr.delete(s.from, s.to);
  return tr;
}

/** Accept or reject every suggestion (from the end, so positions stay valid). */
export function decideAll(state: EditorState, accept: boolean): Transaction {
  let tr = state.tr;
  for (const s of listSuggestions(state.doc).reverse()) {
    const keep = (s.kind === 'insert') === accept;
    if (keep) tr = tr.removeMark(s.from, s.to, s.kind === 'insert' ? S.marks.ins : S.marks.del);
    else tr = tr.delete(s.from, s.to);
  }
  return tr;
}
