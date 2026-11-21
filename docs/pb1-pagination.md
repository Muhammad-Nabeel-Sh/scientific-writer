# PB1 — How the Publish view cuts pages

*Spike for Phase 8.5 (CRITIQUE_AND_PLAN.md), 2026-11-20.*

## Decision

**A custom block paginator, not Paged.js.** Code: `src/lib/publish/paginate.ts`, used by `PagedView.svelte`.

**Why not Paged.js:**
- **Speed:** it re-renders and re-flows the whole document on every change. On the 300-page fixture that is the same cost SP1 measured for eager rendering (tens of seconds).
- **Conflicts:** it fights the preview's per-block patching (X3) and its `content-visibility`.
- **No incremental path:** there is no cheap way to make it incremental.

**How the block paginator works:**
- The preview already renders the note at the page's width: the hidden "galley".
- Its top-level blocks are measured. Each block is a `flow-root` box, so the measured height includes the block's margins.
- `paginate()` is pure arithmetic over those heights.
- The page frames show copies of their blocks, and only for pages near the screen, so the DOM stays small.

**Its rules:**
- **A block that does not fit runs on to the next page** (2026-11-21). It is cut between lines of text (halfway between line centres, so no line is sliced) or between table rows, across as many pages as it needs. Headings, display equations and figures stay whole; one taller than a page is reported by preflight.
- **Headings stay with the block after them.**
- **Chapters start on a new page,** on a recto when the layout says so, with a blank page before them if needed.
- **Footnotes take room at the bottom of their page.**

## Measurements

| | |
|---|---|
| `paginate()` on ~5,000 boxes (fixture lines) | under 50 ms (unit test) |
| 300-page fixture (513 KB) in Publish, 17×24 cm book preset | **220 pages; measured and paginated in 237 ms**; whole switch 0.7 s |
| Overflow after the fixes below (a 45-paragraph sample with footnotes) | **0 px on every page** |

**What fixed the overflow** (page bodies were 35–311 px too tall at first):
- The page copies are typeset with the galley's computed font, size and leading. Copies carried the `.preview` class, whose own line height overrode what they inherited.
- The footnote area drops the `.preview` padding.
- Footnote numbers sit beside their text, not on a line of their own.
- Note paragraphs have no margins: they collapsed in the galley, so they were not counted in the measured height.

## Not done (and why)

- **Widow/orphan control** when a paragraph is split: a single line can be left at the bottom or top of a page.
- **The ±2 % comparison with Typst was not measured:** Typst is not installed on this machine.
- **Re-pagination is not incremental by chapter.** It re-measures every block after each render. That costs 237 ms for 300 pages, so it is not needed yet; caching heights by block HTML would make it incremental if books grow.
- **No multi-column pages** in the paged view (the galley is measured in one column). Typst does columns.
- **The classical regions (L5–L9)** — a matn above a sharh, a hāshiya around a frame, two apparatuses — are not laid out in the paged view. As planned, the Typst PDF is the authoritative output for those.
