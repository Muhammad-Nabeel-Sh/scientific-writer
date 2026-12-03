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

import { parseStroke, serializeStroke, type BrushStroke } from './brush';
export type { BrushStroke } from './brush';

export const CALLIGRAPHY_FENCE = 'calligraphy';
/** Current fence schema: 2 adds captions/labels, ink, variations and sources; 4 brush strokes; 5 timed brush strokes (`ink:`). */
export const CALLIGRAPHY_VERSION = 5;
/** A composition is a title/panel, not a page: bound what can become one SVG. */
export const MAX_CALLIGRAPHY_WORDS = 200;
export const MAX_CALLIGRAPHY_CHARS = 5000;
/** Freehand drawing layer: bounded so one fence cannot become an image file. */
export const MAX_DRAW_STROKES = 200;
export const MAX_DRAW_CHARS = 80000;
export const MAX_DRAW_PATH_CHARS = 60000;
export const MAX_DRAW_PATH_COMMANDS = 4200;
/** Brush strokes (CL25): pen samples, re-inked on every render. */
export const MAX_BRUSH_STROKES = 400;
export const MAX_BRUSH_CHARS = 400000;

export type CalligraphyLayout =
  | 'line'
  | 'stack'
  | 'arc'
  | 'circle'
  | 'mirror'
  | 'path'
  | 'vertical'
  | 'poem'
  | 'lines'
  | 'spiral'
  | 'diamond';
export const LAYOUTS: readonly CalligraphyLayout[] = [
  'line',
  'stack',
  'arc',
  'circle',
  'mirror',
  'path',
  'vertical',
  'poem',
  'lines',
  'spiral',
  'diamond',
];

/** Reading direction of the composition (word order, not glyph shaping). */
export type CalligraphyDirection = 'rtl' | 'ltr';
export const DIRECTIONS: readonly CalligraphyDirection[] = ['rtl', 'ltr'];

/** Named colours (theme-independent: content is printed on white paper). */
export const NAMED_COLORS: Record<string, string> = {
  text: '#1a1a1a',
  accent: '#8e244d',
  gold: '#a67c00',
  green: '#1b5e20',
  blue: '#0d3c61',
};

/** Is `value` one of the named colours? Own keys only: `in` would accept `toString`. */
export function hasNamedColor(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(NAMED_COLORS, value);
}

/** A divider ornament (`divider-…`) draws no text. */
export function isDividerFrame(id: string): boolean {
  return id.startsWith('divider-');
}

/** A custom frame path is drawn instead of a built-in ornament. */
export const CUSTOM_FRAME = 'custom';

/** A block that can stand alone, with no text (a divider, placed ornament, or custom ornament path). */
export function isOrnamentOnly(spec: Pick<CalligraphySpec, 'frame' | 'framePath' | 'text' | 'ornaments'> & Partial<Pick<CalligraphySpec, 'strokes' | 'draw'>>): boolean {
  if (spec.text.trim()) return false;
  return (
    isDividerFrame(spec.frame) ||
    (spec.frame === CUSTOM_FRAME && !!spec.framePath.trim()) ||
    (spec.ornaments ?? []).length > 0 ||
    // a panel drawn by hand (CL25) needs no typed text
    (spec.strokes ?? []).length > 0 ||
    (spec.draw ?? []).length > 0
  );
}

