<script lang="ts">
  import { openTabList, activeTabId, activeNoteId } from '$lib/stores';
  import { t } from '$lib/i18n';

  export let switchToTab: (id: string) => void;
  export let onCloseTab: (id: string) => void;

  $: tabs = $openTabList;
  $: active = $activeTabId;
  $: currentNoteId = $activeNoteId;

  function onMouseDown(e: MouseEvent, id: string) {
    if (e.button === 1) {
      e.preventDefault();
      onCloseTab(id);
    }
  }

  /* rename in place: a double click on a tab (the title bar holds the tabs, redesign) */
  let renaming: string | null = null;
  let draft = '';
  function startRename(id: string, name: string) {
    renaming = id;
    draft = name;
  }
  function finishRename(save: boolean) {
    const id = renaming;
    renaming = null;
    const next = draft.trim();
    const tab = tabs.find((x) => x.id === id);
    if (save && id && tab && next && next !== tab.name) window.dispatchEvent(new CustomEvent('sw-rename', { detail: { id, name: next } }));
  }
  function focusInput(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function onKeydown(e: KeyboardEvent, id: string) {
    if (renaming) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      onCloseTab(id);
    }
  }
</script>

<div class="tab-bar" dir="rtl">
  {#if tabs.length === 0}
    <span class="tab-empty">{t('splash.title')}</span>
  {:else}
    <div class="tab-list">
      {#each tabs as tab (tab.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <button
          class="tab"
          class:active={tab.id === active}
          on:click={() => switchToTab(tab.id)}
          on:mousedown={(e) => onMouseDown(e, tab.id)}
          on:keydown={(e) => onKeydown(e, tab.id)}
          role="tab"
          aria-selected={tab.id === active}
          title={t('titleBar.rename')}
          on:dblclick={() => startRename(tab.id, tab.name)}
        >
          {#if renaming === tab.id}
            <input class="tab-input" bind:value={draft} use:focusInput on:click|stopPropagation on:blur={() => finishRename(true)}
              on:keydown|stopPropagation={(e) => { if (e.key === 'Enter') finishRename(true); if (e.key === 'Escape') finishRename(false); }} dir="auto" aria-label={t('titleBar.rename')} />
          {:else}
            <span class="tab-name">{tab.name}</span>
          {/if}
          <span
            class="tab-indicator"
            class:dirty={tab.dirty}
            class:active-dot={tab.id === active && !tab.dirty}
          ></span>
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <span
            class="tab-close"
            on:click|stopPropagation={() => onCloseTab(tab.id)}
            on:keydown
            role="button"
            tabindex="-1"
            aria-label={t('tabs.close')}
          ><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .tab-bar { display: flex; align-items: center; min-width: 0; flex: 1; height: 100%; }
  .tab-empty { padding: 0 10px; font-size: 0.85rem; color: var(--fg-muted); }
  .tab-list { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 4px 4px; scrollbar-width: thin; scrollbar-color: var(--hairline) transparent; }
  .tab {
    display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0;
    max-width: 220px; height: 28px; padding: 0 10px 0 6px;
    border: none; border-radius: 10px; background: var(--btn-bg); color: var(--fg-muted);
    box-shadow: var(--raise-sm); cursor: pointer; font: inherit; font-size: 0.84rem;
  }
  .tab:hover { color: var(--fg); background: var(--hover-tint); }
  .tab.active { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); font-weight: 600; }
  .tab-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tab-input { width: 150px; height: 22px; padding: 0 6px; border: none; border-radius: 7px; background: var(--field); color: var(--fg); box-shadow: none; font: inherit; font-size: 0.84rem; outline: 1px solid var(--accent); }
  .tab-indicator { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; background: transparent; }
  .tab-indicator.dirty { background: var(--accent); }
  .tab-close { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 6px; opacity: 0.55; }
  .tab:hover .tab-close, .tab.active .tab-close { opacity: 1; }
  .tab-close:hover { background: var(--hairline); }
</style>
