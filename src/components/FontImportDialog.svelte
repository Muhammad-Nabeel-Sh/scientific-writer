<script lang="ts">
  /**
   * Add a workspace calligraphy font (TTF/OTF). The file is read in the webview
   * and copied by the Rust command; `importWorkspaceFont` validates the font,
   * updates calligraphy.json and reloads the workspace fonts.
   */
  import { createEventDispatcher } from "svelte";
  import { t } from "$lib/i18n";
  import { listFonts, SCRIPT_LABELS, SCRIPTS, type CalligraphyFont, type CalligraphyScript } from "$lib/calligraphy";
  import { inspectFont, type FontInspection } from "$lib/calligraphy/font-inspect";
  import { calligraphyVersion } from "$lib/calligraphy/engine";
  import { importWorkspaceFont, removeWorkspaceFont } from "$lib/calligraphy-workspace";

  const dispatch = createEventDispatcher<{ close: void }>();
  const fontList = (_version: number) => listFonts().filter((f) => f.workspace);
  $: workspaceFonts = fontList($calligraphyVersion);

  let fileName = "";
  let data: Uint8Array | null = null;
  let labelAr = "";
  let script: CalligraphyScript = "naskh";
  let licence = "user";
  let error = "";
  let busy = false;
  /** Features and variation axes read from the selected file before it is copied. */
  let inspection: FontInspection | null = null;

  async function pick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    error = "";
    if (!file) return;
    if (!/\.(ttf|otf)$/i.test(file.name)) {
      error = t("calligraphy.notAFont");
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      error = t("calligraphy.fontTooLarge");
      return;
    }
    fileName = file.name;
    labelAr = file.name.replace(/\.[^.]+$/, "");
    try {
      data = new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      data = null;
      inspection = null;
      error = e instanceof Error ? e.message : String(e);
      return;
    }
    // metadata is a preview; a HarfBuzz failure must not block copying a valid font
    try {
      const hb = await import("harfbuzzjs?calligraphy=1");
      inspection = inspectFont(hb, data);
    } catch (e) {
      inspection = null;
      console.warn("[calligraphy] could not inspect font before import:", e);
    }
  }

  async function submit() {
    if (!data || busy) return;
    busy = true;
    error = "";
    try {
      await importWorkspaceFont(fileName, data, { labelAr, script, licence });
      dispatch("close");
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function remove(font: CalligraphyFont) {
    if (busy) return;
    if (!window.confirm(`${t("calligraphy.removeFont")}: ${font.labelAr}?`)) return;
    busy = true;
    error = "";
    try {
      const problems = await removeWorkspaceFont(font.id);
      if (problems.length) error = problems[0];
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="dialog-overlay" on:click={() => dispatch("close")} on:keydown role="presentation">
  <div class="dialog font-import" on:click|stopPropagation on:keydown role="dialog" tabindex="-1" aria-label={t("calligraphy.addFont")}>
    <h3>{t("calligraphy.addFont")}</h3>
    <p class="hint">{t("calligraphy.addFontHint")}</p>

    <label>
      <span>{t("calligraphy.fontFile")}</span>
      <input type="file" accept=".ttf,.otf,font/ttf,font/otf" on:change={pick} />
    </label>
    {#if fileName}<p class="file">{fileName}</p>{/if}

    <div class="grid">
      <label>
        <span>{t("calligraphy.fontName")}</span>
        <input dir="rtl" bind:value={labelAr} />
      </label>
      <label>
        <span>{t("calligraphy.script")}</span>
        <select bind:value={script}>
          {#each SCRIPTS as s}
            <option value={s}>{SCRIPT_LABELS[s]}</option>
          {/each}
        </select>
      </label>
      <label>
        <span>{t("calligraphy.licence")}</span>
        <input dir="ltr" bind:value={licence} placeholder="OFL-1.1" />
      </label>
    </div>
    <p class="hint">{t("calligraphy.importHint")}</p>

    {#if inspection}
      <p class="hint">
        {t("calligraphy.discovered")}
        {#if inspection.features.length}
          · {inspection.features.join(" ")}
        {:else}
          · —
        {/if}
        {#if inspection.axes.length}
          · {inspection.axes.map((axis) => `${axis.tag} ${axis.min}-${axis.max}`).join(" ")}
        {/if}
        {#if !inspection.coverage.arabic}
          <span class="warn"> · {t("calligraphy.coverageNoArabic")}</span>
        {:else if !inspection.coverage.quran}
          <span class="warn"> · {t("calligraphy.coverageNoQuran")}</span>
        {/if}
      </p>
    {/if}

    {#if workspaceFonts.length}
      <div class="field">
        <span>{t("calligraphy.workspaceFonts")}</span>
        <ul class="fonts">
          {#each workspaceFonts as font (font.id)}
            <li>
              <span>{font.labelAr} <small>{SCRIPT_LABELS[font.script]}</small></span>
              <button class="remove" title={`${t("calligraphy.removeFont")}: ${font.labelAr}`} aria-label={`${t("calligraphy.removeFont")}: ${font.labelAr}`} disabled={busy} on:click={() => remove(font)}>×</button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <div class="dialog-actions">
      <button class="btn-cancel" on:click={() => dispatch("close")}>{t("common.cancel")}</button>
      <button class="btn-insert" disabled={!data || busy} on:click={submit}>{t("calligraphy.importAction")}</button>
    </div>
  </div>
</div>

<style>
  .dialog-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
  }
  .dialog {
    background: var(--glass, var(--bg-panel));
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 14px;
    padding: 1.2rem 1.4rem;
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
    width: min(560px, 94vw);
  }
  h3 { margin: 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  label { display: flex; flex-direction: column; gap: 4px; color: var(--fg-muted); font-size: 0.85rem; }
  input, select {
    padding: 5px 8px;
    background: var(--bg-panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 6px;
    font: inherit;
    font-size: 1rem;
  }
  .hint { margin: 0; color: var(--fg-muted); font-size: 0.8rem; }
  .warn { color: var(--warn); }
  .file { margin: 0; font-family: var(--font-mono); font-size: 0.8rem; }
  .field { display: flex; flex-direction: column; gap: 4px; color: var(--fg-muted); font-size: 0.85rem; }
  .fonts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .fonts li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 8px; border-radius: 6px; background: var(--bg-panel); color: var(--fg); }
  .fonts small { color: var(--fg-muted); }
  .remove { border: none; background: transparent; color: var(--warn); font-size: 1.1rem; cursor: pointer; line-height: 1; }
  .remove:disabled { opacity: 0.5; cursor: default; }
  .error { margin: 0; color: var(--warn); font-size: 0.85rem; }
  .dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .dialog-actions button {
    padding: 6px 16px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .dialog-actions .btn-insert { background: var(--accent); border-color: var(--accent); color: #fff; }
  .dialog-actions .btn-insert:disabled { opacity: 0.5; cursor: default; }
  @media (max-width: 560px) { .grid { grid-template-columns: 1fr; } }
</style>
