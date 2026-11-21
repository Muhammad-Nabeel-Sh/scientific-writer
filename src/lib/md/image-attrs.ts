/**
 * Picture options (Word's picture layout) after an image:
 *
 *   ![الشكل](assets/a.png){width=50% crop=5,0,10,0 #مخطط .صورة-يسار .التفاف .إطار}
 *
 * - `width=N%` (5–100): the image's width as a share of the text width;
 * - `crop=T,R,B,L`: cut that share (%) off the top, right, bottom, left
 *   (top + bottom and right + left at most 90);
 * - `#label`: the figure's name for cross-references (`[ref:fig:label]`);
 * - `.صورة-يمين` / `.صورة-وسط` / `.صورة-يسار`: where it stands;
 * - `.التفاف`: text flows around it (on screen and in LaTeX), on its side;
 * - `.إطار`: a thin frame around it.
 *
 * Only these items are read; anything else leaves the braces as text.
 */
import type MarkdownIt from 'markdown-it';
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs';

export type ImagePlace = 'start' | 'center' | 'end';

export interface ImageAttrs {
  width?: number;
  place?: ImagePlace;
  wrap?: boolean;
  frame?: boolean;
  /** Percent cut off [top, right, bottom, left]. */
  crop?: [number, number, number, number];
  label?: string;
}

export const PLACE_CLASS: Record<ImagePlace, string> = { start: 'صورة-يمين', center: 'صورة-وسط', end: 'صورة-يسار' };
export const WRAP_CLASS = 'التفاف';
export const FRAME_CLASS = 'إطار';

const BLOCK = /^\{([^{}\n]*)\}/;
const LABEL = /^#([\p{L}\p{N}_-]{1,60})$/u;

export function parseImageAttrs(inner: string): ImageAttrs | null {
  const out: ImageAttrs = {};
  const items = inner.trim().split(/\s+/).filter(Boolean);
  if (!items.length) return null;
  for (const item of items) {
    const w = /^width=(\d{1,3})%$/.exec(item);
    const c = /^crop=(\d{1,2}),(\d{1,2}),(\d{1,2}),(\d{1,2})$/.exec(item);
    const l = LABEL.exec(item);
    if (w && +w[1] >= 5 && +w[1] <= 100) out.width = +w[1];
    // at least a tenth of the picture is kept each way
    else if (c && +c[1] + +c[3] <= 90 && +c[2] + +c[4] <= 90) out.crop = [+c[1], +c[2], +c[3], +c[4]];
    else if (l) out.label = l[1];
    else if (item === '.' + WRAP_CLASS) out.wrap = true;
    else if (item === '.' + FRAME_CLASS) out.frame = true;
    else {
      const place = (Object.keys(PLACE_CLASS) as ImagePlace[]).find((k) => item === '.' + PLACE_CLASS[k]);
      if (!place) return null;
      out.place = place;
    }
  }
  return out;
}

const hasCrop = (c: ImageAttrs['crop']) => !!c && c.some((x) => x > 0);

export function formatImageAttrs(a: ImageAttrs | undefined): string {
  if (!a) return '';
  const items = [
    ...(a.width ? [`width=${a.width}%`] : []),
    ...(hasCrop(a.crop) ? [`crop=${a.crop!.join(',')}`] : []),
    ...(a.label ? [`#${a.label}`] : []),
    ...(a.place ? [`.${PLACE_CLASS[a.place]}`] : []),
    ...(a.wrap ? [`.${WRAP_CLASS}`] : []),
    ...(a.frame ? [`.${FRAME_CLASS}`] : []),
  ];
  return items.length ? `{${items.join(' ')}}` : '';
}

/** Classes and style for the image's figure, and the image's own style (the crop). */
export function imageHtmlAttrs(a: ImageAttrs | undefined): { cls: string; style: string; imgStyle: string } {
  if (!a) return { cls: '', style: '', imgStyle: '' };
  const cls = [a.place ? `img-${a.place}` : '', a.wrap ? 'img-wrap' : '', a.frame ? 'img-frame' : ''].filter(Boolean).join(' ');
  // object-view-box shows only the kept part, and the image takes that part's shape
  const imgStyle = hasCrop(a.crop) ? `object-view-box:inset(${a.crop!.map((x) => `${x}%`).join(' ')})` : '';
  return { cls, style: a.width ? `width:${a.width}%` : '', imgStyle };
}

function imageAttrs(state: StateCore): void {
  for (const t of state.tokens) {
    if (t.type !== 'inline' || !t.children) continue;
    const kids = t.children;
    for (let i = 0; i < kids.length - 1; i++) {
      if (kids[i].type !== 'image' || kids[i + 1].type !== 'text') continue;
      const m = BLOCK.exec(kids[i + 1].content);
      if (!m) continue;
      const attrs = parseImageAttrs(m[1]);
      if (!attrs) continue;
      kids[i].meta = { ...(kids[i].meta ?? {}), imgAttrs: attrs };
      kids[i + 1].content = kids[i + 1].content.slice(m[0].length);
      if (!kids[i + 1].content) kids.splice(i + 1, 1);
    }
  }
}

export function imageAttrsPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'sw_image_attrs', imageAttrs);
}
