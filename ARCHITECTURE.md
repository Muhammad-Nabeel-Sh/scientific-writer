# Architecture — Scientific Writer (الكاتب العلمي)

Arabic-first scholarly writing desktop app. A note is a **native document**
(`{id}.swdoc.json`, the word processor's ProseMirror document, see
`src/lib/document/` and docs/native-document-migration.md). Its canonical
Markdown is generated from it and never stored: the preview, the paged view,
the exporters and the Markdown view read that interchange form, so all of them
share one parser, one numbering pass and identical output. Workspaces made
before the migration keep `{id}.md` files until the user converts them.

## Stack

| Layer | Technology |
|---|---|
| Desktop shell | Tauri v2 (Rust in `src-tauri/`) |
| Frontend | SvelteKit 2, `@sveltejs/adapter-static` (SPA, SSR disabled) |
| Language | TypeScript (frontend), Rust (backend) |
| Bundler | Vite 6, dev server on port 1420 |
| Editor | CodeMirror 6 (`@codemirror/*`) |
| Markdown | markdown-it v14 + in-repo plugins (`src/lib/md/`) |
| Math | local KaTeX 0.17 instance + symbol registry (`src/lib/math/`) |
| Sanitising | DOMPurify (`src/lib/sanitize.ts`) |
| Search | custom note index, rusqlite FTS5 for dictionaries and hadith, fuse.js fallback |
| Arabic data | @umalqura/core (Hijri), 10 lexicons, 9 hadith books, embedded Qurʾān |
| Export | Pandoc (DOCX/ODT/EPUB/HTML), LaTeX, Typst, Markdown/DOCX AST exporters |

## Process layout

```
Svelte UI ── stores / fs.ts ── Tauri IPC ── Rust commands
   │                                            │
   ├─ markdown pipeline (parse → HTML/AST)      ├─ WorkspaceRegistry (trusted roots)
   ├─ CodeMirror editor (EditorApi)             ├─ note + asset I/O (atomic writes)
   ├─ PreviewBlocks (incremental preview)       ├─ dicts.sqlite (FTS5) / hunspell
   └─ publishing exporters                      └─ hadith.sqlite (FTS5) / JSON fallback
```

All file access is workspace-scoped. The webview cannot read arbitrary paths:
commands receive absolute paths and `WorkspaceRegistry::resolve()` rejects
anything outside a trusted root (after following symlinks/junctions). Trust is
granted only by Rust-side native UI (default app-data workspace, folder picker,
or native confirmation), and the trusted list lives in
`{appConfigDir}/trusted-workspaces.json`.

## Folder structure

```
src/
├── App.svelte                 three-panel shell + splash
├── routes/                    SPA entry (+layout.ts sets ssr = false)
├── components/
│   ├── Editor.svelte          toolbar + CodeMirror + insert bar + dialog host
│   ├── EditorToolbar.svelte
│   ├── CodeEditor.svelte
│   ├── EditorInsertBar.svelte
│   ├── EditorDialogs.svelte   one activeDialog store, focus handling
│   ├── Preview.svelte         incremental block preview
│   ├── HierarchyTree.svelte / TreeItem.svelte
│   ├── Outline.svelte / BacklinksPanel.svelte / Stats.svelte / Tabs.svelte
│   └── *Dialog.svelte         Quran, hadith, citation, equation, table, …
├── lib/
│   ├── stores.ts              Svelte stores + app state
│   ├── fs.ts                  Tauri IPC wrappers
│   ├── note-saver.ts / save-queue.ts
│   ├── markdown.ts            renderDocument / analyzeMarkdown / outline
│   ├── preview-blocks.ts      block-level DOM patching
│   ├── bidi.ts                first-strong-character direction
│   ├── frontmatter.ts         flat YAML metadata
│   ├── i18n/                  Arabic UI catalogue + t()
│   ├── editor/                cm.ts, commands.ts, diagnostics, math ranges/completions
│   ├── md/                    markdown-it parser, env, plugins, section numbering
│   ├── math/                  KaTeX instance, symbol registry, catalogs
│   ├── publishing/            AST, parsers, exporters, manuscript compiler
│   ├── templates/             project templates
│   └── __tests__/             Vitest suites and fixtures
└── src-tauri/
    ├── src/lib.rs             Tauri commands (22)
    ├── src/workspace.rs       trusted-root registry, path resolution
    ├── db/                    dicts.sqlite, hadith.sqlite (git-ignored, built locally)
    └── resources/             hunspell, reference.docx
```

