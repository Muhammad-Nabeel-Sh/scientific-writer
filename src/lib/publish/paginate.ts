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
  /** 1–6 for headings. */
  heading?: number;
  /** Total height of the footnotes referenced in this block (px). */
  notes?: number;
}

export interface Page {
  /** Blocks [first, end) on this page; empty for a blank page. */
  first: number;
  end: number;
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
  /** Blocks taller than a page (they overflow their page). */
  overfull: number[];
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
  const fits = (h: number, notes: number) => used + h + page.notes + notes + (page.notes + notes > 0 ? sep : 0) <= H;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const notes = b.notes ?? 0;
    const empty = page.end === page.first;

    // a chapter starts a new page (on a recto when asked)
    if (b.heading === 1 && !empty) close();
    if (b.heading === 1 && opts.chapterStart === 'odd' && pages.length % 2 === 1) {
      pages.push({ first: i, end: i, blank: true, notes: 0 });
    }

    // a heading goes with the block after it
    let need = b.height;
    if (b.heading && i + 1 < boxes.length) need += Math.min(boxes[i + 1].height, H / 3);

    if (!(page.end === page.first) && !fits(need, notes)) close();
    if (page.end === page.first && b.height + notes > H) overfull.push(i);
    page.end = i + 1;
    page.notes += notes;
    used += b.height;
  }
  if (page.end > page.first || pages.length === 0) pages.push(page);
  return { pages, overfull };
}

/** The page holding block `index` (for page-number references and the outline). */
export function pageOfBlock(pages: Page[], index: number): number {
  let lo = 0;
  let hi = pages.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = pages[mid];
    if (index < p.first) hi = mid - 1;
    else if (index >= p.end && !(p.blank && index === p.first)) lo = mid + 1;
    else return p.blank ? mid + 1 : mid;
  }
  return Math.max(0, Math.min(pages.length - 1, lo));
}
