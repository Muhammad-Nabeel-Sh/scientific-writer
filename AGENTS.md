# AGENTS.md — Arabic Scientific Writing App (الكاتب العلمي)

## Stack
- **Desktop shell**: Tauri v2 (Rust backend in `src-tauri/`)
- **Frontend**: SvelteKit 2 with `@sveltejs/adapter-static` (SPA mode, SSR disabled)
- **Language**: TypeScript (frontend), Rust (backend)
- **Bundler**: Vite 6, dev server locked to port 1420
- **Markdown**: markdown-it v14 + in-repo plugins (`src/lib/md/`) + a single `katex@0.17` + highlight.js
- **Fuzzy search**: fuse.js v7
- **Hijri calendar**: @umalqura/core
- **Word export**: docx (via Pandoc)
- **Dictionaries**: rusqlite with 10 Arabic lexicons embedded

## Project layout
```
scientific-writer/
├── src/                  # SvelteKit frontend
│   ├── App.svelte        # Main three-panel layout + SplashScreen
│   ├── app.css           # Global styles (RTL, dark theme, KaTeX)
│   ├── components/       # 21 Svelte components (Editor, panels, dialogs)
│   ├── lib/              # Stores, FS wrapper, markdown pipeline (md/), search, templates…
│   │   ├── math/         # KaTeX instance, symbol registry, catalogs, galleries
│   │   └── publishing/   # AST + LaTeX/Typst/DOCX/HTML exporters
│   └── routes/           # +page.svelte, +layout.svelte, +layout.ts
├── src-tauri/            # Rust Tauri backend
│   ├── src/lib.rs        # 22 commands: workspace, file I/O, assets, hadith, dictionary, spellcheck, pandoc
│   ├── src/workspace.rs  # Trusted-root registry, path resolution, atomic writes
│   ├── src/main.rs
│   ├── db/dicts.sqlite   # Embedded Arabic lexicons database
│   ├── tauri.conf.json
│   └── capabilities/default.json
├── docs/
│   ├── hadith-json-1.2.0/  # 9-book hadith dataset
│   └── quran-*.{sql,txt,xml}
├── static/
├── ARCHITECTURE.md
└── AGENTS.md
```

