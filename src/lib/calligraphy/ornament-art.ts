/**
 * Illuminated frames and separators (CL27), after manuscript illumination
 * (tazhib): gilded headpieces (unwan), lobed cartouches, mihrab arches,
 * khatam star bands, shamsa sunbursts, tabula ansata panels, and rules that
 * swell like a reed stroke.
 *
 * Geometry only, in the composition's units: <path> (absolute M/L/Q/C/Z),
 * <circle>, <rect>, <line> with fill, stroke and fill-opacity, and no
 * transforms, so every shape reaches SVG, PNG, Typst, Word and TikZ alike.
 * Washes are the frame colour at low opacity, so they work on any paper.
 */
import type { BBox } from './compose';

const r1 = (n: number) => +n.toFixed(1);
const pt = (x: number, y: number) => `${r1(x)} ${r1(y)}`;

/* ── shape helpers (path data) ── */

/** A circle as four cubic arcs. */
export function circleD(cx: number, cy: number, r: number): string {
  const k = 0.5523 * r;
  return (
    `M${pt(cx + r, cy)}C${pt(cx + r, cy + k)} ${pt(cx + k, cy + r)} ${pt(cx, cy + r)}` +
    `C${pt(cx - k, cy + r)} ${pt(cx - r, cy + k)} ${pt(cx - r, cy)}` +
    `C${pt(cx - r, cy - k)} ${pt(cx - k, cy - r)} ${pt(cx, cy - r)}` +
    `C${pt(cx + k, cy - r)} ${pt(cx + r, cy - k)} ${pt(cx + r, cy)}Z`
  );
}

/** An ellipse as four cubic arcs. */
export function ellipseD(cx: number, cy: number, rx: number, ry: number): string {
  const kx = 0.5523 * rx;
  const ky = 0.5523 * ry;
  return (
    `M${pt(cx + rx, cy)}C${pt(cx + rx, cy + ky)} ${pt(cx + kx, cy + ry)} ${pt(cx, cy + ry)}` +
    `C${pt(cx - kx, cy + ry)} ${pt(cx - rx, cy + ky)} ${pt(cx - rx, cy)}` +
    `C${pt(cx - rx, cy - ky)} ${pt(cx - kx, cy - ry)} ${pt(cx, cy - ry)}` +
    `C${pt(cx + kx, cy - ry)} ${pt(cx + rx, cy - ky)} ${pt(cx + rx, cy)}Z`
  );
}

/** A star with `n` points (outer radius r, inner radius r·inner), first point up. */
export function starD(cx: number, cy: number, r: number, n = 8, inner = 0.62): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * inner;
    pts.push(pt(cx + rr * Math.cos(a), cy + rr * Math.sin(a)));
  }
  return `M${pts.join('L')}Z`;
}

/** A lozenge (diamond). */
export function diamondD(cx: number, cy: number, rx: number, ry: number): string {
  return `M${pt(cx, cy - ry)}L${pt(cx + rx, cy)}L${pt(cx, cy + ry)}L${pt(cx - rx, cy)}Z`;
}

/** A rosette of `n` almond petals around a centre (petals reach radius r). */
export function rosetteD(cx: number, cy: number, r: number, n = 8, width = 0.42): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n - Math.PI / 2;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const w = r * width;
    const tip = [cx + ux * r, cy + uy * r];
    const c1 = [cx + ux * r * 0.45 - uy * w, cy + uy * r * 0.45 + ux * w];
    const c2 = [cx + ux * r * 0.45 + uy * w, cy + uy * r * 0.45 - ux * w];
    out.push(`M${pt(cx, cy)}Q${pt(c1[0], c1[1])} ${pt(tip[0], tip[1])}Q${pt(c2[0], c2[1])} ${pt(cx, cy)}Z`);
  }
  return out.join('');
}

/** A horizontal rule that swells from hairline ends to `thick` in the middle, like a reed stroke. */
export function lensD(x1: number, x2: number, y: number, thick: number): string {
  const m = (x1 + x2) / 2;
  return `M${pt(x1, y)}Q${pt(m, y - thick)} ${pt(x2, y)}Q${pt(m, y + thick)} ${pt(x1, y)}Z`;
}

