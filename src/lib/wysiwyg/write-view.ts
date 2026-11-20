/**
 * The Write view's aids (UE10), as editor plugins:
 *  - focus mode: every block but the caret's is dimmed, and the caret's line
 *    is kept in the middle of the window (typewriter scrolling)
 *  - spelling: words the spell check found are underlined in the text
 * Both are decorations only; the note never changes.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

/* ── focus mode ── */

export const focusKey = new PluginKey<boolean>('focus-mode');

function currentBlock(state: EditorState): Decoration[] {
  const $f = state.selection.$from;
  if ($f.depth < 1) return [];
  const pos = $f.before(1);
  return [Decoration.node(pos, pos + $f.node(1).nodeSize, { class: 'wp-current' })];
}

export function focusModePlugin(): Plugin<boolean> {
  return new Plugin<boolean>({
    key: focusKey,
    state: {
      init: () => false,
      apply: (tr, on) => (tr.getMeta(focusKey) as boolean | undefined) ?? on,
    },
    props: {
      attributes: (state): Record<string, string> => (focusKey.getState(state) ? { class: 'wp-focus' } : {}),
      decorations: (state) => (focusKey.getState(state) ? DecorationSet.create(state.doc, currentBlock(state)) : null),
    },
    view() {
      return {
        update(view, prev) {
          if (!focusKey.getState(view.state) || !view.hasFocus()) return;
          if (prev.selection.eq(view.state.selection) && prev.doc.eq(view.state.doc)) return;
          typewriter(view);
        },
      };
    },
  });
}

/** Keep the caret's line in the middle of the scrolling area. */
function typewriter(view: EditorView) {
  const scroller = view.dom.closest('.wp-scroller') as HTMLElement | null;
  if (!scroller) return;
  requestAnimationFrame(() => {
    const c = view.coordsAtPos(view.state.selection.head);
    const r = scroller.getBoundingClientRect();
    const delta = (c.top + c.bottom) / 2 - (r.top + r.height / 2);
    if (Math.abs(delta) > 4) scroller.scrollBy({ top: delta });
  });
}

/* ── spelling ── */

export const spellKey = new PluginKey<DecorationSet>('spelling');

/** Underlines for every occurrence of `words` (whole words, Arabic marks included). */
export function spellingDecorations(doc: PMNode, words: string[]): DecorationSet {
  if (!words.length) return DecorationSet.empty;
  const escaped = [...new Set(words)].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'gu');
  const decos: Decoration[] = [];
  doc.descendants((n, pos) => {
    if (n.type.spec.code) return false;
    if (!n.isText) return true;
    for (const m of n.text!.matchAll(re)) {
      decos.push(Decoration.inline(pos + m.index!, pos + m.index! + m[0].length, { class: 'wp-misspelled' }));
    }
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export function spellingPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: spellKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const words = tr.getMeta(spellKey) as string[] | undefined;
        if (words) return spellingDecorations(tr.doc, words);
        return set.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations: (state) => spellKey.getState(state),
    },
  });
}
