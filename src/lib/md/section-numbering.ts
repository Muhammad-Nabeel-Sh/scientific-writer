/**
 * Arabic ordinal section numbering (الفصل الأول، المبحث الثاني …).
 *
 * Opt-in through front matter (`number-sections: ar|en`) or the
 * `sectionNumbering` render option. It only prefixes heading tokens; the
 * Markdown source is never modified.
 */
import Token from 'markdown-it/lib/token.mjs';
import { toArabicOrdinal } from '../tafqit';

const LABELS: Record<'ar' | 'en', string[]> = {
  ar: ['', 'الفصل', 'المبحث', 'المطلب', 'الفرع'],
  en: ['', 'Chapter', 'Section', 'Subsection', 'Branch'],
};

/** Don't double-number headings the author already labelled. */
const NUMBERED_RE = /^(?:الفصل|الباب|المبحث|المطلب|الفرع|Chapter|Section|Subsection|Branch)\s/;

export function applySectionNumbering(tokens: Token[], lang: 'ar' | 'en'): void {
  const counters = [0, 0, 0, 0, 0];

  for (let i = 0; i < tokens.length; i++) {
    const open = tokens[i];
    if (open.type !== 'heading_open') continue;
    const inline = tokens[i + 1];
    if (!inline || inline.type !== 'inline') continue;

    const level = Math.min(4, Math.max(1, Number(open.tag.slice(1)) || 1));
    counters[level] += 1;
    for (let deeper = level + 1; deeper < counters.length; deeper++) counters[deeper] = 0;

    if (NUMBERED_RE.test(inline.content)) continue;

    const label = LABELS[lang][level];
    const number = lang === 'ar' ? toArabicOrdinal(counters[level]) : String(counters[level]);
    const prefix = `${label} ${number}: `;

    inline.content = prefix + inline.content;
    if (!inline.children) inline.children = [];
    const text = new Token('text', '', 0);
    text.content = prefix;
    inline.children.unshift(text);
  }
}