/** A rule thick at `from` (half-thickness `thick`) tapering to a point at `to`. */
export function taperD(from: number, to: number, y: number, thick: number): string {
  const k = from + (to - from) * 0.45;
  return `M${pt(from, y - thick)}Q${pt(k, y - thick * 0.9)} ${pt(to, y)}Q${pt(k, y + thick * 0.9)} ${pt(from, y + thick)}Z`;
}

/** A point on a cubic Bézier and its unit tangent: [x, y, tx, ty]. */
export function bezierAt(p: [number, number][], t: number): [number, number, number, number] {
  const u = 1 - t;
  const x = u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0];
  const y = u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1];
  let tx = 3 * u * u * (p[1][0] - p[0][0]) + 6 * u * t * (p[2][0] - p[1][0]) + 3 * t * t * (p[3][0] - p[2][0]);
  let ty = 3 * u * u * (p[1][1] - p[0][1]) + 6 * u * t * (p[2][1] - p[1][1]) + 3 * t * t * (p[3][1] - p[2][1]);
  const l = Math.hypot(tx, ty) || 1;
  tx /= l;
  ty /= l;
  return [x, y, tx, ty];
}

/** A leaf from (x, y), leaning along the tangent (tx, ty) and out to one side. */
export function leafD(x: number, y: number, tx: number, ty: number, side: number, len: number, width: number): string {
  // the leaf's axis: half along the stem, half out to the side
  const nx = -ty * side;
  const ny = tx * side;
  let ax = tx * 0.6 + nx * 0.8;
  let ay = ty * 0.6 + ny * 0.8;
  const al = Math.hypot(ax, ay) || 1;
  ax /= al;
  ay /= al;
  const tipX = x + ax * len;
  const tipY = y + ay * len;
  const mx = x + ax * len * 0.5;
  const my = y + ay * len * 0.5;
  const px = -ay * width;
  const py = ax * width;
  return `M${pt(x, y)}Q${pt(mx + px, my + py)} ${pt(tipX, tipY)}Q${pt(mx - px, my - py)} ${pt(x, y)}Z`;
}

/** A crescent opening to the right. */
export function crescentD(cx: number, cy: number, r: number): string {
  const k = 0.5523;
  const ir = r * 0.82;
  const ix = cx + r * 0.34;
  // outer arc (left half, top → bottom) then inner arc back up
  return (
    `M${pt(cx, cy - r)}C${pt(cx - k * r, cy - r)} ${pt(cx - r, cy - k * r)} ${pt(cx - r, cy)}` +
    `C${pt(cx - r, cy + k * r)} ${pt(cx - k * r, cy + r)} ${pt(cx, cy + r)}` +
    `C${pt(ix - ir * 0.7, cy + ir)} ${pt(ix - ir, cy + k * ir)} ${pt(ix - ir, cy)}` +
    `C${pt(ix - ir, cy - k * ir)} ${pt(ix - ir * 0.7, cy - ir)} ${pt(cx, cy - r)}Z`
  );
}

const rectD = (x1: number, y1: number, x2: number, y2: number) => `M${pt(x1, y1)}L${pt(x2, y1)}L${pt(x2, y2)}L${pt(x1, y2)}Z`;

function grow(b: BBox, by: number): BBox {
  return { minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by };
}

/* ── SVG element builders ── */

interface Ink {
  color: string;
  /** Stroke width (composition units). */
  sw: number;
}
const fill = (d: string, ink: Ink, opacity = 1) => `<path fill="${ink.color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} d="${d}"/>`;
const line = (d: string, ink: Ink, k = 1) => `<path fill="none" stroke="${ink.color}" stroke-width="${r1(ink.sw * k)}" d="${d}"/>`;

/** Washes: the frame colour, faint, so the frame reads as illuminated on any paper. */
const WASH = 0.09;
const BAND = 0.16;

/* ── frames ── */

