import { invoke, isTauri } from '@tauri-apps/api/core';
import type { TreeNode } from './stores';
import { DOCUMENT_EXT, isDocumentFile, parseDocumentFile, serializeDocument } from './document/format';
import { documentMeta, exportMarkdown, importMarkdown } from './document/convert';
import { cachedMarkdown, documentFor, forgetDocument, previousDocument, rememberDocument } from './document/cache';

let WORKSPACE_DIR: string;
let HIERARCHY_FILE: string;

const WORKSPACE_KEY = 'scientific_writer_workspace';

/**
 * The backend only lets the app touch folders the user has trusted (picked in
 * the native dialog or confirmed natively). A saved path that is no longer
 * trusted triggers that confirmation; if declined we fall back to the default.
 */
let resolving: Promise<string> | null = null;

export async function getWorkspaceDir(): Promise<string> {
  if (!isTauri()) {
    throw new Error('Tauri runtime not available. Run `npm run tauri dev` for the desktop app.');
  }
  if (WORKSPACE_DIR) return WORKSPACE_DIR;
  // Concurrent callers at startup share one resolution (one native prompt at most).
  if (!resolving) resolving = resolveWorkspaceDir().finally(() => { resolving = null; });
  return resolving;
}

async function resolveWorkspaceDir(): Promise<string> {
  {
    const saved = localStorage.getItem(WORKSPACE_KEY);
    let dir = '';
    if (saved) {
      try {
        dir = await invoke<string>('open_workspace', { path: saved });
      } catch (e) {
        console.warn('[workspace] saved workspace not opened:', e);
      }
    }
    if (!dir) {
      dir = await invoke<string>('get_workspace_dir');
      localStorage.setItem(WORKSPACE_KEY, dir);
    }
    await invoke('create_dir', { path: dir, recursive: true });
    await invoke('create_dir', { path: `${dir}/assets`, recursive: true });
    HIERARCHY_FILE = `${dir}/hierarchy.json`;
    WORKSPACE_DIR = dir;
  }
  return WORKSPACE_DIR;
}

export function clearWorkspaceCache() {
  WORKSPACE_DIR = '';
  FORMAT_FOR = '';
  forgetDocument();
  reviews.clear();
  readOnlyNotes.clear();
  resolving = null;
  HIERARCHY_FILE = '';
}

/** Native folder picker; the picked folder is trusted by the backend. */
export async function pickWorkspaceDir(): Promise<string | null> {
  return invoke<string | null>('pick_workspace');
}

/** Switch to `path`. Rejects if the user declines the native confirmation. */
export async function setWorkspaceDir(path: string): Promise<void> {
  const dir = await invoke<string>('open_workspace', { path });
  WORKSPACE_DIR = dir;
  HIERARCHY_FILE = `${WORKSPACE_DIR}/hierarchy.json`;
  localStorage.setItem(WORKSPACE_KEY, dir);
  path = dir;
  await invoke('create_dir', { path, recursive: true });
  await invoke('create_dir', { path: `${path}/assets`, recursive: true });
}


async function workspacePath(id: string): Promise<string> {
  const dir = await getWorkspaceDir();
  return `${dir}/${id}.md`;
}

/* ── Note format (docs/native-document-migration.md, M1/M7) ── */

/**
 * `{workspace}/document-format.json` says how the workspace stores notes:
 * `native` (`{id}.swdoc.json`, the document) or, without the file, Markdown
 * (`{id}.md`, as before). New workspaces are native; an existing one becomes
 * native when the user migrates it (M7).
 */
export type NoteFormat = 'native' | 'markdown';
const FORMAT_FILE = 'document-format.json';
let FORMAT_FOR = '';
let FORMAT: NoteFormat = 'markdown';

export async function workspaceFormat(): Promise<NoteFormat> {
  const dir = await getWorkspaceDir();
  if (FORMAT_FOR === dir) return FORMAT;
  let format: NoteFormat = 'markdown';
  try {
    const path = `${dir}/${FORMAT_FILE}`;
    if (await invoke<boolean>('file_exists', { path })) {
      const v = JSON.parse(await invoke<string>('read_text_file', { path }));
      if (v?.format === 'native') format = 'native';
    }
  } catch {
    /* unreadable: stay with Markdown (nothing is converted) */
  }
  FORMAT_FOR = dir;
  FORMAT = format;
  return format;
}