export interface CalligraphySpec {
  /** Fence schema version (current: CALLIGRAPHY_VERSION). */
  version: number;
  /** Font id from the registry ($lib/calligraphy/fonts.ts). */
  font: string;
  layout: CalligraphyLayout;
  /** Word order: `rtl` for Arabic, `ltr` for Latin titles. */
  dir: CalligraphyDirection;
  /** BCP-47 language tag for shaping (`ar`, `fa`, `ur` …), or '' for the default. */
  lang: string;
  /** Composition weight (100–1000): a variable font’s `wght` axis, or a static font’s bold file from 600 up. */
  weight: number;
  /** Additional variation axes (tag → value); `wght` is set through `weight`. */
  variations: Record<string, number>;
  /** Width as a percentage of the text block (10–100). */
  size: number;
  /** A NAMED_COLORS key or #rrggbb. */
  color: string;
  /** Second ink colour: when set, the text is filled with a gradient. */
  color2: string;
  /** Optional per-word ink colours (cycled through the words). */
  palette: string[];
  /** Text outline colour; '' for no outline. */
  outlineColor: string;
  /** Text outline width as a percentage of the em (0.5–10). */
  outlineWidth: number;
  /** Drop-shadow colour; '' for no shadow. */
  shadowColor: string;
  /** Ornament id (ornaments.ts), '' for none, or `custom` with `framePath`. */
  frame: string;
  /** Ornament colour; '' uses the text colour. */
  frameColor: string;
  /** Frame stroke width as a percentage of the em (0.5–8). */
  frameWidth: number;
  /** Extra space between the text and the frame, in em (0–2). */
  framePadding: number;
  /** Background wash colour; '' draws no wash. */
  background: string;
  /** Custom ornament path in 0–100 coordinate space (used when `frame: custom`). */
  framePath: string;
  /** Text path for `layout: path`, in em units, y down. */
  path: string;
  /** Turn the composition (degrees; arc/circle start angle). */
  angle: number;
  /** OpenType features switched on (allow-listed). */
  features: string[];
  /**
   * Where the text comes from, e.g. `quran الفاتحة:1` (CL6): the text is then
   * checked against the Tanzil text, as Quran quotations are.
   */
  source: string;
  /** Caption shown under the composition and in exports. */
  caption: string;
  /** Figure label for cross-references (`[ref:fig:<label>]`). */
  label: string;
  /** Alternative text for screen readers and image exports; falls back to the text. */
  alt: string;
  /** Unknown future settings, kept verbatim so editing never drops them. */
  extra: string[];
  /** Freehand drawing layer, drawn above the letters (CL24 baked outlines). */
  draw: DrawStroke[];
  /** Brush strokes (CL25): pen samples and the nib that drew them, drawn above the letters. */
  strokes: BrushStroke[];
  /** Manual composition (CL8): `word-index dx dy scale` per adjusted word. */
  adjust: WordAdjust[];
  /** Letter-level composition: `word.letter dx dy scale rotate`. */
  letters: LetterAdjust[];
  /** Independent diacritic placement (zero-advance glyphs), same encoding as `letters`. */
  marks: MarkAdjust[];
  /** Free-standing ornaments placed anywhere in the composition. */
  ornaments: OrnamentPlacement[];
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

export interface LetterAdjust {
  word: number;
  /** Index of the shaped glyph in the word (0-based, reading order). */
  letter: number;
  dx: number;
  dy: number;
  scale: number;
  /** Degrees around the glyph centre. */
  rotate: number;
}

/** A diacritic (zero-advance glyph) moved independently of its letter. */
export type MarkAdjust = LetterAdjust;

/** A freehand stroke outline in composition units (font units), filled. */
export interface DrawStroke {
  /** A NAMED_COLORS key or #rrggbb. */
  color: string;
  /** Absolute M/L/Q/C/Z outline. */
  d: string;
}

/** A stand-alone ornament placed freely in the composition. */
export interface OrnamentPlacement {
  /** A placeable ornament id (`divider-star`, `star-eight`, `seal-round`, `floral-rosette`, `corner-flourish`). */
  id: string;
  /** Offset from the composition centre, in em. */
  x: number;
  y: number;
  /** Size multiplier (1 = native 2–12em size). */
  scale: number;
  /** Degrees around its centre. */
  rotate: number;
  /** A NAMED_COLORS key or #rrggbb; empty uses the ink colour. */
  color: string;
  /** 0.05–1. */
  opacity: number;
  /** Below the text, or above the ink and drawings. */
  layer: 'behind' | 'front';
}

export const MAX_ORNAMENTS = 12;

export const DEFAULT_SPEC: Omit<CalligraphySpec, 'text'> = {
  version: CALLIGRAPHY_VERSION,
  font: 'ruqaa',
  layout: 'line',
  dir: 'rtl',
  lang: '',
  weight: 400,
  variations: {},
  size: 70,
  color: 'text',
  color2: '',
  palette: [],
  outlineColor: '',
  outlineWidth: 2,
  shadowColor: '',
  frame: '',
  frameColor: '',
  frameWidth: 2.5,
  framePadding: 0,
  background: '',
  framePath: '',
  path: '',
  angle: 0,
  features: [],
  source: '',
  caption: '',
  label: '',
  alt: '',
  extra: [],
  draw: [],
  strokes: [],
  adjust: [],
  letters: [],
  marks: [],
  ornaments: [],
};

const FEATURE_RE = /^(ss(0[1-9]|1[0-9]|20)|cv(0[1-9]|[1-9][0-9])|salt|swsh|calt|jalt|dlig|liga)$/;
const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const FIGURE_LABEL_RE = /^[\p{L}\p{N}:._-]{1,40}$/u;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const LANG_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const KEYS = [
  'version',
  'font',
  'layout',
  'dir',
  'lang',
  'weight',
  'variations',
  'size',
  'color',
  'color2',
  'palette',
  'outlineColor',
  'outlineWidth',
  'shadowColor',
  'frame',
  'frameColor',
  'frameWidth',
  'framePadding',
  'background',
  'framePath',
  'path',
  'angle',
  'features',
  'source',
  'caption',
  'label',
  'alt',
  'draw',
  'strokes',
  'adjust',
  'letters',
  'marks',
  'ornaments',
] as const;

const MAX_PATH_CHARS = 4000;
const MAX_PATH_COMMANDS = 500;
const PATH_CHARS_RE = /^[MLQCZ0-9+\-.,\s]+$/;
const PATH_NUMBER_RE = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;

/**
 * Is this path data safe and drawable? Only absolute M/L/Q/C/Z, with finite
 * numbers and complete coordinate groups: the transformers in compose.ts may
 * not meet anything else.
 */
export function isPathData(value: string, maxChars = MAX_PATH_CHARS, maxCommands = MAX_PATH_COMMANDS): boolean {
  const v = value.trim();
  if (!v || v.length > maxChars) return false;
  if (!v.startsWith('M') || !PATH_CHARS_RE.test(v)) return false;
  const commands = [...v.matchAll(/([MLQCZ])([^MLQCZ]*)/g)];
  if (!commands.length || commands.length > maxCommands) return false;
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i][1];
    if (i === 0 && cmd !== 'M') return false;
    const numbers = commands[i][2].match(PATH_NUMBER_RE) ?? [];
    if (numbers.some((n) => !Number.isFinite(Number(n)))) return false;
    if (cmd === 'Z') {
      if (numbers.length) return false;
    } else if (cmd === 'M' || cmd === 'L') {
      if (numbers.length < 2 || numbers.length % 2) return false;
    } else if (cmd === 'Q') {
      if (numbers.length < 4 || numbers.length % 4) return false;
    } else if (cmd === 'C') {
      if (numbers.length < 6 || numbers.length % 6) return false;
    }
  }
  return true;
}

