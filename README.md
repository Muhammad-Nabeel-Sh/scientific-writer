# الكاتب العلمي — Scientific Writer

An Arabic-first desktop writing environment for scholars, students and authors of
Arabic scientific and classical texts. Built with **Tauri v2**, **SvelteKit 2** and
**Rust**.

The editor is fully RTL, works offline, and treats Arabic typography as a
first-class concern: kashida justification, Arabic-Indic digits, diacritics,
Hijri dates, tafqīt, Qurʾān/Ḥadīth citation and classical
matn/sharḥ/ḥāshiyah layouts.

## Features

### Writing
- **Word processor** (ProseMirror) as the default view, with four views of one
  note: **Write**, **Review** (suggestions and margin comments), **Publish**
  (paged layout) and **Source** (Markdown in CodeMirror with a live preview).
  Untouched blocks round-trip to Markdown byte for byte.
- **Ribbon** in the style of Arabic Word — Home, Insert, خط عربي (calligraphy),
  References, Review, View, Publish, and a Table tab in tables — that always
  stays on one row, plus a **command palette** (Ctrl+Shift+P) over the same
  commands.
- **Named styles only**: paragraph and character styles (matn, sharḥ,
  ḥāshiyah, terms …), line spacing, indents and sizes as styles, layout presets
  per project or per note; no ad-hoc CSS in notes.
- **Blocks**: `/` menu, block handle, headings, lists and checklists, tables
  with merged cells and sorting, pictures with resize and crop, footnotes,
  cross-references, columns, page breaks, code, poetry (ṣadr/ʿajuz),
  theorem-style environments, foldable sections.
- **Native documents** (`.swdoc.json`, one block per line) with migrations,
  Markdown import/export, auto-save, recovery backups and find/replace.
- **Workspaces** opened only through native trust prompts, a page tree, and
  five new-project templates (thesis, article, book, lecture, classical book).

### Arabic scholarship
- **Arabic typography**: kashida justification, ligature and variable-font
  controls, diacritic palette, Arabic-Indic / Western digits.
- **Qurʾān and Ḥadīth**: search and insert verses and ḥadīth with references;
  inserted verses are checked against the Tanzil text.
