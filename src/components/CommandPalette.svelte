<script lang="ts">
  /**
   * The command palette (U6): every command of the registry by its Arabic
   * name or an English one, with its shortcut. Ctrl+Shift+P (or the title
   * bar's ⌘ button). Ctrl+K stays "link", as in Word.
   */
  import { createEventDispatcher, onMount, tick } from "svelte";
  import Fuse from "fuse.js";
  import { t } from "$lib/i18n";
  import { dialogA11y } from "$lib/dialog-a11y";
  import { appCommands, commandLabel, type AppCommand } from "$lib/commands/registry";

  const dispatch = createEventDispatcher<{ close: void }>();

  const commands = appCommands().map((c) => ({ c, label: commandLabel(c), tab: t(`ribbon.${c.tab === "table" ? "tableTab" : c.tab}` as never) }));
  const fuse = new Fuse(commands, { keys: [{ name: "label", weight: 2 }, "c.keywords", "tab"], threshold: 0.4, ignoreLocation: true });

  let query = "";
  let index = 0;
  let input: HTMLInputElement;
  let list: HTMLElement;
  $: results = query.trim() ? fuse.search(query.trim()).map((r) => r.item) : commands;
  $: if (query !== undefined) index = 0;

  onMount(() => input?.focus());

  async function run(c: AppCommand) {
    dispatch("close");
    await tick();
    c.run();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      index = Math.min(results.length - 1, index + 1);
      void tick().then(() => list?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      index = Math.max(0, index - 1);
      void tick().then(() => list?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[index]) void run(results[index].c);
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="overlay" on:click={() => dispatch("close")} role="presentation">
  <div class="palette" on:click|stopPropagation role="dialog" aria-label={t("palette.title")} tabindex="-1" dir="rtl" use:dialogA11y={{ onClose: () => dispatch("close") }}>
    <input
      bind:this={input}
      bind:value={query}
      on:keydown={onKeydown}
      placeholder={t("palette.placeholder")}
      aria-label={t("palette.title")}
      aria-controls="palette-list"
      dir="auto"
    />
    <ul id="palette-list" bind:this={list} role="listbox">
      {#each results.slice(0, 60) as r, i (r.c.id)}
        <li role="option" aria-selected={i === index} class:on={i === index}>
          <button on:click={() => run(r.c)} on:mousemove={() => (index = i)}>
            <span class="ic" aria-hidden="true">{r.c.icon}</span>
            <span class="lb">{r.label}</span>
            <span class="tab">{r.tab}</span>
            {#if r.c.keys}<kbd>{r.c.keys}</kbd>{/if}
          </button>
        </li>
      {:else}
        <li class="empty">{t("palette.empty")}</li>
      {/each}
    </ul>
  </div>
</div>

<style>
  .overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(0, 0, 0, 0.35); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; }
  .palette { width: min(92vw, 560px); background: var(--bg-popup, #222); color: var(--fg); border: 1px solid var(--border-strong, #333); border-radius: 10px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45); overflow: hidden; font-family: var(--font-sans); }
  input { width: 100%; box-sizing: border-box; padding: 12px 14px; border: none; border-bottom: 1px solid var(--border-strong, #333); background: transparent; color: inherit; font: inherit; font-size: 1rem; outline: none; }
  ul { list-style: none; margin: 0; padding: 4px; max-height: 50vh; overflow-y: auto; }
  li button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; border: none; border-radius: 6px; background: none; color: inherit; cursor: pointer; text-align: start; font: inherit; font-size: 0.88rem; }
  li.on button { background: var(--bg-hover); }
  .ic { width: 28px; text-align: center; }
  .lb { flex: 1; }
  .tab { color: var(--fg-muted); font-size: 0.75rem; }
  kbd { color: var(--fg-muted); font-size: 0.72rem; font-family: inherit; direction: ltr; }
  .empty { padding: 10px; color: var(--fg-muted); font-size: 0.85rem; }
</style>
