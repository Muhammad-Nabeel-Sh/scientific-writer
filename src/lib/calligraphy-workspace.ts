/**
 * Loads the workspace's calligraphy fonts (`{workspace}/calligraphy.json`,
 * files in `{workspace}/fonts/`) into the font registry and the document's
 * FontFaceSet. Fonts are registered from their bytes (`new FontFace(…, bytes)`),
 * so the CSP's font-src needs no asset-protocol entry (docs/cl0-calligraphy-spike.md).
 * Kept out of `$lib/calligraphy` so that module stays free of Tauri calls.
 */
import { importFontFile, readCalligraphyFile, readFontFile, writeCalligraphyFile } from './fs';
import {
  applyWorkspaceFonts,
  fontByFamily,
  listFonts,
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
import { provideFontBytes } from './calligraphy/engine';

/** FontFaces this module added, so a workspace switch removes the old ones. */
let loadedFaces: FontFace[] = [];

async function addFace(font: CalligraphyFont): Promise<void> {
  const bytes = await readFontFile(font.file);
  const face = new FontFace(font.family, bytes);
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
  const font: CalligraphyFont = {
    id: workspaceFontId(family),
    family,
    labelAr: opts.labelAr.trim() || family,
    script: opts.script,
    file: '',
    stretch: opts.stretch ?? (opts.script === 'nastaliq' || opts.script === 'kufi' ? 'none' : 'tatweel'),
    licence: opts.licence?.trim() || 'user',
    workspace: true,
  };
  const rel = await importFontFile(fileName, data);
  font.file = rel.replace(/^fonts\//, '');
  const errors = validateFont(font);
  if (errors.length) throw new Error(errors[0]);
  const others = listFonts().filter((f) => f.workspace && f.id !== font.id);
  await writeCalligraphyFile(serializeCalligraphyFile([...others, font]));
  const problems = await reloadWorkspaceFonts();
  if (problems.length) console.warn('[calligraphy] calligraphy.json:', problems);
  return font;
}
