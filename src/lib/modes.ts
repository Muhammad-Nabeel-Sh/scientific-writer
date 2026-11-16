/**
 * Intent-driven modes (Phase 8, F1): Writer, Editor, Publisher.
 *
 * A mode is a surface over the same note, not a different document: the
 * text, undo history and open dialogs are untouched by a switch. The mode is
 * remembered per note (localStorage), so each open tab comes back in the mode
 * it was left in.
 */
import { derived, get, writable } from 'svelte/store';
import { activeNoteId } from './stores';

export type AppMode = 'writer' | 'editor' | 'publisher';

export const MODES: readonly AppMode[] = ['writer', 'editor', 'publisher'];

const STORAGE_KEY = 'sw_note_modes';

function load(): Record<string, AppMode> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const out: Record<string, AppMode> = {};
    for (const [k, v] of Object.entries(raw)) if (MODES.includes(v as AppMode)) out[k] = v as AppMode;
    return out;
  } catch {
    return {};
  }
}

const modeByNote = writable<Record<string, AppMode>>(typeof localStorage === 'undefined' ? {} : load());

/** Mode used when no note is open, and for notes never switched. */
const fallback = writable<AppMode>('writer');

export const appMode = derived([modeByNote, activeNoteId, fallback], ([$by, $id, $fallback]) =>
  $id ? $by[$id] ?? 'writer' : $fallback,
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
    if (mode === 'writer') delete next[id];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: the mode still applies for this session */
    }
    return next;
  });
}

/**
 * Source position of the block the user last clicked in the rendered
 * document (Editor mode): the target of "apply paragraph style".
 */
export const previewFocus = writable<number | null>(null);

/** Ctrl+Alt+1/2/3 → mode (null for other keys). */
export function modeForShortcut(e: KeyboardEvent): AppMode | null {
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return null;
  const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : NaN;
  return MODES[n - 1] ?? null;
}
