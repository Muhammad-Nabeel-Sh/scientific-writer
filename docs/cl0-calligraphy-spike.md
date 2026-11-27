# CL0 — Calligraphy spike: shaping, CSP and fonts

Date: 2026-11-24. Goal: decide how the calligraphy module (CL1–CL8) shapes
Arabic text into outlines, what that costs, and which fonts can ship.

## Shaping: harfbuzzjs

`harfbuzzjs@1.6.4` (MIT) was tried in Node against the bundled fonts with
`بسم الله الرحمن الرحيم`:

| Font | Load | First shape + paths | Shape (warm) | Glyphs | `jalt` | Stylistic sets |
|------|------|--------------------|--------------|--------|--------|----------------|
| Aref Ruqaa | 2.9 ms | 19.6 ms | 0.08 ms | 24 | yes | ss01–ss08 |
| Reem Kufi (variable) | 1.0 ms | 1.6 ms | 0.04 ms | 25 | no | — (cv01–cv03) |
| Noto Nastaliq Urdu (variable) | 1.4 ms | 15.5 ms | 0.22 ms | 31 | no | — |
| Rakkas | 0.8 ms | 1.1 ms | 0.03 ms | 19 | no | ss01–ss09 |

- Shaping is correct (joining, lam-alef and Nastaliq cascades all come out),
  and `font.glyphToPath(gid)` gives SVG path data in font units (y up), so one
  SVG can serve the preview, Typst, EPUB and rasterised exports.
- Speed is not a concern: a calligraphy block is a few words.
- **Size:** `harfbuzz.wasm` is 444 KB (plus 32 KB glue). Load it lazily in
  the render worker the first time a calligraphy block is drawn (CL4), never
  in the main bundle.
- **Loading:** Emscripten finds the `.wasm` next to `import.meta.url`; in CL4
  `locateFile` points at `static/harfbuzz/harfbuzz.wasm` (a real static asset,
  so WebView2 fetches it as `application/wasm`).
- harfbuzzjs reads TTF/OTF only, not WOFF2. Calligraphy fonts ship as TTF
  (they are also what Typst and LaTeX need). Amiri ships both as the body-text
  WOFF2 subsets and as a full `static/fonts/calligraphy/amiri/Amiri-Regular.ttf`
  for HarfBuzz compositions.

### Rejected: opentype.js

Pure JS, so no CSP change, but its Arabic GSUB/GPOS support is partial (no
reliable mark positioning, no Nastaliq cursive attachment). Text in a
calligraphy block would be shaped differently from the same text in the
page, which is unacceptable.

## CSP decision

WebView2 refuses `WebAssembly.instantiate` under the current
`script-src 'self'`. **Decision: add `'wasm-unsafe-eval'` to `script-src`
(and `devCsp`) in CL4**, when HarfBuzz is first imported. It allows
compiling WebAssembly only; JavaScript `eval`/`new Function` stay blocked,
so the XSS surface is unchanged. Nothing in CL1–CL2 needs it.

## Workspace fonts without widening the CSP

`font-src` is `'self' data:`, so user fonts can't be loaded by URL from the
asset protocol without widening it. Instead (CL1): a Rust command reads the
font's bytes from `{workspace}/fonts/` (path checked by
`WorkspaceRegistry::resolve()`, single-basename names, TTF/OTF magic bytes),
and the frontend registers them with `new FontFace(family, bytes)`. Loading
from a buffer is not a fetch, so `font-src` does not apply. The same bytes
feed HarfBuzz in CL4.

## Fonts

Bundled in `static/fonts/calligraphy/`, each folder with its `OFL.txt`
(SIL Open Font License 1.1: free to bundle and embed in exported PDFs;
must not be sold alone):

| Style | Font | Notes |
|-------|------|-------|
| Ruq'ah (رقعة) | Aref Ruqaa Regular/Bold | `jalt` + 8 stylistic sets |
| Kufi (كوفي) | Reem Kufi (variable, wght 400–700) | geometric Kufi |
| Nastaliq (نستعليق) | Noto Nastaliq Urdu (variable, wght 400–700) | Urdu-oriented but fine for Persian/Arabic titles |
| Display (عناوين) | Rakkas | bold display face, ss01–ss09 |
| Naskh (نسخ) | Amiri | full TTF for HarfBuzz; the body text still uses the WOFF2 subsets |

Not bundled: **Thuluth and Diwani.** No OFL font of reasonable quality exists
for either in the Google Fonts collection. These scripts come from workspace
fonts (users add a licensed font of their own). The registry keeps
`thuluth` and `diwani` as script categories so such fonts slot in.

Aref Ruqaa Ink (a COLR colour font, 570 KB) was left out for now: colour
glyphs need the paint API in CL4 and don't export to LaTeX.

## As built (CL3–CL23)

- HarfBuzz runs on the main thread, not in the render worker: a calligraphy
  block is its own editor node (not a protected raw block), and shaping a
  few words takes well under a millisecond once loaded.
- Manual composition (CL8) is per-word nudge/scale buttons **and direct
  dragging** in the dialog preview, both saved as `adjust:` lines.
- Letter-level composition (`letters: word.glyph dx dy scale rotate`) uses the
  per-glyph outlines HarfBuzz returns; each glyph is nudged, scaled and turned
  about its own centre. The dialog renders every word as `g.cali-word` groups
  and every glyph as `g.cali-letter`, so a click selects a word or letter and
  a drag/arrow key moves it.
- Layouts are `line`, `stack`, `arc`, `circle`, `mirror`, `path`, `vertical`,
  `poem`, `lines`, `spiral` and `diamond`. `path:` takes absolute M/L/Q/C/Z
  data in **em units** (y down); words are centred on the path and turned to
  its tangent. The dialog offers arch/wave/crescent examples.