export interface ParsedCalligraphy {
  spec: CalligraphySpec;
  /** Arabic messages about settings that were ignored. */
  problems: string[];
}

const num = (v: string | undefined) => {
  const s = v?.trim() ?? '';
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
};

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

/** One `word.letter dx dy scale rotate` group; several separated by `;`. */
function parseLetters(v: string, problems: string[]): LetterAdjust[] {
  const out: LetterAdjust[] = [];
  for (const part of v.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [at, dx, dy, scale = '1', rotate = '0'] = part.split(/\s+/);
    const [w, letter] = (at ?? '').split('.');
    const a = {
      word: num(w),
      letter: num(letter),
      dx: num(dx),
      dy: num(dy),
      scale: num(scale),
      rotate: num(rotate),
    };
    if (
      !Number.isInteger(a.word) || a.word < 0 || a.word > 200 ||
      !Number.isInteger(a.letter) || a.letter < 0 || a.letter > MAX_CALLIGRAPHY_CHARS ||
      ![a.dx, a.dy].every((n) => Number.isFinite(n) && Math.abs(n) <= 50) ||
      !(a.scale >= 0.2 && a.scale <= 5) ||
      !(Number.isFinite(a.rotate) && Math.abs(a.rotate) <= 180)
    ) {
      problems.push(`ضبط حرف غير صالح: ${part}`);
      continue;
    }
    out.push(a);
  }
  return out;
}

