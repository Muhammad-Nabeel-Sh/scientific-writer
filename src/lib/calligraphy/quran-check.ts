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
