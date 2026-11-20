<script lang="ts">
  import { createEventDispatcher, onMount } from "svelte";
  import { t, type MessageKey } from "$lib/i18n";

  const dispatch = createEventDispatcher<{ close: void }>();

  let visible = true;
  let fading = false;

  /**
   * One line per area. `text` (proper nouns, left to right) may link to `href`;
   * `note` is an Arabic remark from the catalogue, linked to `noteHref` if set.
   */
  const tech: { label: MessageKey; text: string; href?: string; note?: MessageKey; noteHref?: string }[] = [
    { label: "splash.labels.ui", text: "SvelteKit 2 · TypeScript · Vite 6" },
    { label: "splash.labels.editor", text: "ProseMirror · CodeMirror 6" },
    { label: "splash.labels.desktop", text: "Tauri v2 (Rust) · rusqlite · SQLite FTS5" },
    { label: "splash.labels.rendering", text: "markdown-it · KaTeX · highlight.js · DOMPurify" },
    { label: "splash.labels.mathFont", text: "Katib Math", note: "splash.notes.mathFont" },
    { label: "splash.labels.export", text: "LaTeX (XeLaTeX) · Typst · Pandoc" },
    { label: "splash.labels.search", text: "fuse.js · @umalqura/core" },
    {
      label: "splash.labels.spelling",
      text: "Hunspell · spellbook",
      note: "splash.notes.spelling",
      noteHref: "https://github.com/LibreOffice/dictionaries",
    },
    {
      label: "splash.labels.dictionaries",
      text: "arabic_lexicons",
      href: "https://github.com/wizsk/arabic_lexicons",
      note: "splash.notes.dictionaries",
    },
    {
      label: "splash.labels.hadith",
      text: "hadith-json",
      href: "https://github.com/spearkkk/hadith-json",
      note: "splash.notes.hadith",
    },
    { label: "splash.labels.quran", text: "Tanzil.net", href: "https://tanzil.net" },
  ];

  /** AI agents that helped build the app; Claude first. */
  const agents: { name: string; lead?: boolean }[] = [
    { name: "Claude", lead: true },
    { name: "OpenCode" },
    { name: "ChatGPT" },
    { name: "Qwen" },
    { name: "Gemini" },
  ];

  onMount(() => {
    const timer = setTimeout(() => {
      fading = true;
      setTimeout(() => {
        visible = false;
        dispatch("close");
      }, 500);
    }, 5000);
    return () => clearTimeout(timer);
  });

  function dismiss() {
    if (fading) return;
    fading = true;
    setTimeout(() => {
      visible = false;
      dispatch("close");
    }, 500);
  }
</script>

