# الكاتب العلمي — Critique & Roadmap

> Review date: 2026-11-10 · Reviewed at commit `749c781` (+ uncommitted `TableEditor` work)
> Scope: the whole repo — frontend (`src/`), backend (`src-tauri/`), data (`docs/`), docs, and the math pipeline.
> Audience: the project owner, Claude (complex/architectural tasks) and opencode (well-scoped tasks).

---

## 0. How to read this document

- **Part A** is the critique, ranked by severity. Every claim names a file and line so it can be checked.
- **Part B** is the design for the feature you are planning: **custom LaTeX/KaTeX symbols that neither supports today**, including Arabic math notation.
- **Part C** is the phased plan. Each task is tagged:
  - **[OC]** — for **opencode**: mechanical, well-bounded, clear acceptance criteria.
  - **[CL]** — for **Claude**: cross-cutting design, security, parser/pipeline work, or anything where a wrong call is expensive.
- **Part D** is a hand-off brief for opencode (conventions, commands, "don't touch" list).

Severity legend: 🔴 critical (security / data loss / broken in production) · 🟠 major (wrong output, architectural debt that blocks the roadmap) · 🟡 minor (quality, polish).

---

## Part A — Critique

### A.1 What is genuinely good

Credit first, because the plan should preserve these:

- **The vision is right and rare.** An Arabic-first scholarly editor that treats Quran/Hadith citation, tafqīt, Hijri dates, classical layouts (matn/sharḥ/ḥāshiyah), kashida and Arabic-Indic digits as first-class is a real gap in the market. Nothing mainstream (Word, Overleaf, Obsidian, Typora) does this well.
- **Breadth of Arabic-specific features** in a small codebase (~16k lines): 10 lexicons, Hunspell spellcheck, diacritic palette, tafqīt, Hijri↔Gregorian, poetry hemistich layout, Arabic citation strings, manuscript and ṭabaqāt citation formats.
- **A publishing AST exists** (`src/lib/publishing/ast.ts`) with an exporter registry. The *idea* of one intermediate model feeding LaTeX/Typst/DOCX/Markdown is the correct architecture.
- **Typecheck is clean**: `npm run check` → 0 errors, 7 warnings (all `a11y_autofocus`).
- **Templates are extensible** via `registerTemplate()`.

The problems below are mostly about *foundations*: the app grew features faster than its core (security, parsing, persistence, packaging) was hardened. Adding a math-symbol system on top of the current pipeline would multiply those problems, so Part C fixes the foundations first.

---

### A.2 🔴 Security: any note can take over the machine

This is the single most important finding.

| Fact | Where |
|---|---|
| markdown-it runs with `html: true` — raw HTML in a note is passed straight to the DOM | `src/lib/markdown.ts:44` |
| Rendered HTML is injected with `{@html}` with **no sanitizer** | `src/components/Preview.svelte:97` (also `SearchDialog.svelte:185`, `EquationDialog.svelte:97,126`, `CodeDialog.svelte:191`) |
| CSP is disabled | `src-tauri/tauri.conf.json` → `"csp": null` |
| Asset protocol scope is the whole disk | `tauri.conf.json` → `"assetProtocol": { "scope": ["**"] }` |
| Every FS command takes an **arbitrary absolute path** and is not confined to the workspace | `src-tauri/src/lib.rs` → `read_text_file`, `read_binary_file`, `write_text_file`, `remove_file`, `rename_file`, `copy_file`, `create_dir` |
| `copy_file_to_assets` joins an unvalidated `file_name` (`../../x` escapes `assets/`) | `lib.rs:17-24` |
| `export_pandoc` interpolates an unvalidated `format` into a path | `lib.rs:102+` |

**Attack:** a user opens a shared note / sample project / pasted text containing
`<img src=x onerror="window.__TAURI_INTERNALS__.invoke('write_text_file',{path:'C:/Users/…/Startup/x.bat',content:'…'})">`.
The preview renders it, the handler runs, and the backend writes anywhere on disk. Reading `~/.ssh` or browser profiles works the same way via `read_text_file`. For an app whose whole point is exchanging scholarly texts, this is a real threat, not a theoretical one.

**Fix direction (Phase 1):** sanitize (DOMPurify with an allowlist that keeps KaTeX/MathML/SVG output), set a strict CSP, scope the asset protocol to the workspace, and make every Rust FS command resolve paths *relative to a registered workspace root* and reject anything that canonicalizes outside it.

---

### A.3 🔴 Data integrity

1. **Undo history is shared across all notes.** `history`/`historyIndex` live in `Editor.svelte:85-86` and are never reset when `activeNoteId` changes. Switch from note A to note B, press Ctrl+Z → note B's textarea is filled with note A's text, the input event fires, and the debounced save **writes A's content into B's file**. This is silent data loss.
2. **An emptied note can never be saved.** `Editor.svelte:92` — `if (!$activeNoteId || !content.trim()) return;`. Delete everything in a note and the old content stays on disk; reopening resurrects it.
3. **Non-atomic writes.** `write_text_file` uses `fs::write` directly (`lib.rs`). A crash or power cut mid-write truncates the note. Use write-to-temp + `rename` (atomic on NTFS for same-volume).
4. **Errors are swallowed.** `catch { /* ignore */ }` in the save path (`Editor.svelte`) and many places in `src/lib/fs.ts`. The user is never told a save failed.
5. **Double debounce.** `handleInput` sets a 300 ms `setTimeout` that calls a 500 ms `debounce` → ~800 ms effective, and two timers to reason about.
6. **Images as base64 data URLs** (per `PHASE_I_SUMMARY.md`) bloat `.md` files; the newer Assets panel fixes this for new images but there's no migration.

---

### A.4 🔴 Packaging: features that cannot work in a built app

1. **Hadith is dev-only.** `read_hadith_book` reads from `project_root()` = `env!("CARGO_MANIFEST_DIR")/..` (`lib.rs:186`). That is the *compile machine's* source path, baked in at build time. On any user's machine the path doesn't exist. The hadith JSON is also **not listed in `bundle.resources`**.
2. **Fonts load from Google Fonts CDN** (`src/app.html:8-10`). A desktop writing app must work offline; with no network the Arabic UI falls back to system fonts and KaTeX/Arabic metrics change. Only `OldAnticBold.ttf` is bundled.
3. **Pandoc is not bundled**; the code looks for `pandoc.exe` (Windows-only name) next to the exe or on `PATH`.
4. **LaTeX export hard-codes `Traditional Arabic`** — a Windows-only font — so `.tex` output fails on macOS/Linux/Overleaf.
5. **Repository weight & hygiene.** `docs/` (147 MB, 644 tracked files) is in git; `src-tauri/db/` (166 MB) is git-ignored so a fresh clone **cannot build** the dictionary feature and nothing documents where to get it. `.vs/` (Visual Studio caches, including `slnx.sqlite`) is committed.

---

### A.5 🟠 Architecture

