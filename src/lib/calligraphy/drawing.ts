/**
 * Freehand drawing (CL24): pointer samples → one filled vector outline in
 * composition units. Pressure changes the ribbon width; the outline is plain
 * M/L/Q/C/Z data so it survives SVG, PNG, TikZ and every document export.
 * Pure: no DOM.
 */

export interface DrawPoint {
  x: number;
  y: number;
  /** Pointer pressure, 0–1 (0.5 for a mouse). */
  pressure: number;
}

const r2 = (n: number) => +n.toFixed(2);
const round = (n: number) => Math.round(n * 100) / 100;

/** Drop samples closer than `minDistance` and cap the point count. */
export function simplifyDraw(points: DrawPoint[], minDistance: number, limit = 2000): DrawPoint[] {
  const out: DrawPoint[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < minDistance) {
      // keep the strongest pressure of a cluster
      if (p.pressure > last.pressure) last.pressure = p.pressure;
      continue;
    }
    out.push({ x: p.x, y: p.y, pressure: p.pressure });
    if (out.length >= limit) break;
  }
  return out;
}

/** Half-width of the ribbon at a sample (font units). */
function halfWidth(base: number, pressure: number): number {
  const p = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0.5;
  return Math.max(base * 0.08, (base * (0.32 + 0.68 * p)) / 2);
}

/** A filled outline for a freehand stroke; `base` is the full brush width. */
export function strokeOutline(points: DrawPoint[], base: number): string {
  if (!points.length) return '';
  const pts = simplifyDraw(points, Math.max(0.4, base * 0.12));
  if (pts.length === 1) {
    const p = pts[0];
    const r = halfWidth(base, p.pressure);
    return `M${r2(p.x - r)} ${r2(p.y)}Q${r2(p.x)} ${r2(p.y - r)} ${r2(p.x + r)} ${r2(p.y)}Q${r2(p.x)} ${r2(p.y + r)} ${r2(p.x - r)} ${r2(p.y)}Z`;
  }
  const left: { x: number; y: number }[] = [];
  const right: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let nx = -(next.y - prev.y);
    let ny = next.x - prev.x;
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) {
      nx = 0;
      ny = 1;
    } else {
      nx /= len;
      ny /= len;
    }
    const h = halfWidth(base, pts[i].pressure);
    left.push({ x: pts[i].x + nx * h, y: pts[i].y + ny * h });
    right.push({ x: pts[i].x - nx * h, y: pts[i].y - ny * h });
  }
  const d = [
    `M${r2(left[0].x)} ${r2(left[0].y)}`,
    ...left.slice(1).map((p) => `L${r2(p.x)} ${r2(p.y)}`),
    ...right.reverse().map((p) => `L${r2(p.x)} ${r2(p.y)}`),
    'Z',
  ].join('');
  return d;
}

/** Bounding box of a set of points, with a small brush margin. */
export function drawBounds(points: DrawPoint[], margin: number): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

/**
 * Is `point` inside the stroke's outline? Uses a coarse polygon distance test
 * against the sampled ribbon; good enough for erasing.
 */
export function strokeHit(points: DrawPoint[], base: number, x: number, y: number): boolean {
  const radius = halfWidth(base, 0.5) + base * 0.2;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (Math.hypot(p.x - x, p.y - y) <= radius) return true;
    if (i) {
      const a = points[i - 1];
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
      if (Math.hypot(a.x + dx * t - x, a.y + dy * t - y) <= radius) return true;
    }
  }
  return false;
}

export { round };