/** One `color path` group; several separated by `;`. */
function parseDraw(v: string, problems: string[]): DrawStroke[] {
  const out: DrawStroke[] = [];
  let chars = 0;
  for (const part of v.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [color, ...rest] = part.split(/\s+/);
    const d = rest.join(' ').trim();
    if (!color || !d || (!hasNamedColor(color) && !COLOR_RE.test(color)) || !isPathData(d, MAX_DRAW_PATH_CHARS, MAX_DRAW_PATH_COMMANDS)) {
      problems.push('رسمة غير صالحة أُهملت');
      continue;
    }
    chars += d.length;
    if (out.length >= MAX_DRAW_STROKES || chars > MAX_DRAW_CHARS) {
      problems.push('الرسم أكبر من الحد المسموح');
      break;
    }
    out.push({ color, d });
  }
  return out;
}

/** Brush strokes, separated by `;` (brush.ts serializeStroke). */
function parseStrokes(v: string, problems: string[]): BrushStroke[] {
  const out: BrushStroke[] = [];
  if (v.length > MAX_BRUSH_CHARS) {
    problems.push('الرسم أكبر من الحد المسموح');
    return out;
  }
  const isColor = (c: string) => hasNamedColor(c) || COLOR_RE.test(c);
  for (const part of v.split(';').map((p) => p.trim()).filter(Boolean)) {
    if (out.length >= MAX_BRUSH_STROKES) {
      problems.push('عدد الضربات أكبر من الحد المسموح');
      break;
    }
    const stroke = parseStroke(part, isColor);
    if (stroke) out.push(stroke);
    else problems.push('ضربة فرشاة غير صالحة أُهملت');
  }
  return out;
}

/** One `id x y scale rotate color opacity layer` group; several separated by `;`. */
export function parseOrnaments(v: string, problems: string[]): OrnamentPlacement[] {
  const out: OrnamentPlacement[] = [];
  for (const part of v.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [id, x, y, scale = '1', rotate = '0', color = 'ink', opacity = '1', layer = 'front'] = part.split(/\s+/);
    const a: OrnamentPlacement = {
      id: id ?? '',
      x: num(x),
      y: num(y),
      scale: num(scale),
      rotate: num(rotate),
      color: color === 'ink' ? '' : color,
      opacity: num(opacity),
      layer: layer === 'behind' ? 'behind' : 'front',
    };
    if (
      !ID_RE.test(a.id) ||
      ![a.x, a.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 50) ||
      !(a.scale >= 0.05 && a.scale <= 20) ||
      !(Number.isFinite(a.rotate) && Math.abs(a.rotate) <= 360) ||
      (a.color !== '' && !hasNamedColor(a.color) && !COLOR_RE.test(a.color)) ||
      !(a.opacity >= 0.05 && a.opacity <= 1) ||
      !['front', 'behind'].includes(layer)
    ) {
      problems.push(`زخرفة مستقلة غير صالحة: ${part}`);
      continue;
    }
    out.push(a);
    if (out.length >= MAX_ORNAMENTS) {
      problems.push('عدد الزخارف المستقلة أكبر من الحد المسموح');
      break;
    }
  }
  return out;
}

