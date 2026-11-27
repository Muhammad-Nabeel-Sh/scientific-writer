import { describe, it, expect } from 'vitest';
import { HISTORY_LIMIT, historyAdd, historyName, historyRemove, parseHistoryFile, serializeHistoryFile, type CalligraphyHistoryEntry } from '$lib/calligraphy/history';
import { DEFAULT_SPEC } from '$lib/calligraphy/spec';

const spec = (over = {}) => ({ ...DEFAULT_SPEC, features: [], adjust: [], letters: [], text: 'نص', ...over });

describe('composition history (CL14)', () => {
  it('adds newest first, dedupes identical compositions and caps the list', () => {
    let history: CalligraphyHistoryEntry[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 4; i++) history = historyAdd(history, spec({ text: `نص ${i}` }), undefined, 1000 + i);
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0].name).toBe(`نص ${HISTORY_LIMIT + 3}`);
    const dupe = historyAdd(history, history[3].spec, 'dupe', 5000);
    expect(dupe.filter((e) => e.spec.text === history[3].spec.text)).toHaveLength(1);
    expect(dupe[0].name).toBe('dupe');
  });

  it('round-trips a history file and skips malformed entries', () => {
    const entries = [historyAdd([], spec({ text: 'أول', caption: 'تسمية' }), 'أول', 10)[0]];
    const json = serializeHistoryFile(entries);
    const parsed = parseHistoryFile(json);
    expect(parsed.problems).toEqual([]);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].spec.caption).toBe('تسمية');
    expect(parsed.entries[0].name).toBe('أول');
    expect(parseHistoryFile('{ broken').problems).toHaveLength(1);
    const dirty = JSON.stringify({ version: 1, entries: [{ id: 'hist-bad', name: 'x', spec: { color: 'red' } }, { id: 'hist-ok', name: 'ok', spec: spec() }] });
    const clean = parseHistoryFile(dirty);
    expect(clean.entries).toHaveLength(1);
    expect(clean.problems).toHaveLength(1);
  });

  it('names and removes entries', () => {
    expect(historyName(spec({ text: 'بسم الله', caption: '' }))).toBe('بسم الله');
    expect(historyName(spec({ text: '', caption: 'لوحة' }))).toBe('لوحة');
    const e = historyAdd([], spec(), 'x', 1)[0];
    expect(historyRemove([e], e.id)).toEqual([]);
  });
});
