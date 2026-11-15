import { describe, it, expect } from 'vitest';
import { renderDocument } from '$lib/markdown';
import { findMathRanges } from '$lib/editor/math-ranges';
import { mathDiagnostics, spellingDiagnostics } from '$lib/editor/diagnostics';

describe('mathDiagnostics', () => {
  it('marks the inline and display formulas the preview warned about', () => {
    const text = 'نص $\\jaa x$ و $\\nosuch{1}$\n\n$$\n\\alsoMissing\n$$\n';
    const { warnings } = renderDocument(text);
    const diags = mathDiagnostics(text, findMathRanges(text), warnings);
    expect(diags.map((d) => text.slice(d.from, d.to))).toEqual(['$\\nosuch{1}$', '$$\n\\alsoMissing\n$$']);
    expect(diags[0].message).toContain('\\nosuch');
  });

  it('gives each repeated identical formula its own mark', () => {
    const text = '$\\bad$ and $\\bad$';
    const diags = mathDiagnostics(text, findMathRanges(text), renderDocument(text).warnings);
    expect(diags.map((d) => d.from)).toEqual([0, text.lastIndexOf('$\\bad$')]);
  });
});

describe('spellingDiagnostics', () => {
  it('uses offsets when they match and falls back to whole-word search', () => {
    const text = 'كتب الطالبب الدرس، الطالبب';
    const at = text.indexOf('الطالبب');
    expect(spellingDiagnostics(text, [{ word: 'الطالبب', suggestions: ['الطالب'], start: at, end: at + 7 }]).map((d) => d.from)).toEqual([at]);
    expect(spellingDiagnostics(text, [{ word: 'الطالبب', suggestions: [] }]).map((d) => d.from)).toEqual([at, text.lastIndexOf('الطالبب')]);
  });
});
