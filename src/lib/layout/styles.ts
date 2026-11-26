/**
 * Named styles (Phase 8, F3).
 *
 * Paragraph styles (متن، حاشية، آية …) and character styles (مصطلح، علم …)
 * are applied in Markdown with attribute syntax:
 *
 *   A paragraph. {.حاشية}          block style (markdown-it-attrs)
 *   a [term]{.مصطلح} in a sentence  character style (bracketed span)
 *
 * The class name is the style name. The same definitions become CSS (preview
 * and Publisher), Typst functions, LaTeX environments/commands and Word
 * custom styles (Pandoc `custom-style`), so a styled document looks alike in
 * every target.
 */

export type StyleKind = 'paragraph' | 'character';
export type TextAlign = 'start' | 'end' | 'center' | 'justify';

export interface TextStyle {
  /** Name = class used in Markdown. Letters (any script), digits, '-' and '_'. */
  name: string;
  kind: StyleKind;
  labelAr?: string;
  font?: string;
  /**
   * OpenType features switched on (calligraphy fonts' stylistic sets,
   * `jalt`, `swsh` …), allow-listed by STYLE_FEATURE_RE. Display only: the
   * text is never changed.
   */
  fontFeatures?: string[];
  /** Relative size (1 = body text). */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  /** Underlined text (the U button stores the "تسطير" character style). */
  underline?: boolean;
  /** Character styles only: raised (superscript) or lowered (subscript) text. */
  script?: 'super' | 'sub';
  /** #rrggbb */
  color?: string;
  /** Paragraph styles only: */
  align?: TextAlign;
  lineHeight?: number;
  /** em */
  indentStart?: number;
  indentEnd?: number;
  firstLineIndent?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  /** Draw a rule above / a frame. */
  ruleAbove?: boolean;
  frame?: boolean;
  /** Keep on the same page as the next paragraph (headings, captions above tables). */
  keepWithNext?: boolean;
}

/**
 * Alignment styles (Word's alignment buttons): added to a paragraph beside its
 * own style, so "centre this paragraph" stays a named style, never CSS.
 */
export const ALIGNMENT_STYLES: Record<TextAlign, string> = {
  start: 'محاذاة-يمين',
  center: 'توسيط',
  end: 'محاذاة-يسار',
  justify: 'ضبط',
};

/**
 * Line spacing, indent and text-size steps (the Home tab's buttons): named
 * styles too, added beside a paragraph's or a span's own style the way the
 * alignment styles are, so no button ever writes CSS into a note. One name
 * from each family at a time; the order is the step order.
 */
export const LINE_SPACING_STYLES = ['تباعد-مفرد', 'تباعد-ونصف', 'تباعد-مزدوج'] as const;
export const INDENT_STYLES = ['إزاحة-1', 'إزاحة-2', 'إزاحة-3', 'إزاحة-4'] as const;
/** Smaller → larger; "no size style" sits between the first and the second. */
export const SIZE_STYLES = ['حجم-صغير', 'حجم-كبير', 'حجم-أكبر'] as const;
/** Font colours (one at a time). */
export const COLOR_STYLES = ['لون-أحمر', 'لون-أزرق', 'لون-أخضر', 'لون-ذهبي', 'لون-رمادي'] as const;
/** Superscript / subscript (one at a time). */
export const SCRIPT_STYLES = { super: 'مرتفع', sub: 'منخفض' } as const;
/** Paragraph toggles: first-line indent, borders, space before / after. */
export const PARAGRAPH_TOGGLES = { firstLine: 'بادئة-أولى', border: 'حدود-فقرة', spaceBefore: 'مسافة-قبل', spaceAfter: 'مسافة-بعد' } as const;
/** Paragraph styles that sit beside a paragraph's own style (not offered as one). */
export const PARAGRAPH_MODIFIERS: string[] = [
  ...Object.values(ALIGNMENT_STYLES),
  ...LINE_SPACING_STYLES,
  ...INDENT_STYLES,
  ...Object.values(PARAGRAPH_TOGGLES),
];
/** Character styles the ribbon sets with its own buttons (not offered in the character-style box). */
export const CHARACTER_MODIFIERS: string[] = [...SIZE_STYLES, ...COLOR_STYLES, ...Object.values(SCRIPT_STYLES), 'تسطير'];

