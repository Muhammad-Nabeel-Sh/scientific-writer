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

/** The page setup windows (LayoutPanel sections, floating), in the order they were opened. */
export type LayoutWindow = 'presets' | 'page' | 'headers' | 'title' | 'preflight';
export const layoutWindows = writable<LayoutWindow[]>([]);
/** A header or footer field to put the caret in when the headers window opens. */
export const layoutFocus = writable<'headers' | 'footers' | 'preflight' | null>(null);

/** Open (or bring forward) one page setup window. */
export function openLayout(w: LayoutWindow | 'footers' = 'page'): void {
  const id: LayoutWindow = w === 'footers' ? 'headers' : w;
  layoutWindows.update((list) => [...list.filter((x) => x !== id), id]);
  if (w === 'headers' || w === 'footers') layoutFocus.set(w);
}

/** Open it, or close it when it is open (the ribbon's buttons). */
export function toggleLayout(w: LayoutWindow): void {
  layoutWindows.update((list) => (list.includes(w) ? list.filter((x) => x !== w) : [...list, w]));
}

export function closeLayout(w: LayoutWindow): void {
  layoutWindows.update((list) => list.filter((x) => x !== w));
}

/** How the paged view shows its pages; chosen on the ribbon's Publish tab. */
export const pagedMode = writable<'pages' | 'spreads' | 'thumbs' | 'book'>('pages');

/** A source position to show once the pages are cut (a switch to Publish keeps the place). */
export const pagedReveal = writable<number | null>(null);