const SETTING_LINE_RE = /^\s*([A-Za-z][A-Za-z0-9]*)\s*:\s*(.*?)\s*$/;

/**
 * Does everything before a `---` line look like settings? A composition's
 * text may itself contain a `---` rule, so only the first plausible header is
 * used as the separator; otherwise the whole fence is text.
 */
function isSettingsHead(lines: string[]): boolean {
  let known = false;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = SETTING_LINE_RE.exec(line);
    if (!m) return false;
    if ((KEYS as readonly string[]).includes(m[1])) known = true;
  }
  return known || lines.every((l) => !l.trim() || l.trim().startsWith('#'));
}

/** Parse a calligraphy fence's content (between the fence lines). */
export function parseCalligraphy(content: string): ParsedCalligraphy {
  const spec: CalligraphySpec = { ...DEFAULT_SPEC, variations: {}, palette: [], features: [], adjust: [], letters: [], marks: [], ornaments: [], extra: [], text: '' };
  const problems: string[] = [];
  const lines = content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const sep = lines.findIndex((l, i) => l.trim() === '---' && isSettingsHead(lines.slice(0, i)));
  const head = sep >= 0 ? lines.slice(0, sep) : [];
  spec.text = (sep >= 0 ? lines.slice(sep + 1) : lines).join('\n').trim();

  for (const line of head) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = SETTING_LINE_RE.exec(line);
    if (!m) {
      problems.push(`سطر إعداد غير مفهوم: ${line.trim()}`);
      continue;
    }
    const [, key, value] = m;
    switch (key) {
      case 'version': {
        const n = num(value);
        if (Number.isInteger(n) && n >= 1 && n <= 99) {
          spec.version = n;
          if (n > CALLIGRAPHY_VERSION) problems.push(`نسخة اللوحة ${n} أحدث من هذه النسخة (${CALLIGRAPHY_VERSION})`);
        } else problems.push('نسخة اللوحة غير صالحة');
        break;
      }
      case 'font':
        if (ID_RE.test(value)) spec.font = value;
        else problems.push(`معرّف خط غير صالح: ${value}`);
        break;
      case 'layout':
        if ((LAYOUTS as readonly string[]).includes(value)) spec.layout = value as CalligraphyLayout;
        else problems.push(`ترتيب غير معروف: ${value}`);
        break;
      case 'dir':
        if ((DIRECTIONS as readonly string[]).includes(value)) spec.dir = value as CalligraphyDirection;
        else problems.push('اتجاه غير معروف: rtl أو ltr');
        break;
      case 'lang':
        if (LANG_RE.test(value)) spec.lang = value;
        else problems.push(`لغة غير صالحة: ${value}`);
        break;
      case 'weight': {
        const n = num(value);
        if (Number.isFinite(n) && n >= 100 && n <= 1000) spec.weight = n;
        else problems.push('الوزن بين ١٠٠ و١٠٠٠');
        break;
      }
      case 'variations': {
        const out: Record<string, number> = {};
        for (const part of value.split(/[\s,]+/).filter(Boolean)) {
          const [tag, raw] = part.split('=');
          const n = num(raw);
          if (!/^[A-Za-z]{4}$/.test(tag ?? '') || tag === 'wght' || !Number.isFinite(n) || n < -1000 || n > 1000) {
            problems.push(`محور خط غير صالح: ${part}`);
            continue;
          }
          out[tag] = n;
        }
        spec.variations = out;
        break;
      }
      case 'size': {
        const n = num(value.replace(/%$/, ''));
        if (n >= 10 && n <= 100) spec.size = n;
        else problems.push('الحجم بين ١٠ و١٠٠ (نسبة من عرض النص)');
        break;
      }
      case 'color':
        if (hasNamedColor(value) || COLOR_RE.test(value)) spec.color = value;
        else problems.push(`لون غير صالح: ${value}`);
        break;
      case 'color2':
        if (value === '' || value === 'none') spec.color2 = '';
        else if (hasNamedColor(value) || COLOR_RE.test(value)) spec.color2 = value;
        else problems.push(`لون التدرج غير صالح: ${value}`);
        break;
      case 'palette': {
        const colors = value.split(/[\s,]+/).filter(Boolean);
        const bad = colors.filter((c) => !hasNamedColor(c) && !COLOR_RE.test(c));
        if (bad.length) problems.push(`ألوان كلمات غير صالحة: ${bad.join(' ')}`);
        spec.palette = colors.filter((c) => hasNamedColor(c) || COLOR_RE.test(c)).slice(0, 8);
        break;
      }
      case 'outlineColor':
        if (value === '' || value === 'none') spec.outlineColor = '';
        else if (hasNamedColor(value) || COLOR_RE.test(value)) spec.outlineColor = value;
        else problems.push(`لون الحد غير صالح: ${value}`);
        break;
      case 'shadowColor':
        if (value === '' || value === 'none') spec.shadowColor = '';
        else if (hasNamedColor(value) || COLOR_RE.test(value)) spec.shadowColor = value;
        else problems.push(`لون الظل غير صالح: ${value}`);
        break;
      case 'outlineWidth': {
        const n = num(value.replace(/%$/, ''));
        if (Number.isFinite(n) && n >= 0.5 && n <= 10) spec.outlineWidth = n;
        else problems.push('سماكة الحد بين ٠٫٥ و١٠٪');
        break;
      }
      case 'frame':
        if (value === '' || value === 'none') spec.frame = '';
        else if (ID_RE.test(value)) spec.frame = value;
        else problems.push(`زخرفة غير صالحة: ${value}`);
        break;
      case 'frameColor':
        if (value === '' || value === 'none') spec.frameColor = '';
        else if (hasNamedColor(value) || COLOR_RE.test(value)) spec.frameColor = value;
        else problems.push(`لون الزخرفة غير صالح: ${value}`);
        break;
      case 'frameWidth': {
        const n = num(value.replace(/%$/, ''));
        if (Number.isFinite(n) && n >= 0.5 && n <= 8) spec.frameWidth = n;
        else problems.push('سماكة الإطار بين ٠٫٥ و٨٪');
        break;
      }
      case 'framePadding': {
        const n = num(value.replace(/em$/, ''));
        if (Number.isFinite(n) && n >= 0 && n <= 2) spec.framePadding = n;
        else problems.push('هامش الإطار بين ٠ و٢em');
        break;
      }
      case 'background':
        if (value === '' || value === 'none') spec.background = '';
        else if (hasNamedColor(value) || COLOR_RE.test(value)) spec.background = value;
        else problems.push(`لون الخلفية غير صالح: ${value}`);
        break;
      case 'framePath':
        if (isPathData(value)) spec.framePath = value.trim();
        else problems.push('مسار الزخرفة غير صالح');
        break;
      case 'path':
        if (isPathData(value)) spec.path = value.trim();
        else problems.push('مسار النص غير صالح');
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
      case 'caption':
        if (value.length <= 200) spec.caption = value;
        else problems.push('التسمية أطول من ٢٠٠ حرف');
        break;
      case 'label':
        if (!value) spec.label = '';
        else if (FIGURE_LABEL_RE.test(value)) spec.label = value;
        else problems.push('اسم الشكل غير صالح');
        break;
      case 'alt':
        if (value.length <= 200) spec.alt = value;
        else problems.push('النص البديل أطول من ٢٠٠ حرف');
        break;
      case 'draw':
        spec.draw = parseDraw(value, problems);
        break;
      // CL29: strokes are written as `ink:` (timed samples, ids); `strokes:`
      // (CL25) is still read, so both forms load into the same list
      case 'strokes':
      case 'ink':
        spec.strokes = [...spec.strokes, ...parseStrokes(value, problems)].slice(0, MAX_BRUSH_STROKES);
        break;
      case 'adjust':
        spec.adjust = parseAdjust(value, problems);
        break;
      case 'letters':
        spec.letters = parseLetters(value, problems);
        break;
      case 'marks':
        spec.marks = parseLetters(value, problems);
        break;
      case 'ornaments':
        spec.ornaments = parseOrnaments(value, problems);
        break;
      default:
        problems.push(`إعداد غير معروف: ${key}`);
        spec.extra.push(line.trim());
    }
  }
  // an adjustment for a word the text no longer has would silently move another word
  const wordCount = specWords(spec.text).length;
  if (spec.text.length > MAX_CALLIGRAPHY_CHARS) problems.push(`النص أطول من ${MAX_CALLIGRAPHY_CHARS} حرفًا`);
  if (wordCount > MAX_CALLIGRAPHY_WORDS) problems.push(`النص أطول من ${MAX_CALLIGRAPHY_WORDS} كلمة`);
  const inRange = spec.adjust.filter((a) => a.word < wordCount);
  if (inRange.length !== spec.adjust.length) problems.push('ضبط كلمة يشير إلى كلمة غير موجودة');
  spec.adjust = inRange;
  const lettersInRange = spec.letters.filter((a) => a.word < wordCount);
  if (lettersInRange.length !== spec.letters.length) problems.push('ضبط حرف يشير إلى كلمة غير موجودة');
  spec.letters = lettersInRange;
  const marksInRange = spec.marks.filter((a) => a.word < wordCount);
  if (marksInRange.length !== spec.marks.length) problems.push('ضبط علامة يشير إلى كلمة غير موجودة');
  spec.marks = marksInRange;
  if (spec.frame === CUSTOM_FRAME && !spec.framePath) problems.push('مسار الزخرفة المخصصة مفقود');
  // a divider (frame: divider-…) or a custom path is an ornament alone
  if (!spec.text.trim() && !isOrnamentOnly(spec)) problems.push('لا يوجد نص للوحة');
  return { spec, problems };
}