export async function setWorkspaceFormat(format: NoteFormat, extra: Record<string, unknown> = {}): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', {
    path: `${dir}/${FORMAT_FILE}`,
    content: JSON.stringify({ format, version: 1, ...extra }, null, 2) + '\n',
  });
  FORMAT_FOR = dir;
  FORMAT = format;
}

async function documentPath(id: string): Promise<string> {
  const dir = await getWorkspaceDir();
  return `${dir}/${id}${DOCUMENT_EXT}`;
}

/** Notes whose document file was written by a newer app: never overwritten. */
const readOnlyNotes = new Set<string>();
export const isReadOnlyNote = (id: string) => readOnlyNotes.has(id);

/** Review data kept with each document (written back with it). */
const reviews = new Map<string, { comments: unknown[] } | undefined>();

async function readDocumentFile(id: string): Promise<string | null> {
  const path = await documentPath(id);
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

/** Comments of a note kept in a `{id}.review.json` (Markdown workspaces, before migration). */
async function legacyReview(id: string): Promise<{ comments: unknown[] } | undefined> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${id}.review.json`;
  if (!(await invoke<boolean>('file_exists', { path }))) return undefined;
  try {
    const comments = JSON.parse(await invoke<string>('read_text_file', { path }))?.comments;
    return Array.isArray(comments) && comments.length ? { comments } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Open a note's document file: remember the document, return its Markdown.
 * Null when the note has no document file (yet).
 */
async function openDocument(id: string): Promise<string | null> {
  const text = await readDocumentFile(id);
  if (text === null) return null;
  const loaded = parseDocumentFile(text);
  if (loaded.readOnly) readOnlyNotes.add(id);
  else readOnlyNotes.delete(id);
  if (loaded.repaired.length) console.warn(`[document] ${id}: unknown content kept as blocks:`, loaded.repaired);
  reviews.set(id, loaded.review);
  const markdown = exportMarkdown(loaded.doc);
  rememberDocument(id, loaded.doc, markdown);
  return markdown;
}

async function writeDocument(id: string, markdown: string): Promise<void> {
  if (readOnlyNotes.has(id)) throw new Error('هذه الملاحظة محفوظة بإصدار أحدث من التطبيق؛ لم تُحفظ التعديلات.');
  // text edited outside the word processor: unchanged blocks keep their nodes (M6)
  const doc = documentFor(id, markdown) ?? importMarkdown(markdown, undefined, previousDocument(id));
  rememberDocument(id, doc, markdown);
  if (!reviews.has(id)) {
    // a note not opened in this session: keep the review data it already has
    try {
      const old = await readDocumentFile(id);
      reviews.set(id, old ? parseDocumentFile(old).review : await legacyReview(id));
    } catch {
      reviews.set(id, undefined);
    }
  }
  const content = serializeDocument(doc, documentMeta(markdown), reviews.get(id));
  await invoke('write_text_file', { path: await documentPath(id), content });
}

/** The document file a note would be saved as (the migration writes these, M7). */
export function documentFileFor(markdown: string, review?: { comments: unknown[] }): string {
  return serializeDocument(importMarkdown(markdown), documentMeta(markdown), review);
}

/* ── Auto-recovery backups ── */

async function getBackupDir(): Promise<string> {
  const dir = await getWorkspaceDir();
  const backupDir = `${dir}/.backups`;
  await invoke('create_dir', { path: backupDir, recursive: true });
  return backupDir;
}

export async function backupNote(id: string, content: string): Promise<void> {
  if (!content.trim()) return;
  const backupDir = await getBackupDir();
  const ts = Date.now();
  // a native workspace backs up the document (what restoring brings back)
  const native = (await workspaceFormat()) === 'native';
  const path = `${backupDir}/${id}_${ts}${native ? '.swdoc.json' : '.md'}.bak`;
  if (native) {
    const doc = documentFor(id, content) ?? importMarkdown(content);
    content = serializeDocument(doc, documentMeta(content), reviews.get(id));
  }
  await invoke('write_text_file', { path, content });
  // Keep only last 20 backups per note
  try {
    const backupDirPath = await getBackupDir();
    const list = await invoke<string[]>('list_files', { dir: backupDirPath });
    const noteBackups = list.filter(f => f.startsWith(id + '_')).sort();
    while (noteBackups.length > 20) {
      const old = noteBackups.shift()!;
      try { await invoke('remove_file', { path: `${backupDirPath}/${old}` }); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

export async function listBackups(noteId: string): Promise<string[]> {
  const backupDir = await getBackupDir();
  const list = await invoke<string[]>('list_files', { dir: backupDir });
  return list.filter(f => f.startsWith(noteId + '_')).sort().reverse();
}

/** A backup's note text (Markdown), whichever format it was saved in. */
export async function restoreBackup(noteId: string, backupFile: string): Promise<string> {
  const backupDir = await getBackupDir();
  const text = await invoke<string>('read_text_file', { path: `${backupDir}/${backupFile}` });
  return isDocumentFile(text) ? exportMarkdown(parseDocumentFile(text).doc) : text;
}

export async function deleteAssetFile(filename: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('remove_file', { path: `${dir}/assets/${filename}` });
}

export async function initWorkspace(workspacePath?: string): Promise<TreeNode[]> {
  let dir: string;
  if (workspacePath) {
    dir = workspacePath;
    HIERARCHY_FILE = `${dir}/hierarchy.json`;
  } else {
    dir = await getWorkspaceDir();
  }
  try {
    const content = await invoke<string>('read_text_file', { path: HIERARCHY_FILE });
    return JSON.parse(content) as TreeNode[];
  } catch {
    const defaultHierarchy: TreeNode[] = [
      {
        id: 'folder-a', name: 'Folder A', type: 'folder', expanded: true, children: [
          { id: 'note-1', name: 'Note1.md', type: 'note' },
          { id: 'note-2', name: 'Note2.md', type: 'note' },
          { id: 'note-4', name: 'مثال روابط.md', type: 'note' },
          { id: 'note-5', name: 'مستهدف الرابط.md', type: 'note' },
        ]
      },
      { id: 'folder-b', name: 'Folder B', type: 'folder' },
      { id: 'note-3', name: 'Note3.md', type: 'note' }
    ];
    await saveHierarchy(defaultHierarchy);
    // a new workspace stores its notes as documents (M1)
    await setWorkspaceFormat('native', { created: new Date().toISOString() });
    await writeNote('note-1', `# مقدمة\n\nهذا مثال على كتابة علمية عربية.\nيمكن استخدام Finite Element Analysis في دراسة الإجهادات.\n\n$$\nF = ma\n$$\n\n$$\n\\sigma = \\frac{F}{A}\n$$`);
    await writeNote('note-4', `# مثال الروابط\n\nهذه الصفحة تحتوي على [[مستهدف الرابط]] و[[Note2]].\n\nيمكنك النقر على الرابط للانتقال إلى الصفحة المستهدفة.`);
    await writeNote('note-5', `# مستهدف الرابط\n\nهذه الصفحة يستهدفها الرابط من [[مثال روابط]].\n\nعند عرض هذه الصفحة، ستظهر الروابط الواردة في اللوحة الجانبية.`);
    return defaultHierarchy;
  }
}

