<script lang="ts">
  /**
   * Editor mode — styles tab (Phase 8.2, ED1 + ED3). Named styles only: put
   * the caret in a paragraph (or select text) and pick a style; edit or create
   * styles with the style editor. The note keeps only a short `{.name}` marker
   * — never CSS — and the look lives in the project's layout.json.
   */
  import { t } from "$lib/i18n";
  import { noteContent } from "$lib/stores";
  import { projectLayout, saveProjectLayout } from "$lib/layout-workspace";
  import { resolveLayout, styleToCssDeclarations, mergeStyles, type TextStyle } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { wordProcessor, wpInfo } from "$lib/wysiwyg/store";
  import StyleEditor from "./StyleEditor.svelte";

  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: styles = resolveLayout($projectLayout, layoutKey).styles;
  $: paragraphStyles = styles.filter((s) => s.kind === "paragraph");
  $: characterStyles = styles.filter((s) => s.kind === "character");

  let problem = "";

  /* ── style editor (ED3) ── */
  let editingStyle: TextStyle | null = null;
  let editingIsNew = false;

  async function saveStyle(s: TextStyle) {
    const next = mergeStyles($projectLayout.styles, [s]);
    try {
      await saveProjectLayout({ ...$projectLayout, styles: next });
      problem = "";
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
    editingStyle = null;
    editingIsNew = false;
  }

  const swatch = (s: TextStyle) =>
    styleToCssDeclarations({ ...s, spaceBefore: undefined, spaceAfter: undefined, frame: undefined, ruleAbove: undefined, indentStart: undefined, indentEnd: undefined, firstLineIndent: undefined });
</script>

<p class="hint">{t("stylesPanel.applyHint")}</p>

<h4>{t("stylesPanel.paragraph")}</h4>
<div class="list">
  {#each paragraphStyles as s (s.name)}
    <div class="style-row">
      <button
        class="style"
        class:current={$wpInfo?.paragraphStyle === s.name}
        title={s.name}
        on:mousedown|preventDefault={() => $wordProcessor?.setParagraphStyle(s.name)}
      >
        <span class="sample" style={swatch(s)}>{s.labelAr ?? s.name}</span>
      </button>
      <button class="edit" title={t("styleEditor.edit")} on:click={() => { editingStyle = s; editingIsNew = false; }}>✎</button>
    </div>
    {#if editingStyle?.name === s.name && !editingIsNew}
      <StyleEditor style={s} on:save={(e) => saveStyle(e.detail)} on:cancel={() => (editingStyle = null)} />
    {/if}
  {/each}
  <button class="style remove" disabled={!$wpInfo?.paragraphStyle} on:mousedown|preventDefault={() => $wordProcessor?.setParagraphStyle(null)}>{t("stylesPanel.remove")}</button>
</div>

<h4>{t("stylesPanel.character")}</h4>
<div class="list">
  {#each characterStyles as s (s.name)}
    <div class="style-row">
      <button
        class="style"
        class:current={$wpInfo?.charStyles.includes(s.name)}
        disabled={!$wpInfo?.hasSelection}
        title={$wpInfo?.hasSelection ? s.name : t("stylesPanel.noBlock")}
        on:mousedown|preventDefault={() => $wordProcessor?.toggleCharStyle(s.name)}
      >
        <span class="sample" style={swatch(s)}>{s.labelAr ?? s.name}</span>
      </button>
      <button class="edit" title={t("styleEditor.edit")} on:click={() => { editingStyle = s; editingIsNew = false; }}>✎</button>
    </div>
    {#if editingStyle?.name === s.name && !editingIsNew}
      <StyleEditor style={s} on:save={(e) => saveStyle(e.detail)} on:cancel={() => (editingStyle = null)} />
    {/if}
  {/each}
</div>

{#if editingIsNew && editingStyle}
  <StyleEditor style={editingStyle} isNew on:save={(e) => saveStyle(e.detail)} on:cancel={() => { editingStyle = null; editingIsNew = false; }} />
{:else}
  <button class="link" on:click={() => { editingStyle = { name: "نمط-جديد", kind: "paragraph", labelAr: "نمط جديد" }; editingIsNew = true; }}>+ {t("styleEditor.newStyle")}</button>
{/if}

{#if problem}<p class="problem">{problem}</p>{/if}

<style>
  h4 { font-size: 0.8rem; color: var(--fg-muted); margin: 0.9rem 0 0.4rem; font-weight: 600; }
  .hint { font-size: 0.75rem; color: var(--fg-muted); }
  .list { display: flex; flex-direction: column; gap: 4px; }
  .style-row { display: flex; gap: 4px; }
  .style {
    flex: 1;
    text-align: start;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: #fff;
    color: #1a1a1a;
    font: inherit;
    cursor: pointer;
  }
  .style:disabled { cursor: default; opacity: 0.55; }
  .style.current { outline: 2px solid var(--accent); }
  .style.remove { background: transparent; color: var(--fg-muted); text-align: center; }
  .edit {
    width: 28px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    color: var(--fg-muted);
    cursor: pointer;
  }
  .sample { display: block; font-size: 0.95rem; line-height: 1.4; margin: 0 !important; padding: 0 !important; border: 0 !important; text-indent: 0 !important; }
  .link {
    display: block;
    margin-top: 6px;
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 0.78rem;
    cursor: pointer;
    text-align: start;
  }
  .problem { font-size: 0.75rem; color: var(--warn); margin-top: 6px; }
</style>
