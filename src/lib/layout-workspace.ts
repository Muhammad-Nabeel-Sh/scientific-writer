/**
 * The project's layout (`{workspace}/layout.json`, Phase 8 F5): which preset
 * it uses, its page/style overrides and the presets the user saved. Loaded
 * on workspace init; the `projectLayout` store drives the Publisher view and
 * every export. Kept out of `$lib/layout` so that module stays Tauri-free.
 */
import { writable, get } from 'svelte/store';
import { readLayoutFile, writeLayoutFile } from './fs';
import {
  DEFAULT_PRESET,
  getLayout,
  registerLayout,
  unregisterLayout,
  listLayouts,
  validatePageLayout,
  validateStyle,
  defaultPageLayout,
  mergePageLayout,
  type ProjectLayout,
} from './layout';

export const projectLayout = writable<ProjectLayout>({ preset: DEFAULT_PRESET });

/**
 * Parse and check layout.json. Invalid parts are dropped (and reported), the
 * rest is kept, so one bad override never loses the project's choice.
 */
export function parseProjectLayout(json: string | null): { layout: ProjectLayout; problems: string[] } {
  const problems: string[] = [];
  if (!json) return { layout: { preset: DEFAULT_PRESET }, problems };
  let raw: Partial<ProjectLayout>;
  try {
    raw = JSON.parse(json);
  } catch {
    return { layout: { preset: DEFAULT_PRESET }, problems: ['layout.json ليس JSON صالحًا'] };
  }
  const layout: ProjectLayout = { preset: typeof raw.preset === 'string' ? raw.preset : DEFAULT_PRESET };
  if (raw.page && typeof raw.page === 'object') {
    const e = validatePageLayout(mergePageLayout(defaultPageLayout(), raw.page));
    if (e.length) problems.push(...e.map((m) => `layout.json: ${m}`));
    else layout.page = raw.page;
  }
  if (Array.isArray(raw.styles)) {
    layout.styles = raw.styles.filter((s) => {
      const e = validateStyle(s);
      problems.push(...e.map((m) => `layout.json (${(s as { name?: string })?.name ?? '?'}): ${m}`));
      return e.length === 0;
    });
  }
  if (Array.isArray(raw.userPresets)) layout.userPresets = raw.userPresets.map((p) => ({ ...p, user: true }));
  return { layout, problems };
}

function applyUserPresets(layout: ProjectLayout): string[] {
  const problems: string[] = [];
  for (const p of listLayouts()) if (p.user) unregisterLayout(p.id);
  for (const p of layout.userPresets ?? []) {
    if (getLayout(p.id) && !getLayout(p.id)!.user) {
      problems.push(`التخطيط المحفوظ "${p.id}" يحمل معرّف تخطيط جاهز`);
      continue;
    }
    problems.push(...registerLayout(p).map((m) => `${p.id}: ${m}`));
  }
  if (!getLayout(layout.preset)) {
    problems.push(`التخطيط "${layout.preset}" غير موجود؛ استُخدم الافتراضي`);
    layout.preset = DEFAULT_PRESET;
  }
  return problems;
}

/** Re-read layout.json into the store. Returns problems to show the user. */
export async function reloadProjectLayout(): Promise<string[]> {
  let json: string | null = null;
  try {
    json = await readLayoutFile();
  } catch (e) {
    projectLayout.set({ preset: DEFAULT_PRESET });
    return [`تعذّرت قراءة layout.json: ${e instanceof Error ? e.message : e}`];
  }
  const { layout, problems } = parseProjectLayout(json);
  problems.push(...applyUserPresets(layout));
  projectLayout.set(layout);
  return problems;
}

/** Save the project's layout (store first, so the UI follows at once). */
export async function saveProjectLayout(next: ProjectLayout): Promise<void> {
  // presets saved by the user (PB5) are registered before the page uses them
  applyUserPresets(next);
  projectLayout.set(next);
  await writeLayoutFile(JSON.stringify(next, null, 2) + '\n');
}

/** Choose a preset for the project. */
export async function chooseLayoutPreset(id: string): Promise<void> {
  await saveProjectLayout({ ...get(projectLayout), preset: id });
}
