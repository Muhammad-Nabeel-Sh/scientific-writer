// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { activeNoteId } from '$lib/stores';
import { appMode, setMode, modeForShortcut } from '$lib/modes';

const key = (code: string, opts: Partial<KeyboardEventInit> = {}) =>
  new KeyboardEvent('keydown', { code, ctrlKey: true, altKey: true, ...opts });

describe('modes (F1)', () => {
  beforeEach(() => {
    activeNoteId.set(null);
  });

  it('notes start in Writer mode and remember their own mode', () => {
    activeNoteId.set('a');
    expect(get(appMode)).toBe('writer');
    setMode('publisher');
    expect(get(appMode)).toBe('publisher');
    activeNoteId.set('b');
    expect(get(appMode)).toBe('writer');
    setMode('editor');
    activeNoteId.set('a');
    expect(get(appMode)).toBe('publisher');
    activeNoteId.set('b');
    expect(get(appMode)).toBe('editor');
  });

  it('persists per note and forgets notes put back in Writer', () => {
    activeNoteId.set('c');
    setMode('editor');
    expect(JSON.parse(localStorage.getItem('sw_note_modes')!).c).toBe('editor');
    setMode('writer');
    expect(JSON.parse(localStorage.getItem('sw_note_modes')!).c).toBeUndefined();
  });

  it('works with no note open', () => {
    setMode('publisher');
    expect(get(appMode)).toBe('publisher');
    setMode('writer');
  });

  it('Ctrl+Alt+1/2/3 select the modes; other combinations do not', () => {
    expect(modeForShortcut(key('Digit1'))).toBe('writer');
    expect(modeForShortcut(key('Digit2'))).toBe('editor');
    expect(modeForShortcut(key('Digit3'))).toBe('publisher');
    expect(modeForShortcut(key('Digit4'))).toBeNull();
    expect(modeForShortcut(key('Digit1', { altKey: false }))).toBeNull(); // Ctrl+1 is "heading 1"
    expect(modeForShortcut(key('Digit2', { shiftKey: true }))).toBeNull();
  });
});
