/** M7: migrating a Markdown workspace to documents, and back. */
import { describe, it, expect } from 'vitest';
import { planMigration, migrateWorkspace, restoreMarkdownWorkspace, migrationBackup, type MigrationIO } from '$lib/document/migrate';
import { parseDocumentFile } from '$lib/document/format';
import { exportMarkdown } from '$lib/document/convert';
import { renderDocument } from '$lib/markdown';
import { getTemplate } from '$lib/templates';

function memoryIO(files: Map<string, string>): MigrationIO {
  return {
    exists: async (p) => files.has(p),
    read: async (p) => {
      if (!files.has(p)) throw new Error(`missing ${p}`);
      return files.get(p)!;
    },
    write: async (p, c) => void files.set(p, c),
    copy: async (a, b) => void files.set(b, files.get(a)!),
    remove: async (p) => void files.delete(p),
    mkdir: async () => {},
    list: async (d) => [...files.keys()].filter((k) => k.startsWith(d + '/')),
  };
}

const NOW = new Date(2026, 10, 21, 9, 5);

function workspace() {
  const files = new Map<string, string>();
  const thesis = getTemplate('thesis')!.generate().samples;
  const notes = Object.entries(thesis).map(([id, md], k) => {
    files.set(`/ws/${id}.md`, md);
    return { id, name: `ملاحظة ${k}` };
  });
  files.set(`/ws/${notes[0].id}.review.json`, JSON.stringify({ version: 1, comments: [{ id: 'c1', quote: 'x', text: 'ملاحظة', from: 0, to: 1 }] }));
  notes.push({ id: 'empty', name: 'فارغة' }); // a page never written
  return { files, notes, io: memoryIO(files) };
}

describe('workspace migration (M7)', () => {
  it('the dry run reports and writes nothing', async () => {
    const { files, notes, io } = workspace();
    const before = new Map(files);
    const plan = await planMigration('/ws', notes, io);
    expect(plan.notes.filter((n) => !n.done).length).toBe(notes.length - 1);
    expect(plan.notes[0].comments).toBe(1);
    expect(plan.failed).toBe(0);
    expect(files).toEqual(before);
  });

  it('converts every note, keeps the Markdown in .backups, moves comments in, marks the workspace native', async () => {
    const { files, notes, io } = workspace();
    const originals = new Map(notes.map((n) => [n.id, files.get(`/ws/${n.id}.md`)]));
    const report = await migrateWorkspace('/ws', notes, io, NOW);
    expect(report.failed).toBe(0);
    expect(report.migrated).toBe(notes.length - 1);
    expect(report.backupDir).toBe('/ws/.backups/markdown-20261121-0905');
    for (const n of notes.slice(0, -1)) {
      expect(files.has(`/ws/${n.id}.md`)).toBe(false);
      expect(files.get(`${report.backupDir}/${n.id}.md`)).toBe(originals.get(n.id));
      const doc = parseDocumentFile(files.get(`/ws/${n.id}.swdoc.json`)!).doc;
      // the document renders as the note did
      expect(renderDocument(exportMarkdown(doc), {}).html).toBe(renderDocument(originals.get(n.id)!, {}).html);
    }
    expect(parseDocumentFile(files.get(`/ws/${notes[0].id}.swdoc.json`)!).review?.comments).toHaveLength(1);
    expect(files.has(`/ws/${notes[0].id}.review.json`)).toBe(false);
    expect(JSON.parse(files.get('/ws/document-format.json')!).format).toBe('native');
    expect(await migrationBackup('/ws', io)).toBe(report.backupDir);
  });

  it('a note that cannot be converted stays Markdown and is reported', async () => {
    const { files, notes, io } = workspace();
    const failing: MigrationIO = { ...io, copy: async (a, b) => (a.endsWith(`${notes[1].id}.md`) ? Promise.reject(new Error('disk full')) : io.copy(a, b)) };
    const report = await migrateWorkspace('/ws', notes, failing, NOW);
    expect(report.failed).toBe(1);
    expect(report.notes[1].error).toBe('disk full');
    expect(files.has(`/ws/${notes[1].id}.md`)).toBe(true);
    expect(files.has(`/ws/${notes[1].id}.swdoc.json`)).toBe(false);
  });

  it('going back restores Markdown files with their current text and comments', async () => {
    const { files, notes, io } = workspace();
    await migrateWorkspace('/ws', notes, io, NOW);
    const report = await restoreMarkdownWorkspace('/ws', notes, io, NOW);
    expect(report.failed).toBe(0);
    expect(files.has('/ws/document-format.json')).toBe(false);
    for (const n of notes.slice(0, -1)) {
      expect(files.has(`/ws/${n.id}.md`)).toBe(true);
      expect(files.has(`/ws/${n.id}.swdoc.json`)).toBe(false);
    }
    expect(JSON.parse(files.get(`/ws/${notes[0].id}.review.json`)!).comments[0].id).toBe('c1');
  });
});
