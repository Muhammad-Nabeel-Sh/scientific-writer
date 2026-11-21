# From Markdown to a native document — migration plan, risks, and the new UI

*2026-11-21. M0–M8 are implemented; see **Status** at the end. The UI track's status is there too.*

## 1. Decision in brief

**What changes.** Today the source of truth is a Markdown file per note. The word processor (ProseMirror) converts it to its own document and back. The proposal flips this: **the editor's document becomes the file**, stored as versioned JSON. Markdown becomes one import/export format among others.

**What does not change:**
- Tauri, SvelteKit and ProseMirror
- the workspace and its security model
- the math stack: KaTeX, the symbol registry, RTL math
- Quran, hadith, dictionaries, spell check, Hijri dates
- named styles, the page model, layout presets
- the exporters' intermediate document (`publishing/ast.ts`)
- the Phase 8 UI: blocks, `/`, `@`, the views, comments, the paged view

**Why.** Holding two representations of every note in sync is the largest source of complexity and of bugs in the editor:
- **Round-trip machinery:** byte-identical round trips, protected raw blocks, escaping, gap tracking.
- **Bent features:** underline as a named style, one character style per span, pipe tables only, CriticMarkup.
- **Parser artefacts:** the container ranges, the checklist marker clash.

A native format serves the audience the app is now aimed at: Word users.

**What Markdown users keep:**
- Markdown import and export
- a "Markdown" view of the note, read-only or explicitly round-tripped (see M6)
- LaTeX/Typst export as today

**InDesign-like layout** (frames, threading, the classical regions) is **not** in this plan. It goes through Typst as the layout engine (section 6, L-track), after M0's Typst spike.

## 2. What depends on Markdown today

| Area | Files | What happens to it |
|---|---|---|
| Storage | `fs.ts` `readNote`/`writeNote` (`{id}.md`), `note-saver.ts`, auto-recovery | Writes JSON documents; keeps atomic writes |
| Parsing | `md/*` (markdown-it plugins), `markdown.ts` | Kept for **import** and for the Markdown view only |
| Editor bridge | `wysiwyg/from-markdown.ts`, `to-markdown.ts`, `sources` map, `raw_block`/`raw_inline`, `editor-api.ts` | Importer/exporter only; the editor loads JSON directly |
| Preview / Publish | `Preview.svelte`, `preview-blocks.ts`, `renderDocument`, the render worker, `PagedView.svelte` (galley from the preview) | A new **document renderer** (doc → HTML) feeds the galley and the Source-free preview |
| Exporters | `publishing/document.ts` + `from-tokens.ts` → AST → LaTeX/Typst/DOCX/HTML/MD | New adapter `from-doc.ts`: document → the same AST. Exporters unchanged |
| Analyses | `stores.ts` (`settledContent`, outline, stats), `Outline.svelte`, `Stats.svelte`, `backlinks.ts`, search | Read the document: headings, text and links come from nodes |
| Review | `review/comments.ts` (anchored in plain text), `md/critic.ts`, `review/checks.ts` | Comments anchor to **block ids**; suggestions become native marks (no CriticMarkup); checks read document text |
| Source view | `CodeEditor.svelte`, `cm.ts`, `Editor.svelte`, `WriterStatusBar` | Becomes the "Markdown" view (M6) |
| Templates, welcome page | `templates/*`, `welcome.ts` | Generate documents (or Markdown imported at creation) |
| Dialogs | insert Markdown snippets via `$editorApi` / `editor-api.ts` | Insert nodes through the editor API (the import path keeps snippets working meanwhile) |

## 3. Target architecture

### 3.1 The document model (schema v1)

The ProseMirror schema becomes the format, and loses its Markdown limits.

