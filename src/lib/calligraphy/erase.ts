/**
 * Vector-aware erasing and restoration (CL33, docs/cl33-brush-controls.md).
 *
 * The **cut** eraser removes only the part of a stroke under the eraser: the
 * pen samples inside its disc go, and a stroke the disc crosses is split in
 * two. Every piece keeps the nib, preset and mark of the stroke it came
 * from and its samples keep their pressure, tilt and twist; each later
 * piece gets its own id and a pen-down clock moved to where it starts, so
 * replay still plays the pieces when and as they were written.
 *
 * The **restore** brush removes texture — edge softness and ink load —
 * from the strokes it touches without changing their paths. Pure: no DOM.
 */
import { newStrokeId, type BrushStroke, type StrokeSample } from './brush';

/** Distance from p to the segment a–b. */
function segmentDistance(p: { x: number; y: number }, a: StrokeSample, b: StrokeSample): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Does a disc at (x, y) touch the stroke's centre line? */
export function touches(stroke: BrushStroke, x: number, y: number, radius: number): boolean {
  const pts = stroke.points;
  if (pts.length === 1) return Math.hypot(pts[0].x - x, pts[0].y - y) <= radius;
  for (let i = 1; i < pts.length; i++) if (segmentDistance({ x, y }, pts[i - 1], pts[i]) <= radius) return true;
  return false;
}

/**
 * The stroke with the disc at (x, y) cut out of it: 0 pieces (all erased),
 * 1 (trimmed, or untouched — then the same object), or more.
 */
export function cutStroke(stroke: BrushStroke, x: number, y: number, radius: number, newId: () => string = newStrokeId): BrushStroke[] {
  const pts = stroke.points;
  if (!touches(stroke, x, y, radius)) return [stroke];
  const inside = pts.map((q) => Math.hypot(q.x - x, q.y - y) <= radius);
  const runs: StrokeSample[][] = [];
  let cur: StrokeSample[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (inside[i]) {
      if (cur.length) runs.push(cur);
      cur = [];
      continue;
    }
    // a step that passes through the disc with both ends outside it is cut too
    if (cur.length && !inside[i - 1] && segmentDistance({ x, y }, pts[i - 1], pts[i]) <= radius) {
      runs.push(cur);
      cur = [];
    }
    cur.push(pts[i]);
  }
  if (cur.length) runs.push(cur);
  // a lone sample left beside the cut is a speck, not a stroke
  const pieces = runs.filter((r) => r.length >= 2);
  return pieces.map((run, k) => {
    const t0 = run[0].t;
    const later = k > 0 || run[0] !== pts[0];
    const piece: BrushStroke = { ...stroke, points: run };
    if (k > 0) piece.id = newId();
    if (later && t0 !== undefined) {
      // the piece starts where it was written: its clock begins at its own first sample
      piece.points = run.map((q) => ({ ...q, t: (q.t ?? t0) - t0 }));
      if (stroke.startedAt !== undefined) piece.startedAt = stroke.startedAt + t0;
    }
    return piece;
  });
}

/** Every stroke with the disc cut out; the same array when nothing was touched. */
export function cutStrokes(strokes: BrushStroke[], x: number, y: number, radius: number, newId: () => string = newStrokeId): BrushStroke[] {
  let changed = false;
  const out = strokes.flatMap((s) => {
    const pieces = cutStroke(s, x, y, radius, newId);
    if (pieces.length !== 1 || pieces[0] !== s) changed = true;
    return pieces;
  });
  return changed ? out : strokes;
}

/** Has the stroke any texture (softness, partial ink load) to remove? */
export function hasTexture(stroke: BrushStroke): boolean {
  return (stroke.nib.soft ?? 0) > 0 || (stroke.nib.load ?? 1) < 1;
}

/** The strokes the disc touches with their texture removed and their paths untouched. */
export function restoreStrokes(strokes: BrushStroke[], x: number, y: number, radius: number): BrushStroke[] {
  let changed = false;
  const out = strokes.map((s) => {
    if (!hasTexture(s) || !touches(s, x, y, radius)) return s;
    changed = true;
    const nib = { ...s.nib };
    delete nib.soft;
    delete nib.load;
    return { ...s, nib };
  });
  return changed ? out : strokes;
}
