/**
 * Calligraphy brush engine (CL25): pen samples → the ink a real tool leaves.
 *
 * A stroke is stored as its pen samples plus the nib that drew it, never as a
 * baked outline, so a drawing can be re-inked with another nib later. The ink
 * is the exact sweep (Minkowski sum) of the nib shape along the smoothed pen
 * path: for each step, the convex hull of the nib at both ends. A flat qalam
 * therefore gives thick strokes across its edge and hairlines along it, the
 * way a cut reed does; round and oval brushes swell with pressure and stylus
 * tilt. All hulls share one winding, so one filled path is their union: no
 * seams, no double-dark overlaps inside a stroke. Output is plain M/L/Z path
 * data in composition units (y down), so SVG, PNG, TikZ and every document
 * export keep it. Pure: no DOM.
 */

export type NibShape = 'flat' | 'round' | 'oval';
export const NIB_SHAPES: readonly NibShape[] = ['flat', 'round', 'oval'];

export interface NibSettings {
  shape: NibShape;
  /** Nib width (flat edge / brush diameter) in em of the composition's font. */
  size: number;
  /**
   * Nib angle in degrees from the baseline, counter-clockwise as seen. For a
   * flat qalam this is the angle of its cut edge; for an oval brush the angle
   * of its long axis.
   */
  angle: number;
  /** Flat: edge thickness ÷ width (the hairline). Oval: short ÷ long axis. Round: ignored. */
  thin: number;
  /** How much pressure changes the size, 0 (none) – 1 (from nothing to full). */
  pressure: number;
  /** Pressure response curve (gamma): <1 soft, 1 linear, >1 needs a firm hand. */
  curve: number;
  /** Lengths (em) over which the stroke swells in at its start and thins out at its end. */
  taperStart: number;
  taperEnd: number;
  /** Response to stylus tilt, 0–1: a laid-down brush spreads along the tilt. */
  tilt: number;
  /** The nib turns with the pen barrel (stylus twist), like a manipulated qalam. */
  twist: boolean;
  /** Ink opacity, 0.05–1. */
  opacity: number;
  /** A NAMED_COLORS key or #rrggbb (checked by the spec parser). */
  color: string;
  /**
   * CL33: edge softness, 0 (crisp, the default) – 1: ink bleeding into the
   * paper, drawn as translucent widening layers under the stroke.
   */
  soft?: number;
  /**
   * CL33: ink load, 1 (a full pen, the default) – 0.1: the stroke thins as
   * the pen runs dry along its length.
   */
  load?: number;
}

/** One pen sample, in composition units (y down). */
export interface StrokeSample {
  x: number;
  y: number;
  /** Pressure 0–1. */
  p: number;
  /**
   * Milliseconds since this stroke's pen-down (CL29). Speed and pauses are
   * derived from it; absent in strokes drawn before CL29.
   */
  t?: number;
  /** Stylus altitude in degrees (90 = upright), when the device reports it. */
  alt?: number;
  /** Stylus azimuth in degrees, when reported. */
  az?: number;
  /** Barrel twist in degrees, when reported. */
  tw?: number;
}

export interface BrushStroke {
  /** Stable id (base-36), kept when the stroke is re-inked (CL29). */
  id?: string;
  /** The BRUSH_PRESETS id it was drawn with; '' or absent for a custom nib. */
  preset?: string;
  /** Wall-clock milliseconds at pen-down: the gaps between strokes. */
  startedAt?: number;
  /** The nib, embedded, so a change to a preset never alters old ink. */
  nib: NibSettings;
  /** The pen samples: the source of truth; the outline is derived from them. */
  points: StrokeSample[];
  /** CL32: what the stroke is, if the writer said (absent = guessed from its size). */
  mark?: MarkKind;
  /** CL32: the id of the letter stroke this mark belongs to. */
  on?: string;
}

/** CL32: a nuqṭa, a short ḥaraka, another small sign, or explicitly not a mark. */
export type MarkKind = 'dot' | 'haraka' | 'mark' | 'none';
export const MARK_KINDS: MarkKind[] = ['dot', 'haraka', 'mark', 'none'];

/** A new stroke id: short, random, base-36. */
export function newStrokeId(random: () => number = Math.random): string {
  let id = '';
  for (let i = 0; i < 8; i++) id += Math.floor(random() * 36).toString(36);
  return id;
}

/** Does every sample of this stroke carry a time? */
export function isTimed(stroke: Pick<BrushStroke, 'points'>): boolean {
  return stroke.points.length > 0 && stroke.points.every((q) => q.t !== undefined && Number.isFinite(q.t));
}

export interface BrushPreset {
  id: string;
  labelAr: string;
  /** Short note for the gallery. */
  hintAr: string;
  nib: Omit<NibSettings, 'color'>;
  /** CL33: the hand stabiliser this tool is best used with (0–0.9), set when it is picked. */
  smoothing?: number;
}

