<script lang="ts">
  /**
   * The view switcher (VW1): Write / Review / Publish, and Source for the
   * Markdown. The note, its selection and its undo history are kept; the
   * place in the document is carried across through source positions.
   * Review turns suggestion mode on and opens the review panel; leaving it
   * turns suggestion mode off again.
   */
  import { tick, onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import { appMode, setMode, modeForShortcut, usesWordProcessor, type AppMode } from "$lib/modes";
  import { editorApi, previewRef } from "$lib/stores";
  import { topVisibleSource } from "$lib/source-map";
  import { wordProcessor, inspectorTab } from "$lib/wysiwyg/store";
  import { pagedReveal } from "$lib/publish/store";
  import { suggestMode } from "$lib/review/review-workspace";

  // Publish is the ribbon's نشر tab (redesign); Ctrl+Alt+3 still opens it
  const VIEWS: AppMode[] = ["write", "review"];
  const LABELS = { write: "modes.write", review: "modes.review", publish: "modes.publish", source: "modes.source" } as const;
  const HINTS = { write: "modes.writeHint", review: "modes.reviewHint", publish: "modes.publishHint", source: "modes.sourceHint" } as const;

  async function switchTo(mode: AppMode) {
    const from = get(appMode);
    if (mode === from) return;
    const preview = get(previewRef);
    const api = get(editorApi);
    const wp = get(wordProcessor);
    // where the user is now, as a source position
    let pos: number | null = null;
    if (from === "source") pos = api?.getSelection().from ?? null;
    else if (usesWordProcessor(from) && wp) {
      wp.flush(); // the note must hold what is on screen before anything else reads it
      pos = wp.selectionSource();
    } else if (preview?.parentElement) pos = topVisibleSource(preview, preview.parentElement);

    if (mode === "review") {
      suggestMode.set(true);
      inspectorTab.set("review");
    } else if (from === "review") {
      suggestMode.set(false);
      if (get(inspectorTab) === "review") inspectorTab.set(null);
    }

    setMode(mode);
    await tick();
    // the panels have been laid out again; wait one frame for sizes to settle
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    if (pos === null) return;
    if (mode === "source") api?.scrollToPos(pos);
    else if (usesWordProcessor(mode)) {
      if (!usesWordProcessor(from)) get(wordProcessor)?.revealSource(pos);
    } else {
      // Publish: the paged view goes to the page holding this place once it has paginated.
      // Never scrollIntoView the galley it measures: it is hidden, and that scrolled the window.
      pagedReveal.set(pos);
    }
  }

  // the ribbon and the command palette switch views through this event (U2, U6)
  onMount(() => {
    const onView = (e: Event) => void switchTo((e as CustomEvent<{ mode: AppMode }>).detail.mode);
    window.addEventListener("sw-view", onView);
    return () => window.removeEventListener("sw-view", onView);
  });

  function onKeydown(e: KeyboardEvent) {
    const mode = modeForShortcut(e);
    if (!mode) return;
    e.preventDefault();
    void switchTo(mode);
  }
</script>

<svelte:window on:keydown={onKeydown} />

<div class="mode-switcher" role="radiogroup" aria-label={t("modes.label")}>
  {#each VIEWS as mode}
    <button class="mode" class:active={$appMode === mode} role="radio" aria-checked={$appMode === mode} title={t(HINTS[mode])} on:click={() => switchTo(mode)}>
      <span class="icon" aria-hidden="true">
        {#if mode === "write"}
          <svg viewBox="0 0 24 24"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>
        {:else if mode === "review"}
          <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /></svg>
        {:else}
          <svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="1" /><path d="M8 7h8M8 11h8M8 15h5" /></svg>
        {/if}
      </span>
      {t(LABELS[mode])}
    </button>
  {/each}
  <button class="mode source" class:active={$appMode === "source"} role="radio" aria-checked={$appMode === "source"} title={t(HINTS.source)} on:click={() => switchTo("source")}>
    <span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg></span>
  </button>
</div>

<style>
  .mode-switcher {
    display: inline-flex;
    gap: 4px;
    padding: 3px;
    border: none;
    border-radius: 12px;
    background: var(--glass);
    box-shadow: inset 0 0 0 1px var(--glass-edge);
    flex-shrink: 0;
  }
  .mode {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--fg-muted);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .mode.source { padding: 3px 7px; margin-inline-start: 4px; border-inline-start: 1px solid var(--border); border-radius: 0 6px 6px 0; }
  .mode:hover { color: var(--fg); background: var(--hover-tint); }
  .mode.active { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); font-weight: 600; }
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
