<script lang="ts">
  /**
   * The title bar (U1): the file actions as icons, the open documents (renamed
   * in place), whether it is saved, the view switcher, the command palette and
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

  /*
   * The file actions, as small icons (the File menu is gone): home, new page,
   * new project, open a workspace, import, Word, PDF and the document's
   * properties. Other exports are on the ribbon's نشر tab and in the palette.
   */
  const actions: { icon: string; label: Parameters<typeof t>[0]; run: () => void }[] = [
    { icon: "home", label: "fileMenu.home", run: () => activeNoteId.set(null) },
    { icon: "plus", label: "fileMenu.newPage", run: () => emit("add-note") },
    { icon: "folderPlus", label: "fileMenu.newProject", run: () => emit("sw-new-project") },
    { icon: "folder", label: "fileMenu.openWorkspace", run: () => emit("sw-open-workspace") },
    { icon: "import", label: "fileMenu.import", run: () => emit("sw-import") },
    { icon: "fileText", label: "fileMenu.exportWord", run: () => emit("sw-export", "docx") },
    { icon: "printer", label: "fileMenu.exportPdf", run: () => emit("sw-export", "pdf") },
    { icon: "info", label: "fileMenu.properties", run: () => emit("sw-inspector", "page") },
  ];
</script>


<header class="titlebar glass" dir="rtl">
  <div class="actions" role="toolbar" aria-label={t("fileMenu.title")}>
    {#each actions as a (a.icon)}
      <button class="ico" title={t(a.label)} aria-label={t(a.label)} on:click={a.run}><Icon name={a.icon} size={17} /></button>
    {/each}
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
  .tb-btn:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .tb-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .actions { display: flex; align-items: center; gap: 2px; padding-inline-end: 8px; border-inline-end: 1px solid var(--hairline); }
  .ico { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 9px; background: transparent; color: var(--fg-muted); cursor: pointer; }
  .ico:hover { color: var(--fg); background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .ico:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .doc { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; height: 100%; }
  .state { font-size: 0.74rem; color: var(--fg-muted); white-space: nowrap; }
  .state.dirty { font-style: italic; }
  .views, .tools { display: flex; align-items: center; gap: 6px; }
</style>
