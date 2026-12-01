/**
 * Ornaments (CL8): frames drawn around a composition, and stand-alone
 * dividers. Geometry only, generated as SVG in the composition's units, in
 * its colour, so they print the same on paper in both themes.
 */
import type { BBox } from './compose';
import { CUSTOM_FRAME, resolveColor } from './spec';
import { ART_DIVIDERS, ART_FRAMES, drawArtDivider, drawArtFrame, rosetteD } from './ornament-art';
import { CLASSIC_FRAMES, CLASSIC_MOTIFS, CLASSIC_SEPARATORS, drawClassicDivider, drawClassicFrame } from './ornament-classic';

export interface Ornament {
  id: string;
  labelAr: string;
  /** Frames go around a composition; dividers stand alone between paragraphs. */
  kind: 'frame' | 'divider';
  /**
   * Where the ornament gallery shows it: frames; separators (horizontal
   * bands between sections); motifs (rosettes, palmettes, fleurons … set on
   * their own, e.g. at a chapter's end). Motifs are stand-alone blocks like
   * separators (kind `divider`), drawn at their own size.
   */
  category: 'frame' | 'separator' | 'motif';
}

/** `custom` frames use `spec.framePath` (0–100 coordinates) instead of an id. */
export { CUSTOM_FRAME };

export const ORNAMENTS: Ornament[] = [
  { id: 'rule', labelAr: 'خطّان فوق وتحت', kind: 'frame', category: 'frame' },
  { id: 'border', labelAr: 'إطار مزدوج', kind: 'frame', category: 'frame' },
  { id: 'sarlawh', labelAr: 'سرلوح (خرطوشة)', kind: 'frame', category: 'frame' },
  { id: 'medallion', labelAr: 'شمسة', kind: 'frame', category: 'frame' },
  { id: 'corner', labelAr: 'إطار بزوايا مزخرفة', kind: 'frame', category: 'frame' },
  { id: 'knotwork', labelAr: 'إطار تعاشقي', kind: 'frame', category: 'frame' },
  { id: 'floral', labelAr: 'إطار نباتي', kind: 'frame', category: 'frame' },
  { id: 'seal', labelAr: 'خاتم بيضاوي', kind: 'frame', category: 'frame' },
  { id: 'divider-star', labelAr: 'فاصل بنجمة', kind: 'divider', category: 'separator' },
  { id: 'divider-knot', labelAr: 'فاصل بعقدة', kind: 'divider', category: 'separator' },
  { id: 'divider-floral', labelAr: 'فاصل نباتي', kind: 'divider', category: 'separator' },
  { id: 'divider-geometric', labelAr: 'فاصل هندسي', kind: 'divider', category: 'separator' },
  { id: 'divider-seal', labelAr: 'فاصل بخاتم', kind: 'divider', category: 'separator' },
  // illuminated frames and separators (CL27, ornament-art.ts)
  ...ART_FRAMES.map((o) => ({ ...o, kind: 'frame' as const, category: 'frame' as const })),
  ...ART_DIVIDERS.map((o) => ({ ...o, kind: 'divider' as const, category: 'separator' as const })),
  // the Arabic book's ornaments (CL28, ornament-classic.ts)
  ...CLASSIC_FRAMES.map((o) => ({ ...o, kind: 'frame' as const, category: 'frame' as const })),
  ...CLASSIC_SEPARATORS.map((o) => ({ ...o, kind: 'divider' as const, category: 'separator' as const })),
  ...CLASSIC_MOTIFS.map((o) => ({ ...o, kind: 'divider' as const, category: 'motif' as const })),
];

export function getOrnament(id: string): Ornament | undefined {
  return ORNAMENTS.find((o) => o.id === id);
}

/** A frame id the editor understands: a built-in frame, or `custom` with a path. */
export function isFrameId(id: string): boolean {
  return id === CUSTOM_FRAME || ORNAMENTS.some((o) => o.id === id && o.kind === 'frame');
}

const r1 = (n: number) => +n.toFixed(1);

/** An eight-pointed star (two squares) centred at (cx, cy). */
export function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rad = ((i * 22.5 - 90) * Math.PI) / 180;
    const rr = i % 2 === 0 ? r : r * 0.62;
    pts.push(`${r1(cx + rr * Math.cos(rad))} ${r1(cy + rr * Math.sin(rad))}`);
  }
  return `M${pts.join('L')}Z`;
}

