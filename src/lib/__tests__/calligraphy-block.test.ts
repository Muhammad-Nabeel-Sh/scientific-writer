// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument } from '$lib/markdown';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { parseDocumentFile, serializeDocument } from '$lib/document/format';
import { parseDocument } from '$lib/publishing/document';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { MarkdownExporter } from '$lib/publishing/markdown-exporter';
import { documentToPandocMarkdown } from '$lib/publishing/pandoc-markdown';
import { parseCalligraphy, serializeCalligraphy, calligraphyMarkdown, DEFAULT_SPEC } from '$lib/calligraphy/spec';
import { sanitizeHtml } from '$lib/sanitize';

const FENCE = '```calligraphy\nfont: kufi\nlayout: stack\nsize: 80\ncolor: gold\nframe: sarlawh\nfeatures: ss01 jalt\n---\nبسم الله الرحمن الرحيم\n```';
const NOTE = `# عنوان\n\nفقرة قبل اللوحة.\n\n${FENCE}\n\nفقرة بعدها.\n`;

describe('calligraphy spec (CL3)', () => {
  it('parses settings and text', () => {
    const { spec, problems } = parseCalligraphy('font: kufi\nlayout: arc\nsize: 50%\ncolor: #112233\nangle: -15\nadjust: 0 0.5 -1 1.2; 2 0 0\nsource: quran الفاتحة:1\n---\nبسم الله');
    expect(problems).toEqual([]);
    expect(spec).toMatchObject({ font: 'kufi', layout: 'arc', size: 50, color: '#112233', angle: -15, source: 'quran الفاتحة:1', text: 'بسم الله' });
    expect(spec.adjust).toEqual([{ word: 0, dx: 0.5, dy: -1, scale: 1.2 }, { word: 2, dx: 0, dy: 0, scale: 1 }]);
  });

  it('reports bad settings and keeps the defaults', () => {
    const { spec, problems } = parseCalligraphy('font: Bad Font\nlayout: spiral\nsize: 500\ncolor: red\nfeatures: kern ss01\nwhat: ever\nadjust: x 1 1\n---\nنص');
    expect(problems.length).toBe(7);
    expect(spec).toMatchObject({ font: DEFAULT_SPEC.font, layout: 'line', size: DEFAULT_SPEC.size, color: 'text', features: ['ss01'], adjust: [] });
  });

  it('a block without settings is all text; an empty one is reported', () => {
    expect(parseCalligraphy('بسم الله').spec.text).toBe('بسم الله');
    expect(parseCalligraphy('font: kufi\n---\n').problems).toHaveLength(1);
    expect(parseCalligraphy('frame: divider-star\n---\n').problems).toEqual([]);
  });

  it('serializes canonically and parses back the same', () => {
    const { spec } = parseCalligraphy(FENCE.split('\n').slice(1, -1).join('\n'));
    const again = parseCalligraphy(serializeCalligraphy(spec));
    expect(again.problems).toEqual([]);
    expect(again.spec).toEqual(spec);
    expect(serializeCalligraphy({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'نص' })).toBe(`font: ${DEFAULT_SPEC.font}\n---\nنص`);
    expect(calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'نص' })).toMatch(/^```calligraphy\n[\s\S]*\n```$/);
  });
});

describe('calligraphy block in the editor and the file (CL3)', () => {
  it('becomes a calligraphy node and round-trips byte for byte, untouched and re-serialised', () => {
    const { doc, sources } = markdownToDoc(NOTE);
    const node = doc.child(2);
    expect(node.type.name).toBe('calligraphy');
    expect(node.attrs.content).toBe(FENCE.split('\n').slice(1, -1).join('\n'));
    expect(docToMarkdown(doc, sources)).toBe(NOTE);
    // without the kept sources (an edited block): the same fence
    expect(docToMarkdown(doc)).toBe(NOTE);
  });

  it('uses a longer fence when the content holds backticks', () => {
    const md = '````calligraphy\nfont: kufi\n---\nنص ``` غريب\n````\n';
    const { doc } = markdownToDoc(md);
    expect(doc.child(0).type.name).toBe('calligraphy');
    expect(docToMarkdown(doc)).toBe(md);
  });

  it('survives the native document file', () => {
    const doc = importMarkdown(NOTE);
    const loaded = parseDocumentFile(serializeDocument(doc));
    expect(loaded.repaired).toEqual([]);
    expect(exportMarkdown(loaded.doc)).toContain(FENCE);
  });
});

describe('calligraphy block rendering and exports (CL3, CL7)', () => {
  it('renders a figure (text in its font until the engine has loaded), never code', () => {
    const html = renderDocument(NOTE).html;
    expect(html).toContain('class="calligraphy-block calligraphy-stack"');
    expect(html).toContain('data-font="kufi"');
    expect(html).not.toContain('language-calligraphy');
    const clean = sanitizeHtml(html);
    expect(clean).toContain('calligraphy-text');
    expect(clean).toContain("font-family: 'Reem Kufi'");
    expect(clean).toContain('بسم الله<br>الرحمن الرحيم');
  });

  it('dividers draw without the engine', () => {
    const html = renderDocument('```calligraphy\nframe: divider-star\n---\n```\n').html;
    expect(sanitizeHtml(html)).toContain('<svg');
  });

  it('exports: canonical Markdown keeps the fence; Typst, LaTeX and Pandoc set the text in the font', () => {
    const model = parseDocument(NOTE);
    const block = model.blocks.find((b) => b.type === 'calligraphy');
    expect(block).toMatchObject({ type: 'calligraphy', family: 'Reem Kufi' });

    expect(new MarkdownExporter().export(model).content).toContain(FENCE);

    const typ = new TypstExporter().export(model).content as string;
    expect(typ).toContain('#align(center, text(font: "Reem Kufi", size: 2.2em, fill: rgb("#a67c00"))[بسم الله \\\nالرحمن الرحيم])');

    const tex = new LatexExporter().export(model).content as string;
    expect(tex).toContain(String.raw`\fontspec[RawFeature=+ss01,RawFeature=+jalt]{Reem Kufi}\color[HTML]{A67C00}\Huge بسم الله \\`);
    expect(tex).toContain(String.raw`\usepackage{xcolor}`);

    expect(documentToPandocMarkdown(model)).toContain('::: {custom-style="Calligraphy"}');
  });

  it('a drawn block goes into Typst and Word as its SVG', () => {
    const model = parseDocument(NOTE);
    const block = model.blocks.find((b) => b.type === 'calligraphy')!;
    if (block.type !== 'calligraphy') throw new Error();
    block.svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L1 1Z"/></svg>';
    const typ = new TypstExporter().export(model).content as string;
    expect(typ).toContain('image(bytes("<svg xmlns=\\"http://www.w3.org/2000/svg\\"');
    expect(typ).toContain('format: "svg", width: 80%');
    expect(documentToPandocMarkdown(model)).toMatch(/!\[بسم الله الرحمن الرحيم\]\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\)\{width=80%\}/);
  });
});
