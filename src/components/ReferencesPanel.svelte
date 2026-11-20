<script lang="ts">
  /** Inspector — references (VW4): the project's bibliography; a click cites one at the caret. */
  import { t } from "$lib/i18n";
  import { bibEntries } from "$lib/stores";
  import { wordProcessor } from "$lib/wysiwyg/store";
  import { citationChoices } from "$lib/wysiwyg/references";

  let query = "";
  $: list = citationChoices($bibEntries, query, 200);
</script>

<input class="search" placeholder={t("inspector.searchReferences")} bind:value={query} />
{#if $bibEntries.length === 0}
  <p class="empty">{t("wp.citationEmpty")}</p>
{:else}
  {#each list as c (c.id)}
    <button class="ref" title={t("inspector.cite")} on:mousedown|preventDefault={() => $wordProcessor?.insertMarkdown(c.markdown)}>
      <span class="label">{c.label}</span>
      <code>{c.hint}</code>
    </button>
  {/each}
{/if}

<style>
  .search { width: 100%; box-sizing: border-box; margin-bottom: 8px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.8rem; }
  .empty { font-size: 0.78rem; color: var(--fg-muted); }
  .ref { display: flex; flex-direction: column; gap: 2px; width: 100%; margin-bottom: 4px; padding: 6px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.8rem; text-align: start; cursor: pointer; }
  .ref:hover { border-color: var(--accent); }
  code { font-size: 0.7rem; color: var(--fg-muted); direction: ltr; text-align: end; }
</style>
