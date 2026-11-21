# M0 — Native document spike

*Spike for docs/native-document-migration.md, 2026-11-21. Measured by `src/lib/__tests__/native-document.test.ts` (Node, Vitest, this machine).*

## Measurements (the 300-page fixture, 501 KB of Markdown)

| | Today (Markdown) | Native document (JSON) |
|---|---|---|
| Open: text → editor document | 130 ms (parse Markdown) | **25 ms** (`JSON.parse` + `Node.fromJSON`) |
| Save: editor document → text | 11 ms (write Markdown) | **48 ms** (pretty JSON); target was < 100 ms |
| Size on disk | 501 KB | 2.9 MB pretty with every default attribute; see M1 for the compact form |

Opening is 5× faster: no Markdown parse. Saving stays well inside the target, so **no chunked storage is needed** (question 1).

## Canonical Markdown is lossless

Every template, the welcome page and the 300-page fixture were checked with the same three steps. Each note was imported. It was then exported *without* the byte-identical source map, which gives the canonical Markdown. That export was imported again. The checks found:

- **The export is stable:** exporting the re-imported document gives the same text again.
- **The documents are equal:** the re-imported document equals the first one.
- **The HTML is unchanged:** the preview's HTML is identical to the original note's.

**What this decides:**
- **The document is the truth.** It is the file and the thing the editor edits.
- **Canonical Markdown becomes an interchange form inside the app.** It is generated from the document, never stored and never parsed on open.
- **The preview, the paged view and the exporters keep reading that interchange form.** Their HTML and exports therefore stay identical by construction (risks R5 and R6).
- **No second renderer is written now.** A native document-to-HTML renderer (the "M3b" item) remains possible later, block by block, without changing the file format.

## Answers to the plan's questions

1. **JSON performance:** within the targets; no chunking needed.
2. **Can every construct be represented natively?** Yes for everything the editor models today. Constructs the schema doesn't model yet are a raw block or atom that keeps its Markdown source, so nothing is lost. M2 replaces the ones users meet most often with native nodes.
3. **Do exports equal today's?** Yes, by construction (see above).
4. **Typst:** **not measured**, because Typst is not installed on this machine. The L-track (section 6 of the plan) stays closed until it is.
5. **Size and diffs:** see M1. The file has one top-level block per line, so a diff shows the paragraphs that changed.