## App shell and state

- `App.svelte` owns the three panels (hierarchy | editor | preview) and the
  splash screen.
- `stores.ts` holds the active note, hierarchy, tabs, dialogs, settings,
  `settledContent` (text after typing pauses) and `editorApi`.
- Saves go through `noteSaver` (`note-saver.ts` + `save-queue.ts`): a
  per-note debounced queue, flushed before note/workspace switches and on
  window close; failures surface as a toast. Text writes are atomic
  (temp file + rename) and recovery backups live in `{workspace}/.backups/`.
- Workspace hierarchy is `hierarchy.json`; notes are `{id}.md`.

## Editor

- `src/lib/editor/cm.ts` builds the CodeMirror 6 extensions:
  per-line direction from the first strong letter (formula TeX excluded),
  Markdown highlighting, LaTeX highlighting inside `$…$`/`$$…$$`, bidi
  isolates for formulas, native history, list continuation, `\` autocomplete
  from the symbol registry, and `@codemirror/lint` diagnostics for math
  warnings and spell-check results.
- `CodeEditor.svelte` keeps one `EditorState` (and undo history) per note.
- Components never touch the view: `$editorApi` exposes `insertAtCursor`,
  `appendText`, `replaceRange`, `replaceAll`, `scrollToLine`, selection and
  focus operations. Toolbar and keyboard commands live in
  `src/lib/editor/commands.ts`.
- Dialogs are opened with `activeDialog.set({ id })`; `EditorDialogs.svelte`
  renders one at a time, traps focus (`dialog-a11y.ts`) and returns focus to
  the editor on close.

## Markdown pipeline

`src/lib/md/parser.ts` builds the shared markdown-it instance:

1. `frontmatter.ts` strips an optional flat YAML header
   (`lang`, `number-sections`, title/author/date…) and keeps line numbers
   relative to the original text.
2. Core plugins number equations/figures/tables, resolve `[ref:…]`, apply
   digit style, first-strong direction, glosses and section numbering.
3. Renderer rules emit HTML with `dir` attributes, Arabic labels and generated
   numbers; KaTeX output is produced only through `$lib/math`.

`renderDocument(text, options)` returns HTML plus equations, figures, tables,
blocks, citations, warnings and `blockHtml` (one entry per top-level block, used
by the incremental preview). `analyzeMarkdown` returns the same metadata without
rendering. `renderMarkdown` is a thin HTML-only wrapper.

Front matter fields that change rendering: `lang` (`ar|en`), `direction`
(`rtl|ltr`), `number-sections` (`ar|en|none`). Explicit render options still
win for `digitStyle` and `labelLang`.

## Preview

`Preview.svelte` debounces renders (adaptive delay) and hands the block HTML to
`PreviewBlocks`, which sanitises and replaces only changed top-level blocks.
Long documents use `content-visibility` and `settledContent` drives the outline
and statistics so typing stays fast. Link clicks navigate notes/external URLs,
and math warnings are published to the editor diagnostics.

Every `{@html}` sink calls `sanitizeHtml()`; raw HTML in notes remains allowed
but sanitised.

## Publishing and export

- `publishing/document.ts#parseDocument()` runs the same parser as the preview
  and converts tokens to `DocumentModel` (AST in `publishing/ast.ts`).
- Exporters implement the `Exporter` interface: LaTeX (XeLaTeX/polyglossia),
  Typst, Pandoc Markdown, DOCX and Markdown. `exporter.ts` is the registry.
