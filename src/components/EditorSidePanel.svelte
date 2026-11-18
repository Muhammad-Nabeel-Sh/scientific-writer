<script lang="ts">
  /** Editor mode's side panel (Phase 8.2): styles, review, checks. */
  import { t } from "$lib/i18n";
  import StylesPanel from "./StylesPanel.svelte";
  import ReviewPanel from "./ReviewPanel.svelte";
  import ChecksPanel from "./ChecksPanel.svelte";

  type Tab = "styles" | "review" | "checks";
  const TABS: Tab[] = ["styles", "review", "checks"];
  const LABEL = { styles: "sidePanel.styles", review: "sidePanel.review", checks: "sidePanel.checks" } as const;

  let tab: Tab = "styles";
  try {
    const saved = localStorage.getItem("sw_editor_tab");
    if (saved === "styles" || saved === "review" || saved === "checks") tab = saved;
  } catch {
    /* storage unavailable */
  }
  $: try {
    localStorage.setItem("sw_editor_tab", tab);
  } catch {
    /* storage unavailable */
  }
</script>

<aside class="side-panel">
  <div class="tabs" role="tablist">
    {#each TABS as id}
      <button role="tab" aria-selected={tab === id} class:active={tab === id} on:click={() => (tab = id)}>{t(LABEL[id])}</button>
    {/each}
  </div>
  <div class="content">
    {#if tab === "styles"}
      <StylesPanel />
    {:else if tab === "review"}
      <ReviewPanel />
    {:else}
      <ChecksPanel />
    {/if}
  </div>
</aside>

<style>
  .side-panel {
    width: 270px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-panel);
    border-inline-start: 1px solid var(--border);
    color: var(--fg);
  }
  .tabs { display: flex; border-bottom: 1px solid var(--border); flex-shrink: 0; }
  .tabs button {
    flex: 1;
    padding: 8px 4px;
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--fg-muted);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .tabs button.active { color: var(--fg); border-bottom-color: var(--accent); }
  .content { flex: 1; overflow-y: auto; padding: 0.8rem; }
</style>