const BASE: Omit<NibSettings, 'color' | 'shape' | 'size' | 'angle' | 'thin'> = {
  pressure: 0.12,
  curve: 1,
  taperStart: 0,
  taperEnd: 0,
  tilt: 0,
  twist: false,
  opacity: 1,
};

/**
 * Built-in tools. Nib widths and angles are starting points used in common
 * practice (a qalam cut held near 70° for Naskh and Thuluth, flatter for
 * Diwani, steeper for Ruq'ah); every value can be changed in the Draw tab.
 */
export const BRUSH_PRESETS: BrushPreset[] = [
  { id: 'qalam-naskh', labelAr: 'قلم النسخ', hintAr: 'قصبة مشطوفة، زاوية ٧٠°', nib: { ...BASE, shape: 'flat', size: 0.1, angle: 70, thin: 0.1 } },
  { id: 'qalam-thuluth', labelAr: 'قلم الثلث', hintAr: 'قصبة عريضة للجلي والعناوين', nib: { ...BASE, shape: 'flat', size: 0.18, angle: 70, thin: 0.08 } },
  { id: 'qalam-diwani', labelAr: 'قلم الديواني', hintAr: 'زاوية منخفضة، انسيابية', nib: { ...BASE, shape: 'flat', size: 0.1, angle: 55, thin: 0.1, pressure: 0.2 } },
  { id: 'qalam-ruqaa', labelAr: 'قلم الرقعة', hintAr: 'قصبة رفيعة، زاوية حادة', nib: { ...BASE, shape: 'flat', size: 0.07, angle: 80, thin: 0.14 } },
  { id: 'qalam-nastaliq', labelAr: 'قلم النستعليق', hintAr: 'قط مائل، تدوير مع القلم', nib: { ...BASE, shape: 'flat', size: 0.11, angle: 75, thin: 0.09, twist: true } },
  { id: 'qalam-maghribi', labelAr: 'قلم المغربي', hintAr: 'سنّ مدوّر، يتأثر بالضغط', nib: { ...BASE, shape: 'oval', size: 0.08, angle: 60, thin: 0.75, pressure: 0.45, curve: 1.2 } },
  { id: 'brush-pointed', labelAr: 'فرشاة مدببة', hintAr: 'ضغط وميل، أطراف مستدقة', nib: { ...BASE, shape: 'round', size: 0.16, angle: 0, thin: 1, pressure: 0.9, curve: 1.4, taperStart: 0.25, taperEnd: 0.5, tilt: 0.7 } },
  { id: 'brush-flat', labelAr: 'فرشاة عريضة', hintAr: 'للخلفيات والزخارف الكبيرة', nib: { ...BASE, shape: 'flat', size: 0.35, angle: 30, thin: 0.22, pressure: 0.3, opacity: 0.9 } },
  { id: 'pen-fine', labelAr: 'قلم تحبير', hintAr: 'خط ثابت للتشكيل والتذهيب', nib: { ...BASE, shape: 'round', size: 0.025, angle: 0, thin: 1, pressure: 0 } },
  { id: 'marker-chisel', labelAr: 'قلم تخطيط مشطوف', hintAr: 'للتدريب بالفأرة: زاوية ثابتة ٤٥° بلا ضغط', nib: { ...BASE, shape: 'flat', size: 0.09, angle: 45, thin: 0.3, pressure: 0 }, smoothing: 0.55 },
  { id: 'brush-display', labelAr: 'فرشاة العرض', hintAr: 'للخط الحديث: أطراف ناعمة وحواف مشبعة', nib: { ...BASE, shape: 'oval', size: 0.14, angle: 35, thin: 0.55, pressure: 0.75, curve: 1.2, taperStart: 0.15, taperEnd: 0.35, tilt: 0.4, soft: 0.35, load: 0.85 } },
  { id: 'pen-pointed', labelAr: 'ريشة مرنة', hintAr: 'شعرة رفيعة تتسع بالضغط', nib: { ...BASE, shape: 'oval', size: 0.1, angle: 90, thin: 0.35, pressure: 0.95, curve: 1.6, taperEnd: 0.2 } },
];

export function getBrushPreset(id: string): BrushPreset | undefined {
  return BRUSH_PRESETS.find((p) => p.id === id);
}

export function nibFromPreset(preset: BrushPreset, color: string): NibSettings {
  return { ...preset.nib, color };
}

/* ── limits and validation ── */

