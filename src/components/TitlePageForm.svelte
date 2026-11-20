<script lang="ts">
  /**
   * Publish — title page (PB8): fields for the cover (title, subtitle, author,
   * institution, logo, place, Gregorian and Hijri year). They are front-matter
   * fields, so the exporters see them too; the paged view draws the cover
   * page from them when "cover" is on.
   */
  import { t, type MessageKey } from "$lib/i18n";
  import { noteContent, editorApi } from "$lib/stores";
  import { wordProcessor } from "$lib/wysiwyg/store";
  import { parseFrontMatter, setFrontMatterField } from "$lib/frontmatter";
  import { toHijri } from "$lib/hijri";

  $: meta = parseFrontMatter($noteContent).meta;

  function set(key: string, value: string) {
    $wordProcessor?.flush();
    const text = $noteContent;
    const next = setFrontMatterField(text, key, value.trim());
    if (next !== text) $editorApi?.replaceRange(0, text.length, next);
  }

  /** The Hijri year that matches the Gregorian year (its middle), Umm al-Qura. */
  function hijriFor(year: string) {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 600 || y > 2200) return;
    set("date-hijri", String(toHijri(new Date(y, 6, 1)).year));
  }

  const FIELDS: [string, MessageKey][] = [
    ["title", "titlePage.fieldTitle"],
    ["subtitle", "titlePage.subtitle"],
    ["author", "titlePage.author"],
    ["institution", "titlePage.institution"],
    ["logo", "titlePage.logo"],
    ["place", "titlePage.place"],
  ];
</script>

<label class="toggle">
  <input type="checkbox" checked={meta.cover === "true"} on:change={(e) => set("cover", e.currentTarget.checked ? "true" : "")} />
  {t("titlePage.show")}
</label>
<label class="toggle">
  <input type="checkbox" checked={meta.toc === "true"} on:change={(e) => set("toc", e.currentTarget.checked ? "true" : "")} />
  {t("titlePage.toc")}
</label>
{#each FIELDS as [key, label]}
  <label class="field"><span>{t(label)}</span><input value={meta[key] ?? ""} on:change={(e) => set(key, e.currentTarget.value)} /></label>
{/each}
<div class="years">
  <label class="field">
    <span>{t("titlePage.year")}</span>
    <input value={meta.year ?? ""} inputmode="numeric" on:change={(e) => (set("year", e.currentTarget.value), hijriFor(e.currentTarget.value))} />
  </label>
  <label class="field">
    <span>{t("titlePage.hijri")}</span>
    <input value={meta["date-hijri"] ?? ""} inputmode="numeric" on:change={(e) => set("date-hijri", e.currentTarget.value)} />
  </label>
</div>

<style>
  .toggle { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; font-size: 0.8rem; cursor: pointer; }
  .field { display: flex; flex-direction: column; gap: 2px; margin-bottom: 6px; font-size: 0.74rem; color: var(--fg-muted); }
  .field input { padding: 3px 7px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.82rem; }
  .years { display: flex; gap: 6px; }
  .years .field { flex: 1; }
</style>
