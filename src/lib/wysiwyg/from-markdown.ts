/**
 * Markdown → word-processor document (Phase 8.2, Editor mode).
 *
 * The note is cut into top-level blocks with the app's own parser (so it
 * sees exactly what the preview sees: one paragraph per line, the Arabic
 * syntax extensions …). Paragraphs, headings, lists and blockquotes become
 * editable nodes; anything else becomes a protected `raw_block` holding its
 * source verbatim. Text between blocks is kept as each block's `gap`.
 *
 * `sources` remembers each top-level node's original Markdown: a node the
 * user does not touch keeps its identity in ProseMirror, and is written back
 * byte for byte (to-markdown.ts).
 */
import type { Node as PMNode, Mark } from 'prosemirror-model';
import type Token from 'markdown-it/lib/token.mjs';
import { parseForEditing, parsePoem } from '$lib/md/parser';
import { topLevelGroups, renderDocument } from '$lib/markdown';
import { formatAttributeBlock } from '$lib/md/styles';
import type { BibEntry } from '$lib/bibliography';
import type { RenderEnv } from '$lib/md/env';
import { wpSchema as S, UNDERLINE_CLASS, HADITH_OPENING } from './schema';
import { TableMap } from 'prosemirror-tables';
import { formatImageAttrs, type ImageAttrs } from '$lib/md/image-attrs';
import { columnCount } from '$lib/md/columns';
import { TABLE_PX } from './table-tools';
import { pictureNode } from './image-view';

export interface WpDocument {
  doc: PMNode;
  /** Original Markdown of each top-level node (by identity). */
  sources: WeakMap<PMNode, string>;
}

export interface FromMarkdownOptions {
  bibEntries?: BibEntry[];
  /** Render protected blocks with the full document (numbering, citations). Default true. */
  renderBlocks?: boolean;
}

class Unsupported extends Error {}

/* ── inline ── */

interface InlineCtx {
  env: RenderEnv;
  /** The note and its line starts (containers keep their opening line verbatim). */
  text?: string;
  starts?: number[];
}

function reconstructMath(t: Token): string {
  const dir = t.meta?.dir ? `[${t.meta.dir}]` : '';
  return t.markup === '\\(' ? `\\(${dir}${t.content}\\)` : `$${dir}${t.content}$`;
}

function atom(kind: string, source: string, display: string, extra: Record<string, unknown> = {}, marks: readonly Mark[] = []): PMNode {
  return S.node('raw_inline', { kind, source, display, ...extra }, undefined, marks);
}

/** Extra attributes besides the first class (kept so nothing is lost on write-back). */
function extraAttrs(t: Token): { classes: string[]; style?: string } | null {
  const classes: string[] = t.meta?.styleClasses ?? [];
  const style: string | undefined = t.meta?.inlineStyle;
  if (classes.length <= 1 && !style) return null;
  return { classes: classes.slice(1), ...(style ? { style } : {}) };
}