/** Canonical fence content: settings that differ from the defaults, in a fixed order, then `---` and the text. */
export function serializeCalligraphy(spec: CalligraphySpec): string {
  const head: string[] = [];
  for (const key of KEYS) {
    if (key === 'version') continue;
    const v = spec[key];
    const d = DEFAULT_SPEC[key];
    if (JSON.stringify(v) === JSON.stringify(d)) continue;
    if (key === 'features') head.push(`features: ${(v as string[]).join(' ')}`);
    else if (key === 'draw') {
      const strokes = v as DrawStroke[];
      if (strokes.length) head.push(`draw: ${strokes.map((s) => `${s.color} ${s.d}`).join('; ')}`);
    }
    else if (key === 'strokes') {
      const strokes = v as BrushStroke[];
      // written under `ink:`, a key an app before CL29 keeps verbatim instead of misreading
      if (strokes.length) head.push(`ink: ${strokes.map(serializeStroke).join('; ')}`);
    }
    else if (key === 'palette') {
      const colors = v as string[];
      if (colors.length) head.push(`palette: ${colors.join(' ')}`);
    }
    else if (key === 'variations') {
      const axes = Object.entries(v as Record<string, number>);
      if (axes.length) head.push(`variations: ${axes.map(([tag, n]) => `${tag}=${n}`).join(' ')}`);
    }
    else if (key === 'adjust') head.push(`adjust: ${(v as WordAdjust[]).map((a) => `${a.word} ${+a.dx.toFixed(3)} ${+a.dy.toFixed(3)} ${+a.scale.toFixed(3)}`).join('; ')}`);
    else if (key === 'letters') head.push(`letters: ${(v as LetterAdjust[]).map((a) => `${a.word}.${a.letter} ${+a.dx.toFixed(3)} ${+a.dy.toFixed(3)} ${+a.scale.toFixed(3)} ${+a.rotate.toFixed(1)}`).join('; ')}`);
    else if (key === 'marks') head.push(`marks: ${(v as MarkAdjust[]).map((a) => `${a.word}.${a.letter} ${+a.dx.toFixed(3)} ${+a.dy.toFixed(3)} ${+a.scale.toFixed(3)} ${+a.rotate.toFixed(1)}`).join('; ')}`);
    else if (key === 'ornaments') head.push(`ornaments: ${(v as OrnamentPlacement[]).map((o) => `${o.id} ${+o.x.toFixed(2)} ${+o.y.toFixed(2)} ${+o.scale.toFixed(2)} ${+o.rotate.toFixed(1)} ${o.color || 'ink'} ${+o.opacity.toFixed(2)} ${o.layer}`).join('; ')}`);
    else head.push(`${key}: ${v}`);
  }
  if (spec.extra.length) head.push(...spec.extra.filter((line) => line && !head.includes(line)));
  head.unshift(`version: ${spec.version}`);
  // `font` is always written, so a reader sees which hand the panel is in
  if (!head.some((l) => l.startsWith('font:'))) head.unshift(`font: ${spec.font}`);
  return `${head.join('\n')}\n---\n${spec.text.trim()}`;
}