1. **Two independent Markdown parsers.**
   - Preview: markdown-it + plugins (`src/lib/markdown.ts`).
   - Export: a hand-written line parser (`src/lib/publishing/document.ts`, 643 lines) with its own regexes (e.g. inline math `/\$(.+?)\$/`, math block only when `$$` is alone on a line).
   They *will* disagree (they already do: preview accepts `$$x$$` inline-display, the exporter doesn't; footnotes, containers, gloss lines are parsed twice with different rules). Every new syntax — including custom math symbols — must be implemented twice. **This is the main blocker for the math roadmap.**
2. **Regex pre/post-processing around markdown-it instead of plugins.** `renderMarkdown()` (`markdown.ts:268+`):
   - inserts a blank line after **every** line (`markdown.ts:293`) to emulate hard breaks — this turns every list into a "loose" list, breaks lazy blockquote continuation and multi-line list items, and makes `breaks: true` redundant;
   - converts digits by regex on raw lines (`markdown.ts:288`) — see A.6;
   - extracts table captions, equation labels, and then patches the *HTML string* with regexes to add `dir`, captions, equation numbers (`markdown.ts:363-420`). The equation-number regex pairs the *n*-th `katex-block` with the *n*-th `$$` found by a different regex — any mismatch (a `$$` inside inline code, a `$$` that fails to parse) shifts every number after it.
3. **Module-level mutable state** in `markdown.ts` (`figCounter`, `equationInfos`, `lastUsedKeys`) and `blocks.ts` (`counters`, `blockInfos`, `currentLang`). Rendering is therefore non-reentrant: the EquationDialog, gallery, search and preview cannot safely render concurrently, and results are read back through side-channel getters (`getLastCitationResult()`).
4. **`console.warn` is monkey-patched during every render** (`markdown.ts:356-361`) to hide KaTeX "character metrics" warnings. Those warnings are real signals (see A.6). If `md.render` throws, the restore line is skipped and `console.warn` stays patched forever.
5. **Full re-render on every keystroke.** `Preview.svelte` re-runs `renderMarkdown` + wiki links + asset resolution + kashida (a DOM-mutating pass) on each `noteContent` change. Fine for 2 pages, unusable for a 300-page thesis.
6. **Synchronous Tauri commands run on the main thread.** All commands in `lib.rs` are plain `fn` → in Tauri v2 they block the event loop. Reading a 59 MB hadith set, running Pandoc, or `LIKE '%q%'` across 10 dictionary tables freezes the window.
7. **`Editor.svelte` is 1,459 lines** with ~20 dialog booleans and direct textarea DOM mutation. It's the hardest file to change and the most changed.
8. **A plain `<textarea>`** is the editor: no syntax highlighting, no math-aware autocomplete, no per-line bidi control, no decorations (spelling squiggles, inline math preview), custom undo stack. Most of the roadmap (symbol autocomplete, inline previews) needs a real editor component.
9. **Two KaTeX versions ship.** `katex@0.17.0` is a direct dependency (used by `EquationDialog`, `KatexGallery`, and its CSS is imported), while `@traptitech/markdown-it-katex` bundles its own `katex@0.16.47` for the preview. Preview HTML from 0.16 is styled with 0.17 CSS, and anything you register (macros, symbols) on one instance does not exist on the other. Custom-symbol work **must** start by collapsing this to one KaTeX instance.

---

### A.6 🟠 Math pipeline specifics

1. **Digits inside display math get converted to Arabic-Indic.** `convertArabicDigits` protects `$$…$$` only when both delimiters are on the *same line*. In a normal multi-line block the inner lines are converted whenever digit style is `eastern`, or `auto` and the line contains any Arabic (e.g. `\text{السرعة} = 2t`). Reproduced:
   ```
   $$\ns_1^2 + x_2\n$$  →  s_١^٢ + x_٢   (KaTeX: "Unrecognized Unicode character ١", "No character metrics")
   ```
   These are exactly the warnings `markdown.ts:356` silences. Digit shaping inside math must be a **math-renderer decision** (a KaTeX macro / font feature), not a text regex.
2. **No shared KaTeX configuration.** Preview, EquationDialog and KatexGallery each call KaTeX with different options; there's no `macros`, no `trust` policy, no `strict` policy in one place. User-defined `\newcommand`s don't exist.
3. **No RTL math.** CSS forces `.katex { direction: ltr }` (`app.css:166`). That's correct for Western notation, but the app has no path for **Arabic mathematical notation** (right-to-left expressions, Arabic-letter variables س ص ع, mirrored ∑ √ and arrows, function names جا جتا ظا لو نها) — which is the natural ambition for "genuine Arabic engineering texts".
4. **Equation numbers are always Western `(n)`** and always on the right regardless of document direction.
5. **LaTeX exporter math is unusable for real documents** (`src/lib/publishing/latex-exporter.ts`):
   - no `amsmath`/`amssymb`/`mathtools`/`unicode-math` in the preamble → `align`, `\mathbb`, `\text`, `\dfrac`, `\boldsymbol`… fail to compile;
   - `\label{}` is never emitted, so `[ref:eq:…]` becomes a literal `(label)` instead of `\eqref`;
   - `escapeLatex` (`:5-6`) maps `\` → `\\` (a line break!), `~` → `\~` and `^` → `\^` (accent commands, which then eat the next character). Correct are `\textbackslash{}`, `\textasciitilde{}`, `\textasciicircum{}`;
   - `numerals=maghrib` hard-coded; RTL documents with English blocks never switch language (`\textenglish{}` / `\begin{english}`).
6. **Typst exporter math is invalid.** It passes LaTeX source straight into Typst math (`typst-exporter.ts:19, 64-65`), but Typst math has its own syntax (`frac(a, b)`, not `\frac{a}{b}`). The block form `$${value} $ (n)$` is not valid Typst at all. Use the `mitex` package or a converter.
7. **DOCX export** goes Markdown → Pandoc with no options: no `--reference-doc` (no Arabic styles), no `-M lang=ar -M dir=rtl`, no macro definitions (Pandoc can expand `\newcommand` in Markdown via its `latex_macros` extension — not used), and the app's own syntax (`[ref:eq:…]`, `:::` blocks, `@ms:` citations, poetry fences) reaches Pandoc unconverted.

---

### A.7 🟠 Arabic-language correctness

1. **Spellcheck splits words at every ḥaraka.** `lib.rs:396` splits on `!c.is_alphanumeric()`. Arabic diacritics (U+064B–U+0652, U+0670) are combining marks (`Mn`), not alphanumeric, so `كَتَبَ` becomes `ك`, `ت`, `ب` fragments. Any vocalised text — Quran, poetry, classical prose, the app's core audience — produces garbage results. Must strip tashkeel (and tatweel U+0640) before checking and tokenise on word boundaries, keeping offsets for highlighting.
2. **Spellcheck clones the entire Hunspell dictionary on every call** (`lib.rs:390`, `.clone()`). That's a multi-MB copy per check; hold the lock (or an `Arc`) instead.
3. **`word.len() < 2`** counts *bytes* (Arabic letters are 2 bytes in UTF-8), so it filters nothing for Arabic.
4. **Dictionary search** opens a new SQLite connection per call and runs `LIKE '%q%'` (full scans) on each of 10 tables (`lib.rs:250`), unnormalised (hamza/alef/ya variants and tashkeel aren't folded). Needs an FTS5 index over a normalised column, built once.
5. **Docs say 11 dictionaries, code lists 10** (`DICTS` in `lib.rs`). AGENTS.md says 16 commands; there are 19 (including leftover `greet` and `debug_dictionary_path`).
6. **Direction detection is "any Arabic character in the block"** (`markdown.ts` list/table post-processing). A mostly-English list item containing one Arabic word flips the whole list to RTL. Use first-strong-character (what `dir="auto"` does) consistently.
7. **Figure/table label language** is guessed per caption (`hasArabic`), so an Arabic thesis with an untitled figure says "Figure 3". The label language should come from the *document* language setting.

---

### A.8 🟡 Quality, process and docs

- **No tests at all.** Tafqīt, Hijri conversion, Arabic normalisation, digit conversion, BibTeX parsing, exporters — all pure functions, all untested. This is the cheapest high-value fix and ideal opencode work.
- **README.md is the Tauri template boilerplate.**
- `ARCHITECTURE.md` (43 KB) and `PHASE_I_SUMMARY.md` partially contradict the code (e.g. "11 lexicons", component paths); "Arabic Scolarly Writing.md" (typo in filename) is the most accurate status list.
- `Examples/` (untracked) contains real workspaces with UUID filenames — good as fixtures, but they should be cleaned and committed under `tests/fixtures/` or `examples/` with readable names.
- 7 `a11y_autofocus` warnings; dialogs lack focus trapping and `Esc` handling consistency.
- `tauri.conf.json`: `"fullscreen": true` on launch is hostile on multi-monitor setups; `identifier` `com.scientific.writer` and `authors = ["you"]` are template leftovers.
- Arabic UI strings are hard-coded across 27 components; there is no i18n layer, which makes a future English UI (for non-Arabic co-authors / reviewers) expensive.
- `@umalqura/core@0.0.7` is an unmaintained pre-1.0 package; pin and wrap it (already wrapped in `hijri.ts`, good) and add tests so a swap is safe.

---

## Part B — Design: custom math symbols & Arabic math

### B.1 Goal

Let the author use symbols that **neither KaTeX nor standard LaTeX provide out of the box** — e.g. Arabic mathematical alphabet letters (Unicode block **U+1EE00–U+1EEFF**, "Arabic Mathematical Alphabetic Symbols"), Arabic function names (جا، جتا، ظا، قا، لو، نها، مجـ), mirrored operators for RTL notation, engineering/units symbols, classical-text sigla, or the author's own glyphs — **with one definition that works identically in preview, EquationDialog, gallery, LaTeX, Typst and DOCX.**

### B.2 Constraints that shape the design

- **KaTeX can only lay out glyphs it has metrics for.** Unknown Unicode in math mode produces the `unknownSymbol` / "No character metrics" warnings and approximate boxes. KaTeX's own fonts have no Arabic.
- KaTeX exposes **public** extension points: `macros` (expansion-only) and `\htmlClass`/`\htmlStyle`/`\htmlData` (gated by `trust`). It also has **internal, unstable** ones: `katex.__defineSymbol`, `katex.__defineMacro`, `katex.__setFontMetrics`. Internals may break on any minor upgrade → only use them behind a pinned version and a test.
- **The WebView is Chromium (WebView2)**, which implements **MathML Core**, including `dir="rtl"` on `<math>` and OpenType MATH tables. This is the realistic path to true RTL math rendering without writing a layout engine.
- **LaTeX side:** with XeLaTeX/LuaLaTeX + `unicode-math`, any Unicode symbol present in the chosen math font can be used directly or via `\newcommand`. RTL Arabic math in LaTeX is niche — candidates are the `bidi` package's RTL-math support (XeLaTeX) and LuaTeX-based approaches; **this needs a spike before committing** (task M7).
- **Pandoc (DOCX):** reads TeX math and writes OMML; it honours `\newcommand` definitions when the `latex_macros` extension is on. So exporting the registry as macro definitions makes DOCX work for anything expressible in standard TeX; true custom glyphs need a Unicode fallback.

### B.3 The symbol registry (single source of truth)

New module `src/lib/math/`:

```
src/lib/math/
├── katex-instance.ts   # THE only place katex is imported; shared options, macros, trust policy
├── registry.ts         # defineSymbol(), getSymbols(), search; validation
├── symbols/
│   ├── arabic-alphabet.ts   # U+1EE00 block: \arA, \arB … (mathematical Arabic letters)
│   ├── arabic-functions.ts  # \jaa (جا), \jataa (جتا), \nihaya (نها), \lugh (لو) …
│   ├── engineering.ts       # units, phasors, etc.
│   └── user.ts              # loaded from workspace `math-symbols.json`
├── to-latex.ts         # registry → preamble (\usepackage + \newcommand)
├── to-typst.ts         # registry → mitex macro defs / Typst `#let`
└── to-pandoc.ts        # registry → `\newcommand` header for latex_macros
```

One symbol definition (exact shape — implementers follow this):

```ts
export interface MathSymbol {
  name: string;                 // macro without backslash, e.g. "jaa"
  category: 'arabic-letter' | 'arabic-function' | 'operator' | 'relation' | 'arrow' | 'unit' | 'misc';
  labelAr: string;              // shown in gallery, e.g. "جيب الزاوية"
  keywords: string[];           // search terms (Arabic + English), normalised with normalizeArabic()
  unicode?: string;             // e.g. "\u{1EE00}" — used by MathML/Typst/DOCX fallback
  arity?: 0 | 1 | 2;            // number of arguments
  katex:                        // how to render in KaTeX
    | { kind: 'macro'; body: string }                 // pure expansion, e.g. "\\operatorname{\\text{جا}}"
    | { kind: 'glyph'; char: string; font: string; atom: 'mathord' | 'mathop' | 'mathrel' | 'mathbin' };
  latex: { body: string; packages?: string[] };      // e.g. { body: "\\operatorname{\\textarabic{جا}}" }
  typst?: string;               // optional override; default derived from unicode
  mirrorInRtl?: boolean;        // operator should be mirrored in RTL math (∑, √, →)
}
```

- `kind: 'macro'` covers most needs (function names, compositions of existing symbols) using only the **public** `macros` option.
- `kind: 'glyph'` covers true new glyphs: rendered as `\htmlClass{sw-sym sw-font-<font>}{\text{<char>}}` wrapped in the right atom (`\mathrel{…}` etc.) so spacing is correct; CSS applies a **bundled** math-capable font (candidates to evaluate: *Noto Sans Math*, *XITS Math*, *Amiri* for Arabic text — coverage of U+1EE00 must be verified per font). `trust` is enabled **only** for `\htmlClass` with classes starting `sw-`.
- User symbols live in `{workspace}/math-symbols.json` so a book carries its own notation with it; validated on load (name regex `^[a-zA-Z]+$`, no collision with built-in KaTeX macros unless `override: true`).

### B.4 Arabic RTL math (staged, because it is research)

1. **Stage 1 — Arabic inside LTR math (cheap, safe):** Arabic function names and Arabic-letter variables via the registry, rendered LTR. Fixes 80% of real-world Arabic engineering texts, which mix Arabic labels into Western-layout formulas.
2. **Stage 2 — RTL math via MathML (spike first):** a per-equation or per-document switch (`$$[rtl] … $$` or document front-matter `math-dir: rtl`) renders with KaTeX `output: 'mathml'`, sets `dir="rtl"` on `<math>`, and relies on Chromium's MathML Core + a math font with RTL mirroring (`rtlm`) support. Fallback for operators without font support: CSS `transform: scaleX(-1)` on symbols flagged `mirrorInRtl`. Acceptance is visual — needs a reference page of ~20 formulas from an Arabic school textbook to compare against.
3. **Stage 3 — RTL math in export:** LaTeX path chosen by the M7 spike; Typst has native RTL text but math layout is LTR — document as limitation if not solvable.

### B.5 Editor integration

- **Gallery** (`KatexGallery.svelte`, 703 lines of hard-coded arrays) becomes data-driven from the registry + KaTeX's own symbol list, searchable in Arabic (`keywords` + `normalizeArabic`).
- **Autocomplete**: typing `\` inside `$…$` offers registry symbols with live preview (requires the CodeMirror migration, Phase 6; a lightweight textarea popup is possible earlier).
- **Unknown-macro diagnostics**: instead of silencing KaTeX warnings, collect them per equation and show a gutter/inline marker ("الرمز \foo غير معرَّف — أضِفه إلى الرموز المخصصة؟").

---

## Part C — Phased plan

Ordering rule: **safety → data integrity → one pipeline → math system → exports → editor/perf → polish.** Phases 0–1 are prerequisites for everything; Phase 3 (math) depends on Phase 2 (single pipeline) and task P0.3 (tests).

Each task lists: owner, files, what "done" means. opencode tasks are written to be executable without further design.

### Phase 0 — Hygiene & test harness (mostly opencode, do first)

| ID | Owner | Task | Files | Done when |
|---|---|---|---|---|
| P0.1 | [OC] | Untrack `.vs/`; add `.vs/`, `src-tauri/target/`, `*.sqlite-journal`, `.temp_export.*` to `.gitignore` | `.gitignore` | `git ls-files .vs` is empty |
| P0.2 | [OC] | Replace template README with: what the app is, prerequisites (Rust msvc, Node, Pandoc), **where to obtain `src-tauri/db/dicts.sqlite`**, dev commands | `README.md` | A fresh clone can follow it to `npm run tauri dev` |
| P0.3 | [OC] | Add **Vitest** (`npm run test`), config for `$lib` alias, one smoke test; add `test` to AGENTS.md command table | `package.json`, `vitest.config.ts`, `src/lib/__tests__/smoke.test.ts`, `AGENTS.md` | `npm run test` passes |
| P0.4 | [OC] | Unit tests for pure modules (no behaviour change): `tafqit.ts`, `hijri.ts`, `search.ts#normalizeArabic`, `bibliography.ts#parseBibTeX`, `citation-arabic.ts`, `stats.ts`, `kashida.ts` (string-level parts). ≥5 cases each, include edge cases (0, negatives, fractions; 1 Muharram; hamza variants; empty BibTeX) | `src/lib/__tests__/*.test.ts` | All pass; any *bug* found is written up as a failing `it.todo` + note, not silently fixed |
| P0.5 | [OC] | Golden tests for `renderMarkdown` using `Examples/Sample 1` notes as fixtures: snapshot HTML. Move fixtures to `tests/fixtures/` with readable names | `tests/fixtures/`, `src/lib/__tests__/markdown.snap.test.ts` | Snapshots committed; this is the safety net for Phase 2 |
| P0.6 | [OC] | Remove `greet` and `debug_dictionary_path` commands (and frontend calls, if any); fix command/dictionary counts in AGENTS.md and ARCHITECTURE.md; rename "Arabic Scolarly Writing.md" → `docs/FEATURE_STATUS.md` | `lib.rs`, docs | `cargo check` + `npm run check` pass |
| P0.7 | [OC] | Bundle fonts locally (Amiri, Cairo, Noto Sans Arabic, Readex Pro — all OFL) under `static/fonts/`, replace Google Fonts `<link>` with `@font-face` in `app.css` | `src/app.html`, `src/app.css`, `static/fonts/` | App renders identically with network disabled |
| P0.8 | [OC] | Fix the 7 `a11y_autofocus` warnings (focus in `onMount` instead) | dialogs listed by `npm run check` | `npm run check` → 0 warnings |
| P0.9 | [OC] | `tauri.conf.json`: `fullscreen:false` + `maximized:true`; fix `authors`, `description` in `Cargo.toml` | config | — |

### Phase 1 — Security & data integrity (Claude designs, opencode assists)

| ID | Owner | Task | Done when |
|---|---|---|---|
| P1.1 ✅ | [CL] | **Workspace-scoped FS layer in Rust.** Introduce `WorkspaceState { roots: Mutex<Vec<PathBuf>> }`, a `register_workspace(path)` command (only callable with a path the user picked via dialog or the default dir), and a `resolve_in_workspace(rel: &str) -> Result<PathBuf>` that canonicalises and rejects escapes. All file commands take **workspace-relative** paths. Update `src/lib/fs.ts` accordingly. | Rust unit tests: `../` escapes, absolute paths, symlinks, `assets/../../x` all rejected |
| P1.2 ✅ | [CL] | **Sanitise rendered HTML.** Add DOMPurify; one `sanitize(html)` in `src/lib/sanitize.ts` with an allowlist for KaTeX HTML + MathML + the app's classes/`data-*`; apply at every `{@html}` site. Decide whether raw HTML in notes stays (`html: true`) — recommendation: keep it but sanitised. | Test: `<img onerror>`, `<script>`, `javascript:` links, `<iframe>` stripped; KaTeX snapshot tests from P0.5 unchanged |
| P1.3 ✅ | [CL] | **CSP + asset scope.** Strict CSP (`default-src 'self'; img-src 'self' asset: data:; style-src 'self' 'unsafe-inline'; font-src 'self'`), asset protocol scope limited to registered workspaces (dynamic scope via `tauri::scope`). | App works; an injected inline `<script>` is blocked (verified in devtools) |
| P1.4 ✅ | [OC] | Validate `file_name` in `copy_file_to_assets` (no separators, no `..`, strip to basename) and whitelist `format` in `export_pandoc` (`docx`, `odt`, `epub`, `html`). Rust tests. | Tests pass |
| P1.5 ✅ | [CL] | **Atomic writes**: `write_text_file` writes `path.tmp` then `fs::rename`. | Rust test writes then reads back |
| P1.6 ✅ | [CL] | **Per-tab undo history** (move history into the `Tab` store or a `Map<noteId, History>`), reset on tab switch; allow saving empty notes (drop `content.trim()` guard, keep the `activeNoteId` guard); single debounce; surface save errors in a status-bar toast. | Manual repro of A.3.1 no longer corrupts; unit test for history map |
| P1.7 ✅ | [OC] | **Async Rust commands**: convert `read_hadith_book`, `export_pandoc`, `search_dictionary`, `check_spelling`, `read_binary_file` to `async fn` (use `tauri::async_runtime::spawn_blocking` for CPU/IO-heavy bodies). | UI stays responsive during hadith load (manual) |
| P1.8 ✅ | [CL] | **Hadith in production**: move dataset under `src-tauri/resources/hadith/` (or compress to a single SQLite with FTS5 — preferred, also fixes 59 MB JSON → JS search cost), add to `bundle.resources`, resolve via `resource_dir()` like dictionaries. Remove `project_root()` usage outside `#[cfg(debug_assertions)]`. | `npm run tauri build` installer shows hadith results on a clean machine/VM |

#### Phase 1 status (2026-11-10)

Claude's and opencode's tasks are done. **P1.5 was also done by Claude** (the atomic-write helper was needed for the workspace layer).

**How it was built (read this before P1.4/P1.7):**
- **P1.1:** went a different way from the row above, on purpose. File commands still take **absolute** paths, but each one goes through `WorkspaceRegistry::resolve()` in `src-tauri/src/workspace.rs`. That rejects relative paths, `..` parts, and anything that (after following symlinks/junctions) ends up outside a trusted root. Roots become trusted only through Rust-side native UI the page can't fake: the default app-data workspace, `pick_workspace` (native folder picker), or `open_workspace` (native confirmation for a path that isn't trusted yet, e.g. old `localStorage`/recent entries). The trusted list is stored in `{appConfigDir}/trusted-workspaces.json`. New commands: `pick_workspace`, `open_workspace`, `list_files`. The webview no longer has `dialog:*` permissions.
- **P1.2:** `src/lib/sanitize.ts` (DOMPurify). It's applied at every `{@html}` and in the print-to-PDF iframe. Tests check that KaTeX output keeps every element and attribute. Raw HTML in notes still works, sanitised. External `http(s)`/`mailto` links open in the system browser (`src/lib/external-links.ts`, `opener:allow-open-url`).
- **P1.3:** CSP is set in `tauri.conf.json` (a separate, looser `devCsp` for Vite). The asset-protocol scope is empty in config and widened at runtime to trusted roots only. A copy of the build loaded with the CSP raised no violations.
- **P1.6:** Undo history is per note (`src/lib/note-history.ts`). Saving goes through `src/lib/save-queue.ts` + `src/lib/note-saver.ts`, a debounced queue that remembers which note each edit belongs to. Pending saves are written before switching note or workspace and dropped when a note is deleted. Empty notes now save, and save errors show as a toast. The editor is read-only while a note loads. App.svelte no longer re-reads the note from disk on every hierarchy change (that used to overwrite unsaved edits). Undo/redo now actually updates the store, so the change gets saved and previewed (before, it only changed the textarea).
- **P1.8:** Hadith JSON is bundled as `hadith/<book>.json` via `bundle.resources`, and `resource_path()` resolves it. The `project_root()` fallback is debug-only now. The deferred SQLite/FTS5 conversion was completed as **X4** (`db/hadith.sqlite`, with the JSON books kept as a fallback).
- **opencode tasks:** P1.4 validates asset basenames (separators, `..`, drive/ADS colons, trailing dots/spaces, Windows reserved names) and export formats; P1.7 moves `read_hadith_book`, `export_pandoc`, `search_dictionary`, `check_spelling` and `read_binary_file` to `spawn_blocking`; P1.9 flushes `noteSaver` on `onCloseRequested`; P1.10 updated AGENTS/ARCHITECTURE; P1.11 is covered by the reserved-name check.

**Not verified (do these when MSVC is available):**
- `cargo test` was **not run**: this machine has no MSVC C++ toolset (VS Build Tools is installed without the "Desktop development with C++" workload), so nothing links. `cargo check --tests` passes. Run `cargo test --lib` in `src-tauri/` to execute the 9 workspace tests plus the 3 new command-validation tests.
- No manual run in `npm run tauri dev` yet. Smoke test: open the default workspace; open another folder via the picker; pick a recent workspace (should prompt once, then not again); insert an image (assets render); undo after switching notes; empty a note, restart, and check it stays empty; type and close within 500 ms (last keystrokes should persist); hadith search in a release build.

| ID | Owner | Task | Done when |
|---|---|---|---|
| P1.9 ✅ | [OC] | Write pending saves (`noteSaver.flush()`) when the window is closing: `getCurrentWindow().onCloseRequested` in `App.svelte`, with `core:window:allow-destroy`/`allow-close` permissions as needed. | Closing within 500 ms of typing keeps the last keystrokes |
| P1.10 ✅ | [OC] | Update AGENTS.md / ARCHITECTURE.md: command list (+`pick_workspace`, `open_workspace`, `list_files`), the workspace trust model, the sanitize rule ("every `{@html}` goes through `sanitizeHtml`"), and the MSVC prerequisite for `cargo test`. | Docs match the code |
| P1.11 ✅ | [OC] | In P1.4, also reject `file_name` values that are Windows reserved names (`CON`, `NUL`, …) and add Rust tests in `workspace.rs` style. | `cargo test` passes |

