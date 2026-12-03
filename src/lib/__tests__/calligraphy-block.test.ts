// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { renderDocument, analyzeMarkdown } from '$lib/markdown';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { parseDocumentFile, serializeDocument } from '$lib/document/format';
import { parseDocument } from '$lib/publishing/document';
import { TypstExporter } from '$lib/publishing/typst-exporter';
import { LatexExporter } from '$lib/publishing/latex-exporter';
import { MarkdownExporter } from '$lib/publishing/markdown-exporter';
import { documentToPandocMarkdown } from '$lib/publishing/pandoc-markdown';
import { refTargets } from '$lib/wysiwyg/references';
import { parseCalligraphy, serializeCalligraphy, calligraphyMarkdown, DEFAULT_SPEC, CUSTOM_FRAME, isPathData } from '$lib/calligraphy/spec';
import { calligraphyFences } from '$lib/calligraphy/export';
import { sanitizeHtml } from '$lib/sanitize';

const FENCE = '```calligraphy\nfont: kufi\nlayout: stack\nsize: 80\ncolor: gold\nframe: sarlawh\nfeatures: ss01 jalt\n---\nبسم الله الرحمن الرحيم\n```';
const NOTE = `# عنوان\n\nفقرة قبل اللوحة.\n\n${FENCE}\n\nفقرة بعدها.\n`;

