/**
 * Writer mode (Phase 8.1): focus writing, the caret's paragraph, and the
 * editor ⇄ preview link.
 *
 * - `focusWriting`: side panels hidden, all but the current paragraph dimmed,
 *   typewriter scrolling (WR1). Remembered across sessions.
 * - `caretPos`: the caret's source offset, published by the editor (WR2, WR3).
 * - `editorTopPos`: source offset at the top of the editor's viewport; the
 *   preview follows it (WR3).
 */
import { writable } from 'svelte/store';

const FOCUS_KEY = 'sw_focus_writing';

function initialFocus(): boolean {
  try {
    return localStorage.getItem(FOCUS_KEY) === '1';
  } catch {
    return false;
  }
}

export const focusWriting = writable<boolean>(typeof localStorage === 'undefined' ? false : initialFocus());
focusWriting.subscribe((on) => {
  try {
    localStorage.setItem(FOCUS_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
});

export const caretPos = writable<number>(0);
export const editorTopPos = writable<number | null>(null);

/** Ctrl+Alt+F toggles focus writing. */
export function isFocusShortcut(e: KeyboardEvent): boolean {
  return (e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && e.code === 'KeyF';
}

/* ── the paragraph around a position ── */

export interface LineRange {
  /** First and last line (0-based, inclusive). */
  fromLine: number;
  toLine: number;
  /** Character offsets of the paragraph (without its final line break). */
  from: number;
  to: number;
}

const isBlank = (l: string) => l.trim() === '';
const isHeading = (l: string) => /^\s{0,3}#{1,6}\s/.test(l);
const isFence = (l: string) => /^\s{0,3}(`{3,}|~{3,})/.test(l);

/**
 * paragraphAt on a window of the text around `pos` (cheap on long notes:
 * the caret moves often). Offsets are in the full text.
 */
export function paragraphAround(text: string, pos: number, span = 20000): { from: number; to: number } {
  const start = Math.max(0, text.lastIndexOf('\n', Math.max(0, pos - span)) + 1);
  const endNl = text.indexOf('\n', Math.min(text.length, pos + span));
  const end = endNl === -1 ? text.length : endNl;
  const r = paragraphAt(text.slice(start, end), pos - start);
  return { from: r.from + start, to: r.to + start };
}

/** 1-based line and column of `pos`. */
export function lineColumn(text: string, pos: number): { line: number; column: number } {
  let line = 1;
  let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) {
    line++;
    last = i;
  }
  return { line, column: pos - last };
}

/**
 * The paragraph holding `pos`: the run of non-blank lines around it. A
 * heading is a paragraph of its own; a fenced code block is one paragraph.
 * On a blank line, the empty range of that line.
 */
export function paragraphAt(text: string, pos: number): LineRange {
  const lines = text.split('\n');
  const starts: number[] = [];
  let acc = 0;
  for (const l of lines) {
    starts.push(acc);
    acc += l.length + 1;
  }
  let line = 0;
  while (line + 1 < lines.length && starts[line + 1] <= pos) line++;
  const end = (l: number) => starts[l] + lines[l].length;
  if (isBlank(lines[line])) return { fromLine: line, toLine: line, from: starts[line], to: end(line) };
  if (isHeading(lines[line])) return { fromLine: line, toLine: line, from: starts[line], to: end(line) };

  // inside a fenced block? find the fence pair around the line
  let open = -1;
  for (let i = 0; i <= line; i++) {
    if (isFence(lines[i])) open = open === -1 ? i : -1;
  }
  if (open !== -1 || isFence(lines[line])) {
    const start = open !== -1 ? open : line;
    let close = start + 1;
    while (close < lines.length && !isFence(lines[close])) close++;
    const last = Math.min(close, lines.length - 1);
    return { fromLine: start, toLine: last, from: starts[start], to: end(last) };
  }

  let a = line;
  while (a > 0 && !isBlank(lines[a - 1]) && !isHeading(lines[a - 1])) a--;
  let b = line;
  while (b + 1 < lines.length && !isBlank(lines[b + 1]) && !isHeading(lines[b + 1])) b++;
  return { fromLine: a, toLine: b, from: starts[a], to: end(b) };
}
