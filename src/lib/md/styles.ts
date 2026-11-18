/**
 * Named styles in Markdown (Phase 8, F3):
 *
 *   A paragraph. {.حاشية}            paragraph style (end of the paragraph)
 *   ## Heading {.عنوان-فصل}          heading style
 *   a [term]{.مصطلح} in a sentence   character style (bracketed span)
 *   [text]{style="color: #b71c1c"}   direct formatting (allow-listed CSS only)
 *
 * The attribute block is strict: only `.class`, `style=…`, `dir=…` and
 * `lang=…` items. Anything else in braces stays text — classical Arabic puts
 * Quran quotations in {…}, and interlinear glosses use word{%gloss%}; both
 * must never be read as attributes (markdown-it-attrs would delete them).
 * Inline CSS is filtered to typographic properties with safe values; the
 * HTML sanitiser still runs afterwards.
 */
import type MarkdownIt from 'markdown-it';
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs';
import type Token from 'markdown-it/lib/token.mjs';
import bracketedSpans from 'markdown-it-bracketed-spans';

const ITEM = String.raw`(?:\.[\p{L}\p{N}_-]+|(?:style|dir|lang)=(?:"[^"]*"|'[^']*'|[^\s"'{}]+))`;
const BLOCK = String.raw`\{\s*(${ITEM}(?:\s+${ITEM})*)\s*\}`;
const TRAILING_RE = new RegExp(String.raw`\s*${BLOCK}\s*$`, 'u');
const LEADING_RE = new RegExp(String.raw`^${BLOCK}`, 'u');
const ITEM_RE = new RegExp(ITEM, 'gu');

const STYLE_PROPS = new Set([
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'color',
  'background-color',
  'text-align',
  'line-height',
  'text-indent',
  'letter-spacing',
  // paragraph indent and spacing (Editor mode, ED1)
  'margin-inline-start',
  'margin-inline-end',
  'margin-top',
  'margin-bottom',
]);

/** Values: words, numbers with units, #hex colours, quoted font names, rgb(). No url(), expression(), escapes. */
const SAFE_VALUE = /^(?:[\p{L}\p{N} .,#%'"_-]+|rgba?\([\d\s.,%]+\))$/u;

/** Keep allow-listed declarations with safe values; '' when nothing is left. */
export function filterInlineStyle(style: string): string {
  const kept: string[] = [];
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i === -1) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim();
    if (STYLE_PROPS.has(prop) && value && SAFE_VALUE.test(value)) kept.push(`${prop}: ${value}`);
  }
  return kept.join('; ');
}

export interface ParsedAttributes {
  classes: string[];
  style?: string;
  dir?: 'rtl' | 'ltr' | 'auto';
  lang?: string;
}

