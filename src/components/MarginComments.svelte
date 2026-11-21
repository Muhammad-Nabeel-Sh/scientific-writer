<script lang="ts">
  /**
   * Review view (VW2): comments as cards in the margin beside their text, as
   * in Google Docs — each with its thread of replies, a reply field, resolve
   * and delete. Cards follow their text and are stacked so they never overlap.
   */
  import { t } from "$lib/i18n";
  import { reviewComments, saveComments, activeCommentId } from "$lib/review/review-workspace";
  import { addReply, type ReviewComment } from "$lib/review/comments";
  import { wordProcessor, wpDocVersion } from "$lib/wysiwyg/store";

  export let page: HTMLElement;

  let placed: { c: ReviewComment; top: number }[] = [];
  const heights = new Map<string, number>();
  let drafts: Record<string, string> = {};

  function layout() {
    const wp = $wordProcessor;
    if (!wp || !page) return (placed = []);
    const idx = wp.textIndex();
    const base = page.getBoundingClientRect().top;
    let bottom = 0;
    placed = $reviewComments
      .filter((c) => !c.resolved && !c.detached && idx.pos[c.from] !== undefined)
      .map((c) => ({ c, want: wp.view.coordsAtPos(idx.pos[c.from]).top - base }))
      .sort((a, b) => a.want - b.want)
      .map(({ c, want }) => {
        const top = Math.max(want, bottom);
        bottom = top + (heights.get(c.id) ?? 90) + 8;
        return { c, top };
      });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  $: $wpDocVersion, $reviewComments, $wordProcessor, (clearTimeout(timer), (timer = setTimeout(layout, 120)));

  function measure(node: HTMLElement, id: string) {
    const ro = new ResizeObserver(() => {
      const h = node.offsetHeight;
      if (heights.get(id) !== h) {
        heights.set(id, h);
        layout();
      }
    });
    ro.observe(node);
    return { destroy: () => ro.disconnect() };
  }

  async function update(id: string, change: ((c: ReviewComment) => ReviewComment) | null) {
    const next = change === null ? $reviewComments.filter((c) => c.id !== id) : $reviewComments.map((c) => (c.id === id ? change(c) : c));
    await saveComments(next);
  }

  async function reply(c: ReviewComment) {
    const text = drafts[c.id]?.trim();
    if (!text) return;
    drafts = { ...drafts, [c.id]: "" };
    await update(c.id, (x) => addReply(x, text));
  }

  const when = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString("ar", { day: "numeric", month: "short" });
  };
</script>

<svelte:window on:resize={layout} />

<div class="margin" aria-label={t("review.comments")}>
  {#each placed as { c, top } (c.id)}
    <div
      role="button"
      tabindex="0"
      on:keydown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && ($activeCommentId = c.id)}
      class="card"
      class:active={$activeCommentId === c.id}
      style="top: {top}px"
      use:measure={c.id}
      on:click={() => ($activeCommentId = c.id)}
    >
      <q>{c.quote.length > 50 ? c.quote.slice(0, 50) + "…" : c.quote}</q>
      <p class="text">{c.text}</p>
      <time>{when(c.created)}</time>
      {#each c.replies ?? [] as r}
        <div class="reply"><p>{r.text}</p><time>{when(r.created)}</time></div>
      {/each}
      {#if $activeCommentId === c.id}
        <input
          class="reply-input"
          placeholder={t("review.replyPlaceholder")}
          bind:value={drafts[c.id]}
          on:keydown={(e) => e.key === "Enter" && reply(c)}
        />
        <div class="actions">
          <button on:click|stopPropagation={() => update(c.id, (x) => ({ ...x, resolved: true }))}>{t("review.resolve")}</button>
          <button on:click|stopPropagation={() => update(c.id, null)}>{t("review.remove")}</button>
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .margin { position: absolute; top: 0; inset-inline-end: -286px; width: 268px; height: 100%; pointer-events: none; }
  .card {
    position: absolute;
    inset-inline: 0;
    padding: 8px 10px;
    border: 1px solid var(--hairline);
    border-inline-start: 3px solid var(--warn);
    border-radius: 6px;
    background: #fff;
    color: #1a1a1a;
    font-size: 0.8rem;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
    pointer-events: auto;
    cursor: pointer;
    transition: top 0.15s;
  }
  .card.active { border-inline-start-color: var(--warn); box-shadow: 0 3px 12px rgba(0, 0, 0, 0.16); }
  q { display: block; color: var(--fg-muted); font-size: 0.72rem; }
  .text { margin: 4px 0 2px; }
  time { font-size: 0.66rem; color: var(--fg-muted); }
  .reply { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--hairline); }
  .reply p { margin: 0 0 2px; }
  .reply-input { width: 100%; box-sizing: border-box; margin-top: 6px; padding: 4px 6px; border: 1px solid var(--hairline); border-radius: 4px; font: inherit; }
  .actions { display: flex; gap: 6px; margin-top: 6px; }
  .actions button { flex: 1; padding: 2px 6px; border: 1px solid var(--hairline); border-radius: 4px; background: #fafafa; font: inherit; font-size: 0.72rem; cursor: pointer; }
</style>
