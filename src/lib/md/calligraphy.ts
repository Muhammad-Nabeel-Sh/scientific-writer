/**
 * ```calligraphy fences (CL3) render as calligraphy figures, not code: the
 * fence rule is wrapped, because markdown-it puts any highlight() output
 * that is not a <pre> inside <pre><code>.
 */
import type MarkdownIt from 'markdown-it';
import { CALLIGRAPHY_FENCE } from '../calligraphy/spec';
import { calligraphyHtml, type CalligraphyFigureInfo } from '../calligraphy/render';

export function isCalligraphyFence(info: string): boolean {
  return info.trim().split(/\s+/)[0]?.toLowerCase() === CALLIGRAPHY_FENCE;
}

export function calligraphyPlugin(md: MarkdownIt): void {
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const t = tokens[idx];
    if (isCalligraphyFence(t.info)) return calligraphyHtml(t.content, t.meta?.calligraphyFigure as CalligraphyFigureInfo | undefined);
    return fence(tokens, idx, options, env, self);
  };
}
