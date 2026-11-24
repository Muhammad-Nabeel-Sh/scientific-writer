/* ── Publishing AST: block-level nodes ── */

import type { BibEntry } from '../bibliography';
import type { PageLayout } from '../layout/page';
import type { TextStyle } from '../layout/styles';

/* ── Position metadata ── */

export interface SourcePos {
  line: number;
  col: number;
}

/* ── Inline nodes ── */

export type InlineNode =
  | TextNode
  | StrongNode
  | EmphasisNode
  | StrikethroughNode
  | InlineCodeNode
  | LinkNode
  | InlineMathNode
  | FootnoteRefNode
  | CitationNode
  | EquationRefNode
  | BlockRefNode
  | WikiLinkNode
  | LineBreakNode
  | InlineImageNode
  | StyledSpanNode;

/** `[text]{.style}` or `[text]{style="…"}` (Phase 8, F3). */
export interface StyledSpanNode {
  type: 'styledSpan';
  /** Named character styles (styles.json). */
  classes: string[];
  /** Allow-listed direct formatting (already filtered). */
  style?: string;
  children: InlineNode[];
}

/** Named paragraph styles and direct formatting on a block (`{.حاشية}` at its end). */
export interface BlockStyle {
  styles?: string[];
  inlineStyle?: string;
}

export interface TextNode {
  type: 'text';
  value: string;
}

export interface StrongNode {
  type: 'strong';
  children: InlineNode[];
}

export interface EmphasisNode {
  type: 'emphasis';
  children: InlineNode[];
}

export interface StrikethroughNode {
  type: 'strikethrough';
  children: InlineNode[];
}

export interface InlineCodeNode {
  type: 'inlineCode';
  value: string;
}

export interface LinkNode {
  type: 'link';
  url: string;
  title?: string;
  children: InlineNode[];
}

export interface InlineMathNode {
  type: 'inlineMath';
  value: string;
  /** 'rtl' for `$[rtl] … $` (exported left to right, like `$$[rtl]`). */
  dir?: 'ltr' | 'rtl';
}

export interface FootnoteRefNode {
  type: 'footnoteRef';
  id: string;
}

export interface CitationNode {
  type: 'citation';
  key: string;
}

export interface EquationRefNode {
  type: 'equationRef';
  ref: string;
  /** Resolved text, e.g. "(2)"; undefined if the label is unknown. */
  display?: string;
}

export interface BlockRefNode {
  type: 'blockRef';
  ref: string;
  /** Resolved text, e.g. "Theorem 2"; undefined if the label is unknown. */
  display?: string;
}

export interface WikiLinkNode {
  type: 'wikiLink';
  target: string;
  display?: string;
}

export interface LineBreakNode {
  type: 'lineBreak';
}

export interface InlineImageNode {
  type: 'inlineImage';
  src: string;
  alt: string;
  title?: string;
}

/* ── Block nodes ── */

export type BlockNode =
  | HeadingNode
  | ParagraphNode
  | ThematicBreakNode
  | PageBreakNode
  | CodeBlockNode
  | BlockquoteNode
  | ListNode
  | ListItemNode
  | ImageFigureNode
  | TableNode
  | MathBlockNode
  | FootnoteDefinitionNode
  | PoetryNode
  | AcademicBlockNode
  | MatnNode
  | ColumnsNode
  | SharhNode
  | HashiyahNode
  | HtmlBlockNode
  | FigureGroupNode
  | CalligraphyNode;

export interface HeadingNode extends BlockStyle {
  type: 'heading';
  level: number;
  children: InlineNode[];
  id?: string;
}

export interface ParagraphNode extends BlockStyle {
  type: 'paragraph';
  children: InlineNode[];
}

/** Image size and placement (md/image-attrs.ts). */
export interface ImageLook {
  width?: number;
  place?: 'start' | 'center' | 'end';
  wrap?: boolean;
  frame?: boolean;
  crop?: [number, number, number, number];
  label?: string;
}

export interface ThematicBreakNode {
  type: 'thematicBreak';
}

/** A page break (M2). */
export interface PageBreakNode {
  type: 'pageBreak';
}

export interface CodeBlockNode {
  type: 'codeBlock';
  language?: string;
  value: string;
}

