<script lang="ts">
  /**
   * The title bar (U1): the File menu (U4), the document's name (renamed in
   * place), whether it is saved, the view switcher, the command palette and
   * the theme. Actions go out as window events the owners listen to.
   */
  import { t } from "$lib/i18n";
  import { activeNoteId, openTabs } from "$lib/stores";
  import { REFERENCES_ID } from "$lib/note-saver";
  import ModeSwitcher from "./ModeSwitcher.svelte";
  import Tabs from "./Tabs.svelte";
  import Icon from "./Icon.svelte";

  /** The open documents (redesign: their tabs are in the title bar). */
  export let switchToTab: (id: string) => void;
  export let onCloseTab: (id: string) => void;
  import { theme, toggleTheme, effectiveTheme } from "$lib/ui/view-settings";

  const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

  $: dirty = $activeNoteId ? !!$openTabs.get($activeNoteId)?.dirty : false;

  /* ── the File menu (U4) ── */
  let fileOpen = false;
  type Item = { label: Parameters<typeof t>[0]; keys?: string; run: () => void } | "sep";
  const items: Item[] = [
    { label: "fileMenu.home", run: () => activeNoteId.set(null) },
    "sep",
    { label: "fileMenu.newPage", keys: "Ctrl+N", run: () => emit("add-note") },
    { label: "fileMenu.newProject", run: () => emit("sw-new-project") },
    { label: "fileMenu.openWorkspace", run: () => emit("sw-open-workspace") },
    { label: "fileMenu.import", run: () => emit("sw-import") },
    "sep",
    { label: "fileMenu.exportWord", run: () => emit("sw-export", "docx") },
    { label: "fileMenu.exportPdf", run: () => emit("sw-export", "pdf") },
    { label: "fileMenu.exportLatex", run: () => emit("sw-export", "latex") },
    { label: "fileMenu.exportTypst", run: () => emit("sw-export", "typst") },
    { label: "fileMenu.exportMarkdown", run: () => emit("sw-export", "markdown") },
    "sep",
    { label: "fileMenu.properties", run: () => emit("sw-inspector", "page") },
    { label: "fileMenu.convert", run: () => emit("open-migration") },
    { label: "fileMenu.about", run: () => emit("sw-about") },
  ];
  function run(item: Exclude<Item, "sep">) {
    fileOpen = false;
    item.run();
  }
  function menuKeys(e: KeyboardEvent) {
    if (e.key === "Escape") fileOpen = false;
  }
</script>

<svelte:window on:click={() => (fileOpen = false)} on:keydown={menuKeys} />

<header class="titlebar glass" dir="rtl">
  <div class="file">
    <button class="tb-btn menu" aria-haspopup="menu" aria-expanded={fileOpen} title={t("fileMenu.title")} on:click|stopPropagation={() => (fileOpen = !fileOpen)}><Icon name="menu" size={18} /><span>{t("fileMenu.title")}</span></button>
    {#if fileOpen}
      <div class="file-menu glass-pop" role="menu" tabindex="-1" on:click|stopPropagation on:keydown={menuKeys}>
        {#each items as item}
          {#if item === "sep"}<hr />{:else}
            <button role="menuitem" on:click={() => run(item)}><span>{t(item.label)}</span>{#if item.keys}<kbd>{item.keys}</kbd>{/if}</button>
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  <div class="doc">
    <Tabs {switchToTab} {onCloseTab} />
    {#if $activeNoteId && $activeNoteId !== REFERENCES_ID}<span class="state" class:dirty>{dirty ? t("titleBar.saving") : t("titleBar.saved")}</span>{/if}
  </div>

  <div class="views"><ModeSwitcher /></div>

  <div class="tools">
    <button class="tb-btn" title={t("palette.open")} on:click={() => emit("sw-palette")}><Icon name="command" size={17} /><span>{t("palette.short")}</span></button>
    <button class="tb-btn" title={t("ribbon.theme")} aria-label={t("ribbon.theme")} on:click={toggleTheme}><Icon name={effectiveTheme($theme) === "dark" ? "moon" : "sun"} size={17} /></button>
  </div>
</header>

<style>
  .titlebar { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 10px; margin: 8px 8px 0; border-radius: 16px 16px 0 0; color: var(--fg); flex-shrink: 0; font-family: var(--font-sans); position: relative; z-index: 6; }
  .tb-btn { height: 32px; display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; border: none; border-radius: 11px; background: var(--btn-bg); color: inherit; box-shadow: var(--raise-sm); cursor: pointer; font: inherit; font-size: 0.85rem; }
  .tb-btn:hover { box-shadow: var(--raise); }
  .tb-btn[aria-expanded="true"] { box-shadow: var(--press); }
  .tb-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .menu { font-weight: 600; }
  .file { position: relative; }
  .file-menu { position: absolute; top: 40px; inset-inline-start: 0; z-index: 2000; min-width: 250px; padding: 6px; border-radius: 14px; }
  .file-menu button { display: flex; justify-content: space-between; gap: 16px; width: 100%; padding: 7px 10px; border: none; border-radius: 9px; background: none; color: inherit; text-align: start; cursor: pointer; font: inherit; font-size: 0.86rem; }
  .file-menu button:hover, .file-menu button:focus-visible { background: var(--hairline); }
  .file-menu kbd { color: var(--fg-muted); font-size: 0.75rem; font-family: inherit; direction: ltr; }
  .file-menu hr { border: none; border-top: 1px solid var(--hairline); margin: 4px 0; }
  .doc { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; height: 100%; }
  .state { font-size: 0.74rem; color: var(--fg-muted); white-space: nowrap; }
  .state.dirty { font-style: italic; }
  .views, .tools { display: flex; align-items: center; gap: 6px; }
</style>
