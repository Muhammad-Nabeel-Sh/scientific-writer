/**
 * Workspace ornament library: `{workspace}/ornaments.json`. The pure format
 * lives in `$lib/calligraphy/ornaments-library`; only the dialog touches this.
 */
import { isTauri } from '@tauri-apps/api/core';
import { readOrnamentsFile, writeOrnamentsFile } from './fs';
import {
  parseOrnamentsFile,
  serializeOrnamentsFile,
  type OrnamentPreset,
} from './calligraphy/ornaments-library';
import { t } from './i18n';

export interface LoadedOrnaments {
  presets: OrnamentPreset[];
  problems: string[];
}

export async function loadWorkspaceOrnaments(): Promise<LoadedOrnaments> {
  if (!isTauri()) return { presets: [], problems: [] };
  let json: string | null;
  try {
    json = await readOrnamentsFile();
  } catch (e) {
    return {
      presets: [],
      problems: [
        `${t('calligraphy.ornamentsReadFailed')}: ${e instanceof Error ? e.message : e}`,
      ],
    };
  }
  return parseOrnamentsFile(json);
}

export async function saveWorkspaceOrnaments(presets: OrnamentPreset[]): Promise<void> {
  await writeOrnamentsFile(serializeOrnamentsFile(presets));
}
