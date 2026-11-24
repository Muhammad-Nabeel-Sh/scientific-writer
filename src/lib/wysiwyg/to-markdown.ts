/**
 * Word-processor document → Markdown (Phase 8.2, Editor mode).
 *
 * A top-level block the user did not touch is still the same ProseMirror node
 * and is written back from `sources`, byte for byte. Only edited blocks are
 * serialised, in the app's Markdown dialect: one line per paragraph, named
 * styles as `{.name}` / `[text]{.name}`, suggestions as CriticMarkup.
 */
import type { Node as PMNode, Mark } from 'prosemirror-model';
import { blockAttributeSuffix } from './from-markdown';
import { UNDERLINE_CLASS, HADITH_OPENING } from './schema';
import { TableMap } from 'prosemirror-tables';
import { pictureMarkdown } from './image-view';
import { columnFractions, delimiterDashes } from './table-tools';

/* ── text escaping ── */

/** Characters that would start Markdown (or the app's extensions) if typed as text. */
function escapeText(s: string): string {
  return s
    .replace(/[\\`*_[\]$<]/g, (c) => `\\${c}`)
    .replace(/\{(?=[.#+\-~%])/g, '\\{')
    .replace(/~~/g, '\\~\\~')
    .replace(/\^\[/g, '\\^[');
}

/** A paragraph must not start like a heading, list, quote or rule. */
function escapeLineStart(s: string): string {
  return s
    .replace(/^(\s*)([#>+])/, '$1\\$2')
    .replace(/^(\s*)-(\s|$)/, '$1\\-$2')
    .replace(/^(\s*)(\d+)([.)])(\s)/, '$1$2\\$3$4');
}

/* ── inline ── */

const ORDER = ['link', 'char_style', 'ins', 'del', 'strong', 'em', 'strike'];

function open(m: Mark): string {
  switch (m.type.name) {
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    case 'link':
    case 'char_style':
      return '[';
    case 'ins':
      return '{++';
    case 'del':
      return '{--';
  }
  return '';
}

function close(m: Mark): string {
  switch (m.type.name) {
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    case 'link': {
      const title = m.attrs.title ? ` "${String(m.attrs.title).replace(/"/g, '\\"')}"` : '';
      return `](${m.attrs.href}${title})`;
    }
    case 'char_style':
      return `]${blockAttributeSuffix(m.attrs.name, m.attrs.extra).trimStart()}`;
    case 'ins':
      return '++}';
    case 'del':
      return '--}';
  }
  return '';
}


/** Underline joins the character-style span: `[text]{.تسطير}` or `[text]{.style .تسطير}`. */
function foldUnderline(marks: readonly Mark[]): readonly Mark[] {
  const u = marks.find((m) => m.type.name === 'underline');
  if (!u) return marks;
  const cs = marks.find((m) => m.type.name === 'char_style');
  const rest = marks.filter((m) => m !== u && m !== cs);
  const type = u.type.schema.marks.char_style;
  const extra = cs?.attrs.extra as { classes?: string[]; style?: string } | null | undefined;
  const span = cs
    ? type.create({ name: cs.attrs.name, extra: { ...(extra ?? {}), classes: [...(extra?.classes ?? []), UNDERLINE_CLASS] } })
    : type.create({ name: UNDERLINE_CLASS, extra: null });
  return [...rest, span];
}