function expand(box: BBox, by: number): BBox {
  return { minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by };
}

/** A ring of small dots. */
function dotRing(cx: number, cy: number, radius: number, count: number, dot: number, color: string): string {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count;
    out.push(`<circle cx="${r1(cx + radius * Math.cos(a))}" cy="${r1(cy + radius * Math.sin(a))}" r="${r1(dot)}" fill="${color}"/>`);
  }
  return out.join('');
}

export interface FrameOptions {
  /** Stroke width as a percentage of the em (default 2.5). */
  width?: number;
}

/**
 * Draw frame `id` around `box` (composition units). Returns the SVG elements
 * (drawn under the text) and the enlarged box. Unknown ids draw nothing.
 */
export function drawFrame(id: string, box: BBox, color: string, em: number, options: FrameOptions = {}): { svg: string; box: BBox } | null {
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const sw = r1(em * Math.min(8, Math.max(0.5, options.width ?? 2.5)) * 0.01);
  const stroke = `fill="none" stroke="${color}" stroke-width="${sw}"`;
  switch (id) {
    case 'rule': {
      const pad = em * 0.25;
      const x1 = r1(box.minX - pad);
      const x2 = r1(box.maxX + pad);
      const lines = [box.minY - pad, box.minY - pad - em * 0.08, box.maxY + pad, box.maxY + pad + em * 0.08]
        .map((y) => `<line x1="${x1}" x2="${x2}" y1="${r1(y)}" y2="${r1(y)}" stroke="${color}" stroke-width="${sw}"/>`)
        .join('');
      return { svg: lines, box: { minX: x1, maxX: x2, minY: box.minY - pad - em * 0.1, maxY: box.maxY + pad + em * 0.1 } };
    }
    case 'border': {
      const p1 = em * 0.3;
      const p2 = em * 0.42;
      const rect = (p: number) => `<rect x="${r1(box.minX - p)}" y="${r1(box.minY - p)}" width="${r1(w + 2 * p)}" height="${r1(h + 2 * p)}" ${stroke}/>`;
      const corners = [
        [box.minX - p2, box.minY - p2],
        [box.maxX + p2, box.minY - p2],
        [box.minX - p2, box.maxY + p2],
        [box.maxX + p2, box.maxY + p2],
      ]
        .map(([x, y]) => `<path fill="${color}" d="${starPath(x, y, em * 0.12)}"/>`)
        .join('');
      const out = p2 + em * 0.12;
      return { svg: rect(p1) + rect(p2) + corners, box: { minX: box.minX - out, minY: box.minY - out, maxX: box.maxX + out, maxY: box.maxY + out } };
    }
    case 'sarlawh': {
      // a cartouche: rounded body with pointed ends, a second outline inside
      const padX = em * 0.6;
      const padY = em * 0.3;
      const shape = (k: number) => {
        const l = box.minX - padX * k;
        const r = box.maxX + padX * k;
        const t = box.minY - padY * k;
        const b = box.maxY + padY * k;
        const tip = (b - t) / 2;
        return `M${r1(l)} ${r1(cy)}Q${r1(l + tip * 0.6)} ${r1(t)} ${r1(l + tip * 1.4)} ${r1(t)}L${r1(r - tip * 1.4)} ${r1(t)}Q${r1(r - tip * 0.6)} ${r1(t)} ${r1(r)} ${r1(cy)}Q${r1(r - tip * 0.6)} ${r1(b)} ${r1(r - tip * 1.4)} ${r1(b)}L${r1(l + tip * 1.4)} ${r1(b)}Q${r1(l + tip * 0.6)} ${r1(b)} ${r1(l)} ${r1(cy)}Z`;
      };
      const ends = [box.minX - padX * 1.3 - em * 0.15, box.maxX + padX * 1.3 + em * 0.15]
        .map((x) => `<path fill="${color}" d="${starPath(x, cy, em * 0.14)}"/>`)
        .join('');
      const out = { minX: box.minX - padX * 1.3 - em * 0.3, maxX: box.maxX + padX * 1.3 + em * 0.3, minY: box.minY - padY * 1.3, maxY: box.maxY + padY * 1.3 };
      return { svg: `<path ${stroke} d="${shape(1.3)}"/><path ${stroke} d="${shape(1)}"/>` + ends, box: out };
    }
    case 'medallion': {
      // a shamsa: a circle with a ring of petals
      const r = Math.max(w, h) / 2 + em * 0.35;
      const petals: string[] = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        const x = cx + (r + em * 0.12) * Math.cos(a);
        const y = cy + (r + em * 0.12) * Math.sin(a);
        petals.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(em * 0.07)}" fill="${color}"/>`);
      }
      const outR = r + em * 0.25;
      return {
        svg: `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" ${stroke}/><circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r + em * 0.24)}" ${stroke}/>` + petals.join(''),
        box: { minX: cx - outR, maxX: cx + outR, minY: cy - outR, maxY: cy + outR },
      };
    }
    case 'corner': {
      // a fine rule with bracketed corners and rosettes
      const p = em * 0.38;
      const bracket = em * 0.55;
      const x1 = box.minX - p;
      const y1 = box.minY - p;
      const x2 = box.maxX + p;
      const y2 = box.maxY + p;
      const corners = [
        [x1, y1, 1, 1],
        [x2, y1, -1, 1],
        [x1, y2, 1, -1],
        [x2, y2, -1, -1],
      ]
        .map(([x, y, sx, sy]) => `<path ${stroke} d="M${r1(x + sx * bracket)} ${r1(y)}L${r1(x)} ${r1(y)}L${r1(x)} ${r1(y + sy * bracket)}"/>`)
        .join('');
      const rosettes = [
        [x1, y1],
        [x2, y1],
        [x1, y2],
        [x2, y2],
      ]
        .map(([x, y]) => `<path fill="${color}" d="${starPath(x, y, em * 0.1)}"/>`)
        .join('');
      const out = bracket + em * 0.12;
      return { svg: `<rect x="${r1(x1)}" y="${r1(y1)}" width="${r1(w + 2 * p)}" height="${r1(h + 2 * p)}" ${stroke}/>` + corners + rosettes, box: expand(box, out) };
    }
    case 'knotwork': {
      // two rules with a braid of small loops between them
      const p1 = em * 0.3;
      const p2 = em * 0.58;
      const rect = (p: number) => `<rect x="${r1(box.minX - p)}" y="${r1(box.minY - p)}" width="${r1(w + 2 * p)}" height="${r1(h + 2 * p)}" ${stroke}/>`;
      const braid: string[] = [];
      const step = em * 0.42;
      for (let x = box.minX - p1 + step / 2; x < box.maxX + p1; x += step) {
        for (const y of [box.minY - (p1 + p2) / 2, box.maxY + (p1 + p2) / 2]) {
          braid.push(`<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(step * 0.32)}" ry="${r1(em * 0.09)}" ${stroke}/>`);
        }
      }
      for (let y = box.minY - p1 + step / 2; y < box.maxY + p1; y += step) {
        for (const x of [box.minX - (p1 + p2) / 2, box.maxX + (p1 + p2) / 2]) {
          braid.push(`<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(em * 0.09)}" ry="${r1(step * 0.32)}" ${stroke}/>`);
        }
      }
      const out = p2 + em * 0.1;
      return { svg: rect(p1) + rect(p2) + braid.join(''), box: expand(box, out) };
    }
    case 'floral': {
      // scalloped vine with rosette corners
      const p = em * 0.45;
      const l = box.minX - p;
      const r = box.maxX + p;
      const t = box.minY - p;
      const b = box.maxY + p;
      const scallop = em * 0.34;
      const top: string[] = [];
      const bottom: string[] = [];
      for (let x = l; x < r; x += scallop * 2) {
        const x2 = Math.min(r, x + scallop * 2);
        const mid = (x + x2) / 2;
        top.push(`Q${r1(mid)} ${r1(t - scallop)} ${r1(x2)} ${r1(t)}`);
      }
      for (let x = r; x > l; x -= scallop * 2) {
        const x2 = Math.max(l, x - scallop * 2);
        const mid = (x + x2) / 2;
        bottom.push(`Q${r1(mid)} ${r1(b + scallop)} ${r1(x2)} ${r1(b)}`);
      }
      const left: string[] = [];
      const right: string[] = [];
      for (let y = t; y < b; y += scallop * 2) {
        const y2 = Math.min(b, y + scallop * 2);
        const mid = (y + y2) / 2;
        right.push(`Q${r1(r + scallop)} ${r1(mid)} ${r1(r)} ${r1(y2)}`);
      }
      for (let y = b; y > t; y -= scallop * 2) {
        const y2 = Math.max(t, y - scallop * 2);
        const mid = (y + y2) / 2;
        left.push(`Q${r1(l - scallop)} ${r1(mid)} ${r1(l)} ${r1(y2)}`);
      }
      const vine = `M${r1(l)} ${r1(t)}${top.join('')}${right.join('')}${bottom.join('')}${left.join('')}Z`;
      const rosettes = [
        [l, t],
        [r, t],
        [l, b],
        [r, b],
      ]
        .map(([x, y]) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(em * 0.11)}" ${stroke}/>` + dotRing(x, y, em * 0.2, 6, em * 0.025, color))
        .join('');
      return { svg: `<path ${stroke} d="${vine}"/>` + rosettes, box: expand(box, p + scallop + em * 0.22) };
    }
    case 'seal': {
      // an oval stamp with an inner rule and a ring of dots
      const rx = w / 2 + em * 0.5;
      const ry = Math.max(h / 2 + em * 0.38, rx * 0.42);
      const out = em * 0.1;
      // dots on an oval between the two rules (a circle of dots would cut across an oval stamp)
      const dots: string[] = [];
      const n = 36;
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        dots.push(`<circle cx="${r1(cx + (rx - em * 0.09) * Math.cos(a))}" cy="${r1(cy + (ry - em * 0.09) * Math.sin(a))}" r="${r1(em * 0.025)}" fill="${color}"/>`);
      }
      return {
        svg:
          `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" ${stroke}/>` +
          `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx - em * 0.18)}" ry="${r1(ry - em * 0.18)}" ${stroke}/>` +
          dots.join(''),
        box: { minX: cx - rx - out, maxX: cx + rx + out, minY: cy - ry - out, maxY: cy + ry + out },
      };
    }
  }
  return drawArtFrame(id, box, color, em, sw) ?? drawClassicFrame(id, box, color, em, sw);
}

