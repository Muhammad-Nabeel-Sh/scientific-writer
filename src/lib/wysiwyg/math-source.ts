/** Markdown for inline formulas and the `$…$` typing shortcut (SP1 / UE4). */

/** `$tex$` (or `\(tex\)` when the TeX contains `$`, or the formula was written that way); `[rtl]` for right-to-left math. */
export function mathSource(tex: string, rtl: boolean, old = ''): string {
  const dir = rtl ? '[rtl]' : '';
  return tex.includes('$') || old.startsWith('\\(') ? `\\(${dir}${tex}\\)` : `$${dir}${tex}$`;
}

/**
 * Typing `$tex$` makes a formula. No space just inside the dollars, and not
 * after a backslash or another `$`, so prices ("$5 and $6") stay text.
 * Group 1 is the character before the opening `$`, group 2 the TeX.
 */
export const MATH_TYPED = /(^|[^$\\])\$([^$\s](?:[^$]*[^$\s])?)\$$/;
