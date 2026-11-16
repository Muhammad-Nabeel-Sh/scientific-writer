// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderDocument } from '$lib/markdown';
import { sanitizeHtml } from '$lib/sanitize';
import { filterInlineStyle } from '$lib/md/styles';
import { parseDocument } from '$lib/publishing/document';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { MarkdownExporter } from '$lib/publishing/markdown-exporter';
import { documentToPandocMarkdown } from '$lib/publishing/pandoc-markdown';
import { resolveLayout, styleId } from '$lib/layout';

const html = (src: string) => sanitizeHtml(renderDocument(src).html);

describe('style syntax in Markdown (F3)', () => {
  it('paragraph, heading and character styles', () => {
    const out = html('نص الحاشية هنا. {.حاشية}\n\n## باب الطهارة {.عنوان-فصل}\n\nهذا [مصطلح]{.مصطلح} مهم.');
    expect(out).toMatch(/<p (?=[^>]*class="حاشية")[^>]*>نص الحاشية هنا\.<\/p>/);
    expect(out).toMatch(/<h2[^>]*class="عنوان-فصل"[^>]*>باب الطهارة<\/h2>/);
    expect(out).toContain('<span class="مصطلح">مصطلح</span>');
  });

  it('direct formatting is filtered to safe typographic CSS', () => {
    const out = html('[أحمر]{style="color: #b71c1c; position: fixed; background: url(x)"}');
    expect(out).toContain('<span style="color: #b71c1c">أحمر</span>');
    expect(filterInlineStyle('font-size: 1.2em; behavior: x; color: expression(alert(1))')).toBe('font-size: 1.2em');
  });

  it('never eats Quran quotations in braces or interlinear glosses', () => {
    expect(html('قال الله تعالى: {إن الصلاة كانت على المؤمنين كتابا موقوتا}')).toContain('{إن الصلاة كانت على المؤمنين كتابا موقوتا}');
    expect(html('الرحمن{%الرحيم%}')).toContain('interlinear-gloss');
    expect(html('[نص]{ليس سمة}')).toContain('[نص]{ليس سمة}');
  });

  it('other attributes (onclick, id, href) are ignored', () => {
    const div = document.createElement('div');
    div.innerHTML = html('[x]{onclick="alert(1)"} و [y]{.ok id=z}');
    expect(div.querySelector('[onclick], #z')).toBeNull();
    // not an attribute block at all: both stay literal text
    expect(div.textContent).toContain('[x]{onclick=');
    expect(div.textContent).toContain('[y]{.ok id=z}');
  });

  it('a tight list item carries its paragraph style', () => {
    expect(html('- بند أول {.مصطلح}\n- بند ثان')).toMatch(/<li[^>]*class="مصطلح"/);
  });
});

describe('styles in every export (F3)', () => {
  const src = '# عنوان\n\nنص الحاشية. {.حاشية}\n\nفيه [مصطلح]{.مصطلح} و[أحمر]{style="color: #b71c1c"}.';
  const model = () => {
    const m = parseDocument(src);
    const { page, styles } = resolveLayout({ preset: 'modern-book' });
    m.meta.layout = page;
    m.meta.styles = styles;
    return m;
  };

  it('LaTeX: environment, command, colour and the page layout', () => {
    const tex = new LatexExporter().export(model()).content as string;
    expect(tex).toContain(`\\begin{${styleId('حاشية')}}`);
    expect(tex).toContain(`\\${styleId('مصطلح')}{`);
    expect(tex).toContain('\\textcolor[HTML]{B71C1C}{');
    expect(tex).toContain('\\geometry{paperwidth=170mm,paperheight=240mm');
    expect(tex).toContain('\\documentclass[12pt,twoside]{article}');
    expect(tex).not.toContain('a4paper');
    // only used styles are defined
    expect(tex).not.toContain(styleId('آية'));
  });

  it('LaTeX without a layout keeps the previous A4 preamble', () => {
    const tex = new LatexExporter().export(parseDocument('نص')).content as string;
    expect(tex).toContain('\\documentclass[12pt,a4paper]{article}');
    expect(tex).toContain('\\geometry{right=2.5cm,left=2.5cm,top=2.5cm,bottom=2.5cm}');
  });

  it('Typst: style functions, page setup and running-head helpers', () => {
    const typ = new TypstExporter().export(model()).content as string;
    expect(typ).toContain(`#let ${styleId('حاشية')}(body)`);
    expect(typ).toContain(`#${styleId('مصطلح')}[`);
    expect(typ).toContain('#text(fill: rgb("#b71c1c"))[');
    expect(typ).toContain('#set page(width: 170mm, height: 240mm');
    expect(typ).toContain('#let sw-chapter = context');
    expect(typ).not.toContain('paper: "a4"');
  });

  it('Word (Pandoc): custom styles', () => {
    const md = documentToPandocMarkdown(model());
    expect(md).toContain('::: {custom-style="حاشية"}');
    expect(md).toContain('[مصطلح]{custom-style="مصطلح"}');
  });

  it('Markdown export round-trips the attribute syntax', () => {
    const out = new MarkdownExporter().export(model()).content as string;
    expect(out).toContain('نص الحاشية. {.حاشية}');
    expect(out).toContain('[مصطلح]{.مصطلح}');
    const again = parseDocument(out);
    expect(JSON.stringify(again.blocks)).toContain('"styles":["حاشية"]');
  });
});

describe('document title vs first chapter', () => {
  it('a front-matter title does not swallow the first H1', () => {
    const tex = new LatexExporter().export(parseDocument('---\ntitle: كتاب\n---\n\n# الفصل الأول\n\nنص')).content as string;
    expect(tex).toContain('الفصل الأول');
  });
  it('an H1 that is the title is printed once, as the title', () => {
    const tex = new LatexExporter().export(parseDocument('# كتاب\n\nنص')).content as string;
    expect(tex.match(/كتاب/g)?.length).toBe(1);
  });
});