/**
 * Draw a custom frame path in 0–100 coordinates. (0,0) is the top-left of a
 * box around the text with a 0.5em margin, (100,100) its bottom-right.
 */
export function drawCustomFrame(path: string, box: BBox, color: string, em: number, options: FrameOptions = {}): { svg: string; box: BBox } | null {
  const pad = em * 0.5;
  const outer = expand(box, pad);
  const sx = (outer.maxX - outer.minX) / 100;
  const sy = (outer.maxY - outer.minY) / 100;
  const sw = r1(em * Math.min(8, Math.max(0.5, options.width ?? 2.5)) * 0.01);
  let drew = false;
  const d = path.replace(/([MLQCZ])([^MLQCZ]*)/g, (_s, cmd: string, args: string) => {
    const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
    const out: number[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      out.push(r1(outer.minX + n[i] * sx), r1(outer.minY + n[i + 1] * sy));
      drew = true;
    }
    return cmd + out.join(' ');
  });
  if (!drew) return null;
  return { svg: `<path fill="none" stroke="${color}" stroke-width="${sw}" d="${d}"/>`, box: outer };
}

/** A stand-alone divider's inner geometry (100 units per em, 12em × 1em). */
export function dividerBody(id: string, color: string): { svg: string; width: number; height: number } | null {
  const em = 100;
  const W = 12 * em;
  const cy = em / 2;
  const sw = 3;
  let body = '';
  if (id === 'divider-star') {
    body =
      `<line x1="0" x2="${W / 2 - em * 0.7}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 0.7}" x2="${W}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<path fill="${color}" d="${starPath(W / 2, cy, em * 0.45)}"/>` +
      `<path fill="${color}" d="${starPath(W / 2 - em * 1.3, cy, em * 0.18)}"/><path fill="${color}" d="${starPath(W / 2 + em * 1.3, cy, em * 0.18)}"/>`;
  } else if (id === 'divider-knot') {
    const loops: string[] = [];
    for (let i = -2; i <= 2; i++) {
      const x = W / 2 + i * em * 0.7;
      loops.push(`<ellipse cx="${x}" cy="${cy}" rx="${em * 0.45}" ry="${em * 0.25}" fill="none" stroke="${color}" stroke-width="${sw}"/>`);
    }
    body =
      `<line x1="${em}" x2="${W / 2 - em * 1.9}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 1.9}" x2="${W - em}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      loops.join('');
  } else if (id === 'divider-floral') {
    // petals drawn with computed points, not `transform` (TikZ ignores transforms)
    const petals = [`<path fill="none" stroke="${color}" stroke-width="${sw}" d="${rosetteD(W / 2, cy, em * 0.85, 8, 0.32)}"/>`];
    body =
      `<line x1="0" x2="${W / 2 - em * 1.2}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 1.2}" x2="${W}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<circle cx="${W / 2}" cy="${cy}" r="${em * 0.22}" fill="${color}"/>` + petals.join('');
  } else if (id === 'divider-geometric') {
    const zig: string[] = [];
    let up = true;
    for (let x = em; x <= W - em; x += em * 0.5) {
      zig.push(`${r1(x)} ${r1(cy + (up ? -1 : 1) * em * 0.22)}`);
      up = !up;
    }
    body =
      `<path d="M${zig.join('L')}" fill="none" stroke="${color}" stroke-width="${sw}"/>` +
      `<path fill="${color}" d="${starPath(W / 2, cy, em * 0.38)}"/>`;
  } else if (id === 'divider-seal') {
    body =
      `<line x1="0" x2="${W / 2 - em * 1.1}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 1.1}" x2="${W}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<circle cx="${W / 2}" cy="${cy}" r="${em * 0.62}" fill="none" stroke="${color}" stroke-width="${sw}"/>` +
      dotRing(W / 2, cy, em * 0.48, 16, em * 0.04, color) +
      `<path fill="${color}" d="${starPath(W / 2, cy, em * 0.3)}"/>`;
  } else return drawArtDivider(id, color) ?? drawClassicDivider(id, color);
  return { svg: body, width: W, height: em };
}

