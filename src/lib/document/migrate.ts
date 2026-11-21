/**
 * Migrating a Markdown workspace to documents (M7), and back.
 *
 * - `planMigration` is the dry run: for each note, how many blocks it has,
 *   which of them stay protected (Markdown the editor shows rendered and does
 *   not model), and notes that cannot be read. Nothing is written.
 * - `migrateWorkspace` writes `{id}.swdoc.json` for every note (its
 *   `{id}.review.json` comments inside it), checks each document renders as
 *   its Markdown did, then moves the `.md` and `.review.json` files into
 *   `.backups/markdown-YYYYMMDD-HHMM/` — moved, never deleted — and marks the
 *   workspace native. A note that fails is left as Markdown and reported.
 * - `restoreMarkdownWorkspace` puts the Markdown files back (the documents'
 *   current text where a note changed or was added since), for one release
 *   cycle after the migration.
 *
 * The file operations are passed in (fs.ts gives the Tauri ones), so the
 * whole procedure is tested against an in-memory workspace.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { renderDocument } from '$lib/markdown';
import { importMarkdown, exportMarkdown, documentMeta } from './convert';
import { serializeDocument, parseDocumentFile, DOCUMENT_EXT } from './format';

export interface MigrationIO {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  copy(src: string, dest: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  list(dir: string): Promise<string[]>;
}

export interface NoteRef {
  id: string;
  name: string;
}

export interface NotePlan {
  id: string;
  name: string;
  blocks: number;
  /** Kinds of the blocks that stay protected (shown rendered, edited as Markdown). */
  protected: string[];
  comments: number;
  /** Already a document. */
  done?: boolean;
  error?: string;
}

export interface MigrationReport {
  notes: NotePlan[];
  /** Where the Markdown files went (migrateWorkspace). */
  backupDir?: string;
  migrated: number;
  failed: number;
}

const FORMAT_FILE = 'document-format.json';

function protectedKinds(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === 'raw_block' && n.attrs.kind !== 'footnote_block' && n.attrs.kind !== 'frontmatter') out.push(String(n.attrs.kind));
    return true;
  });
  return out;
}

async function readComments(io: MigrationIO, path: string): Promise<unknown[]> {
  if (!(await io.exists(path))) return [];
  try {
    const c = JSON.parse(await io.read(path))?.comments;
    return Array.isArray(c) ? c : [];
  } catch {
    return [];
  }
}

export async function planMigration(dir: string, notes: NoteRef[], io: MigrationIO): Promise<MigrationReport> {
  const out: NotePlan[] = [];
  for (const n of notes) {
    const plan: NotePlan = { id: n.id, name: n.name, blocks: 0, protected: [], comments: 0 };
    try {
      if (await io.exists(`${dir}/${n.id}${DOCUMENT_EXT}`)) {
        plan.done = true;
      } else if (await io.exists(`${dir}/${n.id}.md`)) {
        const doc = importMarkdown(await io.read(`${dir}/${n.id}.md`));
        plan.blocks = doc.childCount;
        plan.protected = protectedKinds(doc);
        plan.comments = (await readComments(io, `${dir}/${n.id}.review.json`)).length;
      } else {
        plan.done = true; // an empty page: nothing to convert
      }
    } catch (e) {
      plan.error = e instanceof Error ? e.message : String(e);
    }
    out.push(plan);
  }
  return { notes: out, migrated: 0, failed: out.filter((p) => p.error).length };
}

const stamp = (d: Date) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;

