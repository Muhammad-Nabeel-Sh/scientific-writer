/** Markdown for inline formulas and the `$…$` typing shortcut (SP1 / UE4). */

/** `$tex$` (or `\(tex\)` when the TeX contains `$`, or the formula was written that way); `[rtl]` for right-to-left math. */
export function mathSource(tex: string, rtl: boolean, old = ''): string {
  const dir = rtl ? '[rtl]' : '';
  return tex.includes('$') || old.startsWith('\\(') ? `\\(${dir}${tex}\\)` : `$${dir}${tex}$`;
}

export interface DisplayMath {
  tex: string;
  rtl: boolean;
  /** Without the `eq:` prefix; '' when unlabelled. */
  label: string;
}

const DISPLAY_RE = /^\$\$(?:\[(rtl|ltr)\])?[ \t]*\n?([\s\S]*?)\n?[ \t]*\$\$[ \t]*(?:\{#eq:([^}\s]+)\})?[ \t]*$/;

/** A display equation's parts, or null when `source` is not one simple `$$ … $$` block. */
export function parseDisplayMath(source: string): DisplayMath | null {
  const m = DISPLAY_RE.exec(source.trim());
  if (!m || m[2].includes('$$')) return null;
  return { tex: m[2].trim(), rtl: m[1] === 'rtl', label: m[3] ?? '' };
}

/** `$$ … $$` with an optional `{#eq:label}` (UE5). */
export function displayMathSource(tex: string, rtl: boolean, label: string): string {
  const l = label.replace(/^eq:/, '').trim().replace(/\s+/g, '-');
  return `$$${rtl ? '[rtl]' : ''}\n${tex}\n$$${l ? ` {#eq:${l}}` : ''}`;
}

/**
 * Typing `$tex$` makes a formula. No space just inside the dollars, and not
 * after a backslash or another `$`, so prices ("$5 and $6") stay text.
 * Group 1 is the character before the opening `$`, group 2 the TeX.
 */
export const MATH_TYPED = /(^|[^$\\])\$([^$\s](?:[^$]*[^$\s])?)\$$/;
