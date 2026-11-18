/**
 * The word processor's document model (Phase 8.2, Editor mode).
 *
 * Editable: paragraphs, headings, bullet/ordered lists, blockquotes, and the
 * inline formatting Markdown has (bold, italic, strikethrough, code, links)
 * plus named character styles and suggested changes (CriticMarkup).
 *
 * Protected (atoms, shown rendered, edited in Writer mode): everything else —
 * formulas, tables, code blocks, poetry, theorem boxes, footnote definitions,
 * images, citations, cross-references, footnote marks, glosses, raw HTML.
 * Each atom keeps its exact Markdown source, so it is written back unchanged.
 *
 * Every top-level block also keeps `gap`: the exact text that separated it
 * from the block before (one newline in this app = new paragraph), so the
 * note's layout survives a round trip.
 */
import { Schema, type NodeSpec, type MarkSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

const gap = { gap: { default: '\n\n' } };

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+', attrs: { tail: { default: '' } } },

  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: { ...gap, style: { default: null }, extra: { default: null } },
    parseDOM: [{ tag: 'p' }],
    toDOM: (n) => ['p', { dir: 'auto', ...(n.attrs.style ? { class: n.attrs.style } : {}) }, 0],
  },

  heading: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: { ...gap, level: { default: 1 }, style: { default: null }, extra: { default: null } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
    toDOM: (n) => [`h${n.attrs.level}`, { dir: 'auto', ...(n.attrs.style ? { class: n.attrs.style } : {}) }, 0],
  },

  blockquote: {
    group: 'block',
    content: 'block+',
    defining: true,
    attrs: { ...gap },
    parseDOM: [{ tag: 'blockquote' }],
    toDOM: () => ['blockquote', { dir: 'auto' }, 0],
  },

  bullet_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { ...gap, marker: { default: '-' }, tight: { default: true } },
    parseDOM: [{ tag: 'ul' }],
    toDOM: () => ['ul', { dir: 'auto' }, 0],
  },

  ordered_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { ...gap, order: { default: 1 }, delim: { default: '.' }, tight: { default: true } },
    parseDOM: [{ tag: 'ol', getAttrs: (d) => ({ order: Number((d as HTMLElement).getAttribute('start') ?? 1) }) }],
    toDOM: (n) => ['ol', { dir: 'auto', ...(n.attrs.order !== 1 ? { start: n.attrs.order } : {}) }, 0],
  },

  list_item: {
    content: 'paragraph block*',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM: () => ['li', { dir: 'auto' }, 0],
  },

  /** A protected block: its Markdown source verbatim, shown rendered. */
  raw_block: {
    group: 'block',
    atom: true,
    selectable: true,
    attrs: { ...gap, source: { default: '' }, html: { default: '' }, kind: { default: 'block' } },
    toDOM: (n) => ['div', { class: `wp-raw wp-raw-${n.attrs.kind}`, 'data-kind': n.attrs.kind }],
  },

  text: { group: 'inline' },

  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM: () => ['br'],
  },

  /** A protected inline item (formula, citation, footnote mark …): source verbatim, shown rendered. */
  raw_inline: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    attrs: { source: { default: '' }, kind: { default: 'raw' }, display: { default: '' }, dir: { default: null } },
    toDOM: (n) => ['span', { class: `wp-atom wp-atom-${n.attrs.kind}` }],
  },
};

/*
 * Tables (SP1): Markdown pipe tables, edited as tables (prosemirror-tables).
 * Cells hold one line of text with inline formatting (pipe tables cannot hold
 * paragraphs); `align` is the column alignment from the delimiter row. The
 * table keeps its caption line (`جدول: …`) verbatim. Tables Markdown cannot
 * express (merged cells, HTML tables) stay protected blocks.
 */
const tableSpecs = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (dom) => (dom as HTMLElement).style.textAlign || null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `text-align: ${value}`;
      },
    },
  },
});
nodes.table = {
  ...tableSpecs.table,
  attrs: { ...gap, caption: { default: null } },
  toDOM: (n) =>
    n.attrs.caption
      ? ['table', { class: 'wp-table', dir: 'auto' }, ['caption', { contenteditable: 'false' }, n.attrs.caption], ['tbody', 0]]
      : ['table', { class: 'wp-table', dir: 'auto' }, ['tbody', 0]],
};
nodes.table_row = tableSpecs.table_row;
nodes.table_cell = { ...tableSpecs.table_cell, toDOM: (n) => ['td', { dir: 'auto', ...(n.attrs.align ? { style: `text-align: ${n.attrs.align}` } : {}) }, 0] };
nodes.table_header = { ...tableSpecs.table_header, toDOM: (n) => ['th', { dir: 'auto', ...(n.attrs.align ? { style: `text-align: ${n.attrs.align}` } : {}) }, 0] };

const marks: Record<string, MarkSpec> = {
  strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
  em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
  strike: { parseDOM: [{ tag: 's' }, { tag: 'del:not(.sw-del)' }], toDOM: () => ['s', 0] },
  code: { excludes: '_', parseDOM: [{ tag: 'code' }], toDOM: () => ['code', { dir: 'ltr' }, 0] },
  link: {
    attrs: { href: { default: '' }, title: { default: null } },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: (d) => ({ href: (d as HTMLElement).getAttribute('href') }) }],
    toDOM: (m) => ['a', { href: m.attrs.href, ...(m.attrs.title ? { title: m.attrs.title } : {}) }, 0],
  },
  /** A named character style ([text]{.name}); `extra` keeps other attributes found in the source. */
  char_style: {
    attrs: { name: { default: '' }, extra: { default: null } },
    excludes: 'char_style',
    toDOM: (m) => ['span', { class: m.attrs.name }, 0],
  },
  /** Suggested insertion / deletion (CriticMarkup {++ ++} / {-- --}). */
  ins: { inclusive: true, excludes: 'del', toDOM: () => ['ins', { class: 'sw-ins' }, 0] },
  del: { inclusive: false, excludes: 'ins', toDOM: () => ['del', { class: 'sw-del' }, 0] },
};

export const wpSchema = new Schema({ nodes, marks });