export async function saveHierarchy(nodes: TreeNode[]) {
  await invoke('write_text_file', {
    path: HIERARCHY_FILE,
    content: JSON.stringify(nodes, null, 2)
  });
}

/**
 * A note's text as the app shows it (Markdown). In a native workspace it comes
 * from the note's document; a note that still has only a `.md` file (made by
 * an older version) is read from it and saved as a document next time.
 * A document file that cannot be read throws (it is never overwritten).
 */
export async function readNote(id: string): Promise<string> {
  let native = false;
  try {
    native = (await workspaceFormat()) === 'native';
  } catch {
    return ''; // no workspace (the browser preview): as before, an empty note
  }
  if (native) {
    const md = await openDocument(id);
    if (md !== null) return md;
  }
  try {
    const path = await workspacePath(id);
    return await invoke<string>('read_text_file', { path });
  } catch {
    return '';
  }
}

export async function copyFile(src: string, dest: string): Promise<void> {
  await invoke('copy_file', { src, dest });
}

export async function writeNote(id: string, content: string) {
  if ((await workspaceFormat()) === 'native') return writeDocument(id, content);
  const path = await workspacePath(id);
  await invoke('write_text_file', { path, content });
}

export async function copyFileToAssets(
  workspace: string,
  fileName: string,
  data: number[],
): Promise<string> {
  return invoke<string>('copy_file_to_assets', { workspace, fileName, data });
}

