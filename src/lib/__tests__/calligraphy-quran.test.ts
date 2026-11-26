import { describe, it, expect } from 'vitest';
import { checkCalligraphyQuran, checkCalligraphySource, lettersOf, parseQuranSource, quranSource, sourceLabel, withoutDiacritics } from '$lib/calligraphy/quran-check';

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

  it('recognizes hadith/poetry source labels and strips diacritics for drawing', async () => {
    expect(sourceLabel('quran الفاتحة:1-3')).toBe('الفاتحة: 1-3');
    expect(sourceLabel('hadith البخاري:1')).toBe('البخاري:1');
    expect(sourceLabel('poem المتنبي')).toBe('poem المتنبي');
    expect(withoutDiacritics('بِسْمِ اللَّهِ')).toBe('بسم الله');
    expect(await checkCalligraphySource({ source: 'quran الفاتحة:1', text: 'بسم الله الرحمن الرحيم' })).toBe('ok');
    expect(await checkCalligraphySource({ source: '', text: 'نص' })).toBeNull();
    expect(await checkCalligraphySource({ source: 'poem', text: 'نص' })).toBe('unknown');
    expect(await checkCalligraphySource({ source: 'poem إذا الشعب يوما', text: 'إذا الشعبُ يومًا أرادَ الحياةَ' })).toBe('ok');
    expect(await checkCalligraphySource({ source: 'poem كلام آخر', text: 'إذا الشعبُ يومًا أرادَ الحياةَ' })).toBe('differs');
    expect(await checkCalligraphySource({ source: 'bib smith2020', text: 'نص' }, { bibKeys: ['smith2020'] })).toBe('ok');
    expect(await checkCalligraphySource({ source: 'bib smith2020', text: 'نص' }, { bibKeys: ['other'] })).toBe('differs');
    expect(await checkCalligraphySource({ source: 'bib smith2020', text: 'نص' })).toBe('unknown');
  });
});
