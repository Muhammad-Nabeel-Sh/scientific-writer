import { describe, it, expect } from 'vitest';
import { runChecks, parseGlossary, serializeGlossary, proseMask } from '$lib/review/checks';
import { verses, normalizeArabic } from '$lib/quran';

const kinds = (text: string, opts = {}) => runChecks(text, opts).map((i) => i.kind);

describe('consistency checks (ED5)', () => {
  it('unresolved references and citations', () => {
    const issues = runChecks('انظر [ref:eq:غير-موجود] و[@nobody2020].');
    expect(issues.map((i) => i.kind)).toEqual(['reference', 'citation']);
    const text = 'انظر [ref:eq:غير-موجود] و[@nobody2020].';
    expect(text.slice(issues[1].from!, issues[1].to!)).toBe('@nobody2020');
  });

  it('duplicate labels and equations never referred to', () => {
    const text = '$$\nx\n$$ {#eq:a}\n\n$$\ny\n$$ {#eq:a}\n\n$$\nz\n$$ {#eq:b}\n\nكما في [ref:eq:b].';
    const k = kinds(text);
    expect(k).toContain('duplicate-label');
    expect(k.filter((x) => x === 'unreferenced-equation')).toHaveLength(2); // both "a"; "b" is referred to
  });

  it('terminology variants with Arabic prefixes, not inside math or code', () => {
    const glossary = [{ preferred: 'الدالة', variants: ['التابع'] }];
    const text = 'التابع مستمر، وبالتابع نعرف. $التابع$ و`التابع`';
    const issues = runChecks(text, { glossary }).filter((i) => i.kind === 'terminology');
    expect(issues).toHaveLength(2);
    expect(text.slice(issues[1].from!, issues[1].to!)).toBe('التابع');
    expect(issues[0].fix).toBe('الدالة');
  });

  it('mixed digit styles: the minority is flagged, math is ignored', () => {
    const issues = runChecks('في عام ١٤٤٥ و١٤٤٦ ثم 2024 مع $x_2$').filter((i) => i.kind === 'digits');
    expect(issues).toHaveLength(1);
    expect(kinds('أرقام ١٢ فقط و$x_2$')).not.toContain('digits');
  });

  it('a Quran quotation that differs from the Tanzil text, but not an exact one', () => {
    const opts = { verses, normalize: normalizeArabic };
    const exact = runChecks('قال تعالى: ﴿إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَّوْقُوتًا﴾', opts);
    expect(exact.filter((i) => i.kind === 'quran')).toEqual([]);
    const wrong = runChecks('قال تعالى: {إن الصلاة كانت على المسلمين كتابا موقوتا}', opts).filter((i) => i.kind === 'quran');
    expect(wrong).toHaveLength(1);
    expect(wrong[0].message).toContain('النساء');
    // the fix is the quoted part of the verse as in the Tanzil text (with diacritics), not the whole verse
    expect(normalizeArabic(wrong[0].fix!)).toBe('ان الصلاه كانت علي المومنين كتابا موقوتا');
  });

  it('ordinary braces and attribute blocks are not taken for Quran', () => {
    const opts = { verses, normalize: normalizeArabic };
    expect(kinds('نص {.حاشية}', opts)).toEqual([]);
    expect(kinds('مثال {أ، ب، ج} عادي', opts)).toEqual([]);
  });

  it('the prose mask keeps offsets', () => {
    const t = 'أ $x$ ب `c` د';
    expect(proseMask(t).length).toBe(t.length);
  });
});

describe('glossary file', () => {
  it('round-trips and drops bad entries', () => {
    const terms = [{ preferred: 'الدالة', variants: ['التابع', ' '] }];
    expect(parseGlossary(serializeGlossary(terms))).toEqual([{ preferred: 'الدالة', variants: ['التابع'] }]);
    expect(parseGlossary('{"terms":[{"preferred":1}]}')).toEqual([]);
    expect(parseGlossary('oops')).toEqual([]);
  });
});