export async function listAssets(workspace: string): Promise<string[]> {
  return invoke<string[]>('list_assets', { workspace });
}

export async function deleteNode(id: string) {
  forgetDocument(id);
  reviews.delete(id);
  for (const path of [await workspacePath(id), await documentPath(id)]) {
    if (await invoke<boolean>('file_exists', { path })) await invoke('remove_file', { path });
  }
}

export async function moveNote(oldId: string, newParentId: string) {
  // Simplified: just update hierarchy JSON. Actual file move handled by hierarchy sync.
}

export async function readBibliography(): Promise<string> {
  const dir = await getWorkspaceDir();
  try {
    return await invoke<string>('read_text_file', { path: `${dir}/references.bib` });
  } catch {
    return '';
  }
}

const BIB_TEMPLATE = `% references.bib — ملف المراجع العلمية
% أضف مراجعك هنا بصيغة BibTeX
% Add your references here in BibTeX format

% مثال - مقالة دورية / Journal article:
%@article{key2024,
%  author = {Last, First},
%  title = {Article Title},
%  journal = {Journal Name},
%  year = {2024},
%  volume = {10},
%  number = {2},
%  pages = {100--110}
%}

% مثال - كتاب / Book:
%@book{key2023,
%  author = {Last, First},
%  title = {Book Title},
%  publisher = {Publisher},
%  year = {2023}
%}

% مثال - مؤتمر / Conference paper:
%@inproceedings{key2022,
%  author = {Last, First},
%  title = {Paper Title},
%  booktitle = {Proceedings of the Conference},
%  year = {2022},
%  pages = {1--10}
%}
`;

export async function ensureBibliography(): Promise<string> {
  const content = await readBibliography();
  if (content) return content;
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/references.bib`, content: BIB_TEMPLATE });
  return BIB_TEMPLATE;
}

export async function writeBibliography(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/references.bib`, content });
}

/* ── Custom math symbols ({workspace}/math-symbols.json) ── */

const MATH_SYMBOLS_FILE = 'math-symbols.json';

/** Contents of the workspace's math-symbols.json, or null if it has none. */
export async function readMathSymbolsFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${MATH_SYMBOLS_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeMathSymbolsFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${MATH_SYMBOLS_FILE}`, content });
}

/* ── Calligraphy fonts ({workspace}/calligraphy.json + fonts/, CL1) ── */

const CALLIGRAPHY_FILE = 'calligraphy.json';

/** Contents of the workspace's calligraphy.json, or null if it has none. */
export async function readCalligraphyFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${CALLIGRAPHY_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeCalligraphyFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${CALLIGRAPHY_FILE}`, content });
}

/* ── Composition presets ({workspace}/calligraphy-presets.json) ── */

const CALLIGRAPHY_PRESETS_FILE = 'calligraphy-presets.json';

/** Contents of the workspace's calligraphy-presets.json, or null if it has none. */
export async function readCalligraphyPresetsFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${CALLIGRAPHY_PRESETS_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeCalligraphyPresetsFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${CALLIGRAPHY_PRESETS_FILE}`, content });
}

/* ── Composition history ({workspace}/calligraphy-history.json) ── */

const CALLIGRAPHY_HISTORY_FILE = 'calligraphy-history.json';

/** Contents of the workspace's calligraphy-history.json, or null if it has none. */
export async function readCalligraphyHistoryFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${CALLIGRAPHY_HISTORY_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeCalligraphyHistoryFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${CALLIGRAPHY_HISTORY_FILE}`, content });
}

