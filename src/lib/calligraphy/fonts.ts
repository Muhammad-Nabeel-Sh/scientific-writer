/**
 * Calligraphy fonts (CL1): the registry of fonts for calligraphic styles and,
 * later, calligraphy blocks. Built-in fonts ship in static/fonts/calligraphy/
 * (OFL, see docs/cl0-calligraphy-spike.md); the workspace adds its own from
 * `{workspace}/fonts/`, listed in `{workspace}/calligraphy.json`
 * (calligraphy-workspace.ts). Plain data: no DOM, no Tauri.
 */

export type CalligraphyScript = 'naskh' | 'thuluth' | 'diwani' | 'ruqaa' | 'kufi' | 'nastaliq' | 'maghribi' | 'display';

export const SCRIPTS: readonly CalligraphyScript[] = ['naskh', 'thuluth', 'diwani', 'ruqaa', 'kufi', 'nastaliq', 'maghribi', 'display'];

/**
 * How a justified line may be stretched in this font: by inserting tatweel
 * (kashida.ts), or not at all (Nastaliq's cascade and Kufi's geometry break
 * with a generic tatweel). `jalt` alternates are applied per glyph by the
 * shaper in calligraphy blocks (CL4), not here.
 */
export type StretchMode = 'tatweel' | 'none';

/** One OpenType variation axis exposed by a font (only `wght` is used by compositions). */
export interface FontAxis {
  /** Four-character OpenType tag, e.g. `wght`. */
  tag: string;
  min: number;
  default: number;
  max: number;
}

/** What a workspace font can actually draw, discovered at import. */
export interface FontCoverage {
  /** All Arabic letters in the regular sample are present. */
  arabic: boolean;
  /** Quranic annotation marks (U+06D6–U+06DC …) are present. */
  quran: boolean;
  /** Basic Latin letters are present. */
  latin: boolean;
}

export interface CalligraphyFont {
  /** Stable id, ASCII: `ruqaa`, `kufi` … or `ws-<name>` for workspace fonts. */
  id: string;
  /** CSS / Typst / fontspec family name. */
  family: string;
  labelAr: string;
  script: CalligraphyScript;
  /** Font file: a URL path for built-ins, a basename in `{workspace}/fonts/` for workspace fonts. */
  file: string;
  /** Bold file, when a static font has one; compositions use it from `weight` 600 up. */
  boldFile?: string;
  /** OpenType features the font offers that styles may switch on. */
  features?: string[];
  /** OpenType variation axes (discovered from the font file for workspace fonts). */
  axes?: FontAxis[];
  /** Character coverage warnings for imported fonts. */
  coverage?: FontCoverage;
  /** Font units per em, used to turn preview drags into `adjust:` em values. */
  unitsPerEm?: number;
  stretch: StretchMode;
  /** Licence, e.g. "OFL-1.1"; "user" for a workspace font of unknown licence. */
  licence: string;
  /** Short sample shown in the font gallery. */
  sample?: string;
  /** From the workspace's calligraphy.json. */
  workspace?: boolean;
}

const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const AXIS_TAG_RE = /^[A-Za-z]{4}$/;
const FAMILY_RE = /^[\p{L}\p{N} _-]{1,64}$/u;
const FILE_RE = /^[^/\\:\0]+\.(ttf|otf)$/i;
const BUILTIN_FILE_RE = /^\/fonts\/(?!.*\.\.)[a-z0-9/_[\].-]+\.(ttf|otf|woff2)$/i;
/** Feature tags a style may switch on (CL2). Display-only features; none rewrites the text. */
export const FEATURE_RE = /^(ss(0[1-9]|1[0-9]|20)|cv(0[1-9]|[1-9][0-9])|salt|swsh|calt|jalt|dlig|liga)$/;

export const SCRIPT_LABELS: Record<CalligraphyScript, string> = {
  naskh: 'نسخ',
  thuluth: 'ثلث',
  diwani: 'ديواني',
  ruqaa: 'رقعة',
  kufi: 'كوفي',
  nastaliq: 'نستعليق',
  maghribi: 'مغربي',
  display: 'عناوين',
};

const SAMPLE = 'بسم الله الرحمن الرحيم';

