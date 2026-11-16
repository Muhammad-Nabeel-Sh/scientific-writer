<script lang="ts">
  /**
   * Writer mode status bar (WR2): where the caret is, which paragraph style
   * the current paragraph has (F3), its word count, and the focus-writing
   * switch (WR1). Information only — formatting tools belong to Editor mode.
   */
  import { t } from "$lib/i18n";
  import { noteContent } from "$lib/stores";
  import { caretPos, focusWriting, paragraphAround, lineColumn } from "$lib/writer";
  import { paragraphStyleOf } from "$lib/md/styles";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";

  // Recomputed only when the caret or text changes; both helpers are windowed.
  $: pos = Math.min($caretPos, $noteContent.length);
  $: where = lineColumn($noteContent, pos);
  $: paragraph = paragraphAround($noteContent, pos);
  $: source = $noteContent.slice(paragraph.from, paragraph.to);
  $: styleName = paragraphStyleOf(source);
  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: styleLabel = styleName
    ? resolveLayout($projectLayout, layoutKey).styles.find((s) => s.name === styleName)?.labelAr ?? styleName
    : null;
  $: words = source.replace(/\{[^}]*\}|[#*_`>[\]()$\\]/g, " ").split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
</script>

<div class="status-bar" dir="rtl">
  <span>{t("writer.line", { line: where.line, column: where.column })}</span>
  <span class="sep">·</span>
  <span class:styled={styleName}>{styleLabel ? t("writer.style", { name: styleLabel }) : t("writer.noStyle")}</span>
  <span class="sep">·</span>
  <span>{t("writer.words", { count: words })}</span>
  <span class="grow"></span>
  <button
    class="focus-btn"
    class:on={$focusWriting}
    title={t("writer.focusOn")}
    on:click={() => focusWriting.update((v) => !v)}
  >
    {$focusWriting ? t("writer.exitFocus") : t("writer.focus")}
  </button>
</div>

<style>
  .status-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 10px;
    font-size: 0.75rem;
    color: var(--fg-muted);
    border-top: 1px solid var(--border);
    flex-shrink: 0;
  }
  .sep { opacity: 0.5; }
  .grow { flex: 1; }
  .styled { color: var(--accent); }
  .focus-btn {
    border: 1px solid var(--border);
    background: transparent;
    color: var(--fg-muted);
    border-radius: 5px;
    padding: 1px 8px;
    font: inherit;
    cursor: pointer;
  }
  .focus-btn:hover { color: var(--fg); }
  .focus-btn.on { background: var(--accent); border-color: var(--accent); color: #fff; }
</style>
