// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { activeNoteId } from '$lib/stores';
import { appMode, setMode, modeForShortcut, usesWordProcessor } from '$lib/modes';

const key = (code: string, opts: Partial<KeyboardEventInit> = {}) =>
  new KeyboardEvent('keydown', { code, ctrlKey: true, altKey: true, ...opts });

describe('views (VW1)', () => {
  beforeEach(() => {
    activeNoteId.set(null);
  });

  it('notes start in Write and remember their own view', () => {
    activeNoteId.set('a');
    expect(get(appMode)).toBe('write');
    setMode('publish');
    expect(get(appMode)).toBe('publish');
    activeNoteId.set('b');
    expect(get(appMode)).toBe('write');
    setMode('source');
    activeNoteId.set('a');
    expect(get(appMode)).toBe('publish');
    activeNoteId.set('b');
    expect(get(appMode)).toBe('source');
  });

  it('persists per note and forgets notes put back in Write', () => {
    activeNoteId.set('c');
    setMode('review');
    expect(JSON.parse(localStorage.getItem('sw_note_modes')!).c).toBe('review');
    setMode('write');
    expect(JSON.parse(localStorage.getItem('sw_note_modes')!).c).toBeUndefined();
  });

  it('works with no note open', () => {
    setMode('publish');
    expect(get(appMode)).toBe('publish');
    setMode('write');
  });

  it('Write and Review are the word processor', () => {
    expect(['write', 'review', 'publish', 'source'].map((m) => usesWordProcessor(m as never))).toEqual([true, true, false, false]);
  });

  it('Ctrl+Alt+1/2/3 select Write / Review / Publish, Ctrl+Alt+0 Source; other combinations do not', () => {
    expect(modeForShortcut(key('Digit1'))).toBe('write');
    expect(modeForShortcut(key('Digit2'))).toBe('review');
    expect(modeForShortcut(key('Digit3'))).toBe('publish');
    expect(modeForShortcut(key('Digit0'))).toBe('source');
    expect(modeForShortcut(key('Digit4'))).toBeNull();
    expect(modeForShortcut(key('Digit1', { altKey: false }))).toBeNull(); // Ctrl+1 is "heading 1"
    expect(modeForShortcut(key('Digit2', { shiftKey: true }))).toBeNull();
  });
});
