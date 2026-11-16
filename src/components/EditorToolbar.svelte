<script lang="ts">
  /** Formatting toolbar above the editor (X2). Acts through $editorApi. */
  import { editorApi, activeDialog, type EditorDialog } from "$lib/stores";
  import { getWorkspaceDir } from "$lib/fs";
  import { invoke } from "@tauri-apps/api/core";
  import { insertFootnote, insertHeading as headingCmd, insertLink, openTable } from "$lib/editor/commands";
  import { t } from "$lib/i18n";

  $: api = $editorApi;

  let fileInput: HTMLInputElement;
  let showHeadingMenu = false;
  let headingBtnRef: HTMLButtonElement;
  let headingDropdownStyle = "";

  function open(id: Exclude<EditorDialog["id"], "table-editor">) {
    activeDialog.set({ id });
  }

  function toggleHeadingMenu() {
    showHeadingMenu = !showHeadingMenu;
    if (showHeadingMenu && headingBtnRef) {
      const r = headingBtnRef.getBoundingClientRect();
      headingDropdownStyle = `position:fixed;top:${r.bottom + 4}px;left:${r.left}px;`;
    }
  }

  function insertHeading(level: number) {
    if (api) headingCmd(api, level);
    showHeadingMenu = false;
  }

  function insertImage() {
    fileInput?.click();
  }

  async function onImageSelected() {
    const file = fileInput?.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop() || "png";
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const ts = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
    const fileName = `image_${ts}.${ext}`;
    const data = Array.from(new Uint8Array(await file.arrayBuffer()));
    const workspace = await getWorkspaceDir();
    const relPath = await invoke("copy_file_to_assets", { workspace, fileName, data });
    api?.insertAtCursor(`\n![${file.name}](${relPath})\n`);
    fileInput.value = "";
  }
