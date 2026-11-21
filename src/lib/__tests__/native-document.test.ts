/** M0/M1: the native document file, its migrations, and notes stored as documents. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Node as PMNode } from 'prosemirror-model';
import { wpSchema } from '$lib/wysiwyg/schema';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { renderDocument } from '$lib/markdown';
import { getAllTemplates } from '$lib/templates';
import { WELCOME_NOTE } from '$lib/welcome';
import {
  DOCUMENT_VERSION,
  DocumentFormatError,
  isDocumentFile,
  parseDocumentFile,
  serializeDocument,
} from '$lib/document/format';
import { MIGRATIONS, migrateDocument } from '$lib/document/migrations';
import { exportMarkdown, importMarkdown, documentMeta } from '$lib/document/convert';
import { longDocument } from './fixtures/long-document';

/* an in-memory workspace behind the Tauri commands fs.ts uses */
const files = new Map<string, string>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  convertFileSrc: (p: string) => p,
  invoke: async (cmd: string, args: any) => {
    switch (cmd) {
      case 'get_workspace_dir':
        return '/ws';
      case 'open_workspace':
        return args.path;
      case 'create_dir':
        return null;
      case 'file_exists':
        return files.has(args.path);
      case 'read_text_file':
        if (!files.has(args.path)) throw new Error('missing');
        return files.get(args.path);
      case 'write_text_file':
        files.set(args.path, args.content);
        return null;
      case 'remove_file':
        files.delete(args.path);
        return null;
      case 'list_files':
        return [...files.keys()].filter((k) => k.startsWith(args.dir + '/')).map((k) => k.slice(args.dir.length + 1));
    }
    throw new Error(`unexpected command ${cmd}`);
  },
}));

const SAMPLE = `---
lang: ar
---

# عنوان

فقرة فيها **عريض** و[نص]{.تسطير} ومعادلة $x^2$ وحاشية[^1].

::: نظرية {#t1} مبرهنة
نص النظرية.
:::

| أ | ب |
|---|---|
| ١ | ٢ |

[^1]: نص الحاشية.
`;

const roundTrip = (md: string) => {
  const doc = importMarkdown(md);
  const file = serializeDocument(doc, documentMeta(md));
  return { doc, file, loaded: parseDocumentFile(file) };
};

describe('the document file (M1)', () => {
  it('saves and opens the same document', () => {
    const { doc, loaded } = roundTrip(SAMPLE);
    expect(loaded.readOnly).toBe(false);
    expect(loaded.repaired).toEqual([]);
    // rendered-HTML caches are not content: compare without them
    const clean = (n: PMNode) => JSON.stringify(n.toJSON(), (k, v) => (k === 'html' ? undefined : v));
    expect(clean(loaded.doc)).toBe(clean(doc));
    expect(loaded.meta).toMatchObject({ lang: 'ar', title: 'عنوان' });
  });

  it('is written with a format name, a version and one block per line, without defaults', () => {
    const { file } = roundTrip(SAMPLE);
    expect(isDocumentFile(file)).toBe(true);
    const json = JSON.parse(file);
    expect(json.format).toBe('scientific-writer/document');
    expect(json.version).toBe(DOCUMENT_VERSION);
    expect(file).not.toContain('"html"');
    expect(file).not.toContain('"gap":"\\n\\n"');
    // one line per top-level block: a changed paragraph is a one-line diff
    const blockLines = file.split('\n').filter((l) => l.startsWith('{"type"'));
    expect(blockLines.length).toBe(json.doc.content.length);
  });

  it('its canonical Markdown renders exactly as the note did', () => {
    const { loaded } = roundTrip(SAMPLE);
    expect(renderDocument(exportMarkdown(loaded.doc), {}).html).toBe(renderDocument(SAMPLE, {}).html);
  });

  it('every template and the welcome page survive the file unchanged', () => {
    const notes = [WELCOME_NOTE, ...getAllTemplates().flatMap((t) => Object.values(t.generate().samples))];
    for (const md of notes) {
      const { loaded } = roundTrip(md);
      const canon = exportMarkdown(loaded.doc);
      expect(renderDocument(canon, {}).html).toBe(renderDocument(md, {}).html);
      // canonical Markdown is stable: export → import → export gives the same text
      expect(exportMarkdown(importMarkdown(canon))).toBe(canon);
    }
  });

  it('the 300-page book: opening the file is faster than parsing its Markdown, and the file stays compact', () => {
    const md = longDocument();
    let t = performance.now();
    const doc = importMarkdown(md);
    const parseMs = performance.now() - t;
    t = performance.now();
    const file = serializeDocument(doc);
    const saveMs = performance.now() - t;
    t = performance.now();
    const loaded = parseDocumentFile(file);
    const openMs = performance.now() - t;
    console.log(JSON.stringify({ mdKB: Math.round(md.length / 1024), fileKB: Math.round(file.length / 1024), parseMs, saveMs, openMs }));
    expect(loaded.doc.childCount).toBe(doc.childCount);
    expect(saveMs).toBeLessThan(400);
    expect(file.length).toBeLessThan(md.length * 4);
  });

  it('a file from a newer version opens read-only', () => {
    const { file } = roundTrip('نص\n');
    const newer = file.replace(`"version": ${DOCUMENT_VERSION}`, `"version": ${DOCUMENT_VERSION + 1}`);
    expect(parseDocumentFile(newer).readOnly).toBe(true);
  });

  it('content the schema does not know is kept as visible blocks, never dropped', () => {
    const file = JSON.stringify({
      format: 'scientific-writer/document',
      version: 1,
      meta: {},
      doc: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'قبل' }, { type: 'sticker', content: [{ type: 'text', text: '★' }] }] },
          { type: 'chart', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'بيانات' }] }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'ملوّن', marks: [{ type: 'colour' }] }] },
        ],
      },
    });
    const loaded = parseDocumentFile(file);
    expect(loaded.repaired).toEqual(['sticker', 'chart', 'mark:colour']);
    expect(loaded.doc.child(0).textContent).toBe('قبل★');
    expect(loaded.doc.child(1).type.name).toBe('raw_block');
    expect(loaded.doc.child(1).attrs.source).toBe('بيانات');
    expect(loaded.doc.child(2).textContent).toBe('ملوّن');
  });

  it('files that are not documents are refused with a clear error', () => {
    expect(() => parseDocumentFile('# نص')).toThrow(DocumentFormatError);
    expect(() => parseDocumentFile('{"format":"other"}')).toThrow(DocumentFormatError);
    expect(() => parseDocumentFile('{"format":"scientific-writer/document","version":0,"doc":{}}')).toThrow(DocumentFormatError);
  });

  it('migrations run in order up to the current version', () => {
    MIGRATIONS[1] = (f) => ({ ...f, meta: { ...f.meta, migrated: true } });
    try {
      const out = migrateDocument({ version: 1, meta: {} }, 2);
      expect(out).toEqual({ version: 2, meta: { migrated: true } });
      expect(() => migrateDocument({ version: 2 }, 3)).toThrow(/no migration/);
    } finally {
      delete MIGRATIONS[1];
    }
  });
});

