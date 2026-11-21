/**
 * Column sections (Word's Layout → Columns, for part of a document):
 *
 *   ::: أعمدة 2
 *   نص يُقسَم على عمودين …
 *   :::
 *
 * Two to four columns. The preview and the paged view set them with CSS
 * columns; Typst exports `#columns(n)[…]`, LaTeX a `multicols` environment.
 * (The whole page's columns stay in the layout: LayoutPanel → الأعمدة.)
 */
import type MarkdownIt from 'markdown-it';
import container from 'markdown-it-container';

export const COLUMNS_NAME = 'أعمدة';

/** The column count of a container's info line (`أعمدة 3`), or null when it is not a column section. */
export function columnCount(info: string): number | null {
  const m = new RegExp(`^${COLUMNS_NAME}(?:\\s+([2-4]))?\\s*$`).exec(info.trim());
  return m ? Number(m[1] ?? 2) : null;
}

export function columnsPlugin(md: MarkdownIt): void {
  md.use(container, 'columns', {
    validate: (params: string) => columnCount(params) !== null,
    render(tokens: any, idx: number): string {
      const token = tokens[idx];
      if (token.nesting !== 1) return '</div>\n';
      const n = columnCount(token.info) ?? 2;
      return `<div class="sw-columns cols-${n}" style="column-count:${n}">\n`;
    },
  });
}