</script>

  <div class="toolbar">
    <button class="tb" title={t('toolbar.undo')} on:click={() => api?.undo()}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <polyline points="1 4 1 10 7 10" />
        <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
      </svg>
    </button>
    <button class="tb" title={t('toolbar.redo')} on:click={() => api?.redo()}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <polyline points="23 4 23 10 17 10" />
        <path d="M20.49 15a9 9 0 11-2.12-9.36L23 10" />
      </svg>
    </button>

    <div class="sep"></div>

    <button class="tb" title={t('toolbar.bold')} on:click={() => api?.wrapSelection("**", "نص")}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><path d="M6 4h7a4 4 0 014 4 4 4 0 01-4 4H6z" /><path
          d="M6 12h8a4 4 0 014 4 4 4 0 01-4 4H6z"
        /><line x1="6" y1="4" x2="6" y2="20" /></svg
      >
    </button>
    <button class="tb" title={t('toolbar.italic')} on:click={() => api?.wrapSelection("*", "نص")}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><line x1="17" y1="4" x2="9" y2="20" /><line
          x1="19"
          y1="4"
          x2="7"
          y2="4"
        /><line x1="17" y1="20" x2="5" y2="20" /></svg
      >
    </button>
    <!-- <button class="tb" title="شطب" on:click={() => api?.wrapSelection("~~", "نص")}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><path
          d="M17.5 7.5A3.5 3.5 0 0011 5h-1a3.5 3.5 0 000 7h4a3.5 3.5 0 010 7h-1a3.5 3.5 0 01-5-2.5"
        /><line x1="5" y1="12" x2="19" y2="12" /></svg
      >
    </button>
    <button class="tb" title="كود" on:click={() => api?.wrapSelection("`", "كود")}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><polyline points="16 18 22 12 16 6" /><polyline
          points="8 6 2 12 8 18"
        /></svg
      >
    </button> -->

    <div class="sep"></div>

    <div class="hover-group">
      <button
        class="tb"
        title={t('toolbar.heading')}
        bind:this={headingBtnRef}
        on:click={toggleHeadingMenu}
        style="padding:3px 8px"
      >
        H1
      </button>
      {#if showHeadingMenu}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <div
          class="dropdown fixed"
          style={headingDropdownStyle}
          on:click={() => (showHeadingMenu = false)}
        >
          {#each [1, 2, 3, 4, 5, 6] as level}
            <button on:click={() => insertHeading(level)}>H{level}</button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="sep"></div>

    <button
      class="tb"
      title={t('toolbar.orderedList')}
      on:click={() => api?.insertAtLineStart("1. ")}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><line x1="10" y1="6" x2="21" y2="6" /><line
          x1="10"
          y1="12"
          x2="21"
          y2="12"
        /><line x1="10" y1="18" x2="21" y2="18" /><path d="M4 6h1v4" /><path
          d="M4 10h2"
        /><circle cx="4" cy="16" r="1" /><circle cx="4" cy="18" r="1" /><line
          x1="4"
          y1="17"
          x2="4"
          y2="19"
        /></svg
      >
    </button>
    <button
      class="tb"
      title={t('toolbar.unorderedList')}
      on:click={() => api?.insertAtLineStart("- ")}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><line x1="10" y1="6" x2="21" y2="6" /><line
          x1="10"
          y1="12"
          x2="21"
          y2="12"
        /><line x1="10" y1="18" x2="21" y2="18" /><circle
          cx="4"
          cy="6"
          r="1.5"
        /><circle cx="4" cy="12" r="1.5" /><circle
          cx="4"
          cy="18"
          r="1.5"
        /></svg
      >
    </button>

    <div class="sep"></div>

    <button
      class="tb"
      title={t('toolbar.link')}
      on:click={() => api && insertLink(api)}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><path
          d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"
        /><path
          d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"
        /></svg
      >
    </button>
    <button
      class="tb"
      title={t('toolbar.wikiLink')}
      on:click={() => open('wikilink')}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
        <polyline points="12 8 12 12 16 12" />
      </svg>
    </button>
    <button class="tb" title={t('toolbar.image')} on:click={insertImage}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><rect x="3" y="3" width="18" height="18" rx="2" /><circle
          cx="8.5"
          cy="8.5"
          r="1.5"
        /><path d="M21 15l-5-5L5 21" /></svg
      >
    </button>
    <input
      type="file"
      accept="image/*"
      bind:this={fileInput}
      on:change={onImageSelected}
    />
    <button class="tb" title={t('toolbar.footnote')} on:click={() => api && insertFootnote(api)}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><rect x="3" y="3" width="18" height="18" rx="2" /><line
          x1="9"
          y1="8"
          x2="15"
          y2="8"
        /><line x1="9" y1="12" x2="15" y2="12" /><line
          x1="12"
          y1="8"
          x2="12"
          y2="16"
        /></svg
      >
    </button>
    <button class="tb" title={t('toolbar.table')} on:click={() => api && openTable(api)}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><rect x="3" y="3" width="18" height="18" rx="2" /><line
          x1="3"
          y1="9"
          x2="21"
          y2="9"
        /><line x1="3" y1="15" x2="21" y2="15" /><line
          x1="9"
          y1="3"
          x2="9"
          y2="21"
        /><line x1="15" y1="3" x2="15" y2="21" /></svg
      >
    </button>
    <button
      class="tb"
      title={t('toolbar.horizontalRule')}
      on:click={() => api?.insertAtCursor("\n---\n")}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12" /></svg
      >
    </button>
    <button class="tb" title={t('toolbar.quote')} on:click={() => api?.insertAtLineStart("> ")}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><path d="M3 8h6" /><path d="M3 12h6" /><path d="M3 16h4" /><path
          d="M15 8h6"
        /><path d="M15 12h6" /><path d="M17 16h4" /></svg
      >
    </button>
    <button
      class="tb"
      title={t('toolbar.diacritics')}
      on:click={() => open('diacritic')}
    >
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="3" y="3" width="8" height="8" rx="1.5" />
        <rect x="13" y="3" width="8" height="8" rx="1.5" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" />
        <circle cx="7" cy="7" r="1.5" />
        <circle cx="17" cy="7" r="1.5" />
        <circle cx="7" cy="17" r="1.5" />
        <circle cx="17" cy="17" r="1.5" />
      </svg>
    </button>
    <button class="tb" title={t('toolbar.tafqit')} on:click={() => open('tafqit')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <line x1="4" y1="9" x2="20" y2="9" />
        <line x1="4" y1="15" x2="20" y2="15" />
        <line x1="10" y1="3" x2="8" y2="21" />
        <line x1="16" y1="3" x2="14" y2="21" />
      </svg>
    </button>
    <button class="tb" title={t('toolbar.date')} on:click={() => open('date')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <line x1="3" y1="10" x2="21" y2="10" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="16" y1="2" x2="16" y2="6" />
      </svg>
    </button>
    <span class="sep"></span>
    <button
      class="tb"
      title={t('toolbar.typography')}
      on:click={() => open('typography')}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 7V4h16v3" /><path d="M9 20h6" /><path d="M12 4v16" />
      </svg>
    </button>
    <span class="sep"></span>
    <button
      class="tb"
      title={t('toolbar.spellcheck')}
      on:click={() => open('spellcheck')}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
      </svg>
    </button>
  </div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px 0;
    border-bottom: 1px solid var(--border);
    margin-bottom: 6px;
    flex-shrink: 0;
    overflow-x: auto;
    overflow-y: visible;
  }
  .toolbar::-webkit-scrollbar {
    height: 3px;
  }
  .tb {
    background: none;
    border: none;
    color: var(--fg-muted);
    cursor: pointer;
    padding: 3px 5px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background 0.15s,
      color 0.15s;
    flex-shrink: 0;
  }
  .tb:hover {
    background: var(--bg-hover);
    color: var(--fg);
  }
  .tb svg {
    width: 18px;
    height: 18px;
  }

  .sep {
    width: 1px;
    height: 20px;
    background: var(--border);
    margin: 0 4px;
    flex-shrink: 0;
  }
  .hover-group {
    position: relative;
  }
  .dropdown {
    z-index: 20;
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    min-width: 56px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  }
  .dropdown button {
    background: none;
    border: none;
    color: var(--fg);
    padding: 5px 12px;
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: 0.85rem;
    text-align: center;
  }
  .dropdown button:hover {
    background: var(--bg-hover);
  }
  input[type="file"] {
    display: none;
  }
</style>
