/**
 * The one configured markdown-it instance used by the preview, the PDF
 * print view, the exporters (via the token → AST builder) and analysis
 * queries (equation list, outline numbering). Same parse everywhere.
 */
import { pageBreakPlugin } from './page-break';
import { tableSpansPlugin } from './table-spans';
import { imageAttrsPlugin } from './image-attrs';
import { columnsPlugin } from './columns';
import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import hljs from 'highlight.js';
import { academicBlocksPlugin, blockRefText } from '../blocks';
import { footnotePlugin } from '../footnotes';
import { classicalBookPlugin } from '../markdown-classical';
import { createEnv, decideArabicNumbers, escapeHtml, type RenderEnv, type RenderOptions } from './env';
import { frontMatterLanguage, frontMatterSectionNumbering, parseFrontMatter } from '../frontmatter';
import { applySectionNumbering } from './section-numbering';
import { inlineRefsPlugin } from './inline-refs';
import { mathPlugin } from './math';
import { stylesPlugin } from './styles';
import { criticPlugin } from './critic';
import { structurePlugin } from './structure';
import { calligraphyPlugin } from './calligraphy';

export interface PoetryVerse {
  sadr: string;
  ajuz?: string;
}

/** `sadr || ajuz` per line; a line without `||` is a single hemistich. */
export function parsePoem(str: string): PoetryVerse[] {
  return str
    .trim()
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const parts = l.split('||');
      return parts.length >= 2 ? { sadr: parts[0].trim(), ajuz: parts[1].trim() } : { sadr: l.trim() };
    });
}

function renderPoem(str: string): string {
  const verses = parsePoem(str);
  if (verses.length === 0) return '';
  const inner = verses
    .map((v) =>
      v.ajuz === undefined
        ? `<div class="poem-verse single"><span class="verse-sadr">${escapeHtml(v.sadr)}</span></div>`
        : `<div class="poem-verse"><span class="verse-sadr">${escapeHtml(v.sadr)}</span><div class="verse-gap"></div><span class="verse-ajuz">${escapeHtml(v.ajuz)}</span></div>`,
    )
    .join('\n');
  return `<div class="arabic-poem" dir="rtl">\n${inner}\n</div>`;
}

/**
 * `editing`: the parser behind Editor mode's word processor. It must see the
 * text exactly as written — no typographic quotes, no auto-links — so what it
 * produces can be written back unchanged.
 */
function createParser(editing = false): MarkdownIt {
  const md: MarkdownIt = new MarkdownIt({
    html: true, // raw HTML is allowed; every sink sanitises (src/lib/sanitize.ts)
    linkify: !editing,
    typographer: !editing,
    highlight(str: string, lang: string): string {
      if (lang === 'poetry') return renderPoem(str);
      if (lang && hljs.getLanguage(lang)) {
        try {
          const hl = hljs.highlight(str, { language: lang, ignoreIllegals: true });
          return `<pre dir="auto"><code class="hljs language-${escapeHtml(lang)}">${hl.value}</code></pre>`;
        } catch {
          /* fall through */
        }
      }
      return `<pre dir="auto"><code class="hljs">${escapeHtml(str)}</code></pre>`;
    },
  });

  md.use(mathPlugin)
    .use(stylesPlugin)
    .use(criticPlugin)
    .use(inlineRefsPlugin)
    .use(structurePlugin, { blockRefText: () => blockRefText })
    // column sections claim `::: أعمدة` before the academic blocks' catch-all
    .use(columnsPlugin)
    .use(academicBlocksPlugin)
    .use(footnotePlugin)
    .use(classicalBookPlugin)
    .use(pageBreakPlugin)
    .use(tableSpansPlugin)
    .use(imageAttrsPlugin)
    .use(calligraphyPlugin);
  return md;
}

let instance: MarkdownIt | null = null;
let editingInstance: MarkdownIt | null = null;

/** The shared parser. Stateless between calls: all per-document state is in `env`. */
export function getParser(): MarkdownIt {
  return (instance ??= createParser());
}

export interface ParseResult {
  tokens: Token[];
  env: RenderEnv;
}

/**
 * Parse for Editor mode (Phase 8.2): the text as written — Western digits
 * left alone, no typographic quotes, no auto-links, no section numbers added
 * to headings. Token maps are relative to the full text (front-matter included).
 */
export function parseForEditing(text: string, options: RenderOptions = {}): ParseResult {
  return parseWith((editingInstance ??= createParser(true)), text, { ...options, digitStyle: 'western' }, false);
}

/**
 * Does a render number this note (lists, footnotes, equations) with
 * Arabic-Indic digits? The same decision as the preview's, for the word
 * processor, which parses with Western digits (SP1).
 */
export function usesArabicNumbers(text: string, options: RenderOptions = {}): boolean {
  const { meta, body } = parseFrontMatter(text);
  const env = createEnv({ ...options, labelLang: options.labelLang ?? frontMatterLanguage(meta) });
  return decideArabicNumbers(env, body);
}

/** Parse only (no HTML). Numbering, labels, citations and warnings are filled in `env`. */
export function parse(text: string, options: RenderOptions = {}): ParseResult {
  return parseWith(getParser(), text, options, true);
}

function parseWith(md: MarkdownIt, text: string, options: RenderOptions, numberSections: boolean): ParseResult {
  const { meta, body, bodyLineOffset } = parseFrontMatter(text);
  const lang = frontMatterLanguage(meta);
  const env = createEnv({
    ...options,
    labelLang: options.labelLang ?? lang,
    sectionNumbering: frontMatterSectionNumbering(meta) ?? options.sectionNumbering ?? 'none',
  });
  env.documentLang = lang;
  env.frontMatter = meta;
  const tokens = md.parse(body, env);
  if (numberSections && env.options.sectionNumbering !== 'none') {
    applySectionNumbering(tokens, env.options.sectionNumbering);
  }
  if (bodyLineOffset > 0) {
    // Keep line numbers relative to the original text (outline, diagnostics, dialogs).
    for (const tok of tokens) {
      if (tok.map) tok.map = [tok.map[0] + bodyLineOffset, tok.map[1] + bodyLineOffset];
    }
    for (const eq of env.equations) {
      if (eq.line != null) eq.line += bodyLineOffset;
    }
    for (const warning of env.warnings) {
      if (warning.line != null) warning.line += bodyLineOffset;
    }
  }
  return { tokens, env };
}
