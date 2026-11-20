/**
 * The slash menu (UE2): typing “/” at the start of a block or after a space
 * opens a list of everything that can be inserted; the text typed after the
 * slash filters it (Arabic or English keywords, fuzzy). Arrows, Enter/Tab
 * and Esc work while the caret stays in the text; choosing an item first
 * removes the “/query” it was found with.
 */
import { PluginKey, type Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import Fuse from 'fuse.js';
import { t } from '$lib/i18n';
import type { PopupItem } from './popup-list';
import { triggerMenuPlugin, openTriggerMenu, type TriggerState } from './trigger-menu';

export interface SlashItem extends PopupItem {
  /** Extra words to find it by (English and Arabic synonyms). */
  keywords: string;
}

type SlashState = TriggerState;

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

export function slashMenuPlugin(items: () => SlashItem[]): Plugin<SlashState | null> {
  return triggerMenuPlugin({
    key: slashKey,
    trigger: '/',
    className: 'wp-slash-menu',
    emptyText: t('slash.empty'),
    items: (query) => filterSlashItems(items(), query),
    chosen: remember,
  });
}

/** Open the slash menu at the caret (the “+” of the block handle). */
export function openSlashMenu(view: EditorView): void {
  openTriggerMenu(view, slashKey, '/');
}
