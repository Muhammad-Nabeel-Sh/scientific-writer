import { describe, it, expect } from 'vitest';
import { setParagraphStyle, paragraphStyleOf, attributeBlocksInLine } from '$lib/md/styles';

describe('setParagraphStyle', () => {
  it('adds, replaces and removes the paragraph style', () => {
    expect(setParagraphStyle('نص الفقرة.', 'حاشية')).toBe('نص الفقرة. {.حاشية}');
    expect(setParagraphStyle('نص الفقرة. {.متن}', 'حاشية')).toBe('نص الفقرة. {.حاشية}');
    expect(setParagraphStyle('نص الفقرة. {.متن}', null)).toBe('نص الفقرة.');
    expect(setParagraphStyle('## عنوان', 'عنوان-فصل')).toBe('## عنوان {.عنوان-فصل}');
  });

  it('keeps direct formatting', () => {
    expect(setParagraphStyle('نص {.متن style="color: #b71c1c"}', 'حاشية')).toBe('نص {.حاشية style="color: #b71c1c"}');
    expect(setParagraphStyle('نص {style="color: #b71c1c"}', null)).toBe('نص {style="color: #b71c1c"}');
  });

  it('never touches Quran braces or glosses at the end', () => {
    expect(setParagraphStyle('قال تعالى: {إن الصلاة}', 'آية')).toBe('قال تعالى: {إن الصلاة} {.آية}');
    expect(paragraphStyleOf('قال تعالى: {إن الصلاة}')).toBeNull();
  });

  it('works on multi-line paragraphs (the attribute goes at the very end)', () => {
    expect(setParagraphStyle('سطر أول\nسطر ثان', 'شرح')).toBe('سطر أول\nسطر ثان {.شرح}');
  });

  it('reads the current style', () => {
    expect(paragraphStyleOf('نص {.حاشية}')).toBe('حاشية');
    expect(paragraphStyleOf('نص')).toBeNull();
  });
});


describe('attributeBlocksInLine', () => {
  it('finds span and trailing attribute blocks only', () => {
    const line = 'فيه [مصطلح]{.مصطلح} و {إن الصلاة} آخر. {.حاشية}';
    const found = attributeBlocksInLine(line).map(([a, b]) => line.slice(a, b));
    expect(found).toEqual(['{.مصطلح}', '{.حاشية}']);
  });
  it('ignores a strict-looking block in the middle of prose', () => {
    expect(attributeBlocksInLine('نص {.x} ثم نص')).toEqual([]);
  });
});
