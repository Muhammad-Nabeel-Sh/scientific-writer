/**
 * A menu opened by typing a trigger (UE2, UE4): “/” inserts anything, “@”
 * cites a reference, “[[” links a note. The trigger counts only at the start
 * of a block or after a space (“و/أو”, “name@mail” stay text); the text typed
 * after it filters the list. Arrows, Enter/Tab and Esc work while the caret
 * stays in the text; choosing an item first removes the trigger and query.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { PopupList, type PopupItem } from './popup-list';

export interface TriggerState {
  /** Position of the trigger's first character. */
  from: number;
  query: string;
}

export interface TriggerMenuSpec {
  key: PluginKey<TriggerState | null>;
  /** "/", "@" or "[[". */
  trigger: string;
  className: string;
  emptyText: string;
  /** Items for the typed query (already filtered). */
  items(query: string): PopupItem[];
  /** Called with an item's id after it ran (recently-used lists). */
  chosen?(id: string): void;
  /** Longest query before the menu gives up. */
  maxQuery?: number;
}

/** The menu's state after a transaction: it follows the query, and closes when the caret leaves it. */
function nextState(spec: TriggerMenuSpec, state: EditorState, from: number): TriggerState | null {
  const sel = state.selection;
  if (!sel.empty || sel.head < from + spec.trigger.length) return null;
  if (state.doc.resolve(from).parent !== sel.$head.parent) return null;
  const text = state.doc.textBetween(from, sel.head, '\n', '\n');
  if (!text.startsWith(spec.trigger) || text.includes('\n') || text.length > (spec.maxQuery ?? 32) + spec.trigger.length) return null;
  return { from, query: text.slice(spec.trigger.length) };
}

export function triggerMenuPlugin(spec: TriggerMenuSpec): Plugin<TriggerState | null> {
  let list: PopupList | null = null;
  const { key, trigger } = spec;
  const last = trigger[trigger.length - 1];
  const close = (view: EditorView) => view.dispatch(view.state.tr.setMeta(key, { close: true }));

  return new Plugin<TriggerState | null>({
    key,
    state: {
      init: () => null,
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(key) as { open?: number; close?: boolean } | undefined;
        if (meta?.close) return null;
        if (meta?.open !== undefined) return { from: meta.open, query: '' };
        if (!prev) return null;
        return nextState(spec, state, tr.mapping.map(prev.from));
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== last || from !== to) return false;
        const $from = view.state.doc.resolve(from);
        if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
        // the rest of a multi-character trigger must be just before the caret
        const head = trigger.slice(0, -1);
        const start = from - head.length;
        if (start < $from.start() || view.state.doc.textBetween(start, from, '\n', '\n') !== head) return false;
        const before = start > $from.start() ? view.state.doc.textBetween(start - 1, start, '\n', '\n') : '';
        if (before && !/\s/.test(before)) return false; // inside a word: stays text
        view.dispatch(view.state.tr.insertText(last, from, to).setMeta(key, { open: start }));
        return true;
      },
      handleKeyDown(view, e) {
        const st = key.getState(view.state);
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
    view() {
      list = new PopupList(spec.className, spec.emptyText);
      list.el.hidden = true;
      return {
        update(v) {
          const st = key.getState(v.state);
          if (!st || !list) {
            if (list) list.el.hidden = true;
            return;
          }
          const found = spec.items(st.query);
          // nothing matches and the user typed on (a space): it was just text
          if (!found.length && /\s$/.test(st.query)) {
            queueMicrotask(() => close(v));
            return;
          }
          list.setItems(
            found.map((item) => ({
              ...item,
              run: () => {
                const now = key.getState(v.state);
                if (now) v.dispatch(v.state.tr.delete(now.from, v.state.selection.head).setMeta(key, { close: true }));
                spec.chosen?.(item.id);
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

/** Open a trigger menu at the caret, inserting its trigger (the “+” of the block handle). */
export function openTriggerMenu(view: EditorView, key: PluginKey<TriggerState | null>, trigger: string): void {
  const { from } = view.state.selection;
  view.dispatch(view.state.tr.insertText(trigger, from).setMeta(key, { open: from }));
}
