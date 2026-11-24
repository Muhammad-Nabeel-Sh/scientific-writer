/**
 * The calligraphy block (CL3): a short text drawn as a composition — a
 * basmala, a chapter title, a dedication. In Markdown it is a fence:
 *
 *   ```calligraphy
 *   font: ruqaa
 *   layout: arc
 *   size: 80
 *   color: accent
 *   frame: sarlawh
 *   ---
 *   بسم الله الرحمن الرحيم
 *   ```
 *
 * Settings above `---`, the text below it (kept exactly as written: the
 * letters are never changed, only how they are drawn). Unknown or bad
 * settings are reported and ignored, never dropped from the source: a block
 * the editor did not touch is written back byte for byte (to-markdown.ts).
 */

export const CALLIGRAPHY_FENCE = 'calligraphy';

export type CalligraphyLayout = 'line' | 'stack' | 'arc' | 'circle' | 'mirror';
export const LAYOUTS: readonly CalligraphyLayout[] = ['line', 'stack', 'arc', 'circle', 'mirror'];

/** Named colours (theme-independent: content is printed on white paper). */
export const NAMED_COLORS: Record<string, string> = {
  text: '#1a1a1a',
  accent: '#8e244d',
  gold: '#a67c00',
  green: '#1b5e20',
  blue: '#0d3c61',
};

export interface CalligraphySpec {
  /** Font id from the registry ($lib/calligraphy/fonts.ts). */
  font: string;
  layout: CalligraphyLayout;
  /** Width as a percentage of the text block (10–100). */
  size: number;
  /** A NAMED_COLORS key or #rrggbb. */
  color: string;
  /** Ornament id (ornaments.ts) or '' for none. */
  frame: string;
  /** Turn the composition (degrees; arc/circle start angle). */
  angle: number;
  /** OpenType features switched on (allow-listed). */
  features: string[];
  /**
   * Where the text comes from, e.g. `quran الفاتحة:1` (CL6): the text is then
   * checked against the Tanzil text, as Quran quotations are.
   */
  source: string;
  /** Manual composition (CL8): `word-index dx dy scale` per adjusted word. */
  adjust: WordAdjust[];
  text: string;
}

export interface WordAdjust {
  /** Index of the word (0-based, in reading order). */
  word: number;
  /** Offsets in em of the composition's font size. */
  dx: number;
  dy: number;
  scale: number;
}

export const DEFAULT_SPEC: Omit<CalligraphySpec, 'text'> = {
  font: 'ruqaa',
  layout: 'line',
  size: 70,
  color: 'text',
  frame: '',
  angle: 0,
  features: [],
  source: '',
  adjust: [],
};

const FEATURE_RE = /^(ss(0[1-9]|1[0-9]|20)|cv(0[1-9]|[1-9][0-9])|salt|swsh|calt|jalt|dlig|liga)$/;
const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const KEYS = ['font', 'layout', 'size', 'color', 'frame', 'angle', 'features', 'source', 'adjust'] as const;

export interface ParsedCalligraphy {
  spec: CalligraphySpec;
  /** Arabic messages about settings that were ignored. */
  problems: string[];
}

const num = (v: string) => (/^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN);

/** One `word dx dy scale` group; several separated by `;`. */
function parseAdjust(v: string, problems: string[]): WordAdjust[] {
  const out: WordAdjust[] = [];
  for (const part of v.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [w, dx, dy, scale = '1'] = part.split(/\s+/);
    const a = { word: num(w), dx: num(dx), dy: num(dy), scale: num(scale) };
    if (
      !Number.isInteger(a.word) || a.word < 0 || a.word > 200 ||
      ![a.dx, a.dy].every((n) => Number.isFinite(n) && Math.abs(n) <= 50) ||
      !(a.scale >= 0.2 && a.scale <= 5)
    ) {
      problems.push(`ضبط كلمة غير صالح: ${part}`);
      continue;
    }
    out.push(a);
  }
  return out;
}