export const MAX_STROKE_POINTS = 4000;
export const NIB_LIMITS = {
  size: [0.005, 1],
  angle: [-180, 360],
  thin: [0.02, 1],
  pressure: [0, 1],
  curve: [0.2, 4],
  taper: [0, 4],
  tilt: [0, 1],
  opacity: [0.05, 1],
  soft: [0, 1],
  load: [0.1, 1],
} as const;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The nib with every number brought into range (never trust a fence). */
export function clampNib(n: NibSettings): NibSettings {
  return {
    shape: NIB_SHAPES.includes(n.shape) ? n.shape : 'round',
    size: clamp(finite(n.size) ? n.size : 0.1, NIB_LIMITS.size),
    angle: clamp(finite(n.angle) ? n.angle : 0, NIB_LIMITS.angle),
    thin: clamp(finite(n.thin) ? n.thin : 1, NIB_LIMITS.thin),
    pressure: clamp(finite(n.pressure) ? n.pressure : 0, NIB_LIMITS.pressure),
    curve: clamp(finite(n.curve) ? n.curve : 1, NIB_LIMITS.curve),
    taperStart: clamp(finite(n.taperStart) ? n.taperStart : 0, NIB_LIMITS.taper),
    taperEnd: clamp(finite(n.taperEnd) ? n.taperEnd : 0, NIB_LIMITS.taper),
    tilt: clamp(finite(n.tilt) ? n.tilt : 0, NIB_LIMITS.tilt),
    twist: !!n.twist,
    opacity: clamp(finite(n.opacity) ? n.opacity : 1, NIB_LIMITS.opacity),
    color: n.color,
    // defaults are left out, so old ink stays byte-identical
    ...(finite(n.soft) && n.soft > 0 ? { soft: clamp(n.soft, NIB_LIMITS.soft) } : {}),
    ...(finite(n.load) && n.load < 1 ? { load: clamp(n.load, NIB_LIMITS.load) } : {}),
  };
}

/* ── fence encoding ── */

const num = (v: number, digits: number) => String(+v.toFixed(digits));

const STROKE_ID_RE = /^[a-z0-9]{4,16}$/;
const PRESET_ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
/** A stroke longer than this (ms) is cut off: one stroke is not an hour. */
export const MAX_STROKE_MS = 3_600_000;

/**
 * One stroke's encoding. With times (CL29), the head starts with `v=2` (and
 * the stroke's id, preset and start time) and each sample is `x,y,p,t` or
 * `x,y,p,t,alt,az,tw`; without, the CL25 form `x,y,p[,alt,az,tw]`:
 *
 * `v=2 id=k3f9 b=qalam-naskh t0=1796… s=flat w=0.1 a=70 … c=accent | x,y,p,t x,y,p,t,alt,az,tw …`
 */
export function serializeStroke(s: BrushStroke): string {
  const n = s.nib;
  const timed = isTimed(s);
  const head = [
    ...(timed ? ['v=2'] : []),
    ...(s.id && STROKE_ID_RE.test(s.id) ? [`id=${s.id}`] : []),
    ...(s.preset && PRESET_ID_RE.test(s.preset) ? [`b=${s.preset}`] : []),
    ...(s.startedAt !== undefined && Number.isFinite(s.startedAt) && s.startedAt > 0 ? [`t0=${Math.round(s.startedAt)}`] : []),
    ...(s.mark && MARK_KINDS.includes(s.mark) ? [`k=${s.mark}`] : []),
    ...(s.on && STROKE_ID_RE.test(s.on) ? [`on=${s.on}`] : []),
    `s=${n.shape}`,
    `w=${num(n.size, 4)}`,
    `a=${num(n.angle, 1)}`,
    `t=${num(n.thin, 3)}`,
    `p=${num(n.pressure, 3)}`,
    `g=${num(n.curve, 2)}`,
    `ts=${num(n.taperStart, 3)}`,
    `te=${num(n.taperEnd, 3)}`,
    `tl=${num(n.tilt, 2)}`,
    `tw=${n.twist ? 1 : 0}`,
    `o=${num(n.opacity, 2)}`,
    `c=${n.color}`,
    ...(n.soft !== undefined && n.soft > 0 ? [`sf=${num(n.soft, 2)}`] : []),
    ...(n.load !== undefined && n.load < 1 ? [`ld=${num(n.load, 2)}`] : []),
  ].join(' ');
  const pts = s.points
    .map((q) => {
      const base = `${num(q.x, 1)},${num(q.y, 1)},${num(q.p, 2)}` + (timed ? `,${Math.round(q.t ?? 0)}` : '');
      return q.alt !== undefined || q.az !== undefined || q.tw !== undefined
        ? `${base},${num(q.alt ?? 90, 0)},${num(q.az ?? 0, 0)},${num(q.tw ?? 0, 0)}`
        : base;
    })
    .join(' ');
  return `${head} | ${pts}`;
}

const SAMPLE_RE = /^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){2}(,-?\d+(\.\d+)?){0,3}$/;
/** CL29 samples: x,y,p,t then optionally alt,az,tw (never just one or two of them). */
const TIMED_SAMPLE_RE = /^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){2},\d+((,-?\d+(\.\d+)?){3})?$/;

