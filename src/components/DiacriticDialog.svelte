<script lang="ts">
  /**
   * The diacritics and Quranic marks palette (redesigned): a floating glass
   * panel that stays open while you write. Search by name, pick a group, or
   * use the recently used row; each mark is shown large (combining marks on a
   * dotted circle), and the focused one is described at the bottom with its
   * code point. Click or Enter inserts at the caret; the arrow keys move
   * through the grid. Drag the header to move the panel.
   */
  import { createEventDispatcher, onMount, tick } from "svelte";
  import { t } from "$lib/i18n";
  import Icon from "./Icon.svelte";
  import { DIACRITIC_GROUPS, isCombining, codePoints, type Diacritic } from "$lib/diacritics";

  export let insertAtCursor: (text: string) => void;
  const dispatch = createEventDispatcher<{ close: void }>();

  const RECENT_KEY = "sw_recent_marks";
  let recent: Diacritic[] = [];
  try {
    const chars: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const all = DIACRITIC_GROUPS.flatMap((g) => g.items);
    recent = chars.map((c) => all.find((d) => d.char === c)).filter((d): d is Diacritic => !!d);
  } catch {
    recent = [];
  }

  let group = DIACRITIC_GROUPS[0].id;
  let query = "";
  let focused: Diacritic | null = null;
  let grid: HTMLElement;
  let panel: HTMLElement;
  let x = 0;
  let y = 96;
  let drag: { dx: number; dy: number } | null = null;

  const norm = (s: string) => s.replace(/[ً-ٰٟ]/g, "").trim();
  $: items = query.trim()
    ? DIACRITIC_GROUPS.flatMap((g) => g.items).filter((d) => norm(d.name + " " + (d.desc ?? "")).includes(norm(query)))
    : (DIACRITIC_GROUPS.find((g) => g.id === group)?.items ?? []);

  onMount(() => {
    const r = panel.getBoundingClientRect();
    // the inline-start side of an RTL window: the right edge, under the ribbon
    x = window.innerWidth - r.width - 28;
  });

  function insert(d: Diacritic) {
    insertAtCursor(d.char);
    recent = [d, ...recent.filter((r) => r.char !== d.char)].slice(0, 8);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent.map((r) => r.char)));
    } catch {
      /* storage unavailable: the row lasts for this session */
    }
  }

  async function pickGroup(id: string) {
    group = id;
    query = "";
    await tick();
    (grid?.querySelector("button") as HTMLButtonElement | null)?.focus();
  }

  function gridKeys(e: KeyboardEvent) {
    const buttons = [...grid.querySelectorAll<HTMLButtonElement>("button.mark")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const cols = Math.max(1, Math.round(grid.clientWidth / buttons[0].offsetWidth));
    // RTL: the right arrow goes to the previous mark
    const step: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: cols, ArrowUp: -cols };
    if (!(e.key in step)) return;
    e.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, i + step[e.key]))]?.focus();
  }

  function startDrag(e: MouseEvent) {
    if ((e.target as HTMLElement).closest("button, input")) return;
    drag = { dx: e.clientX - x, dy: e.clientY - y };
  }
  function moveDrag(e: MouseEvent) {
    if (!drag) return;
    x = Math.min(window.innerWidth - 80, Math.max(-200, e.clientX - drag.dx));
    y = Math.min(window.innerHeight - 60, Math.max(0, e.clientY - drag.dy));
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") dispatch("close");
  }

  const shown = (d: Diacritic) => (isCombining(d.char) ? "◌" + d.char : d.char);
</script>

<svelte:window on:mousemove={moveDrag} on:mouseup={() => (drag = null)} />

