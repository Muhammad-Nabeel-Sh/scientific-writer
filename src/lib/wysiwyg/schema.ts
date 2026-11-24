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
import { t } from '$lib/i18n';
import { withPictureNode } from './image-view';

/** How the hadith dialog opens a quotation (hadith.ts formatHadithInsert). */
export const HADITH_OPENING = 'قَالَ رَسُولُ اللَّهِ ﷺ: ';

const gap = { gap: { default: '\n\n' } };

/** A paragraph's classes: its style and the ones beside it (alignment …). */
function blockClass(attrs: { style?: string | null; extra?: { classes?: string[] } | null }): { class?: string } {
  const classes = [attrs.style, ...(attrs.extra?.classes ?? [])].filter(Boolean);
  return classes.length ? { class: classes.join(' ') } : {};
}

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+', attrs: { tail: { default: '' } } },

  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: { ...gap, style: { default: null }, extra: { default: null } },
    // a pasted paragraph keeps a named style it matched by name (paste.ts, UE11)
    parseDOM: [{ tag: 'p', getAttrs: (d) => ({ style: (d as HTMLElement).getAttribute('data-wp-style') || null }) }],
    toDOM: (n) => ['p', { dir: 'auto', ...blockClass(n.attrs) }, 0],
  },

  heading: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: { ...gap, level: { default: 1 }, style: { default: null }, extra: { default: null } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
    toDOM: (n) => [`h${n.attrs.level}`, { dir: 'auto', ...blockClass(n.attrs) }, 0],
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
    /** Checklists (UE7): null for an ordinary item, true/false for a task. */
    attrs: { checked: { default: null } },
    parseDOM: [{ tag: 'li' }],
    toDOM: (n) => ['li', { dir: 'auto', ...(n.attrs.checked !== null ? { class: 'wp-task', 'data-checked': String(n.attrs.checked) } : {}) }, 0],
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
 * UE6: a ::: container (theorem, definition, example, matn, sharh, page …).
 * The opening line is kept verbatim (`::: نظرية {#pyth} عنوان`, `:::matn .chapter`);
 * the content is ordinary editable blocks; `label` is the heading shown above it.
 */
nodes.container = {
  group: 'block',
  content: 'block+',
  defining: true,
  /**
   * `cls`: the classes the preview gives it (`academic-block theorem`, `matn chapter` …),
   * so the editor shows it exactly as the preview does; `dir`, `title` for academic blocks.
   */
  attrs: {
    ...gap,
    open: { default: ':::' },
    kind: { default: '' },
    label: { default: '' },
    cls: { default: '' },
    dir: { default: null },
    title: { default: '' },
  },
  toDOM: (n) => ['div', { class: n.attrs.cls || `wp-container wp-container-${n.attrs.kind}`, dir: n.attrs.dir ?? 'auto' }, 0],
};

/* UE5: code (``` fences; the `poetry` fence stays a protected block) and dividers (---) */
nodes.code_block = {
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  attrs: { ...gap, lang: { default: '' }, fence: { default: '```' } },
  parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
  // the same classes as the preview's <code>, so the highlight theme applies (code-highlight.ts colours it)
  toDOM: (n) => [
    'pre',
    { class: 'wp-code', dir: 'ltr', ...(n.attrs.lang ? { 'data-lang': n.attrs.lang } : {}) },
    ['code', { class: n.attrs.lang ? `hljs language-${n.attrs.lang}` : 'hljs' }, 0],
  ],
};
nodes.horizontal_rule = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { ...gap, markup: { default: '---' } },
  parseDOM: [{ tag: 'hr' }],
  toDOM: () => ['hr', { class: 'wp-hr' }],
};

/*
 * M2: a poem (the ```poetry fence): verses of one or two hemistichs (sadr and
 * ʿajuz), plain text as in the preview, laid out with the preview's classes.
 */
nodes.poem = {
  group: 'block',
  content: 'verse+',
  defining: true,
  attrs: { ...gap, fence: { default: '```' } },
  toDOM: () => ['div', { class: 'arabic-poem wp-poem', dir: 'rtl' }, 0],
};
nodes.verse = {
  content: 'hemistich hemistich?',
  defining: true,
  toDOM: (n) => ['div', { class: n.childCount === 1 ? 'poem-verse single' : 'poem-verse' }, 0],
};
nodes.hemistich = {
  content: 'text*',
  marks: '',
  toDOM: (n) => ['span', { class: 'wp-hemistich', dir: 'rtl' }, 0],
};

/*
 * M2: a Quran quotation and a hadith, as inserted by their dialogs. Their
 * text is protected (an atom): it can be moved or deleted, not mistyped. The
 * Quran text is checked against the Tanzil text when shown.
 */
nodes.quran = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { ...gap, text: { default: '' }, sname: { default: '' }, ayah: { default: '' }, layout: { default: 'one' } },
  toDOM: (n) => ['blockquote', { class: 'wp-quran', dir: 'rtl' }, ['p', `﴿${n.attrs.text}﴾ [${n.attrs.sname}: ${n.attrs.ayah}]`]],
};
nodes.hadith = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { ...gap, text: { default: '' }, book: { default: '' }, number: { default: '' } },
  toDOM: (n) => ['blockquote', { class: 'wp-hadith', dir: 'rtl' }, ['p', `${HADITH_OPENING}«${n.attrs.text}» [${n.attrs.book}: ${n.attrs.number}]`]],
};