/**
 * Parse one stroke. `isColor` checks the colour (the spec owns the colour
 * rules). Returns null for anything malformed.
 */
export function parseStroke(text: string, isColor: (c: string) => boolean): BrushStroke | null {
  const bar = text.indexOf('|');
  if (bar < 0) return null;
  const head = text.slice(0, bar).trim().split(/\s+/);
  const kv = new Map<string, string>();
  for (const tok of head) {
    const eq = tok.indexOf('=');
    if (eq <= 0) return null;
    kv.set(tok.slice(0, eq), tok.slice(eq + 1));
  }
  const shape = kv.get('s') as NibShape;
  const color = kv.get('c') ?? '';
  if (!NIB_SHAPES.includes(shape) || !isColor(color)) return null;
  const f = (k: string, d: number) => {
    const v = kv.get(k);
    if (v === undefined) return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  const nib = {
    shape,
    size: f('w', 0.1),
    angle: f('a', 0),
    thin: f('t', 1),
    pressure: f('p', 0),
    curve: f('g', 1),
    taperStart: f('ts', 0),
    taperEnd: f('te', 0),
    tilt: f('tl', 0),
    twist: kv.get('tw') === '1',
    opacity: f('o', 1),
    color,
    soft: f('sf', 0),
    load: f('ld', 1),
  };
  if ([nib.size, nib.angle, nib.thin, nib.pressure, nib.curve, nib.taperStart, nib.taperEnd, nib.tilt, nib.opacity, nib.soft, nib.load].some((v) => !Number.isFinite(v))) return null;
  const version = kv.get('v') ?? '1';
  if (version !== '1' && version !== '2') return null;
  const timed = version === '2';
  const toks = text.slice(bar + 1).trim().split(/\s+/).filter(Boolean);
  if (!toks.length || toks.length > MAX_STROKE_POINTS) return null;
  const points: StrokeSample[] = [];
  let lastT = -1;
  for (const tok of toks) {
    if (!(timed ? TIMED_SAMPLE_RE : SAMPLE_RE).test(tok)) return null;
    const n = tok.split(',').map(Number);
    const [x, y, p] = n;
    if (Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return null;
    const q: StrokeSample = { x, y, p: Math.min(1, Math.max(0, p)) };
    let rest = n.slice(3);
    if (timed) {
      // times run forward from pen-down; a stroke longer than an hour is not a stroke
      const t = Math.min(MAX_STROKE_MS, Math.max(lastT, n[3]));
      q.t = t;
      lastT = t;
      rest = n.slice(4);
    }
    const [alt, az, tw] = rest;
    if (alt !== undefined) q.alt = Math.min(90, Math.max(0, alt));
    if (az !== undefined) q.az = az;
    if (tw !== undefined) q.tw = tw;
    points.push(q);
  }
  const stroke: BrushStroke = { nib: clampNib(nib), points };
  const id = kv.get('id');
  if (id !== undefined) {
    if (!STROKE_ID_RE.test(id)) return null;
    stroke.id = id;
  }
  const preset = kv.get('b');
  if (preset !== undefined) {
    if (!PRESET_ID_RE.test(preset)) return null;
    stroke.preset = preset;
  }
  const t0 = kv.get('t0');
  if (t0 !== undefined) {
    const ms = Number(t0);
    if (!Number.isInteger(ms) || ms <= 0 || ms > 1e14) return null;
    stroke.startedAt = ms;
  }
  const mark = kv.get('k');
  if (mark !== undefined) {
    if (!MARK_KINDS.includes(mark as MarkKind)) return null;
    stroke.mark = mark as MarkKind;
  }
  const on = kv.get('on');
  if (on !== undefined) {
    if (!STROKE_ID_RE.test(on)) return null;
    stroke.on = on;
  }
  return stroke;
}

/* ── geometry ── */

type Pt = { x: number; y: number };
const DEG = Math.PI / 180;

/** Centripetal Catmull-Rom through the samples, resampled every `step` units; attributes interpolate linearly. */
export function smoothSamples(points: StrokeSample[], step: number): StrokeSample[] {
  if (points.length < 2) return points.slice();
  // drop exact repeats (they break the parametrisation)
  const pts: StrokeSample[] = [points[0]];
  for (const q of points.slice(1)) {
    const l = pts[pts.length - 1];
    if (Math.hypot(q.x - l.x, q.y - l.y) > 1e-6) pts.push(q);
    else l.p = Math.max(l.p, q.p);
  }
  if (pts.length < 2) return pts;
  const out: StrokeSample[] = [];
  const lerp = (a: number | undefined, b: number | undefined, t: number) => (a === undefined || b === undefined ? (a ?? b) : a + (b - a) * t);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const n = Math.max(1, Math.ceil(segLen / step));
    // centripetal knots
    const kt = (a: Pt, b: Pt) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    const t0 = 0;
    const t1 = t0 + (p0 === p1 ? 1 : kt(p0, p1));
    const t2 = t1 + kt(p1, p2);
    const t3 = t2 + (p2 === p3 ? 1 : kt(p2, p3));
    for (let k = 0; k < n; k++) {
      const u = k / n;
      const t = t1 + (t2 - t1) * u;
      const A1 = mix(p0, p1, t0, t1, t);
      const A2 = mix(p1, p2, t1, t2, t);
      const A3 = mix(p2, p3, t2, t3, t);
      const B1 = mix(A1, A2, t0, t2, t);
      const B2 = mix(A2, A3, t1, t3, t);
      const C = mix(B1, B2, t1, t2, t);
      out.push({
        x: C.x,
        y: C.y,
        p: p1.p + (p2.p - p1.p) * u,
        alt: lerp(p1.alt, p2.alt, u),
        az: lerpAngle(p1.az, p2.az, u),
        tw: lerpAngle(p1.tw, p2.tw, u),
      });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

function mix(a: Pt, b: Pt, ta: number, tb: number, t: number): Pt {
  const d = tb - ta || 1;
  const wa = (tb - t) / d;
  const wb = (t - ta) / d;
  return { x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb };
}

function lerpAngle(a: number | undefined, b: number | undefined, t: number): number | undefined {
  if (a === undefined || b === undefined) return a ?? b;
  let d = ((b - a + 540) % 360) - 180;
  if (!Number.isFinite(d)) d = 0;
  return a + d * t;
}

/** Convex hull (monotone chain); returns points counter-clockwise in y-down screen terms consistently. */
export function convexHull(points: Pt[]): Pt[] {
  if (points.length < 3) return points.slice();
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Pressure → size factor for this nib. */
export function pressureFactor(nib: NibSettings, p: number): number {
  const shaped = Math.pow(Math.min(1, Math.max(0, p)), nib.curve);
  return Math.max(0.04, 1 - nib.pressure + nib.pressure * shaped);
}

/** The nib's footprint at one sample (composition units, y down). */
export function nibPolygon(nib: NibSettings, q: StrokeSample, sizeUnits: number, em: number): Pt[] {
  const twist = nib.twist && q.tw !== undefined ? q.tw : 0;
  // seen angle (counter-clockwise from the baseline) → y-down direction
  const phi = (nib.angle + twist) * DEG;
  const ux = Math.cos(phi);
  const uy = -Math.sin(phi);
  const vx = -uy;
  const vy = ux;
  if (nib.shape === 'flat') {
    const L = sizeUnits / 2;
    const T = Math.max(sizeUnits * nib.thin, em * 0.002) / 2;
    return [
      { x: q.x + ux * L + vx * T, y: q.y + uy * L + vy * T },
      { x: q.x - ux * L + vx * T, y: q.y - uy * L + vy * T },
      { x: q.x - ux * L - vx * T, y: q.y - uy * L - vy * T },
      { x: q.x + ux * L - vx * T, y: q.y + uy * L - vy * T },
    ];
  }
  // round / oval: an ellipse, stretched along the stylus tilt
  let a = sizeUnits / 2;
  let b = nib.shape === 'oval' ? Math.max(sizeUnits * nib.thin, em * 0.002) / 2 : a;
  let rot = nib.shape === 'oval' ? phi : 0;
  if (nib.tilt > 0 && q.alt !== undefined && q.alt < 89) {
    const lay = nib.tilt * (1 - q.alt / 90); // 0 upright … tilt fully laid
    const along = 1 + 2.2 * lay;
    if (nib.shape === 'round') {
      a *= along;
      rot = -(q.az ?? 0) * DEG;
    } else {
      a *= along;
      b *= 1 + 0.8 * lay;
    }
  }
  const r = Math.max(a, b);
  // enough sides that the edge reads as a curve at this size, no more
  const n = Math.min(20, Math.max(8, Math.round(r / (em * 0.015)) + 6));
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const ex = a * Math.cos(t);
    const ey = b * Math.sin(t);
    out.push({ x: q.x + ex * cr - ey * sr, y: q.y + ex * sr + ey * cr });
  }
  return out;
}

const r1 = (n: number) => +n.toFixed(1);

function polyPath(poly: Pt[]): string {
  if (poly.length < 3) return '';
  return `M${r1(poly[0].x)} ${r1(poly[0].y)}` + poly.slice(1).map((p) => `L${r1(p.x)} ${r1(p.y)}`).join('') + 'Z';
}

export interface StrokeInk {
  /** Filled path data (M/L/Z), composition units. */
  d: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * CL33: how much of the nib's width is left after `s` units of a stroke
 * with ink load `load`: 1 at the start, falling to 1 − 0.6·(1 − load) by
 * 1.5 em, where a pen that was not fully charged runs thin.
 */
export function inkLeft(load: number, s: number, em: number): number {
  const l = Math.min(1, Math.max(NIB_LIMITS.load[0], load));
  return 1 - (1 - l) * 0.6 * Math.min(1, Math.max(0, s) / (em * 1.5));
}

/** One filled layer of a stroke: soft-edge layers first, then the stroke itself. */
export interface InkLayer {
  ink: StrokeInk;
  opacity: number;
}

/**
 * CL33: the stroke as layers. A crisp stroke is one layer (its ink at the
 * nib's opacity). A soft one adds three translucent layers beneath, each the
 * same sweep with every edge of the nib pushed out a little further, so the
 * ink seems to bleed into the paper. Only filled paths and opacities: export-
 * safe (SVG, PNG, TikZ).
 */
export function strokeLayers(stroke: BrushStroke, em: number): InkLayer[] {
  const nib = clampNib(stroke.nib);
  const core = strokeInk(stroke, em);
  if (!core) return [];
  const soft = nib.soft ?? 0;
  const layers: InkLayer[] = [];
  if (soft > 0) {
    const edge = nib.thin * nib.size;
    for (let k = 3; k >= 1; k--) {
      const grow = nib.size * soft * 0.3 * (k / 3);
      const halo = strokeInk({ ...stroke, nib: { ...nib, soft: undefined, size: nib.size + grow, thin: Math.min(1, (edge + grow) / (nib.size + grow)) } }, em);
      if (halo) layers.push({ ink: halo, opacity: +(nib.opacity * (0.1 + 0.15 * soft)).toFixed(3) });
    }
  }
  layers.push({ ink: core, opacity: nib.opacity });
  return layers;
}

/**
 * The ink of one stroke. `em` is the composition's units per em (the font's
 * upem). Deterministic: the same stroke always gives the same path.
 */
export function strokeInk(stroke: BrushStroke, em: number): StrokeInk | null {
  const nib = clampNib(stroke.nib);
  const raw = stroke.points.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).slice(0, MAX_STROKE_POINTS);
  if (!raw.length) return null;
  const base = nib.size * em;
  // The hull of two footprints is the exact sweep of a straight step, so the
  // spacing only has to follow the path's curvature and the pressure changes,
  // not the nib's (possibly hairline) thickness.
  const step = Math.max(em * 0.012, Math.min(em * 0.03, base * 0.3));
  const pts = smoothSamples(raw, step);
  // arc length, for the tapers
  const s: number[] = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = s[s.length - 1];
  const tin = nib.taperStart * em;
  const tout = nib.taperEnd * em;
  const ease = (t: number) => t * t * (3 - 2 * t);
  const polys = pts.map((q, i) => {
    let k = pressureFactor(nib, q.p);
    if (tin > 0 && s[i] < tin) k *= 0.12 + 0.88 * ease(s[i] / tin);
    if (tout > 0 && total - s[i] < tout) k *= 0.12 + 0.88 * ease((total - s[i]) / tout);
    if (nib.load !== undefined) k *= inkLeft(nib.load, s[i], em);
    return nibPolygon(nib, q, base * k, em);
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const parts: string[] = [];
  // every piece is emitted with the same orientation, so nonzero filling is their union
  const emit = (poly: Pt[]) => {
    if (poly.length < 3) return;
    if (signedArea(poly) < 0) poly = poly.slice().reverse();
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    parts.push(polyPath(poly));
  };
  const hull = (i: number) => emit(convexHull([...polys[i], ...polys[i + 1]]));
  if (polys.length === 1) emit(convexHull(polys[0]));
  else {
    // The envelope: the nib's extreme points either side of the direction of
    // travel. Two points per sample instead of a polygon per step.
    const n = pts.length;
    const left: Pt[] = [];
    const right: Pt[] = [];
    const leftIdx: number[] = [];
    const rightIdx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      let tx = b.x - a.x;
      let ty = b.y - a.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const l = support(polys[i], -ty, tx);
      const r = support(polys[i], ty, -tx);
      left.push(polys[i][l]);
      right.push(polys[i][r]);
      leftIdx.push(l);
      rightIdx.push(r);
    }
    // Where the envelope is not the sweep's edge, add exact hulls: sharp turns,
    // and a flat nib flipping from one corner to another (a hairline turning).
    const needsHull = new Set<number>();
    for (let i = 1; i + 1 < n; i++) {
      const ax = pts[i].x - pts[i - 1].x;
      const ay = pts[i].y - pts[i - 1].y;
      const bx = pts[i + 1].x - pts[i].x;
      const by = pts[i + 1].y - pts[i].y;
      const cos = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
      if (cos < Math.cos(30 * DEG)) needsHull.add(i - 1).add(i);
    }
    for (let i = 0; i + 1 < n; i++) {
      if (nib.shape === 'flat' && (leftIdx[i] !== leftIdx[i + 1] || rightIdx[i] !== rightIdx[i + 1])) needsHull.add(i);
    }
    // the envelope in pieces short enough not to loop over themselves; a piece
    // that still crosses itself is drawn as hulls (its winding could cancel)
    const CHUNK = 32;
    for (let start = 0; start < n - 1; start += CHUNK) {
      const end = Math.min(n - 1, start + CHUNK);
      const outline = [...left.slice(start, end + 1), ...right.slice(start, end + 1).reverse()];
      if (selfIntersects(outline)) for (let i = start; i < end; i++) needsHull.add(i);
      else emit(outline);
    }
    for (const i of [...needsHull].sort((a, b) => a - b)) hull(i);
    // the ends: the whole nib footprint where it lands and lifts
    emit(convexHull(polys[0]));
    emit(convexHull(polys[n - 1]));
  }
  if (!parts.length || !Number.isFinite(minX)) return null;
  return { d: parts.join(''), minX, minY, maxX, maxY };
}

/** Index of the polygon vertex furthest along (dx, dy). */
function support(poly: Pt[], dx: number, dy: number): number {
  let best = 0;
  let bestDot = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = poly[i].x * dx + poly[i].y * dy;
    if (d > bestDot + 1e-9) {
      bestDot = d;
      best = i;
    }
  }
  return best;
}

function signedArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Does a closed polygon cross itself? (O(n²); pieces are short.) */
export function selfIntersects(poly: Pt[]): boolean {
  const n = poly.length;
  const orient = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours through the closing edge
      const c = poly[j];
      const d = poly[(j + 1) % n];
      const o1 = orient(a, b, c);
      const o2 = orient(a, b, d);
      const o3 = orient(c, d, a);
      const o4 = orient(c, d, b);
      if (o1 * o2 < 0 && o3 * o4 < 0) return true;
    }
  }
  return false;
}

/* ── capture helpers (pointer events → samples), pure so they can be tested ── */

export interface RawPointer {
  x: number;
  y: number;
  /** Reported pressure (0 when the device reports none). */
  pressure: number;
  pointerType: string;
  /** Milliseconds. */
  time: number;
  altitude?: number;
  azimuth?: number;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
}

export interface CaptureOptions {
  /** Stabiliser, 0 (raw) – 0.95 (heavy): pulls the pen like a string. */
  smoothing: number;
  /** For mice (no pressure): fast movement thins the stroke, like ink running out. */
  simulatePressure: boolean;
  /** Composition units per em, for the speed model. */
  em: number;
}

/** Altitude/azimuth (degrees) from a pointer event's fields, if it reports tilt. */
export function tiltAngles(r: RawPointer): { alt: number; az: number } | null {
  if (r.altitude !== undefined && Number.isFinite(r.altitude) && r.pointerType === 'pen') {
    return { alt: (r.altitude * 180) / Math.PI, az: ((r.azimuth ?? 0) * 180) / Math.PI };
  }
  if ((r.tiltX || r.tiltY) && r.pointerType === 'pen') {
    const tx = Math.tan(((r.tiltX ?? 0) * Math.PI) / 180);
    const ty = Math.tan(((r.tiltY ?? 0) * Math.PI) / 180);
    const alt = Math.atan(1 / Math.max(1e-6, Math.hypot(tx, ty)));
    const az = Math.atan2(ty, tx);
    return { alt: (alt * 180) / Math.PI, az: (az * 180) / Math.PI };
  }
  return null;
}

/**
 * Turns raw pointer positions into stroke samples: stabilised position,
 * real or simulated pressure, tilt and twist. Feed it every coalesced event.
 */
export class StrokeCapture {
  readonly points: StrokeSample[] = [];
  private sx = 0;
  private sy = 0;
  private lastTime = 0;
  private speed = 0;
  private hasPressure = false;
  sawTilt = false;
  sawTwist = false;
  sawPressure = false;
  /** Pointer time of pen-down; every sample's `t` counts from it (CL29). */
  private startTime: number | null = null;

  constructor(private opts: CaptureOptions) {}

  private since(time: number): number {
    if (this.startTime === null || !Number.isFinite(time)) return 0;
    return Math.min(MAX_STROKE_MS, Math.max(0, Math.round(time - this.startTime)));
  }

  add(r: RawPointer): void {
    const first = this.points.length === 0;
    if (this.startTime === null && Number.isFinite(r.time)) this.startTime = r.time;
    const k = 1 - Math.min(0.95, Math.max(0, this.opts.smoothing));
    if (first) {
      this.sx = r.x;
      this.sy = r.y;
    } else {
      this.sx += (r.x - this.sx) * k;
      this.sy += (r.y - this.sy) * k;
    }
    const realPressure = r.pointerType !== 'mouse' && r.pressure > 0 && r.pressure !== 0.5;
    if (realPressure) this.hasPressure = true;
    let p: number;
    if (this.hasPressure || (r.pointerType === 'pen' && r.pressure > 0)) {
      p = r.pressure;
      this.sawPressure = true;
    } else if (this.opts.simulatePressure) {
      const last = this.points[this.points.length - 1];
      const dt = Math.max(1, r.time - this.lastTime);
      const v = last ? Math.hypot(this.sx - last.x, this.sy - last.y) / dt : 0; // units per ms
      this.speed = this.speed * 0.7 + v * 0.3;
      const fast = this.opts.em * 0.004; // units/ms that reads as a quick flick
      p = Math.max(0.15, 1 - Math.min(1, this.speed / fast) * 0.75);
    } else p = 0.5;
    this.lastTime = r.time;
    // a resting pen is not sampled again: its next sample arrives late, and that gap is the pause
    const q: StrokeSample = { x: this.sx, y: this.sy, p, t: this.since(r.time) };
    const tilt = tiltAngles(r);
    if (tilt) {
      q.alt = tilt.alt;
      q.az = tilt.az;
      this.sawTilt = true;
    }
    if (r.pointerType === 'pen' && r.twist !== undefined && r.twist !== 0) {
      q.tw = r.twist;
      this.sawTwist = true;
    }
    const last = this.points[this.points.length - 1];
    // drop samples that are on top of the last one, keeping the firmer pressure
    if (last && Math.hypot(q.x - last.x, q.y - last.y) < this.opts.em * 0.0015) {
      last.p = Math.max(last.p, q.p);
      return;
    }
    if (this.points.length < MAX_STROKE_POINTS) this.points.push(q);
  }

  /**
   * The pen lifted at its real position: let the stabilised point catch up.
   * A pen that rested before lifting keeps that rest as a last sample at the
   * same place, stamped with the lift time (it adds no ink).
   */
  finish(r?: RawPointer): StrokeSample[] {
    if (r && this.points.length && this.points.length < MAX_STROKE_POINTS) {
      const last = this.points[this.points.length - 1];
      const t = this.since(r.time);
      if (Math.hypot(r.x - last.x, r.y - last.y) > this.opts.em * 0.002) {
        this.points.push({ ...last, x: r.x, y: r.y, t: Math.max(t, last.t ?? 0) });
      } else if (t - (last.t ?? 0) >= 150) {
        this.points.push({ ...last, t });
      }
    }
    return this.points;
  }
}

/* ── guides ── */

/**
 * Nuqta (rhombic dot) measure: the calligrapher's ruler. A dot is the square
 * the nib makes when pressed and pulled its own width, stood on its corner;
 * letters are measured in dots stacked corner to corner. Typical alif heights
 * are only starting points (traditions differ) and the Draw tab lets you set them.
 */
export const ALIF_DOTS: { id: string; labelAr: string; dots: number }[] = [
  { id: 'naskh', labelAr: 'النسخ', dots: 5 },
  { id: 'thuluth', labelAr: 'الثلث', dots: 7 },
  { id: 'diwani', labelAr: 'الديواني', dots: 5 },
  { id: 'ruqaa', labelAr: 'الرقعة', dots: 3 },
  { id: 'nastaliq', labelAr: 'النستعليق', dots: 3 },
  { id: 'maghribi', labelAr: 'المغربي', dots: 4 },
];

/** Guide geometry (composition units): the dot ladder at `x`, baseline `y`, and guide line heights. */
export function nuqtaLadder(nibUnits: number, dots: number, x: number, y: number): { dots: string; lines: number[] } {
  const side = nibUnits;
  const h = side * Math.SQRT2; // a dot stood on its corner
  const parts: string[] = [];
  const lines: number[] = [];
  for (let i = 0; i < dots; i++) {
    const cx = x + (i % 2 ? h * 0.5 : 0); // dots alternate, as drawn on paper
    const cy = y - h * (i + 0.5);
    parts.push(`M${r1(cx)} ${r1(cy - h / 2)}L${r1(cx + h / 2)} ${r1(cy)}L${r1(cx)} ${r1(cy + h / 2)}L${r1(cx - h / 2)} ${r1(cy)}Z`);
    lines.push(y - h * (i + 1));
  }
  return { dots: parts.join(''), lines };
}

/** A small sample of what a nib draws (gallery thumbnails): an S-curve with a pressure swell. */
export function nibSample(nib: NibSettings, em = 1000): StrokeInk | null {
  const points: StrokeSample[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    points.push({
      x: em * (2.2 - 2.4 * t),
      y: em * (0.35 * Math.sin(t * Math.PI * 2) + 0.1 * t),
      p: 0.35 + 0.65 * Math.sin(t * Math.PI),
      alt: 55,
      az: 200,
    });
  }
  return strokeInk({ nib, points }, em);
}
