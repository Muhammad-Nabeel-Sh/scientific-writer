/**
 * Recent compositions (CL14): an undo-like gallery of specs the user saved,
 * inserted or generated in this workspace. Pure data; the dialog stores it in
 * `{workspace}/calligraphy-history.json` (calligraphy-history.ts).
 */
import { parsePreset } from './presets';
import { parseCalligraphy, serializeCalligraphy, type CalligraphySpec } from './spec';

export const HISTORY_LIMIT = 24;

export interface CalligraphyHistoryEntry {
  id: string;
  name: string;
  /** Epoch milliseconds. */
  at: number;
  spec: CalligraphySpec;
}

/** Stable identity of a composition: its canonical fence. */
export function historyKey(spec: CalligraphySpec): string {
  return serializeCalligraphy(spec);
}

/** A readable name for a history entry (caption, source, text, then a generic label). */
export function historyName(spec: CalligraphySpec): string {
  const text = spec.caption.trim() || spec.text.trim().replace(/\s+/g, ' ');
  return (text || spec.label.trim() || 'لوحة').slice(0, 60);
}

/** Add `spec` to the front, dropping an earlier identical composition and old entries. */
export function historyAdd(
  entries: CalligraphyHistoryEntry[],
  spec: CalligraphyHistoryEntry['spec'],
  name = historyName(spec),
  at = Date.now(),
): CalligraphyHistoryEntry[] {
  const key = historyKey(spec);
  const rest = entries.filter((e) => historyKey(e.spec) !== key);
  const entry: CalligraphyHistoryEntry = {
    id: `hist-${at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || historyName(spec),
    at,
    spec: { ...spec, variations: { ...spec.variations }, palette: [...spec.palette], draw: [...spec.draw], strokes: [...spec.strokes], features: [...spec.features], adjust: [...spec.adjust], letters: [...spec.letters], marks: [...spec.marks], ornaments: [...spec.ornaments] },
  };
  return [entry, ...rest].slice(0, HISTORY_LIMIT);
}

export function historyRemove(entries: CalligraphyHistoryEntry[], id: string): CalligraphyHistoryEntry[] {
  return entries.filter((e) => e.id !== id);
}

export interface ParsedHistory {
  entries: CalligraphyHistoryEntry[];
  problems: string[];
}

/** Read `calligraphy-history.json`; broken entries are skipped, never a throw. */
export function parseHistoryFile(json: string | null): ParsedHistory {
  if (!json?.trim()) return { entries: [], problems: [] };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { entries: [], problems: ['تعذّرت قراءة سجل اللوحات'] };
  }
  const list = Array.isArray(data) ? data : (data as { entries?: unknown })?.entries;
  if (!Array.isArray(list)) return { entries: [], problems: ['سجل اللوحات غير صالح'] };
  const entries: CalligraphyHistoryEntry[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const raw of list.slice(0, HISTORY_LIMIT * 2)) {
    if (!raw || typeof raw !== 'object') {
      problems.push('مدخل سجل غير صالح أُهمل');
      continue;
    }
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name : '';
    const parsed = parsePreset({ id: typeof r.id === 'string' ? r.id : 'hist-bad', nameAr: name || 'لوحة', spec: r.spec });
    if (!parsed) {
      problems.push('مدخل سجل غير صالح أُهمل');
      continue;
    }
    const key = historyKey(parsed.spec);
    if (seen.has(key)) continue;
    seen.add(key);
    const at = typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : Date.now();
    entries.push({ id: parsed.id, name: name.trim() || historyName(parsed.spec), at, spec: parsed.spec });
    if (entries.length >= HISTORY_LIMIT) break;
  }
  return { entries, problems };
}

export function serializeHistoryFile(entries: CalligraphyHistoryEntry[]): string {
  return (
    JSON.stringify(
      {
        version: 1,
        entries: entries.slice(0, HISTORY_LIMIT).map((e) => ({ id: e.id, name: e.name, at: e.at, spec: e.spec })),
      },
      null,
      2,
    ) + '\n'
  );
}

/** Parse a fence into a history entry (used by tests and the dialog). */
export function historyEntryFromFence(content: string, at = Date.now()): CalligraphyHistoryEntry | null {
  const parsed = parseCalligraphy(content);
  if (parsed.problems.length && !parsed.spec.text.trim()) return null;
  return { id: `hist-${at.toString(36)}`, name: historyName(parsed.spec), at, spec: parsed.spec };
}
