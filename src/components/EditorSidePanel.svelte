<script lang="ts">
  /**
   * The inspector (VW4): one side panel, hidden by default, opened from the
   * small icons in the word processor's toolbar. Review opens it on its
   * review tab.
   */
  import { t } from "$lib/i18n";
  import { inspectorTab, INSPECTOR_TABS } from "$lib/wysiwyg/store";
  import OutlinePanel from "./OutlinePanel.svelte";
  import StylesPanel from "./StylesPanel.svelte";
  import ReviewPanel from "./ReviewPanel.svelte";
  import ChecksPanel from "./ChecksPanel.svelte";
  import ReferencesPanel from "./ReferencesPanel.svelte";
  import PageInfoPanel from "./PageInfoPanel.svelte";
</script>

{#if $inspectorTab}
  <aside class="side-panel" aria-label={t("inspector.title")}>
    <div class="tabs" role="tablist">
      {#each INSPECTOR_TABS as [id, icon, label]}
        <button role="tab" title={t(label)} aria-selected={$inspectorTab === id} class:active={$inspectorTab === id} on:click={() => ($inspectorTab = id)}>
          <span class="icon">{icon}</span><span class="text">{t(label)}</span>
        </button>
      {/each}
      <button class="close" title={t("inspector.close")} on:click={() => ($inspectorTab = null)}>✕</button>
    </div>
    <div class="content">
      {#if $inspectorTab === "outline"}
        <OutlinePanel />
      {:else if $inspectorTab === "styles"}
        <StylesPanel />
      {:else if $inspectorTab === "review"}
        <ReviewPanel />
      {:else if $inspectorTab === "checks"}
        <ChecksPanel />
      {:else if $inspectorTab === "references"}
        <ReferencesPanel />
      {:else}
        <PageInfoPanel />
      {/if}
    </div>
  </aside>
{/if}

<style>
  .side-panel {
    width: 290px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-panel);
    border-inline-start: 1px solid var(--border);
    color: var(--fg);
  }
  .tabs { display: flex; border-bottom: 1px solid var(--border); flex-shrink: 0; }
  .tabs button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    flex: 1;
    padding: 6px 2px;
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--fg-muted);
    font: inherit;
    font-size: 0.64rem;
    cursor: pointer;
  }
  .tabs .icon { font-size: 0.95rem; }
  .tabs button.active { color: var(--fg); border-bottom-color: var(--accent); }
  .tabs .close { flex: 0 0 26px; font-size: 0.8rem; justify-content: center; }
  .content { flex: 1; overflow-y: auto; padding: 0.8rem; }
</style>