export async function migrateWorkspace(dir: string, notes: NoteRef[], io: MigrationIO, now = new Date()): Promise<MigrationReport> {
  const report = await planMigration(dir, notes, io);
  const backupDir = `${dir}/.backups/markdown-${stamp(now)}`;
  await io.mkdir(backupDir);
  report.backupDir = backupDir;
  for (const plan of report.notes) {
    if (plan.done || plan.error) continue;
    const md = `${dir}/${plan.id}.md`;
    const reviewPath = `${dir}/${plan.id}.review.json`;
    try {
      const markdown = await io.read(md);
      const comments = await readComments(io, reviewPath);
      const file = serializeDocument(importMarkdown(markdown), documentMeta(markdown), comments.length ? { comments } : undefined);
      // the document must say what the note said: same HTML once rendered
      const back = parseDocumentFile(file);
      if (renderDocument(exportMarkdown(back.doc), {}).html !== renderDocument(markdown, {}).html)
        throw new Error('the converted document does not render as the note did');
      await io.write(`${dir}/${plan.id}${DOCUMENT_EXT}`, file);
      await io.copy(md, `${backupDir}/${plan.id}.md`);
      await io.remove(md);
      if (await io.exists(reviewPath)) {
        await io.copy(reviewPath, `${backupDir}/${plan.id}.review.json`);
        await io.remove(reviewPath);
      }
      report.migrated++;
    } catch (e) {
      plan.error = e instanceof Error ? e.message : String(e);
      report.failed++;
      // nothing half-done: the Markdown note stays where it was
      if ((await io.exists(md)) && (await io.exists(`${dir}/${plan.id}${DOCUMENT_EXT}`))) await io.remove(`${dir}/${plan.id}${DOCUMENT_EXT}`);
    }
  }
  await io.write(
    `${dir}/${FORMAT_FILE}`,
    JSON.stringify({ format: 'native', version: 1, migratedAt: now.toISOString(), backup: backupDir.slice(dir.length + 1) }, null, 2) + '\n',
  );
  return report;
}

/** The migration's backup folder, if the workspace was migrated (not created native). */
export async function migrationBackup(dir: string, io: MigrationIO): Promise<string | null> {
  const path = `${dir}/${FORMAT_FILE}`;
  if (!(await io.exists(path))) return null;
  try {
    const v = JSON.parse(await io.read(path));
    return v?.format === 'native' && typeof v.backup === 'string' ? `${dir}/${v.backup}` : null;
  } catch {
    return null;
  }
}

/**
 * Back to Markdown: every note becomes `{id}.md` again with its current text
 * (so edits made since the migration are kept), comments to `{id}.review.json`;
 * the documents move into the backup folder. The workspace is Markdown again.
 */
export async function restoreMarkdownWorkspace(dir: string, notes: NoteRef[], io: MigrationIO, now = new Date()): Promise<MigrationReport> {
  const backupDir = `${dir}/.backups/documents-${stamp(now)}`;
  await io.mkdir(backupDir);
  const out: NotePlan[] = [];
  let migrated = 0;
  for (const n of notes) {
    const plan: NotePlan = { id: n.id, name: n.name, blocks: 0, protected: [], comments: 0 };
    const docPath = `${dir}/${n.id}${DOCUMENT_EXT}`;
    try {
      if (await io.exists(docPath)) {
        const loaded = parseDocumentFile(await io.read(docPath));
        await io.write(`${dir}/${n.id}.md`, exportMarkdown(loaded.doc));
        if (loaded.review?.comments.length) {
          await io.write(`${dir}/${n.id}.review.json`, JSON.stringify({ version: 1, comments: loaded.review.comments }, null, 2) + '\n');
          plan.comments = loaded.review.comments.length;
        }
        plan.blocks = loaded.doc.childCount;
        await io.copy(docPath, `${backupDir}/${n.id}${DOCUMENT_EXT}`);
        await io.remove(docPath);
        migrated++;
      } else plan.done = true;
    } catch (e) {
      plan.error = e instanceof Error ? e.message : String(e);
    }
    out.push(plan);
  }
  if (await io.exists(`${dir}/${FORMAT_FILE}`)) {
    await io.copy(`${dir}/${FORMAT_FILE}`, `${backupDir}/${FORMAT_FILE}`);
    await io.remove(`${dir}/${FORMAT_FILE}`);
  }
  return { notes: out, backupDir, migrated, failed: out.filter((p) => p.error).length };
}
