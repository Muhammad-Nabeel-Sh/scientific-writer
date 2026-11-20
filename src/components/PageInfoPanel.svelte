<script lang="ts">
  /**
   * Inspector — page info (VW4): the note's front matter as a form, not YAML.
   * Each field changes one line of the front matter (setFrontMatterField).
   */
  import { t, type MessageKey } from "$lib/i18n";
  import { noteContent, editorApi } from "$lib/stores";
  import { wordProcessor } from "$lib/wysiwyg/store";
  import { parseFrontMatter, setFrontMatterField } from "$lib/frontmatter";
  import { listLayouts } from "$lib/layout";

  $: meta = parseFrontMatter($noteContent).meta;
  const presets = listLayouts();

  function set(key: string, value: string) {
    $wordProcessor?.flush();
    const text = $noteContent;
    const next = setFrontMatterField(text, key, value.trim());
    if (next !== text) $editorApi?.replaceRange(0, text.length, next);
  }

  const TEXT_FIELDS: [string, MessageKey][] = [
    ["title", "inspector.fieldTitle"],
    ["author", "inspector.fieldAuthor"],
    ["date", "inspector.fieldDate"],
  ];
</script>

{#each TEXT_FIELDS as [key, label]}
  <label class="field">
    <span>{t(label)}</span>
    <input value={meta[key] ?? ""} on:change={(e) => set(key, e.currentTarget.value)} />
  </label>
{/each}
<label class="field">
  <span>{t("inspector.fieldLang")}</span>
  <select value={meta.lang ?? ""} on:change={(e) => set("lang", e.currentTarget.value)}>
    <option value="">{t("inspector.auto")}</option>
    <option value="ar">العربية</option>
    <option value="en">English</option>
  </select>
</label>
<label class="field">
  <span>{t("inspector.fieldLayout")}</span>
  <select value={meta.layout ?? ""} on:change={(e) => set("layout", e.currentTarget.value)}>
    <option value="">{t("inspector.projectLayout")}</option>
    {#each presets as p}<option value={p.id}>{p.nameAr}</option>{/each}
  </select>
</label>
<label class="field">
  <span>{t("inspector.fieldNumbering")}</span>
  <select value={meta["list-numbering"] ?? ""} on:change={(e) => set("list-numbering", e.currentTarget.value)}>
    <option value="">{t("inspector.auto")}</option>
    <option value="abjad">{t("inspector.abjad")}</option>
  </select>
</label>

<style>
  .field { display: flex; flex-direction: column; gap: 3px; margin-bottom: 10px; font-size: 0.78rem; color: var(--fg-muted); }
  input, select { padding: 4px 8px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.85rem; }
</style>
