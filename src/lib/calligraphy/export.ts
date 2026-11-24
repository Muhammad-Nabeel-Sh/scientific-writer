/**
 * Calligraphy blocks in exports (CL7). The composition is drawn once as SVG
 * (the same drawing as the preview) and each target embeds it as it can:
 * Typst and EPUB/HTML take the SVG; Word gets it through Pandoc as an SVG
 * image with the text as alt text; LaTeX (no SVG without Inkscape) and any
 * block whose font could not be shaped get the text set in the font.
 */
import type { CalligraphyNode } from '../publishing/ast';
import { getFont } from './fonts';
import { composeNow, composeWhenReady } from './engine';
import { getOrnament, dividerSvg } from './ornaments';
import { CALLIGRAPHY_FENCE, parseCalligraphy, specColor, specWords } from './spec';

/** The AST node for a fence (drawn now if the engine has its font). */
export function calligraphyBlock(content: string): CalligraphyNode {
  const source = content.replace(/\n$/, '');
  const { spec } = parseCalligraphy(source);
  const node: CalligraphyNode = { type: 'calligraphy', source, spec, family: getFont(spec.font)?.family };
  const ornament = spec.frame ? getOrnament(spec.frame) : undefined;
  if (ornament?.kind === 'divider') node.svg = dividerSvg(ornament.id, specColor(spec), ornament.labelAr) ?? undefined;
  else if (spec.text) node.svg = composeNow(spec)?.svg;
  return node;
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})\s*calligraphy\b[^\n]*\n([\s\S]*?)\n\1\2[`~]*\s*$/gim;

/**
 * Load the engine and every font the note's calligraphy blocks use, so the
 * export that follows draws them (call before parseDocument). Never throws.
 */
export async function prepareCalligraphy(markdown: string): Promise<void> {
  if (!markdown.toLowerCase().includes('```' + CALLIGRAPHY_FENCE) && !markdown.toLowerCase().includes('~~~' + CALLIGRAPHY_FENCE)) return;
  const jobs: Promise<unknown>[] = [];
  for (const m of markdown.matchAll(FENCE_RE)) {
    const { spec } = parseCalligraphy(m[3]);
    if (spec.text) jobs.push(composeWhenReady(spec).catch(() => null));
  }
  await Promise.all(jobs);
}

/** Text lines for a text fallback: tiers for a stack, one line otherwise. */
export function fallbackLines(node: CalligraphyNode): string[] {
  const words = specWords(node.spec.text);
  if (node.spec.layout !== 'stack' || words.length < 2) return [words.join(' ')];
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(' '), words.slice(half).join(' ')];
}

/** The SVG as a data: URI (Pandoc → Word/ODT/EPUB). */
export function svgDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

/** The canonical Markdown fence. */
export function calligraphyFence(node: CalligraphyNode): string {
  const longest = Math.max(2, ...(node.source.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${CALLIGRAPHY_FENCE}\n${node.source}\n${fence}`;
}
