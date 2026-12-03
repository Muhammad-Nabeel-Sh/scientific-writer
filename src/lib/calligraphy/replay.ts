/**
 * Stroke replay (CL29): a drawing played back as it was written, for
 * teaching and critique. Pure timeline arithmetic over the stored samples:
 * no DOM, no clock. The Draw tab advances `t` and draws `strokesAt(plan, t)`.
 */
import { isTimed, type BrushStroke, type StrokeSample } from './brush';

export interface ReplayOptions {
  /** Composition units per em (the font's upem). */
  em: number;
  /** Longest rest kept inside a stroke (ms); longer rests are shortened. */
  maxPause?: number;
  /** Gap between strokes (ms): the real one, clamped to [minGap, maxGap]. */
  minGap?: number;
  maxGap?: number;
  /** Writing speed for strokes without times (em per second). */
  nominalSpeed?: number;
}

export interface ReplayStroke {
  stroke: BrushStroke;
  /** Timeline start and end of the stroke (ms). */
  start: number;
  end: number;
  /** Timeline time of each sample (ms, non-decreasing). */
  times: number[];
}

export interface ReplayPlan {
  strokes: ReplayStroke[];
  /** Total length of the replay (ms). */
  duration: number;
}

const DEFAULTS = { maxPause: 1200, minGap: 150, maxGap: 1000, nominalSpeed: 3 };

/** Sample times relative to pen-down: recorded ones (rests shortened), or from length at a nominal speed. */
function relativeTimes(stroke: BrushStroke, o: Required<ReplayOptions>): number[] {
  const pts = stroke.points;
  if (!pts.length) return [];
  if (isTimed(stroke)) {
    const out = [0];
    for (let i = 1; i < pts.length; i++) {
      const dt = Math.max(0, (pts[i].t ?? 0) - (pts[i - 1].t ?? 0));
      out.push(out[i - 1] + Math.min(dt, o.maxPause));
    }
    return out;
  }
  const perUnit = 1000 / (o.nominalSpeed * o.em); // ms per composition unit
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * perUnit);
  return out;
}

/** Lay the strokes on one timeline, in the order they were drawn. */
export function planReplay(strokes: BrushStroke[], options: ReplayOptions): ReplayPlan {
  const o = { ...DEFAULTS, ...options } as Required<ReplayOptions>;
  const out: ReplayStroke[] = [];
  let clock = 0;
  for (let i = 0; i < strokes.length; i++) {
    const stroke = strokes[i];
    if (!stroke.points.length) continue;
    const rel = relativeTimes(stroke, o);
    if (out.length) {
      const prev = out[out.length - 1];
      const prevStroke = prev.stroke;
      // the real pause between pen-up and the next pen-down, when both are known
      let gap = o.minGap;
      if (prevStroke.startedAt !== undefined && stroke.startedAt !== undefined) {
        const prevLen = isTimed(prevStroke) ? (prevStroke.points[prevStroke.points.length - 1].t ?? 0) : prev.end - prev.start;
        gap = stroke.startedAt - (prevStroke.startedAt + prevLen);
      }
      clock += Math.min(o.maxGap, Math.max(o.minGap, gap));
    }
    const times = rel.map((t) => clock + t);
    const end = times[times.length - 1];
    out.push({ stroke, start: clock, end, times });
    clock = end;
  }
  return { strokes: out, duration: clock };
}

/** The point a stroke has reached at timeline time `t` (interpolated between samples). */
function cutAt(r: ReplayStroke, t: number): StrokeSample[] {
  const pts = r.stroke.points;
  if (t >= r.end) return pts;
  const out: StrokeSample[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (r.times[i] <= t) {
      out.push(pts[i]);
      continue;
    }
    const a = pts[i - 1];
    const b = pts[i];
    const span = r.times[i] - r.times[i - 1];
    const k = span > 0 ? (t - r.times[i - 1]) / span : 1;
    if (a && k > 0) out.push({ ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, p: a.p + (b.p - a.p) * k });
    break;
  }
  return out;
}

/** The ink at timeline time `t`: finished strokes whole, the one being written cut where the pen is. */
export function strokesAt(plan: ReplayPlan, t: number): BrushStroke[] {
  const out: BrushStroke[] = [];
  for (const r of plan.strokes) {
    if (r.start > t) break;
    const points = cutAt(r, t);
    if (points.length) out.push(points === r.stroke.points ? r.stroke : { ...r.stroke, points });
  }
  return out;
}

/** Where the pen is at time `t`, and which stroke it is writing; null between strokes and after the end. */
export function penAt(plan: ReplayPlan, t: number): { sample: StrokeSample; stroke: BrushStroke; index: number } | null {
  for (let i = 0; i < plan.strokes.length; i++) {
    const r = plan.strokes[i];
    if (t < r.start || t > r.end) continue;
    const pts = cutAt(r, t);
    const sample = pts[pts.length - 1];
    return sample ? { sample, stroke: r.stroke, index: i } : null;
  }
  return null;
}

export interface StrokeStats {
  /** Recorded writing time (ms), or null for strokes drawn before times were kept. */
  duration: number | null;
  /** Length of the pen path, in em. */
  length: number;
  /** Mean speed while moving (em per second), or null without times. */
  speed: number | null;
  /** Rests of at least `pauseMs` inside the stroke. */
  pauses: number;
}

/** How a stroke was written, for critique: time, length, speed and rests. */
export function strokeStats(stroke: BrushStroke, em: number, pauseMs = 150): StrokeStats {
  const pts = stroke.points;
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (!isTimed(stroke)) return { duration: null, length: length / em, speed: null, pauses: 0 };
  let pauses = 0;
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = (pts[i].t ?? 0) - (pts[i - 1].t ?? 0);
    if (dt >= pauseMs) pauses++;
    else moving += dt;
  }
  const duration = (pts[pts.length - 1].t ?? 0) - (pts[0].t ?? 0);
  return { duration, length: length / em, speed: moving > 0 ? length / em / (moving / 1000) : null, pauses };
}