function inlines(children: Token[], ctx: InlineCtx): PMNode[] {
  const out: PMNode[] = [];
  let marks: readonly Mark[] = [];
  const push = (m: Mark) => (marks = m.addToSet(marks));
  const pop = (type: string) => (marks = marks.filter((m) => m.type.name !== type));
  const text = (s: string) => {
    if (s) out.push(S.text(s, marks));
  };

  for (const t of children) {
    switch (t.type) {
      case 'text':
        text(t.content);
        break;
      case 'softbreak':
        text(' ');
        break;
      case 'hardbreak':
        out.push(S.node('hard_break'));
        break;
      case 'strong_open':
        push(S.marks.strong.create());
        break;
      case 'strong_close':
        pop('strong');
        break;
      case 'em_open':
        push(S.marks.em.create());
        break;
      case 'em_close':
        pop('em');
        break;
      case 's_open':
        push(S.marks.strike.create());
        break;
      case 's_close':
        pop('strike');
        break;
      case 'link_open':
        push(S.marks.link.create({ href: t.attrGet('href') ?? '', title: t.attrGet('title') }));
        break;
      case 'link_close':
        pop('link');
        break;
      case 'span_open': {
        const classes: string[] = t.meta?.styleClasses ?? [];
        if (!classes.length) throw new Unsupported('span without a style');
        // underline is a mark of its own (M2); the other classes stay character styles
        const style: string | undefined = t.meta?.inlineStyle;
        const others = classes.filter((c) => c !== UNDERLINE_CLASS);
        if (others.length < classes.length && (others.length || !style)) {
          push(S.marks.underline.create());
          if (others.length)
            push(S.marks.char_style.create({ name: others[0], extra: others.length > 1 || style ? { classes: others.slice(1), ...(style ? { style } : {}) } : null }));
        } else push(S.marks.char_style.create({ name: classes[0], extra: extraAttrs(t) }));
        break;
      }
      case 'span_close':
        pop('char_style');
        pop('underline');
        break;
      case 'critic_ins_open':
        push(S.marks.ins.create());
        break;
      case 'critic_ins_close':
        pop('ins');
        break;
      case 'critic_del_open':
        push(S.marks.del.create());
        break;
      case 'critic_del_close':
        pop('del');
        break;
      case 'code_inline':
        if (t.content) out.push(S.text(t.content, S.marks.code.create().addToSet(marks)));
        break;
      case 'math_inline':
        out.push(atom('math', reconstructMath(t), t.content, { dir: t.meta?.dir ?? null }, marks));
        break;
      case 'sw_citation':
        out.push(atom('citation', t.content, (t.meta?.formatted as string) ?? t.content, {}, marks));
        break;
      case 'sw_xref':
        out.push(atom('xref', t.content, t.meta?.target?.text ?? t.content, {}, marks));
        break;
      case 'sw_wikilink':
        out.push(atom('wiki', t.content, t.meta?.display || t.meta?.target || t.content, {}, marks));
        break;
      case 'sw_gloss':
        out.push(atom('gloss', t.content, `${t.meta?.base ?? ''} (${t.meta?.gloss ?? ''})`, {}, marks));
        break;
      case 'footnote_ref': {
        const label = t.meta?.label as string | undefined;
        const inline = ctx.env.footnotes?.list?.[t.meta?.id]?.content as string | undefined;
        const source = label !== undefined ? `[^${label}]` : inline !== undefined ? `^[${inline}]` : null;
        if (source === null) throw new Unsupported('footnote reference');
        out.push(atom('footnote', source, String((t.meta?.id ?? 0) + 1), {}, marks));
        break;
      }
      case 'image': {
        const title = t.attrGet('title');
        const src = t.attrGet('src') ?? '';
        const look = formatImageAttrs(t.meta?.imgAttrs as ImageAttrs | undefined);
        out.push(atom('image', `![${t.content}](${src}${title ? ` "${title}"` : ''})${look}`, t.content || src, {}, marks));
        break;
      }
      case 'html_inline':
        if (t.meta?.swTask) break; // a checklist box: the list item's `checked`
        out.push(atom('html', t.content, t.content, {}, marks));
        break;
      default:
        throw new Unsupported(t.type);
    }
  }
  return out;
}

/* ── blocks ── */

function paragraphAttrs(open: Token): { style: string | null; extra: ReturnType<typeof extraAttrs> } {
  return { style: open.meta?.styleClasses?.[0] ?? null, extra: extraAttrs(open) };
}

/** Convert tokens[i…] (one block); returns the node and the index after it. */
/** Index after the token group starting at `j` (a block and everything nested in it). */
function groupEnd(tokens: Token[], j: number): number {
  if (tokens[j].nesting !== 1) return j + 1;
  let depth = 0;
  for (let k = j; k < tokens.length; k++) {
    depth += tokens[k].nesting;
    if (depth === 0) return k + 1;
  }
  return tokens.length;
}

