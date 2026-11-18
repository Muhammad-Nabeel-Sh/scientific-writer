import { describe, it, expect } from 'vitest';
import { findFootnote, replaceFootnote, footnoteLabel } from '$lib/wysiwyg/footnotes';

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

  it('reads the label of a mark', () => {
    expect(footnoteLabel('[^f101]')).toBe('f101');
    expect(footnoteLabel('^[حاشية مضمنة]')).toBeNull();
  });
});
