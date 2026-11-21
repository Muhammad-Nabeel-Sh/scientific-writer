/**
 * The block paginator (PB1/PB2): cuts the rendered document into pages from
 * the measured height of each top-level block. Pure arithmetic, so it is
 * fast and testable; the paged view measures, this decides.
 *
 * Rules:
 *  - blocks are never split (a verse, an āyah, a table stays whole, PB4);
 *    a block taller than a page gets a page of its own and is reported
 *  - a heading is kept with the block after it
 *  - a chapter (level-1 heading) starts a new page, on a recto ("odd")
 *    page when the layout asks, leaving a blank page before it if needed
 *  - a block's footnotes take room at the bottom of the page it is on
 */

export interface BlockBox {
  /** Height of the block in the page's content width (px). */
  height: number;
  /** 1–6 for headings (never split). */
  heading?: number;
  /** A table's header row height: repeated at the top of each page the table continues on. */
  repeatHeader?: number;
  /** A page break (M2): the next block starts a new page. */
  pageBreak?: boolean;
  /** Total height of the footnotes referenced in this block (px). */
  notes?: number;
  /**
   * Where the block may be cut across pages: offsets from its top (px), at
   * line or table-row bottoms, ascending. A function is asked only when a cut
   * is needed (measuring lines is costly). None: the block is never split.
   */
  breaks?: number[] | (() => number[]);
}

export interface Page {
  /** Blocks [first, end) on this page; empty for a blank page. */
  first: number;
  end: number;
  /** The page starts this far into block `first` (it began on the page before). */
  startOffset?: number;
  /** The page ends this far into block `end - 1` (it continues on the next page). */
  endOffset?: number;
  /** A deliberately blank page (before a chapter that must start on a recto). */
  blank?: boolean;
  /** Footnote height used on this page. */
  notes: number;
}

export interface PaginateOptions {
  /** Content height of a page (px). */
  pageHeight: number;
  chapterStart?: 'any' | 'odd';
  /** Room taken by the footnote separator when a page has footnotes (px). */
  noteSeparator?: number;
}

export interface Pagination {
  pages: Page[];
  /** Blocks taller than a page that could not be split (they overflow their page). */
  overfull: number[];
}

/** The last allowed cut after `from` that keeps at most `room` px on this page; null when none. */
function cutPoint(b: BlockBox, from: number, room: number): number | null {
  if (!b.breaks || b.heading) return null;
  const breaks = typeof b.breaks === 'function' ? (b.breaks = b.breaks()) : b.breaks;
  let best: number | null = null;
  for (const br of breaks) {
    if (br <= from) continue;
    if (br - from > room) break;
    best = br;
  }
  // nothing to carry over: not a cut
  return best !== null && best < b.height - 0.5 ? best : null;
}

export function paginate(boxes: BlockBox[], opts: PaginateOptions): Pagination {
  const H = opts.pageHeight;
  const sep = opts.noteSeparator ?? 12;
  const pages: Page[] = [];
  const overfull: number[] = [];
  let page: Page = { first: 0, end: 0, notes: 0 };
  let used = 0;

  const close = () => {
    pages.push(page);
    page = { first: page.end, end: page.end, notes: 0 };
    used = 0;
  };
  const fresh = () => used === 0 && page.notes === 0;
  const room = (notes: number) => H - used - page.notes - notes - (page.notes + notes > 0 ? sep : 0);

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    let notesLeft = b.notes ?? 0;

    // a chapter starts a new page (on a recto when asked)
    if (b.heading === 1 && !fresh()) close();
    if (b.heading === 1 && opts.chapterStart === 'odd' && pages.length % 2 === 1) {
      pages.push({ first: i, end: i, blank: true, notes: 0 });
      page = { first: i, end: i, notes: 0 };
    }

    // a page break (M2) ends the page; at the top of a page it adds no blank page
    if (b.pageBreak) {
      page.end = i + 1;
      if (!fresh()) close();
      continue;
    }

    // a heading goes with the block after it
    if (b.heading && !fresh() && i + 1 < boxes.length && b.height + Math.min(boxes[i + 1].height, H / 3) > room(notesLeft)) close();

    // place the block, cutting it at line / row bottoms when it does not fit (PB2)
    let carry = 0;
    for (;;) {
      // a table continued from the page before shows its header row again
      const head = carry > 0 ? (b.repeatHeader ?? 0) : 0;
      const rest = b.height - carry + head;
      if (rest <= room(notesLeft)) {
        page.end = i + 1;
        used += rest;
        page.notes += notesLeft;
        break;
      }
      const cut = cutPoint(b, carry, room(notesLeft) - head);
      if (cut !== null) {
        // this page takes the block down to `cut`; the rest goes on the next page
        page.end = i + 1;
        page.endOffset = cut;
        page.notes += notesLeft;
        notesLeft = 0;
        close();
        page.first = i;
        page.startOffset = cut;
        carry = cut;
        continue;
      }
      if (!fresh()) {
        close();
        continue;
      }
      // an empty page and no line fits: it overflows
      overfull.push(i);
      page.end = i + 1;
      used += rest;
      page.notes += notesLeft;
      break;
    }
  }
  if (page.end > page.first || pages.length === 0) pages.push(page);
  return { pages, overfull };
}

/** The first page holding block `index` (for page-number references and the outline). */
export function pageOfBlock(pages: Page[], index: number): number {
  let lo = 0;
  let hi = pages.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = pages[mid];
    if (index < p.first) hi = mid - 1;
    else if (index >= p.end) lo = mid + 1;
    else {
      found = mid; // a split block is on several pages: keep looking left
      hi = mid - 1;
    }
  }
  return found >= 0 ? found : Math.max(0, Math.min(pages.length - 1, lo));
}