### Phase 2 — One document pipeline (Claude)

This is the enabler for the math work. Do it behind the P0.5 golden tests.

| ID | Owner | Task | Done when |
|---|---|---|---|
| P2.1 ✅ | [CL] | **markdown-it token stream → publishing AST.** Write `src/lib/publishing/from-markdown-it.ts` that converts markdown-it tokens (with all app plugins) into the existing `ast.ts` types. Exporters consume this; retire the hand parser in `document.ts` (keep only metadata/front-matter helpers). | Every exporter produces output from the same parse the preview uses; `document.ts` parser deleted |
| P2.2 ✅ | [CL] | **Replace regex pre/post-processing with markdown-it plugins/rules:** hard breaks via `breaks: true` (drop blank-line injection), digit conversion as a core rule on `text` tokens only (never inside `math_*`, `code_*`, links), table captions as a block rule, equation labels/numbering inside the math rule (numbers attached to tokens, not matched by order), `dir` attributes via renderer rules, figure/table label language from document language. | Golden tests updated intentionally (diff reviewed); A.6.1 repro now leaves math digits alone |
| P2.3 ✅ | [CL] | **Render context instead of module state:** `renderMarkdown(text, opts) → { html, equations, figures, tables, citations, warnings }`. Remove `getLastCitationResult`/`getLastEquationResult` globals; make `blocks.ts` counters per-render. Remove the `console.warn` monkey-patch; KaTeX warnings go to `warnings[]`. | No module-level mutable render state remains (grep) |
| P2.4 ✅ | [OC] | Update callers (`Preview.svelte`, `EquationDialog.svelte`, `Stats.svelte`, `Outline`, etc.) to the new return type once P2.3 lands. | `npm run check` passes |
| P2.5 ✅ | [OC] | Debounce preview rendering (150 ms idle) and run kashida only after render settles. | Typing in a 50-page fixture shows no input lag (manual) |

#### Phase 2 status (2026-11-11)

Claude's tasks (P2.1–P2.3) are done. **Most of P2.4 was needed to keep `npm run check` passing**, so it was done in the same commit (Preview and the PDF export). opencode finished **P2.4b, P2.5 and P2.6–P2.8**.

**What changed (read this before touching the render pipeline):**
- **One parser:** `src/lib/md/parser.ts` builds the single markdown-it instance. The preview, the PDF print view, the exporters and analysis queries all use it. Every app syntax is a plugin:
  - `md/math.ts`: `$…$` and `$$…$$ {#eq:label}`. It uses the single `katex@0.17`; `@traptitech/markdown-it-katex` and its nested KaTeX 0.16 are gone. **This covers most of M1.**
  - `md/inline-refs.ts`: `[@citations]`, `[ref:kind:id]`, `[[wiki links]]` as real tokens, so they never fire inside code or URLs.
  - `md/structure.ts`: core rules for table captions, one paragraph per source line, `<br>` in tight list items, interlinear gloss, Arabic-Indic digits only in prose text tokens, numbering, `dir` attributes, and cross-reference resolution. Forward references work.
  - `blocks.ts` / `markdown-classical.ts`: academic and classical containers.
- **No module state (P2.3):** per-render state lives in the markdown-it `env` (`md/env.ts`).
  - `renderDocument(text, options)` returns `{ html, equations, figures, tables, blocks, citations, warnings }`.
  - `analyzeMarkdown()` returns the same data without HTML or KaTeX work.
  - `renderMarkdown()` remains as an HTML-only wrapper.
  - `getLastCitationResult`/`getLastEquationResult` and the `console.warn` monkey-patch are gone. KaTeX problems go to `warnings`, and the Arabic per-letter noise is dropped inside `renderTex()`.
  - Options: `bibEntries`, `digitStyle`, `labelLang` (`'auto'|'ar'|'en'`, the hook L4 needs), `resolveWikiLink`.
- **Exporters (P2.1):** `publishing/from-tokens.ts` converts the token stream into the AST, and the 643-line hand-written parser in `document.ts` is deleted. Exports now get poetry, nested containers, task lists, cell alignment, and the same equation/figure/table numbers as the preview. `equationRef`/`blockRef` carry the resolved `display` text. Exporter output itself is unchanged; that's Phase 4.

