<script lang="ts">
  /**
   * The ribbon (U2, redesigned): the app's one toolbar, under the title bar.
   * Tabs as in Arabic Word — الرئيسية، إدراج، مراجع، مراجعة، عرض، نشر — and a
   * جدول tab while the caret is in a table. Commands come from the registry
   * (lib/commands), the same list the command palette searches; icons are the
   * monochrome line set, large, with their label under them.
   *
   * The نشر tab is the Publish view: choosing it shows the pages; choosing
   * another tab from there goes back to writing. Ctrl+F1 (or a double click
   * on a tab) collapses the ribbon to its tab row.
   */
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import Icon from "./Icon.svelte";
  import { appCommands, visibleTabs, ribbonGroups, commandLabel, type RibbonTab } from "$lib/commands/registry";
  import { wpInfo, wordProcessor, inspectorTab, INSPECTOR_TABS } from "$lib/wysiwyg/store";
  import { appMode, usesWordProcessor } from "$lib/modes";
  import { suggestMode } from "$lib/review/review-workspace";
  import { focusWriting } from "$lib/writer";
  import { docZoom } from "$lib/ui/view-settings";
  import { pagedMode } from "$lib/publish/store";
  import { bookMode } from "$lib/publish/book";
  import { noteContent } from "$lib/stores";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";

  const INSPECTOR_ICONS: Record<string, string> = { outline: "outline", styles: "styles", review: "comment", checks: "check", references: "library", page: "info" };

  let tab: RibbonTab = get(appMode) === "publish" ? "publish" : "home";
  let collapsed = false;
  try {
    collapsed = localStorage.getItem("sw_ribbon_collapsed") === "1";
  } catch {
    /* storage unavailable */
  }
  function setCollapsed(v: boolean) {
    collapsed = v;
    try {
      localStorage.setItem("sw_ribbon_collapsed", v ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }

  const view = (mode: string) => window.dispatchEvent(new CustomEvent("sw-view", { detail: { mode } }));

  // re-read the commands' state whenever what they show can change
  $: state = [$wpInfo, $inspectorTab, $appMode, $suggestMode, $focusWriting, $docZoom, $pagedMode, $bookMode];
  const tabsFor = (_s: unknown[]) => visibleTabs();
  const groupsFor = (_s: unknown[], id: RibbonTab) => ribbonGroups(id, appCommands());
  $: tabs = tabsFor(state);
  $: if (!tabs.some(([id]) => id === tab)) tab = "home";
  // the view changed elsewhere (shortcut, status bar): the tab follows
  let lastMode = $appMode;
  $: if ($appMode !== lastMode) {
    tab = $appMode === "publish" ? "publish" : tab === "publish" ? "home" : tab;
    lastMode = $appMode;
  }
  $: groups = groupsFor(state, tab);
  $: editing = usesWordProcessor($appMode);

  /* the Home tab's style boxes */
  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: paragraphStyles = resolveLayout($projectLayout, layoutKey).styles.filter((s) => s.kind === "paragraph");

  function pick(id: RibbonTab) {
    if (collapsed) setCollapsed(false);
    if (id === "publish" && $appMode !== "publish") view("publish");
    else if (id !== "publish" && $appMode === "publish") view("write");
    tab = id;
  }

  function onKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "F1") {
      e.preventDefault();
      setCollapsed(!collapsed);
    }
  }
</script>

<svelte:window on:keydown={onKeydown} />

