<script lang="ts">
  /**
   * Paragraph formatting (Word's Paragraph dialog), in a floating window:
   * spacing before and after, line spacing, indents, first-line indent,
   * alignment, frame, keep with next — for the caret paragraph's named style
   * (the note keeps only `{.name}`, never CSS). A paragraph without a style
   * of its own gets a new one, applied when it is saved.
   */
  import { createEventDispatcher } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import FloatingPanel from "./FloatingPanel.svelte";
  import StyleEditor from "./StyleEditor.svelte";
  import { noteContent } from "$lib/stores";
  import { wordProcessor, wpInfo } from "$lib/wysiwyg/store";
  import { projectLayout, saveProjectLayout } from "$lib/layout-workspace";
  import { resolveLayout, mergeStyles, type TextStyle } from "$lib/layout";
  import { ALIGNMENT_STYLES } from "$lib/layout/styles";
  import { parseFrontMatter } from "$lib/frontmatter";

  const dispatch = createEventDispatcher<{ close: void }>();

  const layoutKey = (() => {
    const v = parseFrontMatter(get(noteContent)).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  const styles = resolveLayout(get(projectLayout), layoutKey).styles;
  const current = get(wpInfo)?.paragraphStyle;
  const own = current && !Object.values(ALIGNMENT_STYLES).includes(current) ? styles.find((s) => s.name === current && s.kind === "paragraph") : undefined;
  let n = 1;
  while (styles.some((s) => s.name === `فقرة-${n}`)) n++;
  const style: TextStyle = own ?? { name: `فقرة-${n}`, kind: "paragraph", labelAr: `فقرة ${n}` };
  const isNew = !own;
  let problem = "";

  async function save(s: TextStyle) {
    try {
      await saveProjectLayout({ ...get(projectLayout), styles: mergeStyles(get(projectLayout).styles, [s]) });
      if (isNew) get(wordProcessor)?.setParagraphStyle(s.name);
      dispatch("close");
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
  }
</script>

<FloatingPanel key="paragraph" title={t("ribbon.paragraphFormat").replace("…", "")} width={400} offset={380} on:close={() => dispatch("close")}>
  <p class="note">{isNew ? t("paragraphFormat.newStyle", { name: style.labelAr ?? style.name }) : t("paragraphFormat.editStyle", { name: style.labelAr ?? style.name })}</p>
  <StyleEditor {style} {isNew} on:save={(e) => save(e.detail)} on:cancel={() => dispatch("close")} />
  {#if problem}<p class="problem">{problem}</p>{/if}
</FloatingPanel>

<style>
  .note { margin: 0 0 8px; font-size: 0.78rem; color: var(--fg-muted); line-height: 1.6; }
  .problem { color: #ff8080; font-size: 0.8rem; }
</style>
