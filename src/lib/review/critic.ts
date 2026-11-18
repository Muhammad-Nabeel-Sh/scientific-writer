/**
 * Suggested changes as CriticMarkup (Phase 8.2, ED4):
 *
 *   {++inserted++}   {--deleted--}   {~~old~>new~~}
 *
 * The preview shows them marked (md/critic.ts); exports show the text as it
 * is until a suggestion is accepted (deletions kept, insertions dropped), so
 * unreviewed changes never reach a publication.
 */
import { findMathRanges } from '$lib/editor/math-ranges';

export type CriticKind = 'insert' | 'delete' | 'substitute';

export interface CriticMark {
  kind: CriticKind;
  from: number;
  to: number;
  /** Text removed by the suggestion ('' for insertions). */
  deleted: string;
  /** Text added by the suggestion ('' for deletions). */
  inserted: string;
}

export const CRITIC_RE = /\{\+\+([\s\S]*?)\+\+\}|\{--([\s\S]*?)--\}|\{~~([\s\S]*?)~>([\s\S]*?)~~\}/g;

/** Suggestions in `text`, in order (ignoring formulas and code spans). */
export function findCriticMarks(text: string): CriticMark[] {
  const protectedRanges: [number, number][] = findMathRanges(text).map((r) => [r.from, r.to]);
  for (const m of text.matchAll(/`[^`\n]*`/g)) protectedRanges.push([m.index!, m.index! + m[0].length]);
  const out: CriticMark[] = [];
  for (const m of text.matchAll(CRITIC_RE)) {
    const from = m.index!;
    const to = from + m[0].length;
    if (protectedRanges.some(([a, b]) => from >= a && from < b)) continue;
    if (m[1] !== undefined) out.push({ kind: 'insert', from, to, deleted: '', inserted: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'delete', from, to, deleted: m[2], inserted: '' });
    else out.push({ kind: 'substitute', from, to, deleted: m[3], inserted: m[4] });
  }
  return out;
}

export function acceptMark(text: string, m: CriticMark): string {
  return text.slice(0, m.from) + m.inserted + text.slice(m.to);
}

export function rejectMark(text: string, m: CriticMark): string {
  return text.slice(0, m.from) + m.deleted + text.slice(m.to);
}

function all(text: string, pick: (m: CriticMark) => string): string {
  let out = text;
  for (const m of findCriticMarks(text).reverse()) out = out.slice(0, m.from) + pick(m) + out.slice(m.to);
  return out;
}

export const acceptAll = (text: string) => all(text, (m) => m.inserted);
export const rejectAll = (text: string) => all(text, (m) => m.deleted);
