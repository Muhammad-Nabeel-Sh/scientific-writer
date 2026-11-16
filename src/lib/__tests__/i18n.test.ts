import { describe, expect, it } from 'vitest';
import { t, messages, locale, direction } from '$lib/i18n';

describe('i18n catalogue', () => {
  it('looks up nested Arabic UI strings', () => {
    expect(t('toolbar.bold')).toBe('عريض');
    expect(t('outline.empty')).toBe('لا توجد عناوين');
    expect(t('hadith.noResults')).toBe('لا توجد نتائج');
  });

  it('interpolates named placeholders', () => {
    expect(t('hadith.number', { n: 42 })).toBe('رقم 42');
    expect(t('hadith.attribution', { n: 40943, books: 9 })).toBe('40943 حديث من 9 كتب');
    expect(t('newProject.error', { error: 'x' })).toContain('x');
  });

  it('leaves unknown placeholders and keys visible', () => {
    expect(t('hadith.number', {})).toBe('رقم {n}');
    expect(t('does.not.exist' as never)).toBe('does.not.exist');
  });

  it('exposes the locale and direction', () => {
    expect(locale).toBe('ar');
    expect(direction).toBe('rtl');
    expect(messages.ar.toolbar.undo).toBe('تراجع');
  });
});
