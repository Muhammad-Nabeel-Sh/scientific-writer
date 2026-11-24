<script lang="ts">
  import {
    noteContent, previewRef, bibEntries, citedKeys, missingCitationKeys,
    digitStyle, ligatureSettings,
    fontSettings, kashidaConfig, hierarchy, activeNoteId, symbolEditorRequest, renderWarnings, editorApi,
  } from "$lib/stores";
  import { mathRegistryVersion } from "$lib/math";
  import { calligraphyVersion } from "$lib/calligraphy/engine";
  import { renderDocument, type DigitStyle } from "$lib/markdown";
  import type { BibEntry } from "$lib/bibliography";
  import type { KashidaConfig } from "$lib/stores";
  import { getWorkspaceDir } from "$lib/fs";
  import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
  import { applyKashida, clearKashida } from "$lib/kashida";
  import { wikiLinkResolver } from "$lib/backlinks";
  import { sanitizeHtml } from "$lib/sanitize";
  import { onDestroy } from "svelte";
  import { PreviewBlocks } from "$lib/preview-blocks";
  import { onMount } from "svelte";
  import { appMode, previewRendered, usesWordProcessor } from "$lib/modes";
  import { documentFontStyle } from "$lib/preview-style";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout, stylesToCss, pageLayoutToCss } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { viewToSource, followSource } from "$lib/source-map";
  import { editorTopPos } from "$lib/writer";
  import { currentBook } from "$lib/publish/book";

  const RENDER_DELAY = 150;
  // Long documents take longer to render: wait for a longer pause in typing
  // (twice the last render time) so rendering never interrupts typing (X3).
  let lastRenderMs = 0;
  const LONG_DOCUMENT_BLOCKS = 400;

  let content = "";
  let entries: BibEntry[] = [];
  // Publish can show the whole book or thesis instead of the open page
  $: content = $currentBook && $appMode === "publish" ? $currentBook.markdown : $noteContent;
  $: entries = $bibEntries;

  let workspaceDir = "";
  let previewEl: HTMLDivElement;
  const blocks = new PreviewBlocks(sanitizeHtml);
  let prevKashida = "";
  let prevKashidaEnabled = false;
  let previewStyle = "";
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let renderSeq = 0;

  // Rebuilt once per hierarchy change, not on every keystroke.
  let linkResolver = wikiLinkResolver($hierarchy);
  $: linkResolver = wikiLinkResolver($hierarchy);

  $: if (previewEl) $previewRef = previewEl;

  async function init() {
    if (!isTauri()) return; // browser-only preview: no workspace/assets
    workspaceDir = await getWorkspaceDir();
  }
  init();

  function resolveAssets(html: string, wsDir: string): string {
    if (!wsDir) return html;
    return html.replace(
      /src="(assets\/[^"]+)"/g,
      (_, assetPath: string) => `src="${convertFileSrc(wsDir + '/' + assetPath)}"`,
    );
  }

  $: previewStyle = documentFontStyle($fontSettings, $ligatureSettings);

  function scheduleRender(
    text: string,
    bib: BibEntry[],
    digit: DigitStyle,
    kashida: KashidaConfig,
    resolver: (name: string) => string | null,
    wsDir: string,
    _mathVersion: number,
    _calligraphyVersion: number,
  ) {
    if (renderTimer) clearTimeout(renderTimer);
    const seq = ++renderSeq;
    renderTimer = setTimeout(() => {
      renderTimer = undefined;
      void renderNow(seq, text, bib, digit, kashida, resolver, wsDir).catch((e) =>
        console.error("[preview] render failed:", e),
      );
    }, Math.max(RENDER_DELAY, Math.min(2000, 2 * lastRenderMs)));
  }

  async function renderNow(
    seq: number,
    text: string,
    bib: BibEntry[],
    digit: DigitStyle,
    kashida: KashidaConfig,
    resolver: (name: string) => string | null,
    wsDir: string,
  ) {
    const started = performance.now();
    const result = renderDocument(text, {
      bibEntries: bib,
      digitStyle: digit,
      resolveWikiLink: resolver,
    });
    if (seq !== renderSeq || !previewEl) return;
    // Only blocks whose HTML changed are sanitised and replaced (X3).
    const kashidaKey = JSON.stringify(kashida);
    const force = kashidaKey !== prevKashida;
    prevKashida = kashidaKey;
    // content-visibility for long notes only (see app.css, .pv-long)
    previewEl.classList.toggle("pv-long", result.blockHtml.length > LONG_DOCUMENT_BLOCKS);
    const changed = blocks.update(
      previewEl,
      result.blockHtml.map((b) => resolveAssets(b, wsDir)),
      force,
      result.blockRanges,
    );
    $citedKeys = result.citations.used;
    $missingCitationKeys = result.citations.missing;
    $renderWarnings = result.warnings;
    lastRenderMs = performance.now() - started;

    // Kashida measures layout: apply it to the new blocks only (all blocks
    // were rebuilt when its settings changed).
    if (kashida.enabled) {
      for (const el of changed) applyKashida(el, { enabled: true, targetFill: kashida.targetFill });
    } else if (prevKashidaEnabled) {
      clearKashida(previewEl);
    }
    prevKashidaEnabled = kashida.enabled;
    previewRendered.update((n) => n + 1);
    // blocks above may have changed height: keep following the editor (WR3)
    if ($appMode === "source" && $editorTopPos !== null && previewEl.parentElement) {
      followSource(previewEl, previewEl.parentElement, $editorTopPos);
    }
  }

  // $mathRegistryVersion: re-render when custom math symbols change;
  // $calligraphyVersion: when HarfBuzz or a calligraphy font has loaded (CL4).
  // Editor mode shows the word processor instead: no rendering there.
  $: if (!usesWordProcessor($appMode)) scheduleRender(content, entries, $digitStyle, $kashidaConfig, linkResolver, workspaceDir, $mathRegistryVersion, $calligraphyVersion);

  onDestroy(() => {
    if (renderTimer) clearTimeout(renderTimer);
  });

  /* ── named styles and page model (Phase 8) ── */
  // front-matter `layout:` names a preset for this note; re-read only when the
  // settled text changes would be cheaper, but the parse is a few lines.
  $: layoutKey = (() => {
    const v = parseFrontMatter(content).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: resolved = resolveLayout($projectLayout, layoutKey);
  let layoutStyleEl: HTMLStyleElement | null = null;
  onMount(() => {
    layoutStyleEl = document.createElement("style");
    layoutStyleEl.dataset.sw = "layout-styles";
    document.head.appendChild(layoutStyleEl);
    return () => layoutStyleEl?.remove();
  });
  // Style text comes from validated definitions (validateStyle / validatePageLayout), set as text, never as HTML.
  $: if (layoutStyleEl) {
    layoutStyleEl.textContent =
      stylesToCss(resolved.styles) + "\n" + ($appMode === "publish" ? pageLayoutToCss(resolved.page) : "");
  }

  /* ── Writer mode: the preview follows the editor; a click moves the caret (WR3) ── */
  $: if ($appMode === "source" && $editorTopPos !== null && previewEl?.parentElement) {
    followSource(previewEl, previewEl.parentElement, $editorTopPos);
  }

  function caretFromClick(e: MouseEvent) {
    const sel = previewEl.ownerDocument.getSelection();
    if (sel && !sel.isCollapsed) return; // the user is selecting text to copy
    const doc = previewEl.ownerDocument as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    const cp = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
    const pos = viewToSource(previewEl, cp?.offsetNode ?? (e.target as Node), cp?.offset ?? 0, content);
    if (pos !== null) $editorApi?.revealPos(pos);
  }

  function handlePreviewClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    // ⚠ on a formula with an undefined macro → offer to define it (M10 → M9 dialog)
    const issue = target.closest('.sw-math-issue-macro') as HTMLElement | null;
    if (issue) {
      e.preventDefault();
      const name = issue.getAttribute('data-macro');
      if (name) $symbolEditorRequest = { name };
      return;
    }
    const link = target.closest('a.wiki-link-resolved') as HTMLAnchorElement | null;
    if (link) {
      e.preventDefault();
      const noteId = link.getAttribute('data-note-id');
      if (noteId) {
        $activeNoteId = noteId;
      }
      return;
    }
    // links, footnote marks and cross-references keep their own behaviour
    if ($appMode === "source" && !target.closest("a")) caretFromClick(e);
  }

  function handlePreviewKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      handlePreviewClick(e as unknown as MouseEvent);
    }
  }

</script>

<div bind:this={previewEl} class="preview" class:page-sheet={$appMode === "publish"} dir="auto" style={previewStyle} on:click={handlePreviewClick} on:keydown={handlePreviewKeydown} role="none"></div>

