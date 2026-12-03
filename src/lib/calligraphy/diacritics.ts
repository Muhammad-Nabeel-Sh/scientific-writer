/**
 * Diacritics as first-class marks, with optical placement (CL32,
 * docs/cl32-diacritic-placement.md).
 *
 * A drawn stroke may be a mark — a nuqṭa, a short ḥaraka or another small
 * sign — belonging to a letter stroke (its host). Placement measures the
 * host's *ink* where the mark is (the nib's footprint, not the centre line),
 * keeps a gap of so many nib widths, stacks marks in the order the writer
 * put them, and lays dot pairs and triples out as the scripts do. A
 * placement only translates a mark, so its shape, pressure, timing, tilt and
 * twist stay as written. Pure: no DOM.
 */
import { nibPolygon, pressureFactor, type BrushStroke, type MarkKind } from './brush';

type Pt = { x: number; y: number };
type Box = { minX: number; minY: number; maxX: number; maxY: number };
export type Side = 'above' | 'below';
type Kind = Exclude<MarkKind, 'none'>;

/** The nib's footprints along the stroke, densified so no gap is wider than half a nib. */
function footprints(stroke: BrushStroke, em: number): Pt[][] {
  const base = stroke.nib.size * em;
  const step = Math.max(em * 0.005, base * 0.5);
  const out: Pt[][] = [];
  const pts = stroke.points.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  pts.forEach((q, i) => {
    out.push(nibPolygon(stroke.nib, q, base * pressureFactor(stroke.nib, q.p), em));
    const next = pts[i + 1];
    if (!next) return;
    const n = Math.floor(Math.hypot(next.x - q.x, next.y - q.y) / step);
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1);
      const s = { ...q, x: q.x + (next.x - q.x) * f, y: q.y + (next.y - q.y) * f, p: q.p + (next.p - q.p) * f };
      out.push(nibPolygon(stroke.nib, s, base * pressureFactor(stroke.nib, s.p), em));
    }
  });
  return out;
}

function boxOf(polys: Pt[][]): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys)
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function pathLength(stroke: BrushStroke): number {
  let L = 0;
  for (let i = 1; i < stroke.points.length; i++) L += Math.hypot(stroke.points[i].x - stroke.points[i - 1].x, stroke.points[i].y - stroke.points[i - 1].y);
  return L;
}

/** The stroke's ink box (composition units), or null for a stroke with no samples. */
export function markBox(stroke: BrushStroke, em: number): Box | null {
  return boxOf(footprints(stroke, em));
}

/**
 * What a stroke is read as: the writer's word if given (`none` → null),
 * otherwise a guess from its ink size and path length against its nib width.
 */
export function markKind(stroke: BrushStroke, em: number): Kind | null {
  if (stroke.mark) return stroke.mark === 'none' ? null : stroke.mark;
  return guessMark(stroke, em);
}

/** The size-based guess alone (what an unset stroke is read as). */
export function guessMark(stroke: BrushStroke, em: number): Kind | null {
  const box = markBox(stroke, em);
  if (!box) return null;
  const b = stroke.nib.size * em;
  const ext = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const L = pathLength(stroke);
  if (L <= 1.5 * b && ext <= 2.6 * b) return 'dot';
  // a rāʾ or zāy is four or five nib widths tall: marks stay below that
  if (L <= 3.5 * b && ext <= 3.2 * b) return 'haraka';
  if (L <= 8 * b && ext <= 3.6 * b) return 'mark';
  return null;
}

/** The host's ink top and bottom over [x0, x1], or null where it has none. */
function profile(polys: Pt[][], x0: number, x1: number): { top: number; bottom: number } | null {
  let top = Infinity;
  let bottom = -Infinity;
  for (const poly of polys) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of poly) {
      if (p.x < lo) lo = p.x;
      if (p.x > hi) hi = p.x;
    }
    if (hi < x0 || lo > x1) continue;
    for (const p of poly) {
      if (p.y < top) top = p.y;
      if (p.y > bottom) bottom = p.y;
    }
  }
  return Number.isFinite(top) ? { top, bottom } : null;
}

export interface Placement {
  /** The mark (index into the strokes). */
  index: number;
  /** Its host (index into the strokes). */
  host: number;
  side: Side;
  kind: Kind;
  dx: number;
  dy: number;
}

export interface PlacementOptions {
  em: number;
  /** Clearance between a mark and what is under it, in the host's nib widths. */
  gap?: number;
  /** Place only this mark, against the others as they are. */
  only?: number;
  /** Moves smaller than this (nib widths) are not suggested. */
  threshold?: number;
}

interface MarkInfo {
  index: number;
  kind: Kind;
  box: Box;
  cx: number;
  cy: number;
  size: number;
  host: number;
  side: Side;
  /** Current distance from the host's ink (for stacking order). */
  dist: number;
}

