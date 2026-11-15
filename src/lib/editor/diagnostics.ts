/**
 * Editor diagnostics from the preview's render warnings and the spell checker.
 * Pure functions (tested); CodeEditor.svelte applies them with applyDiagnostics.
 */
import type { RenderWarning } from '$lib/md/env';
import type { EditorDiagnostic } from './cm';
import type { MathRange } from './math-ranges';

function lineStartOffsets(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1);
  return out;
}

/**
 * Math warnings → ranges in the source. A display formula is located by its
 * opening line; any formula (inline ones carry no line) by its TeX, matching
 * occurrences in order so repeated identical formulas each get one mark.
 */
export function mathDiagnostics(text: string, ranges: MathRange[], warnings: RenderWarning[]): EditorDiagnostic[] {
  const lines = lineStartOffsets(text);
  const used = new Set<MathRange>();
  const out: EditorDiagnostic[] = [];
  const norm = (s: string) => s.trim();
  for (const w of warnings) {
    if (w.kind !== 'math') continue;
    let target: MathRange | undefined;
    if (w.display && w.line != null && w.line < lines.length) {
      const start = lines[w.line];
      const end = w.line + 1 < lines.length ? lines[w.line + 1] : text.length;
      target = ranges.find((r) => r.display && r.from >= start && r.from < end);
    }
    if (!target && w.tex != null) {
      const tex = norm(w.tex);
      target = ranges.find((r) => !used.has(r) && norm(text.slice(r.contentFrom, r.contentTo)) === tex);
    }
    if (!target) continue;
    used.add(target);
    const message =
      w.code === 'undefined-macro' && w.macro
        ? `الرمز \\${w.macro} غير معرَّف — أضفه من محرر الرموز المخصصة`
        : w.message;
    out.push({ from: target.from, to: target.to, severity: 'warning', message, source: 'math' });
  }
  return out;
}

export interface SpellingError {
  word: string;
  suggestions: string[];
  /** UTF-16 offsets in the checked text (Phase 5, L1). */
  start?: number;
  end?: number;
}

/** Spelling errors → info diagnostics; errors without offsets are located by word boundaries. */
export function spellingDiagnostics(text: string, errors: SpellingError[]): EditorDiagnostic[] {
  const out: EditorDiagnostic[] = [];
  const message = (e: SpellingError) =>
    e.suggestions.length ? `إملاء: «${e.word}» — اقتراحات: ${e.suggestions.slice(0, 5).join('، ')}` : `إملاء: «${e.word}»`;
  for (const e of errors) {
    if (e.start != null && e.end != null && text.slice(e.start, e.end) === e.word) {
      out.push({ from: e.start, to: e.end, severity: 'info', message: message(e), source: 'spelling' });
      continue;
    }
    const re = new RegExp(`(?<![\\p{L}\\p{M}])${e.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'gu');
    for (const m of text.matchAll(re)) {
      out.push({ from: m.index!, to: m.index! + e.word.length, severity: 'info', message: message(e), source: 'spelling' });
    }
  }
  return out;
}