/* ── Independent ornament library ({workspace}/ornaments.json, CL25) ── */

const ORNAMENTS_FILE = 'ornaments.json';

export async function readOrnamentsFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${ORNAMENTS_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeOrnamentsFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${ORNAMENTS_FILE}`, content });
}

/** Copy a TTF/OTF into `{workspace}/fonts/` (checked in Rust). Returns `fonts/<name>`. */
export async function importFontFile(fileName: string, data: Uint8Array): Promise<string> {
  const workspace = await getWorkspaceDir();
  return invoke<string>('import_workspace_font', { workspace, fileName, data: Array.from(data) });
}

/** The bytes of `{workspace}/fonts/<fileName>` (raw IPC, not a number array). */
export async function readFontFile(fileName: string): Promise<Uint8Array> {
  const workspace = await getWorkspaceDir();
  const data = await invoke<ArrayBuffer | number[]>('read_workspace_font', { workspace, fileName });
  return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data);
}

/** Remove a copied font file (best effort; the JSON entry is the source of truth). */
export async function removeFontFile(fileName: string): Promise<void> {
  const workspace = await getWorkspaceDir();
  await invoke('remove_file', { path: `${workspace}/fonts/${fileName}` });
}

/** `{workspace}/{note}.review.json`: comments on a note (Phase 8.2, ED4). */
export async function readReviewFile(noteId: string): Promise<string | null> {
  if ((await workspaceFormat()) === 'native' && (await readDocumentFile(noteId)) !== null) {
    // the comments live in the document file
    if (!reviews.has(noteId)) await openDocument(noteId);
    const r = reviews.get(noteId);
    return r ? JSON.stringify({ version: 1, ...r }) : null;
  }
  const dir = await getWorkspaceDir();
  const path = `${dir}/${noteId}.review.json`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeReviewFile(noteId: string, content: string): Promise<void> {
  if ((await workspaceFormat()) === 'native' && (await readDocumentFile(noteId)) !== null) {
    const comments = JSON.parse(content)?.comments;
    const review = Array.isArray(comments) && comments.length ? { comments } : undefined;
    const md = cachedMarkdown(noteId) ?? (await openDocument(noteId)) ?? '';
    reviews.set(noteId, review);
    await writeDocument(noteId, md);
    return;
  }
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${noteId}.review.json`, content });
}

/** `{workspace}/glossary.json`: preferred terms and their variants (ED5). */
export async function readGlossaryFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/glossary.json`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeGlossaryFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/glossary.json`, content });
}

/** `{workspace}/layout.json`: chosen layout preset, overrides, user presets (Phase 8, F5). */
const LAYOUT_FILE = 'layout.json';

export async function readLayoutFile(): Promise<string | null> {
  const dir = await getWorkspaceDir();
  const path = `${dir}/${LAYOUT_FILE}`;
  if (!(await invoke<boolean>('file_exists', { path }))) return null;
  return invoke<string>('read_text_file', { path });
}

export async function writeLayoutFile(content: string): Promise<void> {
  const dir = await getWorkspaceDir();
  await invoke('write_text_file', { path: `${dir}/${LAYOUT_FILE}`, content });
}

/* ── Workspace migration (M7): document/migrate.ts with the Tauri file commands ── */

export function workspaceIO(): import('./document/migrate').MigrationIO {
  return {
    exists: (path) => invoke<boolean>('file_exists', { path }),
    read: (path) => invoke<string>('read_text_file', { path }),
    write: (path, content) => invoke('write_text_file', { path, content }).then(() => {}),
    copy: (src, dest) => invoke('copy_file', { src, dest }).then(() => {}),
    remove: (path) => invoke('remove_file', { path }).then(() => {}),
    mkdir: (path) => invoke('create_dir', { path, recursive: true }).then(() => {}),
    list: (dir) => invoke<string[]>('list_files', { dir }),
  };
}

/** Forget what was read in the old format (after a migration or a restore). */
export function resetDocumentState(): void {
  FORMAT_FOR = '';
  forgetDocument();
  reviews.clear();
  readOnlyNotes.clear();
}
