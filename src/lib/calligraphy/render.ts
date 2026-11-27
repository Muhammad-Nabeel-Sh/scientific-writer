/**
 * Calligraphy block → HTML (CL3/CL4), shared by the Markdown renderer
 * (preview, Publish, HTML export) and the editor's node view.
 */
import { get } from 'svelte/store';
import { escapeHtml } from '$lib/md/env';
import { getFont } from './fonts';
import { calligraphyVersion, composeNow } from './engine';
import { balanceTiers, tierCount } from './compose';
import { dividerSvg, getOrnament, isFrameId, PLACEABLE_ORNAMENTS } from './ornaments';
import { CUSTOM_FRAME, MAX_CALLIGRAPHY_CHARS, isDividerFrame, isOrnamentOnly, parseCalligraphy, specColor, specFrameColor, specLines, type CalligraphySpec } from './spec';

/** Split words into the tiers the drawing would use (character widths are a good fallback). */
function fallbackTiers(words: string[]): string[][] {
  if (words.length < 2) return [words];
  const groups = balanceTiers(words.map((w) => w.length), tierCount(words.length), 1);
  return groups.map((g) => g.map((i) => words[i]));
}

/** The text in its font, while the engine loads or for fonts it cannot shape (missing/broken file). */
export function fallbackHtml(spec: CalligraphySpec): string {
  const family = getFont(spec.font)?.family;
  const shown = spec.text.length > MAX_CALLIGRAPHY_CHARS ? `${spec.text.slice(0, MAX_CALLIGRAPHY_CHARS)}…` : spec.text;
  const words = shown.split(/\s+/).filter(Boolean);
  const explicit = specLines(shown);
  const lines =
    spec.layout === 'stack' && words.length > 1
      ? fallbackTiers(words)
      : spec.layout === 'lines' && explicit.length > 1
        ? explicit.map((line) => line.split(/\s+/).filter(Boolean))
        : spec.layout === 'poem' && explicit.length > 1
          ? explicit.map((line) => line.split(/\s+/).filter(Boolean))
          : spec.layout === 'vertical' && words.length > 1
            ? words.map((w) => [w])
            : [words];
  const text = lines.map((line) => escapeHtml(line.join(' '))).join('<br>');
  const style = [
    family ? `font-family: '${family}', var(--font-serif, serif)` : '',
    `color: ${specColor(spec)}`,
    // the drawing scales with `size`, so the fallback does too
    `font-size: ${((2.2 * spec.size) / 100).toFixed(2)}em`,
    spec.features.length ? `font-feature-settings: ${spec.features.map((f) => `"${f}" 1`).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return `<div class="calligraphy-text" dir="${spec.dir}" style="${style}">${text}</div>`;
}

const htmlCache = new Map<string, string>();
const HTML_CACHE_LIMIT = 500;

/** Numbering/caption supplied by the Markdown renderer (figures are numbered in document order). */
export interface CalligraphyFigureInfo {
  id: string;
  numberText?: string;
  caption?: string;
  label?: string;
}

/** The block's figure; settings live in the fence and are re-parsed by exports. */
export function calligraphyHtml(content: string, figure?: CalligraphyFigureInfo): string {
  const figureKey = figure ? `${figure.id}\u0000${figure.numberText ?? ''}\u0000${figure.caption ?? ''}` : '';
  const cacheKey = `${get(calligraphyVersion)}\u0000${figureKey}\u0000${content}`;
  const hit = htmlCache.get(cacheKey);
  if (hit !== undefined) return hit;

  const { spec, problems } = parseCalligraphy(content);
  const width = `width: ${spec.size}%`;
  const ornament = spec.frame ? getOrnament(spec.frame) : undefined;
  const allProblems = [...problems];
  if (!getFont(spec.font)) allProblems.push(`الخط غير معروف: ${spec.font}`);
  if (spec.frame && !isFrameId(spec.frame) && !ornament) allProblems.push(`الزخرفة غير معروفة: ${spec.frame}`);
  if (spec.frame === CUSTOM_FRAME && !spec.framePath) allProblems.push('مسار الزخرفة المخصصة مفقود');
  const unknownOrnament = spec.ornaments.find((o) => !PLACEABLE_ORNAMENTS.some((p) => p.id === o.id));
  if (unknownOrnament) allProblems.push(`الزخرفة المستقلة غير معروفة: ${unknownOrnament.id}`);
  if (ornament?.kind === 'divider' && spec.text) allProblems.push('الزخرفة الفاصلة لا ترسم النص');
  let inner: string;
  let state = 'drawn';
  if (ornament?.kind === 'divider') {
    inner = dividerSvg(ornament.id, specFrameColor(spec), ornament.labelAr) ?? '';
  } else if (!spec.text.trim() && !isOrnamentOnly(spec)) {
    inner = '';
    state = 'empty';
  } else {
    const c = composeNow(spec);
    if (c) inner = c.svg;
    else {
      inner = fallbackHtml(spec);
      state = 'text';
    }
  }
  const note = allProblems.length ? ` title="${escapeHtml(allProblems.join(' · '))}"` : '';
  const caption = figure?.caption ?? spec.caption;
  const figId = figure?.id ?? spec.label;
  const numberText = figure?.numberText ? `${figure.numberText}${caption ? ': ' : ''}` : '';
  const captionHtml = caption ? `<figcaption class="calligraphy-caption" dir="rtl">${escapeHtml(numberText)}${escapeHtml(caption)}</figcaption>` : '';
  const idAttr = figId ? ` id="${escapeHtml(figId)}"` : '';
  const labelAttr = spec.label ? ` data-label="${escapeHtml(spec.label)}"` : '';
  const html =
    `<figure class="calligraphy-block calligraphy-${spec.layout}"${idAttr}${labelAttr} data-state="${state}" data-font="${escapeHtml(spec.font)}"${note}>` +
    `<div class="calligraphy-art" style="${width}">${inner}</div>${captionHtml}</figure>\n`;
  if (htmlCache.size > HTML_CACHE_LIMIT) htmlCache.clear();
  htmlCache.set(cacheKey, html);
  return html;
}
