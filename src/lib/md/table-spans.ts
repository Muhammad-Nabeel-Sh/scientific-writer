/**
 * Merged table cells (M2) in pipe tables.
 *
 * A cell holding only `<` belongs to the cell before it in its row (a column
 * span); a cell holding only `^` to the cell above it (a row span, within the
 * header or within the body). The rule turns them into `colspan` / `rowspan`
 * on the cell they join and removes them, so every output sees an ordinary
 * table with merged cells. A table whose markers do not make rectangles is
 * left as written. Escape a literal `^` cell as `\^` (a literal `<` is `\<`).
 */
import type MarkdownIt from 'markdown-it';
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs';
import type Token from 'markdown-it/lib/token.mjs';

export const COLSPAN_MARK = '<';
export const ROWSPAN_MARK = '^';

interface Cell {
  open: number; // token index of th_open / td_open
  head: boolean;
}

interface Owner {
  cell: Cell;
  rows: Set<number>;
  cols: Set<number>;
  count: number;
}

function spanTable(tokens: Token[], from: number, to: number, remove: Set<number>): void {
  const rows: Cell[][] = [];
  let head = false;
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    if (t.type === 'thead_open') head = true;
    else if (t.type === 'tbody_open') head = false;
    else if (t.type === 'tr_open') rows.push([]);
    else if (t.type === 'th_open' || t.type === 'td_open') rows[rows.length - 1]?.push({ open: i, head });
  }
  const owners: Owner[][] = [];
  const all: Owner[] = [];
  let marked = false;
  rows.forEach((row, r) => {
    owners[r] = [];
    row.forEach((cell, c) => {
      const text = tokens[cell.open + 1]?.content.trim();
      let owner: Owner | undefined;
      if (text === COLSPAN_MARK && c > 0) owner = owners[r][c - 1];
      else if (text === ROWSPAN_MARK && r > 0 && rows[r - 1][c]?.head === cell.head) owner = owners[r - 1][c];
      if (owner) {
        marked = true;
        remove.add(cell.open);
      } else {
        owner = { cell, rows: new Set(), cols: new Set(), count: 0 };
        all.push(owner);
      }
      owner.rows.add(r);
      owner.cols.add(c);
      owner.count++;
      owners[r][c] = owner;
    });
  });
  if (!marked) return;
  // every merged cell must be a rectangle
  for (const o of all) {
    if (o.rows.size * o.cols.size !== o.count) {
      for (const row of rows) for (const cell of row) remove.delete(cell.open);
      return;
    }
  }
  for (const o of all) {
    const open = tokens[o.cell.open];
    if (o.cols.size > 1) open.attrSet('colspan', String(o.cols.size));
    if (o.rows.size > 1) open.attrSet('rowspan', String(o.rows.size));
  }
}

function tableSpans(state: StateCore): void {
  const tokens = state.tokens;
  const remove = new Set<number>(); // th_open / td_open indexes of merged-away cells
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'table_open') continue;
    let j = i;
    while (j < tokens.length && tokens[j].type !== 'table_close') j++;
    spanTable(tokens, i, j, remove);
    i = j;
  }
  if (!remove.size) return;
  const drop = new Set<number>();
  for (const k of remove) drop.add(k).add(k + 1).add(k + 2); // open, inline, close
  state.tokens = tokens.filter((_t, k) => !drop.has(k));
}

export function tableSpansPlugin(md: MarkdownIt): void {
  md.core.ruler.after('block', 'sw_table_spans', tableSpans);
}