const NAME_RE =/^[\p{L}\p{N}_-]+$/u;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FONT_RE = /^[\p{L}\p{N} _-]{1,64}$/u;
/** Feature tags a style may switch on (the same list as $lib/calligraphy FEATURE_RE). */
export const STYLE_FEATURE_RE = /^(ss(0[1-9]|1[0-9]|20)|cv(0[1-9]|[1-9][0-9])|salt|swsh|calt|jalt|dlig|liga)$/;
const ALIGNS: readonly TextAlign[] = ['start', 'end', 'center', 'justify'];

const inRange = (v: unknown, min: number, max: number) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max);

/** Problems with a style definition (empty = valid). Arabic messages. */
export function validateStyle(s: unknown): string[] {
  const e: string[] = [];
  const st = s as Partial<TextStyle> | null;
  if (!st || typeof st !== 'object') return ['تعريف النمط ليس كائنًا'];
  if (typeof st.name !== 'string' || !NAME_RE.test(st.name)) e.push('اسم النمط: حروف وأرقام و - و _ فقط');
  if (st.kind !== 'paragraph' && st.kind !== 'character') e.push('نوع النمط: فقرة أو حرف');
  if (st.font !== undefined && (typeof st.font !== 'string' || !FONT_RE.test(st.font))) e.push('اسم الخط غير صالح');
  if (
    st.fontFeatures !== undefined &&
    (!Array.isArray(st.fontFeatures) || st.fontFeatures.length > 24 || st.fontFeatures.some((f) => typeof f !== 'string' || !STYLE_FEATURE_RE.test(f)))
  ) {
    e.push('خصائص الخط: ss01–ss20 وcv01–cv99 وsalt وswsh وcalt وjalt وdlig وliga فقط');
  }
  if (!inRange(st.size, 0.4, 4)) e.push('الحجم النسبي بين ٠٫٤ و٤');
  if (st.color !== undefined && !COLOR_RE.test(String(st.color))) e.push('اللون بصيغة #rrggbb');
  if (st.align !== undefined && !ALIGNS.includes(st.align)) e.push('المحاذاة غير معروفة');
  if (st.script !== undefined && st.script !== 'super' && st.script !== 'sub') e.push('الموضع: مرتفع أو منخفض');
  if (st.script !== undefined && st.kind !== 'character') e.push('الرفع والخفض لنمط الحرف فقط');
  if (!inRange(st.lineHeight, 0.8, 4)) e.push('تباعد الأسطر بين ٠٫٨ و٤');
  for (const k of ['indentStart', 'indentEnd', 'firstLineIndent', 'spaceBefore', 'spaceAfter'] as const) {
    if (!inRange(st[k], -10, 20)) e.push('المسافات بين -١٠ و٢٠ em');
  }
  if (st.kind === 'character') {
    for (const k of ['align', 'lineHeight', 'indentStart', 'indentEnd', 'firstLineIndent', 'spaceBefore', 'spaceAfter', 'ruleAbove', 'frame'] as const) {
      if (st[k] !== undefined) {
        e.push('خصائص الفقرة لا تنطبق على نمط الحرف');
        break;
      }
    }
  }
  return e;
}

