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
  pass `locateFile` with a Vite `?url` import so the bundled file is used.
- harfbuzzjs reads TTF/OTF only, not WOFF2. Calligraphy fonts ship as TTF
  (they are also what Typst and LaTeX need). Amiri ships here only as
  Google's WOFF2 subsets, so a CL4 Naskh composition needs the full
  `Amiri-Regular.ttf` added then.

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
| Naskh (نسخ) | Amiri (already bundled) | `jalt`, used for body text already |

Not bundled: **Thuluth and Diwani.** No OFL font of reasonable quality exists
for either in the Google Fonts collection. These scripts come from workspace
fonts (users add a licensed font of their own). The registry keeps
`thuluth` and `diwani` as script categories so such fonts slot in.

Aref Ruqaa Ink (a COLR colour font, 570 KB) was left out for now: colour
glyphs need the paint API in CL4 and don't export to LaTeX.

## As built (CL3–CL8)

- HarfBuzz runs on the main thread, not in the render worker: a calligraphy
  block is its own editor node (not a protected raw block), and shaping a
  few words takes well under a millisecond once loaded.
- Manual composition (CL8) is per-word nudge/scale buttons in the dialog,
  saved as `adjust:` lines; direct dragging on the drawing is a later step.
- Amiri (Naskh) is bundled only as WOFF2 subsets, so Naskh blocks show as
  text in the font until a full `Amiri-Regular.ttf` is added.

## Kashida

Of the new fonts only Aref Ruqaa has `jalt`; all have a tatweel glyph.
CL2 therefore records a per-font `stretch: 'tatweel' | 'none'`: Kufi and
Nastaliq are `none` (inserting tatweel into Nastaliq breaks its cascade;
Kufi elongation looks wrong with a generic tatweel). `jalt` is not used for
page justification: CSS can only switch it on for a whole run, which swaps
every eligible letter rather than the few a line needs. A style may still
switch it on through `fontFeatures`, and CL4 applies it per glyph with
HarfBuzz inside calligraphy blocks.