function sortMarks(marks: readonly Mark[]): Mark[] {
  return foldUnderline(marks)
    .filter((m) => m.type.name !== 'code')
    .sort((a, b) => ORDER.indexOf(a.type.name) - ORDER.indexOf(b.type.name));
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Inline content of a textblock. `newline` is what follows a hard break (indent inside lists). */
export function inlineMarkdown(node: PMNode, newline = '\n'): string {
  let out = '';
  let active: Mark[] = [];

  // Markdown emphasis cannot end with a space: whitespace before closing delimiters goes after them
  const closeTo = (keep: number) => {
    if (active.length <= keep) return;
    const trail = /\s*$/.exec(out)![0];
    out = out.slice(0, out.length - trail.length);
    while (active.length > keep) out += close(active.pop()!);
    out += trail;
  };

  node.forEach((child) => {
    const marks = sortMarks(child.marks);
    // keep the longest common prefix of open marks, close the rest
    let common = 0;
    while (common < active.length && common < marks.length && active[common].eq(marks[common])) common++;

    let text = '';
    if (child.isText) {
      const isCode = child.marks.some((m) => m.type.name === 'code');
      text = isCode ? codeSpan(child.text!) : escapeText(child.text!);
    } else if (child.type.name === 'raw_inline') {
      text = child.attrs.source;
    } else if (child.type.name === 'hard_break') {
      text = `\\${newline}`;
    }

    // Markdown emphasis cannot start/end with a space: move edge spaces outside
    const lead = child.isText && marks.length > common ? /^\s*/.exec(text)![0] : '';
    closeTo(common);
    if (lead) {
      out += lead;
      text = text.slice(lead.length);
    }
    for (let k = common; k < marks.length; k++) {
      out += open(marks[k]);
      active.push(marks[k]);
    }
    out += text;
  });
  closeTo(0);
  return out;
}

/* ── blocks ── */

function textblock(node: PMNode, newline = '\n'): string {
  const inner = inlineMarkdown(node, newline);
  const suffix = blockAttributeSuffix(node.attrs.style, node.attrs.extra);
  if (node.type.name === 'heading') return `${'#'.repeat(node.attrs.level)} ${inner}${suffix}`;
  return `${escapeLineStart(inner)}${suffix}`;
}

function indentLines(s: string, prefix: string, first = prefix): string {
  return s
    .split('\n')
    .map((l, i) => (i === 0 ? first + l : l ? prefix + l : l))
    .join('\n');
}

function list(node: PMNode): string {
  const items: string[] = [];
  node.forEach((item, _o, i) => {
    const marker = node.type.name === 'ordered_list' ? `${node.attrs.order + i}${node.attrs.delim} ` : `${node.attrs.marker} `;
    const pad = ' '.repeat(marker.length);
    const box = item.attrs.checked === null || item.attrs.checked === undefined ? '' : item.attrs.checked ? '[x] ' : '[ ] ';
    const parts: string[] = [];
    item.forEach((child, _o2, k) => {
      const md = child.type.name === 'paragraph' ? textblock(child, `\n${pad}`) : blockMarkdown(child);
      parts.push(k === 0 ? md : `${node.attrs.tight ? '' : '\n'}${md}`);
    });
    items.push(indentLines(box + parts.join('\n'), pad, marker));
  });
  return items.join(node.attrs.tight ? '\n' : '\n\n');
}

const DELIMITER: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };

/**
 * A pipe table: its caption line, the header row, the delimiter row (alignments),
 * the body rows. A merged cell (M2) is written in its first position; the
 * positions it also covers hold `<` (same row) or `^` (rows below).
 */
function table(node: PMNode): string {
  const map = TableMap.get(node);
  const rows: string[][] = [];
  const aligns: (string | null)[] = [];
  for (let r = 0; r < map.height; r++) {
    const cells: string[] = [];
    for (let c = 0; c < map.width; c++) {
      const pos = map.map[r * map.width + c];
      const rect = map.findCell(pos);
      const cell = node.nodeAt(pos)!;
      if (rect.top === r && rect.left === c) {
        // one line per cell; unescaped pipes would end the cell; a lone ^ would merge
        const md = inlineMarkdown(cell, ' ').replace(/(?<!\\)\|/g, '\\|').trim();
        cells.push(md === '^' ? '\\^' : md);
      } else cells.push(rect.top === r ? '<' : '^');
      if (r === 0) aligns.push(cell.attrs.align ?? null);
    }
    rows.push(cells);
  }
  const width = Math.max(1, map.width);
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  // column widths (table-tools.ts): proportional dashes; none set: three each
  const fractions = columnFractions(node);
  // the dashes as written while the widths are as they were; new ones when the columns were resized
  const written = node.attrs.dashes as number[] | null;
  const writtenSum = written?.reduce((a, b) => a + b, 0) ?? 0;
  const unchanged = !!fractions && !!written && written.length === fractions.length && fractions.every((f, i) => Math.abs(f - written[i] / writtenSum) < 0.02);
  const dashes = fractions ? (unchanged ? written : delimiterDashes(fractions)) : null;
  const cellDelimiter = (i: number) => {
    const n = dashes?.[i] ?? 3;
    const a = aligns[i];
    // n dashes (the width), colons around them for the alignment
    return a === 'left' ? ':' + '-'.repeat(n) : a === 'center' ? ':' + '-'.repeat(n) + ':' : a === 'right' ? '-'.repeat(n) + ':' : '-'.repeat(n);
  };
  const delimiter = dashes ? `|${Array.from({ length: width }, (_, i) => cellDelimiter(i)).join('|')}|` : `|${Array.from({ length: width }, (_, i) => DELIMITER[aligns[i] ?? ''] ?? '---').join('|')}|`;
  const out = [line(rows[0] ?? []), delimiter, ...rows.slice(1).map(line)];
  return (node.attrs.caption ? `${node.attrs.caption}\n` : '') + out.join('\n');
}