export const ART_FRAMES: { id: string; labelAr: string }[] = [
  { id: 'unwan', labelAr: 'عنوان مذهّب' },
  { id: 'cartouche', labelAr: 'خرطوشة مفصّصة' },
  { id: 'mihrab', labelAr: 'محراب' },
  { id: 'khatam', labelAr: 'إطار الخاتم (نجوم)' },
  { id: 'shamsa', labelAr: 'شمسة مشعّة' },
  { id: 'tabula', labelAr: 'لوح بمقابض' },
];

/** A row of stars (and lozenges between them) along a band from (x1,y) to (x2,y), or vertical. */
function starRow(a: number, b: number, at: number, size: number, ink: Ink, vertical: boolean): string {
  const span = b - a;
  const n = Math.max(1, Math.round(span / (size * 2.6)));
  const step = span / n;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = a + step * (i + 0.5);
    const [x, y] = vertical ? [at, c] : [c, at];
    out.push(fill(starD(x, y, size, 8, 0.55), ink));
    if (i < n - 1) {
      const m = a + step * (i + 1);
      const [dx, dy] = vertical ? [at, m] : [m, at];
      out.push(fill(diamondD(dx, dy, size * 0.32, size * 0.32), ink));
    }
  }
  return out.join('');
}

/**
 * Draw an illuminated frame around `box`. Returns its SVG (drawn under the
 * text) and the box it occupies, or null for an id it does not know.
 */
