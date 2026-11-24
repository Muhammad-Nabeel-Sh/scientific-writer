/**
 * Calligraphy compositions (CL4): a spec + a shaper → one SVG.
 *
 * Every word is shaped once (HarfBuzz), then placed by the layout: on a line,
 * in balanced tiers (stack), along an arc or a circle, or mirrored. Points
 * are transformed here, so the SVG holds absolute coordinates and its
 * viewBox is the composition's real bounding box (control points included).
 * Pure: no DOM; the same string serves the preview, the editor and exports.
 */
import { specColor, specWords, type CalligraphySpec, type WordAdjust } from './spec';
import { drawFrame } from './ornaments';
import type { FontMetrics, Shaper, ShapedWord } from './shaper';

/** Affine matrix [a, b, c, d, e, f]: (x, y) → (a·x + c·y + e, b·x + d·y + f). */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** m1 · m2 (m2 applied first). */
export function mul(m1: Mat, m2: Mat): Mat {
  const [a, b, c, d, e, f] = m1;
  const [A, B, C, D, E, F] = m2;
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
}
export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
export const scale = (sx: number, sy = sx): Mat => [sx, 0, 0, sy, 0, 0];
export function rotate(deg: number): Mat {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const emptyBox = (): BBox => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

function grow(b: BBox, x: number, y: number) {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
}

const r1 = (n: number) => +n.toFixed(1);

/** Transform an absolute path (M/L/Q/C/Z) and grow `box` by its points. */
export function transformPath(d: string, m: Mat, box: BBox): string {
  const [a, b, c, dd, e, f] = m;
  return d.replace(/([MLQCZ])([^MLQCZ]*)/g, (_s, cmd: string, args: string) => {
    const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
    const out: number[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      const x = a * n[i] + c * n[i + 1] + e;
      const y = b * n[i] + dd * n[i + 1] + f;
      grow(box, x, y);
      out.push(r1(x), r1(y));
    }
    return cmd + out.join(' ');
  });
}

interface Placed {
  word: ShapedWord;
  /** Word outline (font units, y up, left baseline origin) → composition (y down). */
  m: Mat;
}

const FLIP: Mat = scale(1, -1);

/** A word at (x, baseline y), with its manual adjustment (CL8) about its baseline centre. */
function placeWord(w: ShapedWord, x: number, y: number, adj: WordAdjust | undefined, em: number): Mat {
  let m = mul(translate(x, y), FLIP);
  if (adj) {
    const cx = w.advance / 2;
    m = mul(translate(x + adj.dx * em, y + adj.dy * em), mul(translate(cx, 0), mul(scale(adj.scale, -adj.scale), translate(-cx, 0))));
  }
  return m;
}

/** Words on one line, right to left, the first word at the right. Returns placements and width. */
function lineOf(words: ShapedWord[], metrics: FontMetrics, y: number, startIndex: number, adjust: Map<number, WordAdjust>, centre: boolean): Placed[] {
  const width = words.reduce((s, w) => s + w.advance, 0) + metrics.space * Math.max(0, words.length - 1);
  let x = centre ? width / 2 : width;
  return words.map((w, i) => {
    x -= w.advance;
    const placed = { word: w, m: placeWord(w, x, y, adjust.get(startIndex + i), metrics.upem) };
    x -= metrics.space;
    return placed;
  });
}

/** Split word widths into `tiers` consecutive groups with the smallest widest group. */
export function balanceTiers(widths: number[], tiers: number, space: number): number[][] {
  const n = widths.length;
  const k = Math.max(1, Math.min(tiers, n));
  const span = (i: number, j: number) => widths.slice(i, j).reduce((s, w) => s + w, 0) + space * Math.max(0, j - i - 1);
  let best: { cost: number; cuts: number[] } = { cost: Infinity, cuts: [] };
  const search = (start: number, left: number, cuts: number[], worst: number) => {
    if (worst >= best.cost) return;
    if (left === 1) {
      const cost = Math.max(worst, span(start, n));
      if (cost < best.cost) best = { cost, cuts: [...cuts, n] };
      return;
    }
    for (let j = start + 1; j <= n - left + 1; j++) search(j, left - 1, [...cuts, j], Math.max(worst, span(start, j)));
  };
  search(0, k, [], 0);
  const groups: number[][] = [];
  let from = 0;
  for (const to of best.cuts) {
    groups.push(Array.from({ length: to - from }, (_, i) => from + i));
    from = to;
  }
  return groups;
}

export function tierCount(words: number): number {
  return words <= 1 ? 1 : words <= 4 ? 2 : 3;
}

/** Words around a circle (or an arc of it), reading right to left over the top. */
function aroundCircle(words: ShapedWord[], metrics: FontMetrics, spanDeg: number, startDeg: number, adjust: Map<number, WordAdjust>): Placed[] {
  const gap = metrics.space * 1.2;
  const length = words.reduce((s, w) => s + w.advance, 0) + gap * Math.max(0, words.length - 1);
  const full = spanDeg >= 360;
  const circumference = full ? length + gap * 2 : (length * 360) / spanDeg;
  const radius = Math.max(circumference / (2 * Math.PI), metrics.upem * 0.6);
  let s = 0;
  return words.map((w, i) => {
    const mid = s + w.advance / 2;
    s += w.advance + gap;
    // degrees from the top, positive to the right; reading goes from right to left
    const theta = full ? startDeg - (mid / circumference) * 360 : startDeg + spanDeg / 2 - (mid / length) * spanDeg;
    const rad = (theta * Math.PI) / 180;
    const px = radius * Math.sin(rad);
    const py = -radius * Math.cos(rad);
    const local = placeWord(w, -w.advance / 2, 0, adjust.get(i), metrics.upem);
    return { word: w, m: mul(translate(px, py), mul(rotate(theta), local)) };
  });
}

export interface Composition {
  svg: string;
  /** Composition size in font units (for tests and exports). */
  width: number;
  height: number;
  /** Words the font could not shape (not loaded). */
  missing: boolean;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Draw a spec. Returns null when its font is not loaded in the shaper
 * (the caller shows the text in the font meanwhile).
 */
export function compose(spec: CalligraphySpec, shaper: Shaper): Composition | null {
  const metrics = shaper.metrics(spec.font);
  if (!metrics) return null;
  const texts = specWords(spec.text);
  const shaped = texts.map((t) => shaper.shapeWord(spec.font, t, spec.features));
  if (shaped.some((w) => !w)) return null;
  const words = shaped as ShapedWord[];
  const adjust = new Map(spec.adjust.map((a) => [a.word, a]));
  const lead = (metrics.ascender - metrics.descender) * 0.85;

  let placed: Placed[] = [];
  switch (spec.layout) {
    case 'line':
      placed = lineOf(words, metrics, 0, 0, adjust, true);
      break;
    case 'stack': {
      const groups = balanceTiers(words.map((w) => w.advance), tierCount(words.length), metrics.space);
      groups.forEach((g, tier) => {
        placed.push(...lineOf(g.map((i) => words[i]), metrics, tier * lead, g[0], adjust, true));
      });
      break;
    }
    case 'arc':
      placed = aroundCircle(words, metrics, 150, 0, adjust);
      break;
    case 'circle':
      placed = aroundCircle(words, metrics, 360, 0, adjust);
      break;
    case 'mirror': {
      // the line on the right, its mirror image on the left, meeting in the middle
      const line = lineOf(words, metrics, 0, 0, adjust, false);
      const gap = metrics.space * 0.5;
      placed = [
        ...line.map((p) => ({ word: p.word, m: mul(translate(gap, 0), p.m) })),
        ...line.map((p) => ({ word: p.word, m: mul(scale(-1, 1), mul(translate(gap, 0), p.m)) })),
      ];
      break;
    }
  }

  // `angle` turns the whole composition (for arcs and circles: where they start)
  const turn = spec.angle ? rotate(spec.angle) : IDENTITY;
  const box = emptyBox();
  const paths = placed.map((p) => transformPath(p.word.path, mul(turn, p.m), box)).join('');
  if (!Number.isFinite(box.minX)) {
    // nothing drawable (spaces only): a one-em box
    Object.assign(box, { minX: 0, minY: -metrics.upem, maxX: metrics.upem, maxY: 0 });
  }
  const color = specColor(spec);
  const frame = spec.frame ? drawFrame(spec.frame, box, color, metrics.upem) : null;
  const outer = frame?.box ?? box;
  const pad = metrics.upem * 0.08;
  const vb = [outer.minX - pad, outer.minY - pad, outer.maxX - outer.minX + 2 * pad, outer.maxY - outer.minY + 2 * pad].map(r1);
  const label = escapeAttr(spec.text.replace(/\s+/g, ' '));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" class="calligraphy-svg" viewBox="${vb.join(' ')}" ` +
    `role="img" aria-label="${label}" preserveAspectRatio="xMidYMid meet">` +
    (frame?.svg ?? '') +
    `<path fill="${color}" d="${paths}"/></svg>`;
  return { svg, width: vb[2], height: vb[3], missing: false };
}
