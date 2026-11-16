import { describe, expect, it } from 'vitest';
import { renderDocument, analyzeOutline } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';

const ARABIC_DOC = [
  '---',
  'number-sections: ar',
  '---',
  '',
  '# مقدمة',
  '',
  '## تمهيد',
  '',
  '### تعريف',
  '',
  '## نطاق البحث',
  '',
  '# الخاتمة',
].join('\n');

describe('Arabic ordinal section numbering', () => {
  it('prefixes headings and resets deeper counters', () => {
    const { html } = renderDocument(ARABIC_DOC);
    expect(html).toContain('الفصل الأول: مقدمة');
    expect(html).toContain('المبحث الأول: تمهيد');
    expect(html).toContain('المطلب الأول: تعريف');
    expect(html).toContain('المبحث الثاني: نطاق البحث');
    expect(html).toContain('الفصل الثاني: الخاتمة');
  });

  it('feeds the outline with the numbered heading text', () => {
    const headings = analyzeOutline(ARABIC_DOC);
    expect(headings.map((h) => h.text)).toEqual([
      'الفصل الأول: مقدمة',
      'المبحث الأول: تمهيد',
      'المطلب الأول: تعريف',
      'المبحث الثاني: نطاق البحث',
      'الفصل الثاني: الخاتمة',
    ]);
  });

  it('can be enabled from render options without front matter', () => {
    const { html } = renderDocument('# مقدمة\n\n## تمهيد', { sectionNumbering: 'ar' });
    expect(html).toContain('الفصل الأول: مقدمة');
    expect(html).toContain('المبحث الأول: تمهيد');
  });

  it('supports English labels', () => {
    const { html } = renderDocument('---\nnumber-sections: en\n---\n\n# Introduction\n\n## Scope', {
      sectionNumbering: 'ar',
    });
    expect(html).toContain('Chapter 1: Introduction');
    expect(html).toContain('Section 1: Scope');
    expect(html).not.toContain('الفصل');
  });

  it('does not double-number an already labelled heading', () => {
    const { html } = renderDocument('# الفصل الأول: مقدمة\n\n# الخاتمة', {
      sectionNumbering: 'ar',
    });
    expect(html).toContain('الفصل الأول: مقدمة');
    expect(html.match(/الفصل الأول/g)?.length).toBe(1);
    expect(html).toContain('الفصل الثاني: الخاتمة');
  });

  it('leaves documents without the opt-in untouched', () => {
    const { html } = renderDocument('# مقدمة\n\n## تمهيد');
    expect(html).toContain('<h1 dir="auto">مقدمة</h1>');
    expect(html).not.toContain('الفصل');
  });

  it('reaches the publishing AST used by the exporters', () => {
    const doc = parseDocument(ARABIC_DOC);
    const first = doc.blocks.find((b) => b.type === 'heading');
    expect(first?.type).toBe('heading');
    if (first?.type === 'heading') {
      expect(first.children.map((c) => (c.type === 'text' ? c.value : '')).join('')).toBe(
        'الفصل الأول: مقدمة',
      );
    }
  });
});
