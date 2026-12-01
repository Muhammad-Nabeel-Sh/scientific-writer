/**
 * Ornaments of the Arabic book (CL28): the decoration of manuscripts and of
 * printed textbooks, as used to mark structure.
 *
 * - Shamsa and rosettes: closure at a chapter's end (khatima), title pages.
 * - Arabesque (tawriq): vines and palmettes for headpieces and corner spandrels.
 * - Interlace (dafira): braided bands between rules and exercises.
 * - Typographic fleurons and dingbats of the Bulaq press: stars, crescents,
 *   the three-star asterism, the pointing hand.
 * - Ruling (jadwal): thin inner and thicker outer rules, often rubricated in red.
 * - Commentary framing (hashiya): the lesson boxed, its commentary around it.
 * - Scalloped (multifoil) mihrab arches.
 *
 * Same rules as ornament-art.ts: only path (absolute M/L/Q/C/Z), circle,
 * rect and line, no transforms, so every export (TikZ included) draws them.
 */
import type { BBox } from './compose';
import { bezierAt, circleD, crescentD, diamondD, leafD, rosetteD, starD } from './ornament-art';

const r1 = (n: number) => +n.toFixed(1);
const pt = (x: number, y: number) => `${r1(x)} ${r1(y)}`;

interface Ink {
  color: string;
  sw: number;
}
const fill = (d: string, ink: Ink, opacity = 1) => `<path fill="${ink.color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} d="${d}"/>`;
const line = (d: string, ink: Ink, k = 1, color = ink.color) => `<path fill="none" stroke="${color}" stroke-width="${r1(ink.sw * k)}" d="${d}"/>`;
const rectD = (x1: number, y1: number, x2: number, y2: number) => `M${pt(x1, y1)}L${pt(x2, y1)}L${pt(x2, y2)}L${pt(x1, y2)}Z`;
const grow = (b: BBox, by: number): BBox => ({ minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by });
const WASH = 0.09;
/** Rubrication: the red of manuscript and textbook ruling. */
const RUBRIC = '#b71c1c';
/** The paper the interlace's gaps show (content is always printed on white). */
const PAPER = '#ffffff';

/** Rotate (x, y) about (cx, cy) by `deg` degrees. */
function rot(x: number, y: number, cx: number, cy: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}