/** A ::: container (UE6): its opening line verbatim, its content as blocks. */
function container(tokens: Token[], i: number, ctx: InlineCtx): [PMNode, number] {
  const t = tokens[i];
  const close = t.type.replace(/_open$/, '_close');
  const kind = t.type.slice('container_'.length, -'_open'.length);
  let open = `:::${t.info}`;
  if (ctx.text !== undefined && ctx.starts && t.map) {
    const a = ctx.starts[t.map[0]];
    const b = ctx.starts[t.map[0] + 1] ?? ctx.text.length;
    open = ctx.text.slice(a, b).replace(/\r?\n$/, '');
  }
  const children: PMNode[] = [];
  let j = i + 1;
  while (tokens[j] && tokens[j].type !== close) {
    const end = groupEnd(tokens, j);
    try {
      const [n, next] = block(tokens, j, ctx);
      if (next !== end) throw new Unsupported('partial');
      children.push(n);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      // a block the editor does not model stays protected, inside the container
      const range = ctx.text !== undefined && ctx.starts ? groupRange(tokens.slice(j, end), ctx.starts, ctx.text) : null;
      if (!range) throw e;
      children.push(S.node('raw_block', { source: ctx.text!.slice(range[0], range[1]), html: '', kind: tokens[j].type.replace(/_open$/, '') }));
    }
    j = end;
  }
  if (!tokens[j]) throw new Unsupported('unclosed container');
  if (!children.length) children.push(S.node('paragraph'));
  const a = t.meta?.academic as
    | { type?: string; labelText?: string; number?: number; numbered?: boolean; title?: string; dir?: string }
    | undefined;
  // the classes the preview renders it with (blocks.ts, markdown-classical.ts): same look in every view
  const words = t.info.trim().split(/\s+/);
  const classical: Record<string, string> = { matn: 'matn', sharh: 'sharh', hashiyah: 'hashiyah', page: 'classical-page' };
  const extra = words.slice(1).map((w) => w.replace(/^\./, '')).filter((w) => /^[A-Za-z][\w-]*$/.test(w));
  const cols = kind === 'columns' ? columnCount(t.info) ?? 2 : 0;
  const cls = a?.type ? `academic-block ${a.type}` : cols ? `sw-columns cols-${cols}` : classical[kind] ? [classical[kind], ...extra].join(' ') : '';
  const label = a ? [a.labelText, a.numbered ? a.number : ''].filter((x) => x !== undefined && x !== '').join(' ') : (words[0] ?? kind);
  return [S.node('container', { open, kind, label, cls, dir: a?.dir ?? null, title: a?.title ?? '' }, children), j + 1];
}

const QURAN_ONE = /^> ﴿([^﴾\n]*)﴾ \[([^:\]\n]+): (\d+)\]$/;
const QURAN_RANGE = /^> ﴿([^﴾\n]*)﴾\n> \[([^:\]\n]+): (\d+-\d+)\]$/;
const HADITH = new RegExp(`^> ${HADITH_OPENING}«([^»\\n]*)» \\[([^:\\]\\n]+): ([^\\]\\n]+)\\]$`);

/** A blockquote that is one Quran or hadith quotation, from its exact source. */
function sacredQuote(tokens: Token[], i: number, ctx: InlineCtx): [PMNode, number] | null {
  if (ctx.text === undefined || !ctx.starts) return null;
  const end = groupEnd(tokens, i);
  const range = groupRange(tokens.slice(i, end), ctx.starts, ctx.text);
  if (!range) return null;
  const src = ctx.text.slice(range[0], range[1]).replace(/\r\n/g, '\n');
  let m = QURAN_ONE.exec(src);
  if (m) return [S.node('quran', { text: m[1], sname: m[2], ayah: m[3], layout: 'one' }), end];
  m = QURAN_RANGE.exec(src);
  if (m) return [S.node('quran', { text: m[1], sname: m[2], ayah: m[3], layout: 'range' }), end];
  m = HADITH.exec(src);
  if (m) return [S.node('hadith', { text: m[1], book: m[2], number: m[3] }), end];
  return null;
}

/** A table whose cells carry `colwidth` (px of a nominal TABLE_PX table) for the given fractions. */
export function withColumnWidths(table: PMNode, fractions: number[]): PMNode {
  const map = TableMap.get(table);
  const rows: PMNode[] = [];
  // positions inside the table, as TableMap counts them (from the table's content start)
  let rowStart = 0;
  table.forEach((row) => {
    const cells: PMNode[] = [];
    let cellPos = rowStart + 1;
    row.forEach((cell) => {
      const rect = map.findCell(cellPos);
      const colwidth: number[] = [];
      for (let c = rect.left; c < rect.right; c++) colwidth.push(Math.round((fractions[c] ?? 1 / map.width) * TABLE_PX));
      cells.push(cell.type.create({ ...cell.attrs, colwidth }, cell.content, cell.marks));
      cellPos += cell.nodeSize;
    });
    rows.push(row.type.create(row.attrs, cells));
    rowStart += row.nodeSize;
  });
  return table.type.create(table.attrs, rows);
}

