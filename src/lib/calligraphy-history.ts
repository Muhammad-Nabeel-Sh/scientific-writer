/**
 * Workspace composition history: `{workspace}/calligraphy-history.json`.
 * The pure format lives in `$lib/calligraphy/history`; this module only adds
 * workspace-scoped file access for the dialog.
 */
import { isTauri } from '@tauri-apps/api/core';
import { readCalligraphyHistoryFile, writeCalligraphyHistoryFile } from './fs';
import { parseHistoryFile, serializeHistoryFile, type CalligraphyHistoryEntry } from './calligraphy/history';
import { t } from './i18n';

export interface LoadedHistory {
  entries: CalligraphyHistoryEntry[];
  problems: string[];
}

export async function loadCalligraphyHistory(): Promise<LoadedHistory> {
  if (!isTauri()) return { entries: [], problems: [] };
  let json: string | null;
  try {
    json = await readCalligraphyHistoryFile();
  } catch (e) {
    return { entries: [], problems: [`${t('calligraphy.historyReadFailed')}: ${e instanceof Error ? e.message : e}`] };
  }
  return parseHistoryFile(json);
}

export async function saveCalligraphyHistory(entries: CalligraphyHistoryEntry[]): Promise<void> {
  await writeCalligraphyHistoryFile(serializeHistoryFile(entries));
}
