import { describe, it, expect } from 'vitest';
import { renderDocument } from '$lib/markdown';
import { buildEquationSnippet } from '$lib/math';
import { parseDocument } from '$lib/publishing/document';

describe('inline right-to-left math ($[rtl] … $)', () => {
  it('renders as RTL MathML and strips the marker', () => {
    const html = renderDocument('نص $[rtl] س + ص$ و $x$').html;
    expect(html.match(/sw-math-rtl/g)?.length).toBe(1);
    expect(html).not.toContain('[rtl]');
    expect(html).toContain('<math dir="rtl"');
  });

  it('\\( [rtl] … \\) works too', () => {
    expect(renderDocument('نص \\([rtl]س^2\\) فقط').html).toContain('sw-math-rtl');
  });

  it('the equation dialog inserts $[rtl]…$ for inline RTL', () => {
    expect(buildEquationSnippet({ tex: 'س', display: false, dir: 'rtl' })).toBe('$[rtl]س$');
    expect(buildEquationSnippet({ tex: 'x', display: false, dir: 'ltr' })).toBe('$x$');
  });

  it('exports carry the direction and never the marker', () => {
    const model = parseDocument('نص $[rtl]س$ هنا');
    const json = JSON.stringify(model.blocks);
    expect(json).toContain('"dir":"rtl"');
    expect(json).not.toContain('[rtl]');
  });
});
