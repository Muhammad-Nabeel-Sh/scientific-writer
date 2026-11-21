/**
 * Schema migrations of the document file (M1).
 *
 * `MIGRATIONS[n]` turns a version-n file into version n+1. Opening an older
 * file migrates it in memory; saving writes the current version. Add a step
 * here (and a test with an old file) whenever the schema changes in a way old
 * files cannot load as they are.
 */
type FileJson = Record<string, any>;

export const MIGRATIONS: Record<number, (file: FileJson) => FileJson> = {
  // 1 → 2: (none yet)
};

export function migrateDocument(file: FileJson, target: number): FileJson {
  let current = file;
  let v = Number(file.version);
  while (v < target) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`no migration from document version ${v}`);
    current = { ...step(current), version: v + 1 };
    v++;
  }
  return current;
}
