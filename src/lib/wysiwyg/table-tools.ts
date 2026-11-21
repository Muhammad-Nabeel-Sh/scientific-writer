/**
 * Table tools beyond adding and deleting rows (Word's Table Layout tab):
 * sorting the body rows by the caret's column, and column widths.
 *
 * Column widths are relative (fractions of the table's width). In Markdown
 * they are the number of dashes in each column of the delimiter row — the
 * Pandoc convention — so `|------|--|` is a 3:1 table (md/table-spans.ts reads
 * them back). In the editor they are prosemirror-tables' `colwidth`, in px on
 * a nominal table of TABLE_PX, so the resize handles work.
 */
import type { Command } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import { TableMap } from 'prosemirror-tables';

export const TABLE_PX = 600;

/** The table holding the selection and its position, or null. */
function tableAt(state: Parameters<Command>[0]): { node: PMNode; pos: number; col: number } | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name !== 'table') continue;
    const pos = $from.before(d);
    const map = TableMap.get(node);
    let col = 0;
    // the caret's cell
    for (let dd = $from.depth; dd > d; dd--) {
      const n = $from.node(dd);
      if (n.type.name === 'table_cell' || n.type.name === 'table_header') {
        col = map.findCell($from.before(dd) - pos - 1).left;
        break;
      }
    }
    return { node, pos, col };
  }
  return null;
}

const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });

/** Sort the body rows by the caret's column (the header row stays first). */
export function sortTable(ascending: boolean): Command {
  return (state, dispatch) => {
    const t = tableAt(state);
    if (!t) return false;
    const rows: PMNode[] = [];
    t.node.forEach((r) => rows.push(r));
    const hasHeader = rows[0]?.firstChild?.type.name === 'table_header';
    const body = rows.slice(hasHeader ? 1 : 0);
    // merged cells across rows cannot be reordered safely
    if (body.some((r) => { let merged = false; r.forEach((c) => (merged ||= c.attrs.rowspan > 1)); return merged; })) return false;
    const key = (r: PMNode) => {
      let k = '';
      let col = 0;
      r.forEach((c) => {
        if (col === t.col) k = c.textContent;
        col += c.attrs.colspan ?? 1;
      });
      // Arabic-Indic digits compare as numbers too
      return k.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    };
    const sorted = [...body].sort((a, b) => (ascending ? 1 : -1) * collator.compare(key(a), key(b)));
    if (dispatch) {
      const table = t.node.type.create(t.node.attrs, [...(hasHeader ? [rows[0]] : []), ...sorted]);
      dispatch(state.tr.replaceWith(t.pos, t.pos + t.node.nodeSize, table).scrollIntoView());
    }
    return true;
  };
}

/** Relative column widths of a table (from its first row's colwidth), or null when none are set. */
export function columnFractions(table: PMNode): number[] | null {
  const map = TableMap.get(table);
  const px: (number | null)[] = [];
  for (let c = 0; c < map.width; c++) {
    const cell = table.nodeAt(map.map[c]);
    const span = cell?.attrs.colspan ?? 1;
    const w = cell?.attrs.colwidth as number[] | null;
    const rect = map.findCell(map.map[c]);
    px.push(w ? w[c - rect.left] ?? null : null);
    void span;
  }
  if (px.every((w) => w === null)) return null;
  const known = px.filter((w): w is number => w !== null);
  const avg = known.reduce((a, b) => a + b, 0) / known.length;
  const full = px.map((w) => w ?? avg);
  const sum = full.reduce((a, b) => a + b, 0);
  return full.map((w) => w / sum);
}

/**
 * Dashes for each column of the delimiter row, proportional to the widths (3
 * at least); the row is long enough (over 72 characters) to count as widths.
 */
export function delimiterDashes(fractions: number[]): number[] {
  const total = Math.max(84, fractions.length * 8);
  return fractions.map((f) => Math.max(3, Math.round(f * total)));
}