/** Parse the inside of an attribute block (already known to match ITEM+). */
export function parseAttributes(inner: string): ParsedAttributes {
  const out: ParsedAttributes = { classes: [] };
  for (const [item] of inner.matchAll(ITEM_RE)) {
    if (item.startsWith('.')) {
      out.classes.push(item.slice(1));
      continue;
    }
    const eq = item.indexOf('=');
    const key = item.slice(0, eq);
    const value = item.slice(eq + 1).replace(/^(["'])(.*)\1$/s, '$2');
    if (key === 'style') {
      const safe = filterInlineStyle(value);
      if (safe) out.style = out.style ? `${out.style}; ${safe}` : safe;
    } else if (key === 'dir' && (value === 'rtl' || value === 'ltr' || value === 'auto')) {
      out.dir = value;
    } else if (key === 'lang' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value)) {
      out.lang = value;
    }
  }
  return out;
}

/**
 * Set (or with `name` null, remove) the paragraph style of a paragraph or
 * heading's source, keeping any direct formatting in its attribute block.
 * One paragraph style at a time: the new class replaces the old ones.
 *
 *   setParagraphStyle('نص.', 'حاشية')                  → 'نص. {.حاشية}'
 *   setParagraphStyle('نص. {.متن style="color: red"}', 'حاشية') → 'نص. {.حاشية style="color: red"}'
 */
export function setParagraphStyle(source: string, name: string | null): string {
  const m = TRAILING_RE.exec(source);
  const body = (m ? source.slice(0, m.index) : source).replace(/\s+$/, '');
  const kept = m ? [...m[1].matchAll(ITEM_RE)].map((x) => x[0]).filter((item) => !item.startsWith('.')) : [];
  const items = [...(name ? [`.${name}`] : []), ...kept];
  return items.length ? `${body} {${items.join(' ')}}` : body;
}

const ANY_BLOCK_RE = new RegExp(BLOCK, 'gu');

/**
 * Attribute blocks in one source line, as [from, to) offsets: a span's
 * `]{…}` and a block's trailing `{…}`. Strict like the parser, so Quran
 * quotations in braces and glosses are never matched. The editor isolates
 * these as left-to-right runs so they read correctly inside Arabic lines.
 */
export function attributeBlocksInLine(line: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of line.matchAll(ANY_BLOCK_RE)) {
    const at = m.index!;
    const end = at + m[0].length;
    const afterSpan = at > 0 && line[at - 1] === ']';
    const trailing = line.slice(end).trim() === '';
    if (afterSpan || trailing) out.push([at, end]);
  }
  return out;
}

export type StyleMarker =
  /** `… {.name}` at the end of a line: [from, to) includes the space before it. */
  | { kind: 'paragraph'; from: number; to: number; name: string }
  /** `[text]{.name}`: `[` at open, `]` at close, the attribute block ends at to. */
  | { kind: 'span'; open: number; close: number; to: number; name: string };

/**
 * Style markers in one line, for Writer mode to fold into labels (8.2).
 * `name` is the first class ('' for blocks with only style/dir/lang).
 */
export function styleMarkersInLine(line: string): StyleMarker[] {
  const out: StyleMarker[] = [];
  for (const [at, end] of attributeBlocksInLine(line)) {
    const m = LEADING_RE.exec(line.slice(at, end));
    const name = m ? (parseAttributes(m[1]).classes[0] ?? '') : '';
    if (at > 0 && line[at - 1] === ']') {
      // the matching `[` (nested brackets allowed, escaped ones skipped)
      let depth = 0;
      let open = -1;
      for (let i = at - 1; i >= 0; i--) {
        if (i > 0 && line[i - 1] === '\\') continue;
        if (line[i] === ']') depth++;
        else if (line[i] === '[' && --depth === 0) {
          open = i;
          break;
        }
      }
      if (open !== -1) out.push({ kind: 'span', open, close: at - 1, to: end, name });
    } else {
      let from = at;
      while (from > 0 && (line[from - 1] === ' ' || line[from - 1] === '\t')) from--;
      out.push({ kind: 'paragraph', from, to: end, name });
    }
  }
  return out;
}

/** The paragraph style a paragraph/heading source currently has (first class), if any. */
export function paragraphStyleOf(source: string): string | null {
  const m = TRAILING_RE.exec(source);
  if (!m) return null;
  return parseAttributes(m[1]).classes[0] ?? null;
}

function apply(token: Token, a: ParsedAttributes): void {
  for (const c of a.classes) token.attrJoin('class', c);
  if (a.style) token.attrSet('style', a.style);
  if (a.dir) token.attrSet('dir', a.dir);
  if (a.lang) token.attrSet('lang', a.lang);
  token.meta = { ...(token.meta || {}), styleClasses: [...(token.meta?.styleClasses ?? []), ...a.classes], inlineStyle: a.style };
}

/** `[text]{…}` that is not an attribute block goes back to literal brackets. */
function literal(state: StateCore, content: string): Token {
  const t = new state.Token('text', '', 0);
  t.content = content;
  return t;
}

function spans(state: StateCore, children: Token[]): Token[] {
  const out: Token[] = [];
  const open: number[] = [];
  for (let i = 0; i < children.length; i++) {
    const t = children[i];
    if (t.type === 'span_open') {
      open.push(out.length);
      out.push(t);
      continue;
    }
    if (t.type === 'span_close' && open.length) {
      const openIdx = open.pop()!;
      const next = children[i + 1];
      const m = next?.type === 'text' ? LEADING_RE.exec(next.content) : null;
      if (m) {
        apply(out[openIdx], parseAttributes(m[1]));
        out.push(t);
        next.content = next.content.slice(m[0].length);
      } else {
        out[openIdx] = literal(state, '[');
        out.push(literal(state, ']'));
      }
      continue;
    }
    out.push(t);
  }
  return out;
}

function attributes(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== 'inline' || !inline.children) continue;
    inline.children = spans(state, inline.children);
    // block attributes at the end of a paragraph or heading
    const opener = tokens[i - 1];
    if (!opener || (opener.type !== 'paragraph_open' && opener.type !== 'heading_open')) continue;
    const last = inline.children[inline.children.length - 1];
    if (!last || last.type !== 'text') continue;
    const m = TRAILING_RE.exec(last.content);
    if (!m) continue;
    last.content = last.content.slice(0, m.index);
    inline.content = inline.content.replace(TRAILING_RE, '');
    // a tight list item's paragraph is hidden: the item carries the style
    const target = opener.hidden && tokens[i - 2]?.type === 'list_item_open' ? tokens[i - 2] : opener;
    apply(target, parseAttributes(m[1]));
  }
}

export function stylesPlugin(md: MarkdownIt): void {
  md.use(bracketedSpans);
  md.core.ruler.after('inline', 'sw_attributes', attributes);
}

/* ── building blocks for Editor mode (src/lib/editing) ── */

/** The trailing attribute block of a paragraph/heading source: its body and parsed items. */
export function splitTrailingAttributes(source: string): { body: string; attrs: ParsedAttributes | null; raw: string | null } {
  const m = TRAILING_RE.exec(source);
  if (!m) return { body: source, attrs: null, raw: null };
  return { body: source.slice(0, m.index), attrs: parseAttributes(m[1]), raw: m[0] };
}

/** `{.a .b style="…"}` (or '' when empty). */
export function formatAttributeBlock(a: ParsedAttributes): string {
  const items = a.classes.map((c) => `.${c}`);
  if (a.style) items.push(`style="${a.style.replace(/"/g, "'")}"`);
  if (a.dir) items.push(`dir=${a.dir}`);
  if (a.lang) items.push(`lang=${a.lang}`);
  return items.length ? `{${items.join(' ')}}` : '';
}

/** A span attribute block at the start of `text` (after `]`), if any. */
export function leadingAttributeBlock(text: string): { length: number; attrs: ParsedAttributes } | null {
  const m = LEADING_RE.exec(text);
  return m ? { length: m[0].length, attrs: parseAttributes(m[1]) } : null;
}
