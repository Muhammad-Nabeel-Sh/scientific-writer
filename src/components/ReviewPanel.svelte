<script lang="ts">
  /**
   * Editor mode — review tab (Phase 8.2, ED4): suggestion mode, the list of
   * suggested changes in the word processor (accept / reject, one or all),
   * and the comments (anchored in the document's text).
   */
  import { t } from "$lib/i18n";
  import { reviewComments, saveComments, suggestMode, activeCommentId } from "$lib/review/review-workspace";
  import { wordProcessor, wpDocVersion } from "$lib/wysiwyg/store";
  import type { Suggestion } from "$lib/wysiwyg/suggest";

  let marks: Suggestion[] = [];
  $: $wpDocVersion, (marks = $wordProcessor?.suggestions() ?? []);
  let showResolved = false;
  $: comments = $reviewComments.filter((c) => showResolved || !c.resolved);
  let problem = "";

  async function update(id: string, change: Partial<(typeof $reviewComments)[number]> | null) {
    const next = change === null ? $reviewComments.filter((c) => c.id !== id) : $reviewComments.map((c) => (c.id === id ? { ...c, ...change } : c));
    problem = (await saveComments(next)) ?? "";
  }

  /** The reviewer's name, saved with each suggestion (M2). */
  let author = "";
  try {
    author = localStorage.getItem("sw_author") ?? "";
  } catch {
    /* storage unavailable */
  }
  function saveAuthor() {
    try {
      localStorage.setItem("sw_author", author.trim());
    } catch {
      /* storage unavailable */
    }
  }

  const KIND = { insert: "review.inserted", delete: "review.deleted" } as const;
  const short = (s: string) => (s.length > 40 ? s.slice(0, 40) + "…" : s);
</script>

<label class="toggle">
  <input type="checkbox" bind:checked={$suggestMode} />
  <span>{t("review.suggestMode")}</span>
</label>

<label class="author">
  <span>{t("review.author")}</span>
  <input type="text" bind:value={author} on:change={saveAuthor} placeholder={t("review.authorHint")} dir="auto" />
</label>

<h4>{t("review.suggestions")}</h4>
{#if marks.length === 0}
  <p class="empty">{t("review.noSuggestions")}</p>
{:else}
  <div class="bulk">
    <button on:click={() => $wordProcessor?.decideAll(true)}>{t("review.acceptAll")}</button>
    <button on:click={() => $wordProcessor?.decideAll(false)}>{t("review.rejectAll")}</button>
  </div>
  {#each marks as m (m.kind + m.from)}
    <div class="item">
      <button class="what" on:click={() => $wordProcessor?.revealPos(m.from)}>
        <span class="kind">{t(KIND[m.kind])}</span>
        {#if m.kind === "delete"}<del>{short(m.text)}</del>{:else}<ins>{short(m.text)}</ins>{/if}
        {#if m.author || m.date}<span class="who">{[m.author, m.date].filter(Boolean).join(" · ")}</span>{/if}
      </button>
      <div class="actions">
        <button on:click={() => $wordProcessor?.decide(m, true)}>{t("review.accept")}</button>
        <button on:click={() => $wordProcessor?.decide(m, false)}>{t("review.reject")}</button>
      </div>
    </div>
  {/each}
{/if}

<h4>{t("review.comments")}</h4>
<label class="toggle small">
  <input type="checkbox" bind:checked={showResolved} />
  <span>{t("review.showResolved")}</span>
</label>
{#if comments.length === 0}
  <p class="empty">{t("review.noComments")}</p>
{:else}
  {#each comments as c (c.id)}
    <div class="item comment" class:active={$activeCommentId === c.id} class:resolved={c.resolved}>
      <button
        class="what"
        on:click={() => {
          $activeCommentId = c.id;
          if (!c.detached) $wordProcessor?.revealText(c.from);
        }}
      >
        <q>{short(c.quote)}</q>
        <span class="body">{c.text}</span>
        {#if c.detached}<span class="detached">{t("review.detached")}</span>{/if}
      </button>
      <div class="actions">
        <button on:click={() => update(c.id, { resolved: !c.resolved })}>{c.resolved ? t("review.reopen") : t("review.resolve")}</button>
        <button on:click={() => update(c.id, null)}>{t("review.remove")}</button>
      </div>
    </div>
  {/each}
{/if}
{#if problem}<p class="problem">{problem}</p>{/if}

<style>
  .who { display: block; font-size: 0.75em; color: var(--fg-muted); }
  .author { display: flex; align-items: center; gap: 6px; font-size: 0.8rem; margin-top: 0.5rem; }
  .author input { flex: 1; min-width: 0; }
  h4 { font-size: 0.8rem; color: var(--fg-muted); margin: 0.9rem 0 0.4rem; font-weight: 600; }
  .toggle { display: flex; align-items: center; gap: 6px; font-size: 0.8rem; cursor: pointer; }
  .toggle.small { font-size: 0.72rem; color: var(--fg-muted); margin-bottom: 4px; }
  .empty { font-size: 0.75rem; color: var(--fg-muted); }
  .bulk { display: flex; gap: 4px; margin-bottom: 6px; }
  .bulk button, .actions button {
    flex: 1;
    padding: 2px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--fg);
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .item {
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 6px;
    margin-bottom: 6px;
    background: var(--bg);
  }
  .item.active { border-color: var(--accent); }
  .item.resolved { opacity: 0.6; }
  .what {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    padding: 0;
    border: none;
    background: none;
    color: var(--fg);
    font: inherit;
    font-size: 0.8rem;
    text-align: start;
    cursor: pointer;
  }
  .kind { font-size: 0.7rem; color: var(--fg-muted); }
  del { color: #e57373; }
  ins { color: #81c784; text-decoration: none; }
  q { color: var(--fg-muted); font-size: 0.75rem; }
  .detached { font-size: 0.7rem; color: var(--warn); }
  .actions { display: flex; gap: 4px; margin-top: 5px; }
  .problem { font-size: 0.75rem; color: var(--warn); }
</style>
