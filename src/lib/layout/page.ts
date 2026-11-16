/**
 * Page model (Phase 8, F4): how a document is laid out on paper.
 *
 * One `PageLayout` drives every target: the Publisher's page view (CSS),
 * Typst (`#set page`), LaTeX (`geometry` + `fancyhdr`), so a layout chosen
 * once looks the same everywhere. Lengths are millimetres. "inner" is the
 * binding side: for an Arabic book bound on the right, the inner margin of a
 * right-hand (recto) page is its right margin.
 *
 * `regions` describe the classical layouts (matn / sharh / hashiya /
 * critical apparatus). They are part of the model now so presets can carry
 * them; the paginator that places text into them comes in Publisher (PB1+).
 */

export type PageNumberStyle = 'arabic-indic' | 'western' | 'abjad' | 'roman' | 'none';
export type BindingSide = 'right' | 'left';
export type ChapterStart = 'any' | 'odd';

export interface PageMargins {
  top: number;
  bottom: number;
  /** Binding side. */
  inner: number;
  /** Fore-edge side. */
  outer: number;
}

/** Header/footer text; `{title}`, `{chapter}`, `{page}` are replaced. */
export interface RunningText {
  start?: string;
  center?: string;
  end?: string;
}

export type RegionRole = 'main' | 'commentary' | 'margin' | 'apparatus' | 'notes';

/** A text area on the page, as fractions of the type area (0–1). */
export interface PageRegion {
  role: RegionRole;
  /** Paragraph style of the text that flows into this region (F3). */
  style?: string;
  /** For 'margin' regions: which side of the main text block. */
  side?: 'inner' | 'outer' | 'both' | 'around';
  /** Share of the type area's width (margin regions) or height (others). */
  share: number;
  /** A rule (line) separating this region from the main text. */
  rule?: boolean;
}

export interface PageLayout {
  /** Paper width × height in millimetres (portrait). */
  width: number;
  height: number;
  landscape?: boolean;
  margins: PageMargins;
  binding: BindingSide;
  /** Mirror margins on facing pages (books). */
  mirrored: boolean;
  columns: number;
  /** Gap between columns, mm. */
  columnGap: number;
  /** Base font size of the body text, pt. */
  fontSize: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
  header?: RunningText;
  footer?: RunningText;
  /** No header/footer on chapter-opening pages. */
  plainChapterOpenings: boolean;
  chapterStart: ChapterStart;
  /** Page numbers of front matter and of the body. */
  frontNumbering: PageNumberStyle;
  bodyNumbering: PageNumberStyle;
  /** Minimum lines of a paragraph kept at the bottom / top of a page. */
  orphans: number;
  widows: number;
  regions?: PageRegion[];
}

export const PAPER_SIZES: Record<string, { width: number; height: number; labelAr: string }> = {
  a4: { width: 210, height: 297, labelAr: 'A4' },
  a5: { width: 148, height: 210, labelAr: 'A5' },
  b5: { width: 176, height: 250, labelAr: 'B5' },
  letter: { width: 215.9, height: 279.4, labelAr: 'Letter' },
  'book-17x24': { width: 170, height: 240, labelAr: '١٧×٢٤ سم' },
  'book-14x21': { width: 140, height: 210, labelAr: '١٤×٢١ سم' },
};

export function defaultPageLayout(): PageLayout {
  return {
    width: 210,
    height: 297,
    margins: { top: 25, bottom: 25, inner: 25, outer: 25 },
    binding: 'right',
    mirrored: false,
    columns: 1,
    columnGap: 8,
    fontSize: 12,
    lineHeight: 1.5,
    footer: { center: '{page}' },
    plainChapterOpenings: true,
    chapterStart: 'any',
    frontNumbering: 'arabic-indic',
    bodyNumbering: 'arabic-indic',
    orphans: 2,
    widows: 2,
  };
}

/** Deep-merge overrides into a layout (margins, header, footer merge per key). */
export function mergePageLayout(base: PageLayout, over: Partial<PageLayout> = {}): PageLayout {
  return {
    ...base,
    ...over,
    margins: { ...base.margins, ...(over.margins ?? {}) },
    header: over.header === undefined ? base.header : { ...over.header },
    footer: over.footer === undefined ? base.footer : { ...over.footer },
    regions: over.regions ?? base.regions,
  };
}

