// @vitest-environment jsdom
/** UE11: pasting from Word and Google Docs gives clean blocks. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DOMParser as PMDOMParser } from 'prosemirror-model';
import { wpSchema as S } from '$lib/wysiwyg/schema';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { cleanPastedHtml } from '$lib/wysiwyg/paste';

const STYLES = [{ name: 'حاشية', label: 'Hashiya' }];

/** What the editor makes of clipboard HTML, as Markdown. */
function paste(html: string): string {
  const clean = cleanPastedHtml(html, STYLES);
  const box = document.createElement('div');
  box.innerHTML = clean;
  const doc = PMDOMParser.fromSchema(S).parse(box);
  // a pasted document's blocks are separated as new blocks are
  const blocks = doc.content.content.map((n, i) => n.type.create({ ...n.attrs, gap: i ? '\n\n' : '' }, n.content));
  return docToMarkdown(S.node('doc', null, blocks));
}

describe('paste from Word', () => {
  const md = paste(readFileSync('tests/fixtures/paste-word.html', 'utf8'));

  it('keeps headings, bold and italic; drops fonts, sizes and colours', () => {
    expect(md).toContain('# مقدمة البحث');
    expect(md).toContain('هذه فقرة فيها **كلمة عريضة** و*أخرى مائلة*.');
    expect(md).not.toMatch(/font|color|Traditional|MsoNormal|o:p/i);
  });

  it('turns Word’s numbered paragraphs into a real list (without the typed numbers)', () => {
    expect(md).toContain('1. البند الأول\n2. البند الثاني');
    expect(md).not.toContain('1.1.');
  });

  it('keeps a Word paragraph style that has a layout style’s name', () => {
    expect(md).toContain('نص بنمط الحاشية في Word. {.حاشية}');
  });
});

describe('paste from Google Docs', () => {
  const md = paste(readFileSync('tests/fixtures/paste-gdocs.html', 'utf8'));

  it('does not make everything bold (the font-weight:normal wrapper)', () => {
    expect(md).toContain('## النتائج');
    expect(md).toContain('نص عادي ثم **عريض** ثم *مائل*.');
  });

  it('keeps lists and tables', () => {
    expect(md).toContain('- أول\n- ثان');
    expect(md).toContain('| أ | ب |');
    expect(md).toContain('| ١ | ٢ |');
  });
});