## Developer commands (run from `scientific-writer/`)
| Command | Purpose |
|---------|---------|
| `npm run dev` | Frontend-only Vite server (http://localhost:1420); no Tauri IPC — use `npm run tauri dev` for files/dictionaries |
| `npm run build` | Build the frontend to `build/` |
| `npm run check` | Typecheck: `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json` |
| `npm run test` | Unit/golden tests (Vitest) |
| `npm run tauri dev` | Full Tauri desktop app with hot reload |
| `npm run tauri build` | Build production desktop app bundle |

Run `check` and `test` before committing. Rust tests use `cargo test` in
`src-tauri/`; this requires the MSVC C++ toolset (Visual Studio Build Tools with
the **Desktop development with C++** workload), not just `cargo check`.

## Svelte convention
Written in Svelte 5 compatibility syntax (no runes): `$:` reactive statements, `$store` auto-subscription, `on:event` handlers, `createEventDispatcher`. Follow existing style for consistency.

- UI strings live in `src/lib/i18n/ar.ts` and are read through `t()`
  (`import { t } from '$lib/i18n'`). Do not add new hard-coded UI labels; content
  inserted into notes (for example the default `نص` placeholder) stays separate.
- Dialogs use `use:dialogA11y` (`src/lib/dialog-a11y.ts`) for initial focus,
  Tab trapping, Escape and optional Enter confirmation.

## RTL & theming
- Full RTL layout (`direction: rtl` on `<body>`), dark theme (`--bg: #121212`)
- Arabic UI labels throughout (e.g., "ملاحظة جديدة.md", "إعادة تسمية")
- CSS custom properties in `src/app.css`

## Editor
- **CodeMirror 6** (`src/lib/editor/cm.ts`, `CodeEditor.svelte`). Components never
  touch the view: use `$editorApi` (`insertAtCursor`, `appendText`,
  `replaceRange`, `scrollToLine` …). One `EditorState` (and undo history) per note.
- `Editor.svelte` holds `CodeEditor` and its status bar; open a dialog with
  `activeDialog.set({ id })`, never a local boolean.
- **The ribbon is the only toolbar** (`Ribbon.svelte`, under `TitleBar.svelte`).
  Its commands live in `src/lib/commands/registry.ts`, which the command
  palette also searches: add a command there, never as a button in an editor.
  The ribbon stays on one row: `Ribbon.svelte`'s `fit()` drops labels group by
  group, then folds the last groups into a "…" menu — never let groups wrap.
  `COMPACT_TABS` (Home) draw small buttons in two rows (`row: 1 | 2`), with
  `select` boxes and `menu` dropdowns; `hidden` commands are palette-only.
  Home-tab spacing, indent and size buttons set named modifier styles
  (`LINE_SPACING_STYLES`, `INDENT_STYLES`, `SIZE_STYLES` in `layout/styles.ts`).
  The نشر tab is the Publish view. The خط عربي tab (`commands/calligraphy.ts`,
  compact) acts directly: its buttons change the panel at the caret
  (`WordProcessor.selectedCalligraphy()` → `editPanel()`, one undo step) or
  insert one, and are greyed out (`enabled()`) with no panel; only its last,
  large button «المحرر الكامل» opens `CalligraphyDialog`. Commands may carry
  `text` (a data-named choice), `enabled()`, `large` (a labelled button or
  dropdown in a compact group) and `gallery` (an Office-style strip of
  previews, paged, with an "all" popup: the الأقلام brush gallery opens the
  Draw tab with that brush via `activeDialog` `brush`). Icons are monochrome line icons
  (`src/lib/ui/icons.ts`, `Icon.svelte`); don't add emoji or coloured icons.
  The look is the glassmorphism layer in `src/theme-glass.css`: frosted
  `--glass` surfaces with a `--glass-edge`, no embossing; the accent pink marks
  hover (`--hover-tint`) and selection (`--sel`, `--sel-edge`). Use tokens, never
  hard-coded colours, so both themes work; content previews (`.eq-preview`,
  `.wp-popover-preview` …) are white paper in both themes. Dialogs are hosted in
  `App.svelte` and opened by window events (`sw-new-project`, `sw-search`,
  `open-migration`), so a hidden panel never hides them.
- Shared toolbar/keyboard commands live in `src/lib/editor/commands.ts`.
- The preview patches per top-level block (`src/lib/preview-blocks.ts`,
  `renderDocument().blockHtml`); whole-document analyses (outline, stats) follow
  `settledContent`, not `noteContent`, so typing in long notes stays fast.

## Modes, layout and styles (Phase 8)

- **One editor, four views** (`src/lib/modes.ts`, `ModeSwitcher.svelte`): `write` (the
  default: the word processor), `review` (the same editor + suggestion mode and
  margin comments), `publish` (paged view + `LayoutPanel`), `source` (Markdown in
  CodeMirror + preview). `usesWordProcessor(mode)` is true for write/review; they
  share one mounted editor. Build new editing features in the ProseMirror editor
  (`src/lib/wysiwyg/`), not in CodeMirror. The inspector (`EditorSidePanel.svelte`)
  opens from `inspectorTab` (`wysiwyg/store.ts`).
- **Source view** (`src/lib/writer.ts`): `focusWriting` (F11 / Ctrl+Alt+F there, Esc),
  `caretPos` and `editorTopPos` are published by `CodeEditor`; the preview
  follows `editorTopPos` with `followSource`. Find the caret's paragraph with
  the windowed helpers (`paragraphAround`, `caretParagraph`), never by
  splitting the whole note on every caret move.
- **The editor (Write/Review)** is a ProseMirror word processor (`src/lib/wysiwyg/`,
  `WordProcessor.svelte`; side panels read `$wordProcessor` / `$wpInfo`).
  Markdown → document in `from-markdown.ts`, back in `to-markdown.ts`; every
  block keeps its source, so untouched blocks round-trip byte-identically
  (`wysiwyg-roundtrip.test.ts` — keep it passing for any schema change). Any
  syntax the schema does not model becomes a protected `raw_block` /
  `raw_inline` atom carrying its exact source; never drop or rewrite it.
  Changes reach the note only through `onMarkdown` → one `$editorApi.replaceRange`.
  Node views that show rendered HTML (formulas, protected blocks) must render
  lazily through `wysiwyg/lazy-render.ts` (`cachedHtml`, `whenNear`): eager
  rendering made a 300-page note take 30 s to open (docs/sp1-editor-spike.md).
  Formatting is **named styles only** — never write CSS into a note from the
  UI. Suggestions are `ins`/`del` marks written as CriticMarkup (`md/critic.ts`);
  exports keep the pre-suggestion text. Comments live in `{note}.review.json`,
  anchored in the word processor's plain text; the glossary in `glossary.json`.
  Blocks (UE1–UE3): block commands live in `wysiwyg/blocks.ts`, and each
  is one undo step that keeps the note's gaps in place. Anything that can be
  inserted goes into the `/` menu (`slashItems()` in `editor.ts`). In
  Editor mode, dialogs insert through `wysiwyg/editor-api.ts`, so new
  dialogs need no Editor-mode code of their own. The dialog host is mounted
  in `App.svelte`, not in a mode's panel.
  Inline items (UE4): `@` / `[[` are trigger menus (`trigger-menu.ts`);
  clicking a formula, footnote, citation or cross-reference edits it in place.
  Pictures (a paragraph that is only `![…](…){…}`) are `prosemirror-image-plugin`
  `image` blocks (`wysiwyg/image-view.ts`): the note keeps `width=N%`; the
  plugin's pixel sizes are display-only (`adoptPictureSizes`, never saved).
  Crop opens `ImageCropDialog.svelte` (Cropper.js). Vitest aliases the
  plugin's ES build (it has no `exports`), or ProseMirror loads twice.
  Footnote numbering, definition clean-up and the footnote list live in
  `footnote-plugin.ts`; don't renumber or delete definitions anywhere else.
- **Publish** (`PagedView.svelte`, `src/lib/publish/`): the preview renders a
  hidden galley at the page width; `paginate()` cuts its measured blocks into
  pages (docs/pb1-pagination.md). Keep page copies typeset like the galley, and
  keep `.pv-block` wrappers `flow-root` there, or measured and shown heights drift.
  Protected-block HTML for the editor is rendered in a Web Worker
  (`wysiwyg/render-worker.ts`): modules it imports must not touch `document` at load
  (no CSS imports in `markdown.ts`).
- **Source view** folds `{.name}` / `[text]{.name}` markers into labels
  (`styleMarkersInLine` + the `styleMarkers` plugin in `cm.ts`); raw on the caret's line.
- **Source map:** preview wrappers carry `data-src-from/to`; use
  `viewToSource` / `sourceToView`, never search the source for rendered text.
- **Layout** (`$lib/layout`): page model (`page.ts`), named styles (`styles.ts`),
  presets (`presets.ts`, `registerLayout()`). The project's choice lives in
  `{workspace}/layout.json` (`layout-workspace.ts`); front-matter `layout:` wins
  for one note. Exporters read `meta.layout` / `meta.styles`.
- **Style syntax:** `{.name}` at the end of a paragraph/heading, `[text]{.name}`
  spans, `[text]{style="…"}` (allow-listed CSS). Parsed by the strict rule in
  `src/lib/md/styles.ts` — do not add `markdown-it-attrs`: it eats Quran
  quotations in `{…}` and interlinear glosses.

## Math symbols
- **Import math only from `$lib/math`** (`src/lib/math/index.ts`): it registers the
  built-in symbol sets. Never import `katex` outside
  `src/lib/math/katex-instance.ts`; every render goes through `renderMath`.
- **Custom symbols go through the registry**: use the `MathSymbol` shape and
  `validateSymbol()`; the symbol editor saves them to
  `{workspace}/math-symbols.json` via `src/lib/math-workspace.ts` (loaded into the
  registry on workspace init). Do not put KaTeX built-ins in the registry —
  `katex-catalog.ts` is the plain-data catalog for those.
- **`$$[rtl] … $$` is experimental RTL math** (MathML + the bundled Katib Math
  font). See `docs/rtl-math-spike.md`; `$$ … $$` remains LTR.

## Calligraphy (CL0–CL23, docs/cl0-calligraphy-spike.md)
- **Fonts go through the registry** (`src/lib/calligraphy/fonts.ts`, import from
  `$lib/calligraphy`): `CalligraphyFont` + `validateFont()`. Built-ins are OFL
  TTFs in `static/fonts/calligraphy/<font>/` with their `OFL.txt` and an
  `@font-face` in `app.css`; the `family` must equal the name inside the file
  (Typst/fontspec find fonts by it; a test checks this).
- **Workspace fonts** live in `{workspace}/fonts/`, listed in
  `{workspace}/calligraphy.json` (`calligraphy-workspace.ts`). They are copied
  and read only through `import_workspace_font` / `read_workspace_font`
  (basename, `.ttf`/`.otf`, signature, 32 MB cap) and registered with
  `new FontFace(family, bytes)`, so `font-src` stays `'self' data:`.
  On import, HarfBuzz discovers their GSUB feature tags, variation axes and
  units-per-em (`font-inspect.ts`) into `CalligraphyFont`.
- Named styles take `fontFeatures` (allow-listed tags; display only). Each
  font's `stretch` decides kashida: `none` (Nastaliq, Kufi) is never stretched.
- No Thuluth/Diwani font is bundled (no usable OFL one): users add their own.
- **Calligraphy blocks** are ```` ```calligraphy ```` fences: settings, `---`, the
  text (`calligraphy/spec.ts`; the text is never changed). Settings include
  `dir`, `lang` and `weight`: variable fonts use their `wght` axis, and a
  static font with `boldFile` uses that file from weight 600 up. Layouts are
  `line`, `stack`, `arc`, `circle`, `mirror`, `path` (custom M/L/Q/C/Z path in
  em units), `vertical`, `poem`, `lines`, `spiral` and `diamond`. Ornaments add
  `frameColor`, `frameWidth`, `framePadding`, a `background` wash and a
  `framePath` for `frame: custom`. Word/letter offsets are `adjust:` and
  `letters:`; the text itself is never changed. Editor node `calligraphy` keeps
  the fence content verbatim; edits go through `CalligraphyDialog.svelte` and
  `WordProcessor.updateCalligraphy()`. The dialog supports presets, direct
  word/letter dragging (or arrow-key nudging), and standalone SVG/PNG export;
  editor find/replace also searches and rewrites the block's text
  (`wysiwyg/find.ts`).
- **Presets** are `CalligraphyPreset`s (`calligraphy/presets.ts`): built-ins
  ship in code; the dialog saves user presets to
  `{workspace}/calligraphy-presets.json` (`calligraphy-presets.ts`). A preset
  applies whole, look-only (font/colour/frame/background) or layout-only, so a
  gallery entry never has to overwrite the current text.
- **Seal generator** (`calligraphy/seal.ts`): a name/phrase becomes a tughra,
  circular seal, rectangular stamp or mirrored seal using the existing
  layouts/frames/adjustments; the result is an ordinary spec, so it remains
  editable, exportable and saveable as a preset.
- **Sources**: `source: quran …`, `hadith …`, `poem …` or `bib <key>`.
  Quran is checked letter-by-letter against Tanzil, hadith via the bundled
  search, poetry by quoted text, and bibliography by key; the dialog has a
  Quran search picker, an optional diacritics strip and a source caption
  (`quran-check.ts`).
- **Font gallery**: `groupFonts()` shows one row per family with its faces,
  all variation axes (not just `wght`) are exposed as `variations:` sliders,
  and imported fonts carry HarfBuzz-discovered coverage warnings
  (`FontCoverage`). Feature tags get Arabic names/descriptions
  (`feature-info.ts`) and default-on markers.
- **Ink**: `color2` draws a gradient, `palette` cycles per-word colours,
  `outlineColor`/`outlineWidth` add a stroke, and `shadowColor` draws an
  offset translucent shadow. TikZ maps these to `\shade`, fills and
  translucent paths.
- **Brush drawing** (`calligraphy/brush.ts`, `ink:`, CL25/CL29): a stroke is
  stored as its pen samples (`x,y,p,t[,alt,az,tw]`, `t` = ms since pen-down)
  plus the nib that drew it, its `id`, its preset (`b=`) and its pen-down clock
  (`t0=`), written under `ink:` (`v=2`); legacy `strokes:` lines are still read
  and saved as `ink:` (docs/cl29-stroke-data-replay.md). Never a baked outline,
  so strokes can be re-inked with another nib. The
  ink is the exact sweep of the nib (flat qalam, round or oval brush) along a
  centripetal Catmull-Rom path: an envelope outline, with per-step convex
  hulls where the envelope is unreliable (sharp turns, a flat nib flipping
  edges, self-crossing pieces). All pieces share one winding, so nonzero fill
  is their union. Nibs have size (em), cut angle, hairline/aspect, pressure
  amount and curve, tapers, tilt response, barrel twist and opacity;
  `BRUSH_PRESETS` holds the qalams and brushes. `StrokeCapture` turns pointer
  events into samples (stabiliser, real or speed-simulated pressure, tilt from
  altitude/azimuth or tiltX/tiltY, twist). The Draw tab has pen/eraser/select
  tools, undo/redo, re-ink selected/all, a fixed canvas (`canvasVb`, so the view
  does not rescale per stroke) and guides: grid, nuqta ladder (`nuqtaLadder`,
  `ALIF_DOTS`) and nib-angle lines. A panel with strokes needs no text.
  Old `draw:` outlines (CL24) still render and erase, but new ink is `ink:`.
  **Replay** (`calligraphy/replay.ts`): `planReplay()` lays strokes on one
  timeline (recorded times, rests capped, real gaps clamped; untimed strokes
  at a nominal speed); `strokesAt()`/`penAt()` drive the Draw tab's player and
  `strokeStats()` its per-stroke critique line.
  **Skeleton editing** (`calligraphy/skeleton.ts`, CL30, docs/cl30-stroke-skeleton.md):
  the Edit tool (A) shows a stroke's samples as its centre line with handles
  (`skeletonHandles`: ends, sharp corners, RDP points); `moveHandle` bends only
  between neighbouring handles and changes positions only, so pressure, time,
  tilt, nib and replay survive. Draw-tab undo/redo is snapshot-based
  (`setInk()` before every ink change; one snapshot per handle drag).
  **Cleanup** (`calligraphy/cleanup.ts`, CL31, docs/cl31-stroke-cleanup.md):
  `cleanStroke()` smooths tremor and pressure flicker by arc length between
  anchors (ends + corners judged on a lightly smoothed copy), eases the
  terminals' pressure and RDP-simplifies; anchors never move and kept samples
  keep their time/tilt/twist, so replay length is unchanged. The Draw tab
  cleans the selected stroke or all (light/medium/strong, one undo step) and
  can clean each stroke on pen-up.
  **Marks** (`calligraphy/diacritics.ts`, CL32, docs/cl32-diacritic-placement.md):
  a stroke may be a mark (`k=dot|haraka|mark|none`, host `on=<id>`); unset
  strokes are guessed from ink size vs nib width, never written as guesses.
  `suggestPlacements()` measures the host's nib footprints under the mark,
  keeps `gap` nib widths, stacks marks in the writer's order and lays dot
  pairs/triangles out; `applyPlacements()` only translates. Draw tab:
  ghosts, "place marks" (one undo step), optional snap on pen-up (`only`).
  **Brush controls** (CL33, docs/cl33-brush-controls.md): nibs take optional
  `soft` (`sf=`, edge softness → `strokeLayers()`: translucent widening
  layers under the ink, export-safe) and `load` (`ld=`, ink load → `inkLeft()`
  thins the stroke along its length); both are written only when not default.
  Presets `marker-chisel` (fixed 45°, no pressure, sets `smoothing`) and
  `brush-display`. Eraser modes (`erase.ts`): stroke, cut (vector-aware split;
  pieces keep nib/marks, later pieces get new ids and a moved clock) and
  restore (removes soft/load, path kept); one drag = one undo step.
  The path layout also offers arch, wave, crescent, diamond, hexagon, oval and
  teardrop templates for shaped text.
- **Illuminated frames and separators** (`calligraphy/ornament-art.ts`, CL27):
  unwan headpiece, lobed cartouche, mihrab, khatam star band, shamsa
  sunburst, tabula ansata; separators with a tapered gilded rule, rosettes,
  interlaced stars, crescent, scrolls and diamonds. They join `ORNAMENTS`
  (and the placeable list) and must stay export-safe: only path (absolute
  M/L/Q/C/Z), circle, ellipse, rect and line, no `transform`, washes as
  `fill-opacity`, so TikZ draws them too.
- **Ornaments of the Arabic book** (`calligraphy/ornament-classic.ts`, CL28):
  shamsa for a chapter's close, rosette, palmette, corner spandrel, ⁂,
  pointing hand (motifs); dafira braid, tawriq vine, fleurons, Bulaq stars
  and crescents (separators); jadwal (plain and rubricated), hashiya
  commentary frame, lobed mihrab (frames). Every `Ornament` has a
  `category` (`frame` | `separator` | `motif`); motifs are stand-alone
  blocks like separators (kind `divider`, own size). All of them are chosen
  in `OrnamentGalleryDialog.svelte` (`activeDialog` `{ id: 'ornaments',
  category }`, opened from the خط عربي tab), not in ribbon menus; it calls
  `applyFrame()` / `insertOrnamentBlock()` in `commands/calligraphy.ts`.
- **Independent marks and ornaments**: `marks:` (`word.letter dx dy scale
  rotate`) moves a zero-advance diacritic without moving its letter; the
  Adjust tab writes there when the selected glyph has no advance and marks it
  as a diacritic. `ornaments:` (`id x y scale rotate color opacity layer`)
  places a free-standing divider or stamp relative to the composition centre,
  either behind the frame/text or above the ink; saved named placements live in
  `{workspace}/ornaments.json` (`ornaments-library.ts`, `ornaments-workspace.ts`).
  `PLACEABLE_ORNAMENTS` in `ornaments.ts` is the shared id list.
- **Export**: SVG/PNG at 800/1600/3200 px with white, transparent or paper
  background; copy SVG/PNG/TikZ to the clipboard; save into workspace
  `assets/`; export every calligraphy block in the note.
- **Inline editing** (`CalligraphyView` in `wysiwyg/editor.ts`): a click opens
  a small text/font/colour/layout editor under the block; edits redraw locally
  and commit as one undo step. Double-click or «فتح المحرر» opens the full
  dialog. The full dialog groups controls into content/font/format/adjust/
  library tabs so every feature stays one click away without a long form.
  The composition is not replaced; only the changed fields are.
- **History** (`calligraphy/history.ts`): accepted, inserted and generated
  specs are kept newest-first in `{workspace}/calligraphy-history.json`
  (`calligraphy-history.ts`), deduplicated, capped and restorable or
  comparable side by side in the dialog.
- **Captions and labels**: `caption:`, `label:` and `alt:` add a numbered
  figure caption, a `[ref:fig:<label>]` target and accessible description.
  Captions are emitted in Typst/LaTeX figure environments and Pandoc image
  captions; labels can be cross-referenced like image figures.
- **Schema versioning**: fences carry `version:` (`CALLIGRAPHY_VERSION` 5).
  A newer version is reported, and unknown setting lines are kept verbatim in
  `extra` so editing an old/new block never silently drops them.
- **Accessibility and performance**: the SVG has `role="img"`, `aria-label`
  and `<desc>`; blocks are keyboard-focusable, inline controls are labelled,
  source/export results are live regions, and reduced-motion is respected.
  Dragging moves only the selected SVG group and commits once on pointerup
  instead of recomposing every pixel; composition caches are bounded.
- Drawing: `compose.ts` (pure layouts → one SVG) with `HbShaper` (HarfBuzz);
  every word keeps its per-glyph outlines (`GlyphPart`) so letter-level
  adjustment is exact, and the SVG wraps words/letters in
  `g.cali-word`/`g.cali-letter` groups for selection. `engine.ts` loads the
  WASM and fonts lazily, draws synchronously once ready and bumps
  `calligraphyVersion` (views re-render). Draw through `calligraphyHtml()` only.
  The CSP has `'wasm-unsafe-eval'` for this, and `vite.config.js`
  (`harfbuzzWasm()`) points harfbuzzjs at `static/harfbuzz/harfbuzz.wasm`.
- Exports: call `prepareCalligraphy(markdown)` before `parseDocument`; Typst
  and Pandoc embed the SVG, and LaTeX translates the SVG to TikZ
  (`latex-tikz.ts`) so layout, frames, backgrounds and angles survive without
  Inkscape.
- A block with `source: quran <sura>:<ayah>` is checked against Tanzil
  (`quran-check.ts`): diacritics may be dropped, letters may not change.

## Security conventions
- **All file access is workspace-scoped.** Webview-supplied paths go through
  `WorkspaceRegistry::resolve()` (`src-tauri/src/workspace.rs`), which rejects
  relative paths, `..` components and anything outside a trusted root (after
  following symlinks/junctions). Never call `std::fs` directly on an
  unvalidated path in a command.
- **Trust is granted only by Rust-side native UI**: the default app-data
  workspace, `pick_workspace` (folder picker) or `open_workspace` (native
  confirmation). Trusted roots persist in
  `{appConfigDir}/trusted-workspaces.json`.
- **Every `{@html}` sink must call `sanitizeHtml()`** (`src/lib/sanitize.ts`,
  DOMPurify). Raw HTML in notes remains allowed, but sanitised.
- **CSP is enabled** (`tauri.conf.json`); the asset protocol starts empty and is
  widened at runtime only for trusted roots.
- **Asset names** must be a single basename (no separators, `..`, drive/ADS
  colons, or Windows reserved names). **Pandoc export formats** are limited to
  `docx`, `odt`, `epub`, `html`.

## Workspace & persistence
- Default workspace: `{appDataDir}/scientific-writer/workspace/`
- Additional workspaces are opened through native trust prompts; the recent
  list lives in `localStorage`, the trusted roots in app config (backend-owned).
- Hierarchy saved as `hierarchy.json`. Notes are **native documents**
  (`{id}.swdoc.json`, `src/lib/document/`): `format.ts` (versioned file, one
  block per line, defaults left out; newer files open read-only; unknown nodes
  kept as visible blocks), `migrations.ts` (add a step for every schema change
  old files cannot load), `convert.ts` (Markdown import / canonical export),
  `cache.ts` (the open document beside its Markdown), `migrate.ts` (M7).
  `{workspace}/document-format.json` says `native`; without it the workspace is
  Markdown (`{id}.md`) until converted from the banner in the page tree. Go
  through `readNote` / `writeNote` (fs.ts), never write note files directly.
- **Every schema change** must keep canonical Markdown lossless: export →
  import gives the same document (`native-document.test.ts`, `native-render.test.ts`).
  New native blocks need a Markdown form the reader turns back into them.
- Comments live in the document file (`review`); `{id}.review.json` only in
  Markdown workspaces.
- Bibliography stored as `references.bib` in workspace
- Saves go through `noteSaver` (`src/lib/note-saver.ts` + `save-queue.ts`): a
  per-note debounced queue, flushed before note/workspace switches and on window
  close, with errors shown as a toast.
- Text writes and asset copies are atomic (temp file + rename).
- Auto-recovery backups are written to `{workspace}/.backups/` (git-ignored).
- 5 document templates available (thesis, article, book, lecture, classical-book)

## New-project templates
- 5 built-in templates in `src/lib/templates/`: thesis, article, book, lecture, classical-book
- Each generates a folder/note hierarchy with pre-written sample content
- Extensible via `registerTemplate()` — no limit on number of templates
- Triggered from `NewProjectDialog.svelte` (accessible from HierarchyTree)

## Tauri details
- `tauri.conf.json` configures the window (1400×900), a strict CSP, and an
  asset-protocol scope widened at runtime to trusted workspaces
- Rust backend has 25 commands: workspace (3), file I/O (9), assets (2), workspace fonts (2), hadith (4), dictionary (2), spellcheck (1), pandoc export (1), Typst PDF (1, `export_typst_pdf`)
- `src-tauri/db/dicts.sqlite` bundled with 10 Arabic dictionaries (Lisan al-Arab, Al-Waseet, etc.)
- Run `python scripts/build-dict-fts.py --bench` once to build the normalized
  FTS5 dictionary index (the app falls back to `LIKE` without it).
- Run `python scripts/build-hadith-db.py --bench` once to build
  `src-tauri/db/hadith.sqlite` from the nine JSON books. Both SQLite files are
  git-ignored; the hadith dialog falls back to JSON + fuse.js when it is absent.
- `src-tauri/capabilities/default.json` grants only core window + opener
  permissions; there are no generic FS or dialog permissions for the webview
- Plugins: `tauri_plugin_dialog` (called from Rust only), `tauri_plugin_opener`
- `src-tauri/.gitignore` ignores `/target/` and `/gen/schemas`