/** Fences the app renders as something other than code (md/parser.ts highlight). */
const SPECIAL_FENCES = new Set(['poetry', 'math', 'mermaid']);

function block(tokens: Token[], i: number, ctx: InlineCtx): [PMNode, number] {
  const t = tokens[i];
  switch (t.type) {
    case 'paragraph_open': {
      const inline = tokens[i + 1];
      if (inline?.type !== 'inline' || tokens[i + 2]?.type !== 'paragraph_close') throw new Unsupported('paragraph');
      const content = inlines(inline.children ?? [], ctx);
      // a paragraph that is only an image is a figure: the picture is edited in place (its toolbar),
      // shown with its caption; only an image whose source cannot be read stays protected
      const attrs = paragraphAttrs(t);
      if (content.length === 1 && content[0].type.name === 'raw_inline' && content[0].attrs.kind === 'image') {
        // a paragraph that is only a picture is a picture block (image-view.ts); one whose
        // source cannot be read, or that carries a paragraph style, stays protected
        const pic = !attrs.style && !attrs.extra ? pictureNode(S, String(content[0].attrs.source)) : null;
        if (!pic) throw new Unsupported('figure');
        return [pic, i + 3];
      }
      return [S.node('paragraph', attrs, content), i + 3];
    }
    case 'heading_open': {
      const inline = tokens[i + 1];
      if (inline?.type !== 'inline' || tokens[i + 2]?.type !== 'heading_close') throw new Unsupported('heading');
      return [S.node('heading', { level: Number(t.tag.slice(1)), ...paragraphAttrs(t) }, inlines(inline.children ?? [], ctx)), i + 3];
    }
    case 'bullet_list_open':
    case 'ordered_list_open': {
      const close = t.type.replace('_open', '_close');
      const items: PMNode[] = [];
      let j = i + 1;
      let tight = true;
      while (tokens[j] && tokens[j].type !== close) {
        if (tokens[j].type !== 'list_item_open') throw new Unsupported('list');
        const [item, next] = listItem(tokens, j, ctx);
        if (tokens[j + 1]?.type === 'paragraph_open' && !tokens[j + 1].hidden) tight = false;
        items.push(item);
        j = next;
      }
      const attrs =
        t.type === 'bullet_list_open'
          ? { marker: t.markup || '-', tight }
          : { order: Number(t.attrGet('start') ?? 1), delim: t.markup || '.', tight };
      return [S.node(t.type === 'bullet_list_open' ? 'bullet_list' : 'ordered_list', attrs, items), j + 1];
    }
    case 'fence': {
      // program code; special fences (poetry …) render as something else and stay protected
      const lang = t.info.trim();
      // a poem (M2): verses of one or two hemistichs
      if (lang.toLowerCase() === 'poetry') {
        const verses = parsePoem(t.content).map((v) =>
          S.node('verse', null, [v.sadr, ...(v.ajuz !== undefined ? [v.ajuz] : [])].map((h) => S.node('hemistich', null, h ? [S.text(h)] : []))),
        );
        if (!verses.length) throw new Unsupported('empty poem');
        return [S.node('poem', { fence: t.markup }, verses), i + 1];
      }
      // a calligraphy block (CL3): its fence content kept as written
      const fenceLang = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      if (fenceLang === 'calligraphy') return [S.node('calligraphy', { content: t.content.replace(/\n$/, ''), fence: t.markup }), i + 1];
      if (!/^[A-Za-z0-9_+#.-]*$/.test(lang) || SPECIAL_FENCES.has(lang.toLowerCase())) throw new Unsupported('special fence');
      const text = t.content.replace(/\n$/, '');
      return [S.node('code_block', { lang, fence: t.markup }, text ? [S.text(text)] : []), i + 1];
    }
    case 'page_break':
      return [S.node('page_break', {}), i + 1];
    case 'hr':
      return [S.node('horizontal_rule', { markup: t.markup }), i + 1];
    case 'table_open': {
      // pipe tables only: plain rows of cells with inline content
      const rows: PMNode[] = [];
      let cells: PMNode[] = [];
      let j = i + 1;
      for (; tokens[j] && tokens[j].type !== 'table_close'; j++) {
        const k = tokens[j];
        if (k.type === 'tr_open') cells = [];
        else if (k.type === 'tr_close') rows.push(S.node('table_row', null, cells));
        else if (k.type === 'th_open' || k.type === 'td_open') {
          const inline = tokens[j + 1];
          if (inline?.type !== 'inline') throw new Unsupported('table cell');
          const align = /text-align:\s*(left|center|right)/.exec(k.attrGet('style') ?? '')?.[1] ?? null;
          // merged cells (M2): `<` / `^` cells, already folded into colspan / rowspan
          const colspan = Number(k.attrGet('colspan') ?? 1);
          const rowspan = Number(k.attrGet('rowspan') ?? 1);
          cells.push(S.node(k.type === 'th_open' ? 'table_header' : 'table_cell', { align, colspan, rowspan }, inlines(inline.children ?? [], ctx)));
          j += 2; // inline, close
        } else if (!/^(thead|tbody)_(open|close)$/.test(k.type)) throw new Unsupported(k.type);
      }
      if (!rows.length) throw new Unsupported('empty table');
      const table = S.node('table', { caption: null }, rows);
      const widths = t.meta?.widths as number[] | undefined;
      const sized = widths ? withColumnWidths(table, widths) : table;
      return [widths ? sized.type.create({ ...sized.attrs, dashes: t.meta?.dashes ?? null }, sized.content) : sized, j + 1];
    }
    default:
      if (/^container_.+_open$/.test(t.type)) return container(tokens, i, ctx);
      throw new Unsupported(t.type);
    case 'blockquote_open': {
      // a Quran or hadith quotation exactly as their dialogs write it (M2)
      const quoted = sacredQuote(tokens, i, ctx);
      if (quoted) return quoted;
      const children: PMNode[] = [];
      let j = i + 1;
      while (tokens[j] && tokens[j].type !== 'blockquote_close') {
        const [n, next] = block(tokens, j, ctx);
        children.push(n);
        j = next;
      }
      if (!children.length) throw new Unsupported('empty quote');
      return [S.node('blockquote', null, children), j + 1];
    }
  }
}

function listItem(tokens: Token[], i: number, ctx: InlineCtx): [PMNode, number] {
  const children: PMNode[] = [];
  let j = i + 1;
  while (tokens[j] && tokens[j].type !== 'list_item_close') {
    const [n, next] = block(tokens, j, ctx);
    children.push(n);
    j = next;
  }
  if (children[0]?.type.name !== 'paragraph') children.unshift(S.node('paragraph'));
  // a checklist item (UE7): the parser marks it (md/structure.ts) and has taken "[ ] " off the text
  let checked: boolean | null = typeof tokens[i].meta?.task === 'boolean' ? tokens[i].meta.task : null;
  const p = children[0];
  const first = p.firstChild;
  const m = first?.isText ? /^\[([ xX])\]\s+/.exec(first.text!) : null;
  if (first && m) {
    checked = m[1] !== ' ';
    const rest = first.text!.slice(m[0].length);
    const content = rest ? p.content.replaceChild(0, S.text(rest, first.marks)) : p.content.cut(first.nodeSize);
    children[0] = p.type.create(p.attrs, content, p.marks);
  }
  return [S.node('list_item', { checked }, children), j + 1];
}

/* ── document ── */

function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1);
  return out;
}

