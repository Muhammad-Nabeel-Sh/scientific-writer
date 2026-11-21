<script lang="ts">
  /**
   * Editor mode — checks tab (Phase 8.2, ED5): run the consistency checks,
   * jump to each issue, apply a suggested fix; edit the project glossary.
   * The Quran text (1.6 MB) is loaded only when the checks run.
   */
  import { t, type MessageKey } from "$lib/i18n";
  import { editorApi, noteContent, bibEntries } from "$lib/stores";
  import { wordProcessor } from "$lib/wysiwyg/store";
  import { runChecks, type CheckIssue, type GlossaryEntry } from "$lib/review/checks";
  import { glossary, saveGlossary } from "$lib/review/review-workspace";

  let issues: CheckIssue[] | null = null;
  let running = false;
  let checkedText = "";

  async function run() {
    running = true;
    try {
      const { verses, normalizeArabic } = await import("$lib/quran");
      $wordProcessor?.flush(); // check what is on screen
      checkedText = $noteContent;
      issues = runChecks(checkedText, { bibEntries: $bibEntries, glossary: $glossary, verses, normalize: normalizeArabic });
    } finally {
      running = false;
    }
  }

  // positions are only valid for the text that was checked
  $: stale = issues !== null && $noteContent !== checkedText;

  function goTo(i: CheckIssue) {
    if (i.from !== undefined && !stale) $wordProcessor?.revealSource(i.from);
  }

  function fix(i: CheckIssue) {
    if (stale || i.from === undefined || i.to === undefined || i.fix === undefined || !$editorApi) return;
    $editorApi.replaceRange(i.from, i.to, i.fix);
    void run(); // offsets after the fix changed
  }

  /* ── glossary ── */
  let preferred = "";
  let variants = "";
  let problem = "";

  async function addTerm() {
    const entry: GlossaryEntry = {
      preferred: preferred.trim(),
      variants: variants.split(/[،,]/).map((v) => v.trim()).filter(Boolean),
    };
    if (!entry.preferred || !entry.variants.length) return;
    problem = (await saveGlossary([...$glossary.filter((g) => g.preferred !== entry.preferred), entry])) ?? "";
    preferred = variants = "";
  }

  async function removeTerm(p: string) {
    problem = (await saveGlossary($glossary.filter((g) => g.preferred !== p))) ?? "";
  }

  const kindKey = (k: CheckIssue["kind"]) => `checks.kinds.${k}` as MessageKey;
</script>

<button class="run" disabled={running} on:click={run}>{running ? t("checks.running") : t("checks.run")}</button>

{#if issues}
  <p class="count">{issues.length ? t("checks.count", { count: issues.length }) : t("checks.none")}</p>
  {#each issues as i}
    <div class="issue" class:stale>
      <button class="what" on:click={() => goTo(i)}>
        <span class="kind">{t(kindKey(i.kind))}</span>
        <span>{i.message}</span>
      </button>
      {#if i.fix !== undefined && !stale}
        <button class="fix" title={i.fix} on:click={() => fix(i)}>{t("checks.fix")}</button>
      {/if}
    </div>
  {/each}
{/if}

<h4>{t("checks.glossary")}</h4>
{#each $glossary as g}
  <div class="term">
    <span><b>{g.preferred}</b> ← {g.variants.join("، ")}</span>
    <button on:click={() => removeTerm(g.preferred)}>×</button>
  </div>
{/each}
<div class="add">
  <input placeholder={t("checks.preferred")} bind:value={preferred} />
  <input placeholder={t("checks.variants")} bind:value={variants} />
  <button on:click={addTerm}>{t("checks.addTerm")}</button>
</div>
{#if problem}<p class="problem">{problem}</p>{/if}

<style>
  .run {
    width: 100%;
    padding: 6px;
    border: none;
    border-radius: 6px;
    background: var(--accent);
    color: #fff;
    font: inherit;
    cursor: pointer;
  }
  .run:disabled { opacity: 0.6; }
  .count { font-size: 0.75rem; color: var(--fg-muted); margin: 6px 0; }
  .issue {
    display: flex;
    gap: 4px;
    align-items: flex-start;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 6px;
    margin-bottom: 5px;
    background: var(--bg);
  }
  .issue.stale { opacity: 0.55; }
  .what {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0;
    border: none;
    background: none;
    color: var(--fg);
    font: inherit;
    font-size: 0.78rem;
    text-align: start;
    cursor: pointer;
  }
  .kind { font-size: 0.68rem; color: var(--accent); }
  .fix, .term button, .add button {
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }
  h4 { font-size: 0.8rem; color: var(--fg-muted); margin: 1rem 0 0.4rem; font-weight: 600; }
  .term { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-size: 0.78rem; margin-bottom: 4px; }
  .add { display: flex; flex-direction: column; gap: 4px; }
  .add input {
    padding: 3px 6px;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 4px;
    font: inherit;
    font-size: 0.78rem;
  }
  .problem { font-size: 0.75rem; color: var(--warn); }
</style>