/*
 * CL3: a calligraphy block (the ```calligraphy fence, $lib/calligraphy/spec.ts).
 * `content` is the fence's content as written (settings, `---`, the text);
 * it is drawn by the calligraphy engine and edited in its dialog.
 */
nodes.calligraphy = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { ...gap, content: { default: '' }, fence: { default: '```' } },
  toDOM: () => ['figure', { class: 'calligraphy-block wp-calligraphy' }],
};

/* M2: a page break (`\pagebreak`): the next block starts a new page */
nodes.page_break = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { ...gap },
  parseDOM: [{ tag: 'div.page-break' }],
  toDOM: () => ['div', { class: 'page-break wp-page-break', contenteditable: 'false', 'data-label': t('document.pageBreak') }],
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
  // dashes: the delimiter row's dash counts as written (kept while the widths are unchanged)
  attrs: { ...gap, caption: { default: null }, dashes: { default: null } },
  toDOM: (n) =>
    n.attrs.caption
      ? ['table', { class: 'wp-table', dir: 'auto' }, ['caption', { contenteditable: 'false' }, n.attrs.caption], ['tbody', 0]]
      : ['table', { class: 'wp-table', dir: 'auto' }, ['tbody', 0]],
};
nodes.table_row = tableSpecs.table_row;
/** A cell's DOM attributes: its spans (merged cells), its width, its alignment. */
function cellAttrs(n: { attrs: Record<string, any> }): Record<string, string> {
  const a: Record<string, string> = { dir: 'auto' };
  if (n.attrs.colspan > 1) a.colspan = String(n.attrs.colspan);
  if (n.attrs.rowspan > 1) a.rowspan = String(n.attrs.rowspan);
  if (n.attrs.colwidth) a['data-colwidth'] = n.attrs.colwidth.join(',');
  if (n.attrs.align) a.style = `text-align: ${n.attrs.align}`;
  return a;
}
nodes.table_cell = { ...tableSpecs.table_cell, toDOM: (n) => ['td', cellAttrs(n), 0] };
nodes.table_header = { ...tableSpecs.table_header, toDOM: (n) => ['th', cellAttrs(n), 0] };

function suggestionTitle(a: { author?: string | null; date?: string | null }): Record<string, string> {
  const t = [a.author, a.date].filter(Boolean).join(' · ');
  return t ? { title: t } : {};
}

/** The reviewer's name for suggestions (set in the inspector's review tab), or null. */
export function suggestionAuthor(): string | null {
  try {
    return localStorage.getItem('sw_author') || null;
  } catch {
    return null;
  }
}

/** Attributes of a suggestion made now. */
export function suggestionAttrs(): { author: string | null; date: string } {
  return { author: suggestionAuthor(), date: new Date().toISOString().slice(0, 10) };
}

const marks: Record<string, MarkSpec> = {
  // pasted HTML (UE11): Google Docs wraps everything in <b style="font-weight:normal">;
  // bold and italic also come as font-weight / font-style on spans
  strong: {
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b', getAttrs: (n) => (n as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d\d)$/.test(v as string) && null },
    ],
    toDOM: () => ['strong', 0],
  },
  em: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
    toDOM: () => ['em', 0],
  },
  strike: { parseDOM: [{ tag: 's' }, { tag: 'del:not(.sw-del)' }], toDOM: () => ['s', 0] },
  code: { excludes: '_', parseDOM: [{ tag: 'code' }], toDOM: () => ['code', { dir: 'ltr' }, 0] },
  link: {
    attrs: { href: { default: '' }, title: { default: null } },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: (d) => ({ href: (d as HTMLElement).getAttribute('href') }) }],
    toDOM: (m) => ['a', { href: m.attrs.href, ...(m.attrs.title ? { title: m.attrs.title } : {}) }, 0],
  },
  /**
   * Named character styles ([text]{.name .other}): `name` is the first, `extra.classes`
   * the others (several styles can apply at once, M2); `extra.style` direct formatting.
   */
  char_style: {
    attrs: { name: { default: '' }, extra: { default: null } },
    excludes: 'char_style',
    toDOM: (m) => ['span', { class: [m.attrs.name, ...(m.attrs.extra?.classes ?? [])].join(' ') }, 0],
  },
  /** Underline (M2): a mark of its own, written as the `تسطير` character style. */
  underline: {
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration', getAttrs: (v) => /underline/.test(v as string) && null }],
    toDOM: () => ['u', 0],
  },
  /** Suggested insertion / deletion (CriticMarkup {++ ++} / {-- --}). */
  // M2: who suggested it and on what day (kept in the document; CriticMarkup has no place for it)
  ins: { inclusive: true, excludes: 'del', attrs: { author: { default: null }, date: { default: null } }, toDOM: (m) => ['ins', { class: 'sw-ins', ...suggestionTitle(m.attrs) }, 0] },
  del: { inclusive: false, excludes: 'ins', attrs: { author: { default: null }, date: { default: null } }, toDOM: (m) => ['del', { class: 'sw-del', ...suggestionTitle(m.attrs) }, 0] },
};

/** The underline style's name: underline is written as this character style (M2). */
export const UNDERLINE_CLASS = 'تسطير';

// pictures: prosemirror-image-plugin's `image` block (image-view.ts)
const base = new Schema({ nodes, marks });
export const wpSchema = new Schema({ nodes: withPictureNode(base.spec.nodes), marks: base.spec.marks });