{#if visible}
  <!-- svelte-ignore a11y_no_static_element_interactions a11y_click_events_have_key_events -->
  <div
    class="splash-overlay"
    class:fading
    on:click={dismiss}
    on:keydown
    role="presentation"
  >
    <div class="splash-card" dir="rtl">
      <div class="badge">{t("splash.badge")}</div>

      <h1 class="title">{t("splash.title")}</h1>
      <p class="subtitle">Scientific Writer</p>
      <p class="tagline">{t("splash.tagline")}</p>
      <p class="features">{t("splash.features")}</p>

      <div class="divider"></div>

      <section>
        <h2>{t("splash.techHeading")}</h2>
        <div class="grid">
          {#each tech as row}
            <div class="item">
              <span class="label">{t(row.label)}:</span>
              <bdi dir="ltr">{#if row.href}<a href={row.href}>{row.text}</a>{:else}{row.text}{/if}</bdi>
              {#if row.note}
                <bdi class="note">{#if row.noteHref}<a href={row.noteHref}>{t(row.note)}</a>{:else}{t(row.note)}{/if}</bdi>
              {/if}
            </div>
          {/each}
        </div>
      </section>

      <div class="divider"></div>

      <section>
        <h2>{t("splash.aiHeading")}</h2>
        <div class="ai-grid" dir="ltr">
          {#each agents as agent}
            <span class="ai-badge" class:lead={agent.lead}>{agent.name}</span>
          {/each}
        </div>
      </section>

      <div class="divider"></div>

      <section class="credit-section">
        <p class="credit-line">{t("splash.credit.name")}</p>
        <p class="credit-sub">{t("splash.credit.role1")}</p>
        <p class="credit-sub">{t("splash.credit.role2")}</p>
      </section>

      <p class="dismiss-hint">{t("splash.dismiss")}</p>
    </div>
  </div>
{/if}

<style>
  .splash-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    transition: opacity 0.5s ease;
    opacity: 1;
  }
  .splash-overlay.fading {
    opacity: 0;
  }
  .splash-card {
    background: linear-gradient(145deg, #1a1a2e, #16213e);
    border: 1px solid #2a2a4e;
    border-radius: 16px;
    width: min(680px, 92vw);
    max-height: 90vh;
    overflow-y: auto;
    padding: 1.8rem 2rem 1.4rem;
    text-align: center;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  }
  .badge {
    display: inline-block;
    font-size: 0.7rem;
    background: rgba(100, 200, 100, 0.15);
    color: #6c6;
    padding: 3px 12px;
    border-radius: 20px;
    border: 1px solid rgba(100, 200, 100, 0.3);
    margin-bottom: 0.6rem;
  }
  .title {
    font-family: var(--font-serif, serif);
    font-size: 2rem;
    margin: 0;
    color: #e0e0e0;
    letter-spacing: 1px;
  }
  .subtitle {
    font-size: 0.9rem;
    color: var(--fg-muted, #888);
    margin: 0.2rem 0 0.5rem;
    font-family: var(--font-mono, monospace);
    letter-spacing: 2px;
  }
  .tagline {
    font-size: 0.95rem;
    color: #aaa;
    margin: 0 0 1rem;
  }
  .divider {
    height: 1px;
    background: linear-gradient(90deg, transparent, #3a3a5e, transparent);
    margin: 0.9rem 0;
  }
  section {
    margin-bottom: 0.5rem;
  }
  section h2 {
    font-size: 0.85rem;
    color: var(--accent, #58a6ff);
    margin: 0 0 0.8rem;
    font-weight: 600;
    letter-spacing: 1px;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 18px;
    text-align: right;
  }
  .item {
    font-size: 0.8rem;
    color: #bbb;
    line-height: 1.5;
  }
  .item .label {
    color: #888;
    margin-left: 8px;
    font-size: 0.75rem;
  }
  .item a {
    color: var(--accent, #58a6ff);
  }
  .ai-grid {
    display: flex;
    gap: 8px;
    justify-content: center;
    flex-wrap: wrap;
  }
  .ai-badge {
    padding: 4px 14px;
    border-radius: 20px;
    font-size: 0.8rem;
    background: rgba(200, 160, 255, 0.12);
    color: #c8a0ff;
    border: 1px solid rgba(200, 160, 255, 0.25);
  }
  .features {
    font-size: 0.8rem;
    color: #8f9bb3;
    margin: 0 0 0.5rem;
    line-height: 1.7;
  }
  .item .note {
    color: #888;
    font-size: 0.75rem;
    margin-inline-start: 6px;
  }
  /* Claude leads the list: Anthropic's warm clay tone */
  .ai-badge.lead {
    background: rgba(217, 119, 87, 0.18);
    color: #f0a585;
    border-color: rgba(217, 119, 87, 0.55);
    font-weight: 700;
  }
  .credit-section {
    margin-bottom: 0.3rem;
  }
  .credit-line {
    font-size: 1.1rem;
    font-weight: 600;
    color: #e0e0e0;
    margin: 0 0 0.3rem;
    font-family: var(--font-serif, serif);
  }
  .credit-sub {
    font-size: 0.75rem;
    color: #888;
    margin: 0.15rem 0;
  }
  .dismiss-hint {
    font-size: 0.7rem;
    color: #555;
    margin-top: 0.6rem;
  }
</style>
