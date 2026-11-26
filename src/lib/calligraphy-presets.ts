/**
 * Workspace composition presets: `{workspace}/calligraphy-presets.json`.
 * The pure format lives in `$lib/calligraphy/presets`; this module adds the
 * workspace-scoped file access, so the dialog (and only the dialog) touches it.
 */
import { isTauri } from '@tauri-apps/api/core';
import { readCalligraphyPresetsFile, writeCalligraphyPresetsFile } from './fs';
import { parsePresetsFile, serializePresetsFile, type CalligraphyPreset } from './calligraphy/presets';
import { t } from './i18n';

export interface LoadedPresets {
  presets: CalligraphyPreset[];
  problems: string[];
}

/** Read the workspace's user presets; a missing file is an empty gallery. */
export async function loadWorkspacePresets(): Promise<LoadedPresets> {
  // the browser-only dev server has no workspace; an empty gallery is silent
  if (!isTauri()) return { presets: [], problems: [] };
  let json: string | null;
  try {
    json = await readCalligraphyPresetsFile();
  } catch (e) {
    return { presets: [], problems: [`${t('calligraphy.presetsReadFailed')}: ${e instanceof Error ? e.message : e}`] };
  }
  return parsePresetsFile(json);
}

/** Replace the workspace's user presets (built-ins are never written). */
export async function saveWorkspacePresets(presets: CalligraphyPreset[]): Promise<void> {
  await writeCalligraphyPresetsFile(serializePresetsFile(presets));
}
