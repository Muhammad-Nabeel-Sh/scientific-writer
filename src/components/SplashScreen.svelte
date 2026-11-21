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
  <div class="splash" class:fading on:click={dismiss} on:keydown role="presentation" dir="rtl">
    <div class="glow" aria-hidden="true"></div>
    <div class="stage">
      <header class="hero">
        <span class="badge">{t("splash.badge")}</span>
        <h1>{t("splash.title")}</h1>
        <p class="latin" dir="ltr">Scientific Writer</p>
        <p class="tagline">{t("splash.tagline")}</p>
        <ul class="features">
          {#each t("splash.features").split("·").map((f) => f.trim()).filter(Boolean) as f}<li>{f}</li>{/each}
        </ul>
      </header>

      <div class="cards">
        <section class="card">
          <h2>{t("splash.techHeading")}</h2>
          <dl>
            {#each tech as row}
              <div class="row">
                <dt>{t(row.label)}</dt>
                <dd>
                  <bdi dir="ltr">{#if row.href}<a href={row.href}>{row.text}</a>{:else}{row.text}{/if}</bdi>
                  {#if row.note}<span class="note">{#if row.noteHref}<a href={row.noteHref}>{t(row.note)}</a>{:else}{t(row.note)}{/if}</span>{/if}
                </dd>
              </div>
            {/each}
          </dl>
        </section>

        <div class="side">
          <section class="card">
            <h2>{t("splash.aiHeading")}</h2>
            <div class="agents" dir="ltr">
              {#each agents as agent}<span class="agent" class:lead={agent.lead}>{agent.name}</span>{/each}
            </div>
          </section>
          <section class="card credit">
            <p class="name">{t("splash.credit.name")}</p>
            <p>{t("splash.credit.role1")}</p>
            <p>{t("splash.credit.role2")}</p>
          </section>
        </div>
      </div>

      <p class="hint">{t("splash.dismiss")}</p>
    </div>
  </div>
{/if}

<style>
  .splash {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow-y: auto;
    padding: 32px 20px;
    background:
      radial-gradient(1100px 650px at 85% -10%, rgba(226, 74, 125, 0.28) 0%, transparent 60%),
      radial-gradient(900px 600px at -5% 110%, rgba(90, 110, 170, 0.3) 0%, transparent 55%),
      #14161b;
    color: #eceef2;
    font-family: var(--font-sans);
    transition: opacity 0.5s ease;
  }
  .splash.fading { opacity: 0; }
  .glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(600px 300px at 50% 18%, rgba(226, 74, 125, 0.12), transparent 70%); }
  .stage { position: relative; width: min(880px, 100%); display: flex; flex-direction: column; gap: 22px; animation: rise 0.7s ease both; }
  @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .stage { animation: none; } .splash { transition: none; } }

  .hero { text-align: center; }
  .badge { display: inline-block; padding: 3px 12px; border-radius: 999px; font-size: 0.72rem; color: #f6c3d5; background: rgba(226, 74, 125, 0.16); border: 1px solid rgba(226, 74, 125, 0.4); }
  h1 { margin: 14px 0 0; font-family: "Amiri", var(--font-serif); font-size: clamp(3rem, 8vw, 5.2rem); font-weight: 700; line-height: 1.15; letter-spacing: 0; background: linear-gradient(180deg, #ffffff 30%, #f2b8cc); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .latin { margin: 2px 0 0; font-size: 0.85rem; letter-spacing: 0.32em; color: #a0a5b0; font-family: system-ui, sans-serif; }
  .tagline { margin: 14px 0 0; font-size: 1.05rem; color: #d7d9df; }
  .features { list-style: none; padding: 0; margin: 16px auto 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; max-width: 720px; }
  .features li { padding: 5px 12px; border-radius: 999px; font-size: 0.8rem; color: #e2e4ea; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.11); backdrop-filter: blur(10px); }

  .cards { display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px; }
  .side { display: flex; flex-direction: column; gap: 14px; }
  .card { padding: 16px 18px; border-radius: 18px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: 0 12px 34px rgba(0, 0, 0, 0.3); backdrop-filter: blur(20px) saturate(150%); }
  h2 { margin: 0 0 10px; font-size: 0.85rem; font-weight: 600; color: #f2b8cc; }
  dl { margin: 0; display: flex; flex-direction: column; gap: 6px; }
  .row { display: grid; grid-template-columns: 7.5em 1fr; gap: 8px; font-size: 0.8rem; line-height: 1.6; }
  dt { color: #a0a5b0; }
  dd { margin: 0; color: #eceef2; }
  .note { margin-inline-start: 6px; color: #a0a5b0; font-size: 0.74rem; }
  a { color: inherit; text-decoration: underline; text-decoration-color: rgba(226, 74, 125, 0.6); text-underline-offset: 3px; }
  a:hover { color: #f6c3d5; }
  .agents { display: flex; flex-wrap: wrap; gap: 6px; }
  .agent { padding: 4px 11px; border-radius: 999px; font-size: 0.78rem; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.1); color: #d7d9df; }
  .agent.lead { background: rgba(226, 74, 125, 0.22); border-color: rgba(226, 74, 125, 0.55); color: #fff; }
  .credit p { margin: 0; font-size: 0.78rem; line-height: 1.7; color: #b9bdc6; }
  .credit .name { font-family: "Amiri", var(--font-serif); font-size: 1.2rem; color: #fff; margin-bottom: 4px; }
  .hint { text-align: center; margin: 0; font-size: 0.75rem; color: #7f8490; }
  @media (max-width: 720px) { .cards { grid-template-columns: 1fr; } }
</style>