/** Built-in styles every project starts with (presets may override). */
export const DEFAULT_STYLES: TextStyle[] = [
  { name: 'متن', kind: 'paragraph', labelAr: 'متن', size: 1.15, bold: true, align: 'center', lineHeight: 2.1, spaceAfter: 0.6 },
  { name: 'شرح', kind: 'paragraph', labelAr: 'شرح', align: 'justify', lineHeight: 1.9, firstLineIndent: 1.5 },
  { name: 'حاشية', kind: 'paragraph', labelAr: 'حاشية', size: 0.85, align: 'justify', lineHeight: 1.6, indentStart: 1, ruleAbove: true },
  { name: 'آية', kind: 'paragraph', labelAr: 'آية', size: 1.1, align: 'center', lineHeight: 2, color: '#1b5e20' },
  { name: 'شاهد-شعري', kind: 'paragraph', labelAr: 'شاهد شعري', italic: false, align: 'center', lineHeight: 1.8, spaceBefore: 0.4, spaceAfter: 0.4 },
  { name: 'اقتباس', kind: 'paragraph', labelAr: 'اقتباس', size: 0.95, indentStart: 2, indentEnd: 2, lineHeight: 1.7 },
  { name: 'تعريف', kind: 'paragraph', labelAr: 'تعريف', frame: true, indentStart: 0.5, indentEnd: 0.5, spaceBefore: 0.5, spaceAfter: 0.5 },
  { name: 'عنوان-فصل', kind: 'paragraph', labelAr: 'عنوان فصل', size: 1.8, bold: true, align: 'center', spaceBefore: 2, spaceAfter: 1.5 },
  { name: 'محاذاة-يمين', kind: 'paragraph', labelAr: 'محاذاة لليمين', align: 'start' },
  { name: 'توسيط', kind: 'paragraph', labelAr: 'توسيط', align: 'center' },
  { name: 'محاذاة-يسار', kind: 'paragraph', labelAr: 'محاذاة لليسار', align: 'end' },
  { name: 'ضبط', kind: 'paragraph', labelAr: 'ضبط', align: 'justify' },
  { name: 'تباعد-مفرد', kind: 'paragraph', labelAr: 'تباعد مفرد', lineHeight: 1.2 },
  { name: 'تباعد-ونصف', kind: 'paragraph', labelAr: 'تباعد ١٫٥', lineHeight: 1.6 },
  { name: 'تباعد-مزدوج', kind: 'paragraph', labelAr: 'تباعد مزدوج', lineHeight: 2.2 },
  { name: 'إزاحة-1', kind: 'paragraph', labelAr: 'إزاحة ١', indentStart: 2 },
  { name: 'إزاحة-2', kind: 'paragraph', labelAr: 'إزاحة ٢', indentStart: 4 },
  { name: 'إزاحة-3', kind: 'paragraph', labelAr: 'إزاحة ٣', indentStart: 6 },
  { name: 'إزاحة-4', kind: 'paragraph', labelAr: 'إزاحة ٤', indentStart: 8 },
  { name: 'بادئة-أولى', kind: 'paragraph', labelAr: 'بادئة السطر الأول', firstLineIndent: 1.5 },
  { name: 'حدود-فقرة', kind: 'paragraph', labelAr: 'حدود الفقرة', frame: true },
  { name: 'مسافة-قبل', kind: 'paragraph', labelAr: 'مسافة قبل الفقرة', spaceBefore: 1 },
  { name: 'مسافة-بعد', kind: 'paragraph', labelAr: 'مسافة بعد الفقرة', spaceAfter: 1 },
  // Calligraphic headings and spans (CL2); fonts from $lib/calligraphy (static/fonts/calligraphy/).
  { name: 'عنوان-رقعة', kind: 'paragraph', labelAr: 'عنوان بخط الرقعة', font: 'Aref Ruqaa', size: 1.8, bold: true, align: 'center', spaceBefore: 1.5, spaceAfter: 1, keepWithNext: true },
  { name: 'عنوان-كوفي', kind: 'paragraph', labelAr: 'عنوان بالخط الكوفي', font: 'Reem Kufi', size: 1.8, bold: true, align: 'center', spaceBefore: 1.5, spaceAfter: 1, keepWithNext: true },
  { name: 'عنوان-نستعليق', kind: 'paragraph', labelAr: 'عنوان بخط النستعليق', font: 'Noto Nastaliq Urdu', size: 1.6, align: 'center', lineHeight: 2.6, spaceBefore: 1.5, spaceAfter: 1, keepWithNext: true },
  { name: 'عنوان-زخرفي', kind: 'paragraph', labelAr: 'عنوان زخرفي', font: 'Rakkas', size: 2, align: 'center', spaceBefore: 1.5, spaceAfter: 1, keepWithNext: true },
  { name: 'رقعة', kind: 'character', labelAr: 'خط الرقعة', font: 'Aref Ruqaa' },
  { name: 'كوفي', kind: 'character', labelAr: 'الخط الكوفي', font: 'Reem Kufi' },
  { name: 'نستعليق', kind: 'character', labelAr: 'خط النستعليق', font: 'Noto Nastaliq Urdu' },
  { name: 'مصطلح', kind: 'character', labelAr: 'مصطلح', bold: true, color: '#0d47a1' },
  { name: 'علم', kind: 'character', labelAr: 'علم (اسم)', bold: true },
  { name: 'تشديد', kind: 'character', labelAr: 'تشديد', italic: true },
  { name: 'تسطير', kind: 'character', labelAr: 'تسطير', underline: true },
  { name: 'متن-ممزوج', kind: 'character', labelAr: 'متن ممزوج بالشرح', bold: true, color: '#b71c1c' },
  { name: 'حجم-صغير', kind: 'character', labelAr: 'حجم أصغر', size: 0.8 },
  { name: 'حجم-كبير', kind: 'character', labelAr: 'حجم أكبر', size: 1.25 },
  { name: 'حجم-أكبر', kind: 'character', labelAr: 'حجم كبير جدًا', size: 1.5 },
  { name: 'مرتفع', kind: 'character', labelAr: 'نص مرتفع', script: 'super' },
  { name: 'منخفض', kind: 'character', labelAr: 'نص منخفض', script: 'sub' },
  { name: 'لون-أحمر', kind: 'character', labelAr: 'أحمر', color: '#c62828' },
  { name: 'لون-أزرق', kind: 'character', labelAr: 'أزرق', color: '#1565c0' },
  { name: 'لون-أخضر', kind: 'character', labelAr: 'أخضر', color: '#2e7d32' },
  { name: 'لون-ذهبي', kind: 'character', labelAr: 'ذهبي', color: '#a67c00' },
  { name: 'لون-رمادي', kind: 'character', labelAr: 'رمادي', color: '#616161' },
];

