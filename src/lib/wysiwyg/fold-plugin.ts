/**
 * Collapsible sections (UE8): a heading folds everything under it, up to the
 * next heading of the same or a higher level (Notion toggles, RemNote
 * outline folding). Only decorations: the note's text never changes.
 * Folded headings are remembered per note by (level, text, occurrence), so
 * they survive edits elsewhere and reopening the note.
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { t } from '$lib/i18n';
import { wpSchema as S } from './schema';

export interface FoldState {
  /** Positions of the folded top-level headings. */
  folded: number[];
  decorations: DecorationSet;
}

export const foldKey = new PluginKey<FoldState>('fold');

/** A heading's identity that survives edits elsewhere: level, text, and which occurrence of that pair. */
export type FoldId = string;

export function headingIds(doc: PMNode): Map<number, FoldId> {
  const seen = new Map<string, number>();
  const out = new Map<number, FoldId>();
  doc.forEach((n, pos) => {
    if (n.type !== S.nodes.heading) return;
    const base = `${n.attrs.level}|${n.textContent}`;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    out.set(pos, `${base}|${k}`);
  });
  return out;
}

/** The top-level blocks a folded heading at `pos` hides: [from, to) positions. */
export function foldRange(doc: PMNode, pos: number): [number, number] | null {
  const heading = doc.nodeAt(pos);
  if (!heading || heading.type !== S.nodes.heading) return null;
  const from = pos + heading.nodeSize;
  let to = from;
  let stop = false;
  doc.forEach((n, p) => {
    if (stop || p < from) return;
    // the next heading of the same or a higher level ends the section
    if (n.type === S.nodes.heading && n.attrs.level <= heading.attrs.level) stop = true;
    else to = p + n.nodeSize;
  });
  return to > from ? [from, to] : null;
}

function build(doc: PMNode, folded: number[]): DecorationSet {
  const decos: Decoration[] = [];
  const set = new Set(folded);
  doc.forEach((n, pos) => {
    if (n.type !== S.nodes.heading) return;
    const isFolded = set.has(pos);
    // the toggle, at the heading's start
    decos.push(
      Decoration.widget(pos + 1, (view) => toggle(view, pos, isFolded), {
        side: -1,
        key: `fold-${isFolded ? 1 : 0}`,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
    );
    if (!isFolded) return;
    decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'wp-folded-head' }));
    const r = foldRange(doc, pos);
    if (!r) return;
    doc.forEach((child, p) => {
      if (p >= r[0] && p < r[1]) decos.push(Decoration.node(p, p + child.nodeSize, { class: 'wp-folded' }));
    });
  });
  return DecorationSet.create(doc, decos);
}

function toggle(view: import('prosemirror-view').EditorView, pos: number, folded: boolean): HTMLElement {
  const b = document.createElement('span');
  b.className = 'wp-fold' + (folded ? ' wp-fold-closed' : '');
  b.contentEditable = 'false';
  b.textContent = folded ? '◂' : '▾';
  b.title = t(folded ? 'wp.unfold' : 'wp.fold');
  b.addEventListener('mousedown', (e) => {
    e.preventDefault();
    // the widget's position may have moved: find its heading from the DOM
    const at = view.posAtDOM(b, 0);
    const $p = view.state.doc.resolve(Math.min(at, view.state.doc.content.size));
    const headPos = $p.depth >= 1 ? $p.before(1) : pos;
    view.dispatch(view.state.tr.setMeta(foldKey, { toggle: headPos }));
  });
  return b;
}

export function foldPlugin(onChange?: (ids: FoldId[]) => void, initial: () => FoldId[] = () => []): Plugin<FoldState> {
  const report = (state: EditorState) => {
    const ids = headingIds(state.doc);
    onChange?.(foldKey.getState(state)!.folded.map((p) => ids.get(p)).filter((x): x is FoldId => !!x));
  };
  return new Plugin<FoldState>({
    key: foldKey,
    state: {
      init(_c, state) {
        const want = new Set(initial());
        const folded: number[] = [];
        if (want.size) for (const [pos, id] of headingIds(state.doc)) if (want.has(id)) folded.push(pos);
        return { folded, decorations: build(state.doc, folded) };
      },
      apply(tr: Transaction, value, _old, state) {
        const meta = tr.getMeta(foldKey) as { toggle?: number; set?: number[] } | undefined;
        let folded = value.folded;
        if (tr.docChanged) {
          // keep only headings that are still headings where they were mapped to
          folded = folded
            .map((p) => tr.mapping.mapResult(p, 1))
            .filter((r) => !r.deleted)
            .map((r) => r.pos)
            .filter((p) => state.doc.nodeAt(p)?.type === S.nodes.heading);
        }
        if (meta?.toggle !== undefined) {
          folded = folded.includes(meta.toggle) ? folded.filter((p) => p !== meta.toggle) : [...folded, meta.toggle];
        }
        if (meta?.set) folded = meta.set;
        if (!tr.docChanged && folded === value.folded) return value;
        return { folded, decorations: build(state.doc, folded) };
      },
    },
    props: {
      decorations: (state) => foldKey.getState(state)!.decorations,
    },
    view() {
      return {
        update(view, prev) {
          if (foldKey.getState(prev)!.folded !== foldKey.getState(view.state)!.folded) report(view.state);
        },
      };
    },
  });
}

/** Fold or unfold the section of the caret's heading (or the heading above the caret). */
export function toggleFoldAtCaret(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const $f = state.selection.$from;
  if ($f.depth < 1) return false;
  const index = $f.index(0);
  for (let i = index; i >= 0; i--) {
    const n = state.doc.child(i);
    if (n.type === S.nodes.heading) {
      let pos = 0;
      for (let k = 0; k < i; k++) pos += state.doc.child(k).nodeSize;
      dispatch?.(state.tr.setMeta(foldKey, { toggle: pos }));
      return true;
    }
  }
  return false;
}
