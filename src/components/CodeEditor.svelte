<script lang="ts">
  /**
   * The note editor core (X1): CodeMirror 6, one EditorState (and so one
   * undo history) per note. Exposes itself as `$editorApi`.
   */
  import { onMount, onDestroy } from "svelte";
  import { EditorState } from "@codemirror/state";
  import { EditorView } from "@codemirror/view";
  import {
    noteContent,
    activeNoteId,
    noteLoading,
    editorApi,
    activeHeadingId,
    outlineItems,
    renderWarnings,
    spellingErrors,
  } from "$lib/stores";
  import { get } from "svelte/store";
  import { noteSaver } from "$lib/note-saver";
  import {
    createEditorApi,
    editorExtensions,
    readOnlyCompartment,
    focusCompartment,
    focusExtensions,
    applyDiagnostics,
    mathRangesOf,
  } from "$lib/editor/cm";
  import { mathDiagnostics, spellingDiagnostics } from "$lib/editor/diagnostics";
  import { runBinding } from "$lib/editor/commands";
  import { focusWriting, caretPos, editorTopPos } from "$lib/writer";
  import { appMode } from "$lib/modes";

  let host: HTMLDivElement;
  let view: EditorView | null = null;
  /** Saved editor states (text + selection + undo history) per note id. */
  const states = new Map<string, EditorState>();
  let currentId: string | null = null;

  function onChange(doc: string) {
    if (get(noteLoading)) return;
    noteContent.set(doc);
    const id = get(activeNoteId);
    if (id) noteSaver.schedule(id, doc);
  }

  function freshState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: editorExtensions(
        {
          onChange,
          onKeydown: (e) => (view ? runBinding(e, api!) : false),
          onCaret: (pos) => caretPos.set(pos),
        },
        get(noteLoading),
        focusOn,
      ),
    });
  }

  let api: ReturnType<typeof createEditorApi> | null = null;

  /** Keep the editor in step with the active note and its content. */
  function sync(id: string | null, content: string) {
    if (!view) return;
    if (id !== currentId) {
      if (currentId) states.set(currentId, view.state);
      currentId = id;
      const saved = id ? states.get(id) : undefined;
      view.setState(saved && saved.doc.toString() === content ? saved : freshState(content));
      setReadOnly(get(noteLoading));
      setFocus(focusOn); // a saved state keeps the focus setting it was saved with
      caretPos.set(view.state.selection.main.head);
      applyAllDiagnostics();
      return;
    }
    if (view.state.doc.toString() !== content) {
      // Content replaced from outside (note finished loading, references file …):
      // start a new history so undo cannot bring back another text.
      view.setState(freshState(content));
      setReadOnly(get(noteLoading));
    }
  }

  function setReadOnly(ro: boolean) {
    view?.dispatch({ effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(ro)) });
  }

  function applyAllDiagnostics() {
    if (!view) return;
    const text = view.state.doc.toString();
    applyDiagnostics(view, [
      ...mathDiagnostics(text, mathRangesOf(view.state), $renderWarnings),
      ...spellingDiagnostics(text, $spellingErrors),
    ]);
  }

  /* ── focus writing (WR1): only in Writer mode ── */
  let focusOn = false;
  $: focusOn = $focusWriting && $appMode === "source";
  function setFocus(on: boolean) {
    view?.dispatch({ effects: focusCompartment.reconfigure(focusExtensions(on)) });
  }
  $: setFocus(focusOn);

  /** The line at the top of the visible area (document-relative heights; padding-safe). */
  function topLine(v: EditorView) {
    return v.lineBlockAtHeight(v.scrollDOM.getBoundingClientRect().top - v.documentTop);
  }

  let scrollFrame = 0;
  function onScroll() {
    if (!view) return;
    // the preview follows the editor's scroll (WR3), once per frame
    if (!scrollFrame) {
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        if (!view) return;
        editorTopPos.set(topLine(view).from);
      });
    }
    const block = topLine(view);
    const line = view.state.doc.lineAt(block.from).number - 1;
    let nearest: string | null = null;
    for (const item of get(outlineItems)) {
      if (item.lineIndex <= line) nearest = item.id;
      else break;
    }
    activeHeadingId.set(nearest);
  }

  function onWorkspaceReinit() {
    // Note ids (e.g. "note-1") repeat across workspaces.
    states.clear();
  }

  onMount(() => {
    view = new EditorView({ state: freshState(get(noteContent)), parent: host });
    currentId = get(activeNoteId);
    api = createEditorApi(view);
    editorApi.set(api);
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("reinit-workspace", onWorkspaceReinit);
    view.focus();
  });

  onDestroy(() => {
    window.removeEventListener("reinit-workspace", onWorkspaceReinit);
    // A re-created editor may already have registered its own API.
    if (get(editorApi) === api) editorApi.set(null);
    view?.destroy();
    view = null;
  });

  $: sync($activeNoteId, $noteContent);
  $: setReadOnly($noteLoading);
  $: $renderWarnings, $spellingErrors, applyAllDiagnostics();
</script>

<div class="code-editor" bind:this={host}></div>

<style>
  .code-editor {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .code-editor :global(.cm-editor) {
    flex: 1;
    min-height: 0;
  }
  .code-editor :global(.cm-math-completion-preview) {
    font-size: 1.1rem;
  }
</style>
