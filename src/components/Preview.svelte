<script lang="ts">
  import {
    noteContent, previewRef, bibEntries, citedKeys, missingCitationKeys,
    digitStyle, ligatureSettings,
    fontSettings, kashidaConfig, hierarchy, activeNoteId, symbolEditorRequest, renderWarnings, editorApi,
  } from "$lib/stores";
  import { mathRegistryVersion } from "$lib/math";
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
  import { appMode, previewFocus } from "$lib/modes";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout, stylesToCss, pageLayoutToCss } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { viewToSource, followSource } from "$lib/source-map";
  import { editorTopPos } from "$lib/writer";

  const RENDER_DELAY = 150;
  // Long documents take longer to render: wait for a longer pause in typing
  // (twice the last render time) so rendering never interrupts typing (X3).
  let lastRenderMs = 0;
  const LONG_DOCUMENT_BLOCKS = 400;

  let content = "";
  let entries: BibEntry[] = [];
  $: content = $noteContent;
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

  function ligatureSettingsCSS(): string {
    const s = $ligatureSettings;
    const parts: string[] = [];
    if (!s.required) parts.push('"rlig" 0');
    if (!s.standard) parts.push('"liga" 0');
    if (s.discretionary) parts.push('"dlig" 1');
    return parts.join(', ');
  }

  function fontSettingsCSS(): string {
    const f = $fontSettings;
    const widthAxis = f.family === 'Readex Pro' ? 'HEXP' : 'wdth';
    return `"wght" ${f.weight}, "opsz" ${f.opticalSize}, "${widthAxis}" ${f.width}`;
  }

  $: previewStyle = `font-family: ${$fontSettings.family}, 'Amiri', 'Noto Sans Arabic', 'Readex Pro', serif; font-weight: ${$fontSettings.weight}; font-size: ${$fontSettings.fontSize}px; font-variation-settings: ${fontSettingsCSS()}; font-feature-settings: ${ligatureSettingsCSS() || 'normal'};`;

  function scheduleRender(
    text: string,
    bib: BibEntry[],
    digit: DigitStyle,
    kashida: KashidaConfig,
    resolver: (name: string) => string | null,
    wsDir: string,
    _mathVersion: number,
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
    markFocused();
    // blocks above may have changed height: keep following the editor (WR3)
    if ($appMode === "writer" && $editorTopPos !== null && previewEl.parentElement) {
      followSource(previewEl, previewEl.parentElement, $editorTopPos);
    }
  }

  // $mathRegistryVersion: re-render when custom math symbols change.
  $: scheduleRender(content, entries, $digitStyle, $kashidaConfig, linkResolver, workspaceDir, $mathRegistryVersion);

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
      stylesToCss(resolved.styles) + "\n" + ($appMode === "publisher" ? pageLayoutToCss(resolved.page) : "");
  }

  /* ── Editor mode: the clicked block is the target of style actions ── */
  function markFocused() {
    if (!previewEl) return;
    previewEl.querySelectorAll(".sw-focused").forEach((el) => el.classList.remove("sw-focused"));
    const pos = $previewFocus;
    if ($appMode !== "editor" || pos === null) return;
    for (const el of previewEl.querySelectorAll<HTMLElement>("[data-src-from]")) {
      if (pos >= Number(el.dataset.srcFrom) && pos <= Number(el.dataset.srcTo)) {
        el.firstElementChild?.classList.add("sw-focused");
        break;
      }
    }
  }
  $: $previewFocus, $appMode, markFocused();

  function focusFromClick(e: MouseEvent) {
    const doc = previewEl.ownerDocument as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    const cp = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
    const node = cp?.offsetNode ?? (e.target as Node);
    const pos = viewToSource(previewEl, node, cp?.offset ?? 0, content);
    $previewFocus = pos;
  }

  /* ── Writer mode: the preview follows the editor; a click moves the caret (WR3) ── */
  $: if ($appMode === "writer" && $editorTopPos !== null && previewEl?.parentElement) {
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
    if ($appMode === "editor") focusFromClick(e);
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
    if ($appMode === "writer" && !target.closest("a")) caretFromClick(e);
  }

  function handlePreviewKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      handlePreviewClick(e as unknown as MouseEvent);
    }
  }

</script>

<div bind:this={previewEl} class="preview" class:page-sheet={$appMode === "publisher"} class:editing={$appMode === "editor"} dir="auto" style={previewStyle} on:click={handlePreviewClick} on:keydown={handlePreviewKeydown} role="none"></div>

