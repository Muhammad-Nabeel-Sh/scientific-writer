/**
 * Page breaks (M2): a line holding only `\pagebreak`.
 *
 * The preview shows a labelled rule; the paged view and print start a new
 * page there; the exporters write their own page break (LaTeX `\clearpage`,
 * Typst `#pagebreak()`, Word a page-break run).
 */
import type MarkdownIt from 'markdown-it';
import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs';
import { t } from '$lib/i18n';

export const PAGE_BREAK = '\\pagebreak';

function rule(state: StateBlock, startLine: number, _endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const pos = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  if (state.src.slice(pos, max).trim() !== PAGE_BREAK) return false;
  if (silent) return true;
  const token = state.push('page_break', '', 0);
  token.map = [startLine, startLine + 1];
  token.markup = PAGE_BREAK;
  token.block = true;
  state.line = startLine + 1;
  return true;
}

export function pageBreakPlugin(md: MarkdownIt): void {
  md.block.ruler.before('paragraph', 'page_break', rule, { alt: ['paragraph'] });
  md.renderer.rules.page_break = () =>
    `<div class="page-break" role="separator" data-label="${t('document.pageBreak')}"></div>\n`;
}
