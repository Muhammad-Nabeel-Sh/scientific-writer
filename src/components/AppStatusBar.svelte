<script lang="ts">
  /**
   * The app's status bar (U1), as in Word: pages (once the paged view has
   * cut them), words, the document's language, the zoom (U5) and the views.
   */
  import { t } from "$lib/i18n";
  import { settledContent, activeNoteId } from "$lib/stores";
  import { computeStats } from "$lib/stats";
  import { parseFrontMatter, frontMatterLanguage } from "$lib/frontmatter";
  import { paged } from "$lib/publish/store";
  import { appMode, type AppMode } from "$lib/modes";
  import Icon from "./Icon.svelte";
  import { docZoom, setZoom, zoomBy, ZOOM_MIN, ZOOM_MAX } from "$lib/ui/view-settings";

  $: stats = $activeNoteId ? computeStats($settledContent) : null;
  $: lang = (() => {
    const fm = frontMatterLanguage(parseFrontMatter($settledContent).meta as Record<string, string>);
    if (fm) return fm;
    const ar = $settledContent.match(/[؀-ۿ]/g)?.length ?? 0;
    const lat = $settledContent.match(/[A-Za-z]/g)?.length ?? 0;
    return ar >= lat ? "ar" : "en";
  })();
  $: pageCount = $paged ? $paged.pages.length + $paged.front : null;

  const VIEWS: [AppMode, string, Parameters<typeof t>[0]][] = [
    ["write", "pen", "modes.write"],
    ["review", "comment", "modes.review"],
    ["publish", "publish", "modes.publish"],
    ["source", "markdown", "modes.source"],
  ];
  const view = (mode: AppMode) => window.dispatchEvent(new CustomEvent("sw-view", { detail: { mode } }));
</script>

<footer class="app-status" dir="rtl">
  {#if stats}
    {#if pageCount !== null}<span>{t("statusBar.pages", { count: pageCount })}</span>{/if}
    <span>{t("wp.words", { count: stats.words })}</span>
    <span>{lang === "ar" ? t("statusBar.arabic") : t("statusBar.english")}</span>
  {/if}
  <span class="grow"></span>
  <span class="views" role="group" aria-label={t("modes.label")}>
    {#each VIEWS as [mode, icon, label]}
      <button class:on={$appMode === mode} title={t(label)} aria-label={t(label)} on:click={() => view(mode)}><Icon name={icon} size={15} /></button>
    {/each}
  </span>
  <span class="zoom" role="group" aria-label={t("statusBar.zoom")}>
    <button title={t("ribbon.zoomOut")} aria-label={t("ribbon.zoomOut")} on:click={() => zoomBy(-0.1)}><Icon name="zoomOut" size={15} /></button>
    <input
      type="range"
      min={ZOOM_MIN}
      max={ZOOM_MAX}
      step="0.05"
      value={$docZoom}
      aria-label={t("statusBar.zoom")}
      on:input={(e) => setZoom(Number(e.currentTarget.value))}
    />
    <button title={t("ribbon.zoomIn")} aria-label={t("ribbon.zoomIn")} on:click={() => zoomBy(0.1)}><Icon name="zoomIn" size={15} /></button>
    <button class="pct" title={t("ribbon.zoomReset")} on:click={() => setZoom(1)}>{Math.round($docZoom * 100)}%</button>
  </span>
</footer>

<style>
  .app-status { display: flex; align-items: center; gap: 14px; height: 24px; padding: 0 10px; background: var(--bg-chrome, var(--field)); border-top: 1px solid var(--border-strong, var(--hairline)); color: var(--fg-muted); font-size: 0.74rem; flex-shrink: 0; font-family: var(--font-sans); }
  .grow { flex: 1; }
  .views, .zoom { display: inline-flex; align-items: center; gap: 2px; }
  button { display: inline-flex; align-items: center; border: none; background: none; color: inherit; cursor: pointer; font-size: 0.78rem; padding: 0 4px; border-radius: 4px; }
  button:hover { color: var(--fg); background: var(--hover-tint); }
  .views button.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  input[type="range"] { width: 90px; accent-color: var(--accent); }
  .pct { min-width: 40px; }
</style>
