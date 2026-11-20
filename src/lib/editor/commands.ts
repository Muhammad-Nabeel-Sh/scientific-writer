/**
 * Editor commands shared by the toolbar and the keyboard bindings
 * (keybindings store). Each takes the EditorApi; dialogs open through the
 * `activeDialog` store.
 */
import { get } from 'svelte/store';
import { activeDialog, activeNoteId, keybindings } from '$lib/stores';
import { noteSaver } from '$lib/note-saver';
import { extractTableAt } from '$lib/table-utils';
import type { EditorApi } from './cm';

export function insertHeading(api: EditorApi, level: number): void {
  api.insertAtLineStart('#'.repeat(level) + ' ');
}

export function insertLink(api: EditorApi): void {
  const { from, to } = api.getSelection();
  if (from !== to) {
    const text = api.getValue().slice(from, to);
    api.replaceRange(from, to, `[${text}](url)`);
  } else {
    api.insertAtCursor('[نص الرابط](url)');
  }
}

/** Ctrl+T / table button: edit the table under the caret, else open the new-table dialog. */
export function openTable(api: EditorApi): void {
  const ctx = extractTableAt(api.getValue(), api.getSelection().from);
  activeDialog.set(ctx ? { id: 'table-editor', table: ctx.table, start: ctx.start, end: ctx.end } : { id: 'table' });
}

export function insertFootnote(api: EditorApi): void {
  const matches = api.getValue().match(/\[\^(\d+)\]:/g);
  const n = matches ? matches.length + 1 : 1;
  api.insertAtCursor(`[^${n}]تمت الإضافة\n\n[^${n}]: `);
}

export function insertEnvironmentBlock(api: EditorApi, type: string): void {
  const opening = `\n::: ${type}\n`;
  api.insertAtCursor(opening + '\n:::\n', opening.length);
}

export function insertPoetry(api: EditorApi): void {
  const text = '\n```poetry\n|| \n|| \n```';
  api.insertAtCursor(text, '\n```poetry\n|| '.length);
}

export function saveNow(api: EditorApi): void {
  const id = get(activeNoteId);
  if (id) noteSaver.schedule(id, api.getValue());
  void noteSaver.flush();
}

/** "ctrl+shift+k" for a key event, as stored in the keybindings store. */
export function comboOf(e: KeyboardEvent): string | null {
  if (e.key === ' ') return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.shiftKey) parts.push('shift');
  if (e.altKey) parts.push('alt');
  // an Arabic (or any non-Latin) layout gives e.key = "ل" for the B key: use the physical key (UE12)
  const physical = /^Key([A-Z])$/.exec(e.code ?? '')?.[1] ?? /^Digit([0-9])$/.exec(e.code ?? '')?.[1];
  const key = e.key.length === 1 && e.key.charCodeAt(0) > 127 && physical ? physical : e.key;
  parts.push(key.toLowerCase());
  return parts.join('+');
}

/** The keybindings-store command for a key event (user-configurable keys). */
export function bindingCommand(e: KeyboardEvent): string | undefined {
  const combo = comboOf(e);
  return combo ? get(keybindings).find((b) => b.keys === combo)?.command : undefined;
}

/** Run a keybinding command; returns true when the key was handled. */
export function runBinding(e: KeyboardEvent, api: EditorApi): boolean {
  const cmd = bindingCommand(e);
  switch (cmd) {
    case 'undo': api.undo(); return true;
    case 'redo': api.redo(); return true;
    case 'save': saveNow(api); return true;
    case 'bold': api.wrapSelection('**', 'نص'); return true;
    case 'italic': api.wrapSelection('*', 'نص'); return true;
    case 'insertTable': openTable(api); return true;
    case 'insertLink': insertLink(api); return true;
    case 'blockquote': api.insertAtLineStart('> '); return true;
    case 'quickOpen':
      window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'p' }));
      return true;
    case 'closeTab':
      window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'w' }));
      return true;
  }
  // Ctrl+1 … Ctrl+6: headings
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code.startsWith('Digit')) {
    const level = parseInt(e.code.slice(-1));
    if (level >= 1 && level <= 6) {
      insertHeading(api, level);
      return true;
    }
  }
  return false;
}
