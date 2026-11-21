/**
 * The grid of a table with merged cells (M2), for the exporters: which cell
 * covers each row/column position, and whether that position is where the
 * cell starts. Rows may hold fewer cells than columns when cells span.
 */
import type { TableCellNode, TableRowNode } from './ast';

export interface Slot {
  cell: TableCellNode;
  /** The cell starts here (its top-left position). */
  origin: boolean;
  /** Row and column where the cell starts. */
  row: number;
  col: number;
}

export interface TableGrid {
  cols: number;
  slots: (Slot | null)[][];
  /** Any merged cell at all. */
  merged: boolean;
}

export const colspanOf = (c: TableCellNode) => Math.max(1, c.colspan ?? 1);
export const rowspanOf = (c: TableCellNode) => Math.max(1, c.rowspan ?? 1);

export function tableGrid(rows: TableRowNode[]): TableGrid {
  const slots: (Slot | null)[][] = rows.map(() => []);
  let merged = false;
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row.cells) {
      while (slots[r][c]) c++;
      const cs = colspanOf(cell);
      const rs = Math.min(rowspanOf(cell), rows.length - r);
      if (cs > 1 || rs > 1) merged = true;
      for (let dr = 0; dr < rs; dr++)
        for (let dc = 0; dc < cs; dc++) slots[r + dr][c + dc] = { cell, origin: dr === 0 && dc === 0, row: r, col: c };
      c += cs;
    }
  });
  const cols = Math.max(0, ...slots.map((s) => s.length));
  for (const s of slots) for (let c = 0; c < cols; c++) s[c] ??= null;
  return { cols, slots, merged };
}