export function drawArtFrame(id: string, box: BBox, color: string, em: number, sw: number): { svg: string; box: BBox } | null {
  const ink: Ink = { color, sw };
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  switch (id) {
    case 'unwan': {
      // a gilded headpiece: wash panel, a band of stars between double rules, a dome and finial on top
      const inner = grow(box, em * 0.35);
      const bt = em * 0.32;
      const outer = grow(inner, bt);
      const edge = grow(outer, em * 0.07);
      const band =
        fill(rectD(outer.minX, outer.minY, outer.maxX, inner.minY), ink, BAND) +
        fill(rectD(outer.minX, inner.maxY, outer.maxX, outer.maxY), ink, BAND) +
        fill(rectD(outer.minX, inner.minY, inner.minX, inner.maxY), ink, BAND) +
        fill(rectD(inner.maxX, inner.minY, outer.maxX, inner.maxY), ink, BAND);
      const s = bt * 0.36;
      const stars =
        starRow(inner.minX, inner.maxX, (outer.minY + inner.minY) / 2, s, ink, false) +
        starRow(inner.minX, inner.maxX, (outer.maxY + inner.maxY) / 2, s, ink, false) +
        starRow(inner.minY, inner.maxY, (outer.minX + inner.minX) / 2, s, ink, true) +
        starRow(inner.minY, inner.maxY, (outer.maxX + inner.maxX) / 2, s, ink, true);
      const corners = [
        [outer.minX + bt / 2, outer.minY + bt / 2],
        [outer.maxX - bt / 2, outer.minY + bt / 2],
        [outer.minX + bt / 2, outer.maxY - bt / 2],
        [outer.maxX - bt / 2, outer.maxY - bt / 2],
      ]
        .map(([x, y]) => fill(rosetteD(x, y, bt * 0.42, 8), ink))
        .join('');
      // the dome: an ogee arch rising from the top rule, doubled, a rosette inside, a finial on top
      const dw = Math.min(w * 0.55, em * 4.4) / 2;
      const dh = Math.min(em * 1.35, dw * 0.85);
      const top = edge.minY;
      const domeD = (k: number) =>
        `M${pt(cx - dw + k, top)}C${pt(cx - dw + k, top - (dh - k) * 0.55)} ${pt(cx - (dw - k) * 0.25, top - (dh - k) * 0.6)} ${pt(cx, top - dh + k)}` +
        `C${pt(cx + (dw - k) * 0.25, top - (dh - k) * 0.6)} ${pt(cx + dw - k, top - (dh - k) * 0.55)} ${pt(cx + dw - k, top)}Z`;
      const dome = domeD(0);
      const finial =
        fill(diamondD(cx, top - dh - em * 0.16, em * 0.08, em * 0.16), ink) +
        line(domeD(em * 0.1), ink, 0.5) +
        fill(rosetteD(cx, top - dh * 0.4, dh * 0.24, 8), ink) +
        fill(circleD(cx, top - dh * 0.4, dh * 0.06), ink, 0.4);
      const svg =
        fill(rectD(inner.minX, inner.minY, inner.maxX, inner.maxY), ink, WASH) +
        band +
        stars +
        corners +
        line(rectD(inner.minX, inner.minY, inner.maxX, inner.maxY), ink) +
        line(rectD(outer.minX, outer.minY, outer.maxX, outer.maxY), ink) +
        line(rectD(edge.minX, edge.minY, edge.maxX, edge.maxY), ink, 0.5) +
        fill(dome, ink, BAND) +
        line(dome, ink) +
        finial;
      return { svg, box: { ...grow(edge, em * 0.04), minY: top - dh - em * 0.3 } };
    }
    case 'cartouche': {
      // a lobed cartouche: scallops around an oval, a smooth oval inside, dots at the joins
      const rx = w / 2 + em * 0.7;
      const ry = Math.max(h / 2 + em * 0.45, rx * 0.28);
      const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
      const n = Math.min(56, Math.max(14, Math.round(perimeter / (em * 0.55)) & ~1));
      const depth = em * 0.16;
      const at = (i: number) => {
        const a = (i / n) * Math.PI * 2;
        return [cx + rx * Math.cos(a), cy + ry * Math.sin(a), a] as const;
      };
      let d = '';
      const dots: string[] = [];
      for (let i = 0; i < n; i++) {
        const [x1, y1] = at(i);
        const [x2, y2, a2] = at(i + 1);
        const am = (at(i)[2] + a2) / 2;
        // control point pushed out along the oval's normal
        const nx = Math.cos(am) / rx;
        const ny = Math.sin(am) / ry;
        const nl = Math.hypot(nx, ny) || 1;
        const mx = cx + rx * Math.cos(am) + (nx / nl) * depth * 2;
        const my = cy + ry * Math.sin(am) + (ny / nl) * depth * 2;
        d += (i === 0 ? `M${pt(x1, y1)}` : '') + `Q${pt(mx, my)} ${pt(x2, y2)}`;
        dots.push(fill(circleD(x1, y1, em * 0.035), ink));
      }
      d += 'Z';
      const innerD = ellipseD(cx, cy, rx - em * 0.16, ry - em * 0.16);
      const svg = fill(d, ink, WASH) + line(d, ink) + line(innerD, ink, 0.6) + dots.join('');
      return { svg, box: { minX: cx - rx - depth * 2, maxX: cx + rx + depth * 2, minY: cy - ry - depth * 2, maxY: cy + ry + depth * 2 } };
    }
    case 'mihrab': {
      // a pointed (ogee) arch on two columns, double outline, a star at the apex
      const p = em * 0.4;
      const draw = (k: number) => {
        const x1 = box.minX - p - k;
        const x2 = box.maxX + p + k;
        const b = box.maxY + p + k;
        const spring = box.minY - p * 0.5 - k;
        const half = (x2 - x1) / 2;
        const ah = Math.min(em * 1.8, half * 0.55) + k * 0.6;
        const m = (x1 + x2) / 2;
        return {
          d:
            `M${pt(x1, b)}L${pt(x1, spring)}` +
            `C${pt(x1, spring - ah * 0.55)} ${pt(m - half * 0.18, spring - ah * 0.62)} ${pt(m, spring - ah)}` +
            `C${pt(m + half * 0.18, spring - ah * 0.62)} ${pt(x2, spring - ah * 0.55)} ${pt(x2, spring)}` +
            `L${pt(x2, b)}Z`,
          x1,
          x2,
          b,
          spring,
          apex: spring - ah,
        };
      };
      const outerA = draw(em * 0.2);
      const innerA = draw(0);
      const capitals = [outerA.x1, outerA.x2]
        .map((x) => fill(rectD(x - em * 0.1, outerA.spring - em * 0.05, x + em * 0.1, outerA.spring + em * 0.05), ink) + fill(circleD(x, outerA.spring + em * 0.16, em * 0.05), ink))
        .join('');
      const base = fill(rectD(outerA.x1 - em * 0.12, outerA.b, outerA.x2 + em * 0.12, outerA.b + em * 0.08), ink);
      const svg =
        fill(outerA.d, ink, WASH) +
        line(outerA.d, ink) +
        line(innerA.d, ink, 0.6) +
        capitals +
        base +
        fill(starD((outerA.x1 + outerA.x2) / 2, outerA.apex - em * 0.2, em * 0.13, 8), ink);
      return { svg, box: { minX: outerA.x1 - em * 0.14, maxX: outerA.x2 + em * 0.14, minY: outerA.apex - em * 0.36, maxY: outerA.b + em * 0.1 } };
    }
    case 'khatam': {
      // a band of eight-pointed stars (khatam) with large stars in the corner blocks
      const inner = grow(box, em * 0.3);
      const bt = em * 0.42;
      const outer = grow(inner, bt);
      const s = bt * 0.38;
      const svg =
        fill(rectD(outer.minX, outer.minY, outer.maxX, inner.minY), ink, BAND) +
        fill(rectD(outer.minX, inner.maxY, outer.maxX, outer.maxY), ink, BAND) +
        fill(rectD(outer.minX, inner.minY, inner.minX, inner.maxY), ink, BAND) +
        fill(rectD(inner.maxX, inner.minY, outer.maxX, inner.maxY), ink, BAND) +
        starRow(inner.minX, inner.maxX, (outer.minY + inner.minY) / 2, s, ink, false) +
        starRow(inner.minX, inner.maxX, (outer.maxY + inner.maxY) / 2, s, ink, false) +
        starRow(inner.minY, inner.maxY, (outer.minX + inner.minX) / 2, s, ink, true) +
        starRow(inner.minY, inner.maxY, (outer.maxX + inner.maxX) / 2, s, ink, true) +
        [
          [outer.minX + bt / 2, outer.minY + bt / 2],
          [outer.maxX - bt / 2, outer.minY + bt / 2],
          [outer.minX + bt / 2, outer.maxY - bt / 2],
          [outer.maxX - bt / 2, outer.maxY - bt / 2],
        ]
          .map(([x, y]) => line(starD(x, y, bt * 0.46, 8, 0.7), ink, 0.8) + fill(starD(x, y, bt * 0.24, 8, 0.55), ink))
          .join('') +
        line(rectD(inner.minX, inner.minY, inner.maxX, inner.maxY), ink) +
        line(rectD(outer.minX, outer.minY, outer.maxX, outer.maxY), ink) +
        line(rectD(inner.minX + em * 0.06, inner.minY + em * 0.06, inner.maxX - em * 0.06, inner.maxY - em * 0.06), ink, 0.4);
      return { svg, box: grow(outer, em * 0.04) };
    }
    case 'shamsa': {
      // a sunburst medallion: an oval of alternating long and short rays around double rules
      const rx = w / 2 + em * 0.5;
      const ry = Math.max(h / 2 + em * 0.45, rx * 0.45);
      const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
      const n = Math.min(72, Math.max(24, Math.round(perimeter / (em * 0.3))));
      const rays: string[] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const a1 = ((i - 0.38) / n) * Math.PI * 2;
        const a2 = ((i + 0.38) / n) * Math.PI * 2;
        const long = i % 2 === 0 ? em * 0.42 : em * 0.24;
        const on = (t: number, out: number) => {
          const ex = Math.cos(t) * rx;
          const ey = Math.sin(t) * ry;
          const nx = Math.cos(t) / rx;
          const ny = Math.sin(t) / ry;
          const nl = Math.hypot(nx, ny) || 1;
          return [cx + ex + (nx / nl) * out, cy + ey + (ny / nl) * out];
        };
        const [bx1, by1] = on(a1, em * 0.06);
        const [bx2, by2] = on(a2, em * 0.06);
        const [tx, ty] = on(a, long);
        rays.push(`M${pt(bx1, by1)}L${pt(tx, ty)}L${pt(bx2, by2)}Z`);
      }
      const svg =
        fill(ellipseD(cx, cy, rx, ry), ink, WASH) +
        fill(rays.join(''), ink, 0.85) +
        line(ellipseD(cx, cy, rx, ry), ink) +
        line(ellipseD(cx, cy, rx - em * 0.14, ry - em * 0.14), ink, 0.6);
      const out = em * 0.46;
      return { svg, box: { minX: cx - rx - out, maxX: cx + rx + out, minY: cy - ry - out, maxY: cy + ry + out } };
    }
    case 'tabula': {
      // tabula ansata: a panel with dovetail handles (ansae), doubled, nails in the handles
      const draw = (k: number) => {
        const x1 = box.minX - em * 0.4 - k;
        const x2 = box.maxX + em * 0.4 + k;
        const t = box.minY - em * 0.3 - k;
        const b = box.maxY + em * 0.3 + k;
        const hh = (b - t) / 2;
        const ansa = Math.min(em * 0.9, hh * 1.2) + k;
        return {
          d:
            `M${pt(x1, t)}L${pt(x2, t)}L${pt(x2, cy - hh * 0.38)}L${pt(x2 + ansa, cy - hh * 0.72)}L${pt(x2 + ansa, cy + hh * 0.72)}` +
            `L${pt(x2, cy + hh * 0.38)}L${pt(x2, b)}L${pt(x1, b)}L${pt(x1, cy + hh * 0.38)}L${pt(x1 - ansa, cy + hh * 0.72)}` +
            `L${pt(x1 - ansa, cy - hh * 0.72)}L${pt(x1, cy - hh * 0.38)}Z`,
          x1,
          x2,
          t,
          b,
          ansa,
          hh,
        };
      };
      const o = draw(em * 0.16);
      const i = draw(0);
      const nails = [o.x1 - o.ansa * 0.5, o.x2 + o.ansa * 0.5].map((x) => fill(circleD(x, cy, em * 0.07), ink)).join('');
      const svg = fill(o.d, ink, WASH) + line(o.d, ink) + line(i.d, ink, 0.6) + nails;
      return { svg, box: { minX: o.x1 - o.ansa - em * 0.06, maxX: o.x2 + o.ansa + em * 0.06, minY: Math.min(o.t, cy - o.hh * 0.72) - em * 0.06, maxY: Math.max(o.b, cy + o.hh * 0.72) + em * 0.06 } };
    }
  }
  return null;
}

