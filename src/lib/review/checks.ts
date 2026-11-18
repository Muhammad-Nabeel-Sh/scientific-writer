/**
 * Consistency checks (Phase 8.2, ED5). Pure: give it the note's text and
 * what it needs (bibliography, glossary, Quran verses); get a list of issues
 * with source ranges the Editor can jump to.
 *
 *   - unresolved cross-references and citations
 *   - duplicate labels
 *   - labelled equations never referred to
 *   - terminology variants (user glossary: الدالة / التابع)
 *   - mixed digit styles in the prose (12 and ١٢)
 *   - Quran quotations that differ from the Tanzil text
 */
import { analyzeMarkdown } from '$lib/markdown';
import type { BibEntry } from '$lib/bibliography';
import { findMathRanges } from '$lib/editor/math-ranges';

export type CheckKind = 'reference' | 'citation' | 'duplicate-label' | 'unreferenced-equation' | 'terminology' | 'digits' | 'quran';

export interface CheckIssue {
  kind: CheckKind;
  message: string;
  from?: number;
  to?: number;
  /** A replacement the user can apply with one click. */
  fix?: string;
}

export interface GlossaryEntry {
  preferred: string;
  variants: string[];
}

export interface QuranVerse {
  surah: number;
  ayah: number;
  text: string;
  sname: string;
}

export interface CheckOptions {
  bibEntries?: BibEntry[];
  glossary?: GlossaryEntry[];
  /** Tanzil verses (src/lib/quran.json); the Quran check is skipped without them. */
  verses?: QuranVerse[];
  normalize?: (s: string) => string;
}

/** Same-length copy with formulas, code and link targets blanked: prose only. */
export function proseMask(text: string): string {
  let out = text;
  const blank = (a: number, b: number) => (out = out.slice(0, a) + ' '.repeat(b - a) + out.slice(b));
  for (const r of findMathRanges(text)) blank(r.from, r.to);
  for (const m of text.matchAll(/^(```|~~~)[^]*?^\1/gm)) blank(m.index!, m.index! + m[0].length);
  for (const m of text.matchAll(/`[^`\n]*`/g)) blank(m.index!, m.index! + m[0].length);
  for (const m of text.matchAll(/\]\([^)\n]*\)|\{#[^}\n]*\}|\{\.[^}\n]*\}|\[(?:ref|@)[^\]\n]*\]/g)) blank(m.index!, m.index! + m[0].length);
  return out;
}

function lineOffsets(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1);
  return out;
}

/* ── references, citations, labels ── */

function referenceIssues(text: string, opts: CheckOptions): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const a = analyzeMarkdown(text, { bibEntries: opts.bibEntries ?? [] });
  const lines = lineOffsets(text);
  for (const w of a.warnings) {
    if (w.kind === 'ref') {
      const ref = /\[ref:[^\]]+\]/.exec(w.message)?.[0];
      const at = ref ? text.indexOf(ref, w.line != null ? lines[w.line] : 0) : -1;
      issues.push({ kind: 'reference', message: w.message, ...(at >= 0 ? { from: at, to: at + ref!.length } : {}) });
    }
  }
  for (const key of a.citations.missing) {
    const at = text.indexOf(`@${key}`);
    issues.push({ kind: 'citation', message: `مرجع غير موجود في قائمة المراجع: ${key}`, ...(at >= 0 ? { from: at, to: at + key.length + 1 } : {}) });
  }
  // duplicate labels (equations and numbered blocks share no namespace with each other)
  const seen = new Map<string, number>();
  for (const e of a.equations) if (e.label) seen.set(`eq:${e.label}`, (seen.get(`eq:${e.label}`) ?? 0) + 1);
  for (const b of a.blocks) if (b.label) seen.set(`${b.type}:${b.label}`, (seen.get(`${b.type}:${b.label}`) ?? 0) + 1);
  for (const [label, count] of seen) {
    if (count < 2) continue;
    const name = label.replace(/^[^:]+:/, '');
    const at = text.indexOf(`{#${label.startsWith('eq:') ? label : name}}`);
    issues.push({ kind: 'duplicate-label', message: `الوسم «${name}» مستعمل ${count} مرات`, ...(at >= 0 ? { from: at, to: at + name.length + 3 } : {}) });
  }
  // labelled equations never referred to
  for (const e of a.equations) {
    if (!e.label) continue;
    if (text.includes(`[ref:eq:${e.label}]`)) continue;
    const tag = `{#eq:${e.label}}`;
    const at = text.indexOf(tag);
    issues.push({ kind: 'unreferenced-equation', message: `المعادلة «${e.label}» لم يُشَر إليها في النص`, ...(at >= 0 ? { from: at, to: at + tag.length } : {}) });
  }
  return issues;
}

/* ── terminology ── */

