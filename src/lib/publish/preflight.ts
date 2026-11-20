/**
 * Preflight (PB7): what to fix before printing — blocks taller than a page,
 * blank pages, unresolved references, images too coarse for print at their
 * placed size, fonts that are not available, and (booklets) a page count that
 * is not a multiple of 4. Pure checks over facts the paged view gathers.
 */

export type PreflightKind = 'overfull' | 'blank' | 'reference' | 'image' | 'font' | 'booklet';

export interface PreflightIssue {
  kind: PreflightKind;
  /** Arabic message (built by the caller's i18n). */
  detail: string;
  /** Page (1-based) when it has one. */
  page?: number;
  severity: 'error' | 'warning';
}

export interface PreflightFacts {
  pageCount: number;
  overfullPages: number[];
  blankPages: number[];
  /** Unresolved references and citations (render warnings). */
  references: string[];
  /** Images: natural width (px) and placed width (mm). */
  images: { src: string; naturalWidth: number; placedMm: number; page?: number }[];
  /** Font families the layout uses, and whether each is available. */
  fonts: { family: string; available: boolean }[];
  /** A booklet (saddle-stitched): pages must come in fours. */
  booklet: boolean;
}

/** Pixels needed for 300 dpi over `mm` millimetres. */
export function pixelsFor300dpi(mm: number): number {
  return Math.round((mm / 25.4) * 300);
}

export function preflight(f: PreflightFacts, text: (kind: PreflightKind, data: Record<string, string | number>) => string): PreflightIssue[] {
  const out: PreflightIssue[] = [];
  for (const p of f.overfullPages) out.push({ kind: 'overfull', page: p, severity: 'error', detail: text('overfull', { page: p }) });
  for (const p of f.blankPages) out.push({ kind: 'blank', page: p, severity: 'warning', detail: text('blank', { page: p }) });
  for (const r of f.references) out.push({ kind: 'reference', severity: 'error', detail: text('reference', { ref: r }) });
  for (const img of f.images) {
    const need = pixelsFor300dpi(img.placedMm);
    if (img.naturalWidth > 0 && img.naturalWidth < need) {
      const dpi = Math.round((img.naturalWidth / img.placedMm) * 25.4);
      out.push({ kind: 'image', page: img.page, severity: 'warning', detail: text('image', { src: img.src, dpi }) });
    }
  }
  for (const font of f.fonts) if (!font.available) out.push({ kind: 'font', severity: 'error', detail: text('font', { family: font.family }) });
  if (f.booklet && f.pageCount % 4 !== 0) {
    out.push({ kind: 'booklet', severity: 'warning', detail: text('booklet', { count: f.pageCount, add: 4 - (f.pageCount % 4) }) });
  }
  return out;
}