**Bugs fixed along the way (behaviour changes you'll see):**
- `:::matn/sharh/hashiyah/page` were all swallowed by the academic container. Then `:::matn` swallowed `sharh`/`hashiyah`. Classical layouts render properly now, and `:::matn .chapter` gives class `matn chapter`, so the existing CSS applies.
- `1. …` lines became `١. …` *before* parsing, so they were never lists. They are now real ordered lists. Tight lists no longer get `<p>` inside `<li>`.
- Blank-line injection broke lazy blockquote continuation and made every list loose. It's replaced by a token rule; each line is still its own paragraph.
- Wiki links and `[ref:…]` were replaced inside code spans. Digits were converted inside raw HTML attributes. `<pre>` got a duplicate `dir`.
- The `classical-book` template nested `:::page` around same-length `:::` fences, so the page closed early and left a stray `:::`. It now uses `::::page … ::::`.

- **opencode tasks:** P2.4b makes `EquationDialog` use `analyzeMarkdown`, cite labelled equations by label, and show per-equation KaTeX diagnostics. P2.5 debounces preview rendering by 150 ms, applies kashida after `tick()` (post-DOM), and builds `wikiLinkResolver` once per hierarchy change. P2.6 derives `outlineItems` from `heading_open` tokens (`analyzeOutline`), so containers/lists/fences behave like the preview. P2.7 switched the classical fixtures to `::::page`. P2.8 deleted the unused `renderHashiyahRefs` helper.

**Verified:** `npm run check` is clean and 164 tests pass. New tests: `render-pipeline.test.ts`, `document-model.test.ts`, `templates-render.test.ts` and `outline.test.ts`, which renders every template and fails on a stray fence. Golden snapshots were updated after reviewing each hunk. The build passes. In the running frontend (Vite, outside Tauri), a test note checked through the DOM rendered correctly: labelled equation and its reference, theorem alias numbering, `matn chapter`, poetry, table caption, and sanitised `onerror`.

| ID | Owner | Task | Done when |
|---|---|---|---|
| P2.4b ✅ | [OC] | `EquationDialog.svelte`: use `analyzeMarkdown($noteContent).equations` and offer `[ref:eq:<label>]` when an equation has a label (fall back to the number). Show `warnings` of kind `math` next to each listed equation. | Inserting a ref to a labelled equation uses the label |
| P2.5 ✅ | [OC] | (unchanged) Debounce preview rendering (~150 ms idle) and run kashida only after the render settles. Build the `wikiLinkResolver` once per `$hierarchy` change, not on every keystroke. | No input lag in a 50-page fixture |
| P2.6 ✅ | [OC] | `stores.ts` `outlineItems`: derive from tokens (`heading_open.map[0]`) via a small `analyzeOutline()` in `markdown.ts`. That way headings inside `:::` containers, lists and `~~~` fences behave like the preview. Keep the `OutlineItem` shape. | Outline ignores `#` lines inside `~~~` fences; tests |
| P2.7 ✅ | [OC] | Tests fixtures `tests/fixtures/classical-*.md` still use the old nested `:::page`. Switch them to `::::page` like the template, then update the snapshots. | Snapshots contain no `<p dir="auto">:::</p>` |
| P2.8 ✅ | [OC] | Delete the now-unused `renderHashiyahRefs` in `markdown-classical.ts` (nothing calls it), or wire it into `structure.ts` as a core rule with a test. Your choice; don't leave dead code. | — |

### Phase 3 — Math symbol system (core by Claude, content by opencode)

Depends on P2.3 and P0.3.

| ID | Owner | Task | Done when |
|---|---|---|---|
| M1 ✅ | [CL] | **Single KaTeX instance.** Replace `@traptitech/markdown-it-katex` with an in-repo markdown-it math plugin (`src/lib/math/markdown-it-math.ts`, ~150 lines: inline `$…$`, display `$$…$$`, `\(…\)`, `\[…\]`, label `{#eq:x}`) that calls `katex-instance.ts`. Remove the duplicate `katex@0.16`. | `npm ls katex` shows one version; golden tests pass |
| M2 ✅ | [CL] | **`katex-instance.ts`**: shared `renderMath(src, { display, dir })` with one options object: `macros` (from registry), `trust` (only `\htmlClass` with `sw-` prefix), `strict: (code) => code === 'unicodeTextInMathMode' ? 'ignore' : 'warn'` with warnings captured, `output: 'htmlAndMathml'`. All components use it. | grep shows `katex` imported only in this file |
| M3 ✅ | [CL] | **Registry** (`registry.ts`) implementing the `MathSymbol` interface in B.3: `defineSymbol`, `getSymbols(category?)`, `searchSymbols(query)`, `toKatexMacros()`; validation rules from B.3; loader for `{workspace}/math-symbols.json`. | Unit tests: duplicate names rejected, invalid names rejected, macro expansion renders, glyph symbol produces `sw-sym` span |
| M4 ✅ | [OC] | **Populate `symbols/arabic-functions.ts`**: جا، جتا، ظا، ظتا، قا، قتا، لو، لط (ln)، نها، مجـ (sum label), plus inverse forms — each as `kind: 'macro'` using `\operatorname{\text{…}}`. Names and Arabic labels per the table in Appendix 1. | Each renders in the gallery; one test per symbol that `renderMath` produces no warnings |
| M5 ✅ | [OC] | **Populate `symbols/arabic-alphabet.ts`**: U+1EE00–U+1EEFF letters as `kind: 'glyph'` (generate from the Unicode data file, not by hand), font class `sw-font-arabicmath`. | Generated file + generator script in `scripts/`; renders with the bundled font chosen in M6 |
| M6 ✅ | [CL] | **Font evaluation**: pick and bundle a font that actually covers U+1EE00 block and Arabic text in math (test Noto Sans Math, XITS Math, others); write `@font-face` + `.sw-font-*` CSS; document coverage gaps. | Decision note in `docs/math-fonts.md` with screenshots |
| M7 ✅ | [CL] | **RTL math spike** (B.4 stage 2–3): MathML `dir="rtl"` in WebView2 with the chosen font; mirrored operator fallback; LaTeX RTL-math options. Output: go/no-go note + prototype behind a flag. | `docs/rtl-math-spike.md` + reference page comparison |
| M8 ✅ | [OC] | **Data-driven gallery**: refactor `KatexGallery.svelte` to read categories from the registry (move today's hard-coded arrays into `symbols/standard.ts` as `kind:'macro'` passthroughs); add Arabic search using `normalizeArabic`. | Gallery shows same items as before + new categories; search "جيب" finds `\jaa` |
| M9 ✅ | [OC] | **Custom-symbol editor dialog**: form to add/edit entries in `math-symbols.json` (name, Arabic label, macro body or Unicode char, category) with live preview via `renderMath`. Arabic UI labels. | Adding a symbol makes it usable in preview without restart |
| M10 ✅ | [CL] | **Diagnostics**: surface `warnings[]` from M2 for unknown macros/characters next to equations in preview, with "add as custom symbol" action that opens M9 prefilled. | Typing `$\foo$` shows a marker; action opens dialog |

#### Phase 3 status (2026-11-11)

Claude's tasks are done: **M1, M2, M3, M10** completely, plus **M6 and M7 as decision notes with working prototypes**. opencode finished **M8, M9, M11, M12 and M15**; **M17 awaits author confirmation** (notation conventions differ by country).

**How it was built (read this before M4/M5/M8/M9):**
- **`src/lib/math/` is the math layer. Import from `$lib/math`** (the index): importing it registers the built-in symbols.
  - `katex-instance.ts` is the **only** file that imports `katex`; `grep` confirms it. `renderMath(tex, { display, dir?, digits?, onIssue? })` uses one options object:
    - registry macros
    - `trust` limited to `\htmlClass` with `sw-…` classes
    - strict warnings captured, with Arabic letters and digits, the Arabic math alphabet, and `htmlExtension` ignored
    - KaTeX's console noise about Arabic swallowed inside the call only

    Problems come back as `MathIssue { code: 'undefined-macro' | 'parse' | 'strict', message, macro? }`. `isKatexCommand(name)` reports whether a name already exists in KaTeX.
  - `registry.ts` has the `MathSymbol` type from §B.3 plus `override?`, and these functions:
    - `validateSymbol` (Arabic error messages)
    - `defineSymbol` / `defineSymbols(syms, 'builtin' | 'user')`, which reject duplicates and shadowing a KaTeX built-in unless `override: true`
    - `removeSymbol`, `clearUserSymbols`, `getSymbol(s)`, `searchSymbols` (Arabic-normalised), `toKatexMacros`
    - the `mathRegistryVersion` store; the preview re-renders when it changes

    Glyph symbols expand to `\<atom>{\htmlClass{sw-sym sw-font-<font>}{\text{<char>}}}`.
  - `user-symbols.ts`: the `{workspace}/math-symbols.json` format is `{ "version": 1, "symbols": [...] }`. It provides `parseUserSymbolsFile`, `serializeUserSymbols` and `applyUserSymbols`. A bad entry is skipped and reported; it doesn't fail the whole file.
  - `src/lib/math-workspace.ts` provides `reloadWorkspaceSymbols()` and `saveWorkspaceSymbols(symbols)`; it's Tauri-side and uses `readMathSymbolsFile`/`writeMathSymbolsFile` in `fs.ts`. `App.init` loads the workspace's symbols on every workspace (re)init and shows a toast if there are problems.
  - `symbols/arabic-functions.ts` has **3 seed entries** (`\jaa`, `\jataa`, `\nihaya`) and the `fn()` helper; `symbols/index.ts` lists the built-in sets.
- **M1:** `\(…\)` inline and `\[…\]` display, with labels after `\]`, are in `md/math.ts`.
- **M10:** a formula with problems gets a `<span class="sw-math-issue">⚠</span>`. For an undefined macro it has `data-macro`, `role=button` and `tabindex=0`. Clicking it, or pressing Enter, sets the **`symbolEditorRequest` store** (`stores.ts`) to `{ name }`. The math warnings (`RenderWarning.code` / `.macro`) are in `renderDocument().warnings`.
- **M6** ([docs/math-fonts.md](docs/math-fonts.md)): **superseded on 2026-11-11 by Katib Math**, our own OFL font: XITS Math 1.302 (`MATH` table, `rtlm`, all 143 characters of U+1EE00–1EEFF) plus Amiri's Arabic script. It's built by `fonts-src/katib-math/build.py`. The WOFF2 is in `static/fonts/katib-math/`, and the OTF for LaTeX/Word in `fonts-src/katib-math/dist/`. It draws Arabic inside every KaTeX formula (via `unicode-range` faces on `KaTeX_Main`/`KaTeX_Math`), glyph symbols (`.sw-font-arabicmath`) and RTL MathML, so mirroring no longer depends on the OS. Mazeri was evaluated and rejected for shipping: no licence, and its glyphs sit in the Private Use Area. Its repertoire can still serve as a checklist.
- **Found while verifying, fixed in M14:** in **LTR** KaTeX formulas, the browser's bidi algorithm reordered runs that mix Arabic letters with neutral operators and numbers. `\nihaya_{س \to 0}` displayed as `0→ س`.
- **M7** ([docs/rtl-math-spike.md](docs/rtl-math-spike.md)): **GO for the preview, behind a flag.** `$$[rtl] … $$` (or `RenderOptions.mathDir: 'rtl'`) produces MathML with `dir="rtl"`. In the running app this gave a mirrored ∑ and √, `س ← ٠`, Arabic-Indic digits and a spaced `جا س`; screenshots are in `docs/images/math/`. Gaps: the operator font depends on the OS, there's no textbook comparison yet, and export isn't done.

- **opencode tasks (2026-11-11):** M8 moved the KaTeX catalog to `src/lib/math/katex-catalog.ts` and added registry categories + Arabic search; M9 added `SymbolEditorDialog` (toolbar button and ⚠ prefill) saving to `math-symbols.json`; M11 documented the math layer; M12 shows `MathIssue` codes with a "تعريف الرمز" action; M15 rebuilt Katib Math without Amiri's `ss01–ss08` (WOFF2 438.5 → 425.8 KiB, `verify.py` checks live shaping). M17 awaits author confirmation.

**Verified:** `npm run check` is clean, 222 tests pass (including `math-registry`, `math-syntax`, `math-bidi`, `katex-catalog` and `outline`), and the build passes. In the running frontend: glyph rendering with Amiri, ⚠ → `symbolEditorRequest` set to `{ name }`, and the RTL screenshots.

| ID | Owner | Task | Done when |
|---|---|---|---|
| M4 ✅ | [CL] | **Done by Claude (2026-11-11), as part of the equation dialog's Arabic gallery:** 16 functions (جا جتا ظا ظتا قا قتا, the inverses `\jaainv` `\jataainv` `\dhaainv`, the hyperbolics `\jaaz` `\jataaz` `\dhaaz`, `\lugh` `\lugt`, and `\nihaya` `\majmu` with limits). Each one is tested to render with no issues. Original task text: (as above) Finish `symbols/arabic-functions.ts` using the existing `fn(name, ar, labelAr, keywords, limits?)` helper: `ظا ظتا قا قتا لو لط مجـ` and the inverse forms (`جا^{-1}` style: `\jaainv` → `\operatorname{\text{جا}}^{-1}`). Use the Appendix 1 names. `\majmu` and `\nihaya` take `limits=true`. | One test per symbol: `renderMath` reports **no issues** and the HTML contains the Arabic name |
| M5 ✅ | [CL] | **Done by Claude (2026-11-11):** `scripts/gen-arabic-alphabet.py` uses Python's own Unicode database (no download, no data file) to write `symbols/arabic-alphabet.ts`, with 143 glyph symbols drawn with Katib Math. Names follow the pattern below, except that double-struck is `Ds` (`\arDsBeh`), dotless is `Dotless`, and the two operators are `\arOpMeemHah` / `\arOpHahDal` (`mathop`). Also fixed: KaTeX wrote glyph symbols' MathML as `<mi><mtext>…</mtext></mi>`, which Chromium does not draw, so they were invisible in RTL equations. `unwrapTokenText()` fixes it. Original task text: (as above) `scripts/gen-arabic-alphabet.mjs` reads `UnicodeData.txt` (commit a copy under `scripts/data/`; don't download it at runtime) and writes `symbols/arabic-alphabet.ts`: one glyph symbol per assigned U+1EE00–1EEFF char, with `font: 'arabicmath'`, `atom: 'mathord'`, `unicode`, and `latex.body` set to the char. Names: `ar` + a variant prefix (`Init`, `Tail`, `Stretch`, `Loop`, `DoubleStruck`; none for the plain isolated form) + the letter's transliteration (`arAlef`, `arInitBeh`, `arDoubleStruckJeem` …). Register it in `symbols/index.ts`. | 143 symbols, all pass `validateSymbol`; a test renders 5 of them with no issues |
| M8 ✅ | [OC] | **The Arabic half is done by Claude:** `EquationDialog` has tabs **رموز عربية** (new `ArabicSymbolGallery.svelte` + `src/lib/math/arabic-gallery.ts`: 13 Arabic notation templates, the functions, the letters grouped by variant, and the user's own symbols, with diacritic-insensitive search; it re-renders on `$mathRegistryVersion`) and **رموز LaTeX** (the old `KatexGallery`, unchanged). **What's left for opencode:** the catalog refactor of `KatexGallery` described below (data file + search). **Revised:** do **not** put the KaTeX built-ins (`\frac`, `\alpha` …) into the registry. It rejects shadowing built-ins, and `\frac → \frac` would be self-referential. Instead, move today's hard-coded arrays from `KatexGallery.svelte` into a plain data file `src/lib/math/katex-catalog.ts` (same `{latex, preview, code}` shape, Arabic category labels). The gallery shows those categories **plus** one category per registry `SymbolCategory` from `getSymbols()`, which re-renders on `$mathRegistryVersion`. Add a search box using `searchSymbols()` for registry items and `normalizeArabic` for catalog labels. | Same catalog items as before plus registry categories; searching "جيب" finds `\jaa` |
| M9 ✅ | [OC] | (as above) `SymbolEditorDialog.svelte`, mounted in `App.svelte`. **It opens when `$symbolEditorRequest` is non-null** (prefill `name` from it) and **sets it to `null` on close.** Fields: name, Arabic label, keywords, category, kind (macro body or Unicode char + atom), LaTeX body. Live preview via `renderMath`, and validation via `validateSymbol` before saving. Save with `saveWorkspaceSymbols([...existingUserSymbols, sym])`; existing user symbols come from `getSymbols().filter(s => getSymbolSource(s.name) === 'user')`. Also add a toolbar button that sets `$symbolEditorRequest = {}`. | Clicking ⚠ on `$\foo$` opens the dialog with "foo" filled in; after saving, the preview re-renders without ⚠ and `math-symbols.json` holds the symbol |
| M11 ✅ | [OC] | Docs: in AGENTS.md add `src/lib/math/` to the layout and two conventions: "import math only from `$lib/math`; never import `katex` elsewhere" and "custom symbols go through the registry (validateSymbol)". Mention `$$[rtl]` as experimental in the user-facing help or template text, if a help page exists. | — |
| M12 ✅ | [OC] | `EquationDialog.svelte`: show `MathIssue` codes. For `undefined-macro`, add a "تعريف الرمز" button that sets `$symbolEditorRequest = { name }` (same flow as the ⚠ in the preview). | Button opens M9 prefilled |
| M13 ✅ | [CL] | **Done by Claude:** the equation dialog has an options row:
  - direction (يسار ← يمين / يمين ← يسار, which inserts `$$[rtl]`)
  - mode (مستقلة `$$…$$` / ضمن السطر `$…$`)
  - an optional label (`{#eq:…}`, validated)

  The preview follows the options, gallery items insert at the caret, and the options are remembered between openings. The snippet logic is `buildEquationSnippet()` in `src/lib/math/equation-snippet.ts`, which is tested. Original task text: Add `[rtl]` / `[ltr]` toggle buttons (or a checkbox "اتجاه عربي") to `EquationDialog` that insert `$$[rtl]` instead of `$$`. The live preview uses `renderMath(..., { dir })`. | Inserted equation renders RTL in the preview |
| M14 ✅ | [CL] | **Bidi in LTR KaTeX output:** stop the browser from reordering atoms when Arabic sits next to operators or numbers. **Done:** `isolateArabicRuns()` in `katex-instance.ts` wraps each Arabic run of the visible HTML layer (not the MathML layer) in `<span class="sw-ar" dir="rtl">`. `app.css` sets `bidi-override; direction: ltr` on `.katex-html` and every descendant, because each nested inline-block starts a new bidi context, and makes `.sw-ar` an RTL isolate. KaTeX merges adjacent same-class characters, so a word or a `\text{}` phrase is one run and stays joined. Verified in the running app by DOM positions (`س → 0` at x 72 → 95 → 119; `ب + 12` in order) and a screenshot (`docs/images/math/ltr-bidi-fixed.png`); `math-bidi.test.ts`. **Known limit:** adjacent Arabic variables without a space or command between them (`$سص$`) are merged by KaTeX into one run, so they join like a word. Write `س\,ص` or `س \cdot ص` for a product. | `\nihaya_{س \to 0}` shows `س → 0` left to right; Arabic words stay joined; tests on the produced HTML plus a screenshot |
| M15 ✅ | [OC] | Katib Math follow-ups: shrink the WOFF2 by dropping Amiri's ornamental `ss0x` alternates in `build.py` (keep a test that shaping still joins `جتا`); add a Bold build if wanted. | WOFF2 smaller; `npm run test` green |
| M16 ✅ | [CL] | **Mirrored operators, Arabic signs and number sets** (`symbols/arabic-operators.ts`, done 2026-11-11):
  - **Mirrored operators**, each KaTeX's own operator flipped by CSS (`.sw-mirror`): `\rsum`, `\rint`, `\riint`, `\riiint`, `\roint`, `\roiint`, `\rsqrt{x}`, `\rroot{n}{x}`, `\rpartial`, `\rexists`, `\rnexists`, `\ranglesign`, `\rmeasuredangle`, `\rpropto`, `\rcomplement`. They keep their size, limits and spacing, and radical content is flipped back. In `[rtl]` equations they carry no flip, because Katib Math's `rtlm` mirrors everything there.
  - **Unicode's Arabic math signs**: `\arCubeRoot` ؆, `\arFourthRoot` ؇, `\arRay` ؈, `\arPercent` ٪, `\arPermille` ؉, `\arPerTenThousand` ؊.
  - **Number sets** `\arNaturals` ط, `\arIntegers` ص, `\arRationals` ن, `\arReals` ح (double-struck) and `\arComplex` ك (bold, because Unicode has no double-struck Kaf).

  The gallery has groups for each. Verified in the app: ∑ → Ƹ with upright limits, the radical sign on the right with readable content, number sets in order. Tests are in `arabic-symbols.test.ts`. LaTeX bodies use `\reflectbox` (graphicx) for E3. | — |
| M17 ✅ | [OC] | **Possible further Arabic notation; confirm with the author first, because conventions differ between countries:**
  - GCD/LCM abbreviations (ق.م.أ / م.م.أ) as `\operatorname` macros
  - a determinant/matrix-name convention (محدد)
  - modulo (باقي القسمة)
  - an Arabic factorial convention (the `!` before the number in RTL texts; check with the curriculum)
  - Arabic interval notation with `؛` as separator
  - templates for set-builder notation with `،`

  Implemented (2026-11-11, all confirmed by the author): `\arGcd`, `\arLcm`, `\arDet`,
  `\arMod` and `\arFact` in `symbols/arabic-notation.ts`; open/closed/half-open
  interval and set-builder templates in `arabic-gallery.ts`. Tests:
  `arabic-notation.test.ts`.

  Each one is a `fn()`/macro entry plus a test. | Author picks the conventions; each new symbol renders with no issues |

### Phase 4 — Exporters

| ID | Owner | Task | Done when |
|---|---|---|---|
| E1 ✅ | [OC] | **Fix `escapeLatex`**: `\`→`\textbackslash{}`, `~`→`\textasciitilde{}`, `^`→`\textasciicircum{}`; others as now. Unit tests. | Tests pass |
| E2 ✅ | [OC] | **LaTeX preamble**: add `amsmath, amssymb, mathtools`, `unicode-math` (XeLaTeX branch) with **`\setmathfont{KatibMath-Regular.otf}`** (ship `fonts-src/katib-math/dist/KatibMath-Regular.otf` next to the exported `.tex`, or point `Path=` at it), configurable Arabic text font with cross-platform default (Amiri), `numerals` from the app's digit-style setting; emit `\label{eq:x}` and `\eqref{eq:x}` for refs. | Exported `Examples` project compiles with `xelatex` (document the command) |
| E3 ✅ | [CL] | **Done and compile-verified with Tectonic 0.17 (XeTeX)**; see status below. **Registry → LaTeX** (`to-latex.ts`): collect only symbols used in the document, emit `\usepackage`s and `\newcommand`s into the preamble. Language switching for LTR blocks inside RTL docs (`\begin{english}`/`\textenglish`). | A doc using M4/M5 symbols compiles |
| E4 ✅ | [CL] | **Typst math**: use the `mitex` Typst package to render LaTeX math (emit `#import "@preview/mitex:…": *` and `#mitex(`…`)`/`#mi(`…`)`), registry macros passed as mitex definitions; fix the invalid numbered-block syntax. | Exported `.typ` compiles with `typst compile` |
| E5 ✅ | [OC] | **DOCX via Pandoc**: pass `-f markdown+latex_macros+tex_math_dollars`, `-M lang=ar`, `-M dir=rtl` (when RTL), a bundled `reference.docx` with Arabic styles (Amiri, RTL paragraphs), and prepend the registry `\newcommand` header from `to-pandoc.ts`. Convert app-specific syntax to Pandoc syntax first (from the AST, P2.1, not from raw markdown). | Word opens the file with RTL paragraphs and editable equations |
| E6 ✅ | [OC] | Cross-platform Pandoc lookup (`pandoc` / `pandoc.exe`), clear Arabic error when missing. | — |

#### Phase 4 status (2026-11-12)

**Phase 4 is complete.** opencode did E1, E2, E5 and E6. Claude's **E3 and E4 are done and both compile-verified** (2026-11-14, details below).

**E3/E4 (Claude, 2026-11-14):**
- **Shared macro layer** `src/lib/math/tex-macros.ts`, used by LaTeX, Typst and Pandoc:
  - `collectUsedSymbols()` finds the registry symbols a document uses, *transitively* and in dependency order (`\arReals` brings `\arDsHah`)
  - `expandMacros()` expands them recursively, keeping operators as operators (`\rsum_{…}` keeps its limits)
  - helpers `stripHtmlClass`, `unwrapCommand`, `closingBrace`

  This also fixed **DOCX**: `to-pandoc.ts` expanded only one level and missed symbols used inside other symbols.
- **E3** `src/lib/math/to-latex.ts`:
  - `latexSymbolSetup()` defines only the used symbols with `\DeclareRobustCommand`, plus a `\swmirror` helper (`\mathpalette` + `\reflectbox`, so mirrored big operators keep their size and limits) and the packages they need
  - `textModeArabic()` puts `\textarabic` inside `\text{}` in math
  - `arabicInMathForLatex()` wraps Arabic in formulas
  - Symbol fixes: mirrored operators' LaTeX is now `\swmirror{…}` (`\reflectbox{\sum}` would not compile), and `\arComplex` no longer contains KaTeX's `\htmlClass`.
- **LaTeX exporter** (`latex-exporter.ts`):
  - XeLaTeX whenever the document is RTL, contains Arabic, or uses registry symbols; pure-Latin documents stay on pdfLaTeX
  - polyglossia main and other language from the document. Latin passages in Arabic documents get `\textenglish`, whole Latin paragraphs the `english` environment, and the reverse for English documents.
  - code always left-to-right
  - `amssymb` dropped under `unicode-math`
  - `[ref:eq:N]` to a *labelled* equation now resolves to its label (it used to dangle)
  - inline `\footnote{}`; unknown `listings` languages omitted (they stopped compilation)
  - Arabic academic-block labels (نظرية 1); figures and tables as floats with captions; title via `\maketitle` without repeating the H1
  - `$$[rtl]` equations carry a comment (LaTeX has no RTL math)
- **E4** `typst-exporter.ts`, rewritten on **mitex 0.2.7**:
  - math via `#mitex()` / `#mi()` with registry macros pre-expanded (glyphs → their Unicode characters, drawn by Katib Math)
  - numbered equations labelled `<eq:label>` / `<eq-N>` and real `@` references
  - Arabic documents number on the left with `(١)`
  - math forced LTR inside Arabic paragraphs, and Latin citations and references in LTR boxes
  - inline `#footnote[]`, `table.header`, `#quote`, `#raw`, a poetry grid, academic blocks with the bar on the start side, and a references section
  - the old invalid `$x $ (1)$` and bibliography-dictionary syntax are gone
- **Document language**: `parseDocument()` now detects `lang`/`direction` from the prose (Arabic letters ≥ Latin → `ar`). Previously only the export button forced RTL on everything. `MathBlockNode.dir` carries `[rtl]`.
- **Verified:** **all six exports compile with the real Typst compiler** (typst-py 0.15.2, `mitex` fetched from Typst Universe, fonts Katib Math + Amiri): a demanding Arabic sample, four fixtures, and an English document with Arabic math. I checked the rendered page visually; that check found and fixed the left/right placement of equation numbers, citation bidi and the block-bar side. `exporters-phase4.test.ts` (18 tests) covers macro collection and expansion, the LaTeX setup, **structural validity of every exported `.tex`** (balanced environments and braces), language switching, refs, the Typst output and Pandoc transitivity. 267 tests pass.
- **LaTeX compile-verified with Tectonic 0.17 (XeTeX engine).** All six exports compile with **0 errors and 0 missing characters**: the Arabic sample, four fixtures, and the English document with Arabic math. I checked the rendered PDFs visually:
  - mirrored ∑ and √ with upright limits, and double-struck Arabic letters
  - equation numbers `(١)` on the left, `نظرية 1`, footnotes, references, the table, LTR code and poetry

  The compiles found four bugs, all fixed with regression tests:
  1. **The Arabic math alphabet went missing in XeLaTeX.** `unicode-math` does not map U+1EE00–1EEFF, so XeTeX looked in Computer Modern ("Missing character … cmmi12"). Glyph symbols are now `\mathord{\text{\swmathglyphs 𞺡}}`, with `\swmathglyphs` = Katib Math as a text font.
  2. **`\texttt{\textenglish{…}}` in Arabic stopped compilation** (polyglossia: the mono font has no Arabic). It is now `\textenglish{\texttt{…}}`, language first. `\lstset` sets a monospace font with no visible-space marks.
  3. **Fences holding Arabic prose** (common in classical notes) went through `listings`, which cannot shape Arabic, and the mono font has no Arabic. They are now Arabic quote blocks with their line breaks.
  4. **Section numbering started at 0.1** when the only H1 became the title. Headings now shift up one level (`publishing/title.ts`, shared with Typst). With Arabic-Indic numerals, section numbers use `-` (`١-١`), because the Arabic zero ٠ is a dot and `١.١` reads as ١٠١.
- **How to re-check:** use Tectonic (official release, a single executable). For a test copy without Amiri installed, point `\setmainfont`/`\arabicfont` at the Amiri `.ttf` files with `Path=./`. Typst: `pip install typst` into `fonts-src/.venv` with `--font-path` to `fonts-src/katib-math/dist` and the Amiri files.
- **Known limits (by design):** Typst and LaTeX have no RTL math, so `[rtl]` equations export left-to-right with a note. Typst exports mirrored operators unmirrored, because mitex cannot flip glyphs. Word gets them unmirrored too.

- **E1:** `escapeLatex` is a single-pass map (`\textbackslash{}`, `\textasciitilde{}`, `\textasciicircum{}`; the rest `\{ \} \& \% \$ \# \_`). Tests in `latex-export.test.ts`.
- **E2:** `buildLatexPreamble()` adds `amsmath`, `amssymb`, `mathtools`; for RTL it adds `fontspec` + `unicode-math` + `polyglossia`, `\setmainfont`/`\newfontfamily` for the configured Arabic font (default Amiri) and `\setmathfont[Path=./]{KatibMath-Regular.otf}`. `numerals` comes from `meta.digitStyle` (`eastern`→mashriq, `western`→maghrib, `auto`→document direction). Math blocks emit `\label{eq:…}` (explicit label or number) and refs emit `\eqref{eq:…}`. `HierarchyTree.exportAs` passes `digitStyle` and the typography font into the model. Compile command documented in `docs/math-fonts.md`. **XeLaTeX is not installed on this machine**, so the compile itself was not run.
- **E5:** `publishing/pandoc-markdown.ts` renders the AST (not raw markdown) to Pandoc Markdown; `math/to-pandoc.ts` emits the used symbols' `\newcommand` header and pre-expands macros inside math (Pandoc's `latex_macros` does not expand display math). The backend passes `-f markdown+latex_macros+tex_math_dollars`, `-M lang=…`, `-M dir=rtl` for RTL, `--reference-doc`, and `--citeproc --bibliography=references.bib` when present. `src-tauri/resources/reference.docx` is a Pandoc default reference patched to Amiri, RTL runs and RTL paragraphs, and is bundled via `tauri.conf.json`.
  Verified with Pandoc 3.10: the generated DOCX has OMML equations, `<w:bidi/>` paragraphs, `<w:rtl/>` runs and Amiri styles. Rust test `docx_export_runs_pandoc_when_available` skips when Pandoc is absent.
- **E6:** `find_pandoc()` checks `pandoc.exe`/`pandoc` next to the executable and in the resource dir, then PATH; a missing binary returns an Arabic error with the installation URL. Rust tests cover both candidate names and the error.

### Phase 5 — Arabic-language fixes

| ID | Owner | Task | Done when |
|---|---|---|---|
| L1 ✅ | [OC] | **Spellcheck tokeniser**: in Rust, tokenise on Unicode word boundaries (`unicode-segmentation` crate), strip tashkeel (U+064B–U+065F, U+0670) and tatweel (U+0640) before `dict.check`, return `{word, start, end, suggestions}` offsets on the *original* text; length check via `chars().count()`; remove the per-call `.clone()`. Rust unit tests with vocalised Quranic text. | `كَتَبَ الطالبُ` yields no false fragments |
| L2 ✅ | [OC] | **Dictionary FTS5**: one-time build script that adds a normalised `word_norm` column + FTS5 table per dictionary (or one combined table); keep a single pooled `Connection` in Tauri state. | Search latency < 50 ms on a typical root (measure & note) |
| L3 ✅ | [OC] | Direction detection via first strong character (shared helper `detectDir(text)` in `src/lib/bidi.ts`) used by list/table rendering. Tests. | - |
| L4 ✅ | [OC] | Document-level language setting (front-matter `lang: ar|en`) drives figure/table/equation labels and equation-number digits. | - |

#### Phase 5 status (2026-11-15)

All four Phase 5 tasks are done.

- **L1:** `unicode-segmentation` tokenises on word boundaries; `strip_arabic_marks()` removes tashkeel, dagger alif, tatweel and Quranic marks before Hunspell. `SpellError` now carries UTF-16 `start`/`end` offsets (textarea-compatible) plus the original `word`; duplicate suggestions are deduplicated by the normalized form. The dictionary is no longer cloned per call. Rust tests cover vocalized Quranic text, offsets, mixed text and single letters.
- **L2:** `scripts/build-dict-fts.py` adds `word_norm`/`root_norm` and an external-content FTS5 table per lexicon (idempotent; ~3 s; DB 165 → 177 MB). `DictState` keeps one pooled `Connection`; `search_dictionary` uses normalized prefix FTS (`"query"*`) with a `LIKE` fallback for unbuilt databases. Measured on the real DB: **0.02–0.12 ms** per query (well under 50 ms); documentation added to README/AGENTS.
- **L3:** `src/lib/bidi.ts#detectDir()` implements first-strong-character detection and is used for list and table `dir` attributes. Tests cover Arabic/Latin, numbers/punctuation, presentation forms and mixed text.
- **L4:** `src/lib/frontmatter.ts` parses flat front-matter; `md/parser.ts` strips it and sets `labelLang`/`documentLang`. `decideArabicNumbers()` follows that language in `auto` digit mode; figures/tables/blocks use `labelLanguage()` and block refs carry their language. Publishing `parseDocument()` also reads front-matter for `meta.lang`/`direction`/`title`. Tests cover `lang: ar`/`en`, stripped output, labels, equation/list digits and export metadata.

### Phase 6 — Editor & performance (Claude)

| ID | Owner | Task | Done when |
|---|---|---|---|
| X1 ✅ | [CL] | **Migrate textarea → CodeMirror 6** with `EditorView.perLineTextDirection`, markdown + LaTeX-in-math highlighting, native history (removes the custom stack), decorations for spelling and math diagnostics, `\` autocomplete from the registry. Keep the `insertAtCursor` API so all dialogs keep working. | All toolbar actions and dialogs work; undo per tab is native |
| X2 ✅ | [CL] | **Split `Editor.svelte`**: toolbar component, dialog host (one `activeDialog` enum instead of 20 booleans), editor core. | Editor.svelte < 400 lines |
| X3 ✅ | [CL] | **Incremental preview** for long documents: render per top-level block with caching keyed by block source hash; or render only the visible chapter. | 300-page fixture stays responsive |
| X4 ✅ | [OC] | Move hadith/Quran fuzzy search into a Web Worker (if hadith stays JSON) — skip if P1.8 moved it to SQLite FTS. | — |

#### Phase 6 status (2026-11-15)

X1–X4 are done (X1–X3 by Claude, X4 by opencode).

- **X1 — CodeMirror 6** (`src/lib/editor/`, `CodeEditor.svelte`):
  - **Direction:** per-line text direction from the first strong letter, with the formula's TeX excluded. Blank lines inherit the editor's direction.
  - **Highlighting:** Markdown, plus LaTeX inside math (commands, registry symbols, braces, scripts, comments).
  - **Bidi:** each formula is a left-to-right bidi isolate (`bidiIsolatedRanges`), so the cursor moves logically. Arabic runs inside a formula are right-to-left islands, so `\rsum_{ك=1}^{ن}` shows in source order.
  - **History:** native undo/redo, one `EditorState` per note, so undo never crosses notes. The custom stack (`note-history.ts`) is gone.
  - **Lists:** Enter continues lists (`list-continuation.ts`).
  - **Autocomplete:** `\` inside math offers registry symbols and KaTeX catalog commands, ranked by prefix, substring and Arabic keyword. Each comes with a rendered preview and the caret inside the first argument.
  - **Diagnostics:** math problems from the preview's warnings (located by line or by TeX, so inline formulas too) and spell-check results (UTF-16 offsets from L1) appear as `@codemirror/lint` underlines with Arabic messages.
  - **Keybindings:** the store's bindings and Ctrl+1–6 work as before.
  - **API:** dialogs use `$editorApi` (`insertAtCursor`, `appendText`, `replaceRange`, `replaceAll`, `scrollToLine` …), which replaces `editorRef`.
- **X2 — split:**
  - **Files:** `Editor.svelte` (26 lines) composes `EditorToolbar`, `CodeEditor`, `EditorInsertBar` and `EditorDialogs`.
  - **Dialogs:** one `activeDialog` store; the table editor carries its table.
  - **Commands:** shared in `src/lib/editor/commands.ts`.
- **X3 — 300-page fixture** (`__tests__/fixtures/long-document.ts`: ~79k words, ~5,000 formulas, 1,200 footnotes):
  - **Blocks:** `renderDocument` returns `blockHtml` per top-level block. Raw HTML that wraps Markdown stays one block.
  - **Preview patching:** `PreviewBlocks` sanitises and replaces only changed blocks. Editing one paragraph re-sanitises one block. Long notes (more than 400 blocks) use `content-visibility: auto`.
  - **KaTeX cache:** size-capped (~48 MB), with issues replayed. It is cleared when macros change.
  - **footnote_tail:** markdown-it-footnote's tail rule went from quadratic to linear.
  - **Settled content:** the outline and statistics follow `settledContent` (the text after typing pauses) instead of every keystroke.
  - **Incremental math ranges:** math ranges in the editor update incrementally. Randomized tests compare them with a full scan over 12,000 edits.
  - **Debounce:** the preview debounce adapts (twice the last render time).
  - **Measured in Chromium on the fixture:**

    | Step | Before | After |
    |---|---|---|
    | Keystroke in the editor | — | 15–25 ms |
    | Render after an edit | 1.3 s | 0.12 s (Node) / ~0.4 s (browser) |
    | Preview DOM update after an edit | full re-sanitise of 11 MB | one block, ~120 ms including layout |
- **X4 — hadith FTS5 instead of a Web Worker:**
  - P1.8 kept the JSON books, so this task did the deferred SQLite conversion.
  - **Build:** `scripts/build-hadith-db.py` creates `src-tauri/db/hadith.sqlite` (git-ignored, ~124 MB) with `books`, `chapters` and `hadiths` tables plus an external-content FTS5 index over normalized Arabic, normalized chapter headings and English. 9 books, **40,943 hadiths**, ~9 s to build.
  - **Query:** `HadithState` pools one connection; `search_hadith` normalizes tashkeel/alif/ya/ta/waw, turns each token into a quoted prefix and joins with `AND`, ranks with `bm25` (Arabic weight 10, chapter 2, English 1). Typical queries 0.02–0.5 ms; very common words (الصلاة، prayer) ~35–40 ms.
  - **Frontend:** `hadith.ts` asks `get_hadith_status` first and uses FTS when present. Without the database it still loads the nine JSON books and builds the fuse.js index, so a clean checkout and the installer keep working.
  - **Tests:** query normalization, Arabic/chapter/English/multi-term matching, row/book counts.
  - The Qurʾān search stays in memory: 6,236 verses are small enough and do not need a worker.
- **Fixes found on the way:**
  - A blockquote with `dir="auto"` always resolved to LTR, because the paragraphs inside carry their own `dir`. It now takes the direction of its first strong letter.
  - List direction detection copied the whole token array for every list.

### Phase 7 — Polish (opencode)

- [x] Dialog consistency: focus trap, `Esc` closes, `Enter` confirms, return focus to editor.
- [x] Extract Arabic UI strings into `src/lib/i18n/ar.ts` (no behaviour change) as groundwork for an English UI.
- [x] Section numbering in Arabic ordinal words (الفصل الأول، المبحث الثاني…) using `tafqit.ts` ordinals — listed as missing in the feature-status file.
- [x] Clean `ARCHITECTURE.md` to match the code after Phases 1–3.
- [x] Commit the pending `TableEditor.svelte` / `table-utils.ts` work with tests for `extractTableAt` / `tableToMarkdown` (round-trip property: parse → serialise → parse is identity).

#### Phase 7 status (2026-11-16)

All five polish tasks are done.

- **Dialogs:** `src/lib/dialog-a11y.ts` provides initial focus, a Tab trap, Escape-to-close and optional Enter confirmation. `EditorDialogs` wraps every editor dialog with it and returns focus to CodeMirror on close; Search, New Project, Quick Open, Assets, the symbol editor, Tafqit and Date dialogs use it too. New Project, the table dialog, Tafqit and Date confirm on Enter.
- **i18n:** `src/lib/i18n/ar.ts` is the typed Arabic catalogue, read through `t()` from `src/lib/i18n/index.ts` (supports `{name}` placeholders). The toolbar, insert bar, tabs, outline, backlinks, stats, global search, quick open, new-project, assets, hadith and the main dialog titles are migrated with no behaviour change. Content inserted into notes stays out of the catalogue.
- **Section numbering:** `toArabicOrdinal()` in `tafqit.ts` (الأول، الحادي عشر، الحادي والعشرون، المائة…). Front matter `number-sections: ar|en`, or the `sectionNumbering` render option, prefixes headings (الفصل/المبحث/المطلب/الفرع) with counters that reset at deeper levels. It flows through preview, outline and the publishing AST; already-labelled headings are left alone and the Markdown source is untouched.
- **ARCHITECTURE.md:** rewritten for the CodeMirror editor, incremental preview, front-matter/section numbering, the FTS databases, current commands and the 22-command backend.
- **Table work:** `src/lib/__tests__/table-utils.test.ts` covers `extractTableAt` ranges/captions/alignment, the `parse → serialise → parse` identity for pipe tables, merged-cell HTML, auto-numbering, CSV/Tab parsing and `cloneTable` isolation.

### Phase 8 — One editor, many views (re-planned 2026-11-18)

**Why the plan changed.** The first Phase 8 split the app into three modes. Writer edited Markdown in CodeMirror; Editor edited a ProseMirror document. Two editing engines over one file meant every feature was built twice and behaved twice:
- bullets and numbering
- Enter and Tab
- undo
- paste
- shortcuts

Markdown/LaTeX users were at home in Writer mode, but Word users — most Arabic academics, students and editors of classical texts — were left in a second-class mode.

**The new direction:** one editor for everyone, with *views* instead of modes. The note is a document of blocks that you write on directly, as in Notion or RemNote. Markdown (with LaTeX for math) stays the file format, clean and diffable, but nobody has to see it. Markdown habits still work, as typing shortcuts.

**Design principles** (taken from Notion and RemNote):

1. **One surface, everything is a block.** Paragraphs, headings, lists, equations, tables, Quran verses, hadith, poetry and theorem boxes are all blocks with the same handle, menu, drag-and-drop, undo and keyboard behaviour. A feature is built once.
2. **Insert from where you are.** `/` opens a searchable menu of everything that can be inserted (Arabic and English keywords). `@` cites a reference. `[[` links a note. `$` starts a formula. Dialogs remain only for big tasks, such as browsing hadith or editing a symbol.
3. **Chrome appears when needed.** These appear only when relevant:
   - a block handle on hover
   - a small toolbar on a selection
   - a popover on a formula or footnote
   - side panels hidden until asked for

   A slim formatting bar stays at the top, so Word users find bold, lists and styles where they expect them, and it can be hidden.
4. **Keyboard-first, mouse-friendly.**
   - Markdown shortcuts as you type (`#`, `- `, `1. `, `> `, `**`, `$`, `---`).
   - Tab and Shift+Tab to nest.
   - Ctrl+Shift+↑/↓ to move a block.
   - Everything also reachable by mouse.
5. **Pages are notes, notes are pages.**
   - The tree is a sidebar of nested pages, with breadcrumbs, sub-page links inside the text, and a backlinks section at the end of each page (RemNote-style).
6. **Views change the chrome, never the data.** Write, Review, Publish and Source are the same document, selection and undo history.
7. **Styles, not formatting.** Named styles stay the only way to change how text looks (8.0 F3). Notes never contain CSS.

| View | For | What changes |
|---|---|---|
| **كتابة — Write** (default) | writing | the editor alone, centred; optional focus mode (dim other paragraphs, typewriter scrolling) |
| **مراجعة — Review** | revising | suggestion mode on, comments in the margin, the checks list |
| **نشر — Publish** | laying out | the same document cut into pages (8.5), with the layout panel |
| **المصدر — Source** | power users | the Markdown in CodeMirror, opened at the current block; edits there come back to the document |

#### 8.0 Foundations (done; all carry over)

| ID | Owner | Task | Done when |
|---|---|---|---|
| F1 ✅ | [CL] | **Mode shell.** `appMode` store (`writer` / `editor` / `publisher`), remembered per open tab. A mode switcher in the top bar: three segments, Ctrl+Alt+1/2/3, all strings in `i18n/ar.ts`. A `ModeShell.svelte` arranges the panels per mode; the existing components move into it unchanged. | Switching modes keeps text, caret and undo; tests for the mode store |
| F2 ✅ | [CL] | **Source map.** Every rendered block carries `data-src-from/to` (markdown-it `token.map` plus character offsets). Inline offsets come from a renderer plugin that re-locates text tokens in the block source. API: `sourceToView(pos)` and `viewToSource(node, offset)`. | Property test: for random documents every mapped range equals its source slice |
| F3 ✅ | [CL] | **Style model** (`styles.json`). Paragraph styles (متن، حاشية، عنوان فصل، شاهد شعري، آية، اقتباس، تعريف) and character styles (مصطلح، علم، تشديد). Each holds font, size, weight, colour, line height, alignment, indents, spacing and numbering. In Markdown: block attributes `{.حاشية}`, spans `[نص]{.مصطلح}` (Pandoc syntax, `markdown-it-attrs`, attribute allow-list, sanitised). Exported as CSS classes, Typst `show` rules, LaTeX environments and DOCX styles. | Same styled sample in preview, Typst, LaTeX and DOCX |
| F4 ✅ | [CL] | **Page model** (`layout.json`), validated like `MathSymbol`:<br>• page size and orientation; inner/outer margins; binding side (right for Arabic)<br>• columns; header/footer templates; first-page and chapter-opening variants<br>• page-number style (Arabic-Indic, Western, abjad for front matter, Roman); chapter start (any/odd)<br>• widows/orphans; baseline grid<br>• **regions** for the classical layouts (main text, commentary, margin glosses, apparatus)<br>Exported to CSS `@page`, Typst `#set page`, LaTeX `geometry` + `fancyhdr`, DOCX sections. | Schema, validation and four exporters; Typst and Tectonic compile checks |
| F5 ✅ | [CL] | **Layout preset registry**: `registerLayout()`, like `registerTemplate()`. A preset = page model + styles + master pages + numbering + typography rules + a thumbnail. Presets are data, so users can save their own from the Publisher. | Built-in presets load; a user preset round-trips through the workspace |

#### 8.0 status (2026-11-17)

F1–F5 are done (Claude). 415 tests pass; typecheck and build are clean.

- **F1 — modes** (`src/lib/modes.ts`, `ModeSwitcher.svelte`, `App.svelte` workspace):
  - **Switcher:** Writer / Editor / Publisher in a bar beside the tabs; Ctrl+Alt+1/2/3; the mode is remembered per note.
  - **Same note:** the editor stays mounted in every mode, so text, caret and undo are untouched.
  - **Position sync:** switching carries the position both ways through the source map (verified in the browser: Writer→Editor puts the caret's heading at the top; Editor→Writer puts the caret on the paragraph at the top of the view).
  - **Editor mode:** the rendered document full width with a styles panel (`StylesPanel.svelte`). Click a paragraph or heading, pick a paragraph style; the change is one undoable edit.
  - **Publisher mode:** the document on a page sheet sized by the layout (`.page-sheet`, from `pageLayoutToCss`) on a grey desk, with `LayoutPanel.svelte` (presets by category; size, margins, type size, leading, columns, mirroring, page numbering), saved to `layout.json`. It is a continuous galley: pagination is PB2.
  - The plan's `ModeShell.svelte` became a `.workspace` block in `App.svelte` (mode classes on one element) — fewer moving parts.
- **F2 — source map** (`src/lib/source-map.ts`):
  - **Blocks:** `renderDocument().blockRanges` (from token line maps, front-matter offset included) become `data-src-from/to` on every preview wrapper, kept wrappers included.
  - **Inline:** greedy alignment of visible text with the block source (markup skipped; Arabic-Indic digits, typographic quotes and whitespace accepted; formulas masked out and treated as atomic).
  - **API:** `viewToSource`, `sourceToView`, `topVisibleSource`, `scrollPreviewTo`.
  - **Tests:** property tests on random documents (every mapped character equals its source character; source→view→source returns to the same position for visible words), formulas, shifted blocks, front-matter.
- **F3 — named styles** (`src/lib/layout/styles.ts`, `src/lib/md/styles.ts`):
  - **Syntax:** `{.حاشية}` at the end of a paragraph or heading, `[نص]{.مصطلح}` spans, `[نص]{style="…"}` direct formatting.
  - **Own attribute rule, not `markdown-it-attrs`:** that plugin deleted Quran quotations in braces (`{إن الصلاة …}`) and interlinear glosses (`word{%gloss%}`). The in-house rule accepts only `.class`, `style=`, `dir=`, `lang=`; anything else stays text. Inline CSS is filtered to typographic properties.
  - **Defaults:** متن، شرح، حاشية، آية، شاهد شعري، اقتباس، تعريف، عنوان فصل; character styles مصطلح، علم، تشديد، متن ممزوج.
  - **Targets:** preview CSS (style name = class), Typst functions, LaTeX environments/commands (`xfp` for relative sizes on older TeX), Word custom styles through Pandoc `custom-style`, and the Markdown exporter round-trips the syntax.
  - **Stored in `layout.json`** (`styles` beside the preset), not a separate `styles.json`: one project file for presentation.
- **F4 — page model** (`src/lib/layout/page.ts`):
  - **Model:** size/orientation, inner/outer margins with binding side, mirroring, columns, type size and leading, running heads with `{title}`/`{chapter}`/`{page}`, chapter starts, page-number styles (Arabic-Indic, Western, abjad with the classical forms — يا، يه — Roman), widows/orphans, regions for the classical layouts. Validated with Arabic messages.
  - **Targets:** CSS `@page` + page-sheet variables, Typst `#set page` (mirrored margins, running heads, "١" numbering), LaTeX `geometry` + `fancyhdr` + `\pagenumbering` / polyglossia `\abjad`. Without a layout the exporters produce exactly what they did before.
  - **DOCX page geometry is not set**: Pandoc cannot take it from Markdown; it needs a generated reference document (PB6).
  - **Compile-checked:** a styled sample under three presets (modern book, thesis with abjad page numbers, two-column article) compiles with Tectonic and Typst, no errors or missing characters; PDFs checked visually (page sizes, running heads on the right in Arabic, styles).
- **F5 — presets** (`src/lib/layout/presets.ts`, `src/lib/layout-workspace.ts`):
  - **Registry:** `registerLayout()` with validation; twelve built-in presets (the eleven of 8.6 with sharh in its two variants). Templates suggest one (`layoutForTemplate`).
  - **Project file:** `{workspace}/layout.json` (preset, page overrides, styles, user presets), loaded on workspace init; invalid parts are dropped and reported, never the whole file. Front-matter `layout: hashiya` wins for one note.
  - **Exports** use the resolved layout and styles.
- **Fixed on the way:** a front-matter `title:` made the exporters drop the first H1 (the first chapter heading); now only an H1 equal to the title is dropped.

#### 8.1 Writer mode (done; becomes the Source view)

The Markdown editor stays as the Source view; focus writing and the status bar move into the Write view (UE10). Done earlier:

| ID | Owner | Task |
|---|---|---|
| WR1 ✅ | [OC] | Focus writing: hide side panels, dim all but the current paragraph, typewriter scrolling. |
| WR2 ✅ | [OC] | "Write in style" hints: the paragraph style of the current block shown in the status bar (from F3), with no formatting tools. |
| WR3 ✅ | [CL] | Preview follows the caret both ways (F2): click in the preview to move the caret, and the editor scroll moves the preview. |

#### 8.1 status (2026-11-17)

WR1–WR3 are done (Claude did the opencode tasks too, as asked). 429 tests pass; checked in the browser.

- **WR1 — focus writing** (`src/lib/writer.ts`, `focusExtensions` in `cm.ts`):
  - **Switch:** Ctrl+Alt+F or the status-bar button; Esc leaves (only when no dialog is open). Remembered across sessions; Writer mode only.
  - **Panels:** the tree, the preview and both toolbars are hidden; the text sits in a centred 780 px column. The editor itself is not re-mounted.
  - **Dimming:** every line outside the caret's paragraph is dimmed (heading = its own paragraph; a fenced block = one paragraph). The paragraph is found in a window of lines around the caret, so long notes stay fast.
  - **Typewriter scrolling:** the caret's line is kept mid-screen while typing or moving; padding above and below lets the first and last lines reach the middle.
- **WR2 — status bar** (`WriterStatusBar.svelte`): line and column, the current paragraph's style by its Arabic label («النمط: حاشية» / «متن عادي»), its word count, and the focus switch. Information only — styling stays in Editor mode.
- **WR3 — editor ⇄ preview** (`followSource` in `source-map.ts`):
  - **Scroll:** the preview follows the line at the top of the editor, placed proportionally inside its block, once per frame, and again after each render so it does not drift while typing.
  - **Click:** clicking text in the preview puts the caret at that word (mid-screen) — not on links, footnote marks or references, and not when text is being selected.
- **Also:** `{.style}` attribute blocks in the source are quiet grey left-to-right islands (like formulas), so they no longer scramble Arabic lines.

#### 8.2 Editor mode (done; becomes the core of the one editor)

| ID | Owner | Task | Done when |
|---|---|---|---|
| ED1 ✅ | [CL] | **A word processor over the note.** One continuous editable document (ProseMirror): type anywhere, Enter splits, Backspace merges, select across paragraphs, its own undo/redo. Changes are written back to the note as Markdown; untouched blocks stay byte-identical. | Untouched blocks byte-identical; edited notes re-read to the same document |
| ED2 ✅ | [CL] | **Named styles only.** Paragraph and character styles from the layout; the note keeps a short `{.name}` / `[text]{.name}` marker, never CSS. Writer mode folds the markers into small labels. | No CSS ever written into a note |
| ED3 ✅ | [CL] | **Styles panel:** apply, edit and create named styles with a live sample, saved in `layout.json`. | — |
| ED4 ✅ | [CL] | **Review:** suggestion mode (typing/deleting become CriticMarkup `{++ ++}` / `{-- --}`, accepted or rejected one by one or all; exports keep the text before suggestions) and comments in `{note}.review.json`. | Accept/reject round-trips; comments survive edits around them |
| ED5 ✅ | [OC] | **Consistency checks** shown as a list:<br>• unresolved references and citations<br>• duplicate labels<br>• equations never referenced<br>• terminology variants (a user glossary: الدالة / التابع)<br>• mixed digit styles<br>• Quran text that differs from the Tanzil source | Each check has fixtures |
| ED6 ✅ | [OC] | Clear formatting, shortcuts shared with `commands.ts`. | — |

#### 8.2 status (2026-11-18)

The first 8.2 version edited the rendered preview one block at a time and wrote direct CSS into notes. It did not feel like a word processor, it had no real undo and it filled notes with `style="…"`. **Editor mode was rebuilt on ProseMirror** (`src/lib/wysiwyg/`, `WordProcessor.svelte`). Claude did the opencode tasks too, as asked. Checked in the browser.

- **Document model** (`wysiwyg/schema.ts`, `from-markdown.ts`, `to-markdown.ts`):
  - **Editable content:** paragraphs, headings, quotes, lists, bold, italic, strike, links, character styles and suggestion marks are editable.
  - **Protected content:** everything else is shown rendered but kept as its exact source — formulas, citations, cross-references, footnote marks, images, tables, code, poetry, academic blocks and front matter. Double-clicking one opens it in Writer mode at that place.
  - **Round trip:** each block remembers its source and the spacing before it, so untouched blocks come back byte-identical. Edited blocks are re-serialised. Text that looks like Markdown is escaped, and spaces around emphasis are moved outside the delimiters.
  - **Tests:** the golden fixtures round-trip (`wysiwyg-roundtrip.test.ts`).
- **Sync:** changes are written to the note 120 ms after typing stops, as one minimal edit through `$editorApi` (so Writer mode and saving see them). An outside change, such as a note switch or a fix from the checks, reloads the document. Mode switches write pending changes first and keep the place.
- **Word-processor toolbar:**
  - undo and redo
  - body text or heading level
  - paragraph style
  - bold, italic, strike
  - character style
  - lists
  - clear formatting
  - comment
  - suggestion mode
- **Shortcuts:** Ctrl+Z, Ctrl+Y and Ctrl+B/I go through the configurable keybindings. Typing `- `, `1. `, `> ` or `#` starts a list, quote or heading.
- **Styles** (`StylesPanel.svelte`, `StyleEditor.svelte`): the caret's paragraph (or every paragraph in the selection) takes a paragraph style. A selection takes a character style. Styles are edited or created with a live sample. The alignment, indent and spacing controls are gone: those belong to styles.
- **Writer mode:** `{.name}` markers and `[text]{.name}` spans fold into small labels (`styleMarkersInLine`, a CodeMirror plugin with atomic ranges). The caret's line shows the raw syntax. Quran braces and glosses are untouched.
- **Review** (`wysiwyg/suggest.ts`, `ReviewPanel.svelte`):
  - **Suggestion mode:** typing becomes an insertion, and Backspace/Delete mark a deletion. Deleting your own suggested text removes it.
  - **Comments:** anchored by quote and context in the document's text, highlighted as decorations, and kept in `{note}.review.json`.
- **Checks** (`review/checks.ts`, `ChecksPanel.svelte`): unchanged. "Go to" now moves the word processor to the issue.
- **Removed:** the block-at-a-time editor (`DocumentEditing.svelte`, `editing/format.ts`, `editing/inplace.ts`), direct paragraph formatting, colour/size buttons, the format painter and "redefine style from paragraph".
- **Fixed on the way:** a selection point at the end of an element (offset = child count) mapped to the end of the whole block in the source map.

#### 8.3 The one editor (blocks, Notion/RemNote style)

Built on the 8.2 ProseMirror core (`src/lib/wysiwyg/`). The rule from 8.2 stays: anything the editor does not model yet is a protected block that keeps its exact source. Each task below turns one kind of protected block into a real editable one.

| ID | Owner | Task | Done when |
|---|---|---|---|
| SP1 ✅ | [CL] | **Spike, first.** On the 300-page fixture, build:<br>• inline math editing (UE4)<br>• one footnote edited in place<br>• a table<br>• lists with Arabic-Indic numbering<br>Measure keystroke-to-paint time, load time and memory. Decide whether one ProseMirror document per note scales, or whether long notes need section-level lazy rendering. | Written decision with measurements; typing stays under 30 ms p95 on the fixture |
| UE1 ✅ | [CL] | **Blocks.** A handle (⋮⋮) on the inline-start side of every block on hover:<br>• drag to move<br>• click for the block menu: turn into…, style, duplicate, delete, comment, copy link to block<br>Ctrl+Shift+↑/↓ moves a block, Ctrl+D duplicates it, and selecting several blocks works. | Same behaviour for every block type; tests on the commands |
| UE2 ✅ | [CL] | **Slash menu.** `/` at the caret opens a searchable list of every insertable block and inline item, with fuzzy Arabic and English keywords (fuse.js) and recently used items first. It replaces the insert bar. Big dialogs (hadith browser, symbol editor, table import) open from it. | Every item of today's insert bar and dialogs is reachable from `/` |
| UE3 ✅ | [CL] | **Selection toolbar and slim top bar.** Selecting text shows bold, italic, strike, character style, link, comment and "turn into formula". The fixed top bar (hideable) has undo/redo, heading/paragraph style, lists and the view switcher, and nothing else. | — |
| UE4 ✅ | [CL] | **Inline items edited in place:**<br>• **math:** a TeX popover with live preview, symbol autocomplete from the registry (M-tasks), the `$…$` input rule and RTL math<br>• **citation chip:** `@` opens the bibliography picker; click to change pages or prefix<br>• **cross-reference chip:** pick a label<br>• **footnote:** click to edit in a popover<br>• **wikilink:** `[[` with note search | No inline item needs the Source view any more |
| UE5 ✅ | [CL] | **Rich blocks:**<br>• display equations (popover like UE4, numbering, label)<br>• tables (`prosemirror-tables`: add/remove rows and columns, merge, alignment, caption)<br>• images with caption<br>• code<br>• dividers | Each round-trips through Markdown (golden tests) |
| UE6 ✅ | [OC] | **Arabic and academic blocks as blocks:**<br>• Quran verse (from the Quran dialog, with the Tanzil check)<br>• hadith with its source<br>• poetry (two hemistichs)<br>• theorem / definition / example / proof boxes<br>• matn/sharh containers<br>Each has a small settings popover. | Each round-trips; the classical-book template opens with no protected blocks |
| UE7 ✅ | [CL] | **One list behaviour.** Enter, Tab and Shift+Tab, Backspace at start, and numbering style from the layout (Arabic-Indic, Western, abjad) — identical in every view, because there is one editor. Checklists. | Tests for every list key |
| UE8 ✅ | [CL] | **Collapsible sections.** Fold a heading and everything under it (Notion toggles, RemNote outline folding). The outline panel and folded state are remembered per note. | — |
| UE9 ✅ | [CL] | **Pages, links, backlinks.**<br>• The tree becomes a page sidebar: nested pages, drag to reorder, icons, breadcrumbs above the title.<br>• Sub-page link blocks.<br>• A "linked from" section at the end of each page.<br>• The page title is an editable field above the text. | — |
| UE10 ✅ | [CL] | **Write view.** The editor alone, centred, with:<br>• focus mode (dim other blocks, typewriter scrolling)<br>• the status bar (style, word count)<br>Spell check and math warnings become editor decorations (today they are CodeMirror diagnostics). | Everything the Writer mode had is available here |
| UE11 ✅ | [CL] | **Paste and import.** Pasting from Word, web pages or PDFs gives clean blocks: headings, lists, bold/italic and tables kept; fonts and colours dropped; Word styles mapped to named styles by name. | Fixtures from Word and Google Docs clipboard HTML |
| UE12 ✅ | [OC] | **Arabic details:**<br>• caret and selection across bidi runs<br>• kashida-safe text<br>• Arabic-Indic digits typed or converted<br>• Hijri dates as an inline item<br>• Arabic keyboard shortcuts that work on both layouts | — |

#### SP1 status (2026-11-19)

**Decision: one ProseMirror document per note scales, provided rendering is lazy.** The full write-up is in `docs/sp1-editor-spike.md`.

- **Measured on the 300-page fixture:**
  - opening went from 20.7 s to 0.67 s
  - first layout went from 12.5 s to 0.14 s
  - DOM nodes went from 310,000 to 14,000
  - a keystroke went from 0.54 s to 2.8 ms (p50) / 7.4 ms (p95)
  - the untouched book still round-trips byte-identically
- **What fixed it:** formulas and protected blocks render when they come near the screen, through a sanitised-HTML cache; off-screen blocks skip layout (`content-visibility`); and the full render for protected blocks runs after the document is shown.
- **Built along the way:**
  - inline formulas edited in a popover: live preview, `\` symbol completion, RTL switch, Ctrl+M, and typing `$…$`
  - footnotes edited from their mark
  - editable pipe tables: caption, alignment, Tab between cells, row and column buttons, Ctrl+T
  - Arabic-Indic list numbering and footnote marks, decided as in the preview
- **Carried into the UE tasks:**
  - Move the deferred full render to a Web Worker: today it freezes the page for up to 2.7 s on a cold open. It should also re-run after edits, so equation numbers stay current. → UE5
  - Take footnote definitions out of the text flow. → UE4
  - Re-measure Enter (29 ms p95) with paint in the desktop app.

#### UE1–UE3 status (2026-11-19)

UE1–UE3 are done (Claude). There are 499 tests; the checks below were scripted in the browser.

- **UE1 — blocks:**
  - **Commands** (`wysiwyg/blocks.ts`): move, duplicate, delete and "turn into" work on any top-level block — text, list, table, equation or protected block — and each is one undo step.
  - **Gaps stay in place:** a block that is moved, turned into another kind or deleted leaves the note's blank lines where they were (nothing is glued together, and no blank lines appear at the start of the note).
  - **Handle** (`block-handle.ts`): hovering a block shows "+" and "⋮⋮" on its inline-start side (the right in Arabic), in the page margin. The grip opens the block menu (`popup-list.ts`): turn into paragraph, heading 1–3, bulleted or numbered list, or quote, with the current kind checked; duplicate; move up or down; delete. Dragging the grip moves the block through ProseMirror's own drag and drop.
  - **Shortcuts:** Ctrl+Shift+↑/↓ move a block and Ctrl+D duplicates it.
- **UE2 — the `/` menu** (`slash-menu.ts`):
  - **Opening:** typing `/` at the start of a block or after a space, or clicking "+".
  - **Searching:** the query is matched in Arabic or English with fuse.js; near-equal matches keep the menu's order, and recently used items come first.
  - **Groups:** basic, math, Islamic texts, references and links, tools. Everything in the old insert bar is here, including poetry, the dictionary and the custom-symbol editor.
  - **Keyboard:** arrows, Enter/Tab and Esc work while the caret stays in the text. `و/أو` stays text.
  - **Dialogs** (Quran, hadith, citation, equation, environment, internal link, code, date, tafqit, diacritics) open from it. The dialog host moved to `App.svelte`, so dialogs show in every mode.
  - **Inserting from dialogs:** in Editor mode, dialogs insert at the word processor's caret through `wysiwyg/editor-api.ts`. A one-line snippet goes into the text, keeping its edge spaces. Anything else becomes blocks after the caret's block (an empty one is replaced), written back exactly as the dialog wrote it.
- **UE3 — the selection toolbar** (`bubble.ts`):
  - **Contents:** bold, italic, strike, character style (a menu), link, "make a formula", clear formatting, comment.
  - **Behaviour:** it appears above the selection once the mouse is released and never takes the focus, except in the link field.
  - **Top bar:** slimmed to undo/redo, heading and paragraph style, bold and italic, lists, formula and table (with the table tools when the caret is in a table), and the suggestion switch.
- **Checked in the browser:**
  - the handle sits beside a block's first line, inside the margin
  - the block menu turned a paragraph into `## …`
  - "+" → `/` → "آية قرآنية" opened the Quran dialog over Editor mode, and its verse went in where the "+" paragraph was, its Markdown unchanged
  - the selection toolbar's bold wrote `**…**`
- **Fixed on the way:**
  - The editor's document has `.preview`, which is LTR by design (the preview sets direction per block). The handle now uses each block's own direction, and Arabic tables run right to left again.
  - `.preview`'s padding was overriding the word-processor margin that holds the handle.
- **Not done or not checked:**
  - Dragging with a real mouse was not checked (the browser pane was hidden); the drop goes through ProseMirror's own handling.
  - List items and quote paragraphs are not blocks of their own yet: the handle moves the whole list.
  - The block menu does not yet have paragraph style, comment or "copy link to block" (the link needs UE9). Selecting several blocks and moving them together does not work yet.
  - The top bar cannot be hidden yet. → VW1

#### UE4 status (2026-11-20)

UE4 is done (Claude). No inline item needs the Source view any more. There are 517 tests; the checks below were scripted in the browser.

- **Trigger menus** (`wysiwyg/trigger-menu.ts`): the `/` menu became one case of a trigger menu, so `@` and `[[` share its behaviour. A trigger counts only at the start of a block or after a space, so `name@mail` and `و/أو` stay text.
- **Citations:**
  - Typing `@` lists the project's references (`references.ts`), searched by key, author, title or year; choosing one inserts `[@key]`, formatted as the preview shows it.
  - Clicking a citation edits its references (`@a; @b`) with a live formatted preview; a value that is not a citation is refused.
  - This app's citation syntax has no page locators: `[@key, ص 12]` is read as one key. If page numbers are wanted, they need a syntax decision first.
  - `/` → "استشهاد" opens the same picker.
- **Cross-references:** `/` → "إحالة" (or a click on a reference) lists the note's labelled equations and blocks, with what the reference will show ("(١)", "نظرية ٢"), the current one ticked. The reference shows the note's digits.
- **Internal links:** `[[` lists the project's notes, and clicking a link opens its note.
- **Footnotes** (`footnote-plugin.ts`):
  - Ctrl+Alt+F or `/` → "حاشية سفلية" inserts the next free `[^n]`, adds its definition at the end and opens the popover; a new footnote left empty is removed again.
  - Marks are renumbered as the preview numbers them.
  - Deleting the last mark of a footnote deletes its definition in the same undo step.
  - A definition removed with a selection while its footnote is still used comes back at the end of the note.
  - Definitions leave the text flow: blocks that are only definitions are hidden, and a "Footnotes" list at the end of the document shows them; clicking one edits it.
  - Backspace and Delete join the paragraphs around a hidden definition.
- **Measured on the 300-page book:**
  - Typing is unchanged: 1.2 ms (p50) / 5.9 ms (p95).
  - Deleting a footnote mark takes about 0.2 s and undo about 0.1 s. The marks after it are renumbered, as in Word, and the 1,200-entry list is rebuilt.
- **Not done or not checked:**
  - Footnote text is edited as Markdown text in the popover, not with formatting.
  - The footnote list shows the raw text.
  - Clicking with a real mouse and typing `@` or `[[` on a real keyboard were not checked (the browser pane was hidden); the jsdom tests drive the same handlers.

#### UE5–UE9 status (2026-11-20)

Done by Claude (UE6 too, though it was an opencode task). 544 tests; typecheck clean.

- **UE5 — rich blocks:**
  - **Code blocks** (``` fences, except the special `poetry`/`math`/`mermaid` fences) and **dividers** (`---`) are editable nodes. Typing ``` and a space starts a code block, and typing `---` makes a divider. An edited code fence is made longer than any backticks inside the code.
  - **Display equations:** clicking one opens the formula popover in display mode, with RTL and a **label** field (`{#eq:label}`). `/` → "معادلة مستقلة" inserts one, and an empty new one is removed again.
  - **Any other protected block** (figures, poetry, HTML …) opens a **source popover** with a live preview; Ctrl+Enter keeps the change. A block edited into plain text becomes editable blocks.
  - **Background render** (`render-worker.ts`, `block-renderer.ts`): the full render behind protected blocks runs in a **Web Worker**, with the workspace's custom symbols sent along, and falls back to the main thread when there is no worker. It re-runs a second after typing stops and updates only blocks whose HTML changed, so equation numbers stay current. This closes SP1 open items 1 and 2. Vite builds the worker as an ES module (`worker.format`).
  - **Already there:** tables (SP1) and images, which use the source popover.
- **UE6 — Arabic and academic blocks:**
  - **Containers** (`::: نظرية {#pyth} عنوان`, `:::matn .chapter`, nested `::::page`) are editable `container` nodes. The opening line is kept verbatim, the content is ordinary blocks, and the heading shows in the note's digits ("نظرية ١ …"). The block menu's "خصائص الكتلة" edits the opening line with a preview of the heading.
  - **Fixed:** markdown-it-container's token range stopped before the closing `:::`, so every container left a stray `:::` block behind (the 60 unexplained "source" blocks in SP1).
  - **Fixed:** a table whose caption line is only `جدول:` lost it.
  - **Acceptance:** the classical-book template opens with **no protected blocks**, and every template round-trips byte-identically.
  - Quran verses and hadith come from their dialogs as editable quotes. Poetry keeps the source popover; editing hemistichs as their own fields is not done.
- **UE7 — lists:**
  - **Keys:** Enter adds an item, and Enter on an empty item leaves the list. Tab and Shift+Tab nest. Backspace at the start of an item **outdents** it, as in Word.
  - **Checklists** (`- [ ]` / `- [x]`) work in the editor (a box to click, typing `[] `, `/` → "قائمة مهام") and in the preview. The parser marks task items and the exporters read that mark.
  - **Abjad numbering** (أ، ب، ج …) comes from front matter `list-numbering: abjad`, through a CSS counter style, in the preview and the editor. The exporters do not use abjad for lists yet.
- **UE8 — collapsible sections** (`fold-plugin.ts`):
  - **Folding:** a toggle beside each heading, or Ctrl+., folds everything up to the next heading of the same or a higher level. This is done with decorations only; the note never changes.
  - **Persistence:** folds are remembered per note by (level, text, occurrence) and restored when the note opens. The outline panel comes with VW4.
- **UE9 — pages** (`src/lib/pages.ts`, `PageHeader.svelte`):
  - **Page header:** breadcrumbs (the folders above the note), an icon (stored in `hierarchy.json` and shown in the tree), and an editable title that renames the note.
  - **Linked from:** a section under the page lists the notes that link here.
  - **Page cards:** a paragraph that is only `[[link]]` shows as a page card. `/` → "صفحة فرعية جديدة" creates a page next to this one and links to it.
  - The tree already had drag-to-move.

#### 8.4 Views

| ID | Owner | Task | Done when |
|---|---|---|---|
| VW1 ✅ | [CL] | **View switcher** replaces the mode switcher: Write / Review / Publish, and Source in a menu (Ctrl+Alt+1/2/3/0). The same editor stays mounted; a view only changes classes and panels. | Switching keeps selection, scroll position and undo |
| VW2 ✅ | [CL] | **Review view:**<br>• suggestion mode on by default<br>• comments as cards in the margin beside their text (Google Docs style), with replies and resolve<br>• the checks list in the side panel, jumping to blocks | — |
| VW3 ✅ | [CL] | **Source view:**<br>• CodeMirror on the Markdown, opened at the current block<br>• on leaving, the document is reloaded from the Markdown, keeping the selection through block source positions<br>• the one place where raw syntax is visible (style markers folded as today) | Edits in Source come back with nothing lost |
| VW4 ✅ | [CL] | **One side panel** (an inspector, hidden by default, opened from small icons):<br>• outline<br>• styles<br>• references<br>• comments<br>• checks<br>• dictionary<br>• page info (front matter as a form, not YAML) | — |
| VW5 ✅ | [OC] | **Onboarding:**<br>• a first-run sample page that teaches `/`, `@`, `[[`, `$` and the block handle by doing<br>• the shortcut sheet (Ctrl+/)<br>• the splash screen updated | — |

**Retired** once the matching tasks land:
- the side-by-side preview: the editor is the preview
- the Writer/Editor split and `ModeSwitcher`
- `EditorInsertBar`: replaced by `/`
- the source map's preview-click and scroll-following code: no longer needed in Write; kept for Publish

The Markdown pipeline, exporters, dialogs' data code, workspace, security and layouts do not change.

#### VW1–VW5 and UE10 status (2026-11-20)

Done by Claude, including the VW5 opencode task. 548 tests; checked in the browser by script.

- **VW1 — views** (`modes.ts`, `ModeSwitcher.svelte`):
  - **The views:** `write` (the default) | `review` | `publish` | `source`. Ctrl+Alt+1/2/3 select Write, Review and Publish; Ctrl+Alt+0 selects Source.
  - **Saved choices:** a note's saved mode is migrated (writer→source, editor→write, publisher→publish).
  - **No remount:** Write and Review are the same mounted editor.
  - **Keeping the place:** switching carries the place through source positions; the word processor writes its pending changes first.
  - **Review on and off:** entering Review turns suggestion mode on and opens the review panel; leaving it turns both off.
- **UE10 — the Write view** (`wysiwyg/write-view.ts`):
  - **Focus mode** (F11, or ◎ in the status bar): it hides the toolbars, dims every block but the caret's, and keeps the caret's line mid-window. Ctrl+Alt+F inserts a footnote in Write, as in Word, and still toggles focus mode in Source.
  - **Status bar:** the block kind or style and the word count.
  - **Underlines:** words the spell check found are underlined in the text, and formulas KaTeX cannot read or that use an unknown command are marked.
- **VW2 — Review** (`MarginComments.svelte`): comments are cards in the margin, level with their text and stacked so they never overlap (checked: 0 px from their highlight). Each card has a **thread of replies** (stored in `{note}.review.json`, `replies`), a reply field, resolve and delete. The checks list jumps to blocks from the inspector.
- **VW3 — Source:** CodeMirror on the Markdown with the preview (the old Writer mode), opened at the current block. On the way back the word processor reloads the note and goes to the same block. The word processor's own undo history restarts after a trip through Source; CodeMirror's history is kept.
- **VW4 — the inspector** (`EditorSidePanel.svelte`):
  - **Panel:** one side panel, hidden by default, opened from the icons at the end of the toolbar.
  - **Tabs:** outline (headings, with folded sections marked), styles, review, checks, references (search and cite at the caret), and page info.
  - **Page info:** the front matter as a form — title, author, date, language, layout, list numbering. Each field changes one line of the front matter (`setFrontMatterField`, tested).
  - **Dictionary:** it stays a dialog, reached from `/`.
- **VW5 — onboarding:**
  - **Welcome page:** a "ابدأ هنا" page (`src/lib/welcome.ts`) is created once in an empty workspace and opened. It teaches the handle, `/`, `@`, `[[`, `$`, footnotes, checklists, folding and the views by doing, and is itself fully editable (tested).
  - **Shortcut sheet:** Ctrl+/ shows every shortcut.
  - **Splash:** updated (block editor, views, ProseMirror).
- **Fixed on the way:** `markdown.ts` imported KaTeX's stylesheet. In the render worker that import reached for `document` and the worker failed to start; the stylesheet is now imported by the layout.

#### 8.5 Publish view (was Publisher mode; tasks unchanged)

The paged view shows the same document; small text fixes are made directly on the page.

| ID | Owner | Task | Done when |
|---|---|---|---|
| PB1 ✅ | [CL] | **Pagination spike, first.** Paged.js (CSS Paged Media) on the X3 block DOM with RTL, KaTeX/MathML, kashida and `content-visibility`, against a custom block paginator. The spike decides which one PB2 uses. | Written decision + measurements on the 300-page fixture |
| PB2 ✅ | [CL] | **Paged view:** pages / two-page spreads / thumbnails. Incremental: re-paginate from the edited chapter onward, on idle, with breaks cached per chapter by block hashes. | Typing in chapter 40 does not re-paginate chapters 1–39; page count within ±2 % of the Typst PDF |
| PB3 ✅ | [CL] | **Page features:**<br>• footnotes at the bottom of their page<br>• running heads (book / chapter title)<br>• page-number cross-references («انظر ص ٢٣»)<br>• table of contents and lists of figures/tables with page numbers<br>• mirrored margins, chapter openings on odd pages | Golden screenshots of sample spreads |
| PB4 ✅ | [CL] | **Arabic typography:**<br>• kashida justification per line after pagination (no kashida in the last line, after non-joining letters, or in Quranic text)<br>• hanging punctuation; headings kept with the next paragraph<br>• no break inside a verse or an āyah<br>• Arabic-Indic and abjad page numbers | — |
| PB5 ✅ | [CL] | **Layout inspector:** pick a preset (F5); adjust page, margins, columns, masters, header/footer and styles; save as a user preset. Changes show on the pages at once. | — |
| PB6 ✅ | [CL] | **Output:** PDF through Typst as a Tauri sidecar (workspace-scoped like Pandoc, fonts embedded, optional PDF/A), print from the paged view, plus the existing LaTeX/DOCX/EPUB exports, all using F3/F4. | The fixture's PDF matches the paged view |
| PB7 ✅ | [OC] | **Preflight:** missing fonts, images under 300 dpi at their placed size, unresolved references, overfull lines (from Typst warnings), empty pages. | — |
| PB8 ✅ | [OC] | Cover and title-page designer from fields (title, author, institution, logo, Hijri/Gregorian year). | — |

#### UE11–UE12 and PB1–PB8 status (2026-11-20)

Done by Claude, opencode tasks included. 567 tests; typecheck clean; `cargo check` clean. The Publish view was checked in the browser by script.

- **UE11 — paste** (`wysiwyg/paste.ts`):
  - **Cleaning:** clipboard HTML is cleaned before the editor reads it. Word's conditional comments, `<o:p>`, `<style>` and `<meta>` go, and Word's numbered or bulleted `mso-list` paragraphs become real lists without the typed numbers.
  - **Bold and italic:** Google Docs' `font-weight:normal` wrapper no longer makes everything bold, and bold or italic given as `font-weight`/`font-style` are kept.
  - **Tables:** paragraphs inside cells are unwrapped, since a cell is one line.
  - **Styles:** a Word paragraph style with a layout style's name or label keeps that style; fonts and colours are dropped.
  - **Tests:** Word and Google Docs clipboard fixtures (`tests/fixtures/paste-*.html`).
- **UE12 — Arabic details:**
  - The app's shortcuts work on an Arabic keyboard layout (`comboOf` falls back to the physical key).
  - The selection toolbar converts digits 123 ⇄ ١٢٣, leaving code and formulas alone.
  - Inline items are bidi-isolated.
  - Kashida is applied only at layout time and never in Quranic text.
  - Dates come in through `/` → date.
- **PB1 — decision:** a custom block paginator over the preview's galley, not Paged.js. See `docs/pb1-pagination.md`. On the 300-page fixture: 220 pages, measured and paginated in 237 ms.
- **PB2 — paged view** (`PagedView.svelte`, `publish/paginate.ts`):
  - **Layouts:** single pages, two-page spreads and thumbnails.
  - **Light pages:** only pages near the screen hold copies of their blocks.
  - **Typesetting:** pages are typeset exactly like the galley, and the overflow measured 0 px on every page.
  - **Long blocks run on (2026-11-21):** a paragraph, list, quote, code block or table that does not fit continues on the next page, cut between lines or rows; the first version clipped it.
  - **Not done:** widow/orphan control, and re-pagination is per render, not per chapter.
- **PB3 — page features:**
  - running heads and feet from the layout (`{title}`, `{chapter}`, `{page}`), none on chapter openings when the layout says so
  - page numbers in the layout's style (Arabic-Indic, abjad …)
  - mirrored margins by binding side
  - chapters on recto pages, with blank pages where needed
  - each page's footnotes at its bottom
  - a contents page with page numbers (front matter `toc: true`)
  - **Not done:** «انظر ص ٢٣» page references (they need a syntax), and lists of figures/tables.
- **PB4 — Arabic typography:** headings kept with the next block; display equations and figures never split; Arabic-Indic and abjad page numbers; kashida per line on the pages, never in Quranic text (`applyKashida` skips blocks quoting ﴿…﴾). Hanging punctuation is not done (Chromium has no support).
- **PB5 — layout inspector:** the layout panel can save the current preset, page adjustments and styles as the user's own preset (validated, stored in `layout.json`, registered at once).
- **PB6 — output:**
  - **PDF through Typst:** the `export_typst_pdf` command finds Typst next to the app, in its resources or on PATH, keeps all files inside the trusted workspace, and passes the workspace's `fonts/` and the app's fonts. It is reached from the export menu's "PDF" (`PdfExporter`).
  - **Print / save as PDF** from the paged view fills every page and prints at the layout's page size.
  - **Not verified:** Typst is not installed here, so the Typst PDF was not compared with the paged view.
- **PB7 — preflight** (`publish/preflight.ts`, tested): blocks taller than a page, blank pages, unknown references and citations, images under 300 dpi at their placed size, fonts that are not installed (measured, since `document.fonts.check` cannot tell), and booklet page counts that are not a multiple of 4. Page numbers count the front pages.
- **PB8 — title page:**
  - **Fields:** title, subtitle, author, institution, logo, place, and the Gregorian year. The Hijri year is computed (Umm al-Qura) and can be edited.
  - **Storage:** they are front-matter fields, so the exporters see them; the paged view draws the cover when `cover` is on.

#### 8.6 Ready-made layouts (presets, F5)

Every preset ships with a sample document. The content templates suggest one: thesis → L1, article → L2, book → L3, lecture → L4, classical book → L6.

| ID | Preset | Purpose and defining features |
|---|---|---|
| L1 | **رسالة جامعية** (thesis) | A4, 1.5 line spacing, binding margin. Front matter numbered in abjad (أ، ب، ج), body in Arabic-Indic digits. Chapters on odd pages, numbered chapters and sections, declarations page, bilingual abstract. |
| L2 | **مقال محكّم** (journal article) | A4, optional two columns after the abstract, Arabic + English abstracts, compact references, running head with the short title. |
| L3 | **كتاب حديث** (modern book) | 17×24 cm, mirrored margins, chapter opening pages, running heads (book on the left page, chapter on the right). |
| L4 | **مذكرة دراسية** (textbook / lecture notes) | A4 with a wide outer margin for notes, theorem/definition/example boxes, exercises at chapter end, numbered equations per chapter. |
| L5 | **متن** (classical *matn*) | Fully vocalised text in a large naskh, generous leading, centred, verse-style line breaks, page frame, ornamental chapter heads. |
| L6 | **شرح** (classical *sharh*) | Two variants:<br>• **ممزوج** (blended): the matn runs inside the commentary in bold or red within parentheses<br>• **منفصل** (separated): the matn at the top of the page, the sharh below a rule<br>The matn/sharh containers of the classical-book template map onto these regions. |
| L7 | **حاشية** (classical *hāshiya*) | The traditional framed page: the main text in a central block, the hāshiya filling the margins around it. It needs the F4 regions plus flowing margin text; rotated or diagonal glosses come in a later stage. |
| L8 | **تحقيق** (critical edition) | Edited text with line numbers per page and manuscript folio markers in the text ([٣/ب]). Two footnote apparatuses: variants with manuscript sigla (أ، ب، ج), then explanatory notes. Introduction pages in modern style. |
| L9 | **تفسير / نص قرآني** (Quran and tafsir) | Āyāt in ornate brackets ﴿ ﴾ with verse numbers, the Uthmani text kept unjustified (no kashida), and tafsir as a commentary region below. |
| L10 | **ديوان شعر** (poetry) | Centred two-hemistich verses with aligned columns, poem titles and metre notes, one poem starting per page optionally. |
| L11 | **كتيّب A5** (booklet / sermon / handout) | A5, single column, large type, minimal running heads, saddle-stitch page count (multiple of 4) in preflight. |

L5–L9 depend on PB1's decision for regions and multiple footnote apparatuses.
If the WebView engine can't handle them well, the paged view shows them
approximately and the Typst PDF (PB6) is the authoritative output.

#### Order, ownership and risk

```
SP1 (spike) ─> UE1, UE2, UE3 ─> UE4 ─> UE5, UE7 ─> UE10 + VW1 + VW3 ─> Write view is the default
                                  └─> UE6 (OC), UE12 (OC)
               UE8, UE9, UE11 ─> VW2, VW4 ─> VW5 (OC)
F4/F5 (done) ─> PB1 (spike) ─> PB2 ─> PB3 ─> PB4 ─> PB5 ─> PB6 ─> PB7, PB8 (OC)
                    └─> L1–L4, L10, L11 ─> L5–L9 (after PB1)
```

- **Start with SP1.** If one document per note is too slow on a 300-page book, the editor renders sections lazily before anything else is built on it.
- **Switch the default only when Write is complete.** The Writer mode (CodeMirror plus preview) stays the default until UE4, UE5, UE7, UE10 and VW3 are done. After that, a user never needs the Source view for ordinary writing.
- **Risk 1: round-trip fidelity.** Every new editable block type adds golden round-trip tests (`wysiwyg-roundtrip.test.ts`). Untouched blocks must stay byte-identical, and unknown syntax stays a protected block.
- **Risk 2: long documents.** This is covered by SP1; the fallback is lazy sections.
- **Risk 3: pagination in the WebView** (PB1), especially the classical regions (L6–L8). The spike comes before anything that depends on it.
- **Acceptance for the phase:**
  - A Word user writes a chapter with headings, lists, a table, an equation, a Quran verse, citations and footnotes, without seeing Markdown or opening a dialog they did not ask for.
  - A Markdown user types the same chapter with Markdown shortcuts, and the file reads as clean Markdown.
  - The same note is reviewed in Review and laid out as a classical sharh in Publish; switching views keeps the text, position and undo history.
  - The exported PDF matches the paged view.

### Suggested order & ownership summary

```
P0 (OC, parallelisable) ─┬─> P1 (CL: P1.1–1.3, 1.6, 1.8 · OC: 1.4, 1.5, 1.7)
                         └─> P2 (CL) ──> M1–M3 (CL) ──> M4, M5, M8, M9 (OC) ; M6, M7, M10 (CL)
                                     └─> E1, E2, E5, E6 (OC) ; E3, E4 (CL)
L1–L4 (OC) any time after P0.3 · X1–X3 (CL) after M3 · Phase 7 (OC) last
```

Rough split: ~28 opencode tasks, ~20 Claude tasks; opencode carries most of the *volume*, Claude carries the *risk*.

---

## Part D — opencode hand-off brief

Paste this into opencode with each task ID.

- **Read first:** `AGENTS.md`, this file's task row, and the files it names. Do not refactor beyond the task.
- **Conventions:** Svelte 5 *compatibility* syntax only — `$:`, `$store`, `on:event`, `createEventDispatcher`; **no runes**. TypeScript strict. Arabic UI labels for anything user-visible. RTL-aware CSS (use logical properties: `margin-inline-start`, not `margin-left`).
- **Commands:** `npm run check` (must be 0 errors), `npm run test` (after P0.3), `cargo test` and `cargo check` in `src-tauri/` for Rust tasks.
- **Every task ships tests** for the behaviour it adds or fixes. If you find an unrelated bug, add an `it.todo` with a one-line description — do not fix it in the same change.
- **Do not touch** without a [CL] task covering it: `src/lib/markdown.ts` render pipeline, `src/lib/publishing/document.ts`, `src-tauri/src/lib.rs` FS commands' path handling, `tauri.conf.json` security section, `capabilities/`.
- **Data files** (`docs/hadith-json-*`, `src-tauri/db/`, `src/lib/quran.json`) are read-only inputs; never rewrite them by hand — use a script in `scripts/` and commit the script.
- **One commit per task**, message `type(scope): summary [TASK-ID]`.

---

## Appendix 1 — Arabic function names for M4

Conventional Arabic school/university notation (verify against the target curriculum; Maghrib and Mashriq conventions differ in places):

| Macro | Arabic | Meaning |
|---|---|---|
| `\jaa` | جا | sin |
| `\jataa` | جتا | cos |
| `\dhaa` | ظا | tan |
| `\dhataa` | ظتا | cot |
| `\qaa` | قا | sec |
| `\qataa` | قتا | csc |
| `\lugh` | لو | log |
| `\lugt` | لط | ln |
| `\nihaya` | نها | lim (operator with limits below) |
| `\majmu` | مجـ | Σ label (operator with limits) |

`\nihaya` and `\majmu` must be `\operatorname*{…}` (starred) so limits go under/over in display mode.

## Appendix 2 — Verified findings log

Things reproduced during this review (not just read):

- `npm run check` → 0 errors, 7 warnings (2026-11-10).
- Digit conversion inside multi-line `$$` blocks produces `s_١^٢` and KaTeX `unknownSymbol` warnings (node repro against the installed markdown-it + `@traptitech/markdown-it-katex`).
- `npm ls`-equivalent check: `katex@0.17.0` top-level and `katex@0.16.47` nested under `@traptitech/markdown-it-katex`.

Everything else in Part A is from reading the code at the cited lines; the undo-history data-loss path (A.3.1) and the XSS→FS chain (A.2) should be confirmed manually in `npm run tauri dev` before/after the fix as part of P1.6 and P1.2.
