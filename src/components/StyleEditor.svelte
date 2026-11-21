<script lang="ts">
  /**
   * Edit or create a named style (Phase 8.2, ED3), with a live sample.
   * Saved into the project's layout.json (`styles`), where it overrides the
   * preset's style of the same name.
   */
  import { createEventDispatcher } from "svelte";
  import { t } from "$lib/i18n";
  import { validateStyle, styleToCssDeclarations, type TextStyle, type TextAlign } from "$lib/layout";

  export let style: TextStyle;
  export let isNew = false;

  const dispatch = createEventDispatcher<{ save: TextStyle; cancel: void }>();

  let draft: TextStyle = { ...style };
  $: errors = validateStyle(draft);
  $: sample = styleToCssDeclarations(draft);

  const ALIGNS: TextAlign[] = ["start", "center", "end", "justify"];
  const ALIGN_LABEL: Record<TextAlign, string> = { start: "بداية", center: "وسط", end: "نهاية", justify: "ضبط" };

  /** Number input → field; empty clears it. */
  function num(key: keyof TextStyle) {
    return (e: Event) => {
      const v = (e.currentTarget as HTMLInputElement).value;
      draft = { ...draft, [key]: v === "" ? undefined : Number(v) };
    };
  }
</script>

<div class="style-editor">
  {#if isNew}
    <label>
      <span>{t("styleEditor.name")}</span>
      <input bind:value={draft.name} />
    </label>
    <label>
      <span>{t("styleEditor.kind")}</span>
      <select bind:value={draft.kind}>
        <option value="paragraph">{t("styleEditor.kindParagraph")}</option>
        <option value="character">{t("styleEditor.kindCharacter")}</option>
      </select>
    </label>
  {/if}
  <label>
    <span>{t("styleEditor.label")}</span>
    <input bind:value={draft.labelAr} />
  </label>

  <div class="grid">
    <label><span>{t("styleEditor.size")}</span><input type="number" step="0.05" min="0.4" max="4" value={draft.size ?? ""} on:change={num("size")} /></label>
    <label><span>{t("styleEditor.color")}</span><input type="color" value={draft.color ?? "#1a1a1a"} on:change={(e) => (draft = { ...draft, color: e.currentTarget.value })} /></label>
    <label class="check"><input type="checkbox" checked={!!draft.bold} on:change={(e) => (draft = { ...draft, bold: e.currentTarget.checked })} />{t("styleEditor.bold")}</label>
    <label class="check"><input type="checkbox" checked={!!draft.italic} on:change={(e) => (draft = { ...draft, italic: e.currentTarget.checked })} />{t("styleEditor.italic")}</label>
  </div>

  {#if draft.kind === "paragraph"}
    <div class="aligns" role="radiogroup" aria-label={t("styleEditor.align")}>
      {#each ALIGNS as a}
        <button class:on={draft.align === a} on:click={() => (draft = { ...draft, align: draft.align === a ? undefined : a })}>{ALIGN_LABEL[a]}</button>
      {/each}
    </div>
    <div class="grid">
      <label><span>{t("styleEditor.lineHeight")}</span><input type="number" step="0.05" min="0.8" max="4" value={draft.lineHeight ?? ""} on:change={num("lineHeight")} /></label>
      <label><span>{t("styleEditor.indentStart")}</span><input type="number" step="0.5" value={draft.indentStart ?? ""} on:change={num("indentStart")} /></label>
      <label><span>{t("styleEditor.firstLineIndent")}</span><input type="number" step="0.5" value={draft.firstLineIndent ?? ""} on:change={num("firstLineIndent")} /></label>
      <label><span>{t("styleEditor.spaceBefore")}</span><input type="number" step="0.25" value={draft.spaceBefore ?? ""} on:change={num("spaceBefore")} /></label>
      <label><span>{t("styleEditor.spaceAfter")}</span><input type="number" step="0.25" value={draft.spaceAfter ?? ""} on:change={num("spaceAfter")} /></label>
      <label class="check"><input type="checkbox" checked={!!draft.frame} on:change={(e) => (draft = { ...draft, frame: e.currentTarget.checked || undefined })} />{t("styleEditor.frame")}</label>
      <label class="check"><input type="checkbox" checked={!!draft.ruleAbove} on:change={(e) => (draft = { ...draft, ruleAbove: e.currentTarget.checked || undefined })} />{t("styleEditor.ruleAbove")}</label>
      <label class="check"><input type="checkbox" checked={!!draft.keepWithNext} on:change={(e) => (draft = { ...draft, keepWithNext: e.currentTarget.checked || undefined })} />{t("styleEditor.keepWithNext")}</label>
    </div>
  {/if}

  <div class="sample" style={sample}>{t("styleEditor.preview")}</div>

  {#each errors as e}<p class="error">{e}</p>{/each}
  <div class="actions">
    <button class="primary" disabled={errors.length > 0} on:click={() => dispatch("save", draft)}>{t("styleEditor.save")}</button>
    <button on:click={() => dispatch("cancel")}>{t("editing.cancel")}</button>
  </div>
</div>

<style>
  .style-editor {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    margin: 4px 0 8px;
    border: 1px solid var(--glass-edge);
    border-radius: 12px;
    background: var(--glass);
    font-size: 0.8rem;
    min-width: 0;
  }
  label { display: flex; flex-direction: column; gap: 2px; color: var(--fg-muted); }
  label.check { flex-direction: row; align-items: center; gap: 6px; color: var(--fg); }
  input:not([type="checkbox"]), select {
    padding: 3px 6px;
    background: var(--bg-panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 4px;
    font: inherit;
  }
  input[type="color"] { padding: 0; height: 26px; }
  .grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }
  input:not([type="checkbox"]), select { min-width: 0; width: 100%; box-sizing: border-box; }
  .aligns { display: flex; gap: 2px; }
  .aligns button, .actions button {
    flex: 1;
    padding: 3px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .aligns button.on, .actions .primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .actions .primary:disabled { opacity: 0.5; cursor: default; }
  .sample { background: #fff; color: #1a1a1a; padding: 6px 8px; border-radius: 4px; }
  .error { color: var(--warn); }
  .actions { display: flex; gap: 6px; }
</style>
