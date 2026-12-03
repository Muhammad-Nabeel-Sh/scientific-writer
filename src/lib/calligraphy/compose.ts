/**
 * Calligraphy compositions (CL4): a spec + a shaper → one SVG.
 *
 * Every word is shaped once (HarfBuzz), then placed by the layout: on a line,
 * in balanced tiers (stack), along an arc, circle, custom path, spiral or
 * diamond, in poetry columns, or mirrored. Points are transformed here, so
 * the SVG holds absolute coordinates and its viewBox is the composition's
 * real bounding box (control points included). Pure: no DOM; the same string
 * serves the preview, the editor and exports.
 */
import { shapeFontId } from './fonts';
import {
  CUSTOM_FRAME,
  MAX_CALLIGRAPHY_CHARS,
  MAX_CALLIGRAPHY_WORDS,
  MAX_DRAW_PATH_CHARS,
  MAX_DRAW_PATH_COMMANDS,
  isPathData,
  specBackground,
  specColor,
  specColor2,
  specFrameColor,
  specLines,
  specOutline,
  specPalette,
  specShadow,
  specWords,
  resolveColor,
  type CalligraphyDirection,
  type CalligraphySpec,
  type LetterAdjust,
  type MarkAdjust,
  type WordAdjust,
} from './spec';
import { drawCustomFrame, drawFrame, ornamentPlacementSvg } from './ornaments';
import { type FontMetrics, type Shaper, type ShapedWord, type GlyphPart } from './shaper';
import { serializeStroke, strokeLayers, type BrushStroke, type InkLayer } from './brush';

/** Inked strokes by their encoding: redrawing a panel re-uses unchanged strokes (bounded). */
const inkCache = new Map<string, InkLayer[]>();
function cachedStrokeLayers(stroke: BrushStroke, em: number): InkLayer[] {
  const key = `${em}|${serializeStroke(stroke)}`;
  if (inkCache.has(key)) return inkCache.get(key)!;
  const ink = strokeLayers(stroke, em);
  if (inkCache.size > 600) inkCache.delete(inkCache.keys().next().value!);
  inkCache.set(key, ink);
  return ink;
}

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

/** Map a point through an affine matrix. */
export function pointOf(m: Mat, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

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
  /** Index in reading order (0-based). */
  index: number;
  /** Word outline (font units, y up, left baseline origin) → composition (y down). */
  m: Mat;
}

const FLIP: Mat = scale(1, -1);
/** Unique per composition: SVG gradient ids are page-global. */
let inkIdSeq = 0;

/** A word at (x, baseline y), with its manual adjustment (CL8) about its baseline centre. */
function placeWord(w: ShapedWord, x: number, y: number, adj: WordAdjust | undefined, em: number, index: number): Placed {
  let m = mul(translate(x, y), FLIP);
  if (adj) {
    const cx = w.advance / 2;
    m = mul(translate(x + adj.dx * em, y + adj.dy * em), mul(translate(cx, 0), mul(scale(adj.scale, -adj.scale), translate(-cx, 0))));
  }
  return { word: w, index, m };
}

/** Width of a run of words, spaces included. */
function runWidth(words: ShapedWord[], space: number): number {
  return words.reduce((s, w) => s + w.advance, 0) + space * Math.max(0, words.length - 1);
}

