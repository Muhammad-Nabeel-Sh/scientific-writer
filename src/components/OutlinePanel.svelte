<script lang="ts">
  /** Inspector — outline (VW4): the note's headings; a click goes there, ▸ shows folded sections (UE8). */
  import { t } from "$lib/i18n";
  import { wordProcessor, wpDocVersion } from "$lib/wysiwyg/store";
  import { foldKey } from "$lib/wysiwyg/fold-plugin";

  interface Item {
    pos: number;
    level: number;
    text: string;
    folded: boolean;
  }

  let items: Item[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  function collect() {
    const wp = $wordProcessor;
    if (!wp) return (items = []);
    const folded = new Set(foldKey.getState(wp.view.state)?.folded ?? []);
    const out: Item[] = [];
    wp.view.state.doc.forEach((n, pos) => {
      if (n.type.name === "heading") out.push({ pos, level: n.attrs.level, text: n.textContent || "…", folded: folded.has(pos) });
    });
    items = out;
  }
  // follows the document once typing pauses
  $: $wpDocVersion, $wordProcessor, (clearTimeout(timer), (timer = setTimeout(collect, 200)));
</script>

{#if items.length === 0}
  <p class="empty">{t("inspector.noHeadings")}</p>
{:else}
  <nav class="outline">
    {#each items as h (h.pos)}
      <button style="padding-inline-start: {(h.level - 1) * 14 + 6}px" class="l{h.level}" on:click={() => $wordProcessor?.revealPos(h.pos + 1)}>
        {#if h.folded}<span class="fold">◂</span>{/if}{h.text}
      </button>
    {/each}
  </nav>
{/if}

<style>
  .empty { font-size: 0.78rem; color: var(--fg-muted); }
  .outline { display: flex; flex-direction: column; }
  button { padding: 4px 6px; border: none; border-radius: 4px; background: none; color: var(--fg); font: inherit; font-size: 0.82rem; text-align: start; cursor: pointer; }
  button:hover { background: var(--bg-hover); }
  .l1 { font-weight: 600; }
  .fold { margin-inline-end: 4px; color: var(--fg-muted); font-size: 0.7em; }
</style>