const NUMBER_STYLES: readonly PageNumberStyle[] = ['arabic-indic', 'western', 'abjad', 'roman', 'none'];
const ROLES: readonly RegionRole[] = ['main', 'commentary', 'margin', 'apparatus', 'notes'];

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Problems with a layout (empty = valid). Messages are Arabic (shown in the UI). */
export function validatePageLayout(l: unknown): string[] {
  const e: string[] = [];
  const p = l as Partial<PageLayout> | null;
  if (!p || typeof p !== 'object') return ['تخطيط الصفحة ليس كائنًا'];
  if (!num(p.width, 50, 1000) || !num(p.height, 50, 1500)) e.push('مقاس الورق غير صالح (٥٠–١٠٠٠ مم)');
  const m = p.margins as Partial<PageMargins> | undefined;
  if (!m || !(['top', 'bottom', 'inner', 'outer'] as const).every((k) => num(m[k], 0, 200))) {
    e.push('الهوامش يجب أن تكون بين ٠ و٢٠٠ مم');
  } else if (num(p.width, 50, 1000) && num(p.height, 50, 1500)) {
    if (m.inner! + m.outer! >= p.width! * 0.8) e.push('الهامشان الداخلي والخارجي أعرض من الصفحة');
    if (m.top! + m.bottom! >= p.height! * 0.8) e.push('الهامشان العلوي والسفلي أطول من الصفحة');
  }
  if (p.binding !== 'right' && p.binding !== 'left') e.push('جهة التجليد يجب أن تكون يمين أو يسار');
  if (!num(p.columns, 1, 4) || !Number.isInteger(p.columns)) e.push('عدد الأعمدة بين ١ و٤');
  if (!num(p.columnGap, 0, 50)) e.push('المسافة بين الأعمدة غير صالحة');
  if (!num(p.fontSize, 6, 40)) e.push('حجم الخط بين ٦ و٤٠ نقطة');
  if (!num(p.lineHeight, 0.8, 4)) e.push('تباعد الأسطر بين ٠٫٨ و٤');
  if (!NUMBER_STYLES.includes(p.frontNumbering as PageNumberStyle) || !NUMBER_STYLES.includes(p.bodyNumbering as PageNumberStyle)) {
    e.push('نمط ترقيم الصفحات غير معروف');
  }
  if (p.chapterStart !== 'any' && p.chapterStart !== 'odd') e.push('بداية الفصل يجب أن تكون any أو odd');
  if (!num(p.orphans, 1, 10) || !num(p.widows, 1, 10)) e.push('الأسطر اليتيمة والأرملة بين ١ و١٠');
  for (const r of p.regions ?? []) {
    if (!ROLES.includes(r.role)) e.push(`نوع منطقة غير معروف: ${String(r.role)}`);
    if (!num(r.share, 0.05, 1)) e.push('حصة المنطقة بين ٠٫٠٥ و١');
  }
  return e;
}