describe('calligraphy spec (CL3)', () => {
  it('parses settings and text', () => {
    const { spec, problems } = parseCalligraphy('font: kufi\nlayout: arc\nsize: 50%\ncolor: #112233\nangle: -15\nadjust: 0 0.5 -1 1.2; 1 0 0\nsource: quran الفاتحة:1\n---\nبسم الله');
    expect(problems).toEqual([]);
    expect(spec).toMatchObject({ font: 'kufi', layout: 'arc', size: 50, color: '#112233', angle: -15, source: 'quran الفاتحة:1', text: 'بسم الله' });
    expect(spec.adjust).toEqual([{ word: 0, dx: 0.5, dy: -1, scale: 1.2 }, { word: 1, dx: 0, dy: 0, scale: 1 }]);
  });

  it('reports bad settings and keeps the defaults', () => {
    const { spec, problems } = parseCalligraphy('font: Bad Font\nlayout: bogus\nsize: 500\ncolor: red\nfeatures: kern ss01\nwhat: ever\nadjust: x 1 1\n---\nنص');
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
    expect(serializeCalligraphy({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'نص' })).toBe(`font: ${DEFAULT_SPEC.font}\nversion: 5\n---\nنص`);
    expect(calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'نص' })).toMatch(/^```calligraphy\n[\s\S]*\n```$/);
  });

  it('does not treat a rule inside the text as the settings separator', () => {
    const { spec, problems } = parseCalligraphy('بسم الله\n---\nالرحمن الرحيم');
    expect(problems).toEqual([]);
    expect(spec.text).toBe('بسم الله\n---\nالرحمن الرحيم');
    expect(spec.layout).toBe('line');
  });

  it('rejects prototype keys as colours', () => {
    for (const colour of ['toString', 'constructor', '__proto__']) {
      const { spec, problems } = parseCalligraphy(`color: ${colour}\n---\nنص`);
      expect(spec.color, colour).toBe('text');
      expect(problems, colour).toHaveLength(1);
    }
  });

  it('drops adjustments that point past the text', () => {
    const { spec, problems } = parseCalligraphy('adjust: 5 1 0\n---\nبسم الله');
    expect(spec.adjust).toEqual([]);
    expect(problems).toHaveLength(1);
  });

  it('grows the fence when the text contains backticks', () => {
    const md = calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'نص ``` داخل' });
    expect(md.startsWith('````calligraphy')).toBe(true);
    expect(md.endsWith('````')).toBe(true);
    expect(parseCalligraphy(md.split('\n').slice(1, -1).join('\n')).spec.text).toBe('نص ``` داخل');
  });

  it('keeps direction, language and weight in the fence', () => {
    const md = calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], dir: 'ltr', lang: 'en', weight: 700, text: 'Hello' });
    const { spec, problems } = parseCalligraphy(md.split('\n').slice(1, -1).join('\n'));
    expect(problems).toEqual([]);
    expect(spec.dir).toBe('ltr');
    expect(spec.lang).toBe('en');
    expect(spec.weight).toBe(700);
  });

  it('round-trips custom paths, letter adjustments and illumination settings', () => {
    const letters = [{ word: 0, letter: 1, dx: 0.5, dy: -0.25, scale: 1.2, rotate: 15 }];
    const md = calligraphyMarkdown({
      ...DEFAULT_SPEC,
      features: [],
      adjust: [],
      letters,
      layout: 'path',
      path: 'M-5 0 Q0 -4 5 0',
      frame: CUSTOM_FRAME,
      framePath: 'M0 0L100 0L100 100L0 100Z',
      frameColor: 'gold',
      frameWidth: 4,
      framePadding: 0.5,
      background: '#fff8e1',
      text: 'نص',
    });
    const { spec, problems } = parseCalligraphy(md.split('\n').slice(1, -1).join('\n'));
    expect(problems).toEqual([]);
    expect(spec.letters).toEqual(letters);
    expect(spec.layout).toBe('path');
    expect(spec.path).toBe('M-5 0 Q0 -4 5 0');
    expect(spec.frame).toBe(CUSTOM_FRAME);
    expect(spec.framePath).toBe('M0 0L100 0L100 100L0 100Z');
    expect(spec).toMatchObject({ frameColor: 'gold', frameWidth: 4, framePadding: 0.5, background: '#fff8e1' });
    expect(serializeCalligraphy(spec)).toBe(md.split('\n').slice(1, -1).join('\n'));
  });

  it('validates path data and reports bad paths and letter references', () => {
    for (const good of ['M0 0L1 1', 'M-5 0Q0 -4 5 0Z', 'M0 0C1 2 3 4 5 6']) expect(isPathData(good), good).toBe(true);
    for (const bad of ['', 'L0 0', 'M0 0 A1 1 0 0 1 2 2', 'M0 0 X1 1', 'M0 0L']) expect(isPathData(bad), bad).toBe(false);
    const { spec, problems } = parseCalligraphy(`layout: path\npath: L9 9\nletters: 4.0 1 0\nmarks: 9.1 0 0\n---\nنص`);
    expect(spec.path).toBe('');
    expect(spec.letters).toEqual([]);
    expect(spec.marks).toEqual([]);
    expect(problems).toHaveLength(3);
  });

  it('accepts a textless custom frame but still needs text for a plain block', () => {
    expect(parseCalligraphy(`frame: ${CUSTOM_FRAME}\nframePath: M0 0L100 0L100 100Z\n---\n`).problems).toEqual([]);
    expect(parseCalligraphy('ornaments: star-eight 0 0 1 0 ink 1 front\n---\n').problems).toEqual([]);
    expect(parseCalligraphy('---\n').problems).toHaveLength(1);
  });

  it('round-trips variation axes and advanced ink settings', () => {
    const spec = {
      ...DEFAULT_SPEC,
      features: [],
      adjust: [],
      letters: [],
      text: 'نص',
      caption: 'تسمية اللوحة',
      label: 'basmala',
      alt: 'وصف صوتي',
      variations: { wdth: 92, opsz: 14 },
      color2: 'gold',
      palette: ['accent', 'green'],
      outlineColor: '#112233',
      outlineWidth: 3.5,
      shadowColor: 'green',
      draw: [{ color: 'accent', d: 'M0 0L10 0L10 2L0 2Z' }],
      marks: [{ word: 0, letter: 2, dx: 0.1, dy: -0.2, scale: 1.1, rotate: 5 }],
      ornaments: [
        { id: 'star-eight', x: 3, y: -1, scale: 0.8, rotate: 15, color: 'gold', opacity: 0.7, layer: 'behind' as const },
        { id: 'divider-star', x: 0, y: 4, scale: 0.5, rotate: 0, color: '', opacity: 1, layer: 'front' as const },
      ],
    };
    const body = serializeCalligraphy(spec);
    const parsed = parseCalligraphy(body);
    expect(parsed.problems).toEqual([]);
    expect(parsed.spec).toMatchObject({
      version: 5,
      caption: 'تسمية اللوحة',
      label: 'basmala',
      alt: 'وصف صوتي',
      variations: { wdth: 92, opsz: 14 },
      color2: 'gold',
      palette: ['accent', 'green'],
      draw: [{ color: 'accent', d: 'M0 0L10 0L10 2L0 2Z' }],
      marks: [{ word: 0, letter: 2, dx: 0.1, dy: -0.2, scale: 1.1, rotate: 5 }],
      ornaments: [
        { id: 'star-eight', x: 3, y: -1, scale: 0.8, rotate: 15, color: 'gold', opacity: 0.7, layer: 'behind' as const },
        { id: 'divider-star', x: 0, y: 4, scale: 0.5, rotate: 0, color: '', opacity: 1, layer: 'front' as const },
      ],
      outlineColor: '#112233',
      outlineWidth: 3.5,
      shadowColor: 'green',
    });
    expect(serializeCalligraphy(parsed.spec)).toBe(body);
    expect(parseCalligraphy('variations: wght=700 wdth=99\n---\nنص').problems).toHaveLength(1);
    expect(parseCalligraphy('outlineWidth: 20\n---\nنص').problems).toHaveLength(1);
    expect(parseCalligraphy('variations: toolong=1\n---\nنص').problems).toHaveLength(1);
  });

  it('keeps unknown future settings verbatim and reports a newer version', () => {
    const { spec, problems } = parseCalligraphy('version: 9\nfont: kufi\nfutureSetting: keep me\n---\nنص');
    expect(problems.some((p) => p.includes('أحدث'))).toBe(true);
    expect(problems.some((p) => p.includes('futureSetting'))).toBe(true);
    expect(spec.extra).toEqual(['futureSetting: keep me']);
    const out = serializeCalligraphy(spec);
    expect(out).toContain('version: 9');
    expect(out).toContain('futureSetting: keep me');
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

  it('captions and labels number a calligraphy block as a figure', () => {
    const md = '```calligraphy\nfont: kufi\ncaption: بسملة مذهبة\nlabel: basmala\n---\nبسم الله\n```\n';
    const result = renderDocument(md);
    expect(result.figures).toHaveLength(1);
    expect(result.figures[0]).toMatchObject({ id: 'basmala', number: 1, caption: 'بسملة مذهبة', label: 'basmala' });
    expect(result.html).toContain('id="basmala"');
    expect(result.html).toContain('class="calligraphy-caption"');
    expect(result.html).toContain('بسملة مذهبة');
    expect(analyzeMarkdown(md).figures[0].id).toBe('basmala');
    expect(refTargets(md).some((t) => t.markdown === '[ref:fig:basmala]')).toBe(true);
    // an unlabelled composition still gets an id when it has a caption
    const plain = renderDocument('```calligraphy\nfont: kufi\ncaption: تسمية\n---\nنص\n```\n');
    expect(plain.figures[0].id).toMatch(/^fig-calligraphy-/);
  });

  it('exports: canonical Markdown keeps the fence; Typst, LaTeX and Pandoc set the text in the font', () => {
    const model = parseDocument(NOTE);
    const block = model.blocks.find((b) => b.type === 'calligraphy');
    expect(block).toMatchObject({ type: 'calligraphy', family: 'Reem Kufi' });

    expect(new MarkdownExporter().export(model).content).toContain(FENCE);

    const typ = new TypstExporter().export(model).content as string;
    expect(typ).toContain('#align(center, box(width: 80%)[#text(font: "Reem Kufi", size: 2.2em, fill: rgb("#a67c00"))[بسم الله \\\nالرحمن الرحيم]])');

    const tex = new LatexExporter().export(model).content as string;
    expect(tex).toContain(String.raw`\IfFontExistsTF{Reem Kufi}{\fontspec[RawFeature=+ss01,RawFeature=+jalt]{Reem Kufi}}{}`);
    expect(tex).toContain(String.raw`\fontsize{28.4pt}{32.0pt}\selectfont`);
    expect(tex).toContain(String.raw`\usepackage{xcolor}`);
    expect(tex).not.toContain(String.raw`\usepackage{tikz}`);

    expect(documentToPandocMarkdown(model)).toContain('::: {custom-style="Calligraphy"}');
  });

  it('keeps direction and width in the text fallback', () => {
    const html = renderDocument('```calligraphy\nfont: nope\ndir: ltr\nsize: 50\n---\nHello\n```\n').html;
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('font-size: 1.10em');
  });

  it('exports captions and labels to Typst, LaTeX and Pandoc', () => {
    const md = '```calligraphy\nfont: kufi\ncaption: بسملة مذهبة\nlabel: basmala\n---\nبسم الله\n```\n';
    const model = parseDocument(md);
    const typ = new TypstExporter().export(model).content as string;
    expect(typ).toContain('#figure(');
    expect(typ).toContain('caption: [بسملة مذهبة]');
    expect(typ).toContain('<fig:basmala>');
    const tex = new LatexExporter().export(model).content as string;
    expect(tex).toContain('\\begin{figure}');
    expect(tex).toContain('\\caption{بسملة مذهبة}');
    expect(tex).toContain('\\label{fig:basmala}');
    const block = model.blocks.find((b) => b.type === 'calligraphy');
    if (block?.type === 'calligraphy') block.svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10Z"/></svg>';
    const pandoc = documentToPandocMarkdown(model);
    expect(pandoc).toContain('![بسملة مذهبة](');
    expect(pandoc).toContain('#fig:basmala');
  });

  it('reports unknown fonts/frames and a divider that carries text', () => {
    const html = renderDocument('```calligraphy\nfont: nope\nframe: nope\n---\nنص\n```\n').html;
    expect(html).toContain('الخط غير معروف');
    expect(html).toContain('الزخرفة غير معروفة');
    const divider = renderDocument('```calligraphy\nframe: divider-star\n---\nنص\n```\n').html;
    expect(divider).toContain('الزخرفة الفاصلة لا ترسم النص');
  });

  it('keeps an ornamental divider in LaTeX as a vector drawing', () => {
    const model = parseDocument('```calligraphy\nframe: divider-star\nsize: 40\ncolor: accent\n---\n```\n');
    const tex = new LatexExporter().export(model).content as string;
    expect(tex).toContain(String.raw`\resizebox{0.40\linewidth}{!}{`);
    expect(tex).toContain(String.raw`\begin{tikzpicture}`);
    expect(tex).not.toContain('NaN');
  });

  it('recognises a calligraphy fence with info attributes', () => {
    const { doc } = markdownToDoc('```calligraphy {#dedication}\n---\nنص\n```\n');
    expect(doc.child(0).type.name).toBe('calligraphy');
  });

  it('lists every calligraphy fence for bulk export', () => {
    const md = `# عنوان\n\n${FENCE}\n\n\`\`\`calligraphy\nfont: naskh\n---\nنص آخر\n\`\`\`\n`;
    const fences = calligraphyFences(md);
    expect(fences).toHaveLength(2);
    expect(parseCalligraphy(fences[0]).spec.font).toBe('kufi');
    expect(parseCalligraphy(fences[1]).spec.text).toBe('نص آخر');
  });

  it('a drawn block goes into Typst and Word as its SVG', () => {
    const model = parseDocument(NOTE);
    const block = model.blocks.find((b) => b.type === 'calligraphy')!;
    if (block.type !== 'calligraphy') throw new Error();
    block.svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#a67c00" stroke="#a67c00" stroke-width="2" d="M0 0L1 1Z"/></svg>';
    const typ = new TypstExporter().export(model).content as string;
    expect(typ).toContain('image(bytes("<svg xmlns=\\"http://www.w3.org/2000/svg\\"');
    expect(typ).toContain('format: "svg", width: 80%');
    const tex = new LatexExporter().export(model).content as string;
    expect(tex).toContain(String.raw`\usepackage{tikz}`);
    expect(tex).toContain(String.raw`\resizebox{0.80\linewidth}{!}{`);
    expect(tex).toContain(String.raw`\begin{tikzpicture}`);
    expect(tex).toContain(String.raw`\filldraw[fill=swcaliA,draw=swcaliA,line width=0.02pt]`);
    expect(documentToPandocMarkdown(model)).toMatch(/!\[بسم الله الرحمن الرحيم\]\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\)\{width=80%\}/);
  });
});
