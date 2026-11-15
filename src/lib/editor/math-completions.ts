/**
 * `\` completions inside math: registry symbols (Arabic labels, previews) and
 * the KaTeX catalog commands. Pure data; the CodeMirror source lives in
 * cm-extensions.ts.
 */
import { getSymbols, type MathSymbol } from '$lib/math';
import { KATEX_CATALOG } from '$lib/math/katex-catalog';

export interface MathCompletion {
  /** Command name without backslash. */
  name: string;
  /** Text inserted after the backslash (may include {} for arguments). */
  insert: string;
  /** Caret offset inside `insert` after inserting (first argument). */
  caret: number;
  /** Arabic/English description. */
  detail: string;
  /** TeX to render as the preview. */
  preview: string;
  /** Registry symbols rank above KaTeX built-ins. */
  boost: number;
}

function args(arity: number): string {
  return '{}'.repeat(arity);
}

function fromSymbol(s: MathSymbol): MathCompletion {
  const arity = s.arity ?? 0;
  const sample = arity === 1 ? '{x}' : arity === 2 ? '{3}{x}' : '';
  return {
    name: s.name,
    insert: s.name + args(arity),
    caret: s.name.length + (arity > 0 ? 1 : 0),
    detail: s.labelAr,
    preview: `\\${s.name}${sample}`,
    boost: 1,
  };
}

let catalogCache: MathCompletion[] | null = null;

function catalog(): MathCompletion[] {
  if (catalogCache) return catalogCache;
  const seen = new Set<string>();
  const out: MathCompletion[] = [];
  for (const cat of KATEX_CATALOG) {
    for (const item of cat.items) {
      const m = /^\\([A-Za-z]+)/.exec(item.latex);
      if (!m || seen.has(m[1])) continue;
      seen.add(m[1]);
      const rest = item.latex.slice(m[0].length);
      const brace = rest.indexOf('{}');
      out.push({
        name: m[1],
        insert: m[1] + rest,
        caret: brace === -1 ? m[1].length + rest.length : m[1].length + brace + 1,
        detail: cat.label,
        preview: item.preview,
        boost: 0,
      });
    }
  }
  catalogCache = out;
  return out;
}

/** Completions for the command prefix typed after `\` (case-insensitive prefix, then substring, then keyword). */
export function mathCompletions(prefix: string, limit = 60): MathCompletion[] {
  const p = prefix.toLowerCase();
  const symbols = getSymbols();
  const registryNames = new Set(symbols.map((s) => s.name));
  const all = [...symbols.map(fromSymbol), ...catalog().filter((c) => !registryNames.has(c.name))];
  const rank = (c: MathCompletion): number => {
    const n = c.name.toLowerCase();
    if (n.startsWith(p)) return 0;
    if (p.length >= 2 && n.includes(p)) return 1;
    return -1;
  };
  const byKeyword = (s: MathSymbol) => p.length >= 2 && s.keywords.some((k) => k.toLowerCase().includes(p));
  const keywordNames = new Set(symbols.filter(byKeyword).map((s) => s.name));
  return all
    .map((c) => ({ c, r: rank(c) === -1 && keywordNames.has(c.name) ? 2 : rank(c) }))
    .filter((x) => x.r !== -1)
    .sort((a, b) => a.r - b.r || b.c.boost - a.c.boost || a.c.name.length - b.c.name.length || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map((x) => x.c);
}
