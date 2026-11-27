/**
 * Calligraphy blocks in exports (CL7). The composition is drawn once as SVG
 * (the same drawing as the preview) and each target embeds it as it can:
 * Typst and the HTML preview/print take the SVG; Word gets it through Pandoc
 * as an SVG image with the text as alt text; LaTeX (no SVG without Inkscape)
 * and any block whose font could not be shaped get the text set in the font.
 */
import type { BlockNode, CalligraphyNode, DocumentModel } from '../publishing/ast';
import { getFont } from './fonts';
import { composeNow, composeWhenReady } from './engine';
import { getOrnament, dividerSvg } from './ornaments';
import { CALLIGRAPHY_FENCE, CUSTOM_FRAME, MAX_CALLIGRAPHY_WORDS, parseCalligraphy, specFrameColor, specLines, specWords } from './spec';

/** The AST node for a fence (drawn now if the engine has its font). */
export function calligraphyBlock(content: string): CalligraphyNode {
  const source = content.replace(/\n$/, '');
  const { spec } = parseCalligraphy(source);
  const node: CalligraphyNode = { type: 'calligraphy', source, spec, family: getFont(spec.font)?.family };
  const ornament = spec.frame ? getOrnament(spec.frame) : undefined;
  if (ornament?.kind === 'divider') node.svg = dividerSvg(ornament.id, specFrameColor(spec), ornament.labelAr) ?? undefined;
  else if (spec.text || spec.frame === CUSTOM_FRAME || spec.ornaments.length) node.svg = composeNow(spec)?.svg;
  return node;
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})\s*calligraphy\b[^\n]*\n([\s\S]*?)\n\1\2[`~]*\s*$/gim;

/** The fence contents of every calligraphy block in a Markdown note. */
export function calligraphyFences(markdown: string): string[] {
  const out: string[] = [];
  for (const m of markdown.matchAll(FENCE_RE)) out.push(m[3]);
  return out;
}

/**
 * Load the engine and every font the note's calligraphy blocks use, so the
 * export that follows draws them (call before parseDocument). Never throws.
 * Returns warnings for blocks that cannot be drawn or carry invalid settings.
 */
export async function prepareCalligraphy(markdown: string): Promise<string[]> {
  if (!markdown.toLowerCase().includes('```' + CALLIGRAPHY_FENCE) && !markdown.toLowerCase().includes('~~~' + CALLIGRAPHY_FENCE)) return [];
  const warnings: string[] = [];
  const jobs: Promise<unknown>[] = [];
  for (const m of markdown.matchAll(FENCE_RE)) {
    const { spec, problems } = parseCalligraphy(m[3]);
    warnings.push(...problems);
    if (!spec.text && spec.frame !== CUSTOM_FRAME && !spec.ornaments.length) continue;
    jobs.push(
      composeWhenReady(spec)
        .then((c) => {
          if (!c) warnings.push(`تعذّر رسم لوحة الخط «${spec.text.slice(0, 40)}»`);
        })
        .catch(() => null),
    );
  }
  await Promise.all(jobs);
  return [...new Set(warnings)];
}

/** Fill `svg` on every calligraphy node in a parsed model (programmatic exports). */
export async function prepareCalligraphyForModel(model: DocumentModel): Promise<string[]> {
  const warnings: string[] = [];
  const visit = async (blocks: BlockNode[]) => {
    for (const block of blocks) {
      if (block.type === 'calligraphy') {
        if (!block.spec.text && block.spec.frame !== CUSTOM_FRAME) continue;
        const c = await composeWhenReady(block.spec);
        if (c) block.svg = c.svg;
        else warnings.push(`تعذّر رسم لوحة الخط «${block.spec.text.slice(0, 40)}»`);
      } else {
        const children = (block as { children?: BlockNode[] }).children;
        if (Array.isArray(children)) await visit(children);
      }
    }
  };
  await visit(model.blocks);
  return [...new Set(warnings)];
}

/** Text lines for a text fallback: tiers for a stack, explicit lines for lines/poem, one line otherwise. */
export function fallbackLines(node: CalligraphyNode): string[] {
  const words = specWords(node.spec.text).slice(0, MAX_CALLIGRAPHY_WORDS);
  if (node.spec.layout === 'stack' && words.length >= 2) {
    const half = Math.ceil(words.length / 2);
    return [words.slice(0, half).join(' '), words.slice(half).join(' ')];
  }
  if ((node.spec.layout === 'lines' || node.spec.layout === 'poem') && specLines(node.spec.text).length > 1) {
    return specLines(node.spec.text);
  }
  return [words.join(' ')];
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
