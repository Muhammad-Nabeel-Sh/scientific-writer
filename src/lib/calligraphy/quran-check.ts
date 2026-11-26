/**
 * Quran text in calligraphy blocks (CL6). A block whose `source` names verses
 * (`quran الفاتحة:1` or `quran البقرة:255-256`) is checked against the
 * Tanzil text, like Quran quotations (wysiwyg/sacred.ts): the drawing may be
 * decorative, but its letters must be the verses' letters. Diacritics may be
 * left out (many compositions are drawn without them); letters may not change.
 * The Quran data is loaded on first use.
 */

export type CalligraphyQuranCheck = 'ok' | 'differs' | 'unknown';

export interface QuranSource {
  sname: string;
  from: number;
  to: number;
}

const SOURCE_RE = /^quran\s+(.+?)\s*:\s*(\d+)(?:\s*-\s*(\d+))?$/u;
const DIACRITICS = /[ً-ٰٟـۖ-ۜ۞-ۭ]/g;

/** `quran <surah name>:<ayah>[-<ayah>]`, or null when the source is not a Quran reference. */
export function parseQuranSource(source: string): QuranSource | null {
  const m = SOURCE_RE.exec(source.trim());
  if (!m) return null;
  const from = Number(m[2]);
  const to = m[3] ? Number(m[3]) : from;
  if (!(from >= 1 && to >= from && to - from < 50)) return null;
  return { sname: m[1].trim(), from, to };
}

export function quranSource(sname: string, from: number, to = from): string {
  return `quran ${sname}:${from}${to !== from ? `-${to}` : ''}`;
}

/** Letters only: diacritics, tatweel and Quranic marks out, spaces normalised. */
export function lettersOf(s: string): string {
  return s.replace(DIACRITICS, '').replace(/[ٱ]/g, 'ا').replace(/\s+/g, ' ').trim();
}

/** Remove diacritics and Quranic marks but keep the letters' written forms (for drawing). */
export function withoutDiacritics(s: string): string {
  return s.replace(DIACRITICS, '').replace(/\s+/g, ' ').trim();
}

/** The verses' Tanzil text joined by spaces, or null when the reference is unknown. */
export async function quranText(src: QuranSource): Promise<string | null> {
  const { verses, getVersesInRange } = await import('$lib/quran');
  const first = verses.find((v) => v.sname === src.sname);
  if (!first) return null;
  const vv = getVersesInRange(first.surah, src.from, src.to);
  if (vv.length !== src.to - src.from + 1) return null;
  return vv.map((v) => v.text).join(' ');
}

/** Null when the block names no Quran source. */
export async function checkCalligraphyQuran(spec: { source: string; text: string }): Promise<CalligraphyQuranCheck | null> {
  const src = parseQuranSource(spec.source);
  if (!src) return spec.source.trim().startsWith('quran') ? 'unknown' : null;
  const expected = await quranText(src);
  if (expected === null) return 'unknown';
  return lettersOf(spec.text) === lettersOf(expected) ? 'ok' : 'differs';
}

/** A readable source label for the preview: `الفاتحة: 1-2`, `hadith …`, or the raw source. */
export function sourceLabel(source: string): string {
  const q = parseQuranSource(source);
  if (q) return `${q.sname}: ${q.from}${q.to !== q.from ? `-${q.to}` : ''}`;
  const h = /^hadith\s+(.+)$/u.exec(source.trim());
  if (h) return h[1].trim();
  const b = /^bib\s+(.+)$/u.exec(source.trim());
  if (b) return b[1].trim();
  return source.trim();
}

/**
 * Check a composition against its declared source. Quran verses are compared
 * letter by letter; a hadith is checked by searching the bundled hadith data
 * for the composition's text. Poetry/bibliography sources are metadata only.
 */
export async function checkCalligraphySource(
  spec: { source: string; text: string },
  context: { bibKeys?: string[] } = {},
): Promise<CalligraphyQuranCheck | null> {
  const source = spec.source.trim();
  if (parseQuranSource(source) || source.startsWith('quran')) return checkCalligraphyQuran(spec);
  if (source.startsWith('poem')) {
    const quote = source.replace(/^poem\s*/u, '').trim();
    if (!quote) return 'unknown';
    return lettersOf(spec.text).includes(lettersOf(quote)) ? 'ok' : 'differs';
  }
  if (source.startsWith('bib')) {
    const key = source.replace(/^bib\s*/u, '').trim();
    if (!key || !context.bibKeys?.length) return 'unknown';
    return context.bibKeys.includes(key) ? 'ok' : 'differs';
  }
  if (!source.startsWith('hadith')) return null;
  if (!spec.text.trim()) return 'unknown';
  try {
    const hadith = await import('$lib/hadith');
    await hadith.initHadithSearch();
    const hits = await hadith.searchHadiths(spec.text, 20);
    if (!hits.length) return 'differs';
    const want = lettersOf(spec.text);
    return hits.some((h) => lettersOf(h.arabic).includes(want)) ? 'ok' : 'differs';
  } catch {
    return 'unknown';
  }
}