- **Arabic lexicons**: lookup in 10 classical dictionaries (Lisān al-ʿArab,
  al-Wasīṭ, Lane's Lexicon, Hans Wehr, …), by word or root.
- **Spellcheck** (Hunspell), **Hijri ↔ Gregorian** dates, **tafqīt** (numbers
  in Arabic words).
- **Citations**: BibTeX, Arabic CSL labels, manuscript (`@ms:`) and ṭabaqāt
  (`@tab:`) citations, generated bibliography.
- **Classical layouts**: interlinear glosses and `:::matn` / `:::sharh` /
  `:::hashiyah` blocks.
- **Mathematics**: KaTeX with Arabic math symbols and notation, a symbol
  gallery and editor for custom symbols, and experimental right-to-left
  equations (`$$[rtl]`) set in the bundled Katib Math font.

### Arabic calligraphy (خط عربي)
- **Calligraphy panels**: a short text (a basmala, a chapter title, a
  dedication) drawn with HarfBuzz into one SVG, in eleven layouts — line,
  stack, arc, circle, mirror, custom path, vertical, verse, lines, spiral,
  diamond. The text is never changed; only how it is drawn.
- **Fonts**: bundled OFL Naskh, Ruqʿah, Kufi, Nastaʿlīq and display faces;
  import your own TTF/OTF (Thuluth, Dīwānī …) per workspace, with OpenType
  alternates, variation axes and coverage warnings.
- **Composition**: drag or nudge words, letters and diacritics independently;
  gradient, per-word, outlined and shadowed ink; presets, history, a seal and
  tughra generator, captions and cross-references.
- **Brushes**: draw with real nib physics — flat qalams for Naskh, Thuluth,
  Dīwānī, Ruqʿah, Nastaʿlīq and Maghribī, pointed and flat brushes, fine and
  flexible pens — with pen pressure, tilt and barrel twist, tapers and a
  stabiliser; strokes keep their pen data, so they can be re-inked with another
  nib. Guides include a nuqṭa (dot) ladder sized to the nib.
- **Ornament gallery**: separators, motifs and frames from manuscripts and
  printed Arabic books — shamsa and rosettes, arabesque (tawrīq) vines and
  palmettes, braided (ḍafīra) bands, Būlāq-press fleurons, stars, crescents
  and pointing hands, jadwal ruling (including rubricated red), ḥāshiyah
  commentary frames, cartouches, illuminated headpieces (ʿunwān) and mihrab
  arches — in gold, black, red or any ink.
- **Quran-aware**: a panel citing verses is checked letter by letter against
  the Tanzil text.
- The **خط عربي ribbon tab** edits the panel at the caret in one click (font,
  layout, ink, size, rotation, presets, seals, exports) and opens the full
  editor for drawing and fine adjustment.

### Publishing
- **Publish view**: real pagination, page models and named-style layouts,
  preflight checks and a page-turning book preview.
- **Exports**: Markdown, LaTeX (calligraphy as TikZ, no Inkscape needed),
  Typst and PDF through Typst, DOCX / ODT / EPUB / HTML through Pandoc, SVG
  and PNG of calligraphy panels, and manuscript compilation.
- **Light and dark themes** (frosted-glass look), fully right-to-left, offline.

## Prerequisites

| Requirement | Notes |
|---|---|
| **Node.js ≥ 20** | Includes npm. |
| **Rust stable** | Install via [rustup](https://rustup.rs/). On Windows use the `x86_64-pc-windows-msvc` toolchain. |
| **C++ build tools** | Windows: *Visual Studio Build Tools* with the **Desktop development with C++** workload and a Windows SDK. macOS: Xcode Command Line Tools. Linux: `build-essential`, `webkit2gtk-4.1`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). |
| **WebView2** | Windows 10/11: pre-installed on Windows 11 and up-to-date Windows 10; otherwise install the Evergreen runtime. |
| **Pandoc** (optional) | Required only for DOCX/ODT/EPUB export. Install from [pandoc.org](https://pandoc.org/installing.html) and make sure `pandoc` is on `PATH`. |
| **Typst** (optional) | Required only for PDF export from the app. Install from [typst.app](https://github.com/typst/typst/releases) and put `typst` on `PATH` or next to the app. |
| **XeLaTeX** (optional) | Required to compile exported `.tex` files; any TeX Live/MiKTeX installation with `xelatex` works. |

## Getting started

```bash
git clone <repository-url> scientific-writer
cd scientific-writer
npm install
```

### 1. Add the dictionary database (required for dictionary lookup)

`src-tauri/db/dicts.sqlite` is **not tracked in git** because it is a large
SQLite database (~165 MB, ~177 MB once the FTS index is built). Obtain a copy
from the project maintainer or from an existing checkout/backup, then place it
at:

```
src-tauri/db/dicts.sqlite
```

The file is bundled into the application by `tauri.conf.json`
(`bundle.resources`). It contains the 10 dictionaries exposed by the app
(`lisanularab`, `mujamul_wasith`, `mujamul_shihah`, `maqayeesul_luga`,
`mufradat_alfajul_quran`, `mujamul_ghoni`, `mujamul_muashiroh`,
`mujamul_muhith`, `hanswehr`, `lanelexcon`). To verify a copy on Windows:

```powershell
Get-Item src-tauri\db\dicts.sqlite | Select-Object Length
# expected: 165 MB or more (173,000,000+ bytes, non-zero)
```

Without this file the dictionary panel cannot work.

For fast dictionary lookup, build the normalized FTS5 index once (the app falls
back to a slower `LIKE` search if it is missing):

```bash
python scripts/build-dict-fts.py --bench
```

It adds `word_norm`/`root_norm` columns and one FTS5 table per lexicon
(~12 MB extra) and reports warm-query latency.

### 2. Build the hadith search database (recommended)

`src-tauri/db/hadith.sqlite` is generated from the bundled JSON books and is
also **not tracked in git**. Build it once (about 9 seconds, ~124 MB):

```bash
python scripts/build-hadith-db.py --bench
```

The app bundles `db/hadith.sqlite` through `tauri.conf.json`, so build it before
`npm run tauri build`. At runtime, if it is absent (for example a development
checkout that skipped this step), the hadith dialog still works by loading the
nine JSON books and building a fuse.js index in the webview (slower and
memory-heavy, but fully functional).

### 3. Run the desktop app

```bash
npm run tauri dev
```

The first Rust build takes several minutes and can produce a `src-tauri/target/`
directory of 10 GB or more. Run `cargo clean` inside `src-tauri/` to reclaim it;
the directory is ignored by git.

## Developer commands

Run from the repository root.

| Command | Purpose |
|---|---|
| `npm run dev` | Frontend-only Vite dev server (no Tauri backend; use `npm run tauri dev` for the desktop app) |
| `npm run build` | Build the frontend to `build/` |
| `npm run check` | Typecheck (`svelte-kit sync && svelte-check`) |
| `npm run test` | Unit and golden-snapshot tests (Vitest) |
| `npm run tauri dev` | Full desktop app with hot reload |
| `npm run tauri build` | Production desktop bundle (installer) |

Backend checks run from `src-tauri/`:

```bash
cargo check
cargo test
```

## Project structure

```
scientific-writer/
├── src/                        # SvelteKit frontend (SPA mode)
│   ├── App.svelte              # Three-panel shell + splash screen
│   ├── components/             # Editor, panels, dialogs
│   ├── lib/                    # Stores, FS wrapper, markdown, search, exporters
│   │   ├── wysiwyg/            # ProseMirror word processor (Write/Review views)
│   │   ├── commands/           # Ribbon and command-palette commands
│   │   ├── calligraphy/        # Calligraphy: HarfBuzz layouts, brushes, ornaments
│   │   ├── math/               # KaTeX, Arabic math symbols, galleries
│   │   ├── publish/            # Pagination and book preview
│   │   ├── publishing/         # AST + LaTeX/Typst/DOCX/HTML exporters
│   │   ├── templates/          # 5 new-project templates
│   │   └── __tests__/          # Vitest unit + golden tests
│   └── routes/
├── src-tauri/                  # Rust backend
│   ├── src/lib.rs              # Tauri commands (file I/O, ḥadīth, dictionaries, Pandoc)
│   ├── db/dicts.sqlite         # Arabic lexicons (git-ignored, add manually)
│   ├── resources/hunspell/     # ar.aff / ar.dic
│   ├── tauri.conf.json
│   └── capabilities/
├── docs/                       # Ḥadīth dataset, Qurʾān data, feature status
├── tests/fixtures/             # Golden-test fixtures (readable sample workspace)
├── static/fonts/               # Bundled OFL fonts (text, math, calligraphy)
├── static/harfbuzz/            # HarfBuzz WASM for calligraphy shaping
└── ARCHITECTURE.md             # Deeper design notes
```

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — design, data flow and module map.
- [`docs/FEATURE_STATUS.md`](docs/FEATURE_STATUS.md) — implemented, partial and
  missing features.

## Data files

| Path | Size | Notes |
|---|---|---|
| `docs/hadith-json-1.2.0/` | ~59 MB | 9-book Ḥadīth dataset (JSON). |
| `src/lib/quran.json` | — | 6,236 Qurʾān verses for search/insert. |
| `src-tauri/db/dicts.sqlite` | ~165–177 MB | Arabic lexicons; **not in git** (see above). |
| `src-tauri/db/hadith.sqlite` | ~124 MB | Ḥadīth FTS index; generated, **not in git** (see above). |
| `src-tauri/resources/hunspell/` | ~7 MB | Arabic Hunspell dictionary for spellcheck. |

## Troubleshooting

- **Port 1420 already in use** — stop the other Vite/Tauri instance; the dev
  server uses a strict port.
- **Calligraphy panels show plain text** — the panel's font is still loading,
  or its file cannot be read (fonts must be TTF/OTF); the panel redraws once it
  loads.
- **Pandoc not found** — install Pandoc and restart the app, or make sure
  `pandoc.exe` is next to the executable or on `PATH`.
- **Huge `src-tauri/target/`** — Rust build artifacts and incremental caches.
  `cargo clean` inside `src-tauri/` is safe.
- **Dictionary panel reports a missing database** — verify
  `src-tauri/db/dicts.sqlite` exists and is not a Git LFS placeholder.

## License

MIT.