<div class="ribbon glass" class:collapsed dir="rtl">
  <div class="ribbon-tabs" role="tablist" aria-label={t("ribbon.label")}>
    {#each tabs as [id, label]}
      <button
        role="tab"
        class="rtab"
        class:context={id === "table"}
        class:on={tab === id && !collapsed}
        aria-selected={tab === id}
        on:mousedown|preventDefault={() => pick(id)}
        on:dblclick={() => setCollapsed(!collapsed)}
      >{t(label)}</button>
    {/each}
    <span class="grow"></span>
    <!-- the inspector's panels (VW4) -->
    <span class="inspector" role="group" aria-label={t("inspector.title")}>
      {#each INSPECTOR_TABS as [id, , label]}
        <button class="mini" class:on={$inspectorTab === id} title={t(label)} aria-label={t(label)} on:click={() => ($inspectorTab = $inspectorTab === id ? null : id)}>
          <Icon name={INSPECTOR_ICONS[id] ?? "sidebar"} size={17} />
        </button>
      {/each}
    </span>
    <button class="mini" title={t(collapsed ? "ribbon.expand" : "ribbon.collapse")} aria-label={t(collapsed ? "ribbon.expand" : "ribbon.collapse")} on:mousedown|preventDefault={() => setCollapsed(!collapsed)}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d={collapsed ? "m6 9 6 6 6-6" : "m6 15 6-6 6 6"} />
      </svg>
    </button>
  </div>
  {#if !collapsed}
    <div class="ribbon-body" role="toolbar" aria-label={t(tabs.find(([id]) => id === tab)?.[1] ?? "ribbon.home")}>
      {#if tab === "home"}
        <div class="group" role="group" aria-label={t("ribbon.gStyles")}>
          <div class="styles">
            <select class="well" title={t("wp.heading", { level: "" })} disabled={!editing} value={String($wpInfo?.headingLevel ?? 0)} on:change={(e) => $wordProcessor?.setHeading(Number(e.currentTarget.value))}>
              <option value="0">{t("wp.body")}</option>
              {#each [1, 2, 3, 4] as l}<option value={String(l)}>{t("wp.heading", { level: l })}</option>{/each}
            </select>
            <select class="well" title={t("wp.paragraphStyle")} disabled={!editing} value={$wpInfo?.paragraphStyle ?? ""} on:change={(e) => $wordProcessor?.setParagraphStyle(e.currentTarget.value || null)}>
              <option value="">{t("wp.noStyle")}</option>
              {#each paragraphStyles as s}<option value={s.name}>{s.labelAr ?? s.name}</option>{/each}
            </select>
          </div>
          <div class="glabel">{t("ribbon.gStyles")}</div>
        </div>
      {/if}
      {#each groups as [group, cmds]}
        <div class="group" role="group" aria-label={t(group)}>
          <div class="cmds">
            {#each cmds as c (c.id)}
              <button
                class="cmd"
                class:on={c.active?.()}
                title={commandLabel(c) + (c.keys ? ` (${c.keys})` : "")}
                on:mousedown|preventDefault={() => c.run()}
              >
                <Icon name={c.icon} size={26} />
                <span class="lb">{commandLabel(c)}</span>
              </button>
            {/each}
          </div>
          <div class="glabel">{t(group)}</div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ribbon { margin: 0 8px; border-radius: 0 0 16px 16px; border-top: none; flex-shrink: 0; font-family: var(--font-sans); position: relative; z-index: 5; }
  .ribbon-tabs { display: flex; align-items: center; gap: 4px; padding: 6px 12px 4px; }
  .rtab { padding: 5px 14px; border: none; border-radius: 10px; background: none; color: var(--fg-muted); font: inherit; font-size: 0.88rem; cursor: pointer; transition: color 0.15s, box-shadow 0.15s; }
  .rtab:hover { color: var(--fg); background: var(--hover-tint); }
  .rtab.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); font-weight: 600; }
  .rtab.context { font-style: italic; }
  .grow { flex: 1; }
  .inspector { display: inline-flex; gap: 4px; padding-inline-end: 8px; margin-inline-end: 4px; border-inline-end: 1px solid var(--hairline); }
  .mini { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 9px; background: var(--btn-bg); color: var(--fg-muted); box-shadow: var(--raise-sm); cursor: pointer; }
  .mini:hover { color: var(--fg); background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .mini.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .ribbon-body { display: flex; flex-wrap: wrap; align-items: stretch; gap: 10px; padding: 6px 12px 10px; min-height: 84px; }
  .group { display: flex; flex-direction: column; justify-content: space-between; gap: 4px; padding: 6px 8px 4px; border-radius: 14px; background: var(--glass); box-shadow: inset 0 0 0 1px var(--glass-edge); }
  .cmds { display: flex; gap: 6px; flex-wrap: wrap; }
  .cmd { display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 66px; min-height: 58px; padding: 6px 4px; border: none; border-radius: 12px; background: transparent; color: var(--fg); box-shadow: none; cursor: pointer; font: inherit; transition: background 0.12s, box-shadow 0.12s; }
  .cmd:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .cmd:active { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .cmd.on .lb { color: var(--sel-fg); }
  .cmd.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .cmd:focus-visible, .rtab:focus-visible, .mini:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .lb { font-size: 0.7rem; color: var(--fg-muted); line-height: 1.2; text-align: center; max-width: 62px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .glabel { font-size: 0.66rem; color: var(--fg-muted); text-align: center; opacity: 0.75; }
  .styles { display: flex; flex-direction: column; gap: 6px; padding-top: 2px; }
  .well { height: 26px; min-width: 150px; padding: 0 8px; border: none; border-radius: 9px; background: var(--field); color: var(--fg); box-shadow: inset 0 0 0 1px var(--glass-edge); font: inherit; font-size: 0.82rem; }
  .well:disabled { opacity: 0.5; }
  @media (prefers-reduced-motion: reduce) { .cmd, .rtab { transition: none; } }
</style>
