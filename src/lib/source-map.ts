/**
 * Source map between the rendered preview and the Markdown source (Phase 8, F2).
 *
 * Every preview block wrapper carries `data-src-from/to` (preview-blocks.ts).
 * Inside a block, the visible text is aligned with the block's source slice:
 * a greedy forward match that skips markup (`**`, `[`, `](url)` …) and
 * accepts the renderer's substitutions (Arabic-Indic digits, typographic
 * quotes, whitespace). Formulas (`.katex`) are atomic: the k-th formula in a
 * block maps to the k-th math range of its source.
 *
 *   viewToSource(root, node, offset, text) → position in `text`
 *   sourceToView(root, pos, text)          → { node, offset } in the preview
 *
 * This is what lets the modes (F1) keep the reading position and the
 * selection, and what Editor mode will format through (ED1).
 */
import { findMathRanges } from './editor/math-ranges';

/* ── alignment ── */

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXT_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

function canonical(c: string): string {
  if (/\s/.test(c)) return ' ';
  const ai = ARABIC_INDIC.indexOf(c);
  if (ai !== -1) return String(ai);
  const ei = EXT_ARABIC_INDIC.indexOf(c);
  if (ei !== -1) return String(ei);
  if ('“”„«»'.includes(c)) return '"';
  if ('‘’‚'.includes(c)) return "'";
  if (c === '–' || c === '—') return '-';
  return c;
}

/** How far ahead a visible character may be found in the source (markup, URLs). */
const WINDOW = 400;

/**
 * For each visible character, its index in `source` (or -1 when it was
 * generated, e.g. a footnote number or a list marker). Monotonic.
 */
export function alignText(source: string, visible: string): Int32Array {
  const map = new Int32Array(visible.length).fill(-1);
  let j = 0;
  for (let i = 0; i < visible.length; i++) {
    const c = canonical(visible[i]);
    const limit = Math.min(source.length, j + WINDOW);
    let k = j;
    while (k < limit && canonical(source[k]) !== c) k++;
    if (k < limit) {
      map[i] = k;
      j = k + 1;
    }
  }
  return map;
}

/**
 * The block's source with formulas blanked out (same length): their TeX is
 * not visible text, and letters in it (\jaa س) must not attract the
 * alignment of the prose that follows.
 */
function maskMath(slice: string): string {
  let out = '';
  let last = 0;
  for (const r of findMathRanges(slice)) {
    out += slice.slice(last, r.from) + '\u0000'.repeat(r.to - r.from);
    last = r.to;
  }
  return out + slice.slice(last);
}

/* ── visible text of a block ── */

interface TextPiece {
  node: Text;
  /** Offset of this node's first character in the block's visible text. */
  start: number;
}

/** Elements whose text is not prose: formulas (atomic), ⚠ markers, MathML. */
function isOpaque(el: Element): boolean {
  return el.classList.contains('katex') || el.classList.contains('sw-math-issue') || el.tagName === 'math';
}

function collect(block: Element): { text: string; pieces: TextPiece[]; formulas: Element[] } {
  const pieces: TextPiece[] = [];
  const formulas: Element[] = [];
  let text = '';
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        pieces.push({ node: c as Text, start: text.length });
        text += (c as Text).data;
      } else if (c.nodeType === 1) {
        const el = c as Element;
        if (isOpaque(el)) {
          if (el.classList.contains('katex')) formulas.push(el);
          continue;
        }
        walk(el);
      }
    }
  };
  walk(block);
  return { text, pieces, formulas };
}

function blockOf(node: Node, root: Element): HTMLElement | null {
  let n: Node | null = node;
  while (n && n !== root) {
    if (n.nodeType === 1 && (n as HTMLElement).dataset?.srcFrom !== undefined) return n as HTMLElement;
    n = n.parentNode;
  }
  return null;
}

function range(block: HTMLElement): [number, number] {
  return [Number(block.dataset.srcFrom), Number(block.dataset.srcTo)];
}

/* ── block-level helpers (Editor mode, ED1/ED2) ── */

/** The block wrapper (with data-src-from/to) holding `node`, if any. */
export function blockElementOf(root: Element, node: Node): HTMLElement | null {
  return blockOf(node, root);
}

/** A block's visible text, as the source map sees it (formulas and ⚠ markers excluded). */
export function blockVisibleText(el: Element): string {
  return collect(el).text;
}

export interface BlockAlignment {
  from: number;
  to: number;
  visible: string;
  /** visible[i] → index in text.slice(from, to), or -1 for generated text. */
  map: Int32Array;
}

/** Source range, visible text and alignment of a block, for in-place editing. */
export function blockAlignment(block: HTMLElement, text: string): BlockAlignment {
  const [from, to] = range(block);
  const visible = collect(block).text;
  return { from, to, visible, map: alignText(maskMath(text.slice(from, to)), visible) };
}

/** Canonical form for comparing visible texts (digits, quotes, spaces). */
export function canonicalText(s: string): string {
  return Array.from(s, canonical).join('').replace(/\s+/g, ' ').trim();
}

/* ── view → source ── */

