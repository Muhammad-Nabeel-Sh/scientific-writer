<script lang="ts">
  /**
   * Editor mode's styles panel (Phase 8, F1 + F3): click a paragraph or
   * heading in the rendered document, then pick a paragraph style. The edit
   * goes through $editorApi, so it is one undoable change in the note.
   */
  import { t } from "$lib/i18n";
  import { editorApi, noteContent, previewRef } from "$lib/stores";
  import { previewFocus } from "$lib/modes";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout, styleToCssDeclarations, type TextStyle } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { setParagraphStyle, paragraphStyleOf } from "$lib/md/styles";

  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: styles = resolveLayout($projectLayout, layoutKey).styles;
  $: paragraphStyles = styles.filter((s) => s.kind === "paragraph");
  $: characterStyles = styles.filter((s) => s.kind === "character");

  /** The clicked block, if it is a paragraph or heading (the only blocks styles apply to). */
  function focusedBlock(pos: number | null, _text: string): { from: number; to: number; current: string | null } | null {
    if (pos === null || !$previewRef) return null;
    for (const el of $previewRef.querySelectorAll<HTMLElement>("[data-src-from]")) {
      const from = Number(el.dataset.srcFrom);
      const to = Number(el.dataset.srcTo);
      if (pos < from || pos > to) continue;
      const first = el.firstElementChild?.tagName ?? "";
      if (!/^(P|H[1-6])$/.test(first)) return null;
      return { from, to, current: paragraphStyleOf($noteContent.slice(from, to)) };
    }
    return null;
  }

  $: block = focusedBlock($previewFocus, $noteContent);

  function apply(name: string | null) {
    if (!block || !$editorApi) return;
    const source = $noteContent.slice(block.from, block.to);
    const next = setParagraphStyle(source, name);
    if (next !== source) $editorApi.replaceRange(block.from, block.to, next);
  }

  const swatch = (s: TextStyle) => styleToCssDeclarations({ ...s, spaceBefore: undefined, spaceAfter: undefined, frame: undefined, ruleAbove: undefined });
</script>

<aside class="side-panel" aria-label={t("stylesPanel.title")}>
  <h3>{t("stylesPanel.title")}</h3>
  <p class="hint">{block ? "" : t("stylesPanel.applyHint")}</p>

  <h4>{t("stylesPanel.paragraph")}</h4>
  <div class="list">
    {#each paragraphStyles as s (s.name)}
      <button
        class="style"
        class:current={block?.current === s.name}
        disabled={!block}
        title={block ? s.name : t("stylesPanel.noBlock")}
        on:click={() => apply(s.name)}
      >
        <span class="sample" style={swatch(s)}>{s.labelAr ?? s.name}</span>
      </button>
    {/each}
    <button class="style remove" disabled={!block?.current} on:click={() => apply(null)}>
      {t("stylesPanel.remove")}
    </button>
  </div>

  <h4>{t("stylesPanel.character")}</h4>
  <div class="list">
    {#each characterStyles as s (s.name)}
      <div class="style static">
        <span class="sample" style={swatch(s)}>{s.labelAr ?? s.name}</span>
        <code dir="ltr">{t("stylesPanel.characterSyntax", { name: s.name })}</code>
      </div>
    {/each}
  </div>
</aside>

<style>
  .side-panel {
    width: 230px;
    flex-shrink: 0;
    overflow-y: auto;
    padding: 0.8rem;
    background: var(--bg-panel);
    border-inline-start: 1px solid var(--border);
    color: var(--fg);
  }
  h3 { font-size: 1rem; margin-bottom: 0.3rem; }
  h4 { font-size: 0.8rem; color: var(--fg-muted); margin: 0.9rem 0 0.4rem; font-weight: 600; }
  .hint { font-size: 0.75rem; color: var(--fg-muted); min-height: 1em; }
  .list { display: flex; flex-direction: column; gap: 4px; }
  .style {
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
  .style.static { cursor: default; display: flex; flex-direction: column; gap: 2px; }
  .sample { display: block; font-size: 0.95rem; line-height: 1.4; margin: 0 !important; padding: 0 !important; border: 0 !important; text-indent: 0 !important; }
  code { font-size: 0.7rem; color: #555; unicode-bidi: isolate; }
</style>