/** The whole fence, for inserting a new block. The fence grows if the text contains backticks. */
export function calligraphyMarkdown(spec: CalligraphySpec, fence = '```'): string {
  const body = serializeCalligraphy(spec);
  const marker = fence[0] === '~' ? '~' : '`';
  const longest = Math.max(0, ...(body.match(marker === '`' ? /`+/g : /~+/g) ?? []).map((run) => run.length));
  const use = marker.repeat(Math.max(3, fence.length, longest + 1));
  return `${use}${CALLIGRAPHY_FENCE}\n${body}\n${use}`;
}

/** The colour a spec draws in. */
export function specColor(spec: Pick<CalligraphySpec, 'color'>): string {
  if (hasNamedColor(spec.color)) return NAMED_COLORS[spec.color];
  return COLOR_RE.test(spec.color) ? spec.color : NAMED_COLORS.text;
}

/** A named colour key or #rrggbb, or null for an empty/invalid value. */
export function resolveColor(value: string): string | null {
  if (!value) return null;
  if (hasNamedColor(value)) return NAMED_COLORS[value];
  return COLOR_RE.test(value) ? value : null;
}

/** The frame colour: its own colour when set, otherwise the ink colour. */
export function specFrameColor(spec: Pick<CalligraphySpec, 'color' | 'frameColor'>): string {
  return resolveColor(spec.frameColor) ?? specColor(spec);
}

/** The background wash, or null when the composition has none. */
export function specBackground(spec: Pick<CalligraphySpec, 'background'>): string | null {
  return resolveColor(spec.background);
}

/** The gradient's end colour, or null for solid ink. */
export function specColor2(spec: Pick<CalligraphySpec, 'color2'>): string | null {
  return resolveColor(spec.color2);
}

/** The per-word palette, resolved, or [] for the single ink colour. */
export function specPalette(spec: Pick<CalligraphySpec, 'palette'>): string[] {
  return spec.palette.map((c) => resolveColor(c)).filter((c): c is string => !!c);
}

/** The text outline colour, or null for no outline. */
export function specOutline(spec: Pick<CalligraphySpec, 'outlineColor'>): string | null {
  return resolveColor(spec.outlineColor);
}

/** The drop-shadow colour, or null for no shadow. */
export function specShadow(spec: Pick<CalligraphySpec, 'shadowColor'>): string | null {
  return resolveColor(spec.shadowColor);
}

/** Words in reading order (the unit of stacking, arcs and manual adjustment). */
export function specWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Explicit text lines (layout: lines/poem), trimmed; empty lines are dropped. */
export function specLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}