export interface BlockquoteNode {
  type: 'blockquote';
  children: BlockNode[];
}

export interface ListNode {
  type: 'list';
  ordered: boolean;
  start?: number;
  tight: boolean;
  items: ListItemNode[];
}

export interface ListItemNode {
  type: 'listItem';
  checked?: boolean;
  children: BlockNode[];
}

export interface ImageFigureNode {
  type: 'imageFigure';
  src: string;
  alt: string;
  title?: string;
  caption?: string;
  id?: string;
  number?: number;
  /** Size, placement, wrapping, when the author set them. */
  look?: ImageLook;
}

export interface TableNode {
  type: 'table';
  header: TableRowNode[];
  body: TableRowNode[];
  caption?: string;
  id?: string;
  number?: number;
  /** Relative column widths (fractions), when the author set them. */
  widths?: number[];
}

export interface TableRowNode {
  type: 'tableRow';
  cells: TableCellNode[];
}

export interface TableCellNode {
  type: 'tableCell';
  children: InlineNode[];
  align?: 'left' | 'center' | 'right';
  /** Merged cells (M2): how many columns / rows this cell covers. */
  colspan?: number;
  rowspan?: number;
}

export interface MathBlockNode {
  type: 'mathBlock';
  value: string;
  label?: string;
  id?: string;
  number?: number;
  /** 'rtl' for `$$[rtl]` equations (Arabic notation). */
  dir?: 'ltr' | 'rtl';
}

export interface FootnoteDefinitionNode {
  type: 'footnoteDefinition';
  id: string;
  children: BlockNode[];
}

export interface PoetryNode {
  type: 'poetry';
  verses: PoetryVerse[];
}

export interface PoetryVerse {
  sadr: string;
  ajuz?: string;
}

/**
 * A calligraphy block (CL3, ```calligraphy). `svg` is the drawn composition
 * when the engine had the font loaded (prepareCalligraphy() before export);
 * without it exporters set the text in the font.
 */
export interface CalligraphyNode {
  type: 'calligraphy';
  /** The fence's content as written (canonical Markdown keeps it). */
  source: string;
  spec: import('../calligraphy/spec').CalligraphySpec;
  svg?: string;
  /** The font's family name (for text fallbacks). */
  family?: string;
}

export interface AcademicBlockNode {
  type: 'academicBlock';
  blockType: string;
  label?: string;
  id?: string;
  number?: number;
  children: BlockNode[];
}

/** A section set in columns (md/columns.ts). */
export interface ColumnsNode {
  type: 'columns';
  count: number;
  children: BlockNode[];
}

export interface MatnNode {
  type: 'matn';
  children: BlockNode[];
}

export interface SharhNode {
  type: 'sharh';
  children: BlockNode[];
}

export interface HashiyahNode {
  type: 'hashiyah';
  children: BlockNode[];
}

export interface HtmlBlockNode {
  type: 'htmlBlock';
  value: string;
}

export interface FigureGroupNode {
  type: 'figureGroup';
  kind: 'image' | 'table' | 'equation';
  children: [ImageFigureNode | TableNode | MathBlockNode];
  caption?: string;
  id?: string;
  number?: number;
}

/* ── Document metadata ── */

export interface DocumentMeta {
  title?: string;
  author?: string;
  date?: string;
  lang?: string;
  direction?: 'rtl' | 'ltr';
  /** The app's digit style; used by the LaTeX exporter for polyglossia numerals. */
  digitStyle?: 'auto' | 'eastern' | 'western';
  /** Arabic text font family for XeLaTeX; defaults to Amiri. */
  arabicFont?: string;
  /** Page model in effect (Phase 8, F4); exporters fall back to A4 when absent. */
  layout?: PageLayout;
  /** Named styles in effect (F3). */
  styles?: TextStyle[];
  /** Layout preset id from front-matter (`layout: sharh-mamzouj`). */
  layoutPreset?: string;
  [key: string]: unknown;
}

/* ── Document model ── */

export interface DocumentModel {
  meta: DocumentMeta;
  blocks: BlockNode[];
  bibEntries: BibEntry[];
  errors: string[];
}
