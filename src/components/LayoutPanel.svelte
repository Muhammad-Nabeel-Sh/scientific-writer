<script lang="ts">
  import { onMount } from "svelte";
  /**
   * Publisher mode's layout panel (Phase 8, F4 + F5): pick a ready-made
   * layout and adjust the page. Changes are saved to layout.json and show on
   * the page sheet at once. The full layout inspector is PB5.
   */
  import { t, type MessageKey } from "$lib/i18n";
  import { noteContent } from "$lib/stores";
  import { projectLayout, saveProjectLayout } from "$lib/layout-workspace";
  import {
    listLayouts,
    resolveLayout,
    PAPER_SIZES,
    validatePageLayout,
    defaultPageLayout,
    mergePageLayout,
    getLayout,
    type LayoutCategory,
    type PageLayout,
    type PageNumberStyle,
    type LayoutPreset,
    validatePreset,
  } from "$lib/layout";
  import PreflightPanel from "./PreflightPanel.svelte";
  // the ribbon's "check before publishing" scrolls here
  let preflightHead: HTMLElement;
  const showPreflight = () => preflightHead?.scrollIntoView({ block: "start", behavior: "smooth" });
  onMount(() => {
    window.addEventListener("sw-preflight", showPreflight);
    return () => window.removeEventListener("sw-preflight", showPreflight);
  });
  import TitlePageForm from "./TitlePageForm.svelte";
  import { parseFrontMatter } from "$lib/frontmatter";

  const CATEGORIES: LayoutCategory[] = ["academic", "book", "classical", "other"];
  const NUMBERING: PageNumberStyle[] = ["arabic-indic", "western", "abjad", "roman", "none"];
  const NUMBERING_LABEL: Record<PageNumberStyle, string> = {
    "arabic-indic": "١ ٢ ٣",
    western: "1 2 3",
    abjad: "أ ب ج",
    roman: "i ii iii",
    none: "—",
  };

  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: fromFrontMatter = !!(layoutKey && getLayout(layoutKey));
  $: resolved = resolveLayout($projectLayout, layoutKey);
  $: page = resolved.page;
  $: sizeKey = Object.entries(PAPER_SIZES).find(([, s]) => s.width === page.width && s.height === page.height)?.[0] ?? "custom";

  let problems: string[] = [];

  /** Save a change to the project's page overrides (validated first). */
  async function setPage(change: Partial<PageLayout>) {
    const overrides = { ...($projectLayout.page ?? {}), ...change };
    const preset = getLayout($projectLayout.preset);
    const candidate = mergePageLayout(mergePageLayout(defaultPageLayout(), preset?.page ?? {}), overrides);
    problems = validatePageLayout(candidate);
    if (problems.length) return;
    await save({ ...$projectLayout, page: overrides });
  }

  async function choose(id: string) {
    problems = [];
    // a new preset starts clean: page overrides belonged to the old one
    await save({ ...$projectLayout, preset: id, page: undefined });
  }

  /** The store updates first, so the page follows even if writing layout.json fails. */
  async function save(next: typeof $projectLayout) {
    try {
      await saveProjectLayout(next);
    } catch (e) {
      problems = [t("layoutPanel.saveFailed", { error: e instanceof Error ? e.message : String(e) })];
    }
  }

  function num(e: Event): number {
    return Number((e.currentTarget as HTMLInputElement).value);
  }

  const catKey = (c: LayoutCategory) => `layoutPanel.categories.${c}` as MessageKey;

  /* ── PB5: save the current layout as the user's own preset ── */
  let presetName = "";
  async function saveAsPreset() {
    const name = presetName.trim();
    if (!name) return;
    const id = `user-${Date.now().toString(36)}`;
    const preset: LayoutPreset = {
      id,
      nameAr: name,
      descriptionAr: t("layoutPanel.userPresetDescription", { base: resolved.preset.nameAr }),
      category: resolved.preset.category,
      page: { ...(resolved.preset.page ?? {}), ...($projectLayout.page ?? {}) },
      styles: [...(resolved.preset.styles ?? []), ...($projectLayout.styles ?? [])],
      user: true,
    };
    problems = validatePreset(preset);
    if (problems.length) return;
    presetName = "";
    await save({ ...$projectLayout, userPresets: [...($projectLayout.userPresets ?? []), preset], preset: id, page: undefined });
  }
</script>

