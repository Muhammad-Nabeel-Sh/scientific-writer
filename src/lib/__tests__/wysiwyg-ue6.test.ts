/** UE6: containers (theorems, matn, sharh, pages) as editable blocks. */
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { getAllTemplates, getTemplate } from '$lib/templates';
import { isHidden } from '$lib/wysiwyg/footnote-plugin';
import type { Node as PMNode } from 'prosemirror-model';

/** Protected blocks anywhere in the document (footnote definitions are listed, not protected). */
function protectedBlocks(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === 'raw_block' && !isHidden(n)) out.push(`${n.attrs.kind}: ${n.attrs.source.slice(0, 40)}`);
    return true;
  });
  return out;
}

describe('containers', () => {
  const NOTE = '::: نظرية {#pyth} مبرهنة فيثاغورس\nنص **النظرية**.\n:::\n\n::::page\n\n:::matn .chapter\n# كتاب الصلاة\n:::\n\n::::\n';

  it('become editable containers, nested ones too, with their heading', () => {
    const { doc } = markdownToDoc(NOTE, { renderBlocks: false });
    expect(doc.child(0).type.name).toBe('container');
    // drawn with the preview's own classes and direction (same look in every view)
    expect(doc.child(0).attrs).toMatchObject({
      open: '::: نظرية {#pyth} مبرهنة فيثاغورس',
      kind: 'academic',
      label: 'نظرية 1',
      title: 'مبرهنة فيثاغورس',
      cls: 'academic-block theorem',
      dir: 'rtl',
    });
    expect(doc.child(0).child(0).type.name).toBe('paragraph');
    const page = doc.child(1);
    expect(page.attrs.kind).toBe('page');
    expect(page.attrs.cls).toBe('classical-page');
    expect(page.child(0).attrs.cls).toBe('matn chapter');
    expect(page.child(0).type.name).toBe('container');
    expect(page.child(0).child(0).type.name).toBe('heading');
    expect(protectedBlocks(doc)).toEqual([]);
  });

  it('round-trip byte-identically; edited, they render the same', () => {
    const { doc, sources } = markdownToDoc(NOTE, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(NOTE);
    const fresh = docToMarkdown(doc);
    expect(renderDocument(fresh, {}).html).toBe(renderDocument(NOTE, {}).html);
  });

  it('a block the editor does not model stays protected inside the container only', () => {
    const md = '::: مثال\nقبل\n\n```mermaid\ngraph TD; A-->B\n```\n:::\n';
    const { doc, sources } = markdownToDoc(md, { renderBlocks: false });
    const c = doc.child(0);
    expect(c.type.name).toBe('container');
    expect(c.child(1).type.name).toBe('raw_block');
    expect(c.child(1).attrs.source).toBe('```mermaid\ngraph TD; A-->B\n```');
    expect(docToMarkdown(doc, sources)).toBe(md);
    expect(renderDocument(docToMarkdown(doc), {}).html).toBe(renderDocument(md, {}).html);
  });
});

describe('templates', () => {
  it('the classical-book template opens with no protected blocks', () => {
    const { samples } = getTemplate('classical-book')!.generate();
    for (const [id, md] of Object.entries(samples)) {
      const { doc } = markdownToDoc(md, { renderBlocks: false });
      expect(protectedBlocks(doc), id).toEqual([]);
    }
  });

  it('every template round-trips byte-identically', () => {
    for (const tpl of getAllTemplates()) {
      for (const md of Object.values(tpl.generate().samples)) {
        const { doc, sources } = markdownToDoc(md, { renderBlocks: false });
        expect(docToMarkdown(doc, sources)).toBe(md);
      }
    }
  });
});

describe('the welcome page (VW5)', () => {
  it('opens with no protected blocks, its tasks and footnote editable, and round-trips', async () => {
    const { WELCOME_NOTE } = await import('$lib/welcome');
    const { doc, sources } = markdownToDoc(WELCOME_NOTE, { renderBlocks: false });
    expect(protectedBlocks(doc)).toEqual([]);
    expect(docToMarkdown(doc, sources)).toBe(WELCOME_NOTE);
    let tasks = 0;
    doc.descendants((n) => {
      if (n.type.name === 'list_item' && n.attrs.checked !== null) tasks++;
    });
    expect(tasks).toBe(3);
  });
});