/**
 * A gallery preview of frame `id`: the frame around two grey bars standing
 * for lines of text (no font needed). Null for an unknown id.
 */
export function framePreviewSvg(id: string, color: string, label: string): string | null {
  const em = 100;
  const box: BBox = { minX: 0, minY: -110, maxX: 520, maxY: 0 };
  const frame = drawFrame(id, box, color, em);
  if (!frame) return null;
  const bars =
    `<rect x="40" y="-96" width="440" height="30" rx="15" fill="#8a8a8a" fill-opacity="0.45"/>` +
    `<rect x="110" y="-48" width="300" height="30" rx="15" fill="#8a8a8a" fill-opacity="0.45"/>`;
  const pad = 12;
  const b = frame.box;
  const vb = [b.minX - pad, b.minY - pad, b.maxX - b.minX + 2 * pad, b.maxY - b.minY + 2 * pad].map((n) => +n.toFixed(1));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" role="img" aria-label="${label}">${frame.svg}${bars}</svg>`;
}

/** A stand-alone divider (one em high, `width` em wide) as a complete SVG. */
export function dividerSvg(id: string, color: string, label: string): string | null {
  const body = dividerBody(id, color);
  if (!body) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="calligraphy-divider" viewBox="0 0 ${body.width} ${body.height}" role="img" aria-label="${label}">${body.svg}</svg>`;
}

/* ── Independent ornament layer (CL25) ─────────────────────────────── */

/** Ornaments that can be placed freely inside a composition. */
export interface PlaceableOrnament {
  id: string;
  labelAr: string;
}

export const PLACEABLE_ORNAMENTS: PlaceableOrnament[] = [
  { id: 'divider-star', labelAr: 'فاصل بنجمة' },
  { id: 'divider-knot', labelAr: 'فاصل بعقدة' },
  { id: 'divider-floral', labelAr: 'فاصل نباتي' },
  { id: 'divider-geometric', labelAr: 'فاصل هندسي' },
  { id: 'divider-seal', labelAr: 'فاصل بخاتم' },
  ...ART_DIVIDERS,
  ...CLASSIC_SEPARATORS,
  ...CLASSIC_MOTIFS,
  { id: 'star-eight', labelAr: 'نجمة ثمانية' },
  { id: 'seal-round', labelAr: 'خاتم دائري' },
  { id: 'floral-rosette', labelAr: 'وريدة' },
  { id: 'corner-flourish', labelAr: 'زاوية مزخرفة' },
];

/**
 * Geometry in the ornament's own 100-units-per-em space, centred at (0,0).
 * `width`/`height` are its native size in those units (so 1200 = 12em).
 */
export function placeableBody(id: string, color: string): { svg: string; width: number; height: number } | null {
  const divider = dividerBody(id, color);
  if (divider) {
    const w = divider.width * 0.35;
    const h = divider.height * 0.35;
    return {
      svg: `<g transform="scale(0.35) translate(${-divider.width / 2} ${-divider.height / 2})">${divider.svg}</g>`,
      width: w,
      height: h,
    };
  }
  if (id === 'star-eight') {
    return { svg: `<path fill="${color}" d="${starPath(0, 0, 100)}"/>`, width: 200, height: 200 };
  }
  if (id === 'seal-round') {
    const svg =
      `<circle r="95" fill="none" stroke="${color}" stroke-width="6"/>` +
      `<circle r="78" fill="none" stroke="${color}" stroke-width="2"/>` +
      dotRing(0, 0, 86, 24, 3.4, color) +
      `<path fill="${color}" d="${starPath(0, 0, 46)}"/>`;
    return { svg, width: 200, height: 200 };
  }
  if (id === 'floral-rosette') {
    const petals: string[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const px = r1(Math.cos(a) * 58);
      const py = r1(Math.sin(a) * 58);
      petals.push(
        `<ellipse cx="${px}" cy="${py}" rx="34" ry="17" transform="rotate(${r1((a * 180) / Math.PI)} ${px} ${py})" fill="none" stroke="${color}" stroke-width="5"/>`,
      );
    }
    return { svg: `${petals.join('')}<circle r="18" fill="${color}"/>`, width: 200, height: 200 };
  }
  if (id === 'corner-flourish') {
    const svg =
      `<path d="M-96 -96 Q-96 -20 -20 -96 Z" fill="none" stroke="${color}" stroke-width="6"/>` +
      `<path d="M-96 -96 Q-96 40 40 -96" fill="none" stroke="${color}" stroke-width="3"/>` +
      `<path d="M-70 -70 Q-70 -34 -34 -70" fill="none" stroke="${color}" stroke-width="3"/>` +
      `<circle cx="-96" cy="-96" r="9" fill="${color}"/>` +
      `<circle cx="-20" cy="-96" r="5" fill="${color}"/><circle cx="-96" cy="-20" r="5" fill="${color}"/>`;
    return { svg, width: 200, height: 200 };
  }
  return null;
}

/**
 * One placed ornament as SVG, with the composition-space extent it adds to the
 * bounding box. `cx`/`cy` are the composition centre and `ink` the fallback colour.
 */
export function ornamentPlacementSvg(
  placement: { id: string; x: number; y: number; scale: number; rotate: number; color: string; opacity: number; layer: string },
  cx: number,
  cy: number,
  em: number,
  ink: string,
): { svg: string; px: number; py: number; ex: number; ey: number; behind: boolean } | null {
  const color = resolveColor(placement.color) ?? ink;
  const body = placeableBody(placement.id, color);
  if (!body) return null;
  const k = (em / 100) * placement.scale;
  const px = cx + placement.x * em;
  const py = cy + placement.y * em;
  const rad = (placement.rotate * Math.PI) / 180;
  const w = body.width * k;
  const h = body.height * k;
  const ex = Math.abs((w / 2) * Math.cos(rad)) + Math.abs((h / 2) * Math.sin(rad));
  const ey = Math.abs((w / 2) * Math.sin(rad)) + Math.abs((h / 2) * Math.cos(rad));
  const svg =
    `<g class="cali-ornament" data-ornament="${placement.id}" opacity="${placement.opacity}" ` +
    `transform="translate(${r1(px)} ${r1(py)}) rotate(${r1(placement.rotate)}) scale(${k.toFixed(5)})">${body.svg}</g>`;
  return { svg, px, py, ex, ey, behind: placement.layer === 'behind' };
}
