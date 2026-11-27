/**
 * Saving calligraphy panels as files (CL15, CL26): shared by the dialog and
 * the ribbon's خط عربي tab. Downloads go through a temporary link, as in the
 * dialog; nothing here touches the note.
 */
import { calligraphyFences } from './export';
import { composeWhenReady } from './engine';
import { dividerSvg, getOrnament } from './ornaments';
import { isOrnamentOnly, parseCalligraphy, specFrameColor } from './spec';

/** A file name from a panel's text: no path characters, at most 40 characters. */
export function fileStemOf(text: string): string {
  const stem = text
    .trim()
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/[.\s]+$/, '')
    .slice(0, 40);
  return stem || 'calligraphy';
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** An SVG drawn into a PNG of the given size on white paper; null if the browser cannot. */
export async function svgToPng(svg: string, width: number, height: number): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG rasterisation failed'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The SVG of every calligraphy panel in a note, in order, with a file name each. */
export async function calligraphySvgs(markdown: string): Promise<{ name: string; svg: string }[]> {
  const out: { name: string; svg: string }[] = [];
  for (const [i, content] of calligraphyFences(markdown).entries()) {
    const { spec } = parseCalligraphy(content);
    if (!spec.text.trim() && !isOrnamentOnly(spec)) continue;
    const ornament = getOrnament(spec.frame);
    const svg = ornament?.kind === 'divider' ? dividerSvg(ornament.id, specFrameColor(spec), ornament.labelAr) : (await composeWhenReady(spec))?.svg;
    if (svg) out.push({ name: `${fileStemOf(spec.text || ornament?.labelAr || 'calligraphy')}-${i + 1}.svg`, svg });
  }
  return out;
}

/** Download every panel of a note as SVG files. Returns how many were saved. */
export async function exportAllCalligraphy(markdown: string): Promise<number> {
  const files = await calligraphySvgs(markdown);
  for (const f of files) downloadBlob(new Blob([f.svg], { type: 'image/svg+xml;charset=utf-8' }), f.name);
  return files.length;
}