/* ── page numbers ── */

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
/** Abjad (أبجد هوز) letters by value, the traditional front-matter numbering. */
const ABJAD: [number, string][] = [
  [1000, 'غ'], [900, 'ظ'], [800, 'ض'], [700, 'ذ'], [600, 'خ'], [500, 'ث'], [400, 'ت'], [300, 'ش'], [200, 'ر'], [100, 'ق'],
  [90, 'ص'], [80, 'ف'], [70, 'ع'], [60, 'س'], [50, 'ن'], [40, 'م'], [30, 'ل'], [20, 'ك'], [10, 'ي'],
  [9, 'ط'], [8, 'ح'], [7, 'ز'], [6, 'و'], [5, 'هـ'], [4, 'د'], [3, 'ج'], [2, 'ب'], [1, 'أ'],
];
const ROMAN: [number, string][] = [
  [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
];

function byTable(n: number, table: [number, string][]): string {
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}

/** A page number in the given style (abjad: أ، ب، ج … ي، يا، يب …). */
export function formatPageNumber(n: number, style: PageNumberStyle): string {
  if (style === 'none' || n < 1) return '';
  if (style === 'western') return String(n);
  if (style === 'arabic-indic') return String(n).replace(/\d/g, (d) => ARABIC_INDIC[+d]);
  if (style === 'roman') return byTable(n, ROMAN);
  const abjad = byTable(n, ABJAD);
  // أ and هـ stand alone (أ، هـ); inside a compound they are written ا and ه (يا، يه).
  return abjad === 'أ' || abjad === 'هـ' ? abjad : abjad.replace(/أ/g, 'ا').replace(/هـ/g, 'ه');
}

/* ── targets ── */

const mm = (v: number) => `${+v.toFixed(2)}mm`;

/** Page size accounting for orientation. */
export function paperSize(l: PageLayout): { width: number; height: number } {
  return l.landscape ? { width: l.height, height: l.width } : { width: l.width, height: l.height };
}

/** Physical left/right margins of a recto (odd) page. */
function rectoSides(l: PageLayout): { left: number; right: number } {
  return l.binding === 'right'
    ? { right: l.margins.inner, left: l.margins.outer }
    : { left: l.margins.inner, right: l.margins.outer };
}

/** CSS for print and for the Publisher's page sheet (custom properties on .page-sheet). */
export function pageLayoutToCss(l: PageLayout): string {
  const { width, height } = paperSize(l);
  const recto = rectoSides(l);
  const lines = [
    `@page { size: ${mm(width)} ${mm(height)}; margin: ${mm(l.margins.top)} ${mm(recto.right)} ${mm(l.margins.bottom)} ${mm(recto.left)}; }`,
  ];
  if (l.mirrored) {
    // :right pages are rectos in LTR books; for right-bound Arabic books the recto is the :left page.
    const verso = { left: recto.right, right: recto.left };
    const versoSel = l.binding === 'right' ? ':right' : ':left';
    lines.push(`@page ${versoSel} { margin-left: ${mm(verso.left)}; margin-right: ${mm(verso.right)}; }`);
  }
  lines.push(
    `.page-sheet { --page-width: ${mm(width)}; --page-height: ${mm(height)}; --margin-top: ${mm(l.margins.top)}; ` +
      `--margin-bottom: ${mm(l.margins.bottom)}; --margin-left: ${mm(recto.left)}; --margin-right: ${mm(recto.right)}; ` +
      `--columns: ${l.columns}; --column-gap: ${mm(l.columnGap)}; --font-size: ${l.fontSize}pt; --line-height: ${l.lineHeight}; ` +
      `orphans: ${l.orphans}; widows: ${l.widows}; }`,
  );
  return lines.join('\n');
}

const TYPST_NUMBERING: Record<PageNumberStyle, string | null> = {
  'arabic-indic': '"١"',
  western: '"1"',
  roman: '"i"',
  // Typst has no abjad counter; a function maps the number.
  abjad: null,
  none: 'none',
};

function typstRunning(t: RunningText | undefined): string | null {
  if (!t || (!t.start && !t.center && !t.end)) return null;
  const cell = (s?: string) =>
    s ? `[${s.replace(/\{page\}/g, '#context counter(page).display()').replace(/\{title\}/g, '#sw-title').replace(/\{chapter\}/g, '#sw-chapter')}]` : '[]';
  return `grid(columns: (1fr, auto, 1fr), align: (start, center, end), ${cell(t.start)}, ${cell(t.center)}, ${cell(t.end)})`;
}

/** Typst `#set page(…)` and `#set par(…)` for the layout. */
export function pageLayoutToTypst(l: PageLayout): string {
  const { width, height } = paperSize(l);
  const recto = rectoSides(l);
  const margin = l.mirrored
    ? `(top: ${mm(l.margins.top)}, bottom: ${mm(l.margins.bottom)}, inside: ${mm(l.margins.inner)}, outside: ${mm(l.margins.outer)})`
    : `(top: ${mm(l.margins.top)}, bottom: ${mm(l.margins.bottom)}, left: ${mm(recto.left)}, right: ${mm(recto.right)})`;
  const parts = [`width: ${mm(width)}`, `height: ${mm(height)}`, `margin: ${margin}`];
  if (l.mirrored) parts.push(`binding: ${l.binding}`);
  if (l.columns > 1) parts.push(`columns: ${l.columns}`);
  const numbering = TYPST_NUMBERING[l.bodyNumbering];
  if (numbering) parts.push(`numbering: ${numbering}`);
  const header = typstRunning(l.header);
  const footer = typstRunning(l.footer);
  if (header) parts.push(`header: ${header}`);
  if (footer) parts.push(`footer: ${footer}`);
  else if (numbering && numbering !== 'none') parts.push('number-align: center + bottom');
  const out = [`#set page(${parts.join(', ')})`];
  if (l.columns > 1) out.push(`#set columns(gutter: ${mm(l.columnGap)})`);
  out.push(`#set text(size: ${l.fontSize}pt)`);
  out.push(`#set par(leading: ${+((l.lineHeight - 1) * 1).toFixed(2)}em)`);
  return out.join('\n');
}

export interface LatexPageSetup {
  /** Options for \documentclass (paper is set through geometry). */
  classOptions: string[];
  packages: string[];
  preamble: string;
}

const LATEX_NUMBERING: Record<PageNumberStyle, string> = {
  'arabic-indic': 'arabic',
  western: 'arabic',
  roman: 'roman',
  abjad: 'abjad',
  none: 'gobble',
};

function latexRunning(t: RunningText | undefined, slot: 'head' | 'foot'): string[] {
  if (!t) return [];
  const sub = (s: string) => s.replace(/\{page\}/g, '\\thepage').replace(/\{title\}/g, '\\swtitle').replace(/\{chapter\}/g, '\\leftmark');
  const out: string[] = [];
  // In an RTL document fancyhdr's L/R are physical; "start" is the right side.
  if (t.start) out.push(`\\fancy${slot}[R]{${sub(t.start)}}`);
  if (t.center) out.push(`\\fancy${slot}[C]{${sub(t.center)}}`);
  if (t.end) out.push(`\\fancy${slot}[L]{${sub(t.end)}}`);
  return out;
}

/** LaTeX page setup: geometry, fancyhdr, line spacing and page numbering. */
export function pageLayoutToLatex(l: PageLayout): LatexPageSetup {
  const { width, height } = paperSize(l);
  const recto = rectoSides(l);
  const geometry = [
    `paperwidth=${mm(width)}`,
    `paperheight=${mm(height)}`,
    `top=${mm(l.margins.top)}`,
    `bottom=${mm(l.margins.bottom)}`,
  ];
  if (l.mirrored) geometry.push(`inner=${mm(l.margins.inner)}`, `outer=${mm(l.margins.outer)}`);
  else geometry.push(`left=${mm(recto.left)}`, `right=${mm(recto.right)}`);
  if (l.columns > 1) geometry.push(`columnsep=${mm(l.columnGap)}`);
  const classOptions = [`${Math.round(l.fontSize)}pt`];
  if (l.mirrored) classOptions.push('twoside');
  if (l.columns === 2) classOptions.push('twocolumn');
  const lines = [`\\geometry{${geometry.join(',')}}`, `\\linespread{${+(l.lineHeight / 1.2).toFixed(3)}}`];
  lines.push(`\\widowpenalty=${l.widows > 1 ? 10000 : 150}`, `\\clubpenalty=${l.orphans > 1 ? 10000 : 150}`);
  const head = latexRunning(l.header, 'head');
  const foot = latexRunning(l.footer, 'foot');
  const packages = ['geometry'];
  if (head.length || foot.length) {
    packages.push('fancyhdr');
    lines.push('\\pagestyle{fancy}', '\\fancyhf{}', '\\renewcommand{\\headrulewidth}{0pt}', ...head, ...foot);
    if (l.plainChapterOpenings) lines.push('\\fancypagestyle{plain}{\\fancyhf{}}');
  } else if (l.bodyNumbering === 'none') {
    lines.push('\\pagestyle{empty}');
  }
  if (l.bodyNumbering === 'abjad') {
    // polyglossia's Arabic module provides \abjad.
    lines.push('\\renewcommand{\\thepage}{\\abjad{\\value{page}}}');
  } else if (l.bodyNumbering !== 'none') {
    lines.push(`\\pagenumbering{${LATEX_NUMBERING[l.bodyNumbering]}}`);
  }
  return { classOptions, packages, preamble: lines.join('\n') };
}
