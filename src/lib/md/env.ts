/**
 * Per-render state for the markdown pipeline.
 *
 * Everything a render produces besides HTML (numbering, labels, citations,
 * warnings) lives in this object, which markdown-it threads through every
 * rule as `env`. Nothing is kept in module-level variables, so renders are
 * independent and can run concurrently.
 */
import type { BibEntry } from '../bibliography';

export type DigitStyle = 'auto' | 'eastern' | 'western';

/** Language used for generated labels ("Figure"/"الشكل" …). 'auto' guesses per element. */
export type LabelLang = 'auto' | 'ar' | 'en';

/** Add "الفصل الأول" / "Chapter 1" prefixes to headings. 'none' leaves them untouched. */
export type SectionNumbering = 'none' | 'ar' | 'en';

export interface RenderOptions {
  bibEntries?: BibEntry[];
  digitStyle?: DigitStyle;
  labelLang?: LabelLang;
  sectionNumbering?: SectionNumbering;
  /** Default direction for math. 'rtl' is experimental (MathML only, see docs/rtl-math-spike.md). */
  mathDir?: 'ltr' | 'rtl';
  /** Map a `[[wiki link]]` target name to a note id. Without it, wiki links stay literal text. */
  resolveWikiLink?: (name: string) => string | null | undefined;
}

export interface EquationInfo {
  id: string;
  number: number;
  label?: string;
  latex: string;
  /** 0-based source line of the opening `$$`. */
  line?: number;
}

export interface FigureInfo {
  id: string;
  number: number;
  src: string;
  caption: string;
  /** The name given in the image's options (`#label`). */
  label?: string;
}

export interface TableInfo {
  id: string;
  number: number;
  caption: string;
}

export interface BlockInfo {
  id: string;
  type: string;
  number: number;
  label?: string;
  lang?: 'ar' | 'en';
}

export interface RenderWarning {
  kind: 'math' | 'ref' | 'citation' | 'render';
  message: string;
  /** 0-based source line, when known. */
  line?: number;
  /** For math warnings: 'undefined-macro' | 'parse' | 'strict'. */
  code?: string;
  /** For 'undefined-macro': the macro name without backslash (feeds "add as custom symbol"). */
  macro?: string;
  /** For math warnings: the formula's TeX (lets the editor find inline formulas). */
  tex?: string;
  /** For math warnings: display (block) or inline formula. */
  display?: boolean;
}

export interface RenderEnv {
  options: Required<Pick<RenderOptions, 'digitStyle' | 'labelLang' | 'sectionNumbering'>> & RenderOptions;
  equations: EquationInfo[];
  figures: FigureInfo[];
  tables: TableInfo[];
  blocks: BlockInfo[];
  citations: { used: string[]; missing: string[] };
  warnings: RenderWarning[];
  /** Used by markdown-it-footnote. */
  footnotes?: any;
  /** Generated numbers use Arabic-Indic digits (set by the sw_doc_numbers rule). */
  arabicNumbers?: boolean;
  /** Language from the document front-matter, when present. */
  documentLang?: 'ar' | 'en';
  frontMatter?: Record<string, string>;
  [key: string]: unknown;
}

export function createEnv(options: RenderOptions = {}): RenderEnv {
  return {
    options: { digitStyle: 'auto', labelLang: 'auto', sectionNumbering: 'none', ...options },
    equations: [],
    figures: [],
    tables: [],
    blocks: [],
    citations: { used: [], missing: [] },
    warnings: [],
  };
}

export const ARABIC_RE = /[؀-ۿ]/;

export function hasArabic(text: string): boolean {
  return ARABIC_RE.test(text);
}

/** Pick 'ar' or 'en' for a generated label, honouring an explicit document language. */
export function labelLanguage(env: RenderEnv, sample: string): 'ar' | 'en' {
  const l = env.options.labelLang;
  if (l === 'ar' || l === 'en') return l;
  return hasArabic(sample) ? 'ar' : 'en';
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/**
 * Do generated numbers (equations, figures, tables, blocks, footnotes, list
 * markers) use Arabic-Indic digits? 'eastern'/'western' decide outright;
 * 'auto' follows the document's main language, decided once per render from
 * the source (math, code and link targets excluded): Arabic when its letters
 * are at least as many as the Latin ones.
 */
export function decideArabicNumbers(env: RenderEnv, src: string): boolean {
  const style = env.options.digitStyle;
  let value: boolean;
  if (style === 'eastern') value = true;
  else if (style === 'western') value = false;
  else if (env.options.labelLang === 'ar') value = true;
  else if (env.options.labelLang === 'en') value = false;
  else {
    const prose = src
      .replace(/^(```|~~~)[^]*?^\1/gm, ' ')
      .replace(/\$\$[^]*?\$\$|\$[^$\n]*\$|\\\[[^]*?\\\]|\\\([^]*?\\\)/g, ' ')
      .replace(/`[^`\n]*`|\]\([^)\n]*\)/g, ' ');
    const arabic = (prose.match(/[ء-يٱ-ۓ]/g) ?? []).length;
    const latin = (prose.match(/[A-Za-z]/g) ?? []).length;
    value = arabic > 0 && arabic >= latin;
  }
  env.arabicNumbers = value;
  return value;
}

/** A generated number in the document's digit style (see decideArabicNumbers). */
export function formatNumber(env: RenderEnv | undefined, n: number | string, labelLang?: 'ar' | 'en'): string {
  const s = String(n);
  // In 'auto' mode an English label ("Figure 2") keeps Western digits.
  if (labelLang === 'en' && env?.options.digitStyle === 'auto') return s;
  return env?.arabicNumbers ? s.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]) : s;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
