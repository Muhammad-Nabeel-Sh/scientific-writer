/**
 * Editable stroke skeletons (CL30): reshape a drawn stroke without redrawing
 * it and without losing how it was written.
 *
 * The skeleton is the stroke's own centre line (its pen samples). A few of
 * them become **handles**: the ends, the points where the line turns
 * sharply (intentional corners), and enough points between to follow the
 * curve. Dragging a handle moves the samples around it with a smooth
 * falloff that reaches zero at the neighbouring handles, so the rest of the
 * stroke stays put. Every sample keeps its pressure, time, tilt and twist:
 * the ink is re-derived from the same nib, and replay still plays the
 * stroke as it was written. Pure: no DOM.
 */
import type { StrokeSample } from './brush';

type Pt = { x: number; y: number };

/** Perpendicular distance from p to the segment a–b. */
function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Ramer–Douglas–Peucker over indices, iteratively (no recursion depth limits). */
export function simplify(points: Pt[], tolerance: number): number[] {
  if (points.length <= 2) return points.map((_, i) => i);
  const keep = new Set<number>([0, points.length - 1]);
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(points[i], points[a], points[b]);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep.add(at);
      stack.push([a, at], [at, b]);
    }
  }
  return [...keep].sort((x, y) => x - y);
}

/** Turning angle (degrees) at sample i, measured over a short span so jitter does not count. */
export function turnAt(points: Pt[], i: number, span: number): number {
  let a = i;
  let b = i;
  while (a > 0 && Math.hypot(points[i].x - points[a].x, points[i].y - points[a].y) < span) a--;
  while (b < points.length - 1 && Math.hypot(points[b].x - points[i].x, points[b].y - points[i].y) < span) b++;
  if (a === i || b === i) return 0;
  const ux = points[i].x - points[a].x;
  const uy = points[i].y - points[a].y;
  const vx = points[b].x - points[i].x;
  const vy = points[b].y - points[i].y;
  const cos = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

export interface HandleOptions {
  /** Composition units per em. */
  em: number;
  /** How closely the handles follow the line (em). */
  tolerance?: number;
  /** A turn sharper than this (degrees) is a corner and always gets a handle. */
  corner?: number;
  /** At most this many handles; the tolerance grows until they fit. */
  max?: number;
}

/**
 * The skeleton's handles: indices into the samples, in order, always
 * including both ends and every sharp corner.
 */
export function skeletonHandles(points: StrokeSample[], o: HandleOptions): number[] {
  if (!points.length) return [];
  if (points.length === 1) return [0];
  const max = o.max ?? 24;
  const corner = o.corner ?? 55;
  const span = o.em * 0.03;
  const corners: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (turnAt(points, i, span) < corner) continue;
    // one handle per corner: the sharpest sample of a run of corner samples
    const prev = corners[corners.length - 1];
    if (prev !== undefined && i - prev <= 2) {
      if (turnAt(points, i, span) > turnAt(points, prev, span)) corners[corners.length - 1] = i;
    } else corners.push(i);
  }
  let tolerance = o.tolerance ?? o.em * 0.02;
  let handles = simplify(points, tolerance);
  for (let guard = 0; guard < 30 && new Set([...handles, ...corners]).size > max; guard++) {
    tolerance *= 1.4;
    handles = simplify(points, tolerance);
  }
  return [...new Set([...handles, ...corners.slice(0, max)])].sort((a, b) => a - b);
}

/** Cumulative arc length along the samples. */
function arcLengths(points: Pt[]): number[] {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return s;
}

/** Smooth 0→1 (no kink where the falloff begins or ends). */
const smooth = (f: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, f)));

/**
 * How strongly each sample follows handle `h` (1 at the handle, easing to 0
 * at the neighbouring handles; an end handle pulls only its own side).
 */
export function handleWeights(points: StrokeSample[], handles: number[], h: number): number[] {
  const s = arcLengths(points);
  const at = handles[h];
  const prev = h > 0 ? handles[h - 1] : null;
  const next = h < handles.length - 1 ? handles[h + 1] : null;
  return points.map((_, i) => {
    if (i === at) return 1;
    if (i < at) {
      if (prev === null) return 1; // before the first handle: the stroke's own end moves with it
      if (i <= prev) return 0;
      const span = s[at] - s[prev];
      return span > 0 ? smooth((s[i] - s[prev]) / span) : 0;
    }
    if (next === null) return 1;
    if (i >= next) return 0;
    const span = s[next] - s[at];
    return span > 0 ? smooth((s[next] - s[i]) / span) : 0;
  });
}

/**
 * The samples with handle `h` moved by (dx, dy). Only positions change:
 * pressure, time, tilt and twist are the samples' own.
 */
export function moveHandle(points: StrokeSample[], handles: number[], h: number, dx: number, dy: number): StrokeSample[] {
  if (!points.length || h < 0 || h >= handles.length || (!dx && !dy)) return points;
  const w = handleWeights(points, handles, h);
  return points.map((q, i) => (w[i] ? { ...q, x: q.x + dx * w[i], y: q.y + dy * w[i] } : q));
}

/** The handle nearest (x, y) within `radius`, or -1. */
export function handleAt(points: StrokeSample[], handles: number[], x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius;
  handles.forEach((idx, h) => {
    const p = points[idx];
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bestD) {
      bestD = d;
      best = h;
    }
  });
  return best;
}

/** The sample nearest (x, y) within `radius`, or -1 (to add a handle there). */
export function sampleAt(points: StrokeSample[], x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius;
  points.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The handles with sample `index` added (kept sorted, no duplicates); returns the new handle's position. */
export function addHandle(handles: number[], index: number): { handles: number[]; h: number } {
  const next = [...new Set([...handles, index])].sort((a, b) => a - b);
  return { handles: next, h: next.indexOf(index) };
}

/** The skeleton as a thin polyline (for drawing it over the ink). */
export function skeletonPath(points: StrokeSample[]): string {
  if (!points.length) return '';
  return `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`;
}
