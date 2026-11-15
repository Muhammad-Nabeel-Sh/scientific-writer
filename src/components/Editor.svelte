<script lang="ts">
  /**
   * The note editor (X2): toolbar, CodeMirror core, insert bar and the dialog
   * host. Each part talks to the editor through $editorApi and opens dialogs
   * through the activeDialog store.
   */
  import EditorToolbar from "./EditorToolbar.svelte";
  import CodeEditor from "./CodeEditor.svelte";
  import EditorInsertBar from "./EditorInsertBar.svelte";
  import EditorDialogs from "./EditorDialogs.svelte";
</script>

<div class="editor-wrapper">
  <EditorToolbar />
  <EditorDialogs />
  <CodeEditor />
  <EditorInsertBar />
</div>

<style>
  .editor-wrapper {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
</style>
