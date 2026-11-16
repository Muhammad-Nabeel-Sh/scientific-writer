import { describe, it, expect } from 'vitest';
import { paragraphAt, paragraphAround, lineColumn, isFocusShortcut } from '$lib/writer';

const slice = (text: string, pos: number) => {
  const r = paragraphAt(text, pos);
  return text.slice(r.from, r.to);
};

describe('paragraphAt', () => {
  const text = '# عنوان\nسطر أول\nسطر ثان\n\nفقرة ثانية {.حاشية}\n\n```\nكود\n\nمع سطر فارغ\n```\nبعد';

  it('a paragraph is the run of non-blank lines', () => {
    expect(slice(text, text.indexOf('ثان'))).toBe('سطر أول\nسطر ثان');
    expect(slice(text, text.indexOf('حاشية'))).toBe('فقرة ثانية {.حاشية}');
  });

  it('a heading is its own paragraph, also when text follows it directly', () => {
    expect(slice(text, 2)).toBe('# عنوان');
    expect(paragraphAt(text, text.indexOf('أول')).fromLine).toBe(1);
  });

  it('a fenced block is one paragraph, blank lines included', () => {
    expect(slice(text, text.indexOf('مع سطر'))).toBe('```\nكود\n\nمع سطر فارغ\n```');
  });

  it('a blank line is an empty range', () => {
    const r = paragraphAt(text, text.indexOf('\n\nفقرة') + 1);
    expect(r.from).toBe(r.to);
  });

  it('works at the very start and end', () => {
    expect(slice('نص', 0)).toBe('نص');
    expect(slice('أ\n\nب', 4)).toBe('ب');
  });
});

describe('focus shortcut', () => {
  it('is Ctrl+Alt+F only', () => {
    const k = (o: Partial<KeyboardEventInit>) => ({ code: 'KeyF', ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, ...o }) as KeyboardEvent;
    expect(isFocusShortcut(k({}))).toBe(true);
    expect(isFocusShortcut(k({ altKey: false }))).toBe(false);
    expect(isFocusShortcut(k({ shiftKey: true }))).toBe(false);
  });
});

describe('paragraphAround and lineColumn', () => {
  it('a windowed search gives the same paragraph in full-text offsets', () => {
    const text = 'مقدمة\n\n' + 'حشو. '.repeat(5000) + '\n\nالفقرة المقصودة هنا\nسطرها الثاني\n\nبعدها';
    const pos = text.indexOf('المقصودة');
    const r = paragraphAround(text, pos, 200);
    expect(text.slice(r.from, r.to)).toBe('الفقرة المقصودة هنا\nسطرها الثاني');
  });

  it('line and column are 1-based', () => {
    expect(lineColumn('أ\nبت\nث', 0)).toEqual({ line: 1, column: 1 });
    expect(lineColumn('أ\nبت\nث', 3)).toEqual({ line: 2, column: 2 });
    expect(lineColumn('أ\nبت\nث', 5)).toEqual({ line: 3, column: 1 });
  });
});

