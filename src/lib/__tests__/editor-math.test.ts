import { describe, it, expect } from 'vitest';
import { findMathRanges, mathRangeAt, texTokens, updateMathRanges } from '$lib/editor/math-ranges';
import { mathCompletions } from '$lib/editor/math-completions';

const content = (text: string) => findMathRanges(text).map((r) => text.slice(r.contentFrom, r.contentTo));

describe('findMathRanges', () => {
  it('finds inline and display math with every delimiter', () => {
    expect(content('a $x^2$ b \\(y\\) c\n\n$$\n\\rsum\n$$\n\\[z\\]')).toEqual(['x^2', 'y', '\n\\rsum\n', 'z']);
  });

  it('skips the [rtl] marker, escaped dollars, code spans and fences', () => {
    expect(content('$$[rtl] س $$')).toEqual([' س ']);
    expect(content('price \\$5 and `$x$` code')).toEqual([]);
    expect(content('```\n$x$\n```\n$y$')).toEqual(['y']);
  });

  it('reports unclosed math (typing) up to the paragraph end', () => {
    const r = findMathRanges('a $\\ra\n\nnext');
    expect(r).toHaveLength(1);
    expect(r[0].open).toBe(true);
    expect('a $\\ra\n\nnext'.slice(r[0].contentFrom, r[0].contentTo)).toBe('\\ra');
  });

  it('mathRangeAt finds the range around the caret', () => {
    const text = 'a $\\jaa$ b';
    const ranges = findMathRanges(text);
    expect(mathRangeAt(ranges, text.indexOf('jaa'))).not.toBeNull();
    expect(mathRangeAt(ranges, 1)).toBeNull();
  });
});

describe('texTokens', () => {
  it('tokenises commands, braces, scripts and comments', () => {
    expect(texTokens('\\frac{a}_2 % c').map((t) => t.kind)).toEqual(['command', 'brace', 'brace', 'script', 'comment']);
    expect(texTokens('\\rsum')[0].name).toBe('rsum');
  });
});

describe('mathCompletions', () => {
  it('ranks registry symbols with a matching prefix first', () => {
    const names = mathCompletions('rin').map((c) => c.name);
    expect(names[0]).toBe('rint');
  });

  it('includes KaTeX catalog commands with argument placeholders', () => {
    const frac = mathCompletions('frac').find((c) => c.name === 'frac');
    expect(frac?.insert).toBe('frac{}{}');
    expect(frac?.caret).toBe('frac{'.length);
  });

  it('finds symbols by Arabic keyword', () => {
    expect(mathCompletions('تكامل').some((c) => c.name === 'rint')).toBe(true);
  });

  it('places the caret inside the first argument of registry macros', () => {
    const c = mathCompletions('rsqrt').find((x) => x.name === 'rsqrt')!;
    expect(c.insert).toBe('rsqrt{}');
    expect(c.caret).toBe('rsqrt{'.length);
  });
});

describe('updateMathRanges', () => {
  // Deterministic pseudo-random edits; the incremental result must equal a full scan.
  function rng(seed: number) {
    return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  }
  const pieces = ['$', '$$', '\\(', '\\)', '\\[', '\\]', '`', '```\n', '\n', '\n\n', 'x', 'س ', '\\jaa', '{', '}', '\\$', '[rtl]', ' ', 'abc'];

  it.each([1, 7, 42, 1234])('matches a full scan after random edits (seed %i)', (seed) => {
    const rand = rng(seed);
    let text = 'نص $a$ و $$\nb\n$$\n\n```\n$c$\n```\n\\(d\\) e $f';
    let ranges = findMathRanges(text);
    for (let step = 0; step < 3000; step++) {
      const from = Math.floor(rand() * (text.length + 1));
      const len = Math.min(text.length - from, Math.floor(rand() * 4));
      const insert = rand() < 0.7 ? pieces[Math.floor(rand() * pieces.length)] : '';
      const next = text.slice(0, from) + insert + text.slice(from + len);
      ranges = updateMathRanges(ranges, next, from, from + insert.length, insert.length - len);
      text = next;
      const full = findMathRanges(text);
      if (JSON.stringify(ranges) !== JSON.stringify(full)) {
        expect({ step, text, ranges }).toEqual({ step, text, ranges: full });
      }
    }
  });
});
