<script lang="ts">
  /**
   * The ribbon (U2, redesigned): the app's one toolbar, under the title bar.
   * Tabs as in Arabic Word — الرئيسية، إدراج، مراجع، مراجعة، عرض، نشر — and a
   * جدول tab while the caret is in a table. Commands come from the registry
   * (lib/commands), the same list the command palette searches; icons are the
   * monochrome line set. Most tabs draw large buttons with their label under
   * them; the Home tab (COMPACT_TABS) draws Word's small buttons, two rows per
   * group, with style boxes and dropdowns.
   *
   * One row, always: when the window is too narrow the ribbon shrinks the way
   * Word's does — first the large buttons lose their labels, then the last
   * groups fold, one by one, into a "…" menu at the row's end. Nothing wraps
   * and nothing scrolls, so every command stays one click (or two) away.
   *
   * The نشر tab is the Publish view: choosing it shows the pages; choosing
   * another tab from there goes back to writing. Ctrl+F1 (or a double click
   * on a tab) collapses the ribbon to its tab row.
   */
  import { onDestroy, onMount, tick } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import Icon from "./Icon.svelte";
  import { appCommands, visibleTabs, ribbonGroups, commandLabel, menuChoices, COMPACT_TABS, type AppCommand, type RibbonGalleryItem, type RibbonTab } from "$lib/commands/registry";
  import { wpInfo, inspectorTab, INSPECTOR_TABS } from "$lib/wysiwyg/store";
  import { appMode, usesWordProcessor } from "$lib/modes";
  import { suggestMode } from "$lib/review/review-workspace";
  import { focusWriting } from "$lib/writer";
  import { docZoom } from "$lib/ui/view-settings";
  import { pagedMode } from "$lib/publish/store";
  import { bookMode } from "$lib/publish/book";
  import { noteContent, activeDialog } from "$lib/stores";
  import { projectLayout } from "$lib/layout-workspace";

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
  // ($activeDialog: a gallery choice opens a dialog and changes what the gallery marks)
  $: state = [$wpInfo, $inspectorTab, $appMode, $suggestMode, $focusWriting, $docZoom, $pagedMode, $bookMode, $noteContent, $projectLayout, $activeDialog];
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
  $: compact = COMPACT_TABS.includes(tab);
  const small = (cmds: AppCommand[]) => cmds.filter((c) => !c.large && !c.gallery);

  /* ── galleries (Office-style): a strip of previews, paged, and an "all" popup ── */
  let galleryStart: Record<string, number> = {};
  function galleryPage(c: AppCommand, _s: unknown[], _start: Record<string, number>): RibbonGalleryItem[] {
    const items = c.gallery?.items() ?? [];
    const n = c.gallery?.visible ?? 4;
    const start = Math.min(galleryStart[c.id] ?? 0, Math.max(0, items.length - n));
    return items.slice(start, start + n);
  }
  function pageGallery(c: AppCommand, dir: 1 | -1) {
    const items = c.gallery?.items() ?? [];
    const n = c.gallery?.visible ?? 4;
    const next = Math.min(Math.max(0, (galleryStart[c.id] ?? 0) + dir * n), Math.max(0, items.length - n));
    galleryStart = { ...galleryStart, [c.id]: next };
  }
  const atStart = (c: AppCommand, start: Record<string, number>) => (start[c.id] ?? 0) <= 0;
  const atEnd = (c: AppCommand, start: Record<string, number>) => (start[c.id] ?? 0) + (c.gallery?.visible ?? 4) >= (c.gallery?.items().length ?? 0);
  function chooseFromGallery(c: AppCommand, id: string) {
    closePop();
    c.gallery?.choose(id);
  }
  const rows = (cmds: AppCommand[]) => [small(cmds).filter((c) => (c.row ?? 1) === 1), small(cmds).filter((c) => c.row === 2)];
  /** Greyed out: the command says it cannot act now (e.g. no calligraphy panel at the caret). */
  const off = (c: AppCommand, _s: unknown[]) => !!c.enabled && !c.enabled();
  const tip = (c: AppCommand) => commandLabel(c) + (c.keys ? ` (${c.keys})` : "");

  /* ── fitting on one row ── */
  let body: HTMLDivElement | undefined;
  /**
   * 0 = everything at full size; each step then takes the labels off one more
   * group (large tabs; last group first), and after that folds one more group
   * into "…" (last first).
   */
  let level = 0;
  $: shrinkSteps = compact ? 0 : groups.length;
  $: unlabelled = Math.min(level, shrinkSteps);
  $: folded = Math.min(groups.length, Math.max(0, level - shrinkSteps));
  $: shown = groups.slice(0, groups.length - folded);
  $: hidden = groups.slice(groups.length - folded);

  let fitting = false;
  let refit = false;
  async function fit() {
    if (fitting) {
      refit = true;
      return;
    }
    fitting = true;
    try {
      do {
        refit = false;
        level = 0;
        await tick();
        while (body && body.scrollWidth > body.clientWidth + 1 && level < shrinkSteps + groups.length) {
          level += 1;
          await tick();
        }
      } while (refit);
    } finally {
      fitting = false;
    }
  }
  // a new tab, a new set of groups, the ribbon opened again: fit afresh. Out of
  // this flush: `level` set inside a $: statement would not re-run the ones above it.
  $: fitKey = `${tab}|${collapsed}|${groups.map(([g, c]) => g + c.length).join(",")}`;
  $: if (fitKey && body) queueMicrotask(() => void fit());

  let ro: ResizeObserver | undefined;
  let lastWidth = 0;
  onMount(() => {
    if (typeof ResizeObserver === "undefined") return;
    ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w === lastWidth) return;
      lastWidth = w;
      closePop();
      void fit();
    });
  });
  $: if (ro && body) {
    ro.disconnect();
    ro.observe(body);
  }
  onDestroy(() => ro?.disconnect());

  /* ── popups: a dropdown's choices, the "…" menu ── */
  let pop: { kind: "menu"; cmd: AppCommand } | { kind: "gallery"; cmd: AppCommand } | { kind: "more" } | null = null;
  let popStyle = "";
  let popEl: HTMLDivElement | undefined;
  function openPop(next: NonNullable<typeof pop>, anchor: HTMLElement) {
    // the same popup again closes it
    const same = !!pop && pop.kind === next.kind && (pop.kind === "more" || ("cmd" in pop && "cmd" in next && pop.cmd.id === next.cmd.id));
    if (same) return closePop();
    const r = anchor.getBoundingClientRect();
    // open towards the window's middle, so it never runs off an edge
    const side = r.left + r.width / 2 < window.innerWidth / 2 ? `left: ${Math.round(Math.max(8, r.left))}px` : `right: ${Math.round(Math.max(8, window.innerWidth - r.right))}px`;
    popStyle = `top: ${Math.round(r.bottom + 4)}px; ${side}; max-height: ${Math.max(160, window.innerHeight - r.bottom - 16)}px;`;
    pop = next;
    void tick().then(() => popEl?.querySelector<HTMLElement>("button, select")?.focus());
  }
  function closePop() {
    pop = null;
  }
  $: if (tab || collapsed) closePop();
  function runFromPop(c: AppCommand) {
    closePop();
    c.run();
  }
  function onWindowDown(e: MouseEvent) {
    if (!pop) return;
    const el = e.target as Element | null;
    if (popEl?.contains(el) || el?.closest?.("[data-pop-anchor]")) return;
    closePop();
  }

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
    } else if (e.key === "Escape" && pop) {
      e.preventDefault();
      closePop();
    }
  }
