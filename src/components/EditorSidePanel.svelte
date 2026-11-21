<script lang="ts">
  /**
   * The inspector (VW4), as a floating window (redesign): outline, styles,
   * review, checks, references and page information, opened from the
   * ribbon's small icons. It floats over the page; you keep writing.
   * Review opens it on its review tab.
   */
  import { t } from "$lib/i18n";
  import { inspectorTab, INSPECTOR_TABS } from "$lib/wysiwyg/store";
  import FloatingPanel from "./FloatingPanel.svelte";
  import Icon from "./Icon.svelte";
  import OutlinePanel from "./OutlinePanel.svelte";
  import StylesPanel from "./StylesPanel.svelte";
  import ReviewPanel from "./ReviewPanel.svelte";
  import ChecksPanel from "./ChecksPanel.svelte";
  import ReferencesPanel from "./ReferencesPanel.svelte";
  import PageInfoPanel from "./PageInfoPanel.svelte";

  const ICONS: Record<string, string> = { outline: "outline", styles: "styles", review: "comment", checks: "check", references: "library", page: "info" };
  $: label = INSPECTOR_TABS.find(([id]) => id === $inspectorTab)?.[2];
</script>

{#if $inspectorTab}
  <FloatingPanel key="inspector" title={label ? t(label) : t("inspector.title")} width={330} offset={0} on:close={() => ($inspectorTab = null)}>
    <div class="tabs" role="tablist" aria-label={t("inspector.title")}>
      {#each INSPECTOR_TABS as [id, , tabLabel]}
        <button role="tab" title={t(tabLabel)} aria-label={t(tabLabel)} aria-selected={$inspectorTab === id} class:active={$inspectorTab === id} on:click={() => ($inspectorTab = id)}>
          <Icon name={ICONS[id] ?? "sidebar"} size={17} />
        </button>
      {/each}
    </div>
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
  </FloatingPanel>
{/if}

<style>
  .tabs { display: flex; gap: 4px; margin-bottom: 10px; }
  .tabs button { flex: 1; height: 32px; padding: 0 !important; display: inline-flex; align-items: center; justify-content: center; }
</style>
