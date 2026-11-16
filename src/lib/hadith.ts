import { invoke } from '@tauri-apps/api/core';
import Fuse from 'fuse.js';

const DIACRITICS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g;
const REPLACE_ALIF = /[إأآٱا]/g;
const REPLACE_YAA = /[ىئ]/g;
const REPLACE_TAA = /ة/g;
const REPLACE_WAW = /ؤ/g;

/** Normalize Arabic for the JSON fallback (the SQLite index is normalized in Rust). */
function normalizeArabic(s: string): string {
  return s
    .replace(DIACRITICS, '')
    .replace(REPLACE_ALIF, 'ا')
    .replace(REPLACE_YAA, 'ي')
    .replace(REPLACE_TAA, 'ه')
    .replace(REPLACE_WAW, 'و')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface HadithChapter {
  id: number;
  bookId: number;
  arabic: string;
  english: string;
}

export interface Hadith {
  id: number;
  idInBook: number;
  chapterId: number;
  bookId: number;
  arabic: string;
  english: { narrator: string; text: string };
}

export interface HadithSearchResult {
  id: number;
  idInBook: number;
  bookKey: string;
  bookTitle: string;
  chapter: string;
  arabic: string;
  english: string;
}

export interface HadithIndexInfo {
  total: number;
  books: number;
  /** `fts` uses the bundled SQLite database; `json` is the legacy Fuse fallback. */
  mode: 'fts' | 'json';
}

interface HadithStatus {
  available: boolean;
  total: number;
  books: number;
}

let fuse: Fuse<HadithSearchResult> | null = null;
let initPromise: Promise<HadithIndexInfo> | null = null;
let info: HadithIndexInfo | null = null;
const allResults: HadithSearchResult[] = [];

/**
 * Prepare hadith search once per app session.
 *
 * Prefers `db/hadith.sqlite` (built by `scripts/build-hadith-db.py`) and only
 * falls back to loading the nine JSON books + building a Fuse index when the
 * database is missing.
 */
export async function initHadithSearch(
  onProgress?: (key: string, done: number, total: number) => void,
): Promise<HadithIndexInfo> {
  if (info) return info;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const status = await invoke<HadithStatus>('get_hadith_status');
      if (status.available && status.total > 0) {
        info = { total: status.total, books: status.books, mode: 'fts' };
        return info;
      }
    } catch {
      // No Tauri IPC or no database: use the JSON fallback below.
    }

    await loadAllHadiths(onProgress);
    info = { total: allResults.length, books: new Set(allResults.map((r) => r.bookKey)).size, mode: 'json' };
    return info;
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

async function loadAllHadiths(
  onProgress?: (key: string, done: number, total: number) => void,
): Promise<void> {
  if (fuse) return;
  const keys = await invoke<string[]>('get_hadith_books');
  let totalLoaded = 0;
  for (const key of keys) {
    const raw = await invoke<string>('read_hadith_book', { book: key });
    const data = JSON.parse(raw);
    const chapters = data.chapters as HadithChapter[];
    const chMap = new Map(chapters.map((c) => [c.id, c.arabic]));
    for (const h of data.hadiths as Hadith[]) {
      allResults.push({
        id: h.id,
        idInBook: h.idInBook,
        bookKey: key,
        bookTitle: data.metadata.arabic.title,
        chapter: chMap.get(h.chapterId) || '',
        arabic: h.arabic,
        english: h.english?.text || '',
      });
    }
    totalLoaded += data.hadiths.length;
    onProgress?.(key, totalLoaded, keys.length);
  }
  fuse = new Fuse(allResults, {
    keys: [
      { name: 'arabic', weight: 2, getFn: (item) => normalizeArabic(item.arabic) },
      { name: 'chapter', weight: 1, getFn: (item) => normalizeArabic(item.chapter) },
      { name: 'english', weight: 0.5 },
    ],
    threshold: 0.35,
    distance: 200,
    minMatchCharLength: 2,
  });
}

/**
 * Search hadiths. Returns up to `limit` results, best match first.
 * Entries are diacritic-insensitive and match word prefixes in the FTS path.
 */
export async function searchHadiths(query: string, limit = 80): Promise<HadithSearchResult[]> {
  if (!query.trim()) return [];
  if (info?.mode === 'fts') {
    return invoke<HadithSearchResult[]>('search_hadith', { query, limit });
  }
  if (!fuse) return [];
  const q = normalizeArabic(query.trim());
  return fuse.search(q).map((r) => r.item).slice(0, limit);
}

export function formatHadithInsert(r: HadithSearchResult): string {
  return `> قَالَ رَسُولُ اللَّهِ ﷺ: «${r.arabic}» [${r.bookTitle}: ${r.idInBook}]`;
}
