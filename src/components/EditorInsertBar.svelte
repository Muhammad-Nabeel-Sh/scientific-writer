<script lang="ts">
  /** The insert bar under the editor: Quran, hadith, poetry, citation … (X2). */
  import { editorApi, activeDialog, symbolEditorRequest, type EditorDialog } from "$lib/stores";
  import { insertPoetry } from "$lib/editor/commands";
  import { t } from "$lib/i18n";

  $: api = $editorApi;

  function open(id: Exclude<EditorDialog["id"], "table-editor">) {
    activeDialog.set({ id });
  }
</script>

  <div class="bottom-bar">
    <button class="tb-quran" on:click={() => open('quran')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
        <line x1="8" y1="7" x2="16" y2="7" />
        <line x1="8" y1="11" x2="14" y2="11" />
        <line x1="8" y1="15" x2="12" y2="15" />
      </svg>
      <span>{t('insertBar.quran')}</span>
    </button>
    <button class="tb-quran" on:click={() => open('hadith')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
        <circle cx="10" cy="10" r="3" />
        <path d="M16 22c0-3.5-2.7-6-6-6s-6 2.5-6 6" />
      </svg>
      <span>{t('insertBar.hadith')}</span>
    </button>
    <span class="bar-div"></span>
    <button class="tb-quran" on:click={() => api && insertPoetry(api)}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
        <path d="M15 5l4 4" />
      </svg>
      <span>{t('insertBar.poetry')}</span>
    </button>
    <button class="tb-quran" on:click={() => open('citation')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
      <span>{t('insertBar.citation')}</span>
    </button>
    <button class="tb-quran" on:click={() => open('dictionary')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
        <circle cx="12" cy="10" r="3" />
        <path d="M12 13v4" />
        <path d="M10 17h4" />
      </svg>
      <span>{t('insertBar.dictionary')}</span>
    </button>
    <span class="bar-div"></span>
    <button class="tb-quran" on:click={() => open('code')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        ><polyline points="8 7 3 12 8 17" /><polyline
          points="16 7 21 12 16 17"
        /><line x1="14" y1="4" x2="10" y2="20" /></svg
      >
      <span>{t('insertBar.code')}</span>
    </button>
    <button class="tb-quran" on:click={() => open('equation')}>
      <svg
        xmlns="http://w3.org"
        viewBox="0 0 100 100"
        width="100%"
        height="100%"
      >
        <path
          d="M 25,20 L 75,20 L 75,30 L 40,30 L 60,50 L 40,70 L 75,70 L 75,80 L 25,80 L 25,75 L 50,50 L 25,25 Z"
          fill="currentColor"
        />
      </svg>
      <span>{t('insertBar.equation')}</span>
    </button>
    <button class="tb-quran" title={t('insertBar.customSymbol')} on:click={() => ($symbolEditorRequest = {})}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <line x1="12" y1="8" x2="12" y2="16" />
        <line x1="8" y1="12" x2="16" y2="12" />
      </svg>
      <span>{t('insertBar.symbol')}</span>
    </button>
    <button class="tb-quran" on:click={() => open('environment')}>
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <line x1="9" y1="3" x2="9" y2="21" />
        <line x1="15" y1="3" x2="15" y2="21" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="3" y1="15" x2="21" y2="15" />
      </svg>
      <span>{t('insertBar.environment')}</span>
    </button>
  </div>

<style>
  .bottom-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 5px 16px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    flex-shrink: 0;
    position: sticky;
    bottom: 0;
    background: var(--bg);
  }
  .tb-quran {
    background: transparent;
    border: none;
    color: var(--fg-muted);
    cursor: pointer;
    padding: 5px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 4px;
    transition: all 0.12s ease;
    font-size: 0.9rem;
    letter-spacing: 0.02em;
    font-weight: 700;
    font-family: "Amiri", serif;
  }
  .tb-quran:hover {
    background: rgba(255, 255, 255, 0.06);
    color: var(--accent);
  }
  .tb-quran:active {
    background: rgba(255, 255, 255, 0.1);
  }
  .tb-quran svg {
    width: 15px;
    height: 15px;
    color: var(--accent);
  }
  .bar-div {
    display: block;
    width: 1px;
    height: 18px;
    background: rgba(255, 255, 255, 0.07);
    margin: 0 5px;
    flex-shrink: 0;
  }
</style>