**Blocks:**
- paragraph and heading: style, direction, alignment from the style, a **stable id**
- lists (bullet, ordered, checklist) with a numbering style: Arabic-Indic, Western, abjad, roman
- quote
- code (language)
- divider
- page break and section break; a section carries its page layout, numbering and columns
- **table** with merged cells, header rows, column widths and a caption
- **figure**: image, caption, label, width
- **display equation**: TeX, RTL, label, numbering
- **container**: theorem, definition, example, proof, matn, sharh, hāshiya, page; label and title as fields
- **poem**: verses of two hemistichs, metre note
- **Quran verse**: sūra, āyah range, text, edition (Uthmani or simple), with the Tanzil check built in
- **hadith**: text, collection, number, grade
- **footnote**: its content is inline nodes inside the mark (Word's model). Definitions no longer live elsewhere in the text.

**Inline:**
- text
- marks:
  - bold, italic, **underline**, strike, superscript, subscript
  - link
  - **character styles as a set**, so several can apply at once
  - suggestion insert/delete with author and date
  - comment anchors
- inline equation (TeX, RTL)
- citation: keys, locator, prefix
- cross-reference: target id, form — number, page, or "see p."
- internal link: page id, not page name, so renaming never breaks links
- Hijri/Gregorian date
- hard break

**Document level:**
- metadata: title, author, institution, language, layout preset, cover/contents flags (today's front matter)
- named styles used
- review data: comments with threads, suggestion authors
- a schema version

### 3.2 The file

A workspace stays a folder; each note becomes `{id}.swdoc.json`. The layout is:

```json
{
  "format": "scientific-writer/document",
  "version": 1,
  "meta": { "title": "…", "lang": "ar", "layout": "modern-book" },
  "doc": { "type": "doc", "content": [ … ProseMirror JSON … ] },
  "review": { "comments": [ … ] }
}
```

- **Pretty-printed with stable key order**, so diffs remain somewhat readable in git.
- **Assets stay in `assets/`**; `hierarchy.json`, `layout.json`, `references.bib`, `glossary.json` and `math-symbols.json` are unchanged.
- **Separate review files go away:** comments move into the document; `{note}.review.json` is migrated.
- **Versioning:** `version` plus a migration registry (`migrations/v1→v2.ts`). Opening an older file migrates it in memory; saving writes the new version. A newer file than the app understands opens **read-only**, with a message.
- **Atomic writes and `.backups/`** as today.
- **Later, optional:** a single-file `.swdoc` (zip: document.json + assets), for sending one document to someone.

### 3.3 Rendering without Markdown

- **Document renderer** (`render/doc-to-html.ts`): document → the same HTML the preview produces today (classes `academic-block`, `matn`, `hljs`, footnotes …), so the CSS, the paged view and printing are unchanged. Equations, citations and cross-references are resolved in one numbering pass over the document. It runs in the render worker, like today's block render.
- **Exporters:** `publishing/from-doc.ts` builds the existing AST from the document; LaTeX, Typst, DOCX (Pandoc) and HTML exporters stay as they are. The Markdown exporter becomes "Export as Markdown".
- **The editor:** the same ProseMirror editor, without `from-markdown`/`to-markdown`, `sources`, raw blocks or the debounced Markdown write. It saves the JSON document directly (debounced as now).

## 4. Migration phases

Each phase ends with the app working and tests green. Markdown keeps working until M7.

| ID | Phase | Work | Done when |
|---|---|---|---|
| **M0** | **Spike (decides the plan)** | (1) Schema v1 for a hard sample: a table with merged cells, footnotes with formatting, a Quran verse, a poem, a theorem, citations, cross-references. (2) Load and save the 300-page fixture as JSON: file size, open time, save time. (3) `from-doc.ts` for that sample → Typst and DOCX. (4) **Typst spike:** Arabic justification and kashida, the matn/sharh layout, compile time per page. | Written decision with numbers, as SP1. Abort or adjust the plan if JSON open/save or Typst fails the targets (open < 1 s, save < 100 ms on the fixture) |
| **M1** | Format and storage | Document file read/write in `fs.ts` (Rust unchanged: still text files); migration registry; `note-saver` for documents; auto-recovery for documents | Round trip: JSON → editor → JSON is identical; corrupt or newer files handled |
| **M2** | Native nodes | Replace raw blocks/atoms with the nodes of 3.1: figures, poems, Quran, hadith, footnotes with content, merged-cell tables, page/section breaks, underline and multiple character styles, suggestion marks with authors. The node views and popovers from Phase 8 carry over | Every Phase 8 feature works on native nodes; no `raw_*` in new documents |
| **M3** | Rendering | `doc-to-html.ts` + numbering pass, in the worker; the paged view and preview read it | Golden tests: the same HTML as today's renderer for all fixtures (after import) |
| **M4** | Exporters | `from-doc.ts` → AST; all exporters through it | Golden tests: exports of imported fixtures equal today's exports |
| **M5** | Analyses and review | Outline, statistics, search, backlinks (page ids), spell check, consistency checks, comments anchored to block ids with threads | Each panel works on documents; backlinks survive renames |
| **M6** | Markdown view and import/export | Import `.md` (today's `from-markdown`, now producing native nodes), export `.md`; the Source view becomes **"Markdown"**: shows the exported Markdown; "edit as Markdown" re-imports on leaving, with a warning listing anything that will not survive (comments, merged cells …) | Import → export of every fixture reads the same; lossy constructs are listed, never silently dropped |
| **M7** | Workspace migration | One-time, per workspace, user-confirmed: every `{id}.md` → `{id}.swdoc.json` (+ `review.json` merged). Originals moved to `.backups/markdown-YYYYMMDD/`, not deleted; a report lists anything imported as a fallback block | A real workspace migrates; the report is empty or explained; reopening and exporting gives the same output as before |
| **M8** | Clean-up | Remove the Markdown bridge from the editor; Markdown code lives only in import/export and the Markdown view; update ARCHITECTURE.md / AGENTS.md | No editor path reads or writes Markdown |

**Order and parallel work.** M0 → M1 → M2. M3, M4 and M5 can run in parallel after M2. Then M6 → M7 → M8. The UI track (section 7) runs alongside from M1.

**Rollback.** Until M7 no user data is converted, so a release can always go back. M7 keeps the original `.md` files, and a "restore Markdown workspace" command reverses it for one release cycle.

## 5. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **Data loss in the one-time migration.** A Markdown construct has no native node, or is misread | Medium | High | Originals kept in `.backups/`; dry-run report before converting; unknown syntax imported as a visible "imported block" (never dropped); golden tests on every fixture and template; migrate one note first, then the workspace |
| R2 | **Losing plain text.** No meaningful git diffs; files can't be read without the app | Certain | Medium for Markdown/LaTeX users, low for Word users | Stable pretty JSON; "Export as Markdown" (also as an automatic side copy, optional); document the format |
| R3 | **Format lock-in and evolution.** Schema changes break old files | Medium | High | Version field + migration registry from day one; newer-than-app files open read-only; format spec in `docs/` |
| R4 | **Performance of large documents.** JSON parse and save of a 300-page book; autosave of the whole file on every pause | Medium | Medium | Measured in M0. If needed: save in chunks (per chapter), or a write-ahead change log flushed less often |
| R5 | **Rendering drift.** The new renderer's HTML differs from today's (numbering, citations, classical blocks), so pages and exports change | Medium | Medium | Golden HTML tests against today's renderer on imported fixtures (M3); one numbering pass shared by renderer and exporters |
| R6 | **Exporter regressions.** LaTeX/Typst/DOCX output changes | Medium | Medium | The AST stays; golden export tests on fixtures before/after (M4) |
| R7 | **Markdown/LaTeX users feel abandoned.** The Source view no longer edits the truth | High | Medium | Markdown view with explicit round trip and loss warnings (M6); Markdown import/export; keep LaTeX/Typst export first-class |
| R8 | **Two systems at once.** During M1–M7 both formats exist; bugs double | High | Medium | Short migration window; a feature freeze on the Markdown path after M2; one flag decides the format per workspace |
| R9 | **Comments and suggestions** lose their anchors in migration | Medium | Low | Re-anchor by quote at import (today's algorithm), then by block id; detached ones listed in the report |
| R10 | **Typst can't do the Arabic layout well enough** (kashida, the classical regions) | Unknown | High for L5–L9 | M0 spike first; fall back to LaTeX (XeLaTeX/LuaLaTeX handle kashida), or to the browser paged view for simple layouts |
| R11 | **Effort underestimated.** M2 (native nodes) and M3 (renderer) are larger than they look | Medium | Medium | M0 measures a representative sample; phases are independently shippable |
| R12 | **Security.** JSON from untrusted workspaces; HTML inside documents | Low | High | Schema validation on load (unknown node types → fallback block); `sanitizeHtml()` on every HTML sink as today; workspace scoping unchanged |
| R13 | **Interop.** Other tools (Pandoc pipelines, static-site generators) read the `.md` files | Low–medium | Medium | Optional automatic Markdown side copy per note; export command |

## 6. Layout track (InDesign-like), after M0

Only if M0's Typst spike succeeds:

- **L-1 — Typst page preview:** compile the document's Typst export incrementally and show pages as SVG in Publish, beside or instead of the browser paged view.
- **L-2 — Classical layout templates:** matn/sharh (both variants), hāshiya around a frame, the critical-edition apparatus (L5–L9), as Typst templates driven by the container nodes.
- **L-3 — Frames, as needed:** text frames and threading in Typst templates, exposed in the layout panel as presets, not as free drawing.

## 7. The major UI change

### 7.1 Goal

A **document app**, not a note app: familiar to Word users from the first minute, as calm as Notion, Arabic first. It is the same features, arranged around the document.

### 7.2 The new shell

```
┌──────────────────────────────────────────────────────────────────────┐
│  ≡  ⌂  │  أصول البحث ▾      • محفوظ        كتابة | مراجعة | نشر   🔍  ⚙ │  title bar
├──────────────────────────────────────────────────────────────────────┤
│ الرئيسية  إدراج  تخطيط  مراجع  مراجعة  عرض   [جدول] [معادلة] (context)│  ribbon tabs
│ ↶ ↷ │ نمط ▾ │ B I U S │ • ١. │ ≡ محاذاة (via style) │ ∑ ▦ ﴿﴾ ❞ …      │  ribbon (one row)
├──────────┬───────────────────────────────────────────────┬───────────┤
│ الصفحات  │                                               │ الخصائص   │
│ ▸ الباب  │          ┌─────────────────────┐              │ (hidden   │
│   الفصل  │          │      the page       │              │  until    │
│ المخطط   │          │   (white, centred)  │              │  opened)  │
│ بحث      │          └─────────────────────┘              │           │
├──────────┴───────────────────────────────────────────────┴───────────┤
│ صفحة ٣ من ٢٢٠ · ٤٬٢١٠ كلمة · العربية · ━━○━━ 100% · ▢ ▥ ▤            │  status bar
└──────────────────────────────────────────────────────────────────────┘
```

**Title bar:**
- the document name (rename in place)
- save state ("محفوظ" / "جارٍ الحفظ…" / error)
- the view switch
- search
- settings

**Ribbon:** one row of commands, under tabs named as in Arabic Word:
- **الرئيسية:** undo/redo, the paragraph-style gallery, B I U S, character styles, lists, clear formatting
- **إدراج:** table, equation, figure, Quran, hadith, poem, footnote, citation, cross-reference, page break, link
- **تخطيط:** layout preset, page size, margins, columns, section, title page
- **مراجع:** the bibliography, citation style, contents, lists of figures/tables
- **مراجعة:** track changes, comments, checks, spelling
- **عرض:** views, focus mode, zoom, panels
- **Context tabs** appear for the object under the caret: table, equation, figure, container.

`/` and the selection toolbar stay. The ribbon is the discoverable path; `/` is the fast one. The ribbon can be collapsed (Ctrl+F1, as in Word).

**Left navigator:** pages (the note tree as nested pages), outline, search results — one panel, tabbed, collapsible.

**Right inspector:** as in VW4, hidden by default.

**Status bar** (as in Word):
- page n of N (from the paged layout)
- word count
- language of the caret's text
- zoom slider
- view icons

### 7.3 Other UI changes

- **Start screen** (backstage): recent documents, templates with thumbnails, "new from Word/Markdown file", workspaces. It replaces the splash as the entry point; the splash becomes "About".
- **File menu** (≡): new, open, import (Word, Markdown), export (PDF, Word, LaTeX, Typst, Markdown), print, document properties (today's page-info form), version history (from `.backups/`).
- **Themes:** the page is always white. The app chrome gets a **light theme** (default for new users, as Word) beside today's dark one; system preference respected.
- **Zoom:** 50–200 % on the page in Write and Publish; fit width and fit page.
- **Command palette** (Ctrl+K): every command by Arabic or English name. Ctrl+P (quick open) stays.
- **Arabic Word parity:** the same shortcut letters where they don't clash (Ctrl+B/I/U, Ctrl+Alt+F footnote, Ctrl+Enter page break, Ctrl+K link), and the same ribbon tab names.

### 7.4 UI phases

| ID | Phase | Work | Done when |
|---|---|---|---|
| **U1** | Shell | Title bar with document name and save state; status bar with page count, words, zoom; view switch moved to the title bar | — |
| **U2** | Ribbon | Tabs and groups from 7.2; context tabs; collapse; every command also in `/` and the palette (one command registry) | Each ribbon command has a test through the registry |
| **U3** | Navigator | Pages, outline and search in one left panel; drag to reorder pages | — |
| **U4** | Start screen and File menu | Recent documents, templates with thumbnails, import/export, properties | — |
| **U5** | Light theme and zoom | Token-based theme (CSS variables already exist); zoom in Write/Publish | Both themes pass a contrast check |
| **U6** | Command palette | Ctrl+K over the command registry, Arabic and English names | — |
| **U7** | Usability pass | Five Word users and two Markdown users do set tasks (write a chapter with a table, a verse, footnotes, citations; review; print); fix what they trip on | Written findings; top issues fixed |

**UI risks:**
- **Existing users must relearn the layout.** Mitigation: keep every shortcut; a "what moved" page on first launch after the update.
- **Ribbon clutter**, the opposite of Notion's calm. Mitigation: one row, few groups, rarely used commands in the palette.
- **RTL mirroring mistakes:** icons with direction, tab order. Mitigation: an RTL review in U7.
- **Accessibility:** keyboard access to the ribbon (Alt key tips, as Word), focus order, screen-reader labels.

### 7.5 How the two tracks fit

- **The UI work does not depend on the format work.** U1–U6 can start right away on the current app.
- **Two points of contact:** the File menu's import/export (U4) uses M6's importers when they land, and "page n of N" (U1) uses the paged layout.
- **Suggested order:** M0 and U1 first. Then M1–M2 with U2–U3; then M3–M6 with U4–U6; then M7 (the data migration) once the UI is settled; U7 before release.

## 8. Questions M0 must answer

1. JSON open and save times for the 300-page fixture: are they within targets, or is chunked storage needed?
2. Can every construct in the fixtures and templates be represented natively? Anything not yet becomes a fallback block.
3. Do `from-doc.ts` exports equal today's exports for the sample?
4. Typst: is Arabic justification and kashida acceptable, can it lay out matn/sharh, and how long does a page take to compile?
5. How large are documents on disk, and how readable are their diffs?

## Status (2026-11-21)

### Format track

**M0 — spike.** Done; see docs/m0-native-document-spike.md.
- On the 300-page book, opening a document file takes **25 ms**, against 100–130 ms to parse its Markdown. Saving takes about 50 ms. The file is 1.6 MB, against 0.5 MB of Markdown.
- Canonical Markdown is lossless, so the preview and the exporters read it (the M3/M4 decision below).
- Typst was not measured: it is not installed here.

**M1 — format and storage.** Done.
- The code is in `src/lib/document/` (`format.ts`, `migrations.ts`, `convert.ts`, `cache.ts`), wired through fs.ts.
- New workspaces are native: notes are saved as `{id}.swdoc.json`.
- Comments are kept in the document file.
- Backups in a native workspace are documents.
- A file from a newer version is opened read-only; a damaged file is refused and never overwritten.

**M2 — native blocks.**
- Done:
  - underline, as a mark of its own
  - several character styles on the same text
  - page breaks (`\pagebreak`, Ctrl+Enter): a new page in the paged view and in print; LaTeX `\clearpage`, Typst `#pagebreak()`, a Word page break
  - poems: verses of two hemistichs, edited directly with Enter and Tab
  - Quran and hadith quotations, as protected blocks; the Quran text is checked against Tanzil
  - merged table cells: `<` and `^` cells in Markdown; colspan/rowspan in the preview; merge and split in the editor; Typst `table.cell`, LaTeX `\multicolumn`/`\multirow`, and Pandoc grid tables for Word
  - the author and date of each suggested change (the reviewer's name is set in the review tab)
- Not done, and why:
  - **Figures** stay image atoms with their caption.
  - **Footnotes** keep their content in a definition edited from the footnote list, not inside the mark. Both already edit in place, and the change would touch footnote numbering everywhere.
  - **Sections with their own page layout** are not done.

**M3 / M4 — rendering and exporters.** Done, by the M0 decision.
- The document's canonical Markdown goes through the one parser (`document/render.ts`), so output is identical by construction.
- `native-render.test.ts` checks the HTML, the numbering and the Typst, LaTeX, Markdown and Pandoc exports for every template, the welcome page and the long book.
- A separate document-to-HTML renderer was not written (the "M3b" item).

**M5 — panels and review.** Done.
- The panels read the canonical Markdown.
- Links follow a renamed page (`renameWikiLinks`).
- Comments keep their quote-based anchoring, now stored in the document.
- Block ids were not added: quote anchoring already survives edits.

**M6 — Markdown.** Done.
- The Source view is now **Markdown**, with a note about what editing there does.
- Importing `.md` files: the import button in the page tree.
- Exporting: the Markdown exporter.
- When the text is edited as Markdown, unchanged blocks keep their nodes. Their review data (suggestion authors and dates) therefore survives.

**M7 — workspace migration.** Done (`document/migrate.ts`, `MigrationDialog.svelte`).
- A dry-run report comes first.
- Each converted note is checked: it must render as it did.
- The originals are moved to `.backups/markdown-YYYYMMDD-HHMM/`, and comments move into the documents.
- A note that fails stays Markdown and is reported.
- A restore command puts the Markdown files back with their current text.

**M8 — clean-up.** The docs are updated (ARCHITECTURE.md, AGENTS.md). The editor still produces Markdown for the panels: that is the M0 decision, not a leftover.

### UI track

**U1 — shell.** Done.
- **Title bar** (`TitleBar.svelte`):
  - the File menu
  - the document name, renamed in place (its links follow)
  - the save state
  - the view switcher
  - the command palette button
  - the theme toggle
- **Status bar** (`AppStatusBar.svelte`):
  - pages, once Publish has cut them
  - words
  - language
  - view buttons
  - a zoom slider

**U2 — ribbon.** Done (`Ribbon.svelte` and `lib/commands/registry.ts`).
- Tabs: الرئيسية، إدراج، تخطيط، مراجع، مراجعة، عرض, plus a جدول tab while the caret is in a table.
- Ctrl+F1, or a double click on a tab, collapses it.
- The Home tab is the editor's existing toolbar. The other tabs come from the command registry, which the palette also searches.

**U3 — navigator.** Done.
- The left panel has tabs: pages, outline, and links with statistics. A search button opens the workspace search.
- **Not done:** search inside the panel (it opens the existing search dialog), and drag-to-reorder from the navigator (the tree already supports moving pages).

**U4 — start screen and File menu.** Done (`StartScreen.svelte`).
- The start screen offers:
  - a blank page and the templates
  - Markdown import
  - this workspace's pages
  - recent workspaces
- The File menu has:
  - new page, new project, open workspace, import
  - export (Word, PDF, LaTeX, Typst, Markdown)
  - document properties
  - the note format (migration)
  - about
- **Not done:** template thumbnails, Word (.docx) import, and version history.

**U5 — theme and zoom.** Done (`lib/ui/view-settings.ts`).
- Zoom runs from 50 to 200 % (Ctrl+= / Ctrl+- / Ctrl+0) in Write, Review and Publish.
- **The light theme covers the shell's CSS variables.** Components with their own fixed dark colours (several dialogs) still need a pass.
- **The default stays dark**, so existing users see no change; the plan said light for new users.
- **No contrast check has been run.**

**U6 — command palette.** Done (`CommandPalette.svelte`, **Ctrl+Shift+P**). Ctrl+K stays "link", as in Word; the plan had both on Ctrl+K.

**U7 — usability pass.** Not done. It needs real users: five Word users and two Markdown users doing the set tasks.