/** Markdown of one block (no gap). */
export function blockMarkdown(node: PMNode): string {
  switch (node.type.name) {
    case 'paragraph':
    case 'heading':
      return textblock(node);
    case 'blockquote': {
      const inner: string[] = [];
      node.forEach((child, _o, i) => inner.push((i === 0 ? '' : '\n\n') + blockMarkdown(child)));
      return inner
        .join('')
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
    }
    case 'bullet_list':
    case 'ordered_list':
      return list(node);
    case 'raw_block':
      return node.attrs.source;
    case 'image':
      return pictureMarkdown(node);
    case 'table':
      return table(node);
    case 'code_block': {
      // a fence longer than any run of backticks inside the code
      const text = node.textContent;
      const ch = (node.attrs.fence as string)[0] === '~' ? '~' : '`';
      const longest = Math.max(2, ...(text.match(ch === '`' ? /`+/g : /~+/g) ?? []).map((r) => r.length));
      const fence = ch.repeat(Math.max(3, (node.attrs.fence as string).length, longest + 1));
      return `${fence}${node.attrs.lang ?? ''}\n${text}${text ? '\n' : ''}${fence}`;
    }
    case 'horizontal_rule':
      return node.attrs.markup || '---';
    case 'calligraphy': {
      // a fence longer than any run of its character inside (as for code)
      const content: string = node.attrs.content;
      const ch = (node.attrs.fence as string)[0] === '~' ? '~' : '`';
      const longest = Math.max(2, ...(content.match(ch === '`' ? /`+/g : /~+/g) ?? []).map((r) => r.length));
      const fence = ch.repeat(Math.max(3, (node.attrs.fence as string).length, longest + 1));
      return `${fence}calligraphy\n${content}\n${fence}`;
    }
    case 'poem': {
      const lines: string[] = [];
      node.forEach((verse) => {
        const parts: string[] = [];
        verse.forEach((h) => parts.push(h.textContent.replace(/\|\|/g, '| |').replace(/\n/g, ' ')));
        lines.push(parts.length > 1 ? `${parts[0]} || ${parts[1]}` : parts[0]);
      });
      const fence = (node.attrs.fence as string) || '```';
      return `${fence}poetry\n${lines.join('\n')}\n${fence}`;
    }
    case 'quran': {
      const { text, sname, ayah, layout } = node.attrs;
      return layout === 'range' ? `> ﴿${text}﴾\n> [${sname}: ${ayah}]` : `> ﴿${text}﴾ [${sname}: ${ayah}]`;
    }
    case 'hadith':
      return `> ${HADITH_OPENING}«${node.attrs.text}» [${node.attrs.book}: ${node.attrs.number}]`;
    case 'page_break':
      return '\\pagebreak';
    case 'container': {
      // the opening line as written; the closing fence has as many colons
      const open: string = node.attrs.open || ':::';
      const colons = /^\s*(:{3,})/.exec(open)?.[1] ?? ':::';
      const inner: string[] = [];
      node.forEach((child) => inner.push(blockMarkdown(child)));
      return `${open}\n${inner.join('\n\n')}\n${colons}`;
    }
  }
  return '';
}

/** The gap to write before top-level block `i`: as stored, but never gluing two blocks together. */
function gapBefore(node: PMNode, i: number): string {
  const gap: string = node.attrs.gap ?? '';
  if (i === 0) return gap;
  if (!gap.includes('\n')) return '\n\n';
  // a list or quote right after text needs a blank line to start
  return gap;
}

/** The whole note. Untouched blocks come from `sources` verbatim. */
export function docToMarkdown(doc: PMNode, sources?: WeakMap<PMNode, string>): string {
  let out = '';
  doc.forEach((node, _o, i) => {
    out += gapBefore(node, i) + (sources?.get(node) ?? blockMarkdown(node));
  });
  return out + (doc.attrs.tail ?? '');
}