/* ── separators (100 units per em, 12 em × 1 em, centred on y = 50) ── */

export const ART_DIVIDERS: { id: string; labelAr: string }[] = [
  { id: 'divider-tazhib', labelAr: 'فاصل مذهّب بوريدة' },
  { id: 'divider-rosettes', labelAr: 'فاصل بسلسلة ورود' },
  { id: 'divider-khatam', labelAr: 'فاصل بنجوم متعاشقة' },
  { id: 'divider-hilal', labelAr: 'فاصل بهلال ونجمة' },
  { id: 'divider-scroll', labelAr: 'فاصل بتوريق متناظر' },
  { id: 'divider-diamonds', labelAr: 'فاصل بثلاث معيّنات' },
];

export function drawArtDivider(id: string, color: string): { svg: string; width: number; height: number } | null {
  const ink: Ink = { color, sw: 3 };
  const W = 1200;
  const cx = W / 2;
  const y = 50;
  const flank = (gap: number, thick: number) => fill(taperD(cx - gap, 60, y, thick), ink) + fill(taperD(cx + gap, W - 60, y, thick), ink);
  const endDots = (x: number) => fill(circleD(x, y, 5), ink) + fill(circleD(W - x, y, 5), ink);
  let svg = '';
  switch (id) {
    case 'divider-tazhib':
      svg =
        flank(70, 7) +
        endDots(40) +
        [cx - 190, cx + 190].map((x) => fill(diamondD(x, y, 16, 16), ink)).join('') +
        fill(circleD(cx, y, 40), ink, 0.18) +
        fill(rosetteD(cx, y, 40, 8, 0.4), ink) +
        line(circleD(cx, y, 46), ink, 0.7) +
        fill(circleD(cx, y, 8), ink);
      break;
    case 'divider-rosettes':
      svg =
        fill(lensD(80, cx - 50, y, 3.5), ink) +
        fill(lensD(cx + 50, W - 80, y, 3.5), ink) +
        endDots(55) +
        [
          [cx, 44],
          [cx - 240, 30],
          [cx + 240, 30],
        ]
          .map(([x, r]) => fill(circleD(x, y, r * 1.08), ink, 0.14) + fill(rosetteD(x, y, r, 8, 0.44), ink) + line(circleD(x, y, r * 1.08), ink, 0.5))
          .join('') +
        [cx - 120, cx + 120].map((x) => fill(diamondD(x, y, 9, 9), ink)).join('');
      break;
    case 'divider-khatam': {
      const parts: string[] = [];
      const n = 9;
      const step = 112;
      for (let i = 0; i < n; i++) {
        const x = cx + (i - (n - 1) / 2) * step;
        const big = i === (n - 1) / 2;
        const r = big ? 40 : 28;
        parts.push(line(starD(x, y, r, 8, 0.72), ink, big ? 1 : 0.8) + fill(starD(x, y, r * 0.48, 8, 0.6), ink));
        if (i < n - 1) parts.push(fill(diamondD(x + step / 2, y, 8, 8), ink));
      }
      svg = line(`M${pt(cx - ((n - 1) / 2) * step, y)}L${pt(cx + ((n - 1) / 2) * step, y)}`, ink, 0.5) + parts.join('');
      break;
    }
    case 'divider-hilal':
      svg = flank(90, 6) + endDots(40) + fill(crescentD(cx - 8, y, 38), ink) + fill(starD(cx + 16, y, 15, 8, 0.5), ink);
      break;
    case 'divider-scroll': {
      // mirrored acanthus scrolls from a central lozenge, ending in curls, leaves on the stem
      const half = (s: number) => {
        const x = (d: number) => cx + s * d;
        const stem: [number, number][] = [
          [x(26), y],
          [x(110), y - 48],
          [x(200), y + 46],
          [x(300), y],
        ];
        // leaves grow from the stem, pointing away from its curve
        const leaves = [0.28, 0.72]
          .map((tt, i) => {
            const [px, py, tx, ty] = bezierAt(stem, tt);
            const side = i === 0 ? -1 : 1;
            return fill(leafD(px, py, tx, ty, side, 46, 12), ink);
          })
          .join('');
        return (
          line(`M${pt(x(26), y)}C${pt(x(110), y - 48)} ${pt(x(200), y + 46)} ${pt(x(300), y)}C${pt(x(360), y - 26)} ${pt(x(400), y - 4)} ${pt(x(384), y + 14)}C${pt(x(370), y + 28)} ${pt(x(344), y + 14)} ${pt(x(352), y)}`, ink, 1.3) +
          line(`M${pt(x(300), y)}C${pt(x(380), y + 30)} ${pt(x(470), y - 10)} ${pt(x(540), y)}`, ink, 0.8) +
          leaves +
          fill(circleD(x(352), y, 5), ink) +
          fill(circleD(x(548), y, 4), ink)
        );
      };
      svg = half(1) + half(-1) + fill(diamondD(cx, y, 22, 30), ink) + fill(diamondD(cx, y, 9, 13), ink, 0.25);
      break;
    }
    case 'divider-diamonds':
      svg =
        flank(130, 5) +
        fill(diamondD(cx, y, 22, 30), ink) +
        line(diamondD(cx - 62, y, 16, 22), ink) +
        line(diamondD(cx + 62, y, 16, 22), ink) +
        fill(diamondD(cx - 62, y, 6, 8), ink) +
        fill(diamondD(cx + 62, y, 6, 8), ink);
      break;
    default:
      return null;
  }
  return { svg, width: W, height: 100 };
}
