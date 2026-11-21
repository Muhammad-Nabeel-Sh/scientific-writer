<script lang="ts">
  /**
   * The note editor (X2): toolbar, CodeMirror core and insert bar (the dialog
   * host is in App.svelte, so dialogs work in every mode). Each part talks to the editor through $editorApi and opens dialogs
   * through the activeDialog store. Focus writing (WR1) hides the toolbars;
   * the status bar (WR2) stays.
   */
  import CodeEditor from "./CodeEditor.svelte";
  import WriterStatusBar from "./WriterStatusBar.svelte";
  import { focusWriting } from "$lib/writer";
  import { appMode } from "$lib/modes";
  import { t } from "$lib/i18n";
  import { workspaceFormat } from "$lib/fs";

  /** In a native workspace the text here is the document's Markdown (M6): say so, once per session. */
  let native = false;
  void workspaceFormat().then((f) => (native = f === "native")).catch(() => {});
  let noteHidden = false;
  try {
    noteHidden = sessionStorage.getItem("sw_md_note") === "1";
  } catch {
    /* storage unavailable */
  }
  function hideNote() {
    noteHidden = true;
    try {
      sessionStorage.setItem("sw_md_note", "1");
    } catch {
      /* storage unavailable */
    }
  }

  $: focusOn = $focusWriting && $appMode === "source";
</script>

<div class="editor-wrapper" class:focus={focusOn}>
  {#if native && !noteHidden && !focusOn}
    <div class="md-note" dir="rtl">
      <span>{t("document.markdownViewNote")}</span>
      <button on:click={hideNote} aria-label={t("common.close")}>✕</button>
    </div>
  {/if}
  <CodeEditor />
  <WriterStatusBar />
</div>

<style>
  .md-note { display: flex; gap: 8px; align-items: center; padding: 4px 10px; font-size: 0.78rem; color: var(--fg); background: var(--field); border-bottom: 1px solid var(--hairline); }
  .md-note span { flex: 1; }
  .md-note button { background: none; border: none; color: inherit; cursor: pointer; }
  .editor-wrapper {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  /* focus writing: a centred column of text */
  .editor-wrapper.focus {
    max-width: 780px;
    margin: 0 auto;
    width: 100%;
  }
</style>
