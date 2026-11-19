/**
 * The slash menu (UE2): typing “/” at the start of a block or after a space
 * opens a list of everything that can be inserted; the text typed after the
 * slash filters it (Arabic or English keywords, fuzzy). Arrows, Enter/Tab
 * and Esc work while the caret stays in the text; choosing an item first
 * removes the “/query” it was found with.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import Fuse from 'fuse.js';
import { t } from '$lib/i18n';
import { PopupList, type PopupItem } from './popup-list';

export interface SlashItem extends PopupItem {
  /** Extra words to find it by (English and Arabic synonyms). */
  keywords: string;
}

interface SlashState {
  /** Position of the “/”. */
  from: number;
  query: string;
}

export const slashKey = new PluginKey<SlashState | null>('slash');

const RECENT_KEY = 'sw_slash_recent';

function recent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function remember(id: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 5)));
  } catch {
    /* storage unavailable */
  }
}

/** Items matching `query`; with no query, recently used items first. */
export function filterSlashItems(items: SlashItem[], query: string): SlashItem[] {
  const q = query.trim();
  if (!q) {
    const r = recent();
    const used = r.map((id) => items.find((i) => i.id === id)).filter((i): i is SlashItem => !!i);
    return [...used.map((i) => ({ ...i, group: t('slash.recent') })), ...items.filter((i) => !r.includes(i.id))];
  }
  const fuse = new Fuse(items, {
    keys: [
      { name: 'label', weight: 2 },
      { name: 'keywords', weight: 1 },
    ],
    threshold: 0.38,
    ignoreLocation: true,
    // near-equal matches keep the menu's own order (عنو → heading 1 before heading 3)
    sortFn: (a, b) => (Math.abs(a.score - b.score) < 0.05 ? a.idx - b.idx : a.score - b.score),
  });
  return fuse.search(q).map((r) => ({ ...r.item, group: undefined }));
}

/** The menu's state after a transaction: follows the typed query, closes when the caret leaves it. */
function nextState(prev: SlashState | null, state: EditorState, mapped: number): SlashState | null {
  if (!prev) return null;
  const sel = state.selection;
  if (!sel.empty || sel.head <= mapped) return null;
  const $slash = state.doc.resolve(mapped);
  if ($slash.parent !== sel.$head.parent) return null;
  const text = state.doc.textBetween(mapped, sel.head, '\n', '\n');
  if (!text.startsWith('/') || text.includes('\n') || text.length > 32) return null;
  return { from: mapped, query: text.slice(1) };
}

export function slashMenuPlugin(items: () => SlashItem[]): Plugin<SlashState | null> {
  let list: PopupList | null = null;

  const close = (view: EditorView) => view.dispatch(view.state.tr.setMeta(slashKey, { close: true }));

  return new Plugin<SlashState | null>({
    key: slashKey,
    state: {
      init: () => null,
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(slashKey) as { open?: number; close?: boolean } | undefined;
        if (meta?.close) return null;
        if (meta?.open !== undefined) return { from: meta.open, query: '' };
        if (!prev) return null;
        return nextState(prev, state, tr.mapping.map(prev.from));
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== '/' || from !== to) return false;
        const $from = view.state.doc.resolve(from);
        if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
        const before = from > $from.start() ? view.state.doc.textBetween(from - 1, from, '\n', '\n') : '';
        if (before && !/\s/.test(before)) return false; // a slash inside a word (و/أو, 1/2) stays text
        view.dispatch(view.state.tr.insertText('/', from, to).setMeta(slashKey, { open: from }));
        return true;
      },
      handleKeyDown(view, e) {
        const st = slashKey.getState(view.state);
        if (!st || !list) return false;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          list.move(e.key === 'ArrowDown' ? 1 : -1);
          return true;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          if (list.count) {
            list.choose();
            return true;
          }
          close(view);
          return false;
        }
        if (e.key === 'Escape') {
          close(view);
          return true;
        }
        return false;
      },
    },
    view(view) {
      list = new PopupList('wp-slash-menu', t('slash.empty'));
      list.el.hidden = true;
      return {
        update(v) {
          const st = slashKey.getState(v.state);
          if (!st || !list) {
            if (list) list.el.hidden = true;
            return;
          }
          const found = filterSlashItems(items(), st.query);
          // nothing matches and the user typed on (a space): it was just a slash
          if (!found.length && /\s$/.test(st.query)) {
            queueMicrotask(() => close(v));
            return;
          }
          list.setItems(
            found.map((item) => ({
              ...item,
              run: () => {
                const now = slashKey.getState(v.state);
                if (now) {
                  const tr = v.state.tr.delete(now.from, v.state.selection.head).setMeta(slashKey, { close: true });
                  v.dispatch(tr);
                }
                remember(item.id);
                item.run();
              },
            })),
          );
          list.el.hidden = false;
          const c = v.coordsAtPos(st.from);
          list.place(new DOMRect(c.left, c.top, Math.max(1, c.right - c.left), c.bottom - c.top));
        },
        destroy() {
          list?.destroy();
          list = null;
        },
      };
    },
  });
}

/** Open the slash menu at the caret (the “+” of the block handle). */
export function openSlashMenu(view: EditorView): void {
  const { from } = view.state.selection;
  view.dispatch(view.state.tr.insertText('/', from).setMeta(slashKey, { open: from }));
}
