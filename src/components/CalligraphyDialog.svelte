<script lang="ts">
  /**
   * Insert or edit a calligraphy block (CL5): text, font, layout, size,
   * colour, ornament, font features, Quran source (CL6) and manual word
   * adjustment (CL8), with a live drawing. Writes the ```calligraphy fence:
   * a new block at the caret, or the block at `pos` in the word processor.
   */
  import { createEventDispatcher, onDestroy } from "svelte";
  import { t, type MessageKey } from "$lib/i18n";
  import { sanitizeHtml } from "$lib/sanitize";
  import { listFonts, getFont } from "$lib/calligraphy";
  import { calligraphyHtml } from "$lib/calligraphy/render";
  import { calligraphyVersion, isUnshapeable } from "$lib/calligraphy/engine";
  import { ORNAMENTS } from "$lib/calligraphy/ornaments";
  import {
    DEFAULT_SPEC,
    LAYOUTS,
    NAMED_COLORS,
    calligraphyMarkdown,
    parseCalligraphy,
    serializeCalligraphy,
    specWords,
    type CalligraphyLayout,
    type CalligraphySpec,
    type WordAdjust,
  } from "$lib/calligraphy/spec";
  import { checkCalligraphyQuran, quranSource, type CalligraphyQuranCheck } from "$lib/calligraphy/quran-check";

  /** Fence content of the block being edited; empty for a new block. */
  export let content = "";
  /** The block's position in the word processor (editing), or undefined (new). */
  export let pos: number | undefined = undefined;
  export let insertAtCursor: (text: string) => void;
  /** Replace the block at `pos`; false when it is gone (then it is inserted instead). */
  export let updateAt: ((pos: number, content: string) => boolean) | undefined = undefined;

  const dispatch = createEventDispatcher<{ close: void }>();
  const editing = pos !== undefined && !!content;

  let spec: CalligraphySpec = content
    ? parseCalligraphy(content).spec
    : { ...DEFAULT_SPEC, features: [], adjust: [], text: "بسم الله الرحمن الرحيم", source: quranSource("الفاتحة", 1) };

  const fonts = listFonts();
  const frames = ORNAMENTS.filter((o) => o.kind === "frame");
  const LAYOUT_LABEL: Record<CalligraphyLayout, MessageKey> = {
    line: "calligraphy.layoutLine",
    stack: "calligraphy.layoutStack",
    arc: "calligraphy.layoutArc",
    circle: "calligraphy.layoutCircle",
    mirror: "calligraphy.layoutMirror",
  };
  const COLOR_LABEL: Record<string, MessageKey> = {
    text: "calligraphy.colorText",
    accent: "calligraphy.colorAccent",
    gold: "calligraphy.colorGold",
    green: "calligraphy.colorGreen",
    blue: "calligraphy.colorBlue",
  };
  const QUICK: { label: MessageKey; text: string; source: string }[] = [
    { label: "calligraphy.basmala", text: "بسم الله الرحمن الرحيم", source: quranSource("الفاتحة", 1) },
    { label: "calligraphy.hamdala", text: "الحمد لله رب العالمين", source: quranSource("الفاتحة", 2) },
    { label: "calligraphy.salawat", text: "اللهم صل على محمد وعلى آل محمد", source: "" },
  ];

  $: font = getFont(spec.font);
  $: offered = font?.features ?? [];
  $: words = specWords(spec.text);
  $: fence = serializeCalligraphy(spec);
  // the drawing; $calligraphyVersion redraws it when the engine or font has loaded
  const draw = (src: string, _version: number) => sanitizeHtml(calligraphyHtml(src));
  $: preview = draw(fence, $calligraphyVersion);
  $: drawnAsText = preview.includes('data-state="text"');
  // the drawing can stay the same text while the engine learns the font cannot be shaped
  const cannotShape = (id: string, _version: number) => isUnshapeable(id);
  $: textOnly = drawnAsText && cannotShape(spec.font, $calligraphyVersion);

  /* CL6: Quran source check (debounced) */
  let check: CalligraphyQuranCheck | null = null;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let checkSeq = 0;
  $: scheduleCheck(spec.source, spec.text);
  function scheduleCheck(source: string, text: string) {
    clearTimeout(checkTimer);
    const seq = ++checkSeq;
    checkTimer = setTimeout(async () => {
      const r = await checkCalligraphyQuran({ source, text });
      if (seq === checkSeq) check = r;
    }, 250);
  }
  onDestroy(() => clearTimeout(checkTimer));

  function set<K extends keyof CalligraphySpec>(key: K, value: CalligraphySpec[K]) {
    spec = { ...spec, [key]: value };
  }

  function pickFont(id: string) {
    const next = getFont(id);
    spec = { ...spec, font: id, features: spec.features.filter((f) => next?.features?.includes(f)) };
  }

  function toggleFeature(tag: string) {
    set("features", spec.features.includes(tag) ? spec.features.filter((f) => f !== tag) : [...spec.features, tag]);
  }

  function quick(q: (typeof QUICK)[number]) {
    spec = { ...spec, text: q.text, source: q.source, adjust: [] };
  }

  /* CL8: manual adjustment of one word */
  let word = 0;
  $: if (word >= words.length) word = Math.max(0, words.length - 1);
  $: current = spec.adjust.find((a) => a.word === word);
  function nudge(dx: number, dy: number, ds: number) {
    const a: WordAdjust = current ?? { word, dx: 0, dy: 0, scale: 1 };
    const next = { word, dx: +(a.dx + dx).toFixed(2), dy: +(a.dy + dy).toFixed(2), scale: Math.min(5, Math.max(0.2, +(a.scale + ds).toFixed(2))) };
    const rest = spec.adjust.filter((x) => x.word !== word);
    const neutral = next.dx === 0 && next.dy === 0 && next.scale === 1;
    set("adjust", neutral ? rest : [...rest, next].sort((x, y) => x.word - y.word));
  }
  const resetWord = () => set("adjust", spec.adjust.filter((x) => x.word !== word));

  function save() {
    if (!spec.text.trim()) return;
    const out = serializeCalligraphy(spec);
    if (editing && updateAt && pos !== undefined && updateAt(pos, out)) {
      dispatch("close");
      return;
    }
    insertAtCursor("\n" + calligraphyMarkdown(spec) + "\n");
    dispatch("close");
  }

  const checkLabel: Record<CalligraphyQuranCheck, MessageKey> = {
    ok: "calligraphy.quranOk",
    differs: "calligraphy.quranDiffers",
    unknown: "calligraphy.quranUnknown",
  };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="dialog-overlay" on:click={() => dispatch("close")} on:keydown role="presentation">
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="dialog calligraphy-dialog" on:click|stopPropagation on:keydown role="dialog" aria-label={t(editing ? "calligraphy.editTitle" : "calligraphy.dialogTitle")}>
    <h3>{t(editing ? "calligraphy.editTitle" : "calligraphy.dialogTitle")}</h3>

    <div class="body">
      <div class="controls">
        <label>
          <span>{t("calligraphy.text")}</span>
          <textarea dir="rtl" rows="2" value={spec.text} title={t("calligraphy.textHint")} on:input={(e) => set("text", e.currentTarget.value)}></textarea>
        </label>
        <div class="row" role="group" aria-label={t("calligraphy.quick")}>
          {#each QUICK as q}
            <button class="chip" on:click={() => quick(q)}>{t(q.label)}</button>
          {/each}
        </div>

        <div class="field">
          <span>{t("calligraphy.font")}</span>
          <div class="fonts" role="radiogroup" aria-label={t("calligraphy.font")}>
            {#each fonts as f (f.id)}
              <button role="radio" aria-checked={spec.font === f.id} class:on={spec.font === f.id} on:click={() => pickFont(f.id)} title={f.labelAr}>
                <span class="sample" style="font-family: '{f.family}'">{f.labelAr}</span>
              </button>
            {/each}
          </div>
        </div>

        <div class="field">
          <span>{t("calligraphy.layout")}</span>
          <div class="row" role="radiogroup" aria-label={t("calligraphy.layout")}>
            {#each LAYOUTS as l}
              <button role="radio" aria-checked={spec.layout === l} class="chip" class:on={spec.layout === l} on:click={() => set("layout", l)}>{t(LAYOUT_LABEL[l])}</button>
            {/each}
          </div>
        </div>

        <div class="grid">
          <label>
            <span>{t("calligraphy.size")}: {spec.size}</span>
            <input type="range" min="10" max="100" step="5" value={spec.size} on:input={(e) => set("size", Number(e.currentTarget.value))} />
          </label>
          <label>
            <span>{t("calligraphy.angle")}: {spec.angle}°</span>
            <input type="range" min="-180" max="180" step="5" value={spec.angle} on:input={(e) => set("angle", Number(e.currentTarget.value))} />
          </label>
          <label>
            <span>{t("calligraphy.color")}</span>
            <select value={spec.color in NAMED_COLORS ? spec.color : "custom"} on:change={(e) => set("color", e.currentTarget.value === "custom" ? "#5d4037" : e.currentTarget.value)}>
              {#each Object.keys(NAMED_COLORS) as c}
                <option value={c}>{t(COLOR_LABEL[c])}</option>
              {/each}
              <option value="custom">#…</option>
            </select>
          </label>
          {#if !(spec.color in NAMED_COLORS)}
            <label>
              <span>#rrggbb</span>
              <input type="color" value={spec.color} on:change={(e) => set("color", e.currentTarget.value)} />
            </label>
          {/if}
          <label>
            <span>{t("calligraphy.frame")}</span>
            <select value={spec.frame} on:change={(e) => set("frame", e.currentTarget.value)}>
              <option value="">{t("calligraphy.frameNone")}</option>
              {#each frames as o}
                <option value={o.id}>{o.labelAr}</option>
              {/each}
            </select>
          </label>
        </div>

        {#if offered.length}
          <div class="field">
            <span>{t("calligraphy.features")}</span>
            <div class="row">
              {#each offered as tag}
                <button class="chip mono" aria-pressed={spec.features.includes(tag)} class:on={spec.features.includes(tag)} on:click={() => toggleFeature(tag)}>{tag}</button>
              {/each}
            </div>
          </div>
        {/if}

        <label>
          <span>{t("calligraphy.source")}</span>
          <input dir="rtl" value={spec.source} placeholder="quran الفاتحة:1" title={t("calligraphy.sourceHint")} on:input={(e) => set("source", e.currentTarget.value)} />
        </label>
        {#if check}
          <p class="check check-{check}">{t(checkLabel[check])}</p>
        {/if}

        {#if words.length > 1}
          <details class="adjust">
            <summary>{t("calligraphy.adjust")}</summary>
            <p class="hint">{t("calligraphy.adjustHint")}</p>
            <div class="row" role="radiogroup" aria-label={t("calligraphy.word")}>
              {#each words as w, i}
                <button role="radio" aria-checked={word === i} class="chip" class:on={word === i} class:adjusted={spec.adjust.some((a) => a.word === i)} on:click={() => (word = i)}>{w}</button>
              {/each}
            </div>
            <div class="row">
              <button class="chip" on:click={() => nudge(0, -0.1, 0)}>{t("calligraphy.moveUp")}</button>
              <button class="chip" on:click={() => nudge(0, 0.1, 0)}>{t("calligraphy.moveDown")}</button>
              <button class="chip" on:click={() => nudge(0.1, 0, 0)}>{t("calligraphy.moveRight")}</button>
              <button class="chip" on:click={() => nudge(-0.1, 0, 0)}>{t("calligraphy.moveLeft")}</button>
              <button class="chip" on:click={() => nudge(0, 0, 0.1)}>{t("calligraphy.bigger")}</button>
              <button class="chip" on:click={() => nudge(0, 0, -0.1)}>{t("calligraphy.smaller")}</button>
              <button class="chip" disabled={!current} on:click={resetWord}>{t("calligraphy.resetWord")}</button>
              <button class="chip" disabled={!spec.adjust.length} on:click={() => set("adjust", [])}>{t("calligraphy.resetAll")}</button>
            </div>
          </details>
        {/if}
      </div>

      <div class="preview-pane">
        <span class="caption">{t("calligraphy.preview")}</span>
        <div class="eq-preview calligraphy-preview">{@html preview}</div>
        {#if textOnly}
          <p class="hint">{t("calligraphy.asText")}</p>
        {:else if drawnAsText}
          <p class="hint">{t("calligraphy.loading")}</p>
        {/if}
      </div>
    </div>

    <div class="dialog-actions">
      <button class="btn-cancel" on:click={() => dispatch("close")}>{t("common.cancel")}</button>
      <button class="btn-insert" disabled={!spec.text.trim()} on:click={save}>{t(editing ? "calligraphy.update" : "calligraphy.insert")}</button>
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
    gap: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(18px);
    width: min(960px, 94vw);
    max-height: 90vh;
    overflow: auto;
  }
  h3 { margin: 0; }
  .body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 16px; }
  .controls { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  label, .field { display: flex; flex-direction: column; gap: 4px; color: var(--fg-muted); font-size: 0.85rem; }
  textarea, input:not([type="range"]):not([type="color"]), select {
    padding: 5px 8px;
    background: var(--bg-panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 6px;
    font: inherit;
    font-size: 1rem;
  }
  textarea { resize: vertical; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 4px; }
  .chip, .fonts button {
    padding: 3px 10px;
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 999px;
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .chip:hover, .fonts button:hover { background: var(--hover-tint); }
  .chip.on, .fonts button.on { background: var(--sel); box-shadow: var(--sel-edge); }
  .chip:disabled { opacity: 0.5; cursor: default; }
  .chip.mono { font-family: var(--font-mono); }
  .chip.adjusted { text-decoration: underline dotted; }
  .fonts { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 4px; }
  .fonts button { border-radius: 8px; padding: 4px 8px; }
  .sample { font-size: 1.2rem; line-height: 1.8; }
  .preview-pane { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .caption { color: var(--fg-muted); font-size: 0.85rem; }
  .calligraphy-preview {
    background: #fff;
    color: #1a1a1a;
    border-radius: 8px;
    min-height: 260px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
  }
  .calligraphy-preview :global(.calligraphy-block) { margin: 0; width: 100%; }
  .hint { margin: 0; color: var(--fg-muted); font-size: 0.8rem; }
  .check { margin: 0; font-size: 0.85rem; }
  .check-ok { color: var(--ok, #2e7d32); }
  .check-differs, .check-unknown { color: var(--warn); }
  .adjust summary { cursor: pointer; color: var(--fg); }
  .adjust { display: flex; flex-direction: column; gap: 6px; }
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
  @media (max-width: 760px) { .body { grid-template-columns: 1fr; } }
</style>
