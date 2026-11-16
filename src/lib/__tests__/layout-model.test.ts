import { describe, it, expect } from 'vitest';
import {
  defaultPageLayout,
  mergePageLayout,
  validatePageLayout,
  formatPageNumber,
  pageLayoutToCss,
  pageLayoutToTypst,
  pageLayoutToLatex,
  validateStyle,
  DEFAULT_STYLES,
  stylesToCss,
  styleToTypst,
  stylesToLatex,
  styleId,
  listLayouts,
  getLayout,
  registerLayout,
  unregisterLayout,
  resolveLayout,
  layoutForTemplate,
  validatePreset,
} from '$lib/layout';

describe('page model (F4)', () => {
  it('the default layout is valid', () => {
    expect(validatePageLayout(defaultPageLayout())).toEqual([]);
  });

  it('rejects impossible layouts with Arabic messages', () => {
    const bad = mergePageLayout(defaultPageLayout(), { width: 100, margins: { top: 10, bottom: 10, inner: 50, outer: 50 }, columns: 7 });
    const e = validatePageLayout(bad);
    expect(e.length).toBeGreaterThanOrEqual(2);
    expect(e.join(' ')).toMatch(/الهامشان|الأعمدة/);
    expect(validatePageLayout(null)).toEqual(['تخطيط الصفحة ليس كائنًا']);
  });

  it('formats page numbers in every style', () => {
    expect(formatPageNumber(12, 'arabic-indic')).toBe('١٢');
    expect(formatPageNumber(12, 'western')).toBe('12');
    expect(formatPageNumber(14, 'roman')).toBe('xiv');
    expect([1, 2, 3, 4, 5, 10, 11, 12, 15, 19].map((n) => formatPageNumber(n, 'abjad'))).toEqual(['أ', 'ب', 'ج', 'د', 'هـ', 'ي', 'يا', 'يب', 'يه', 'يط']);
    expect(formatPageNumber(3, 'none')).toBe('');
  });

  it('CSS: right binding puts the inner margin on the right of a recto page', () => {
    const l = mergePageLayout(defaultPageLayout(), { margins: { top: 20, bottom: 20, inner: 30, outer: 15 }, binding: 'right' });
    expect(pageLayoutToCss(l)).toContain('@page { size: 210mm 297mm; margin: 20mm 30mm 20mm 15mm; }');
    expect(pageLayoutToCss({ ...l, mirrored: true })).toMatch(/@page :right \{ margin-left: 30mm; margin-right: 15mm; \}/);
  });

  it('Typst: page size, mirrored margins, numbering and running text', () => {
    const t = pageLayoutToTypst(resolveLayout({ preset: 'modern-book' }).page);
    expect(t).toContain('width: 170mm, height: 240mm');
    expect(t).toContain('inside: 22mm, outside: 16mm');
    expect(t).toContain('binding: right');
    expect(t).toContain('numbering: "١"');
    expect(t).toContain('#sw-title');
  });

  it('LaTeX: geometry, twoside, fancyhdr and abjad numbering', () => {
    const l = resolveLayout({ preset: 'thesis', page: { bodyNumbering: 'abjad' } }).page;
    const s = pageLayoutToLatex(l);
    expect(s.preamble).toContain('\\geometry{paperwidth=210mm,paperheight=297mm');
    expect(s.packages).toContain('fancyhdr');
    expect(s.preamble).toContain('\\renewcommand{\\thepage}{\\abjad{\\value{page}}}');
    expect(pageLayoutToLatex(resolveLayout({ preset: 'modern-book' }).page).classOptions).toContain('twoside');
  });
});

describe('named styles (F3)', () => {
  it('built-in styles are valid', () => {
    for (const s of DEFAULT_STYLES) expect(validateStyle(s), s.name).toEqual([]);
  });

  it('rejects bad names, colours and paragraph properties on character styles', () => {
    expect(validateStyle({ name: 'a b', kind: 'paragraph' }).length).toBe(1);
    expect(validateStyle({ name: 'x', kind: 'paragraph', color: 'red' }).length).toBe(1);
    expect(validateStyle({ name: 'x', kind: 'character', align: 'center' })).toEqual(['خصائص الفقرة لا تنطبق على نمط الحرف']);
  });

  it('CSS uses the Arabic style name as the class', () => {
    const css = stylesToCss(DEFAULT_STYLES);
    expect(css).toContain('.preview .حاشية {');
    expect(css).toContain('.preview .مصطلح { font-weight: 700; color: #0d47a1; }');
  });

  it('ids are ASCII, stable and distinct', () => {
    const ids = DEFAULT_STYLES.map((s) => styleId(s.name));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z]+$/);
    expect(styleId('حاشية')).toBe(styleId('حاشية'));
  });

  it('Typst functions and LaTeX environments/commands', () => {
    const hashiya = DEFAULT_STYLES.find((s) => s.name === 'حاشية')!;
    expect(styleToTypst(hashiya)).toMatch(/^#let sw[a-z]+\(body\) = block\(width: 100%/);
    const { packages, definitions } = stylesToLatex(DEFAULT_STYLES);
    expect(packages).toEqual(expect.arrayContaining(['xcolor', 'mdframed']));
    expect(definitions).toContain(`\\newenvironment{${styleId('حاشية')}}`);
    expect(definitions).toContain(`\\DeclareRobustCommand{\\${styleId('مصطلح')}}[1]`);
  });
});

describe('layout presets (F5)', () => {
  it('registers the eleven built-in presets, all valid', () => {
    const ids = listLayouts().map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(['thesis', 'journal-article', 'modern-book', 'lecture-notes', 'matn', 'sharh-mamzouj', 'sharh-separated', 'hashiya', 'tahqiq', 'tafsir', 'diwan', 'booklet-a5']),
    );
    for (const p of listLayouts()) expect(validatePreset(p), p.id).toEqual([]);
    expect(listLayouts('classical').length).toBe(6);
  });

  it('templates suggest a layout', () => {
    expect(layoutForTemplate('thesis')?.id).toBe('thesis');
    expect(layoutForTemplate('classical-book')?.id).toBe('sharh-mamzouj');
  });

  it('resolves preset → project overrides; front-matter wins over the project choice', () => {
    const r = resolveLayout({ preset: 'thesis', page: { fontSize: 14 } });
    expect(r.preset.id).toBe('thesis');
    expect(r.page.fontSize).toBe(14);
    expect(r.page.chapterStart).toBe('odd');
    expect(resolveLayout({ preset: 'thesis' }, 'hashiya').preset.id).toBe('hashiya');
    expect(resolveLayout({ preset: 'nope' }).preset.id).toBe('modern-book');
    expect(resolveLayout(null).styles.length).toBeGreaterThanOrEqual(DEFAULT_STYLES.length);
  });

  it('user presets go through validation', () => {
    expect(registerLayout({ id: 'Bad Id', nameAr: '', descriptionAr: '', category: 'other', page: {} }).length).toBeGreaterThan(0);
    expect(registerLayout({ id: 'my-layout', nameAr: 'تخطيطي', descriptionAr: '', category: 'other', page: { fontSize: 14 }, user: true })).toEqual([]);
    expect(getLayout('my-layout')?.user).toBe(true);
    unregisterLayout('my-layout');
  });
});