export const BUILTIN_FONTS: CalligraphyFont[] = [
  {
    id: 'naskh',
    family: 'Amiri',
    labelAr: 'أميري (نسخ)',
    script: 'naskh',
    // the full TTF (not the body-text WOFF2 subsets): HarfBuzz cannot read WOFF2
    file: '/fonts/calligraphy/amiri/Amiri-Regular.ttf',
    stretch: 'tatweel',
    features: ['ss01', 'ss02', 'ss03', 'ss04', 'ss05', 'ss06', 'ss07', 'ss08'],
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'ruqaa',
    family: 'Aref Ruqaa',
    labelAr: 'عارف رقعة',
    script: 'ruqaa',
    file: '/fonts/calligraphy/aref-ruqaa/ArefRuqaa-Regular.ttf',
    boldFile: '/fonts/calligraphy/aref-ruqaa/ArefRuqaa-Bold.ttf',
    stretch: 'tatweel',
    features: ['jalt', 'ss01', 'ss02', 'ss03', 'ss04', 'ss05', 'ss06', 'ss07', 'ss08'],
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'kufi',
    family: 'Reem Kufi',
    labelAr: 'ريم كوفي',
    script: 'kufi',
    file: '/fonts/calligraphy/reem-kufi/ReemKufi-Variable.ttf',
    stretch: 'none',
    features: ['cv01', 'cv02', 'cv03'],
    axes: [{ tag: 'wght', min: 400, default: 400, max: 700 }],
    unitsPerEm: 1000,
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'nastaliq',
    family: 'Noto Nastaliq Urdu',
    labelAr: 'نوتو نستعليق',
    script: 'nastaliq',
    file: '/fonts/calligraphy/noto-nastaliq-urdu/NotoNastaliqUrdu-Variable.ttf',
    stretch: 'none',
    axes: [{ tag: 'wght', min: 400, default: 400, max: 700 }],
    unitsPerEm: 1000,
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'rakkas',
    family: 'Rakkas',
    labelAr: 'ركاس (عناوين)',
    script: 'display',
    file: '/fonts/calligraphy/rakkas/Rakkas-Regular.ttf',
    stretch: 'tatweel',
    features: ['dlig', 'ss01', 'ss02', 'ss03', 'ss04', 'ss05', 'ss06', 'ss07', 'ss08', 'ss09'],
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'scheherazade',
    family: 'Scheherazade New',
    labelAr: 'شهرزاد (نسخ)',
    script: 'naskh',
    file: '/fonts/calligraphy/scheherazade/ScheherazadeNew-Regular.ttf',
    stretch: 'tatweel',
    features: ['calt', 'liga', 'cv12'],
    unitsPerEm: 2048,
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
  {
    id: 'marhey',
    family: 'Marhey',
    labelAr: 'مرحى (عناوين)',
    script: 'display',
    file: '/fonts/calligraphy/marhey/Marhey-Variable.ttf',
    stretch: 'none',
    features: ['calt', 'liga'],
    licence: 'OFL-1.1',
    sample: SAMPLE,
  },
];

/** Problems with a font definition (empty = valid). Arabic messages. */
export function validateFont(f: unknown): string[] {
  const e: string[] = [];
  const font = f as Partial<CalligraphyFont> | null;
  if (!font || typeof font !== 'object') return ['تعريف الخط ليس كائنًا'];
  if (typeof font.id !== 'string' || !ID_RE.test(font.id)) e.push('معرّف الخط: حروف لاتينية صغيرة وأرقام و-');
  if (typeof font.family !== 'string' || !FAMILY_RE.test(font.family)) e.push('اسم عائلة الخط غير صالح');
  if (typeof font.labelAr !== 'string' || !font.labelAr.trim()) e.push('اسم الخط بالعربية مطلوب');
  if (!SCRIPTS.includes(font.script as CalligraphyScript)) e.push('نوع الخط غير معروف');
  const fileOk = (v: unknown) => typeof v === 'string' && (font.workspace ? FILE_RE.test(v) && v !== '.' && !v.includes('..') : BUILTIN_FILE_RE.test(v));
  if (!fileOk(font.file)) e.push(font.workspace ? 'ملف الخط: اسم ملف TTF أو OTF في مجلد fonts' : 'مسار ملف الخط غير صالح');
  if (font.boldFile !== undefined && !fileOk(font.boldFile)) e.push('مسار الخط العريض غير صالح');
  if (font.stretch !== 'tatweel' && font.stretch !== 'none') e.push('طريقة المد: tatweel أو none');
  if (font.features !== undefined && (!Array.isArray(font.features) || font.features.some((t) => typeof t !== 'string' || !FEATURE_RE.test(t)))) {
    e.push('خصائص الخط غير مسموح بها');
  }
  if (
    font.axes !== undefined &&
    (!Array.isArray(font.axes) ||
      font.axes.some(
        (a) =>
          !a ||
          typeof a !== 'object' ||
          !AXIS_TAG_RE.test(a.tag ?? '') ||
          ![a.min, a.default, a.max].every((n) => Number.isFinite(n)) ||
          !(a.min <= a.default && a.default <= a.max),
      ))
  ) {
    e.push('محاور الخط غير صالحة');
  }
  if (font.unitsPerEm !== undefined && (!(typeof font.unitsPerEm === 'number' && Number.isFinite(font.unitsPerEm)) || font.unitsPerEm <= 0)) {
    e.push('وحدات الخط غير صالحة');
  }
  if (
    font.coverage !== undefined &&
    (!font.coverage ||
      typeof font.coverage !== 'object' ||
      typeof font.coverage.arabic !== 'boolean' ||
      typeof font.coverage.quran !== 'boolean' ||
      typeof font.coverage.latin !== 'boolean')
  ) {
    e.push('تغطية الخط غير صالحة');
  }
  if (typeof font.licence !== 'string' || !font.licence.trim()) e.push('ترخيص الخط مطلوب');
  if (font.sample !== undefined && (typeof font.sample !== 'string' || font.sample.length > 120)) e.push('نص العيّنة طويل');
  return e;
}

const registry = new Map<string, CalligraphyFont>();

/** Register (or replace) a font. Returns its problems; nothing is registered if there are any. */
export function registerFont(font: CalligraphyFont): string[] {
  const errors = validateFont(font);
  if (errors.length === 0) registry.set(font.id, font);
  return errors;
}

export function unregisterFont(id: string): boolean {
  return registry.delete(id);
}

export function getFont(id: string): CalligraphyFont | undefined {
  return registry.get(id);
}

export function listFonts(script?: CalligraphyScript): CalligraphyFont[] {
  const all = [...registry.values()];
  return script ? all.filter((f) => f.script === script) : all;
}

/** Arabic labels for the variation axes a font may expose. */
export const AXIS_LABELS: Record<string, string> = {
  wght: 'الوزن',
  wdth: 'العرض',
  opsz: 'الحجم البصري',
  ital: 'الميل',
  slnt: 'الميل',
  GRAD: 'التدرج',
};

export interface FontFamilyGroup {
  family: string;
  labelAr: string;
  script: CalligraphyScript;
  fonts: CalligraphyFont[];
}

/** Fonts by family, in registry order: one gallery row per family with its faces. */
export function groupFonts(fonts: CalligraphyFont[] = listFonts()): FontFamilyGroup[] {
  const groups = new Map<string, FontFamilyGroup>();
  for (const f of fonts) {
    const key = f.family.toLowerCase();
    const g = groups.get(key);
    if (g) g.fonts.push(f);
    else groups.set(key, { family: f.family, labelAr: f.labelAr, script: f.script, fonts: [f] });
  }
  return [...groups.values()];
}

/** The registered font with this family name (case-insensitive), if any. */
export function fontByFamily(family: string): CalligraphyFont | undefined {
  const want = family.trim().replace(/^["']|["']$/g, '').toLowerCase();
  return listFonts().find((f) => f.family.toLowerCase() === want);
}

/** The first family of a CSS `font-family` value (`"Aref Ruqaa", serif` → `Aref Ruqaa`). */
export function firstFamily(cssFontFamily: string): string {
  const first = cssFontFamily.split(',')[0] ?? '';
  return first.trim().replace(/^["']|["']$/g, '');
}

/** How lines set in this CSS font-family may be stretched. Unknown fonts: tatweel (the body-text default). */
export function stretchFor(cssFontFamily: string): StretchMode {
  return fontByFamily(firstFamily(cssFontFamily))?.stretch ?? 'tatweel';
}

/** Internal id under which a static font's bold file is loaded in the shaper. */
export const BOLD_FONT_SUFFIX = '\u0000bold';

/** The shaper font id a composition uses: the bold file for heavy weights in static fonts. */
export function shapeFontId(spec: { font: string; weight: number }): string {
  const font = getFont(spec.font);
  const variable = font?.axes?.some((axis) => axis.tag === 'wght');
  return !variable && spec.weight >= 600 && font?.boldFile ? `${spec.font}${BOLD_FONT_SUFFIX}` : spec.font;
}

/** The registry font and file behind a shaper id (regular or `${BOLD_FONT_SUFFIX}`). */
export function resolveFontFile(id: string): { font: CalligraphyFont; file: string } | null {
  const bold = id.endsWith(BOLD_FONT_SUFFIX);
  const base = bold ? id.slice(0, -BOLD_FONT_SUFFIX.length) : id;
  const font = getFont(base);
  if (!font) return null;
  if (bold) return font.boldFile ? { font, file: font.boldFile } : null;
  return { font, file: font.file };
}

/* ── workspace fonts (calligraphy.json) ── */

export interface CalligraphyFile {
  version: 1;
  fonts: CalligraphyFont[];
}

/** Workspace font id from its family: `ws-` + an ASCII slug + a short hash, stable per family. */
export function workspaceFontId(family: string): string {
  let h = 2166136261;
  for (const ch of family) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  const slug = family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
  return `ws-${slug ? slug + '-' : ''}${h.toString(36)}`;
}

/**
 * Parse calligraphy.json. Returns the valid workspace fonts and the problems
 * with the rest (a bad entry is skipped, never fatal).
 */
export function parseCalligraphyFile(json: string | null): { fonts: CalligraphyFont[]; problems: string[] } {
  if (json === null || !json.trim()) return { fonts: [], problems: [] };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (e) {
    return { fonts: [], problems: [`calligraphy.json ليس JSON صالحًا: ${e instanceof Error ? e.message : e}`] };
  }
  const file = data as Partial<CalligraphyFile> | null;
  if (file?.version !== undefined && file.version !== 1) {
    return { fonts: [], problems: [`نسخة calligraphy.json غير مدعومة: ${String(file.version)}`] };
  }
  const list = file?.fonts;
  if (!Array.isArray(list)) return { fonts: [], problems: ['calligraphy.json: لا توجد قائمة fonts'] };
  const fonts: CalligraphyFont[] = [];
  const problems: string[] = [];
  const ids = new Set<string>();
  const families = new Set<string>();
  const capped = list.slice(0, 64);
  if (list.length > capped.length) problems.push('أكثر من ٦٤ خطًا في calligraphy.json؛ الزائد تُجوهل');
  for (const raw of capped) {
    const font = { ...(raw as CalligraphyFont), workspace: true };
    const e = validateFont(font);
    if (!font.id?.startsWith?.('ws-')) e.push('معرّف خط مساحة العمل يبدأ بـ ws-');
    const family = typeof font.family === 'string' ? font.family.trim().toLowerCase() : '';
    if (font.id && ids.has(font.id)) e.push('معرّف خط مكرر');
    if (family && families.has(family)) e.push('عائلة خط مكررة');
    if (e.length) problems.push(`${font.labelAr || font.family || '?'}: ${e[0]}`);
    else {
      ids.add(font.id);
      families.add(family);
      fonts.push(font);
    }
  }
  return { fonts, problems };
}

export function serializeCalligraphyFile(fonts: CalligraphyFont[]): string {
  const file: CalligraphyFile = {
    version: 1,
    fonts: fonts.filter((f) => f.workspace).map(({ workspace: _w, ...f }) => f as CalligraphyFont),
  };
  return JSON.stringify(file, null, 2) + '\n';
}

/** Replace the registered workspace fonts with `fonts` (built-ins stay). */
export function applyWorkspaceFonts(fonts: CalligraphyFont[]): void {
  for (const f of listFonts()) if (f.workspace) registry.delete(f.id);
  for (const f of fonts) registerFont({ ...f, workspace: true });
}

for (const f of BUILTIN_FONTS) {
  const errors = registerFont(f);
  if (errors.length) throw new Error(`built-in calligraphy font ${f.id}: ${errors.join('; ')}`);
}