</script>

<svelte:window on:keydown={onKeydown} on:mousedown={onWindowDown} on:blur={closePop} />

<div class="ribbon glass" class:collapsed dir="rtl">
  <div class="ribbon-tabs" role="tablist" aria-label={t("ribbon.label")}>
    <span class="tab-list">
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
    </span>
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
      <Icon name={collapsed ? "chevronDown" : "chevronUp"} size={16} />
    </button>
  </div>
  {#if !collapsed}
    <div
      class="ribbon-body"
      class:compact
      bind:this={body}
      role="toolbar"
      aria-label={t(tabs.find(([id]) => id === tab)?.[1] ?? "ribbon.home")}
    >
      {#each shown as [group, cmds], gi (group)}
        {@const bare = !compact && gi >= groups.length - unlabelled}
        <div class="group" class:icon-only={bare} role="group" aria-label={t(group)}>
          {#if compact}
            <div class="cbody">
            {#each cmds.filter((c) => c.large) as c (c.id)}
              {#if c.menu}
                <!-- a large dropdown: its choices open under it -->
                <button
                  class="cmd big"
                  class:on={c.active?.()}
                  disabled={off(c, state)}
                  title={tip(c)}
                  aria-label={commandLabel(c)}
                  aria-haspopup="menu"
                  aria-expanded={pop?.kind === "menu" && pop.cmd.id === c.id}
                  data-pop-anchor
                  on:mousedown|preventDefault={(e) => openPop({ kind: "menu", cmd: c }, e.currentTarget)}
                >
                  <Icon name={c.icon} size={24} />
                  <span class="lb">{commandLabel(c)} <Icon name="chevronDown" size={9} /></span>
                </button>
              {:else}
                <button class="cmd big" class:on={c.active?.()} disabled={off(c, state)} title={tip(c)} aria-label={commandLabel(c)} on:mousedown|preventDefault={() => c.run()}>
                  <Icon name={c.icon} size={24} />
                  <span class="lb">{commandLabel(c)}</span>
                </button>
              {/if}
            {/each}
            {#each cmds.filter((c) => c.gallery) as c (c.id)}
              <div class="gallery" role="group" aria-label={commandLabel(c)}>
                <div class="g-items" role="listbox" aria-label={commandLabel(c)}>
                  {#each galleryPage(c, state, galleryStart) as it (it.id)}
                    <button
                      class="g-item"
                      class:on={c.gallery?.value() === it.id}
                      role="option"
                      aria-selected={c.gallery?.value() === it.id}
                      title={it.hint ? `${it.label} — ${it.hint}` : it.label}
                      on:mousedown|preventDefault={() => chooseFromGallery(c, it.id)}
                    >
                      {#if it.d}<svg viewBox={it.viewBox} aria-hidden="true"><path d={it.d} /></svg>{/if}
                      <span>{it.label}</span>
                    </button>
                  {/each}
                </div>
                <div class="g-nav">
                  <button class="g-btn" title={t("ribbon.galleryPrev")} aria-label={t("ribbon.galleryPrev")} disabled={atStart(c, galleryStart)} on:mousedown|preventDefault={() => pageGallery(c, -1)}><Icon name="chevronUp" size={12} /></button>
                  <button class="g-btn" title={t("ribbon.galleryNext")} aria-label={t("ribbon.galleryNext")} disabled={atEnd(c, galleryStart)} on:mousedown|preventDefault={() => pageGallery(c, 1)}><Icon name="chevronDown" size={12} /></button>
                  <button
                    class="g-btn"
                    title={t("ribbon.galleryMore")}
                    aria-label={t("ribbon.galleryMore")}
                    aria-haspopup="listbox"
                    aria-expanded={pop?.kind === "gallery" && pop.cmd.id === c.id}
                    data-pop-anchor
                    on:mousedown|preventDefault={(e) => openPop({ kind: "gallery", cmd: c }, e.currentTarget)}
                  ><Icon name="more" size={12} /></button>
                </div>
              </div>
            {/each}
            {#if small(cmds).length}
            <div class="rows">
              {#each rows(cmds) as row}
                <div class="row">
                  {#each row as c (c.id)}
                    {#if c.select}
                      <select
                        class="well"
                        style="width: {c.select.width}px"
                        title={tip(c)}
                        aria-label={commandLabel(c)}
                        disabled={!editing || off(c, state)}
                        value={c.select.value()}
                        on:change={(e) => c.select?.choose(e.currentTarget.value)}
                      >
                        {#each c.select.options() as [v, l]}<option value={v}>{l}</option>{/each}
                      </select>
                    {:else if c.menu}
                      <button
                        class="sm drop"
                        class:on={c.active?.()}
                        disabled={off(c, state)}
                        title={tip(c)}
                        aria-label={commandLabel(c)}
                        aria-haspopup="menu"
                        aria-expanded={pop?.kind === "menu" && pop.cmd.id === c.id}
                        data-pop-anchor
                        on:mousedown|preventDefault={(e) => openPop({ kind: "menu", cmd: c }, e.currentTarget)}
                      >
                        <Icon name={c.icon} size={16} /><Icon name="chevronDown" size={10} />
                      </button>
                    {:else}
                      <button class="sm" class:on={c.active?.()} disabled={off(c, state)} title={tip(c)} aria-label={commandLabel(c)} aria-pressed={c.active ? !!c.active() : undefined} on:mousedown|preventDefault={() => c.run()}>
                        <Icon name={c.icon} size={16} />
                      </button>
                    {/if}
                  {/each}
                </div>
              {/each}
            </div>
            {/if}
            </div>
          {:else}
            <div class="cmds">
              {#each cmds as c (c.id)}
                <button class="cmd" class:on={c.active?.()} disabled={off(c, state)} title={tip(c)} aria-label={commandLabel(c)} on:mousedown|preventDefault={() => c.run()}>
                  <Icon name={c.icon} size={bare ? 20 : 24} />
                  {#if !bare}<span class="lb">{commandLabel(c)}</span>{/if}
                </button>
              {/each}
            </div>
          {/if}
          <div class="glabel">{t(group)}</div>
        </div>
      {/each}
      {#if hidden.length}
        <button
          class="more"
          title={t("ribbon.moreGroups")}
          aria-label={t("ribbon.moreGroups")}
          aria-haspopup="menu"
          aria-expanded={pop?.kind === "more"}
          data-pop-anchor
          on:mousedown|preventDefault={(e) => openPop({ kind: "more" }, e.currentTarget)}
        >
          <Icon name="more" size={18} />
          <span class="glabel">{t("ribbon.more")}</span>
        </button>
      {/if}
    </div>
  {/if}
</div>

{#if pop}
  <div class="rb-pop glass-pop" role="menu" style={popStyle} bind:this={popEl} dir="rtl">
    {#if pop.kind === "gallery"}
      <div class="g-grid" role="listbox" aria-label={commandLabel(pop.cmd)}>
        {#each pop.cmd.gallery?.items() ?? [] as it (it.id)}
          <button
            class="g-item"
            class:on={pop.cmd.gallery?.value() === it.id}
            role="option"
            aria-selected={pop.cmd.gallery?.value() === it.id}
            title={it.hint ?? it.label}
            on:mousedown|preventDefault={() => pop?.kind === "gallery" && chooseFromGallery(pop.cmd, it.id)}
          >
            {#if it.d}<svg viewBox={it.viewBox} aria-hidden="true"><path d={it.d} /></svg>{/if}
            <span>{it.label}</span>
          </button>
        {/each}
      </div>
    {:else if pop.kind === "menu"}
      {#each menuChoices(pop.cmd) as c (c.id)}
        <button class="rb-item" role="menuitemradio" aria-checked={!!c.active?.()} class:on={c.active?.()} disabled={off(c, state)} on:mousedown|preventDefault={() => runFromPop(c)}>
          {#if c.swatch?.()}<span class="swatch" style="background: {c.swatch()}"></span>{:else}<Icon name={c.icon} size={16} />{/if}<span>{commandLabel(c)}</span>
        </button>
      {/each}
    {:else}
      {#each hidden as [group, cmds] (group)}
        <div class="rb-head">{t(group)}</div>
        {#each cmds as c (c.id)}
          {#if c.select}
            <label class="rb-select">
              <Icon name={c.icon} size={16} />
              <select class="well" aria-label={commandLabel(c)} disabled={!editing || off(c, state)} value={c.select.value()} on:change={(e) => c.select?.choose(e.currentTarget.value)}>
                {#each c.select.options() as [v, l]}<option value={v}>{l}</option>{/each}
              </select>
            </label>
          {:else if c.gallery}
            {#each c.gallery.items() as it (it.id)}
              <button class="rb-item" role="menuitem" class:on={c.gallery.value() === it.id} on:mousedown|preventDefault={() => chooseFromGallery(c, it.id)}>
                {#if it.d}<svg class="rb-thumb" viewBox={it.viewBox} aria-hidden="true"><path d={it.d} /></svg>{/if}<span>{it.label}</span>
              </button>
            {/each}
          {:else if c.menu}
            {#each menuChoices(c) as m (m.id)}
              <button class="rb-item" role="menuitem" class:on={m.active?.()} disabled={off(m, state)} on:mousedown|preventDefault={() => runFromPop(m)}>
                {#if m.swatch?.()}<span class="swatch" style="background: {m.swatch()}"></span>{:else}<Icon name={m.icon} size={16} />{/if}<span>{commandLabel(m)}</span>
              </button>
            {/each}
          {:else}
            <button class="rb-item" role="menuitem" class:on={c.active?.()} disabled={off(c, state)} title={c.keys ?? ""} on:mousedown|preventDefault={() => runFromPop(c)}>
              <Icon name={c.icon} size={16} /><span>{commandLabel(c)}</span>
              {#if c.keys}<kbd>{c.keys}</kbd>{/if}
            </button>
          {/if}
        {/each}
      {/each}
    {/if}
  </div>
{/if}

<style>
  .ribbon { margin: 0 8px; border-radius: 0 0 16px 16px; border-top: none; flex-shrink: 0; min-width: 0; font-family: var(--font-sans); position: relative; z-index: 5; }
  .ribbon-tabs { display: flex; align-items: center; gap: 4px; padding: 6px 12px 4px; min-width: 0; }
  .tab-list { display: flex; gap: 4px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .tab-list::-webkit-scrollbar { display: none; }
  .rtab { flex-shrink: 0; white-space: nowrap; padding: 5px 14px; border: none; border-radius: 10px; background: none; color: var(--fg-muted); font: inherit; font-size: 0.88rem; cursor: pointer; transition: color 0.15s, box-shadow 0.15s; }
  .rtab:hover { color: var(--fg); background: var(--hover-tint); }
  .rtab.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); font-weight: 600; }
  .rtab.context { font-style: italic; }
  .grow { flex: 1; }
  .inspector { display: inline-flex; flex-shrink: 0; gap: 4px; padding-inline-end: 8px; margin-inline-end: 4px; border-inline-end: 1px solid var(--hairline); }
  .mini { flex-shrink: 0; width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 9px; background: var(--btn-bg); color: var(--fg-muted); box-shadow: var(--raise-sm); cursor: pointer; }
  .mini:hover { color: var(--fg); background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .mini.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }

  /* one row: groups never wrap; fit() folds what does not fit into "…" */
  .ribbon-body { display: flex; flex-wrap: nowrap; align-items: stretch; gap: 8px; padding: 4px 12px 8px; min-height: 91px; box-sizing: border-box; overflow: hidden; min-width: 0; }
  .ribbon-body.compact { gap: 6px; }
  .group { flex-shrink: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 2px; padding: 5px 7px 3px; border-radius: 14px; background: var(--glass); box-shadow: inset 0 0 0 1px var(--glass-edge); }
  .cmds { display: flex; gap: 4px; flex-wrap: nowrap; }
  .cmd { flex-shrink: 0; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; width: 62px; min-height: 56px; padding: 5px 3px; border: none; border-radius: 12px; background: transparent; color: var(--fg); box-shadow: none; cursor: pointer; font: inherit; transition: background 0.12s, box-shadow 0.12s; }
  .icon-only .cmd { width: 38px; min-height: 52px; }
  .cmd:hover, .sm:hover, .more:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .cmd:active, .sm:active { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .cmd.on .lb { color: var(--sel-fg); }
  .cmd.on, .sm.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .cmd:focus-visible, .sm:focus-visible, .more:focus-visible, .rtab:focus-visible, .mini:focus-visible, .rb-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .lb { font-size: 0.68rem; color: var(--fg-muted); line-height: 1.2; text-align: center; max-width: 58px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .glabel { font-size: 0.64rem; line-height: 1.3; color: var(--fg-muted); text-align: center; opacity: 0.75; white-space: nowrap; }

  /* the compact tabs (Home): Word's small buttons, two rows per group */
  .rows { display: flex; flex-direction: column; gap: 3px; }
  /* a compact group's large labelled buttons sit beside its two rows */
  .cbody { display: flex; align-items: center; gap: 4px; flex: 1; }
  .cmd.big { width: 58px; min-height: 56px; }
  /* galleries: previews are paper-white in both themes, like other content previews */
  .gallery { display: flex; align-items: stretch; gap: 2px; padding: 2px; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--glass-edge); }
  .g-items { display: flex; gap: 2px; }
  .g-item { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; width: 64px; padding: 3px; border: none; border-radius: 8px; background: transparent; color: var(--fg); font: inherit; cursor: pointer; transition: background 0.12s, box-shadow 0.12s; }
  .g-item svg { width: 58px; height: 30px; border-radius: 5px; background: #fff; }
  .g-item svg path, .rb-thumb path { fill: #1a1a1a; }
  .g-item span { font-size: 0.64rem; line-height: 1.2; color: var(--fg-muted); max-width: 62px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .g-item:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .g-item.on { background: var(--sel); box-shadow: var(--sel-edge); }
  .g-item.on span { color: var(--sel-fg); }
  .g-item:focus-visible, .g-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .g-nav { display: flex; flex-direction: column; justify-content: space-between; padding-inline-start: 2px; border-inline-start: 1px solid var(--hairline); }
  .g-btn { flex: 1; width: 18px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: none; border-radius: 6px; background: transparent; color: var(--fg-muted); cursor: pointer; }
  .g-btn:hover:not(:disabled) { background: var(--hover-tint); color: var(--fg); }
  .g-btn:disabled { opacity: 0.3; cursor: default; }
  .g-grid { display: grid; grid-template-columns: repeat(4, 74px); gap: 4px; padding: 2px; }
  .g-grid .g-item { width: 74px; }
  .g-grid .g-item svg { width: 66px; height: 34px; }
  .rb-thumb { flex: none; width: 34px; height: 18px; border-radius: 4px; background: #fff; }
  .cmd.big .lb { white-space: normal; max-width: 56px; }
  .cmd:disabled, .sm:disabled, .rb-item:disabled, .well:disabled { opacity: 0.38; cursor: default; background: transparent; box-shadow: none; }
  .row { display: flex; align-items: center; gap: 2px; flex-wrap: nowrap; min-height: 26px; }
  .sm { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; gap: 1px; width: 26px; height: 26px; padding: 0; border: none; border-radius: 8px; background: transparent; color: var(--fg); cursor: pointer; transition: background 0.12s, box-shadow 0.12s; }
  .sm.drop { width: 36px; }
  .well { flex-shrink: 0; height: 24px; padding: 0 6px; border: none; border-radius: 8px; background: var(--field); color: var(--fg); box-shadow: inset 0 0 0 1px var(--glass-edge); font: inherit; font-size: 0.78rem; margin-inline-end: 2px; }
  .well:disabled { opacity: 0.5; }

  .more { flex-shrink: 0; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 46px; padding: 4px; border: none; border-radius: 14px; background: var(--glass); box-shadow: inset 0 0 0 1px var(--glass-edge); color: var(--fg); cursor: pointer; }

  .rb-pop { position: fixed; z-index: 60; min-width: 210px; max-width: 320px; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 1px; font-family: var(--font-sans); color: var(--fg); }
  .rb-head { padding: 6px 8px 2px; font-size: 0.7rem; color: var(--fg-muted); }
  .rb-head:not(:first-child) { margin-top: 4px; border-top: 1px solid var(--hairline); padding-top: 8px; }
  .rb-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: none; border-radius: 9px; background: transparent; color: var(--fg); font: inherit; font-size: 0.84rem; text-align: start; cursor: pointer; }
  .rb-item span { flex: 1; }
  .rb-item:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .rb-item.on { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .rb-item kbd { font-family: var(--font-sans); font-size: 0.7rem; color: var(--fg-muted); direction: ltr; }
  /* a colour choice shows the named style's colour (content, like a style preview) */
  .rb-item .swatch { flex: none; width: 16px; height: 16px; border-radius: 5px; box-shadow: inset 0 0 0 1px var(--glass-edge); }
  .rb-select { display: flex; align-items: center; gap: 8px; padding: 4px 8px; }
  .rb-select .well { flex: 1; width: auto; }
  @media (prefers-reduced-motion: reduce) { .cmd, .rtab, .sm { transition: none; } }
</style>
