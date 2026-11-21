/** M2: Quran and hadith quotations as protected native blocks. */
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { verses, formatVerse, formatVerseRange, getVersesInRange } from '$lib/quran';
import { formatHadithInsert } from '$lib/hadith';
import { checkQuran } from '$lib/wysiwyg/sacred';

const fatiha = verses[0];
const range = getVersesInRange(1, 1, 3);
const hadith = formatHadithInsert({ arabic: 'إنما الأعمال بالنيات', bookTitle: 'صحيح البخاري', idInBook: 1 } as never);

describe('Quran and hadith quotations (M2)', () => {
  const md = `قبل\n\n${formatVerse(fatiha)}\n\n${formatVerseRange(range)}\n\n${hadith}\n\nبعد\n`;

  it('the dialogs’ quotations become protected Quran and hadith blocks', () => {
    const { doc } = markdownToDoc(md, { renderBlocks: false });
    expect([0, 1, 2, 3, 4].map((i) => doc.child(i).type.name)).toEqual(['paragraph', 'quran', 'quran', 'hadith', 'paragraph']);
    expect(doc.child(1).attrs).toMatchObject({ text: fatiha.text, sname: fatiha.sname, ayah: '1', layout: 'one' });
    expect(doc.child(2).attrs).toMatchObject({ ayah: '1-3', layout: 'range' });
    expect(doc.child(3).attrs).toMatchObject({ text: 'إنما الأعمال بالنيات', book: 'صحيح البخاري', number: '1' });
  });

  it('come back unchanged and render as before', () => {
    const { doc, sources } = markdownToDoc(md, { renderBlocks: false });
    expect(docToMarkdown(doc, sources)).toBe(md);
    const fresh = docToMarkdown(doc);
    expect(fresh).toBe(md);
    expect(renderDocument(fresh, {}).html).toBe(renderDocument(md, {}).html);
  });

  it('an ordinary quotation stays an editable quote', () => {
    const { doc } = markdownToDoc('> قال الشاعر: «نص» [ديوان: 3]\n', { renderBlocks: false });
    expect(doc.child(0).type.name).toBe('blockquote');
  });

  it('the Quran text is checked against Tanzil', async () => {
    const { doc } = markdownToDoc(md, { renderBlocks: false });
    expect(await checkQuran(doc.child(1).attrs as never)).toBe('ok');
    expect(await checkQuran(doc.child(2).attrs as never)).toBe('ok');
    expect(await checkQuran({ ...(doc.child(1).attrs as { text: string; sname: string; ayah: string; layout: string }), text: 'نص محرّف' })).toBe('differs');
    expect(await checkQuran({ text: 'x', sname: 'لا توجد', ayah: '1', layout: 'one' })).toBe('unknown');
  });
});