/** Attached particles: a conjunction (و، ف) then a preposition (ب، ل، ك): وبالتابع. */
const ARABIC_PREFIX = '(?:[وف]?[بلك]?)';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function terminologyIssues(text: string, prose: string, glossary: GlossaryEntry[]): CheckIssue[] {
  const issues: CheckIssue[] = [];
  for (const g of glossary) {
    for (const variant of g.variants) {
      if (!variant.trim() || variant === g.preferred) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{M}])${ARABIC_PREFIX}(${escapeRe(variant)})(?![\\p{L}\\p{M}])`, 'gu');
      for (const m of prose.matchAll(re)) {
        const from = m.index! + m[0].length - m[1].length;
        issues.push({
          kind: 'terminology',
          message: `«${variant}» — المصطلح المعتمد: «${g.preferred}»`,
          from,
          to: from + variant.length,
          fix: g.preferred,
        });
      }
    }
  }
  return issues;
}

/* ── digits ── */

function digitIssues(prose: string): CheckIssue[] {
  const western = [...prose.matchAll(/[0-9]+/g)];
  const eastern = [...prose.matchAll(/[٠-٩]+/g)];
  if (!western.length || !eastern.length) return [];
  const minority = western.length <= eastern.length ? western : eastern;
  const style = minority === western ? 'غربية (0-9)' : 'مشرقية (٠-٩)';
  return minority.slice(0, 50).map((m) => ({
    kind: 'digits' as const,
    message: `أرقام ${style} في نص أغلب أرقامه بالنمط الآخر`,
    from: m.index!,
    to: m.index! + m[0].length,
  }));
}

/* ── Quran quotations ── */

/**
 * The span of `verse` that the quotation corresponds to: a window of the
 * quote's word count, sliding over the verse's words, best word overlap
 * wins. Returned with the verse's own spelling and diacritics, so a partial
 * quotation is corrected to the same part of the verse, not the whole verse.
 */
export function matchingVerseSpan(verse: string, quoteWords: string[], normalize: (s: string) => string): string {
  // pause marks (ۚ ۖ …) normalize to nothing: they travel with the word before them
  const tokens = verse.split(' ').filter(Boolean);
  const words: { text: string; n: string }[] = [];
  for (const t of tokens) {
    const n = normalize(t);
    if (n) words.push({ text: t, n });
    else if (words.length) words[words.length - 1].text += ` ${t}`;
  }
  const size = Math.min(quoteWords.length, words.length);
  const want = new Set(quoteWords);
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i + size <= words.length; i++) {
    // a word in the same place as in the quotation counts more than one merely present
    let score = 0;
    for (let k = i; k < i + size; k++) score += words[k].n === quoteWords[k - i] ? 1 : want.has(words[k].n) ? 0.5 : 0;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return words
    .slice(best, best + size)
    .map((w) => w.text)
    .join(' ')
    .replace(/\s*[ۖ-ۜ]+$/u, ''); // no pause mark at the very end of the span
}

const QURAN_SPAN = /﴿([^﴾\n]{6,})﴾|\{([^{}\n]{6,})\}/g;

function quranIssues(prose: string, verses: QuranVerse[], normalize: (s: string) => string): CheckIssue[] {
  const issues: CheckIssue[] = [];
  let index: { v: QuranVerse; n: string; words: Set<string> }[] | null = null;
  for (const m of prose.matchAll(QURAN_SPAN)) {
    const quote = m[1] ?? m[2];
    if (/^[.\s]/.test(quote) || /=/.test(quote)) continue; // attribute blocks, not quotations
    const nq = normalize(quote.replace(/[﴿﴾()«»]/g, ' ').replace(/\s*\(\s*[٠-٩0-9]+\s*\)\s*/g, ' '));
    const qWords = nq.split(' ').filter((w) => w.length > 1);
    if (qWords.length < 3) continue;
    index ??= verses.map((v) => {
      const n = normalize(v.text);
      return { v, n, words: new Set(n.split(' ')) };
    });
    if (index.some((x) => x.n.includes(nq))) continue; // exact quotation
    let best: (typeof index)[number] | null = null;
    let bestScore = 0;
    for (const x of index) {
      let hit = 0;
      for (const w of qWords) if (x.words.has(w)) hit++;
      const score = hit / qWords.length;
      if (score > bestScore) {
        bestScore = score;
        best = x;
      }
    }
    if (!best || bestScore < 0.6) continue; // probably not a Quran quotation
    const from = m.index! + m[0].indexOf(quote);
    issues.push({
      kind: 'quran',
      message: `نص الآية يختلف عن المصحف (${best.v.sname}: ${best.v.ayah})`,
      from,
      to: from + quote.length,
      fix: matchingVerseSpan(best.v.text, qWords, normalize),
    });
  }
  return issues;
}

/** Run every check. Issues are in document order (those without a place last). */
export function runChecks(text: string, opts: CheckOptions = {}): CheckIssue[] {
  const prose = proseMask(text);
  const issues = [
    ...referenceIssues(text, opts),
    ...terminologyIssues(text, prose, opts.glossary ?? []),
    ...digitIssues(prose),
    ...(opts.verses && opts.normalize ? quranIssues(prose, opts.verses, opts.normalize) : []),
  ];
  return issues.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity));
}

/** Parse glossary.json; bad entries are dropped. */
export function parseGlossary(json: string | null): GlossaryEntry[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json);
    const list = Array.isArray(raw?.terms) ? raw.terms : [];
    return list
      .filter((g: Partial<GlossaryEntry>) => typeof g?.preferred === 'string' && Array.isArray(g.variants))
      .map((g: GlossaryEntry) => ({ preferred: g.preferred.trim(), variants: g.variants.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()) }))
      .filter((g: GlossaryEntry) => g.preferred && g.variants.length);
  } catch {
    return [];
  }
}

export function serializeGlossary(terms: GlossaryEntry[]): string {
  return JSON.stringify({ version: 1, terms }, null, 2) + '\n';
}