/** A teardrop petal from (x, y) towards `deg` (0 = up), `len` long, `w` wide. */
function petalD(x: number, y: number, deg: number, len: number, w: number): string {
  const a = ((deg - 90) * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const tip = [x + ux * len, y + uy * len];
  const c1 = [x + ux * len * 0.55 - uy * w, y + uy * len * 0.55 + ux * w];
  const c2 = [x + ux * len * 0.55 + uy * w, y + uy * len * 0.55 - ux * w];
  return `M${pt(x, y)}C${pt(c1[0], c1[1])} ${pt(tip[0] - uy * w * 0.25, tip[1] + ux * w * 0.25)} ${pt(tip[0], tip[1])}C${pt(tip[0] + uy * w * 0.25, tip[1] - ux * w * 0.25)} ${pt(c2[0], c2[1])} ${pt(x, y)}Z`;
}

/** An ivy leaf (hedera, the printer's fleuron ❧): a heart with its tip towards `deg` (0 = down). */
function hederaD(cx: number, cy: number, s: number, deg: number): string {
  const P = (x: number, y: number) => pt(...rot(cx + x * s, cy + y * s, cx, cy, deg));
  return (
    `M${P(0, -0.35)}C${P(-0.35, -1.05)} ${P(-1.25, -0.45)} ${P(-0.75, 0.15)}` +
    `C${P(-0.45, 0.5)} ${P(-0.12, 0.7)} ${P(0, 1)}` +
    `C${P(0.12, 0.7)} ${P(0.45, 0.5)} ${P(0.75, 0.15)}` +
    `C${P(1.25, -0.45)} ${P(0.35, -1.05)} ${P(0, -0.35)}Z`
  );
}

/** A small spiral curl (a vine's end) from (x, y), turning to `side` (±1). */
function curlD(x: number, y: number, r: number, side: number): string {
  return `M${pt(x, y)}C${pt(x + side * r * 1.4, y - r * 1.2)} ${pt(x + side * r * 2.2, y + r * 0.6)} ${pt(x + side * r, y + r * 0.7)}C${pt(x + side * r * 0.3, y + r * 0.75)} ${pt(x + side * r * 0.4, y)} ${pt(x + side * r * 0.9, y + r * 0.15)}`;
}

/* ── frames ── */

export const CLASSIC_FRAMES: { id: string; labelAr: string }[] = [
  { id: 'jadwal', labelAr: 'جدول ثلاثي' },
  { id: 'jadwal-red', labelAr: 'جدول بحمرة' },
  { id: 'hashiya', labelAr: 'إطار الحاشية' },
  { id: 'mihrab-lobed', labelAr: 'محراب مفصّص' },
];

/** The segment of the line y = x + c inside a rectangle (hatching), or null. */
function hatch(c: number, x1: number, y1: number, x2: number, y2: number): string | null {
  const xa = Math.max(x1, y1 - c);
  const xb = Math.min(x2, y2 - c);
  if (xb - xa < 1) return null;
  return `M${pt(xa, xa + c)}L${pt(xb, xb + c)}`;
}

export function drawClassicFrame(id: string, box: BBox, color: string, em: number, sw: number): { svg: string; box: BBox } | null {
  const ink: Ink = { color, sw };
  switch (id) {
    case 'jadwal':
    case 'jadwal-red': {
      // ruling: a thick outer rule, two thin inner ones (in red for the rubricated jadwal)
      const inner = id === 'jadwal-red' ? RUBRIC : color;
      const a = grow(box, em * 0.3);
      const b = grow(box, em * 0.42);
      const c = grow(box, em * 0.6);
      const svg =
        line(rectD(a.minX, a.minY, a.maxX, a.maxY), ink, 0.9, inner) +
        line(rectD(b.minX, b.minY, b.maxX, b.maxY), ink, 0.9, inner) +
        line(rectD(c.minX, c.minY, c.maxX, c.maxY), ink, 2.4);
      return { svg, box: grow(c, sw * 1.3 + em * 0.02) };
    }
    case 'hashiya': {
      // the lesson boxed; its commentary on three sides (top, outer margin, bottom),
      // drawn as angled lines of text as in printed sharh-and-hashiya pages
      const core = grow(box, em * 0.3);
      const band = em * 0.95;
      const out: BBox = { minX: core.minX - band, minY: core.minY - band, maxX: core.maxX + em * 0.18, maxY: core.maxY + band };
      const rects: [number, number, number, number][] = [
        [out.minX, out.minY, out.maxX, core.minY - em * 0.08],
        [out.minX, core.maxY + em * 0.08, out.maxX, out.maxY],
        [out.minX, core.minY - em * 0.08, core.minX - em * 0.08, core.maxY + em * 0.08],
      ];
      const lines: string[] = [];
      const step = em * 0.17;
      for (const [x1, y1, x2, y2] of rects) {
        const pad = em * 0.1;
        for (let c = y1 - x2; c <= y2 - x1; c += step) {
          const d = hatch(c, x1 + pad, y1 + pad, x2 - pad, y2 - pad);
          if (d) lines.push(d);
        }
      }
      const svg =
        `<path fill="none" stroke="${color}" stroke-width="${r1(sw * 0.55)}" d="${lines.join('')}"/>` +
        fill(rectD(core.minX, core.minY, core.maxX, core.maxY), ink, WASH) +
        line(rectD(core.minX, core.minY, core.maxX, core.maxY), ink, 1.4) +
        line(rectD(core.minX - em * 0.06, core.minY - em * 0.06, core.maxX + em * 0.06, core.maxY + em * 0.06), ink, 0.5) +
        line(rectD(out.minX, out.minY, out.maxX, out.maxY), ink, 1.6);
      return { svg, box: grow(out, sw + em * 0.02) };
    }
    case 'mihrab-lobed': {
      // a multifoil arch: the ogee arch's soffit cut into lobes, on two columns
      const p = em * 0.4;
      const x1 = box.minX - p - em * 0.2;
      const x2 = box.maxX + p + em * 0.2;
      const b = box.maxY + p + em * 0.2;
      const spring = box.minY - p * 0.5 - em * 0.2;
      const half = (x2 - x1) / 2;
      const ah = Math.min(em * 1.9, half * 0.58);
      const m = (x1 + x2) / 2;
      const leftC: [number, number][] = [
        [x1, spring],
        [x1, spring - ah * 0.55],
        [m - half * 0.18, spring - ah * 0.62],
        [m, spring - ah],
      ];
      const rightC: [number, number][] = [
        [m, spring - ah],
        [m + half * 0.18, spring - ah * 0.62],
        [x2, spring - ah * 0.55],
        [x2, spring],
      ];
      const outer =
        `M${pt(x1, b)}L${pt(x1, spring)}C${pt(leftC[1][0], leftC[1][1])} ${pt(leftC[2][0], leftC[2][1])} ${pt(m, spring - ah)}` +
        `C${pt(rightC[1][0], rightC[1][1])} ${pt(rightC[2][0], rightC[2][1])} ${pt(x2, spring)}L${pt(x2, b)}Z`;
      // lobes: points along the arch, joined by arcs bulging into the opening
      const lobes = 4;
      const pts: [number, number][] = [];
      for (let i = 0; i <= lobes; i++) pts.push(bezierAt(leftC, i / lobes).slice(0, 2) as [number, number]);
      for (let i = 1; i <= lobes; i++) pts.push(bezierAt(rightC, i / lobes).slice(0, 2) as [number, number]);
      const inset = em * 0.22;
      const cxA = m;
      const cyA = (spring + b) / 2;
      const shrink = ([x, y]: [number, number]): [number, number] => {
        const dx = cxA - x;
        const dy = cyA - y;
        const l = Math.hypot(dx, dy) || 1;
        return [x + (dx / l) * inset, y + (dy / l) * inset];
      };
      let lobed = `M${pt(x1 + inset, b - inset)}L${pt(...shrink(pts[0]))}`;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = shrink(pts[i]);
        const c = shrink(pts[i + 1]);
        const mx = (a[0] + c[0]) / 2;
        const my = (a[1] + c[1]) / 2;
        // bulge towards the inside of the arch
        const dx = cxA - mx;
        const dy = cyA - my;
        const l = Math.hypot(dx, dy) || 1;
        const k = Math.hypot(c[0] - a[0], c[1] - a[1]) * 0.45;
        lobed += `Q${pt(mx + (dx / l) * k, my + (dy / l) * k)} ${pt(c[0], c[1])}`;
      }
      lobed += `L${pt(x2 - inset, b - inset)}Z`;
      const capitals = [x1, x2].map((x) => fill(rectD(x - em * 0.1, spring - em * 0.05, x + em * 0.1, spring + em * 0.05), ink)).join('');
      const svg =
        fill(outer, ink, WASH) +
        line(outer, ink) +
        line(lobed, ink, 0.8) +
        pts.slice(1, -1).map((q) => fill(circleD(...shrink(q), em * 0.035), ink)).join('') +
        capitals +
        fill(rectD(x1 - em * 0.12, b, x2 + em * 0.12, b + em * 0.08), ink) +
        fill(starD(m, spring - ah - em * 0.2, em * 0.13, 8), ink);
      return { svg, box: { minX: x1 - em * 0.14, maxX: x2 + em * 0.14, minY: spring - ah - em * 0.36, maxY: b + em * 0.1 } };
    }
  }
  return null;
}

