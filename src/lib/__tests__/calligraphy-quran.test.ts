import { describe, it, expect } from 'vitest';
import { checkCalligraphyQuran, lettersOf, parseQuranSource, quranSource } from '$lib/calligraphy/quran-check';

describe('Quran text in calligraphy blocks (CL6)', () => {
  it('reads Quran sources', () => {
    expect(parseQuranSource('quran الفاتحة:1')).toEqual({ sname: 'الفاتحة', from: 1, to: 1 });
    expect(parseQuranSource('quran البقرة : 255-256')).toEqual({ sname: 'البقرة', from: 255, to: 256 });
    expect(parseQuranSource('quran الفاتحة:3-1')).toBeNull();
    expect(parseQuranSource('hadith البخاري:1')).toBeNull();
    expect(quranSource('الفاتحة', 1, 3)).toBe('quran الفاتحة:1-3');
  });

  it('diacritics and tatweel may be left out; letters may not change', async () => {
    expect(lettersOf('الرَّحْمَـٰنِ')).toBe('الرحمن');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:1', text: 'بسم الله الرحمن الرحيم' })).toBe('ok');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:1', text: 'بِسْمِ اللَّهِ الرَّحْمَـٰنِ الرَّحِيمِ' })).toBe('ok');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:1-2', text: 'بسم الله الرحمن الرحيم الحمد لله رب العالمين' })).toBe('ok');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:1', text: 'بسم الله الرحمن الرحيمم' })).toBe('differs');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:2', text: 'بسم الله الرحمن الرحيم' })).toBe('differs');
  });

  it('unknown references are reported; blocks without a source are not checked', async () => {
    expect(await checkCalligraphyQuran({ source: 'quran لا-سورة:1', text: 'نص' })).toBe('unknown');
    expect(await checkCalligraphyQuran({ source: 'quran الفاتحة:99', text: 'نص' })).toBe('unknown');
    expect(await checkCalligraphyQuran({ source: 'quran خطأ', text: 'نص' })).toBe('unknown');
    expect(await checkCalligraphyQuran({ source: '', text: 'نص' })).toBeNull();
  });
});
