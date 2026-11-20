<script lang="ts">
  /**
   * Editor mode (Phase 8.2): the note as one continuous, editable document —
   * a word processor on ProseMirror (src/lib/wysiwyg). Every change is written
   * back to the note as Markdown through $editorApi (so Writer mode's undo
   * sees it too); the word processor has its own undo/redo while you work here.
   */
  import { onMount, onDestroy, tick } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import { editorApi, noteContent, activeNoteId, bibEntries, fontSettings, ligatureSettings, digitStyle, activeDialog, symbolEditorRequest, hierarchy, currentBacklinks, pushHierarchySnapshot } from "$lib/stores";
  import PageHeader from "./PageHeader.svelte";
  import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
  import { getWorkspaceDir } from "$lib/fs";

  let workspaceDir = "";
  if (isTauri()) void getWorkspaceDir().then((d) => (workspaceDir = d)).catch(() => {});
  import MarginComments from "./MarginComments.svelte";
  import { inspectorTab, INSPECTOR_TABS } from "$lib/wysiwyg/store";
  import { focusWriting } from "$lib/writer";
  import { appMode } from "$lib/modes";
  import { spellingErrors } from "$lib/stores";
  import { addPageAfter } from "$lib/pages";
  import { saveHierarchy } from "$lib/fs";
  import { createId } from "$lib/utils";
  import { resolveWikiLink } from "$lib/backlinks";
  import type { TreeNode } from "$lib/stores";

  /** Every note in the project, by its name without ".md" (the “[[” picker). */
  function notesOf(nodes: TreeNode[]): { id: string; name: string }[] {
    const out: { id: string; name: string }[] = [];
    for (const n of nodes) {
      if (n.type === "note") out.push({ id: n.id, name: n.name.replace(/\.md$/i, "") });
      if (n.children) out.push(...notesOf(n.children));
    }
    return out;
  }
  import { documentFontStyle } from "$lib/preview-style";
  import { setMode } from "$lib/modes";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { bindingCommand, saveNow } from "$lib/editor/commands";
  import { WordProcessor, type WpInfo } from "$lib/wysiwyg/editor";
  import { wordProcessor, wpInfo, wpDocVersion } from "$lib/wysiwyg/store";
  import { suggestMode, reviewComments, saveComments, activeCommentId, startReview } from "$lib/review/review-workspace";
  import { anchorAll, createComment } from "$lib/review/comments";

  startReview();

  let host: HTMLDivElement;
  let wp: WordProcessor | null = null;
  let info: WpInfo | null = null;
  /** The Markdown the word processor last wrote, to tell its own changes from outside ones. */
  let lastWritten = "";
  let commentDraft: string | null = null;
  let commentRange: { from: number; to: number; text: string } | null = null;

  $: layoutKey = (() => {
    const v = parseFrontMatter($noteContent).meta.layout;
    return typeof v === "string" ? v : undefined;
  })();
  $: styles = resolveLayout($projectLayout, layoutKey).styles;
  $: paragraphStyles = styles.filter((s) => s.kind === "paragraph");
  $: characterStyles = styles.filter((s) => s.kind === "character");

  /** Write the word processor's Markdown into the note as one minimal edit. */
  function write(md: string) {
    lastWritten = md;
    const current = get(noteContent);
    if (md === current) return;
    let a = 0;
    while (a < md.length && a < current.length && md[a] === current[a]) a++;
    let b = 0;
    while (b < md.length - a && b < current.length - a && md[md.length - 1 - b] === current[current.length - 1 - b]) b++;
    get(editorApi)?.replaceRange(a, current.length - b, md.slice(a, md.length - b));
  }

  onMount(() => {
    const text = get(noteContent);
    lastWritten = text;
    wp = new WordProcessor(host, text, {
      bibEntries: get(bibEntries),
      digitStyle: () => get(digitStyle),
      onOpenDialog: (id) => activeDialog.set({ id }),
      onNewSymbol: () => symbolEditorRequest.set({}),
      notes: () => notesOf(get(hierarchy)),
      // a new page next to this one, linked from here (UE9)
      onNewPage: () => {
        const id = get(activeNoteId);
        if (!id) return null;
        const r = addPageAfter(get(hierarchy), id, createId(), t("page.newPage"));
        hierarchy.set(r.tree);
        pushHierarchySnapshot(r.tree);
        void saveHierarchy(r.tree).catch(() => {});
        return r.title;
      },
      folds: {
        load: () => {
          try {
            const v = JSON.parse(localStorage.getItem(`sw_folds:${get(activeNoteId)}`) ?? "[]");
            return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
          } catch {
            return [];
          }
        },
        save: (ids) => {
          try {
            localStorage.setItem(`sw_folds:${get(activeNoteId)}`, JSON.stringify(ids));
          } catch {
            /* storage unavailable: folds last for this session */
          }
        },
      },
      onOpenNote: (name) => {
        const id = resolveWikiLink(name, get(hierarchy));
        if (id) activeNoteId.set(id);
      },
      characterStyles: () => characterStyles.map((s) => ({ name: s.name, label: s.labelAr ?? s.name })),
      // images in rendered blocks load from the workspace (assets/…), as in the preview
      resolveAssets: (html) =>
        workspaceDir ? html.replace(/src="(assets\/[^"]+)"/g, (_m, path: string) => `src="${convertFileSrc(workspaceDir + "/" + path)}"`) : html,
      paragraphStyles: () => paragraphStyles.map((s) => ({ name: s.name, label: s.labelAr ?? s.name })),
      onComment: () => startComment(),
      onMarkdown: write,
      onInfo: (i) => {
        info = i;
        wpInfo.set(i);
      },
      onOpenSource: (pos) => {
        setMode("source");
        void tick().then(() => get(editorApi)?.revealPos(pos));
      },
      onKeydown: (e) => {
        const cmd = bindingCommand(e);
        if (cmd === "save") {
          wp?.flush();
          const api = get(editorApi);
          if (api) saveNow(api);
          return true;
        }
        if (cmd === "bold") return wp?.toggleMark("strong"), true;
        if (cmd === "italic") return wp?.toggleMark("em"), true;
        return false;
      },
      isSuggesting: () => get(suggestMode),
      onDocChange: () => wpDocVersion.update((n) => n + 1),
    });
    wordProcessor.set(wp);
    wp.focus();
  });

  onDestroy(() => {
    wp?.destroy(); // writes pending changes
    wordProcessor.set(null);
    wpInfo.set(null);
    wp = null;
  });

  /* ── Write view (UE10): focus mode, word count, spelling ── */
  $: focusOn = $focusWriting && $appMode === "write";
  $: wp?.setFocusMode(focusOn);
  $: wp?.setMisspelled($spellingErrors.map((e) => e.word));
  let words = 0;
  let wordTimer: ReturnType<typeof setTimeout> | undefined;
  $: $wpDocVersion, wp, (clearTimeout(wordTimer), (wordTimer = setTimeout(() => (words = wp?.wordCount() ?? 0), 400)));

  // citations are formatted and offered (“@”) from the project's current bibliography
  $: wp?.setBibEntries($bibEntries);

  // the note changed outside the word processor (another note, Writer, a fix from the checks)
  let shownNote: string | null = get(activeNoteId);
  $: if (wp && ($noteContent !== lastWritten || $activeNoteId !== shownNote)) {
    shownNote = $activeNoteId;
    lastWritten = $noteContent;
    wp.setMarkdown($noteContent);
  }

  /* ── comments: anchored in the document's plain text ── */
  function drawComments() {
    if (!wp) return;
    const text = wp.textIndex().text;
    const anchored = anchorAll(text, $reviewComments);
    // positions follow the text; not saved (re-anchored from the quote on load)
    if (JSON.stringify(anchored) !== JSON.stringify($reviewComments)) reviewComments.set(anchored);
    wp.setComments(
      anchored
        .filter((c) => !c.resolved && !c.detached)
        .map((c) => ({ from: c.from, to: c.to, active: c.id === $activeCommentId })),
    );
  }
  let commentTimer: ReturnType<typeof setTimeout> | undefined;
  $: $wpDocVersion, $reviewComments, $activeCommentId, (clearTimeout(commentTimer), (commentTimer = setTimeout(drawComments, 150)));

  function startComment() {
    commentRange = wp?.selectionText() ?? null;
    if (commentRange) commentDraft = "";
  }

  async function saveComment() {
    if (!wp || !commentRange || !commentDraft?.trim()) {
      commentDraft = null;
      return;
    }
    const text = wp.textIndex().text;
    const c = createComment(text, commentRange.from, commentRange.to, commentDraft.trim());
    commentDraft = null;
    commentRange = null;
    await saveComments([...get(reviewComments), c]);
    activeCommentId.set(c.id);
    wp.focus();
  }

  const headingValue = (i: WpInfo | null) => String(i?.headingLevel ?? 0);