function groupRange(group: Token[], starts: number[], text: string): [number, number] | null {
  let first = -1;
  let last = -1;
  for (const t of group) {
    if (!t.map) continue;
    if (first === -1) first = t.map[0];
    last = Math.max(last, t.map[1]);
  }
  if (first === -1) return null;
  // markdown-it-container's range stops before its closing ::: line (UE6): include it
  if (/^container_.*_open$/.test(group[0].type) && last < starts.length) {
    const lineEnd = last + 1 < starts.length ? starts[last + 1] : text.length;
    if (/^[ \t]*:{3,}[ \t]*\r?\n?$/.test(text.slice(starts[last], lineEnd))) last++;
  }
  const from = starts[first] ?? text.length;
  let to = last < starts.length ? starts[last] : text.length;
  while (to > from && (text[to - 1] === '\n' || text[to - 1] === '\r')) to--;
  return [from, to];
}

export function markdownToDoc(text: string, opts: FromMarkdownOptions = {}): WpDocument {
  const { tokens, env } = parseForEditing(text, { bibEntries: opts.bibEntries });
  const starts = lineStarts(text);
  const ctx: InlineCtx = { env, text, starts };

  // rendered HTML of each top-level block of the full document, for protected blocks
  const rendered = new Map<number, string>();
  if (opts.renderBlocks !== false) {
    const r = renderDocument(text, { bibEntries: opts.bibEntries });
    r.blockRanges.forEach((range, k) => {
      if (range) rendered.set(range[0], r.blockHtml[k]);
    });
  }

  const nodes: PMNode[] = [];
  const sources = new WeakMap<PMNode, string>();
  let cursor = 0;

  const rawFrom = (from: number, to: number, kind: string) => {
    const source = text.slice(from, to);
    // rendered HTML, sanitised lazily by the node view when it is shown (lazy-render.ts)
    const html = rendered.get(from) ?? '';
    return S.node('raw_block', { gap: text.slice(cursor, from), source, html, kind });
  };
  const add = (n: PMNode, source: string, end: number) => {
    nodes.push(n);
    sources.set(n, source);
    cursor = end;
  };

  // anything between parsed blocks (front-matter, footnote definitions …) stays as written
  const addUncovered = (until: number) => {
    const region = text.slice(cursor, until);
    const trimmed = region.trim();
    if (!trimmed) return;
    const from = cursor + region.indexOf(trimmed);
    const to = from + trimmed.length;
    const kind = cursor === 0 && trimmed.startsWith('---') ? 'frontmatter' : /^\[\^[^\]]+\]:/.test(trimmed) ? 'footnotes' : 'source';
    add(rawFrom(from, to, kind), trimmed, to);
  };

  for (const group of topLevelGroups(tokens)) {
    const range = groupRange(group, starts, text);
    if (!range || range[0] < cursor) continue; // generated (footnote list) or overlapping
    let [from] = range;
    const to = range[1];
    // a table's caption line (`جدول: …`) sits just above its rows: it belongs to the table
    let caption: string | null = null;
    const captionText = group[0].type === 'table_open' ? (group[0].meta?.caption as string | undefined) : undefined;
    if (captionText !== undefined && group[0].map && group[0].map[0] > 0) {
      const lineFrom = starts[group[0].map[0] - 1];
      const line = text.slice(lineFrom, from).replace(/\r?\n$/, '');
      // an empty caption (`جدول:` alone) is still the table's caption line
      if (lineFrom >= cursor && (captionText ? line.includes(captionText) : /^\s*(جدول|Table)\s*[:：]/i.test(line))) {
        caption = line;
        from = lineFrom;
      }
    }
    addUncovered(from);
    const source = text.slice(from, to);
    let node: PMNode;
    try {
      const [n, next] = block(group, 0, ctx);
      if (next < group.length) throw new Unsupported('trailing tokens');
      node = n.type.create({ ...n.attrs, gap: text.slice(cursor, from), ...(n.type.name === 'table' ? { caption } : {}) }, n.content, n.marks);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      node = rawFrom(from, to, group[0].type.replace(/_open$/, ''));
    }
    add(node, source, to);
  }
  addUncovered(text.length);

  const tail = text.slice(cursor);
  if (!nodes.length) nodes.push(S.node('paragraph', { gap: '' }));
  const doc = S.node('doc', { tail }, nodes);
  return { doc, sources };
}

/** The attribute block written after a paragraph or heading, or ''. */
export function blockAttributeSuffix(style: string | null, extra: { classes?: string[]; style?: string } | null): string {
  const classes = [...(style ? [style] : []), ...(extra?.classes ?? [])];
  const block = formatAttributeBlock({ classes, style: extra?.style });
  return block ? ` ${block}` : '';
}
