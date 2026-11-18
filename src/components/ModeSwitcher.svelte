<script lang="ts">
  /**
   * Writer / Editor / Publisher switch (Phase 8, F1). Switching keeps the
   * place in the document: the caret's position becomes the preview's
   * scroll position and back, through the source map (F2). Editor mode is
   * the word processor: its pending changes are written first, and it maps
   * its own positions to the Markdown.
   */
  import { tick } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import { appMode, setMode, modeForShortcut, MODES, type AppMode } from "$lib/modes";
  import { editorApi, noteContent, previewRef } from "$lib/stores";
  import { scrollPreviewTo, topVisibleSource } from "$lib/source-map";
  import { wordProcessor } from "$lib/wysiwyg/store";

  const LABELS = { writer: "modes.writer", editor: "modes.editor", publisher: "modes.publisher" } as const;
  const HINTS = { writer: "modes.writerHint", editor: "modes.editorHint", publisher: "modes.publisherHint" } as const;

  async function switchTo(mode: AppMode) {
    const from = get(appMode);
    if (mode === from) return;
    const preview = get(previewRef);
    const api = get(editorApi);
    const wp = get(wordProcessor);
    // Where the user is now, as a source position.
    let pos: number | null = null;
    if (from === "writer") pos = api?.getSelection().from ?? null;
    else if (from === "editor" && wp) {
      wp.flush(); // the note must hold what is on screen before anything else reads it
      const scroller = document.querySelector<HTMLElement>(".wp-scroller");
      pos = scroller ? wp.topSource(scroller) : null;
    } else if (preview?.parentElement) pos = topVisibleSource(preview, preview.parentElement);

    setMode(mode);
    await tick();
    // The panels have been re-laid out; wait one frame for sizes to settle.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    if (pos === null) return;
    if (mode === "writer") api?.scrollToPos(pos);
    else if (mode === "editor") get(wordProcessor)?.revealSource(pos);
    else if (preview) scrollPreviewTo(preview, pos, get(noteContent));
  }

  function onKeydown(e: KeyboardEvent) {
    const mode = modeForShortcut(e);
    if (!mode) return;
    e.preventDefault();
    void switchTo(mode);
  }
</script>

<svelte:window on:keydown={onKeydown} />

<div class="mode-switcher" role="radiogroup" aria-label={t("modes.label")}>
  {#each MODES as mode}
    <button
      class="mode"
      class:active={$appMode === mode}
      role="radio"
      aria-checked={$appMode === mode}
      title={t(HINTS[mode])}
      on:click={() => switchTo(mode)}
    >
      <span class="icon" aria-hidden="true">
        {#if mode === "writer"}
          <svg viewBox="0 0 24 24"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>
        {:else if mode === "editor"}
          <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h7" /><path d="M17 15l2 2 4-4" /></svg>
        {:else}
          <svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="1" /><path d="M8 7h8M8 11h8M8 15h5" /></svg>
        {/if}
      </span>
      {t(LABELS[mode])}
    </button>
  {/each}
</div>

<style>
  .mode-switcher {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    flex-shrink: 0;
  }
  .mode {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--fg-muted);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .mode:hover { color: var(--fg); background: var(--bg-hover); }
  .mode.active { background: var(--accent); color: #fff; }
  .icon svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    display: block;
  }
</style>