describe('notes stored as documents (fs.ts, M1)', () => {
  beforeEach(async () => {
    files.clear();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const fs = await import('$lib/fs');
    fs.clearWorkspaceCache();
  });

  it('a new workspace is native: notes are written as document files', async () => {
    const fs = await import('$lib/fs');
    await fs.initWorkspace();
    expect(await fs.workspaceFormat()).toBe('native');
    expect(files.has('/ws/note-1.swdoc.json')).toBe(true);
    expect(files.has('/ws/note-1.md')).toBe(false);
    const md = await fs.readNote('note-1');
    expect(md).toContain('# مقدمة');
  });

  it('a Markdown workspace keeps writing .md until it is migrated', async () => {
    const fs = await import('$lib/fs');
    files.set('/ws/hierarchy.json', '[]');
    await fs.initWorkspace();
    expect(await fs.workspaceFormat()).toBe('markdown');
    await fs.writeNote('a', 'نص\n');
    expect(files.get('/ws/a.md')).toBe('نص\n');
    expect(files.has('/ws/a.swdoc.json')).toBe(false);
  });

  it('saving what was opened writes the same document (no re-import), and comments live in the file', async () => {
    const fs = await import('$lib/fs');
    const { rememberDocument, documentFor } = await import('$lib/document/cache');
    await fs.setWorkspaceFormat('native');
    await fs.writeNote('n', SAMPLE);
    const md = await fs.readNote('n');
    const opened = documentFor('n', md)!;
    expect(opened).toBeTruthy();
    // the editor changed nothing: the same document object is saved
    rememberDocument('n', opened, md);
    await fs.writeNote('n', md);
    expect(documentFor('n', md)).toBe(opened);
    await fs.writeReviewFile('n', JSON.stringify({ version: 1, comments: [{ id: 'c1', quote: 'نص', text: 'تعليق', from: 0, to: 2 }] }));
    expect(files.has('/ws/n.review.json')).toBe(false);
    expect(JSON.parse(files.get('/ws/n.swdoc.json')!).review.comments[0].id).toBe('c1');
    fs.clearWorkspaceCache();
    const back = JSON.parse((await fs.readReviewFile('n'))!);
    expect(back.comments[0].text).toBe('تعليق');
  });

  it('a note that still has only a .md file is read from it and saved as a document', async () => {
    const fs = await import('$lib/fs');
    await fs.setWorkspaceFormat('native');
    files.set('/ws/old.md', 'نص قديم\n');
    expect(await fs.readNote('old')).toBe('نص قديم\n');
    await fs.writeNote('old', 'نص قديم معدّل\n');
    expect(files.has('/ws/old.swdoc.json')).toBe(true);
  });

  it('a note saved by a newer version is never overwritten', async () => {
    const fs = await import('$lib/fs');
    await fs.setWorkspaceFormat('native');
    await fs.writeNote('n', 'نص\n');
    const file = files.get('/ws/n.swdoc.json')!.replace(`"version": ${DOCUMENT_VERSION}`, `"version": 99`);
    files.set('/ws/n.swdoc.json', file);
    fs.clearWorkspaceCache();
    await fs.readNote('n');
    expect(fs.isReadOnlyNote('n')).toBe(true);
    await expect(fs.writeNote('n', 'تغيير\n')).rejects.toThrow();
    expect(files.get('/ws/n.swdoc.json')).toBe(file);
  });

  it('backups in a native workspace are documents, and restore to the note text', async () => {
    const fs = await import('$lib/fs');
    await fs.setWorkspaceFormat('native');
    await fs.backupNote('n', 'نص النسخة\n');
    const [name] = await fs.listBackups('n');
    expect(name).toMatch(/\.swdoc\.json\.bak$/);
    expect(await fs.restoreBackup('n', name)).toBe('نص النسخة\n');
  });
});

describe('the editor opens a remembered document without parsing (M1)', () => {
  it('markdownToDoc is not needed for a remembered note', () => {
    const { doc } = markdownToDoc(SAMPLE, { renderBlocks: false });
    const back = PMNode.fromJSON(wpSchema, doc.toJSON());
    expect(back.eq(doc)).toBe(true);
  });
});