/** Words on one line in reading order (RTL starts at the right, LTR at the left). */
function lineOf(
  words: ShapedWord[],
  metrics: FontMetrics,
  y: number,
  startIndex: number,
  adjust: Map<number, WordAdjust>,
  centre: boolean,
  dir: CalligraphyDirection,
): Placed[] {
  const width = runWidth(words, metrics.space);
  if (dir === 'ltr') {
    let x = centre ? -width / 2 : 0;
    return words.map((w, i) => {
      const placed = placeWord(w, x, y, adjust.get(startIndex + i), metrics.upem, startIndex + i);
      x += w.advance + metrics.space;
      return placed;
    });
  }
  let x = centre ? width / 2 : width;
  return words.map((w, i) => {
    x -= w.advance;
    const placed = placeWord(w, x, y, adjust.get(startIndex + i), metrics.upem, startIndex + i);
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

/** Words around a circle (or an arc of it), in the composition's reading direction. */
function aroundCircle(
  words: ShapedWord[],
  metrics: FontMetrics,
  spanDeg: number,
  startDeg: number,
  adjust: Map<number, WordAdjust>,
  dir: CalligraphyDirection,
): Placed[] {
  const gap = metrics.space * 1.2;
  const length = Math.max(1, words.reduce((s, w) => s + w.advance, 0) + gap * Math.max(0, words.length - 1));
  const full = spanDeg >= 360;
  const circumference = Math.max(1, full ? length + gap * 2 : (length * 360) / spanDeg);
  const radius = Math.max(circumference / (2 * Math.PI), metrics.upem * 0.6);
  let s = 0;
  return words.map((w, i) => {
    const mid = s + w.advance / 2;
    s += w.advance + gap;
    // degrees from the top, positive to the right: RTL runs over the top from right to left
    const theta = full
      ? startDeg + (dir === 'rtl' ? -1 : 1) * (mid / circumference) * 360
      : startDeg + (dir === 'rtl' ? 1 : -1) * (spanDeg / 2 - (mid / length) * spanDeg);
    const rad = (theta * Math.PI) / 180;
    const px = radius * Math.sin(rad);
    const py = -radius * Math.cos(rad);
    const local = placeWord(w, -w.advance / 2, 0, adjust.get(i), metrics.upem, i);
    return { word: w, index: i, m: mul(translate(px, py), mul(rotate(theta), local.m)) };
  });
}

export interface SamplePoint {
  x: number;
  y: number;
  /** Distance from the path's start. */
  s: number;
}

/** Absolute M/L/Q/C/Z path → dense polyline with cumulative lengths. */
export function samplePath(d: string, scaleBy = 1): SamplePoint[] {
  const points: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const add = (px: number, py: number) => points.push({ x: px * scaleBy, y: py * scaleBy });
  for (const m of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const cmd = m[1];
    const n = (m[2].trim() ? m[2].trim().split(/[\s,]+/) : []).map(Number);
    if (cmd === 'M') {
      for (let i = 0; i + 1 < n.length; i += 2) {
        x = n[i];
        y = n[i + 1];
        if (i === 0) {
          startX = x;
          startY = y;
          add(x, y);
        } else add(x, y);
      }
    } else if (cmd === 'L') {
      for (let i = 0; i + 1 < n.length; i += 2) {
        x = n[i];
        y = n[i + 1];
        add(x, y);
      }
    } else if (cmd === 'Q' || cmd === 'C') {
      const step = 14;
      const group = cmd === 'Q' ? 4 : 6;
      for (let i = 0; i + group - 1 < n.length; i += group) {
        const x0 = x;
        const y0 = y;
        const c1x = n[i];
        const c1y = n[i + 1];
        const c2x = cmd === 'C' ? n[i + 2] : c1x;
        const c2y = cmd === 'C' ? n[i + 3] : c1y;
        const ex = n[i + group - 2];
        const ey = n[i + group - 1];
        for (let t = 1; t <= step; t++) {
          const u = t / step;
          const v = 1 - u;
          if (cmd === 'Q') {
            add(v * v * x0 + 2 * v * u * c1x + u * u * ex, v * v * y0 + 2 * v * u * c1y + u * u * ey);
          } else {
            add(
              v * v * v * x0 + 3 * v * v * u * c1x + 3 * v * u * u * c2x + u * u * u * ex,
              v * v * v * y0 + 3 * v * v * u * c1y + 3 * v * u * u * c2y + u * u * u * ey,
            );
          }
        }
        x = ex;
        y = ey;
      }
    } else if (cmd === 'Z') {
      if (x !== startX || y !== startY) add(startX, startY);
      x = startX;
      y = startY;
    }
  }
  return withLengths(points);
}

/** Give each point its distance along the polyline. */
export function withLengths(points: { x: number; y: number }[]): SamplePoint[] {
  const out: SamplePoint[] = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) s += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    out.push({ ...points[i], s });
  }
  return out;
}

function pointAt(points: SamplePoint[], at: number): { x: number; y: number; angle: number } | null {
  if (!points.length) return null;
  if (points.length === 1) return { ...points[0], angle: 0 };
  const total = points[points.length - 1].s;
  const s = Math.min(Math.max(0, at), total);
  let i = 1;
  while (i < points.length - 1 && points[i].s < s) i++;
  const a = points[i - 1];
  const b = points[i];
  const span = b.s - a.s;
  const t = span > 0 ? (s - a.s) / span : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

/** Words centred on a path, each turned to its tangent. */
function placeAlongPath(
  words: ShapedWord[],
  metrics: FontMetrics,
  points: SamplePoint[],
  adjust: Map<number, WordAdjust>,
): Placed[] {
  if (points.length < 2 || !words.length) return [];
  const pathLength = points[points.length - 1].s;
  if (!(pathLength > 0)) return [];
  const gap = metrics.space;
  const total = words.reduce((s, w) => s + w.advance, 0) + gap * Math.max(0, words.length - 1);
  if (!(total > 0)) return [];
  const inset = Math.min(pathLength * 0.02, metrics.upem * 0.5);
  const usable = Math.max(0, pathLength - inset * 2);
  let run = 0;
  return words.map((w, i) => {
    const t = (run + w.advance / 2) / total;
    run += w.advance + gap;
    const at = pointAt(points, inset + t * usable);
    if (!at) return placeWord(w, 0, 0, adjust.get(i), metrics.upem, i);
    return {
      word: w,
      index: i,
      m: mul(translate(at.x, at.y), mul(rotate(at.angle), placeWord(w, -w.advance / 2, 0, adjust.get(i), metrics.upem, i).m)),
    };
  });
}

/** An outward spiral long enough for `needed` font units, returned from the outside inward. */
function spiralPoints(em: number, needed: number): SamplePoint[] {
  const points: { x: number; y: number }[] = [];
  const r0 = em * 1.15;
  const pitch = em * 2.4;
  const step = 0.03;
  let theta = 0;
  let length = 0;
  points.push({ x: r0, y: 0 });
  while (theta < Math.PI * 30 && length < needed) {
    theta += step;
    const r = r0 + (pitch * theta) / (2 * Math.PI);
    const x = r * Math.cos(theta);
    const y = r * Math.sin(theta);
    const p = points[points.length - 1];
    length += Math.hypot(x - p.x, y - p.y);
    points.push({ x, y });
  }
  // text spirals inward: the outer end is the start of the reading path
  if (points.length > 2) points.reverse();
  return withLengths(points);
}

/** Words centred on a straight edge, each turned to it. */
function placeOnEdge(
  words: ShapedWord[],
  metrics: FontMetrics,
  start: { x: number; y: number },
  end: { x: number; y: number },
  startIndex: number,
  adjust: Map<number, WordAdjust>,
): Placed[] {
  if (!words.length) return [];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const width = runWidth(words, metrics.space);
  let run = -width / 2;
  return words.map((w, i) => {
    const t = run + w.advance / 2;
    run += w.advance + metrics.space;
    const x = (start.x + end.x) / 2 + (dx / length) * t;
    const y = (start.y + end.y) / 2 + (dy / length) * t;
    const local = placeWord(w, -w.advance / 2, 0, adjust.get(startIndex + i), metrics.upem, startIndex + i);
    return { word: w, index: startIndex + i, m: mul(translate(x, y), mul(rotate(angle), local.m)) };
  });
}

/**
 * A diamond whose four edges carry balanced groups, never a word across a
 * corner. Top→right→bottom→left (LTR) or top→left→bottom→right (RTL).
 */
function diamondLayout(words: ShapedWord[], metrics: FontMetrics, adjust: Map<number, WordAdjust>, dir: CalligraphyDirection): Placed[] {
  if (!words.length) return [];
  const groups = balanceTiers(words.map((w) => w.advance), 4, metrics.space);
  const widths = groups.map((g) => runWidth(g.map((i) => words[i]), metrics.space));
  const total = runWidth(words, metrics.space);
  const edge = Math.max(metrics.upem * 2.5, total / 4, ...widths) + metrics.space * 3;
  const a = edge / Math.SQRT2;
  const corners = [
    { x: 0, y: -a },
    { x: a, y: 0 },
    { x: 0, y: a },
    { x: -a, y: 0 },
  ];
  const edges = dir === 'rtl'
    ? [
        [corners[0], corners[3]],
        [corners[3], corners[2]],
        [corners[2], corners[1]],
        [corners[1], corners[0]],
      ]
    : [
        [corners[0], corners[1]],
        [corners[1], corners[2]],
        [corners[2], corners[3]],
        [corners[3], corners[0]],
      ];
  const placed: Placed[] = [];
  groups.forEach((group, g) => {
    const [start, end] = edges[g];
    placed.push(...placeOnEdge(group.map((i) => words[i]), metrics, start, end, group[0], adjust));
  });
  return placed;
}

export interface Composition {
  svg: string;
  /** Composition size in font units (for tests and exports). */
  width: number;
  height: number;
  /** Shaped glyph count per word, in reading order (letter-level UI). */
  glyphs: number[];
  /** Advance of each shaped glyph, in reading order (zero = a mark). */
  glyphAdvances: number[][];
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Rotation/scale of one glyph about its outline centre, in composition space. */
function letterMatrix(base: Mat, part: GlyphPart, adj: LetterAdjust, em: number): Mat {
  const b = part.bounds;
  const centre = pointOf(base, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  const tx = centre.x + adj.dx * em;
  const ty = centre.y + adj.dy * em;
  return mul(
    translate(tx, ty),
    mul(rotate(adj.rotate), mul(scale(adj.scale), mul(translate(-centre.x, -centre.y), base))),
  );
}

/**
 * Draw a spec. Returns null when its font is not loaded in the shaper
 * (the caller shows the text in the font meanwhile).
 */
export function compose(spec: CalligraphySpec, shaper: Shaper): Composition | null {
  // a static font with a bold file uses it at weight 600+; a variable font uses its axis
  const fontId = shapeFontId(spec);
  const metrics = shaper.metrics(fontId);
  if (!metrics) return null;
  if (spec.text.length > MAX_CALLIGRAPHY_CHARS) return null;
  const texts = specWords(spec.text);
  if (texts.length > MAX_CALLIGRAPHY_WORDS) return null;
  const shaped = texts.map((t) =>
    shaper.shapeWord(fontId, t, spec.features, { direction: spec.dir, lang: spec.lang || undefined, weight: spec.weight, variations: spec.variations }),
  );
  if (shaped.some((w) => !w)) return null;
  const words = shaped as ShapedWord[];
  const adjust = new Map(spec.adjust.map((a) => [a.word, a]));
  const em = metrics.upem;
  const lead = (metrics.ascender - metrics.descender) * 0.85;

  let placed: Placed[] = [];
  switch (spec.layout) {
    case 'line':
      placed = lineOf(words, metrics, 0, 0, adjust, true, spec.dir);
      break;
    case 'stack': {
      const groups = balanceTiers(words.map((w) => w.advance), tierCount(words.length), metrics.space);
      groups.forEach((g, tier) => {
        placed.push(...lineOf(g.map((i) => words[i]), metrics, tier * lead, g[0], adjust, true, spec.dir));
      });
      break;
    }
    case 'arc':
      placed = aroundCircle(words, metrics, 150, 0, adjust, spec.dir);
      break;
    case 'circle':
      placed = aroundCircle(words, metrics, 360, 0, adjust, spec.dir);
      break;
    case 'mirror': {
      // the line on its reading side, its mirror image on the other, meeting in the middle
      const line = lineOf(words, metrics, 0, 0, adjust, false, spec.dir);
      const width = runWidth(words, metrics.space);
      const gap = metrics.space * 0.5;
      const shift = spec.dir === 'rtl' ? gap : -width - gap;
      placed = [
        ...line.map((p) => ({ ...p, m: mul(translate(shift, 0), p.m) })),
        ...line.map((p) => ({ ...p, m: mul(scale(-1, 1), mul(translate(shift, 0), p.m)) })),
      ];
      break;
    }
    case 'vertical':
      placed = words.map((w, i) => placeWord(w, -w.advance / 2, i * lead, adjust.get(i), em, i));
      break;
    case 'poem': {
      const lines = specLines(spec.text);
      const split = lines.length > 1 ? specWords(lines[0]).length : Math.ceil(words.length / 2);
      const first = words.slice(0, split);
      const second = words.slice(split);
      const w1 = runWidth(first, metrics.space);
      const w2 = runWidth(second, metrics.space);
      const gap = metrics.space * 4;
      const shift1 = spec.dir === 'rtl' ? gap / 2 : -(gap / 2 + w1);
      const shift2 = spec.dir === 'rtl' ? -(gap / 2 + w2) : gap / 2;
      placed = [
        ...lineOf(first, metrics, 0, 0, adjust, false, spec.dir).map((p) => ({ ...p, m: mul(translate(shift1, 0), p.m) })),
        ...lineOf(second, metrics, 0, split, adjust, false, spec.dir).map((p) => ({ ...p, m: mul(translate(shift2, 0), p.m) })),
      ];
      break;
    }
    case 'lines': {
      const lines = specLines(spec.text);
      const groups = lines.map((line) => specWords(line).length);
      if (lines.length < 2 || groups.reduce((s, n) => s + n, 0) !== words.length) {
        placed = lineOf(words, metrics, 0, 0, adjust, true, spec.dir);
      } else {
        let start = 0;
        groups.forEach((count, line) => {
          placed.push(...lineOf(words.slice(start, start + count), metrics, line * lead, start, adjust, true, spec.dir));
          start += count;
        });
      }
      break;
    }
    case 'path': {
      if (isPathData(spec.path)) placed = placeAlongPath(words, metrics, samplePath(spec.path, em), adjust);
      if (!placed.length) placed = lineOf(words, metrics, 0, 0, adjust, true, spec.dir);
      break;
    }
    case 'spiral': {
      const total = runWidth(words, metrics.space);
      placed = placeAlongPath(words, metrics, spiralPoints(em, total * 1.15), adjust);
      break;
    }
    case 'diamond': {
      placed = diamondLayout(words, metrics, adjust, spec.dir);
      break;
    }
  }

  // `angle` turns the whole composition (for arcs and circles: where they start)
  const turn = spec.angle ? rotate(spec.angle) : IDENTITY;
  const box = emptyBox();
  const color = specColor(spec);
  const color2 = specColor2(spec);
  const inkId = `caliInk${++inkIdSeq}`;
  const palette = specPalette(spec);
  const outline = specOutline(spec);
  const shadow = specShadow(spec);
  const outlineWidth = em * Math.min(10, Math.max(0.5, spec.outlineWidth)) * 0.01;
  const letters = new Map<number, Map<number, LetterAdjust>>();
  for (const a of spec.letters) {
    let forWord = letters.get(a.word);
    if (!forWord) letters.set(a.word, (forWord = new Map()));
    forWord.set(a.letter, a);
  }
  const marks = new Map<number, Map<number, MarkAdjust>>();
  for (const a of spec.marks ?? []) {
    let forWord = marks.get(a.word);
    if (!forWord) marks.set(a.word, (forWord = new Map()));
    forWord.set(a.letter, a);
  }
  const strokeAttrs = outline ? ` stroke="${outline}" stroke-width="${r1(outlineWidth)}" stroke-linejoin="round"` : '';
  const wordSvg = (fill: string | ((index: number) => string), dx = 0, dy = 0, extra = '', selectable = true) =>
    placed
      .map((p) => {
        const adjusted = letters.get(p.index);
        const wordMatrix = dx || dy ? mul(translate(dx, dy), mul(turn, p.m)) : mul(turn, p.m);
        const wordAttr = selectable ? ` class="cali-word" data-word="${p.index}"` : '';
        const wordFill = typeof fill === 'function' ? fill(p.index) : fill;
        if (!p.word.parts.length) {
          const d = transformPath(p.word.path, wordMatrix, box);
          return `<g${wordAttr}><path fill="${wordFill}"${extra} d="${d}"/></g>`;
        }
        const glyphs = p.word.parts
          .map((part, j) => {
            const base = mul(translate(dx, dy), mul(turn, mul(p.m, translate(part.x, part.y))));
            const adj = marks.get(p.index)?.get(j) ?? adjusted?.get(j);
            const m = adj ? letterMatrix(base, part, adj, em) : base;
            const d = transformPath(part.path, m, box);
            const letterAttr = selectable ? ` class="cali-letter" data-word="${p.index}" data-letter="${j}"` : '';
            return `<g${letterAttr}><path fill="${wordFill}"${extra} d="${d}"/></g>`;
          })
          .join('');
        return `<g${wordAttr}>${glyphs}</g>`;
      })
      .join('');
  const shadowWords = shadow
    ? wordSvg(shadow, em * 0.06, em * 0.06, ' fill-opacity="0.45"', false)
    : '';
  const gradient = !!color2 && color2 !== color;
  const ink = gradient
    ? () => `url(#${inkId})`
    : palette.length
      ? (index: number) => palette[index % palette.length]
      : color;
  const plainWords = wordSvg(ink, 0, 0, strokeAttrs);
  const drawPaths = spec.draw
    .map((s, index) => {
      if (!isPathData(s.d, MAX_DRAW_PATH_CHARS, MAX_DRAW_PATH_COMMANDS)) return '';
      const d = transformPath(s.d, turn, box);
      return `<path data-draw-index="${index}" fill="${resolveColor(s.color) ?? color}" d="${d}"/>`;
    })
    .join('');
  // brush strokes (CL25): re-inked from their pen samples with their own nib
  const brushPaths = spec.strokes
    .map((s, index) => {
      const layers = cachedStrokeLayers(s, em);
      const fill = resolveColor(s.nib.color) ?? color;
      // soft-edge layers (CL33) under the stroke; the stroke's own path carries its index for hit-testing
      return layers
        .map((l, k) => {
          const d = transformPath(l.ink.d, turn, box);
          const opacity = l.opacity < 1 ? ` fill-opacity="${+l.opacity.toFixed(3)}"` : '';
          const tag = k === layers.length - 1 ? `data-stroke-index="${index}"` : 'class="cali-soft"';
          return `<path ${tag} fill="${fill}"${opacity} d="${d}"/>`;
        })
        .join('');
    })
    .join('');
  if (!Number.isFinite(box.minX)) {
    // nothing drawable (spaces only): a one-em box
    Object.assign(box, { minX: 0, minY: -em, maxX: em, maxY: 0 });
  }
  // independent ornaments are placed relative to the composition centre and
  // extend the bounding box; `behind` ones go under the frame, `front` above ink
  const centreX = (box.minX + box.maxX) / 2;
  const centreY = (box.minY + box.maxY) / 2;
  const placements = (spec.ornaments ?? [])
    .map((o) => ornamentPlacementSvg(o, centreX, centreY, em, color))
    .filter((p): p is NonNullable<typeof p> => !!p);
  for (const p of placements) {
    box.minX = Math.min(box.minX, p.px - p.ex);
    box.maxX = Math.max(box.maxX, p.px + p.ex);
    box.minY = Math.min(box.minY, p.py - p.ey);
    box.maxY = Math.max(box.maxY, p.py + p.ey);
  }
  const behindOrnaments = placements.filter((p) => p.behind).map((p) => p.svg).join('');
  const frontOrnaments = placements.filter((p) => !p.behind).map((p) => p.svg).join('');
  const frameColor = specFrameColor(spec);
  const pad = em * 0.08;
  const frameBox = spec.framePadding ? {
    minX: box.minX - spec.framePadding * em,
    minY: box.minY - spec.framePadding * em,
    maxX: box.maxX + spec.framePadding * em,
    maxY: box.maxY + spec.framePadding * em,
  } : box;
  let frame: { svg: string; box: BBox } | null = null;
  if (spec.frame === CUSTOM_FRAME) {
    if (isPathData(spec.framePath)) frame = drawCustomFrame(spec.framePath, frameBox, frameColor, em, { width: spec.frameWidth });
  } else if (spec.frame) {
    frame = drawFrame(spec.frame, frameBox, frameColor, em, { width: spec.frameWidth });
  }
  const outer = frame?.box ?? box;
  const vb = [outer.minX - pad, outer.minY - pad, outer.maxX - outer.minX + 2 * pad, outer.maxY - outer.minY + 2 * pad].map(r1);
  const defs = gradient
    ? `<defs><linearGradient id="${inkId}" gradientUnits="userSpaceOnUse" x1="${r1(outer.minX)}" y1="${r1(outer.maxY)}" x2="${r1(outer.maxX)}" y2="${r1(outer.minY)}">` +
      `<stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color2}"/></linearGradient></defs>`
    : '';
  const background = specBackground(spec);
  const bg = background
    ? `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${background}"/>`
    : '';
  const label = escapeAttr((spec.alt || spec.text || 'زخرفة').replace(/\s+/g, ' '));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" class="calligraphy-svg" viewBox="${vb.join(' ')}" ` +
    `role="img" aria-label="${label}" preserveAspectRatio="xMidYMid meet">` +
    `<desc>${label}</desc>` +
    defs +
    bg +
    (behindOrnaments ? `<g>${behindOrnaments}</g>` : '') +
    (frame?.svg ?? '') +
    (shadowWords ? `<g>${shadowWords}</g>` : '') +
    `<g fill="${gradient ? 'url(#swInk)' : color}">${plainWords}</g>` +
    (drawPaths ? `<g class="cali-draw">${drawPaths}</g>` : '') +
    (brushPaths ? `<g class="cali-brush">${brushPaths}</g>` : '') +
    (frontOrnaments ? `<g>${frontOrnaments}</g>` : '') +
    `</svg>`;
  return { svg, width: vb[2], height: vb[3], glyphs: words.map((w) => w.parts.length), glyphAdvances: words.map((w) => w.parts.map((p) => p.advance)) };
}
