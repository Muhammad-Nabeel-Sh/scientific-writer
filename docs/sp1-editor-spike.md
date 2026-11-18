# SP1 — Can one editor document hold a whole book?

*Spike for Phase 8.3 (CRITIQUE_AND_PLAN.md), 2026-11-19.*

## Question

Can the one-editor plan (ProseMirror, `src/lib/wysiwyg/`) keep a whole note as one document, even a 300-page book? Or do long notes need section-level lazy loading before anything else is built?

## Decision

**One ProseMirror document per note scales — on condition that rendering is lazy.** No section-level loading is needed. The lazy rendering is now in place: `lazy-render.ts`, `content-visibility` on top-level blocks, and protected blocks rendered after opening.

One cost remains: the deferred full render, which freezes the page for up to 2.7 s on a cold open (see "Open items"). It should move to a Web Worker as part of UE5.

## Test document

`longDocument(60)` (`src/lib/__tests__/fixtures/long-document.ts`), about 300 pages:
- 513 KB of Markdown
- 3,852 top-level blocks
- 4,800 inline formulas, 300 display equations
- 1,200 footnotes
- 60 tables and 60 theorem boxes

The harness is `src/lib/__tests__/fixtures/sp1-bench.ts`; run it from the dev page. It times the work synchronously (creation, forced layout, keystroke = dispatch + forced layout), so the numbers do not include the final paint.

## Measurements (Chromium WebView, dev build)

| | Before (8.2 editor) | After SP1 |
|---|---|---|
| Open the note (build + mount) | 20,714 ms | **670 ms** |
| First layout | 12,467 ms | **144 ms** |
| DOM nodes | 309,565 | **14,423** |
| Keystroke, p50 / p95 / max | 543 / 601 / 604 ms | **2.8 / 7.4 / 31 ms** |
| Enter (split a paragraph), p50 / p95 | 574 / 611 ms | **20 / 29 ms** |
| Write back to Markdown, p50 / p95 | 4.6 / 6.9 ms | 2.5 / 4.6 ms |
| Markdown → document (Node, no rendering) | 153 ms | 107–153 ms |
| Round trip of the untouched book | byte-identical | byte-identical |

The target was typing under 30 ms p95; it is 7.4 ms.

**Where the 33 s went:**
- **Sanitising:** sanitising every formula and every protected block up front cost about 5 s warm and about 14 s cold. KaTeX itself is cached and nearly free.
- **Rendering for HTML:** a full render of the whole document, only to get the protected blocks' HTML, cost 0.5 s warm and 2.7 s cold.
- **Layout:** about 300,000 KaTeX DOM nodes had to be laid out, which also made every keystroke cost about 0.5 s.

## What SP1 changed

- **Lazy formulas and blocks** (`wysiwyg/lazy-render.ts`):
  - **On demand:** a formula or protected block shows its source as light text until it is near the screen. A shared IntersectionObserver with a 1,200 px margin then renders it.
  - **Cache:** sanitised HTML is cached by its input (5,000 entries), so a formula is sanitised once and re-mounting is instant. Sanitising still happens on every HTML sink.
- **Skipped layout:** `content-visibility: auto` on the editor's top-level blocks, so off-screen blocks are not laid out.
- **Deferred block render:** the full render that gives protected blocks their HTML (with correct equation and footnote numbers) runs 50 ms after the document is shown. It is applied as a transaction that is not an edit: no undo step and no write.
- **Inline formulas edited in place** (`wysiwyg/atom-editor.ts`, `math-source.ts`):
  - Click a formula (or press Enter on a selected one) → a popover with its TeX, a live preview, `\` completion from the symbol registry, and an RTL switch.
  - Enter keeps the change and Esc cancels.
  - Ctrl+M inserts a new formula, and typing `$x^2$` turns into one. Prices like `$5 و $6` are left alone.
- **Footnotes edited in place** (`wysiwyg/footnotes.ts`): click a footnote mark → its text in a popover. For `[^label]`, the definition is changed wherever it is in the note, continuation lines included. For `^[…]`, the inline text is changed.
- **Tables** (`prosemirror-tables`):
  - **Editable:** Markdown pipe tables are real tables, with the caption line (`جدول: …`) kept on the table and per-column alignment.
  - **Keys:** Tab and Shift+Tab move between cells, and Tab selects the next cell's text as in Word. Enter in a cell does nothing, because a cell is one line in Markdown.
  - **Toolbar:** Ctrl+T or the toolbar inserts a table. Row and column buttons appear while the caret is in a table.
  - **Writing back:** an untouched table is written back byte-identically. An edited one is written as a pipe table that renders to the same HTML, with pipes typed in a cell escaped.
  - **Still protected:** merged cells and HTML tables.
- **Arabic-Indic numbering:** the editor uses the preview's own decision (`usesArabicNumbers` in `md/parser.ts`: the digit setting, the front-matter language, then the share of Arabic text). Lists then use `list-style-type: arabic-indic`, footnote marks show ١، ٢ …, and equation numbers in protected blocks follow the same setting.

## Open items (for the UE tasks)

1. **The deferred full render freezes the page:** 2.7 s on a cold open, 0.35 s warm (for example, coming from Writer mode). When the Write view becomes the default, a cold open will be common. **Plan:** move `renderDocument` for protected blocks into a Web Worker (markdown-it and KaTeX need no DOM). Keep sanitising on the main thread, lazily, as now. → UE5.
2. **Numbers in protected blocks go stale after edits** (equation and footnote numbers) until the note is reopened. **Plan:** re-run the worker render when typing settles and update only the blocks whose HTML changed. → UE5.
3. **Footnote definitions still appear in the text** as quiet source paragraphs. For Word users they should leave the flow: shown at the end of the page or only in the popover, with new footnotes created from the mark. → UE4.
4. **Enter is about 20 ms p50 and 29 ms p95**, on the edge of the 30 ms target. Most of it is layout after the split. Measure again with paint in a visible window; if it is high, look at `content-visibility` placeholders around the caret.
5. **Not measured with paint:** these runs had the browser pane hidden. The numbers are dispatch plus forced layout, without the final paint. A check in the desktop app (`npm run tauri dev`) on the same fixture is still needed.
6. **Table typing in the browser:** cell navigation, typing, adding rows and writing back are covered by unit tests on the editor state (`wysiwyg-sp1.test.ts`). Clicking into a cell and typing with the real keyboard was not checked, because the browser pane was hidden.
7. **`content-visibility` side effects:** the text of off-screen blocks is left out of `innerText`. Accessibility and find-in-page still see it. Watch for scroll jumps when estimated block heights are corrected.

## Tests

- `src/lib/__tests__/wysiwyg-sp1.test.ts`:
  - tables: structure, caption, alignment, byte-identical round trip, re-rendering identically after edits, escaped pipes, Tab and add-row on the editor state, protected merged tables
  - formula sources and the `$…$` rule
  - list numbering against the preview
  - the whole book round-tripping
- `src/lib/__tests__/wysiwyg-footnotes.test.ts`: finding and replacing definitions with continuations.
- In the browser (scripted): clicking a formula opens the popover, completions and preview appear, and Enter writes `$x^2 + \jaa$` into the note. Editing a footnote rewrites its definition with an indented second line. Lists show `arabic-indic` and marks show ١.