- Ornaments add `frameColor`, `frameWidth` (percent of the em),
  `framePadding` (em), a `background` wash, and `framePath` when
  `frame: custom` (0–100 coordinates around the text). Built-in frames now
  include corner brackets, knotwork, floral vine and an oval seal; dividers
  include floral, geometric and seal variants.
- **Presets** (`calligraphy/presets.ts`): built-ins cover a gilded basmala, a
  Naskh title, a Kufi title, a divider, a circular dua, a poem, an arch and a
  spiral dhikr. The dialog can apply a preset whole, look-only or layout-only,
  and saves user presets to `{workspace}/calligraphy-presets.json`.
- **Seal generator** (`calligraphy/seal.ts`): a name or phrase becomes a
  tughra, circular seal, rectangular stamp or mirrored seal. The result is a
  normal spec, so the existing direct manipulation, presets and exports apply.
- **Sources**: `source:` accepts `quran`, `hadith`, `poem` and `bib <key>`.
  Quran text is picked and searched in the dialog, optionally with diacritics
  stripped for drawing; the source caption sits under the preview. Checking
  uses Tanzil letters, the bundled hadith index, quoted poetry text or the
  bibliography keys.
- **Font gallery**: fonts are grouped by family, every variation axis is
  exposed through `variations:`, and imported fonts store HarfBuzz coverage
  flags (Arabic, Quranic marks, Latin) that the dialog surfaces as warnings.
  Feature tags have Arabic labels, descriptions and default-on markers
  (`feature-info.ts`).
- **Ink**: `color2` is a second ink colour (gradient), `palette` cycles
  per-word colours, `outlineColor`/`outlineWidth` stroke the glyphs, and
  `shadowColor` draws a translucent offset shadow. TikZ keeps gradients,
  outlines and opacity.
- **Freehand drawing**: `draw: color <path>; …` stores pressure-varied filled
  outlines in composition units. The Draw tab captures pointer pressure and
  coalesced events, supports pen/eraser/undo/clear and centre/quarter guides;
  strokes are ordinary SVG/TikZ paths in every export. The path layout adds
  arch, wave, crescent, diamond, hexagon, oval and teardrop templates.
- **Independent marks and ornaments** (CL25): `marks:` moves a diacritic as its
  own glyph, so a haraka can sit away from its letter without changing the
  letter. `ornaments:` places a divider or stamp at an em offset from the
  composition centre, in front of the ink or behind the text, with its own
  colour, opacity, scale and rotation; the dialog saves named placements to
  `{workspace}/ornaments.json` for reuse. Both are plain settings in the fence,
  so SVG, TikZ and Pandoc exports keep them.
- **Export**: PNG at 800/1600/3200 px with white, transparent or paper
  background; copy SVG/PNG/TikZ; save into `{workspace}/assets/`; export every
  calligraphy block in the note as an SVG file.
- **Inline editing**: a click on a block opens a small text/font/colour/layout
  editor below the drawing. It redraws locally and commits one undo step;
  double-click or «فتح المحرر» opens the full dialog, whose controls are grouped
  into content/font/format/adjust/library tabs.
- **History**: accepted, generated and inserted compositions go to
  `{workspace}/calligraphy-history.json`, deduplicated and capped; the dialog
  can restore any entry or compare two side by side.
- **Captions and labels**: `caption:`, `label:` and `alt:` produce a numbered
  figure caption, a `[ref:fig:<label>]` cross-reference target and an
  accessible description. Typst/LaTeX use figure environments, Pandoc uses an
  image caption.
- **Schema versioning**: `version:` is written on every fence
  (`CALLIGRAPHY_VERSION` 3); newer versions are reported and unknown setting
  lines are kept verbatim in `extra` so they survive a round trip.
- **Accessibility/performance**: the SVG has `role="img"`, `aria-label` and
  `<desc>`; blocks are keyboard-focusable, controls are labelled, results are
  live regions, and reduced motion is respected. Dragging transforms only the
  selected group and commits once on pointerup; composition caches are bounded.
- A block may set `dir:` (`rtl`/`ltr`), `lang:` (BCP-47) and `weight:`; the
  weight applies the variable font's `wght` axis (Reem Kufi and Noto Nastaliq
  expose 400–700), and a static font with a bold file uses it from 600 up.
  Imported fonts have their GSUB features, variation axes
  and units-per-em discovered with HarfBuzz (`font-inspect.ts`).
- The dialog exports the current composition alone as SVG or PNG.
- Amiri (Naskh) ships as a full TTF, so Naskh blocks are shaped like the other
  built-ins. Workspace fonts are added from the ribbon's «إضافة خط…» dialog
  (`FontImportDialog.svelte`), which copies the file and writes
  `calligraphy.json`.
- LaTeX exports the drawn composition as TikZ (`latex-tikz.ts`), so layouts,
  frames, backgrounds and angles survive without Inkscape; only an undrawn
  block falls back to text in its font.

## Kashida

Of the new fonts only Aref Ruqaa has `jalt`; all have a tatweel glyph.
CL2 therefore records a per-font `stretch: 'tatweel' | 'none'`: Kufi and
Nastaliq are `none` (inserting tatweel into Nastaliq breaks its cascade;
Kufi elongation looks wrong with a generic tatweel). `jalt` is not used for
page justification: CSS can only switch it on for a whole run, which swaps
every eligible letter rather than the few a line needs. A style may still
switch it on through `fontFeatures`. Calligraphy blocks can enable `jalt`
through their `features:` setting; they do not insert tatweel to justify.