/**
 * Where the marks would sit optically: one placement per mark that would
 * move by more than `threshold` nib widths.
 */
export function suggestPlacements(strokes: BrushStroke[], o: PlacementOptions): Placement[] {
  const em = o.em;
  const gapK = o.gap ?? 0.6;
  const threshold = o.threshold ?? 0.15;
  const polys = strokes.map((s) => footprints(s, em));
  const boxes = polys.map(boxOf);
  const kinds = strokes.map((s) => markKind(s, em));
  const hostIdx = strokes.map((_, i) => i).filter((i) => kinds[i] === null && boxes[i]);
  if (!hostIdx.length) return [];

  // 1. each mark's host and side
  const marks: MarkInfo[] = [];
  strokes.forEach((s, i) => {
    const kind = kinds[i];
    const box = boxes[i];
    if (!kind || !box) return;
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const half = Math.max((box.maxX - box.minX) / 2, s.nib.size * em);
    const pinned = s.on ? hostIdx.find((h) => strokes[h].id === s.on) : undefined;
    let best: { host: number; side: Side; dist: number } | null = null;
    for (const h of pinned !== undefined ? [pinned] : hostIdx) {
      const pr = profile(polys[h], cx - half, cx + half) ?? (pinned !== undefined ? profile(polys[h], -Infinity, Infinity) : null);
      if (!pr) continue;
      const side: Side = cy < (pr.top + pr.bottom) / 2 ? 'above' : 'below';
      const dist = side === 'above' ? pr.top - box.maxY : box.minY - pr.bottom;
      if (!best || Math.abs(dist) < Math.abs(best.dist)) best = { host: h, side, dist };
    }
    if (!best) return;
    marks.push({ index: i, kind, box, cx, cy, size: Math.max(box.maxX - box.minX, box.maxY - box.minY), ...best });
  });

  // 2. per host and side: units (dot clusters or single marks), nearest first
  const groups = new Map<string, MarkInfo[]>();
  for (const m of marks) {
    const key = `${m.host}|${m.side}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Placement[] = [];
  for (const group of groups.values()) {
    const { host, side } = group[0];
    const b = strokes[host].nib.size * em;
    const gap = gapK * b;
    const up = side === 'above' ? -1 : 1; // away from the letter
    const units = clusterDots(group);
    units.sort((a, c) => Math.min(...a.map((m) => m.dist)) - Math.min(...c.map((m) => m.dist)));
    const placed: Box[] = [];

    /** The surface a unit spanning [x0, x1] must clear: the host's ink and marks already placed. */
    const surface = (x0: number, x1: number): number | null => {
      const pr = profile(polys[host], x0 - b * 0.25, x1 + b * 0.25) ?? profile(polys[host], x0 - b * 2, x1 + b * 2);
      if (!pr) return null;
      let s = side === 'above' ? pr.top : pr.bottom;
      for (const p of placed) {
        if (p.maxX < x0 || p.minX > x1) continue;
        s = side === 'above' ? Math.min(s, p.minY) : Math.max(s, p.maxY);
      }
      return s;
    };

    for (const unit of units) {
      const targets = layoutUnit(unit, o.only, up);
      if (!targets) {
        // not being placed: it stays where it is, and later marks clear it
        for (const m of unit) placed.push(m.box);
        continue;
      }
      // horizontal span of the unit once laid out
      const span = targets.map((tg) => ({ x0: tg.cx - (tg.m.box.maxX - tg.m.box.minX) / 2, x1: tg.cx + (tg.m.box.maxX - tg.m.box.minX) / 2 }));
      const x0 = Math.min(...span.map((s) => s.x0));
      const x1 = Math.max(...span.map((s) => s.x1));
      let rowNear: number | null;
      if (targets.some((tg) => tg.cy !== undefined)) rowNear = null;
      else {
        const surf = surface(x0, x1);
        if (surf === null) {
          for (const m of unit) placed.push(m.box);
          continue;
        }
        rowNear = surf + up * gap; // the near edge of row 0
      }
      for (const tg of targets) {
        const m = tg.m;
        const h = m.box.maxY - m.box.minY;
        let cy: number;
        if (tg.cy !== undefined) cy = tg.cy;
        else {
          // dots in a row share a centre line; other marks sit their near edge on the row
          const rowH = m.kind === 'dot' ? Math.max(...unit.map((u) => u.box.maxY - u.box.minY)) : h;
          const rowCentre = rowNear! + (up * rowH) / 2;
          cy = rowCentre + up * tg.row * rowH * 1.05;
        }
        const dx = tg.cx - m.cx;
        const dy = cy - m.cy;
        placed.push({ minX: m.box.minX + dx, maxX: m.box.maxX + dx, minY: m.box.minY + dy, maxY: m.box.maxY + dy });
        if (o.only !== undefined && m.index !== o.only) continue;
        if (Math.hypot(dx, dy) > threshold * b) out.push({ index: m.index, host, side, kind: m.kind, dx, dy });
      }
    }
  }
  return out.sort((a, c) => a.index - c.index);
}

/** Dots of one host and side within 2.5 dot sizes of each other form a cluster; other marks stand alone. */
function clusterDots(group: MarkInfo[]): MarkInfo[][] {
  const units: MarkInfo[][] = [];
  const dots = group.filter((m) => m.kind === 'dot').sort((a, c) => a.cx - c.cx);
  let cur: MarkInfo[] = [];
  for (const d of dots) {
    const last = cur[cur.length - 1];
    if (last && Math.abs(d.cx - last.cx) > 2.5 * Math.max(d.size, last.size)) {
      units.push(cur);
      cur = [];
    }
    cur.push(d);
  }
  if (cur.length) units.push(cur);
  for (const m of group) if (m.kind !== 'dot') units.push([m]);
  // a cluster bigger than three is not a letter's dots: each stands alone
  return units.flatMap((u) => (u.length > 3 ? u.map((m) => [m]) : [u]));
}

type Target = { m: MarkInfo; cx: number; row: number; cy?: number };

/**
 * Where each member of a unit goes: horizontal centre and row (0 = nearest
 * the letter), or a fixed centre (`cy`) when it aligns with siblings that
 * stay put. Null when no member of the unit is being placed.
 */
function layoutUnit(unit: MarkInfo[], only: number | undefined, up: number): Target[] | null {
  if (only !== undefined && !unit.some((m) => m.index === only)) return null;
  if (unit.length === 1) return [{ m: unit[0], cx: unit[0].cx, row: 0 }];
  const size = unit.reduce((s, m) => s + m.size, 0) / unit.length;
  const d = size * 1.3;
  if (only !== undefined) {
    // one dot joining siblings that stay where they are
    const me = unit.find((m) => m.index === only)!;
    const others = unit.filter((m) => m !== me);
    if (others.length === 2 && Math.abs(others[0].cy - others[1].cy) < size * 0.5) {
      const level = (others[0].cy + others[1].cy) / 2;
      const rowH = Math.max(...unit.map((m) => m.box.maxY - m.box.minY));
      // the third dot of a triangle: centred over the pair, one row further out (or in, if it was drawn nearer)
      const out = Math.sign(me.cy - level) === up || me.dist > Math.min(...others.map((m) => m.dist));
      return [{ m: me, cx: (others[0].cx + others[1].cx) / 2, row: 0, cy: level + (out ? up : -up) * rowH * 1.05 }];
    }
    const sib = others.reduce((a, c) => (Math.abs(c.cx - me.cx) < Math.abs(a.cx - me.cx) ? c : a));
    return [{ m: me, cx: sib.cx + (me.cx >= sib.cx ? d : -d), row: 0, cy: sib.cy }];
  }
  const mean = unit.reduce((s, m) => s + m.cx, 0) / unit.length;
  if (unit.length === 2) {
    const [a, c] = [...unit].sort((p, q) => p.cx - q.cx);
    return [
      { m: a, cx: mean - d / 2, row: 0 },
      { m: c, cx: mean + d / 2, row: 0 },
    ];
  }
  // three: the two nearest the letter make the near row, the third is centred beyond them
  const byDist = [...unit].sort((p, q) => p.dist - q.dist);
  const [a, c] = byDist.slice(0, 2).sort((p, q) => p.cx - q.cx);
  return [
    { m: a, cx: mean - d / 2, row: 0 },
    { m: c, cx: mean + d / 2, row: 0 },
    { m: byDist[2], cx: mean, row: 1 },
  ];
}

/**
 * The strokes with the placements applied: marks translated, their kind
 * made explicit, and their host recorded when it has an id.
 */
export function applyPlacements(strokes: BrushStroke[], placements: Placement[]): BrushStroke[] {
  if (!placements.length) return strokes;
  const by = new Map(placements.map((p) => [p.index, p]));
  return strokes.map((s, i) => {
    const p = by.get(i);
    if (!p) return s;
    const hostId = strokes[p.host]?.id;
    return {
      ...s,
      mark: s.mark ?? p.kind,
      ...(hostId ? { on: hostId } : {}),
      points: s.points.map((q) => ({ ...q, x: q.x + p.dx, y: q.y + p.dy })),
    };
  });
}

/** The ink box a placement would give (for drawing its ghost). */
export function placedBox(stroke: BrushStroke, p: Placement, em: number): Box | null {
  const box = markBox(stroke, em);
  return box && { minX: box.minX + p.dx, maxX: box.maxX + p.dx, minY: box.minY + p.dy, maxY: box.maxY + p.dy };
}
