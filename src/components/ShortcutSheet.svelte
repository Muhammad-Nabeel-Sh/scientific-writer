<script lang="ts">
  import { onMount } from "svelte";
  /** Every keyboard shortcut on one sheet (VW5): Ctrl+/ opens and closes it. */
  import { t, type MessageKey } from "$lib/i18n";
  import { dialogA11y } from "$lib/dialog-a11y";

  let open = false;

  const GROUPS: [MessageKey, [string, MessageKey][]][] = [
    [
      "shortcuts.views",
      [
        ["Ctrl+Alt+1", "modes.write"],
        ["Ctrl+Alt+2", "modes.review"],
        ["Ctrl+Alt+3", "modes.publish"],
        ["Ctrl+Alt+0", "modes.source"],
        ["F11", "shortcuts.focus"],
      ],
    ],
    [
      "shortcuts.writing",
      [
        ["/", "shortcuts.slash"],
        ["@", "slash.citation"],
        ["[[", "slash.wikilink"],
        ["$…$", "slash.inlineMath"],
        ["Ctrl+M", "slash.inlineMath"],
        ["Ctrl+Alt+F", "slash.footnote"],
        ["Ctrl+T", "slash.table"],
        ["Ctrl+B / Ctrl+I", "shortcuts.boldItalic"],
        ["Ctrl+Space", "wp.clear"],
        ["Ctrl+Z / Ctrl+Y", "shortcuts.undoRedo"],
      ],
    ],
    [
      "shortcuts.blocks",
      [
        ["Ctrl+Shift+↑ / ↓", "shortcuts.moveBlock"],
        ["Ctrl+D", "blockMenu.duplicate"],
        ["Ctrl+.", "wp.fold"],
        ["Tab / Shift+Tab", "shortcuts.indent"],
        ["# , - , 1. , > , ```", "shortcuts.markdown"],
      ],
    ],
    [
      "shortcuts.app",
      [
        ["Ctrl+S", "shortcuts.save"],
        ["Ctrl+P", "shortcuts.quickOpen"],
        ["Ctrl+/", "shortcuts.thisSheet"],
      ],
    ],
  ];

  // the View tab and the command palette open it (U2, U6)
  onMount(() => {
    const show = () => (open = true);
    window.addEventListener("sw-shortcuts", show);
    return () => window.removeEventListener("sw-shortcuts", show);
  });

  function onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "/" || e.code === "Slash")) {
      e.preventDefault();
      open = !open;
    }
  }
</script>

<svelte:window on:keydown={onKey} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="overlay" on:click={() => (open = false)}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="sheet" role="dialog" tabindex="-1" aria-label={t("shortcuts.title")} dir="rtl" use:dialogA11y={{ onClose: () => (open = false) }} on:click|stopPropagation>
      <h3>{t("shortcuts.title")}</h3>
      <div class="groups">
        {#each GROUPS as [title, rows]}
          <section>
            <h4>{t(title)}</h4>
            {#each rows as [keys, label]}
              <div class="row"><span>{t(label, { level: 1 })}</span><kbd>{keys}</kbd></div>
            {/each}
          </section>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.45); }
  .sheet { width: min(760px, calc(100vw - 32px)); max-height: 85vh; overflow-y: auto; padding: 18px 22px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-panel); color: var(--fg); }
  h3 { margin: 0 0 12px; }
  .groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px 24px; }
  h4 { margin: 0 0 6px; font-size: 0.8rem; color: var(--fg-muted); }
  .row { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; font-size: 0.85rem; border-bottom: 1px solid var(--border); }
  kbd { direction: ltr; font-family: "Cascadia Code", Consolas, monospace; font-size: 0.78rem; color: var(--accent); white-space: nowrap; }
</style>
