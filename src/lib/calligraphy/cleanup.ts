/**
 * Character-preserving stroke cleanup (CL31, docs/cl31-stroke-cleanup.md):
 * remove hand tremor and pressure flicker, balance the ends, and drop
 * samples the line does not need — without moving the ends or any
 * intentional corner, and without changing how long the stroke took.
 * Pure: no DOM.
 */
import type { StrokeSample } from './brush';
import { simplify, turnAt } from './skeleton';

export interface CleanupOptions {
  /** Composition units per em. */
  em: number;
  /** 0 (nothing) – 1 (strong). */
  strength: number;
  /** Corner threshold in degrees (as the skeleton editor uses). */
  corner?: number;
}

/** The ends and every sharp corner: samples that never move and that smoothing never crosses. */
export function cleanupAnchors(points: StrokeSample[], em: number, corner = 55): number[] {
  if (points.length < 2) return points.map((_, i) => i);
  const span = em * 0.03;
  // judge corners on a lightly smoothed copy, so tremor never passes for a corner
  const probe = smoothRuns(points, [0, points.length - 1], em * 0.02, (q) => [q.x, q.y], (q, [x, y]) => ({ ...q, x, y }));
  const anchors = [0];
  for (let i = 1; i < points.length - 1; i++) {
    if (turnAt(probe, i, span) < corner) continue;
    const prev = anchors[anchors.length - 1];
    // one anchor per corner: the sharpest sample of a run
    if (prev !== 0 && i - prev <= 2) {
      if (turnAt(probe, i, span) > turnAt(probe, prev, span)) anchors[anchors.length - 1] = i;
    } else anchors.push(i);
  }
  anchors.push(points.length - 1);
  return anchors;
}

function arcLengths(points: StrokeSample[]): number[] {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return s;
}

/**
 * Gaussian smoothing by arc length inside each run between anchors.
 * `pick` reads the values, `put` writes them; anchors are left as they are.
 */
function smoothRuns(
  points: StrokeSample[],
  anchors: number[],
  window: number,
  read: (q: StrokeSample) => number[],
  write: (q: StrokeSample, v: number[]) => StrokeSample,
): StrokeSample[] {
  if (window <= 0) return points;
  const s = arcLengths(points);
  const out = points.slice();
  const sigma = window / 2;
  for (let a = 0; a + 1 < anchors.length; a++) {
    const from = anchors[a];
    const to = anchors[a + 1];
    for (let i = from + 1; i < to; i++) {
      const own = read(points[i]);
      const acc = own.map(() => 0);
      let wsum = 0;
      const add = (j: number) => {
        const d = s[j] - s[i];
        const w = Math.exp(-(d * d) / (2 * sigma * sigma));
        const v = read(points[j]);
        for (let k = 0; k < acc.length; k++) acc[k] += v[k] * w;
        wsum += w;
      };
      // arc length only grows: walk outwards from i and stop at the window's edge
      add(i);
      for (let j = i - 1; j >= from && s[i] - s[j] <= window; j--) add(j);
      for (let j = i + 1; j <= to && s[j] - s[i] <= window; j++) add(j);
      if (wsum > 0) {
        // near an anchor, the window is one-sided: blend less, so the line still reaches the anchor without a hook
        const reach = Math.min(s[i] - s[from], s[to] - s[i]);
        const k = Math.min(1, reach / window + 0.35);
        out[i] = write(points[i], acc.map((x, n) => own[n] + (x / wsum - own[n]) * k));
      }
    }
  }
  return out;
}

/** The stroke cleaned at `strength`. Short strokes (fewer than 4 samples) come back unchanged. */
export function cleanStroke(points: StrokeSample[], o: CleanupOptions): StrokeSample[] {
  const strength = Math.min(1, Math.max(0, o.strength));
  if (points.length < 4 || strength === 0) return points;
  const em = o.em;
  const anchors = cleanupAnchors(points, em, o.corner);

  // 1. wobble: positions
  let out = smoothRuns(
    points,
    anchors,
    em * 0.1 * strength,
    (q) => [q.x, q.y],
    (q, [x, y]) => ({ ...q, x, y }),
  );
  // 2. pressure flicker
  out = smoothRuns(
    out,
    anchors,
    em * 0.06 * strength,
    (q) => [q.p],
    (q, [p]) => ({ ...q, p: Math.min(1, Math.max(0, p)) }),
  );

  // 3. terminals: ease the ends' pressure towards the stroke's own just inside
  const s = arcLengths(out);
  const total = s[s.length - 1];
  const span = Math.min(em * 0.05, total / 4);
  if (span > 0) {
    const inside = (fromEnd: boolean) => {
      const ps = out.filter((_, i) => {
        const d = fromEnd ? total - s[i] : s[i];
        return d >= span && d <= span * 2;
      });
      if (!ps.length) return null;
      const sorted = ps.map((q) => q.p).sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };
    const pStart = inside(false);
    const pEnd = inside(true);
    out = out.map((q, i) => {
      const dStart = s[i];
      const dEnd = total - s[i];
      if (pStart !== null && dStart < span) return { ...q, p: q.p + (pStart - q.p) * (1 - dStart / span) * strength };
      if (pEnd !== null && dEnd < span) return { ...q, p: q.p + (pEnd - q.p) * (1 - dEnd / span) * strength };
      return q;
    });
  }

  // 4. simplify: drop samples the line does not need; anchors, ends (and so the timing) stay
  const keep = new Set(simplify(out, em * (0.002 + 0.003 * strength)));
  for (const a of anchors) keep.add(a);
  return out.filter((_, i) => keep.has(i));
}

export interface CleanupReport {
  removed: number;
  /** Mean and largest distance a kept sample moved, in em. */
  meanShift: number;
  maxShift: number;
}

/** What a cleanup changed (matching kept samples by their time when there is one, else by order). */
export function cleanupReport(before: StrokeSample[], after: StrokeSample[], em: number): CleanupReport {
  const removed = before.length - after.length;
  if (!after.length) return { removed, meanShift: 0, maxShift: 0 };
  // samples keep their identity through smoothing except position/pressure: match by time, else nearest index
  const timed = before.every((q) => q.t !== undefined);
  let j = 0;
  let sum = 0;
  let max = 0;
  for (const q of after) {
    let src: StrokeSample | undefined;
    if (timed) {
      while (j < before.length && before[j].t !== q.t) j++;
      src = before[j];
    } else src = before[Math.min(before.length - 1, Math.round((after.indexOf(q) / Math.max(1, after.length - 1)) * (before.length - 1)))];
    if (!src) continue;
    const d = Math.hypot(q.x - src.x, q.y - src.y) / em;
    sum += d;
    if (d > max) max = d;
  }
  return { removed, meanShift: sum / after.length, maxShift: max };
}
