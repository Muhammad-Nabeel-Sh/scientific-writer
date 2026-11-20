import { describe, it, expect } from 'vitest';
import { findFootnote, replaceFootnote, footnoteLabel, removeFootnote, definedLabels, onlyFootnotes, nextFootnoteLabel } from '$lib/wysiwyg/footnotes';

describe('footnote definitions (SP1)', () => {
  const src = '[^a]: حاشية أولى.\n[^ب]: حاشية ثانية\n    تكملتها في سطر آخر.\n\n[^c]: ثالثة';

  it('finds a one-line definition', () => {
    expect(findFootnote(src, 'a')?.text).toBe('حاشية أولى.');
  });

  it('finds continuation lines and dedents them', () => {
    expect(findFootnote(src, 'ب')?.text).toBe('حاشية ثانية\nتكملتها في سطر آخر.');
  });

  it('replaces only that definition', () => {
    const next = replaceFootnote(src, 'ب', 'نص جديد\nوسطر ثان');
    expect(next).toBe('[^a]: حاشية أولى.\n[^ب]: نص جديد\n    وسطر ثان\n\n[^c]: ثالثة');
    expect(findFootnote(next!, 'c')?.text).toBe('ثالثة');
  });

  it('treats labels literally', () => {
    expect(findFootnote('[^a.b]: x', 'a.b')?.text).toBe('x');
    expect(findFootnote('[^axb]: x', 'a.b')).toBeNull();
  });

  it('removes one definition with its continuation lines', () => {
    expect(removeFootnote(src, 'ب')).toBe('[^a]: حاشية أولى.\n\n[^c]: ثالثة');
    expect(removeFootnote(src, 'c')).toBe('[^a]: حاشية أولى.\n[^ب]: حاشية ثانية\n    تكملتها في سطر آخر.\n');
    expect(removeFootnote('[^a]: وحدها', 'a')).toBe('');
    expect(removeFootnote(src, 'zz')).toBeNull();
  });

  it('lists labels, tells pure definition blocks, and finds the next free label', () => {
    expect(definedLabels(src)).toEqual(['a', 'ب', 'c']);
    expect(onlyFootnotes(src)).toBe(true);
    expect(onlyFootnotes('[^a]: x\n[link]: https://e.org')).toBe(false);
    expect(nextFootnoteLabel(['1', '2', 'a', '4'])).toBe('3');
    expect(nextFootnoteLabel([])).toBe('1');
  });

  it('reads the label of a mark', () => {
    expect(footnoteLabel('[^f101]')).toBe('f101');
    expect(footnoteLabel('^[حاشية مضمنة]')).toBeNull();
  });
});