/** Parse a calligraphy fence's content (between the fence lines). */
export function parseCalligraphy(content: string): ParsedCalligraphy {
  const spec: CalligraphySpec = { ...DEFAULT_SPEC, features: [], adjust: [], text: '' };
  const problems: string[] = [];
  const lines = content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const sep = lines.findIndex((l) => l.trim() === '---');
  const head = sep >= 0 ? lines.slice(0, sep) : [];
  spec.text = (sep >= 0 ? lines.slice(sep + 1) : lines).join('\n').trim();

  for (const line of head) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = /^\s*([a-z]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (!m) {
      problems.push(`سطر إعداد غير مفهوم: ${line.trim()}`);
      continue;
    }
    const [, key, value] = m;
    switch (key) {
      case 'font':
        if (ID_RE.test(value)) spec.font = value;
        else problems.push(`معرّف خط غير صالح: ${value}`);
        break;
      case 'layout':
        if ((LAYOUTS as readonly string[]).includes(value)) spec.layout = value as CalligraphyLayout;
        else problems.push(`ترتيب غير معروف: ${value}`);
        break;
      case 'size': {
        const n = num(value.replace(/%$/, ''));
        if (n >= 10 && n <= 100) spec.size = n;
        else problems.push('الحجم بين ١٠ و١٠٠ (نسبة من عرض النص)');
        break;
      }
      case 'color':
        if (value in NAMED_COLORS || COLOR_RE.test(value)) spec.color = value;
        else problems.push(`لون غير صالح: ${value}`);
        break;
      case 'frame':
        if (value === '' || value === 'none') spec.frame = '';
        else if (ID_RE.test(value)) spec.frame = value;
        else problems.push(`زخرفة غير صالحة: ${value}`);
        break;
      case 'angle': {
        const n = num(value);
        if (Number.isFinite(n) && Math.abs(n) <= 360) spec.angle = n;
        else problems.push('الزاوية بين -٣٦٠ و٣٦٠');
        break;
      }
      case 'features': {
        const tags = value.split(/[\s,]+/).filter(Boolean);
        const bad = tags.filter((t) => !FEATURE_RE.test(t));
        if (bad.length) problems.push(`خصائص خط غير مسموح بها: ${bad.join(' ')}`);
        spec.features = [...new Set(tags.filter((t) => FEATURE_RE.test(t)))];
        break;
      }
      case 'source':
        if (value.length <= 80 && !/[<>]/.test(value)) spec.source = value;
        else problems.push('المصدر غير صالح');
        break;
      case 'adjust':
        spec.adjust = parseAdjust(value, problems);
        break;
      default:
        problems.push(`إعداد غير معروف: ${key}`);
    }
  }
  // a divider (frame: divider-…) is an ornament alone
  if (!spec.text && !spec.frame.startsWith('divider')) problems.push('لا يوجد نص للوحة');
  return { spec, problems };
}

/** Canonical fence content: settings that differ from the defaults, in a fixed order, then `---` and the text. */
export function serializeCalligraphy(spec: CalligraphySpec): string {
  const head: string[] = [];
  for (const key of KEYS) {
    const v = spec[key];
    const d = DEFAULT_SPEC[key];
    if (JSON.stringify(v) === JSON.stringify(d)) continue;
    if (key === 'features') head.push(`features: ${(v as string[]).join(' ')}`);
    else if (key === 'adjust') head.push(`adjust: ${(v as WordAdjust[]).map((a) => `${a.word} ${+a.dx.toFixed(3)} ${+a.dy.toFixed(3)} ${+a.scale.toFixed(3)}`).join('; ')}`);
    else head.push(`${key}: ${v}`);
  }
  // `font` is always written, so a reader sees which hand the panel is in
  if (!head.some((l) => l.startsWith('font:'))) head.unshift(`font: ${spec.font}`);
  return `${head.join('\n')}\n---\n${spec.text.trim()}`;
}

/** The whole fence, for inserting a new block. */
export function calligraphyMarkdown(spec: CalligraphySpec, fence = '```'): string {
  return `${fence}${CALLIGRAPHY_FENCE}\n${serializeCalligraphy(spec)}\n${fence}`;
}

/** The colour a spec draws in. */
export function specColor(spec: Pick<CalligraphySpec, 'color'>): string {
  return NAMED_COLORS[spec.color] ?? (COLOR_RE.test(spec.color) ? spec.color : NAMED_COLORS.text);
}

/** Words in reading order (the unit of stacking, arcs and manual adjustment). */
export function specWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}
