/**
 * Pandoc grid tables for tables with merged cells (M2): pipe tables cannot
 * merge cells; Pandoc 3 reads column and row spans from grid tables, so Word
 * (and the other Pandoc formats) keep them.
 *
 * Cell text is one line. Widths are measured as Pandoc measures them:
 * combining marks (Arabic diacritics) and direction marks take no column.
 */
import type { TableRowNode } from './ast';
import { tableGrid, colspanOf, type TableGrid } from './table-grid';

const ZERO_WIDTH = /[\p{M}​-‏⁦-⁩؜]/u;

export function displayWidth(s: string): number {
  let n = 0;
  for (const ch of s) if (!ZERO_WIDTH.test(ch)) n++;
  return n;
}

export function gridTable(header: TableRowNode[], body: TableRowNode[], text: (row: number, col: number) => string): string {
  const rows = [...header, ...body];
  const g: TableGrid = tableGrid(rows);
  const R = rows.length;
  const C = g.cols;
  const owner = (r: number, c: number) => g.slots[r]?.[c] ?? null;
  const cellAt = (r: number, c: number) => owner(r, c)?.cell ?? null;
  const cellText = (r: number, c: number) => {
    const s = owner(r, c);
    return s && s.origin ? text(r, c).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() : '';
  };

  // column widths: single-column cells first, then widen for spanning ones
  const width = Array.from({ length: C }, () => 3);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const s = owner(r, c);
      if (s?.origin && colspanOf(s.cell) === 1) width[c] = Math.max(width[c], displayWidth(cellText(r, c)));
    }
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const s = owner(r, c);
      if (!s?.origin) continue;
      const span = Math.min(colspanOf(s.cell), C - c);
      if (span < 2) continue;
      const have = width.slice(c, c + span).reduce((a, b) => a + b, 0) + 3 * (span - 1);
      const need = displayWidth(cellText(r, c));
      if (need > have) width[c + span - 1] += need - have;
    }

  const vertical = (r: number, k: number) => k === 0 || k === C || cellAt(r, k - 1) !== cellAt(r, k);
  /** The border line above row r (r = R: the bottom line). */
  const border = (r: number, fill: string) => {
    const seg = (c: number) => r === 0 || r === R || cellAt(r - 1, c) !== cellAt(r, c);
    let out = '';
    for (let k = 0; k <= C; k++) {
      const h = (k > 0 && seg(k - 1)) || (k < C && seg(k));
      const v = (r > 0 && vertical(r - 1, k)) || (r < R && vertical(r, k));
      out += h && v ? '+' : h ? fill : v ? '|' : ' ';
      if (k < C) out += (seg(k) ? fill : ' ').repeat(width[k] + 2);
    }
    return out;
  };
  const content = (r: number) => {
    let out = '';
    for (let c = 0; c < C; c++) {
      const s = owner(r, c);
      if (vertical(r, c)) out += '|';
      else continue; // inside a cell spanning columns: written with its first column
      const span = s ? Math.min(colspanOf(s.cell), C - c) : 1;
      const w = width.slice(c, c + span).reduce((a, b) => a + b, 0) + 3 * (span - 1);
      const txt = s && s.row === r && s.col === c ? cellText(r, c) : '';
      out += ` ${txt}${' '.repeat(Math.max(0, w - displayWidth(txt)))} `;
    }
    return out + '|';
  };

  const lines: string[] = [];
  for (let r = 0; r < R; r++) {
    lines.push(border(r, r === header.length && header.length > 0 ? '=' : '-'));
    lines.push(content(r));
  }
  lines.push(border(R, '-'));
  return lines.join('\n') + '\n\n';
}
