/**
 * Quran and hadith quotations in the editor (M2): shown as the preview shows
 * them, their text protected. A Quran quotation is checked against the
 * Tanzil text (quran.json, loaded on first use): a quotation whose text no
 * longer matches the verses it names is marked.
 */
import type { Node as PMNode } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';
import { t } from '$lib/i18n';
import { HADITH_OPENING } from './schema';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const digits = (s: string, on: boolean) => (on ? s.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]) : s);

export type QuranCheck = 'ok' | 'differs' | 'unknown';

/** Does the quotation's text match the Tanzil text of the verses it names? */
export async function checkQuran(attrs: { text: string; sname: string; ayah: string; layout: string }): Promise<QuranCheck> {
  const { verses, getVersesInRange } = await import('$lib/quran');
  const first = verses.find((v) => v.sname === attrs.sname);
  if (!first) return 'unknown';
  const [from, to = from] = attrs.ayah.split('-').map(Number);
  const vv = getVersesInRange(first.surah, from, to);
  if (!vv.length || vv.length !== to - from + 1) return 'unknown';
  // the dialog's own formats (quran.ts formatVerse, formatVerseRange)
  const expected = attrs.layout === 'range' ? vv.map((v) => `${v.text} [${v.ayah}]`).join(' ') : vv[0].text;
  return attrs.text === expected ? 'ok' : 'differs';
}

export class SacredView implements NodeView {
  dom: HTMLElement;

  constructor(node: PMNode, arabicNumbers: boolean) {
    this.dom = document.createElement('blockquote');
    this.dom.dir = 'rtl';
    this.dom.contentEditable = 'false';
    const p = document.createElement('p');
    if (node.type.name === 'quran') {
      this.dom.className = 'wp-quran';
      const { text, sname, ayah, layout } = node.attrs;
      p.append(`﴿${text}﴾`);
      const ref = `[${sname}: ${digits(String(ayah), arabicNumbers)}]`;
      if (layout === 'range') {
        const p2 = document.createElement('p');
        p2.textContent = ref;
        this.dom.append(p, p2);
      } else {
        p.append(` ${ref}`);
        this.dom.append(p);
      }
      void checkQuran(node.attrs as never).then((r) => {
        if (r !== 'differs') return;
        this.dom.classList.add('wp-quran-differs');
        this.dom.title = t('document.quranDiffers');
      });
    } else {
      this.dom.className = 'wp-hadith';
      p.textContent = `${HADITH_OPENING}«${node.attrs.text}» [${node.attrs.book}: ${digits(String(node.attrs.number), arabicNumbers)}]`;
      this.dom.append(p);
    }
  }

  stopEvent() {
    return false;
  }

  ignoreMutation() {
    return true;
  }
}