/** Position in `text` for a point in the preview (null outside mapped blocks). */
export function viewToSource(root: Element, node: Node, offset: number, text: string): number | null {
  const block = blockOf(node, root);
  if (!block) return null;
  const [from, to] = range(block);
  const slice = text.slice(from, to);
  // inside a formula: the start of its source
  const formula = (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest('.katex');
  const { text: visible, pieces, formulas } = collect(block);
  if (formula && block.contains(formula)) {
    const k = formulas.indexOf(formula);
    const math = findMathRanges(slice);
    return k >= 0 && math[k] ? from + math[k].contentFrom : from;
  }
  // visible offset of (node, offset)
  let vis = -1;
  if (node.nodeType === 3) {
    const p = pieces.find((x) => x.node === node);
    if (p) vis = p.start + Math.min(offset, (node as Text).length);
  } else {
    // element + child index: the first text at or after that child
    const child = node.childNodes[offset] ?? null;
    if (child) {
      const after = pieces.find((p) => child === p.node || child.contains(p.node) || child.compareDocumentPosition(p.node) & 4);
      vis = after ? after.start : visible.length;
    } else {
      // offset == child count: just after the element's own last text
      const inside = pieces.filter((p) => node.contains(p.node));
      const last = inside[inside.length - 1];
      const next = pieces.find((p) => node.compareDocumentPosition(p.node) & 4 && !node.contains(p.node));
      vis = last ? last.start + last.node.length : next ? next.start : visible.length;
    }
  }
  if (vis < 0) return from;
  const map = alignText(maskMath(slice), visible);
  // nearest mapped character at or before, then step past it
  for (let i = Math.min(vis, map.length) - 1; i >= 0; i--) {
    if (map[i] >= 0) return from + map[i] + (i < vis ? 1 : 0);
  }
  return from;
}

/* ── source → view ── */

export interface ViewPoint {
  node: Node;
  offset: number;
  block: HTMLElement;
}

/** The preview point for a source position (block start when not mappable). */
export function sourceToView(root: Element, pos: number, text: string): ViewPoint | null {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-src-from]'));
  let block: HTMLElement | undefined;
  for (const b of blocks) {
    const [from, to] = range(b);
    if (pos >= from && pos <= to) {
      block = b;
      break;
    }
    if (from > pos) {
      block = b; // in a gap between blocks: the next block
      break;
    }
  }
  block ??= blocks[blocks.length - 1];
  if (!block) return null;
  const [from, to] = range(block);
  const { text: visible, pieces } = collect(block);
  if (!pieces.length) return { node: block, offset: 0, block };
  const map = alignText(maskMath(text.slice(from, to)), visible);
  const rel = pos - from;
  let vis = visible.length;
  for (let i = 0; i < map.length; i++) {
    if (map[i] >= rel) {
      vis = i;
      break;
    }
  }
  // the text node holding visible index `vis`
  let piece = pieces[pieces.length - 1];
  for (const p of pieces) {
    if (p.start + p.node.length >= vis) {
      piece = p;
      break;
    }
  }
  return { node: piece.node, offset: Math.max(0, Math.min(piece.node.length, vis - piece.start)), block };
}

/** The source position of the top of the visible preview area (scroll sync). */
export function topVisibleSource(root: HTMLElement, scroller: HTMLElement): number | null {
  const top = scroller.getBoundingClientRect().top;
  for (const b of root.querySelectorAll<HTMLElement>('[data-src-from]')) {
    // short notes use display: contents wrappers, which have no box of their own
    const box = getComputedStyle(b).display === 'contents' ? b.firstElementChild : b;
    if (!box) continue;
    if (box.getBoundingClientRect().bottom > top + 4) return Number(b.dataset.srcFrom);
  }
  return null;
}

/** Screen box of a block wrapper (display: contents wrappers: from their children). */
function blockBox(b: HTMLElement): { top: number; bottom: number } | null {
  if (getComputedStyle(b).display !== 'contents') {
    const r = b.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  }
  const first = b.firstElementChild;
  const last = b.lastElementChild;
  if (!first || !last) return null;
  return { top: first.getBoundingClientRect().top, bottom: last.getBoundingClientRect().bottom };
}

/**
 * Scroll `scroller` so that source position `pos` is at its top, placed
 * proportionally inside its block (the preview following the editor, WR3).
 * Returns false when there is no mapped block.
 */
export function followSource(root: HTMLElement, scroller: HTMLElement, pos: number): boolean {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-src-from]'));
  if (!blocks.length) return false;
  let target = blocks[blocks.length - 1];
  let fraction = 1;
  for (const b of blocks) {
    const from = Number(b.dataset.srcFrom);
    const to = Number(b.dataset.srcTo);
    if (pos < from) {
      target = b;
      fraction = 0;
      break;
    }
    if (pos <= to) {
      target = b;
      fraction = to > from ? (pos - from) / (to - from) : 0;
      break;
    }
  }
  const box = blockBox(target);
  if (!box) return false;
  const y = box.top + fraction * (box.bottom - box.top);
  scroller.scrollTop += y - scroller.getBoundingClientRect().top;
  return true;
}

/** Scroll the preview so the block holding source position `pos` is at the top. */
export function scrollPreviewTo(root: HTMLElement, pos: number, text: string): void {
  const point = sourceToView(root, pos, text);
  if (!point) return;
  const target = getComputedStyle(point.block).display === 'contents' ? point.block.firstElementChild : point.block;
  (target as HTMLElement | null)?.scrollIntoView({ block: 'start' });
}
