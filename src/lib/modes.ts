/**
 * Views over one note (Phase 8, VW1): Write, Review, Publish, and Source.
 * Write and Review are the word processor (Review adds suggestion mode and
 * the review panel); Publish is the page view; Source is the Markdown in
 * CodeMirror with the preview (the old Writer mode).
 *
 * A mode is a surface over the same note, not a different document: the
 * text, undo history and open dialogs are untouched by a switch. The mode is
 * remembered per note (localStorage), so each open tab comes back in the mode
 * it was left in.
 */
import { derived, get, writable } from 'svelte/store';
import { activeNoteId } from './stores';

export type AppMode = 'write' | 'review' | 'publish' | 'source';

export const MODES: readonly AppMode[] = ['write', 'review', 'publish', 'source'];

/** Views that show the word processor. */
export function usesWordProcessor(mode: AppMode): boolean {
  return mode === 'write' || mode === 'review';
}

/** Modes saved before the views (F1): writer → source, editor → write, publisher → publish. */
const OLD: Record<string, AppMode> = { writer: 'source', editor: 'write', publisher: 'publish' };

const STORAGE_KEY = 'sw_note_modes';

function load(): Record<string, AppMode> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const out: Record<string, AppMode> = {};
    for (const [k, v] of Object.entries(raw)) {
      const m = (OLD[v as string] ?? v) as AppMode;
      if (MODES.includes(m)) out[k] = m;
    }
    return out;
  } catch {
    return {};
  }
}

const modeByNote = writable<Record<string, AppMode>>(typeof localStorage === 'undefined' ? {} : load());

/** Mode used when no note is open, and for notes never switched. */
const fallback = writable<AppMode>('write');

export const appMode = derived([modeByNote, activeNoteId, fallback], ([$by, $id, $fallback]) =>
  $id ? $by[$id] ?? 'write' : $fallback,
);

/** Switch the active note (or the empty workspace) to `mode`. */
export function setMode(mode: AppMode): void {
  const id = get(activeNoteId);
  if (!id) {
    fallback.set(mode);
    return;
  }
  modeByNote.update((m) => {
    const next = { ...m, [id]: mode };
    if (mode === 'write') delete next[id];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: the mode still applies for this session */
    }
    return next;
  });
}

/** Bumped after every preview render. */
export const previewRendered = writable(0);

/** Ctrl+Alt+1/2/3 → Write / Review / Publish, Ctrl+Alt+0 → Source (null for other keys). */
export function modeForShortcut(e: KeyboardEvent): AppMode | null {
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return null;
  const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : NaN;
  if (n === 0) return 'source';
  return (['write', 'review', 'publish'] as const)[n - 1] ?? null;
}
