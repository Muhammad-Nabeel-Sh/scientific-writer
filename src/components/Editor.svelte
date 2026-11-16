<script lang="ts">
  /**
   * The note editor (X2): toolbar, CodeMirror core, insert bar and the dialog
   * host. Each part talks to the editor through $editorApi and opens dialogs
   * through the activeDialog store. Focus writing (WR1) hides the toolbars;
   * the status bar (WR2) stays.
   */
  import EditorToolbar from "./EditorToolbar.svelte";
  import CodeEditor from "./CodeEditor.svelte";
  import EditorInsertBar from "./EditorInsertBar.svelte";
  import EditorDialogs from "./EditorDialogs.svelte";
  import WriterStatusBar from "./WriterStatusBar.svelte";
  import { focusWriting } from "$lib/writer";
  import { appMode } from "$lib/modes";

  $: focusOn = $focusWriting && $appMode === "writer";
</script>

<div class="editor-wrapper" class:focus={focusOn}>
  {#if !focusOn}<EditorToolbar />{/if}
  <EditorDialogs />
  <CodeEditor />
  <WriterStatusBar />
  {#if !focusOn}<EditorInsertBar />{/if}
</div>

<style>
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
