/**
 * Page-curl geometry for the flip book (in the manner of StPageFlip): the
 * turning page folds along a line, its turned-over part shows the back of
 * the leaf, and the page under it is revealed — all from one point, the
 * grabbed corner's position.
 *
 * Coordinates are screen pixels. The turning page is `page`; the spine is
 * its inner edge (`spineX`); `corner` is the outer corner being turned. For
 * a point M where that corner is now, the fold line is the perpendicular
 * bisector of corner→M: everything of the page nearer the corner than M is
 * folded over (reflected across that line).
 */
export interface Pt {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Curl {
  /** The part of the turning page still flat, in the page's own coordinates. */
  front: Pt[];
  /** The turned-over part, in the back page's own coordinates (the page it becomes). */
  back: Pt[];
  /** CSS matrix placing the back page (laid out at its final place) where the folded part is. */
  backMatrix: [number, number, number, number, number, number];
  /** The fold line on screen (for shading): a point on it and its angle (radians). */
  fold: { x: number; y: number; angle: number };
  /** 0 → 1: how far the turn has gone (for shadows). */
  progress: number;
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const len = (a: Pt) => Math.hypot(a.x, a.y);

/** Keep the page attached at the spine: the corner cannot leave the reach of the spine's corners. */
export function constrain(m: Pt, corner: Pt, page: Rect, spineX: number): Pt {
  const w = page.width;
  const near = { x: spineX, y: corner.y }; // the spine end on the corner's edge
  const far = { x: spineX, y: corner.y === page.top ? page.top + page.height : page.top };
  let p = { ...m };
  const d1 = sub(p, near);
  if (len(d1) > w) p = { x: near.x + (d1.x / len(d1)) * w, y: near.y + (d1.y / len(d1)) * w };
  const diag = Math.hypot(w, page.height);
  const d2 = sub(p, far);
  if (len(d2) > diag) p = { x: far.x + (d2.x / len(d2)) * diag, y: far.y + (d2.y / len(d2)) * diag };
  return p;
}

/** Clip a convex polygon to the half-plane where `keep(p)` is ≥ 0 (a linear function). */
function clip(poly: Pt[], f: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a);
    const fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** The curl for the corner now at `m` (already constrained). */
export function curl(page: Rect, spineX: number, corner: Pt, m: Pt): Curl {
  const q = { x: (corner.x + m.x) / 2, y: (corner.y + m.y) / 2 };
  const n = sub(corner, m); // points from the fold toward the corner
  const nl = len(n) || 1e-6;
  const nu = { x: n.x / nl, y: n.y / nl };
  // signed distance from the fold line, positive on the corner side (the folded part)
  const side = (p: Pt) => dot(sub(p, q), nu);
  const rect: Pt[] = [
    { x: page.left, y: page.top },
    { x: page.left + page.width, y: page.top },
    { x: page.left + page.width, y: page.top + page.height },
    { x: page.left, y: page.top + page.height },
  ];
  const flat = clip(rect, (p) => -side(p));
  const folded = clip(rect, side);

  // reflection across the fold line: p' = p − 2·side(p)·n̂
  const reflect = (p: Pt): Pt => {
    const s = side(p);
    return { x: p.x - 2 * s * nu.x, y: p.y - 2 * s * nu.y };
  };
  // the back page lies, flat, on the other side of the spine: mirror(p) = (2·spine − x, y)
  // a point b of it shows at reflect(mirror(b)); as an affine map b ↦ A·b + t:
  const o = reflect({ x: 2 * spineX, y: 0 });
  const ex = reflect({ x: 2 * spineX - 1, y: 0 });
  const ey = reflect({ x: 2 * spineX, y: 1 });
  const a = ex.x - o.x, b = ex.y - o.y, c = ey.x - o.x, d = ey.y - o.y;
  const backLeft = spineX < page.left + page.width / 2 ? spineX - page.width : spineX;
  // the back page's own origin (its top-left) is where its content starts
  const ox = backLeft, oy = page.top;
  const e = a * ox + c * oy + o.x;
  const f = b * ox + d * oy + o.y;

  const toPage = (p: Pt) => ({ x: p.x - page.left, y: p.y - page.top });
  // the folded part, seen on the back page: mirror of the turning page's points
  const toBack = (p: Pt) => ({ x: 2 * spineX - p.x - backLeft, y: p.y - page.top });

  const travel = Math.abs(m.x - corner.x) / (2 * page.width);
  return {
    front: flat.map(toPage),
    back: folded.map(toBack),
    backMatrix: [a, b, c, d, e, f],
    fold: { x: q.x, y: q.y, angle: Math.atan2(nu.y, nu.x) },
    progress: Math.min(1, Math.max(0, travel)),
  };
}

export const polygon = (pts: Pt[]) => (pts.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${pts.map((p) => `${p.x}px ${p.y}px`).join(', ')})`);