<aside class="side-panel" aria-label={t("layoutPanel.title")}>
  <h3>{t("layoutPanel.title")}</h3>

  {#if fromFrontMatter}
    <p class="note">{t("layoutPanel.frontMatterNote", { name: resolved.preset.nameAr })}</p>
  {/if}

  <h4>{t("layoutPanel.preset")}</h4>
  {#each CATEGORIES as cat}
    {@const presets = listLayouts(cat)}
    {#if presets.length}
      <div class="cat">{t(catKey(cat))}</div>
      <div class="presets">
        {#each presets as p (p.id)}
          <button
            class="preset"
            class:active={resolved.preset.id === p.id}
            title={p.descriptionAr}
            on:click={() => choose(p.id)}
          >
            <span class="name">{p.nameAr}</span>
            <span class="desc">{p.descriptionAr}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/each}

  <h4>{t("layoutPanel.page")}</h4>
  <label class="row">
    <span>{t("layoutPanel.size")}</span>
    <select
      value={sizeKey}
      on:change={(e) => {
        const s = PAPER_SIZES[e.currentTarget.value];
        if (s) setPage({ width: s.width, height: s.height });
      }}
    >
      {#each Object.entries(PAPER_SIZES) as [key, s]}
        <option value={key}>{s.labelAr}</option>
      {/each}
      {#if sizeKey === "custom"}<option value="custom">{page.width}×{page.height}</option>{/if}
    </select>
  </label>

  <div class="sub">{t("layoutPanel.margins")}</div>
  <div class="grid">
    {#each [["top", "marginTop"], ["bottom", "marginBottom"], ["inner", "marginInner"], ["outer", "marginOuter"]] as [side, key]}
      <label>
        <span>{t(`layoutPanel.${key}` as MessageKey)}</span>
        <input
          type="number"
          min="0"
          max="200"
          value={page.margins[side as keyof PageLayout["margins"]]}
          on:change={(e) => setPage({ margins: { ...page.margins, [side]: num(e) } })}
        />
      </label>
    {/each}
  </div>

  <div class="grid">
    <label>
      <span>{t("layoutPanel.font")}</span>
      <input type="number" min="6" max="40" step="0.5" value={page.fontSize} on:change={(e) => setPage({ fontSize: num(e) })} />
    </label>
    <label>
      <span>{t("layoutPanel.lineHeight")}</span>
      <input type="number" min="0.8" max="4" step="0.05" value={page.lineHeight} on:change={(e) => setPage({ lineHeight: num(e) })} />
    </label>
    <label>
      <span>{t("layoutPanel.columns")}</span>
      <input type="number" min="1" max="4" value={page.columns} on:change={(e) => setPage({ columns: num(e) })} />
    </label>
  </div>

  <label class="row check">
    <input type="checkbox" checked={page.mirrored} on:change={(e) => setPage({ mirrored: e.currentTarget.checked })} />
    <span>{t("layoutPanel.mirrored")}</span>
  </label>

  <label class="row">
    <span>{t("layoutPanel.numbering")}</span>
    <select value={page.bodyNumbering} on:change={(e) => setPage({ bodyNumbering: e.currentTarget.value as PageNumberStyle })}>
      {#each NUMBERING as n}<option value={n}>{NUMBERING_LABEL[n]}</option>{/each}
    </select>
  </label>

  {#each problems as p}<p class="problem">{p}</p>{/each}
  <p class="note">{t("layoutPanel.galleyNote")}</p>
  <h4>{t("layoutPanel.saveAsPreset")}</h4>
  <div class="save-preset">
    <input placeholder={t("layoutPanel.presetName")} bind:value={presetName} on:keydown={(e) => e.key === "Enter" && saveAsPreset()} />
    <button disabled={!presetName.trim()} on:click={saveAsPreset}>{t("layoutPanel.save")}</button>
  </div>

  <h4>{t("titlePage.title")}</h4>
  <TitlePageForm />

  <h4 bind:this={preflightHead}>{t("preflight.title")}</h4>
  <PreflightPanel />
</aside>

<style>
  .side-panel {
    width: 260px;
    flex-shrink: 0;
    overflow-y: auto;
    padding: 0.8rem;
    background: var(--bg-panel);
    border-inline-start: 1px solid var(--border);
    color: var(--fg);
    font-size: 0.85rem;
  }
  h3 { font-size: 1rem; margin-bottom: 0.4rem; }
  h4 { font-size: 0.8rem; color: var(--fg-muted); margin: 0.9rem 0 0.4rem; font-weight: 600; }
  .cat { font-size: 0.72rem; color: var(--accent); margin: 0.5rem 0 0.25rem; }
  .presets { display: flex; flex-direction: column; gap: 4px; }
  .preset {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: start;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .save-preset { display: flex; gap: 4px; }
  .save-preset input { flex: 1; min-width: 0; padding: 4px 8px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.8rem; }
  .save-preset button { padding: 4px 10px; border: none; border-radius: 5px; background: var(--accent); color: #fff; font: inherit; font-size: 0.8rem; cursor: pointer; }
  .save-preset button:disabled { opacity: 0.5; cursor: default; }
  .preset:hover { border-color: var(--accent); }
  .preset.active { border-color: var(--accent); background: rgba(88, 166, 255, 0.12); }
  .preset .name { font-weight: 600; }
  .preset .desc { font-size: 0.7rem; color: var(--fg-muted); line-height: 1.4; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 6px 0; }
  .row.check { justify-content: flex-start; }
  .sub { font-size: 0.75rem; color: var(--fg-muted); margin-top: 6px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 4px 0; }
  .grid label { display: flex; flex-direction: column; gap: 2px; font-size: 0.75rem; color: var(--fg-muted); }
  input[type="number"], select {
    width: 100%;
    padding: 3px 6px;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 4px;
    font: inherit;
  }
  .row select { width: auto; }
  .note { font-size: 0.72rem; color: var(--fg-muted); margin-top: 0.8rem; line-height: 1.5; }
  .problem { font-size: 0.75rem; color: #e37400; margin-top: 4px; }
</style>
