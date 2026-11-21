/** The paged view's current result (PB2), shared with preflight (PB7) and the page-number outline. */
import { writable } from 'svelte/store';
import type { Pagination } from './paginate';

export interface PagedState extends Pagination {
  /** Heading text and level of each block that is a heading (for the TOC and running heads). */
  headings: { index: number; level: number; text: string }[];
  pageWidthPx: number;
  pageHeightPx: number;
  /** Pages before the body (cover, contents): page numbers count them. */
  front: number;
  /** Time to measure and paginate the last render (ms). */
  ms: number;
}

export const paged = writable<PagedState | null>(null);

/** How the paged view shows its pages; chosen on the ribbon's Publish tab. */
export const pagedMode = writable<'pages' | 'spreads' | 'thumbs'>('pages');

/** A source position to show once the pages are cut (a switch to Publish keeps the place). */
export const pagedReveal = writable<number | null>(null);
