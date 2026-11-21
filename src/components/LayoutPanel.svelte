<script lang="ts">
  /**
   * Page setup, in separate floating windows (each a `section`): ready-made
   * layouts, the page (size, margins, type, numbering), headers and footers,
   * the title page, and the check before publishing.
   */
  export let section: "presets" | "page" | "headers" | "title" | "preflight" = "page";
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
  import { tick } from "svelte";
  import { layoutFocus } from "$lib/publish/store";
  // the ribbon's "check before publishing" scrolls here
  let preflightHead: HTMLElement;
  const showPreflight = () => preflightHead?.scrollIntoView({ block: "start", behavior: "smooth" });
  // the ribbon (or a double click on a page's header) asks for a section
  $: if ($layoutFocus) {
    const section = $layoutFocus;
    layoutFocus.set(null);
    void tick().then(() => {
      if (section === "preflight") showPreflight();
      else showHeaders(new CustomEvent("x", { detail: section === "headers" ? "header" : "footer" }));
    });
  }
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

  /* ── headers and footers ── */
  let headersHead: HTMLElement;
  let lastField: HTMLInputElement | null = null;
  async function setRunning(part: "header" | "footer", pos: "start" | "center" | "end", value: string) {
    const cur = { ...(page[part] ?? {}) };
    if (value.trim()) cur[pos] = value;
    else delete cur[pos];
    await setPage({ [part]: cur } as Partial<PageLayout>);
  }
  /** A field ({page}, {chapter}, {title}) into the header/footer box last used. */
  function insertField(field: string) {
    const el = lastField ?? (headersHead?.parentElement?.querySelector('input[data-hf="footer.center"]') as HTMLInputElement | null);
    if (!el) return;
    const at = el.selectionStart ?? el.value.length;
    el.value = el.value.slice(0, at) + field + el.value.slice(el.selectionEnd ?? at);
    const [part, pos] = (el.dataset.hf ?? "footer.center").split(".") as ["header" | "footer", "start" | "center" | "end"];
    void setRunning(part, pos, el.value);
    el.focus();
  }
  /** A double click on a page's header or footer (or the ribbon) brings you here. */
  function showHeaders(e: Event) {
    const part = (e as CustomEvent<string>).detail === "header" ? "header" : "footer";
    headersHead?.scrollIntoView({ block: "start", behavior: "smooth" });
    const el = headersHead?.parentElement?.querySelector(`input[data-hf="${part}.center"]`) as HTMLInputElement | null;
    setTimeout(() => el?.focus(), 250);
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

<div class="layout-panel">

  {#if fromFrontMatter}
    <p class="note">{t("layoutPanel.frontMatterNote", { name: resolved.preset.nameAr })}</p>
  {/if}

  {#if section === "presets"}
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

  <h4>{t("layoutPanel.saveAsPreset")}</h4>
  <div class="save-preset">
    <input placeholder={t("layoutPanel.presetName")} bind:value={presetName} on:keydown={(e) => e.key === "Enter" && saveAsPreset()} />
    <button disabled={!presetName.trim()} on:click={saveAsPreset}>{t("layoutPanel.save")}</button>
  </div>

  {/if}

  {#if section === "page"}
  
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
  {/if}

  {#if section === "headers"}
  <!-- headers and footers (Word's Header & Footer): three places each, with fields -->
  <div bind:this={headersHead}></div>
  {#each [["header", "headers.header"], ["footer", "headers.footer"]] as [part, label]}
    <div class="hf">
      <span class="hf-label">{t(label as MessageKey)}</span>
      {#each [["start", "headers.start"], ["center", "headers.center"], ["end", "headers.end"]] as [pos, posLabel]}
        <input
          data-hf={part + "." + pos}
          placeholder={t(posLabel as MessageKey)}
          title={t(posLabel as MessageKey)}
          value={(page[part as "header" | "footer"] ?? {})[pos as "start" | "center" | "end"] ?? (part === "footer" && pos === "center" && !page.footer ? "{page}" : "")}
          on:focus={(e) => (lastField = e.currentTarget)}
          on:change={(e) => setRunning(part as "header" | "footer", pos as "start" | "center" | "end", e.currentTarget.value)}
          dir="auto"
        />
      {/each}
    </div>
  {/each}
  <div class="fields" role="group" aria-label={t("headers.fields")}>
    <span>{t("headers.fields")}</span>
    {#each [["{page}", "headers.page"], ["{chapter}", "headers.chapter"], ["{title}", "headers.docTitle"]] as [field, label]}
      <button on:mousedown|preventDefault={() => insertField(field)}>{t(label as MessageKey)}</button>
    {/each}
  </div>
  <label class="row check">
    <input type="checkbox" checked={page.plainChapterOpenings} on:change={(e) => setPage({ plainChapterOpenings: e.currentTarget.checked })} />
    <span>{t("headers.plainOpenings")}</span>
  </label>
  <label class="row">
    <span>{t("headers.chapterStart")}</span>
    <select value={page.chapterStart} on:change={(e) => setPage({ chapterStart: e.currentTarget.value as PageLayout["chapterStart"] })}>
      <option value="any">{t("headers.anyPage")}</option>
      <option value="odd">{t("headers.oddPage")}</option>
    </select>
  </label>
  <label class="row">
    <span>{t("headers.frontNumbering")}</span>
    <select value={page.frontNumbering} on:change={(e) => setPage({ frontNumbering: e.currentTarget.value as PageNumberStyle })}>
      {#each NUMBERING as n}<option value={n}>{NUMBERING_LABEL[n]}</option>{/each}
    </select>
  </label>

  {#each problems as p}<p class="problem">{p}</p>{/each}
  {/if}

  {#if section === "title"}
  <TitlePageForm />

  {/if}

  {#if section === "preflight"}
  <span bind:this={preflightHead}></span>
  <PreflightPanel />
  {/if}
</div>

<style>
  .hf { display: grid; grid-template-columns: 52px 1fr 1fr 1fr; gap: 4px; align-items: center; margin-bottom: 4px; }
  .hf-label { font-size: 0.75rem; color: var(--fg-muted); }
  .hf input { min-width: 0; height: 26px; padding: 0 6px; font: inherit; font-size: 0.78rem; }
  .fields { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 4px 0 8px; font-size: 0.75rem; color: var(--fg-muted); }
  .fields button { padding: 2px 8px; font: inherit; font-size: 0.74rem; cursor: pointer; }
  .layout-panel { font-size: 0.85rem; color: var(--fg); }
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
  .problem { font-size: 0.75rem; color: var(--warn); margin-top: 4px; }
</style>