/** Later definitions replace earlier ones with the same name. */
export function mergeStyles(...lists: (TextStyle[] | undefined)[]): TextStyle[] {
  const map = new Map<string, TextStyle>();
  for (const list of lists) for (const s of list ?? []) map.set(s.name, s);
  return [...map.values()];
}

/* ── targets ── */

/** CSS class selector for a style name (Arabic names are valid identifiers). */
export function styleClass(name: string): string {
  return '.' + name.replace(/[^\p{L}\p{N}_-]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `);
}

export function styleToCssDeclarations(s: TextStyle): string {
  const d: string[] = [];
  if (s.font) d.push(`font-family: '${s.font}', var(--font-serif, serif)`);
  if (s.fontFeatures?.length) d.push(`font-feature-settings: ${s.fontFeatures.map((f) => `"${f}" 1`).join(', ')}`);
  if (s.size !== undefined) d.push(`font-size: ${s.size}em`);
  if (s.bold !== undefined) d.push(`font-weight: ${s.bold ? 700 : 400}`);
  if (s.italic !== undefined) d.push(`font-style: ${s.italic ? 'italic' : 'normal'}`);
  if (s.underline) d.push('text-decoration: underline', 'text-underline-offset: 0.2em');
  if (s.color) d.push(`color: ${s.color}`);
  if (s.kind === 'character' && s.script) {
    d.push(`vertical-align: ${s.script}`, 'line-height: 0');
    if (s.size === undefined) d.push('font-size: 0.72em');
  }
  if (s.kind === 'paragraph') {
    if (s.align) d.push(`text-align: ${s.align}`);
    if (s.lineHeight !== undefined) d.push(`line-height: ${s.lineHeight}`);
    if (s.indentStart !== undefined) d.push(`margin-inline-start: ${s.indentStart}em`);
    if (s.indentEnd !== undefined) d.push(`margin-inline-end: ${s.indentEnd}em`);
    if (s.firstLineIndent !== undefined) d.push(`text-indent: ${s.firstLineIndent}em`);
    if (s.spaceBefore !== undefined) d.push(`margin-top: ${s.spaceBefore}em`);
    if (s.spaceAfter !== undefined) d.push(`margin-bottom: ${s.spaceAfter}em`);
    if (s.ruleAbove) d.push('border-top: 1px solid currentColor', 'padding-top: 0.4em');
    if (s.frame) d.push('border: 1px solid currentColor', 'padding: 0.4em 0.8em');
    if (s.keepWithNext) d.push('break-after: avoid-page');
  }
  return d.join('; ');
}

/** A stylesheet for all styles, scoped to `scope` (e.g. ".preview"). */
export function stylesToCss(styles: TextStyle[], scope = '.preview'): string {
  return styles
    .map((s) => {
      const decl = styleToCssDeclarations(s);
      return decl ? `${scope} ${styleClass(s.name)} { ${decl}; }` : '';
    })
    .filter(Boolean)
    .join('\n');
}

/** ASCII identifier for targets that need one (Typst, LaTeX). Stable per name. */
export function styleId(name: string): string {
  let h = 2166136261;
  for (const ch of name) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  const ascii = name.replace(/[^A-Za-z]/g, '');
  return `sw${ascii}${h.toString(36)}`.replace(/[0-9]/g, (d) => 'abcdefghij'[+d]);
}

const TYPST_ALIGN: Record<TextAlign, string> = { start: 'start', end: 'end', center: 'center', justify: 'start' };

/** Typst function `#let <id>(body) = …` for a style. */
export function styleToTypst(s: TextStyle): string {
  const text: string[] = [];
  if (s.font) text.push(`font: "${s.font}"`);
  if (s.fontFeatures?.length) text.push(`features: (${s.fontFeatures.map((f) => `"${f}"`).join(', ')},)`);
  if (s.size !== undefined) text.push(`size: ${s.size}em`);
  if (s.bold !== undefined) text.push(`weight: ${s.bold ? '"bold"' : '"regular"'}`);
  if (s.italic !== undefined) text.push(`style: ${s.italic ? '"italic"' : '"normal"'}`);
  if (s.color) text.push(`fill: rgb("${s.color}")`);
  const id = styleId(s.name);
  const setText = text.length ? `set text(${text.join(', ')}); ` : '';
  if (s.kind === 'character') {
    let inner = s.underline ? 'underline(body)' : 'body';
    if (s.script) inner = `${s.script}(${inner})`;
    return `#let ${id}(body) = { ${setText}${inner} }`;
  }
  const par: string[] = [];
  if (s.align === 'justify') par.push('justify: true');
  if (s.lineHeight !== undefined) par.push(`leading: ${+(Math.max(0.2, s.lineHeight - 1) * 0.9).toFixed(2)}em`);
  if (s.firstLineIndent !== undefined) par.push(`first-line-indent: ${s.firstLineIndent}em`);
  const setPar = par.length ? `set par(${par.join(', ')}); ` : '';
  const blockArgs: string[] = ['width: 100%'];
  if (s.spaceBefore !== undefined) blockArgs.push(`above: ${s.spaceBefore}em`);
  if (s.spaceAfter !== undefined) blockArgs.push(`below: ${s.spaceAfter}em`);
  if (s.frame) blockArgs.push('stroke: 0.5pt', 'inset: (x: 0.8em, y: 0.4em)');
  else if (s.ruleAbove) blockArgs.push('stroke: (top: 0.5pt)', 'inset: (top: 0.4em)');
  let body = 'body';
  if (s.indentStart !== undefined || s.indentEnd !== undefined) {
    // pad() only has physical sides: "start" is the right side in RTL text.
    const st = `${s.indentStart ?? 0}em`;
    const en = `${s.indentEnd ?? 0}em`;
    body = `context if text.dir == rtl { pad(right: ${st}, left: ${en}, body) } else { pad(left: ${st}, right: ${en}, body) }`;
  }
  if (s.align && s.align !== 'justify') body = `align(${TYPST_ALIGN[s.align]}, ${body})`;
  return `#let ${id}(body) = block(${blockArgs.join(', ')})[#{ ${setText}${setPar}${body} }]`;
}

const LATEX_ALIGN: Record<TextAlign, string> = {
  // RTL paragraphs (polyglossia/bidi): "start" is the right edge.
  start: '\\RaggedLeft',
  end: '\\RaggedRight',
  center: '\\centering',
  justify: '',
};

function latexFont(s: TextStyle): string {
  const f: string[] = [];
  // \fpeval is in the LaTeX kernel (2022+); \f@size is the current size in pt.
  if (s.size !== undefined) {
    const lead = +(s.size * (s.lineHeight ?? 1.5)).toFixed(3);
    f.push(`\\fontsize{\\fpeval{${s.size}*\\f@size}pt}{\\fpeval{${lead}*\\f@size}pt}\\selectfont`);
  }
  if (s.bold) f.push('\\bfseries');
  if (s.italic) f.push('\\itshape');
  if (s.color) f.push(`\\color[HTML]{${s.color.slice(1).toUpperCase()}}`);
  // RawFeature keys accumulate, one per feature; without a font, add them to the current one.
  const raw = (s.fontFeatures ?? []).map((t) => `RawFeature=+${t}`).join(',');
  if (s.font) f.push(raw ? `\\fontspec[${raw}]{${s.font}}` : `\\fontspec{${s.font}}`);
  else if (raw) f.push(`\\addfontfeatures{${raw}}`);
  return f.join('');
}

export interface LatexStyleSetup {
  packages: string[];
  /** \newenvironment / \newcommand definitions (inside \makeatletter … \makeatother). */
  definitions: string;
}

/**
 * LaTeX for the styles used: a paragraph style becomes an environment
 * `\begin{<id>} … \end{<id>}`, a character style a command `\<id>{…}`.
 */
export function stylesToLatex(styles: TextStyle[]): LatexStyleSetup {
  if (!styles.length) return { packages: [], definitions: '' };
  const packages = new Set<string>(['xcolor']);
  const defs: string[] = ['% ── Named styles (styles.json) ──', '\\makeatletter'];
  for (const s of styles) {
    const id = styleId(s.name);
    const font = latexFont(s);
    if (s.kind === 'character') {
      if (s.size !== undefined) packages.add('xfp');
      let inner = s.underline ? '\\underline{#1}' : '#1';
      if (s.script) inner = `\\text${s.script === 'super' ? 'superscript' : 'subscript'}{${inner}}`;
      defs.push(`\\DeclareRobustCommand{\\${id}}[1]{{${font}${inner}}}`);
      continue;
    }
    if (s.align === 'start' || s.align === 'end') packages.add('ragged2e');
    // \fpeval for relative sizes; in the kernel only since 2022 (Tectonic's bundle is older).
    if (s.size !== undefined) packages.add('xfp');
    const begin: string[] = ['\\par'];
    if (s.spaceBefore !== undefined) begin.push(`\\vspace{${s.spaceBefore}em}`);
    const list = `\\list{}{\\leftmargin=${s.indentEnd ?? 0}em\\rightmargin=${s.indentStart ?? 0}em\\topsep=0pt\\partopsep=0pt\\parsep=0pt\\listparindent=${s.firstLineIndent ?? 0}em\\itemindent=\\listparindent}\\item\\relax`;
    if (s.ruleAbove) begin.push('\\noindent\\rule{\\linewidth}{0.4pt}\\par');
    begin.push(list, font, s.align ? LATEX_ALIGN[s.align] : '');
    const end = `\\endlist${s.spaceAfter !== undefined ? `\\vspace{${s.spaceAfter}em}` : ''}`;
    if (s.frame) {
      packages.add('mdframed');
      defs.push(`\\newenvironment{${id}}{\\begin{mdframed}${begin.join('')}}{${end}\\end{mdframed}}`);
    } else {
      defs.push(`\\newenvironment{${id}}{${begin.join('')}}{${end}}`);
    }
  }
  defs.push('\\makeatother');
  return { packages: [...packages], definitions: defs.join('\n') };
}