- `manuscript.ts` merges chapter notes into one AST with title page, TOC,
  figure/table lists, bibliography and global numbering.
- Pandoc export runs Rust-side (`export_pandoc`), is workspace-scoped, and is
  limited to `docx`, `odt`, `epub` and `html`; bibliography uses
  `references.bib`.

## Rust backend

`src-tauri/src/lib.rs` registers 22 commands:

- workspace: `get_workspace_dir`, `pick_workspace`, `open_workspace`
- file I/O: `list_files`, `read_text_file`, `read_binary_file`,
  `write_text_file`, `create_dir`, `remove_file`, `rename_file`,
  `file_exists`, `copy_file`, `export_pandoc`
- assets: `copy_file_to_assets`, `list_assets`
- hadith: `get_hadith_books`, `read_hadith_book`, `get_hadith_status`,
  `search_hadith`
- dictionary: `search_dictionary`, `list_dictionaries`
- spellcheck: `check_spelling`

Long-running work (Pandoc, dictionary/hadith search, spellcheck) runs on
`spawn_blocking`. SQLite connections are pooled in Tauri state
(`DictState`, `HadithState`).

Resource lookup uses `resource_path()`: bundled resources first, a repository
path in debug builds, never a user-controlled path. Bundled data: dictionaries,
optional hadith FTS database, hadith JSON fallback, Hunspell files and the
reference DOCX.

## Search and data

- **Notes:** `src/lib/search.ts` builds an in-memory index (diacritic-insensitive
  normalisation) for the global search dialog.
- **Dictionaries:** `db/dicts.sqlite` is built manually and queried through
  normalized FTS5 tables, with a `LIKE` fallback when the index is missing.
  `scripts/build-dict-fts.py --bench` rebuilds it.
- **Hadith:** `db/hadith.sqlite` holds the nine books plus an FTS5 index
  (`scripts/build-hadith-db.py`). `get_hadith_status` tells the UI whether it is
  available; without it the dialog falls back to loading the bundled JSON and
  fuse.js. Search normalises tashkeel and alif/ya/ta/waw variants.
- **Qurʾān:** embedded `src/lib/quran.json` (6236 verses) with surah/āyah search.

## Arabic typography and math

- Import math only from `$lib/math` (never `katex` directly); every render goes
  through `renderMath`. Custom symbols are validated and stored in
  `{workspace}/math-symbols.json`.
- `$$ … $$` is LTR math; `$$[rtl] … $$` is the experimental MathML/Katib Math
  path described in `docs/rtl-math-spike.md`.
- Kashida justification (`kashida.ts`), ligature settings, variable font axes
  and Arabic-Indic digits are preview settings; generated numbers follow the
  document language unless `digitStyle` is explicit.
- Section numbering is opt-in (`number-sections: ar`) and uses Arabic ordinals
  from `tafqit.ts` (الفصل الأول، المبحث الثاني…).

## Build and test

| Command | Purpose |
|---|---|
| `npm run dev` | Vite only (no Tauri IPC) |
| `npm run tauri dev` | full desktop app |
| `npm run check` | `svelte-kit sync` + `svelte-check` |
| `npm run test` | Vitest (unit, golden and fixture tests) |
| `npm run build` | static frontend build |
| `cargo test --lib` | Rust tests in `src-tauri/` |

Vitest fixtures include a ~79k-word document for preview performance. Rust tests
cover workspace security, path validation, atomic writes, spell-check
tokenisation and the dictionary/hadith FTS queries.

## Conventions

- Svelte 5 compatibility syntax: `$:`, `$store`, `on:event`,
  `createEventDispatcher`.
- Export names and UI text: Arabic labels through `src/lib/i18n/ar.ts`; content
  defaults inserted into notes stay in the editor commands.
- New dialogs use `dialog-a11y` for focus trapping, Escape and optional Enter
  confirmation.
- Never add a webview filesystem permission: every path goes through a Rust
  command and the workspace registry.