/* ── separators (1200 × 100) and motifs (their own size) ── */

export const CLASSIC_SEPARATORS: { id: string; labelAr: string }[] = [
  { id: 'divider-dafira', labelAr: 'ضفيرة (تعاشق)' },
  { id: 'divider-tawriq', labelAr: 'توريق بأوراق' },
  { id: 'divider-fleurons', labelAr: 'أوراق مطبعية' },
  { id: 'divider-bulaq', labelAr: 'نجوم وأهلّة (بولاق)' },
];

export const CLASSIC_MOTIFS: { id: string; labelAr: string }[] = [
  { id: 'divider-khatima', labelAr: 'شمسة الخاتمة' },
  { id: 'divider-rosette', labelAr: 'وريدة' },
  { id: 'divider-palmette', labelAr: 'نخيلة (بالميت)' },
  { id: 'divider-spandrel', labelAr: 'زاوية توريق' },
  { id: 'divider-asterism', labelAr: 'ثلاث نجوم ⁂' },
  { id: 'divider-manicule', labelAr: 'يد مشيرة' },
];

/** Is this a stand-alone motif (rather than a horizontal separator)? */
export function isMotif(id: string): boolean {
  return CLASSIC_MOTIFS.some((m) => m.id === id);
}

export function drawClassicDivider(id: string, color: string): { svg: string; width: number; height: number } | null {
  const ink: Ink = { color, sw: 3 };
  const W = 1200;
  const cx = W / 2;
  const y = 50;
  switch (id) {
    case 'divider-dafira': {
      // two strands braided over and under each other between two fine rules
      const amp = 22;
      const lambda = 120;
      const x0 = 120;
      const x1 = 1080;
      const halfWaves = Math.round((x1 - x0) / (lambda / 2));
      const strand = (sign: number, from: number, to: number) => {
        const pts: string[] = [];
        for (let x = from; x <= to + 0.01; x += 6) pts.push(pt(x, y + sign * amp * Math.sin(((x - x0) * 2 * Math.PI) / lambda)));
        return `M${pts.join('L')}`;
      };
      const parts: string[] = [];
      for (let i = 0; i < halfWaves; i++) {
        const a = x0 + (i * lambda) / 2;
        const b = a + lambda / 2;
        const [under, over] = i % 2 ? [1, -1] : [-1, 1];
        parts.push(line(strand(under, a, b), ink, 2.4));
        // the strand on top: a paper-coloured halo first, so the one beneath reads as passing under
        parts.push(line(strand(over, a + 4, b - 4), ink, 4.6, PAPER));
        parts.push(line(strand(over, a, b), ink, 2.4));
      }
      const rules = line(`M${pt(x0 - 40, y - 36)}L${pt(x1 + 40, y - 36)}M${pt(x0 - 40, y + 36)}L${pt(x1 + 40, y + 36)}`, ink, 0.6);
      const ends = fill(diamondD(x0 - 60, y, 14, 20), ink) + fill(diamondD(x1 + 60, y, 14, 20), ink);
      return { svg: rules + parts.join('') + ends, width: W, height: 100 };
    }
    case 'divider-tawriq': {
      // an arabesque vine: a waving stem with leaves on alternate sides, curls at the ends, a rosette at the centre
      const amp = 16;
      const lambda = 200;
      const from = 110;
      const to = 1090;
      const yAt = (x: number) => y + amp * Math.sin(((x - from) * 2 * Math.PI) / lambda);
      const stem: string[] = [];
      for (let x = from; x <= to; x += 8) stem.push(pt(x, yAt(x)));
      const leaves: string[] = [];
      for (let x = from + lambda / 4; x < to - 20; x += lambda / 2) {
        if (Math.abs(x - cx) < 60) continue;
        const dx = 1;
        const dy = ((amp * 2 * Math.PI) / lambda) * Math.cos(((x - from) * 2 * Math.PI) / lambda);
        const l = Math.hypot(dx, dy);
        const side = Math.sin(((x - from) * 2 * Math.PI) / lambda) > 0 ? 1 : -1;
        leaves.push(fill(leafD(x, yAt(x), dx / l, dy / l, side, 40, 11), ink));
      }
      const svg =
        line(`M${stem.join('L')}`, ink, 1.1) +
        leaves.join('') +
        line(curlD(from, yAt(from), 18, -1), ink, 1.1) +
        line(curlD(to, yAt(to), 18, 1), ink, 1.1) +
        fill(circleD(cx, y, 30), ink, 0.15) +
        fill(rosetteD(cx, y, 30, 8, 0.45), ink);
      return { svg, width: W, height: 100 };
    }
    case 'divider-fleurons': {
      // printers' ivy leaves (❧): one hanging at the centre, two turned outwards
      const svg =
        fill(hederaD(cx, y - 4, 40, 0), ink) +
        fill(hederaD(cx - 140, y, 30, 90), ink) +
        fill(hederaD(cx + 140, y, 30, -90), ink) +
        line(`M${pt(cx - 175, y)}L${pt(cx - 420, y)}M${pt(cx + 175, y)}L${pt(cx + 420, y)}`, ink, 0.6) +
        fill(circleD(cx - 440, y, 5), ink) +
        fill(circleD(cx + 440, y, 5), ink);
      return { svg, width: W, height: 100 };
    }
    case 'divider-bulaq': {
      // a row of cast stars and crescents, as the Bulaq press set between examples
      const parts: string[] = [];
      const n = 9;
      const step = 100;
      for (let i = 0; i < n; i++) {
        const x = cx + (i - (n - 1) / 2) * step;
        if (i % 2 === 0) parts.push(fill(starD(x, y, i === (n - 1) / 2 ? 32 : 24, 6, 0.42), ink));
        else parts.push(fill(crescentD(x - 4, y, 20), ink));
      }
      return { svg: parts.join(''), width: W, height: 100 };
    }

    /* motifs: stand-alone, at their own size */
    case 'divider-khatima': {
      // a closing shamsa: rays around a double ring, a sixteen-petal rosette, a star at the heart
      const c = 200;
      const R = 140;
      const rays: string[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        const da = Math.PI / 32 * 0.75;
        const tip = i % 2 ? R + 32 : R + 54;
        rays.push(`M${pt(c + Math.cos(a - da) * (R + 4), c + Math.sin(a - da) * (R + 4))}L${pt(c + Math.cos(a) * tip, c + Math.sin(a) * tip)}L${pt(c + Math.cos(a + da) * (R + 4), c + Math.sin(a + da) * (R + 4))}Z`);
      }
      const svg =
        fill(circleD(c, c, R), ink, WASH * 1.6) +
        fill(rays.join(''), ink) +
        line(circleD(c, c, R), ink, 1.6) +
        line(circleD(c, c, R - 12), ink, 0.8) +
        fill(rosetteD(c, c, 96, 16, 0.3), ink) +
        fill(circleD(c, c, 44), ink, 0.25) +
        fill(starD(c, c, 40, 8, 0.6), ink) +
        `<circle cx="${c}" cy="${c}" r="9" fill="${PAPER}"/>`;
      return { svg, width: 400, height: 400 };
    }
    case 'divider-rosette': {
      const c = 150;
      const svg =
        fill(circleD(c, c, 128), ink, WASH * 1.5) +
        line(circleD(c, c, 128), ink, 1.2) +
        fill(rosetteD(c, c, 118, 12, 0.32), ink) +
        `<circle cx="${c}" cy="${c}" r="46" fill="${PAPER}"/>` +
        fill(rosetteD(c, c, 40, 6, 0.5), ink) +
        line(circleD(c, c, 46), ink, 0.8);
      return { svg, width: 300, height: 300 };
    }
    case 'divider-palmette': {
      // a palmette: lobes fanning from a calyx, two volutes curling outwards
      const bx = 150;
      const by = 250;
      const lobes = [
        [0, 170, 30],
        [-24, 150, 26],
        [24, 150, 26],
        [-48, 122, 22],
        [48, 122, 22],
        [-70, 92, 18],
        [70, 92, 18],
      ];
      const svg =
        lobes.map(([deg, len, w]) => fill(petalD(bx, by - 18, deg, len, w), ink)).join('') +
        fill(`M${pt(bx - 46, by)}Q${pt(bx, by - 52)} ${pt(bx + 46, by)}Q${pt(bx, by + 18)} ${pt(bx - 46, by)}Z`, ink) +
        line(curlD(bx - 40, by + 6, 26, -1), ink, 2) +
        line(curlD(bx + 40, by + 6, 26, 1), ink, 2);
      return { svg, width: 300, height: 300 };
    }
    case 'divider-spandrel': {
      // a corner spandrel (top-right; turn it with the placement): vines along both edges, a palmette on the diagonal
      const c = 280;
      const top: [number, number][] = [
        [c, 20],
        [200, 20],
        [120, 70],
        [40, 40],
      ];
      const side: [number, number][] = [
        [c, 20],
        [c, 100],
        [230, 180],
        [260, 260],
      ];
      const leavesOn = (curve: [number, number][], side: number) =>
        [0.3, 0.55, 0.8]
          .map((tt) => {
            const [x, y2, tx, ty] = bezierAt(curve, tt);
            return fill(leafD(x, y2, tx, ty, side, 34, 9), ink);
          })
          .join('');
      const svg =
        line(`M${pt(c + 10, 10)}L${pt(10, 10)}M${pt(c + 10, 10)}L${pt(c + 10, 290)}`, ink, 1.4) +
        line(`M${pt(top[0][0], top[0][1])}C${pt(top[1][0], top[1][1])} ${pt(top[2][0], top[2][1])} ${pt(top[3][0], top[3][1])}`, ink, 1.4) +
        line(`M${pt(side[0][0], side[0][1])}C${pt(side[1][0], side[1][1])} ${pt(side[2][0], side[2][1])} ${pt(side[3][0], side[3][1])}`, ink, 1.4) +
        leavesOn(top, 1) +
        leavesOn(side, -1) +
        [-45 - 180, -45 - 180 - 28, -45 - 180 + 28].map((deg, i) => fill(petalD(c - 8, 28, deg + 90, i ? 70 : 92, i ? 13 : 17), ink)).join('') +
        fill(rosetteD(c, 20, 18, 8, 0.45), ink) +
        line(curlD(40, 40, 14, -1), ink, 1.2) +
        line(curlD(260, 260, 14, 1), ink, 1.2);
      return { svg, width: 300, height: 300 };
    }
    case 'divider-asterism': {
      const svg = fill(starD(150, 70, 52, 8, 0.5), ink) + fill(starD(86, 182, 52, 8, 0.5), ink) + fill(starD(214, 182, 52, 8, 0.5), ink);
      return { svg, width: 300, height: 260 };
    }
    case 'divider-manicule': {
      // a printer's pointing hand (☚), pointing towards the text (left)
      const svg =
        // cuff
        fill(rectD(400, 54, 470, 146), ink, 0.18) +
        line(rectD(400, 54, 470, 146), ink, 1.6) +
        line(`M${pt(418, 54)}L${pt(418, 146)}`, ink, 1) +
        // palm and back of the hand
        fill(`M${pt(400, 60)}Q${pt(330, 44)} ${pt(270, 56)}L${pt(250, 62)}L${pt(250, 140)}Q${pt(320, 156)} ${pt(400, 140)}Z`, ink, 0.12) +
        line(`M${pt(400, 60)}Q${pt(330, 44)} ${pt(270, 56)}M${pt(250, 140)}Q${pt(320, 156)} ${pt(400, 140)}`, ink, 1.6) +
        // index finger, pointing
        fill(`M${pt(270, 56)}L${pt(60, 58)}Q${pt(36, 72)} ${pt(60, 86)}L${pt(262, 86)}Z`, ink, 0.12) +
        line(`M${pt(270, 56)}L${pt(60, 58)}Q${pt(36, 72)} ${pt(60, 86)}L${pt(262, 86)}`, ink, 1.6) +
        line(`M${pt(70, 62)}Q${pt(62, 72)} ${pt(70, 82)}`, ink, 0.8) +
        // three folded fingers
        [86, 104, 122]
          .map((fy, i) => {
            const x = 210 + i * 8;
            return line(`M${pt(262, fy)}L${pt(x, fy)}Q${pt(x - 18, fy + 9)} ${pt(x, fy + 18)}L${pt(258, fy + 18)}`, ink, 1.4);
          })
          .join('') +
        line(`M${pt(250, 140)}L${pt(232, 140)}Q${pt(216, 132)} ${pt(232, 124)}`, ink, 1.4);
      return { svg, width: 500, height: 200 };
    }
  }
  return null;
}
