/**
 * Loads the workspace's calligraphy fonts (`{workspace}/calligraphy.json`,
 * files in `{workspace}/fonts/`) into the font registry and the document's
 * FontFaceSet. Fonts are registered from their bytes (`new FontFace(…, bytes)`),
 * so the CSP's font-src needs no asset-protocol entry (docs/cl0-calligraphy-spike.md).
 * Kept out of `$lib/calligraphy` so that module stays free of Tauri calls.
 */
import { importFontFile, readCalligraphyFile, readFontFile, removeFontFile, writeCalligraphyFile } from './fs';
import {
  applyWorkspaceFonts,
  fontByFamily,
  parseCalligraphyFile,
  readFontFamily,
  serializeCalligraphyFile,
  validateFont,
  workspaceFontId,
  type CalligraphyFont,
  type CalligraphyScript,
  type StretchMode,
} from './calligraphy';
import { t } from './i18n';
import { inspectFont } from './calligraphy/font-inspect';
import { provideFontBytes, resetCalligraphyEngine } from './calligraphy/engine';

/** FontFaces this module added, so a workspace switch removes the old ones. */
let loadedFaces: FontFace[] = [];

async function addFace(font: CalligraphyFont): Promise<void> {
  const bytes = await readFontFile(font.file);
  const face = new FontFace(font.family, bytes, { display: "swap" });
  await face.load();
  document.fonts.add(face);
  loadedFaces.push(face);
  // the same bytes draw calligraphy blocks in this font (CL4)
  provideFontBytes(font.id, bytes);
}

/** Re-read calligraphy.json and load its fonts. Returns problems to show the user (empty = fine). */
export async function reloadWorkspaceFonts(): Promise<string[]> {
  for (const f of loadedFaces) document.fonts.delete(f);
  loadedFaces = [];
  // the old workspace's bytes must not keep drawing blocks in the new one
  resetCalligraphyEngine();
  let json: string | null;
  try {
    json = await readCalligraphyFile();
  } catch (e) {
    applyWorkspaceFonts([]);
    return [`${t('calligraphy.readFailed')}: ${e instanceof Error ? e.message : e}`];
  }
  const { fonts, problems } = parseCalligraphyFile(json);
  const loaded: CalligraphyFont[] = [];
  for (const font of fonts) {
    try {
      await addFace(font);
      loaded.push(font);
    } catch (e) {
      problems.push(`${font.labelAr}: ${t('calligraphy.fontLoadFailed')} (${e instanceof Error ? e.message : e})`);
    }
  }
  applyWorkspaceFonts(loaded);
  return problems;
}

export interface ImportFontOptions {
  labelAr: string;
  script: CalligraphyScript;
  stretch?: StretchMode;
  licence?: string;
}

/**
 * Copy a font into the workspace and list it in calligraphy.json. The family
 * is read from the font itself, as Typst and LaTeX will look it up by that name.
 * Returns the new font, or throws with an Arabic message.
 */
export async function importWorkspaceFont(fileName: string, data: Uint8Array, opts: ImportFontOptions): Promise<CalligraphyFont> {
  const family = readFontFamily(data);
  if (!family) throw new Error(t('calligraphy.notAFont'));
  const existing = fontByFamily(family);
  if (existing && !existing.workspace) throw new Error(t('calligraphy.familyBuiltIn', { family }));
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  // discover what the editor can offer for this font: stylistic sets and variation axes.
  // A HarfBuzz failure only omits the metadata; copying the font still succeeds.
  let inspection: ReturnType<typeof inspectFont> | null = null;
  try {
    const hb = await import('harfbuzzjs?calligraphy=1');
    inspection = inspectFont(hb, data);
  } catch (e) {
    console.warn('[calligraphy] could not inspect imported font:', e);
  }
  const font: CalligraphyFont = {
    id: workspaceFontId(family),
    family,
    labelAr: opts.labelAr.trim() || family,
    script: opts.script,
    file: base,
    features: inspection?.features.length ? inspection.features : undefined,
    axes: inspection?.axes.length ? inspection.axes : undefined,
    coverage: inspection?.coverage,
    unitsPerEm: inspection?.unitsPerEm,
    stretch: opts.stretch ?? (opts.script === 'nastaliq' || opts.script === 'kufi' ? 'none' : 'tatweel'),
    licence: opts.licence?.trim() || 'user',
    workspace: true,
  };
  // validate before copying, so a bad label/script does not leave an orphan file
  const errors = validateFont(font);
  if (errors.length) throw new Error(errors[0]);
  const rel = await importFontFile(fileName, data);
  font.file = rel.replace(/^fonts\//, '');
  // keep entries whose FontFace failed to load; only this id is replaced
  const existingJson = await readCalligraphyFile();
  const current = parseCalligraphyFile(existingJson).fonts;
  const others = current.filter((f) => f.id !== font.id);
  await writeCalligraphyFile(serializeCalligraphyFile([...others, font]));
  const problems = await reloadWorkspaceFonts();
  if (problems.length) console.warn('[calligraphy] calligraphy.json:', problems);
  return font;
}

/** Remove a workspace font from calligraphy.json and the fonts folder. */
export async function removeWorkspaceFont(id: string): Promise<string[]> {
  const parsed = parseCalligraphyFile(await readCalligraphyFile());
  const font = parsed.fonts.find((f) => f.id === id);
  if (!font) throw new Error(t('calligraphy.fontNotInWorkspace'));
  await writeCalligraphyFile(serializeCalligraphyFile(parsed.fonts.filter((f) => f.id !== id)));
  try {
    await removeFontFile(font.file);
  } catch (e) {
    console.warn(`[calligraphy] could not remove ${font.file}:`, e);
  }
  return reloadWorkspaceFonts();
}
