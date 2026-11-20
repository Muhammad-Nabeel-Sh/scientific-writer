/**
 * Footnote definitions inside Markdown source (SP1): find and replace the
 * text of `[^label]: …`, including continuation lines (indented by a tab or
 * four spaces, possibly after a blank line). Used to edit a footnote in place
 * from its mark in the word processor.
 */

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The definition of `label` in `source`: its text (continuations dedented) and the range of that text. */
export function findFootnote(source: string, label: string): { text: string; from: number; to: number } | null {
  const head = new RegExp(`^\\[\\^${escapeRe(label)}\\]:[ \\t]*`, 'm').exec(source);
  if (!head) return null;
  const from = head.index + head[0].length;
  let to = source.indexOf('\n', from);
  if (to === -1) to = source.length;
  // continuation lines: indented, or blank lines followed by an indented line
  for (;;) {
    const rest = source.slice(to);
    const m = /^\n((?:[ \t]*\n)*)(?: {4}|\t)[^\n]*/.exec(rest);
    if (!m) break;
    to += m[0].length;
  }
  const raw = source.slice(from, to);
  const text = raw
    .split('\n')
    .map((l, i) => (i === 0 ? l : l.replace(/^(?: {4}|\t)/, '')))
    .join('\n');
  return { text, from, to };
}

/** `source` with the text of footnote `label` replaced (continuation lines indented), or null if it is not there. */
export function replaceFootnote(source: string, label: string, text: string): string | null {
  const f = findFootnote(source, label);
  if (!f) return null;
  const body = text
    .split('\n')
    .map((l, i) => (i === 0 || l === '' ? l : '    ' + l))
    .join('\n');
  return source.slice(0, f.from) + body + source.slice(f.to);
}

/** `source` without the definition of `label` (its lines removed), or null if it is not there. */
export function removeFootnote(source: string, label: string): string | null {
  const f = findFootnote(source, label);
  if (!f) return null;
  const lineStart = source.lastIndexOf('\n', f.from - 1) + 1;
  let end = f.to;
  if (source[end] === '\n') end++;
  else if (lineStart > 0) return source.slice(0, lineStart - 1) + source.slice(end); // last line: drop the newline before it
  return source.slice(0, lineStart) + source.slice(end);
}

/** The labels defined in `source`, in order. */
export function definedLabels(source: string): string[] {
  return [...source.matchAll(/^\[\^([^\]\n]+)\]:/gm)].map((m) => m[1]);
}

/** Is `source` nothing but footnote definitions (so it can leave the text flow)? */
export function onlyFootnotes(source: string): boolean {
  const lines = source.split('\n');
  return lines.every((l) => l.trim() === '' || /^\[\^[^\]\n]+\]:/.test(l) || /^( {4}|\t)/.test(l)) && /^\[\^/.test(source.trimStart());
}

/** The next free numeric label (`[^1]`, `[^2]` … skipping those in use). */
export function nextFootnoteLabel(used: Iterable<string>): string {
  const taken = new Set(used);
  let n = 1;
  while (taken.has(String(n))) n++;
  return String(n);
}

/** The label of a footnote mark's source (`[^label]`), or null for an inline note `^[…]`. */
export function footnoteLabel(markSource: string): string | null {
  const m = /^\[\^([^\]]+)\]$/.exec(markSource);
  return m ? m[1] : null;
}