<!-- not modal: the palette floats beside the page while you keep writing -->
<div
  class="marks"
  bind:this={panel}
  style="left: {x}px; top: {y}px;"
  role="dialog"
  aria-label={t("marks.title")}
  dir="rtl"
  tabindex="-1"
  on:keydown={onKey}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header on:mousedown={startDrag}>
    <h2>{t("marks.title")}</h2>
    <div class="search">
      <span class="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
      <input bind:value={query} placeholder={t("marks.search")} aria-label={t("marks.search")} dir="rtl" />
    </div>
    <button class="close" on:click={() => dispatch("close")} aria-label={t("common.close")} title={t("common.close")}>
      <Icon name="close" size={16} />
    </button>
  </header>

  {#if recent.length && !query}
    <div class="recent" role="group" aria-label={t("marks.recent")}>
      <span class="label">{t("marks.recent")}</span>
      {#each recent as d (d.char + d.name)}
        <button class="chip" title={d.name} on:click={() => insert(d)} on:focus={() => (focused = d)} on:mouseenter={() => (focused = d)}>
          <span class="glyph">{shown(d)}</span>
        </button>
      {/each}
    </div>
  {/if}

  <div class="body">
  <!-- the groups, one under the other at the side (a search looks in all of them) -->
  <nav class="groups" class:dim={!!query} aria-label={t("marks.groups")}>
    {#each DIACRITIC_GROUPS as g (g.id)}
      <button class:on={g.id === group && !query} aria-pressed={g.id === group && !query} on:click={() => pickGroup(g.id)}>{g.name}</button>
    {/each}
  </nav>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="grid" bind:this={grid} role="group" aria-label={t("marks.title")} on:keydown={gridKeys}>
    {#each items as d (d.char + d.name)}
      <button
        class="mark"
        title={d.name}
        on:click={() => insert(d)}
        on:focus={() => (focused = d)}
        on:mouseenter={() => (focused = d)}
      >
        <span class="glyph">{shown(d)}</span>
        <span class="name">{d.name}</span>
      </button>
    {:else}
      <p class="empty">{t("marks.empty")}</p>
    {/each}
  </div>
  </div>

  <footer aria-live="polite">
    {#if focused}
      <span class="big">{shown(focused)}</span>
      <span class="about">
        <strong>{focused.name}</strong>
        {#if focused.desc}<span>{focused.desc}</span>{/if}
      </span>
      <code dir="ltr">{codePoints(focused.char)}</code>
    {:else}
      <span class="hint">{t("marks.hint")}</span>
    {/if}
  </footer>
</div>

<style>
  .marks { position: fixed; z-index: 1200; width: 560px; max-width: calc(100vw - 24px); max-height: min(560px, calc(100vh - 120px)); display: flex; flex-direction: column; font-family: var(--font-sans); overflow: clip; }
  header { display: flex; align-items: center; gap: 10px; padding: 12px 14px 10px; cursor: grab; border-bottom: 1px solid var(--hairline); }
  header:active { cursor: grabbing; }
  h2 { margin: 0; font-size: 0.95rem; font-weight: 600; white-space: nowrap; }
  /* one field: the theme draws the input; the icon sits inside it */
  .search { position: relative; flex: 1; min-width: 0; }
  .search-icon { position: absolute; inset-inline-start: 9px; top: 50%; transform: translateY(-50%); color: var(--fg-muted); display: inline-flex; pointer-events: none; }
  .search input { width: 100%; box-sizing: border-box; height: 32px; padding: 0 30px 0 10px; font: inherit; font-size: 0.85rem; }
  .close { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; padding: 0 !important; flex-shrink: 0; }

  .recent { display: flex; align-items: center; gap: 6px; padding: 8px 14px; flex-wrap: wrap; border-bottom: 1px solid var(--hairline); }
  .label { font-size: 0.75rem; color: var(--fg-muted); margin-inline-end: 2px; }
  .chip { width: 34px; height: 34px; padding: 0 !important; display: inline-flex; align-items: center; justify-content: center; }
  .chip .glyph { font-size: 1.25rem; line-height: 1; }

  .body { display: flex; min-height: 0; flex: 1; }
  .groups { display: flex; flex-direction: column; gap: 4px; width: 150px; flex-shrink: 0; padding: 10px 8px; overflow-y: auto; border-inline-end: 1px solid var(--hairline); }
  .groups.dim { opacity: 0.55; }
  .groups button { text-align: start; padding: 6px 10px !important; font-size: 0.78rem; line-height: 1.4; white-space: normal; }

  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); align-content: start; gap: 8px; padding: 10px 12px 12px; overflow-y: auto; min-height: 0; flex: 1; }
  .mark { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; height: 84px; padding: 6px 4px !important; border-radius: 14px !important; }
  .mark .glyph { font-family: "Amiri", "Noto Naskh Arabic", var(--font-serif); font-size: 2.3rem; line-height: 1.25; }
  .mark .name { font-size: 0.7rem; color: var(--fg-muted); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .empty { grid-column: 1 / -1; margin: 18px 0; text-align: center; color: var(--fg-muted); font-size: 0.85rem; }

  footer { display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 10px 14px; border-top: 1px solid var(--hairline); }
  footer .big { font-family: "Amiri", "Noto Naskh Arabic", var(--font-serif); font-size: 2rem; line-height: 1; min-width: 36px; text-align: center; color: var(--accent); }
  footer .about { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 0.8rem; min-width: 0; }
  footer .about span { color: var(--fg-muted); font-size: 0.74rem; }
  footer code { font-size: 0.72rem; color: var(--fg-muted); font-family: var(--font-mono); white-space: nowrap; }
  footer .hint { color: var(--fg-muted); font-size: 0.78rem; }
</style>
