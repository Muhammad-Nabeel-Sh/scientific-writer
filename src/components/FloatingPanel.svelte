<script lang="ts">
  /**
   * A floating window (redesign): page setup, paragraph formatting and the
   * inspector open here instead of in a side bar. It floats over the work —
   * you keep writing while it is open — moves by its title bar, remembers
   * where you left it (per `key`), and closes with ✕ or Esc.
   */
  import { createEventDispatcher, onMount } from "svelte";
  import { t } from "$lib/i18n";
  import Icon from "./Icon.svelte";

  export let key: string;
  export let title: string;
  export let width = 340;
  /** First placement, before the user moves it: steps in from the right so windows do not stack. */
  export let offset = 0;

  const dispatch = createEventDispatcher<{ close: void }>();
  let panel: HTMLElement;
  let x = 0;
  let y = 150;
  let placed = false;
  let drag: { dx: number; dy: number } | null = null;

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`sw_float:${key}`) ?? "null");
      if (saved && typeof saved.x === "number") {
        x = saved.x;
        y = saved.y;
        placed = true;
      }
    } catch {
      /* storage unavailable */
    }
    // first time: by the inline-start edge (the right, in Arabic), under the ribbon
    if (!placed) {
      x = window.innerWidth - width - 28 - offset;
      y = 150 + offset / 3;
    }
    keepOnScreen();
  });

  function keepOnScreen() {
    x = Math.min(Math.max(8 - width + 120, x), window.innerWidth - 120);
    y = Math.min(Math.max(8, y), window.innerHeight - 60);
  }

  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button, input, select")) return;
    drag = { dx: e.clientX - x, dy: e.clientY - y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    x = e.clientX - drag.dx;
    y = e.clientY - drag.dy;
    keepOnScreen();
  }
  function up() {
    if (!drag) return;
    drag = null;
    try {
      localStorage.setItem(`sw_float:${key}`, JSON.stringify({ x, y }));
    } catch {
      /* storage unavailable */
    }
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      dispatch("close");
    }
  }
</script>

<svelte:window on:resize={keepOnScreen} />

<div
  class="floating"
  bind:this={panel}
  style="left: {x}px; top: {y}px; width: {width}px; max-height: calc(100vh - {y}px - 16px);"
  role="dialog"
  aria-modal="false"
  aria-label={title}
  tabindex="-1"
  dir="rtl"
  on:keydown={keys}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header on:pointerdown={down} on:pointermove={move} on:pointerup={up} class:dragging={!!drag}>
    <h2>{title}</h2>
    <slot name="head" />
    <button class="close" on:click={() => dispatch("close")} title={t("common.close")} aria-label={t("common.close")}><Icon name="close" size={15} /></button>
  </header>
  <div class="body"><slot /></div>
</div>

<style>
  .floating { position: fixed; z-index: 1150; display: flex; flex-direction: column; font-family: var(--font-sans); overflow: hidden; }
  header { display: flex; align-items: center; gap: 8px; padding: 10px 12px 8px; cursor: grab; border-bottom: 1px solid var(--hairline); user-select: none; touch-action: none; }
  header.dragging { cursor: grabbing; }
  h2 { flex: 1; margin: 0; font-size: 0.92rem; font-weight: 600; }
  .close { width: 28px; height: 28px; padding: 0 !important; display: inline-flex; align-items: center; justify-content: center; }
  .body { overflow-y: auto; padding: 10px 12px 12px; min-height: 0; }
</style>
