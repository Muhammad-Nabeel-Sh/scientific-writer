/** The document font (family, axes, ligatures) shared by the preview and the word processor. */
import type { FontSettings, LigatureSettings } from './stores';

export function documentFontStyle(f: FontSettings, s: LigatureSettings): string {
  const lig: string[] = [];
  if (!s.required) lig.push('"rlig" 0');
  if (!s.standard) lig.push('"liga" 0');
  if (s.discretionary) lig.push('"dlig" 1');
  const widthAxis = f.family === 'Readex Pro' ? 'HEXP' : 'wdth';
  return (
    `font-family: ${f.family}, 'Amiri', 'Noto Sans Arabic', 'Readex Pro', serif; ` +
    `font-weight: ${f.weight}; font-size: ${f.fontSize}px; ` +
    `font-variation-settings: "wght" ${f.weight}, "opsz" ${f.opticalSize}, "${widthAxis}" ${f.width}; ` +
    `font-feature-settings: ${lig.join(', ') || 'normal'};`
  );
}