</script>

<div class="wp" class:focus={focusOn} class:review={$appMode === "review"}>
  <div class="wp-toolbar" role="toolbar" dir="rtl">
    <button title={t("wp.undo")} disabled={!info?.canUndo} on:mousedown|preventDefault={() => wp?.undo()}>↶</button>
    <button title={t("wp.redo")} disabled={!info?.canRedo} on:mousedown|preventDefault={() => wp?.redo()}>↷</button>
    <span class="sep"></span>
    <select title={t("wp.heading", { level: "" })} value={headingValue(info)} on:change={(e) => wp?.setHeading(Number(e.currentTarget.value))}>
      <option value="0">{t("wp.body")}</option>
      {#each [1, 2, 3, 4] as l}<option value={String(l)}>{t("wp.heading", { level: l })}</option>{/each}
    </select>
    <select
      title={t("wp.paragraphStyle")}
      value={info?.paragraphStyle ?? ""}
      on:change={(e) => wp?.setParagraphStyle(e.currentTarget.value || null)}
    >
      <option value="">{t("wp.noStyle")}</option>
      {#each paragraphStyles as s}<option value={s.name}>{s.labelAr ?? s.name}</option>{/each}
    </select>
    <span class="sep"></span>
    <button class:on={info?.strong} title={t("wp.bold")} on:mousedown|preventDefault={() => wp?.toggleMark("strong")}><b>ع</b></button>
    <button class:on={info?.em} title={t("wp.italic")} on:mousedown|preventDefault={() => wp?.toggleMark("em")}><i>م</i></button>
    <!-- strike, character styles, link, clear and comment are in the toolbar over a selection (UE3) -->
    <span class="sep"></span>
    <button class:on={info?.list === "bullet"} title={t("wp.bullets")} on:mousedown|preventDefault={() => wp?.toggleList("bullet")}>•</button>
    <button class:on={info?.list === "ordered"} title={t("wp.numbers")} on:mousedown|preventDefault={() => wp?.toggleList("ordered")}>١.</button>
    <span class="sep"></span>
    <button title={t("wp.insertMath")} on:mousedown|preventDefault={() => wp?.insertMath()}>∑</button>
    <button title={t("wp.insertTable")} on:mousedown|preventDefault={() => wp?.insertTable()}>▦</button>
    {#if info?.inTable}
      <span class="table-tools" role="group" aria-label={t("wp.tableTools")}>
        <button title={t("wp.rowAbove")} on:mousedown|preventDefault={() => wp?.tableCommand("addRowBefore")}>↥</button>
        <button title={t("wp.rowBelow")} on:mousedown|preventDefault={() => wp?.tableCommand("addRowAfter")}>↧</button>
        <button title={t("wp.columnBefore")} on:mousedown|preventDefault={() => wp?.tableCommand("addColumnBefore")}>⇥</button>
        <button title={t("wp.columnAfter")} on:mousedown|preventDefault={() => wp?.tableCommand("addColumnAfter")}>⇤</button>
        <button title={t("wp.deleteRow")} on:mousedown|preventDefault={() => wp?.tableCommand("deleteRow")}>✕—</button>
        <button title={t("wp.deleteColumn")} on:mousedown|preventDefault={() => wp?.tableCommand("deleteColumn")}>✕|</button>
        <button title={t("wp.deleteTable")} on:mousedown|preventDefault={() => wp?.tableCommand("deleteTable")}>✕▦</button>
      </span>
    {/if}
    {#if commentDraft !== null}
      <span class="sep"></span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="comment-input"
        placeholder={t("editing.commentPrompt")}
        bind:value={commentDraft}
        autofocus
        on:keydown={(e) => {
          if (e.key === "Enter") saveComment();
          if (e.key === "Escape") commentDraft = null;
        }}
      />
      <button on:mousedown|preventDefault={saveComment}>{t("editing.add")}</button>
    {/if}
    <label class="suggest" title={t("review.suggestMode")}>
      <input type="checkbox" bind:checked={$suggestMode} />
      {t("wp.suggest")}
    </label>
    <!-- the inspector's tabs (VW4): a click opens or closes the side panel -->
    <span class="inspector-icons" role="group" aria-label={t("inspector.title")}>
      {#each INSPECTOR_TABS as [id, icon, label]}
        <button class:on={$inspectorTab === id} title={t(label)} on:click={() => ($inspectorTab = $inspectorTab === id ? null : id)}>{icon}</button>
      {/each}
    </span>
  </div>
  <div class="wp-scroller">
    <div class="wp-page" style={documentFontStyle($fontSettings, $ligatureSettings)} bind:this={host}>
      <!-- the page's path, icon and title (UE9); the editor's document follows -->
      <PageHeader onEnter={() => wp?.focus()} />
      {#if $appMode === "review" && host}<MarginComments page={host} />{/if}
    </div>
    {#if $currentBacklinks.length}
      <section class="linked-from" dir="rtl">
        <h4>{t("page.linkedFrom")}</h4>
        {#each $currentBacklinks as b (b.id)}
          <button on:click={() => activeNoteId.set(b.id)}>🔗 {b.name}</button>
        {/each}
      </section>
    {/if}
  </div>
  <!-- the Write view's status bar (UE10) -->
  <footer class="wp-status" dir="rtl">
    <span>{info?.headingLevel ? t("wp.heading", { level: info.headingLevel }) : t("wp.body")}{info?.paragraphStyle ? ` · ${info.paragraphStyle}` : ""}</span>
    <span>{t("wp.words", { count: words })}</span>
    <button class:on={$focusWriting} title={t("wp.focusMode")} on:click={() => ($focusWriting = !$focusWriting)}>◎</button>
  </footer>
</div>

<style>
  .wp {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: #f3f3f1;
  }
  .wp-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 3px;
    padding: 5px 10px;
    background: var(--bg-panel);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .wp-toolbar button,
  .wp-toolbar select {
    height: 28px;
    min-width: 28px;
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: 5px;
    background: transparent;
    color: var(--fg);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .wp-toolbar select { border-color: var(--border); background: var(--bg); }
  .wp-toolbar button:hover:not(:disabled) { background: var(--bg-hover); }
  .wp-toolbar button.on { background: var(--accent); color: #fff; }
  .wp-toolbar button:disabled, .wp-toolbar select:disabled { opacity: 0.4; cursor: default; }
  .sep { width: 1px; height: 20px; background: var(--border); margin: 0 3px; }
  .table-tools { display: inline-flex; gap: 2px; padding: 0 4px; border-radius: 6px; background: var(--bg-hover); }
  .suggest { display: flex; align-items: center; gap: 4px; font-size: 0.8rem; color: var(--fg-muted); margin-inline-start: auto; cursor: pointer; }
  .comment-input {
    width: 200px;
    height: 28px;
    padding: 0 8px;
    border: 1px solid var(--accent);
    border-radius: 5px;
    background: var(--bg);
    color: var(--fg);
    font: inherit;
  }
  .wp.focus .wp-toolbar { display: none; }
  /* Review (VW2): room for the comment cards beside the page */
  .wp.review .wp-scroller { padding-inline-end: 300px; }
  .inspector-icons { display: inline-flex; gap: 1px; margin-inline-start: 6px; padding-inline-start: 6px; border-inline-start: 1px solid var(--border); }
  .inspector-icons button { min-width: 26px; font-size: 0.8rem; }
  .wp-status { display: flex; align-items: center; gap: 14px; padding: 3px 12px; border-top: 1px solid var(--border); background: var(--bg-panel); color: var(--fg-muted); font-size: 0.75rem; flex-shrink: 0; }
  .wp-status button { margin-inline-start: auto; border: none; background: none; color: var(--fg-muted); cursor: pointer; font-size: 0.9rem; }
  .wp-status button.on { color: var(--accent); }
  .wp-scroller { flex: 1; min-height: 0; overflow-y: auto; padding: 24px 16px 80px; }
  .linked-from { max-width: 820px; margin: 14px auto 0; padding: 0 8px; color: var(--fg-muted); font-size: 0.85rem; }
  .linked-from h4 { margin: 0 0 6px; font-size: 0.8rem; }
  .linked-from button { display: block; padding: 3px 6px; border: none; background: none; color: var(--accent); font: inherit; cursor: pointer; text-align: start; }
  .wp-page {
    position: relative; /* the block handle is placed inside it */
    max-width: 820px;
    margin: 0 auto;
    background: #fff;
    color: #1a1a1a;
    box-shadow: 0 1px 6px rgba(0, 0, 0, 0.12);
    border-radius: 2px;
  }
</style>
