/**
 * Calligraphy block → HTML (CL3/CL4), shared by the Markdown renderer
 * (preview, Publish, HTML export) and the editor's node view.
 */
import { escapeHtml } from '$lib/md/env';
import { getFont } from './fonts';
import { composeNow } from './engine';
import { dividerSvg, getOrnament } from './ornaments';
import { parseCalligraphy, specColor, type CalligraphySpec } from './spec';

/** The text in its font, while the engine loads or for fonts it cannot shape (WOFF2-only Amiri). */
export function fallbackHtml(spec: CalligraphySpec): string {
  const family = getFont(spec.font)?.family;
  const words = spec.text.split(/\s+/).filter(Boolean);
  const text =
    spec.layout === 'stack' && words.length > 1
      ? [words.slice(0, Math.ceil(words.length / 2)), words.slice(Math.ceil(words.length / 2))].map((w) => escapeHtml(w.join(' '))).join('<br>')
      : escapeHtml(spec.text);
  const style = [
    family ? `font-family: '${family}', var(--font-serif, serif)` : '',
    `color: ${specColor(spec)}`,
    spec.features.length ? `font-feature-settings: ${spec.features.map((f) => `"${f}" 1`).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return `<div class="calligraphy-text" dir="rtl" style="${style}">${text}</div>`;
}

/** The block's figure; `data-calligraphy` carries the settings for exports and the editor. */
export function calligraphyHtml(content: string): string {
  const { spec, problems } = parseCalligraphy(content);
  const width = `width: ${spec.size}%`;
  const ornament = spec.frame ? getOrnament(spec.frame) : undefined;
  let inner: string;
  let state = 'drawn';
  if (ornament?.kind === 'divider') {
    inner = dividerSvg(ornament.id, specColor(spec), ornament.labelAr) ?? '';
  } else if (!spec.text) {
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
  const note = problems.length ? ` title="${escapeHtml(problems.join(' · '))}"` : '';
  return (
    `<figure class="calligraphy-block calligraphy-${spec.layout}" data-state="${state}" data-font="${escapeHtml(spec.font)}"${note}>` +
    `<div class="calligraphy-art" style="${width}">${inner}</div></figure>\n`
  );
}
