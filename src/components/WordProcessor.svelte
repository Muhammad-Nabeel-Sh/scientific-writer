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
  import { exportStatus, editorApi, noteContent, activeNoteId, bibEntries, fontSettings, ligatureSettings, digitStyle, activeDialog, symbolEditorRequest, hierarchy, currentBacklinks, pushHierarchySnapshot } from "$lib/stores";
  import PageHeader from "./PageHeader.svelte";
  import Icon from "./Icon.svelte";
  import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
  import { getWorkspaceDir, copyFileToAssets, listAssets } from "$lib/fs";

  let workspaceDir = "";
  // pictures wait for the folder: an address made before it would not load
  const workspaceReady: Promise<string> = isTauri()
    ? getWorkspaceDir().then((d) => (workspaceDir = d)).catch(() => "")
    : Promise.resolve("");
  async function resolveImage(src: string): Promise<string> {
    if (!/^assets\//.test(src)) return src;
    const dir = workspaceDir || (await workspaceReady);
    return dir ? convertFileSrc(`${dir}/${src}`) : src;
  }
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
  import { openDocumentFor, rememberDocument } from "$lib/document/cache";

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
    // the document behind this Markdown: saving writes it without parsing (M1)
    const id = get(activeNoteId);
    if (wp && id) {
      const { doc, sources } = wp.currentDocument();
      rememberDocument(id, doc, md, sources);
    }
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
      // a click on a calligraphy block edits it (CL5)
      onEditCalligraphy: (content, pos) => activeDialog.set({ id: "calligraphy", content, pos }),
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
      importImage,
      resolveImage,
      cropImage: (url, crop, done) => window.dispatchEvent(new CustomEvent("sw-crop-image", { detail: { url, crop, done } })),
      onMarkdown: write,
      documentFor: (md) => {
        const id = get(activeNoteId);
        return id ? openDocumentFor(id, md) : null;
      },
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
    window.addEventListener("sw-comment", startComment);
    window.addEventListener("sw-find", openFind);
  });

  onDestroy(() => {
    window.removeEventListener("sw-comment", startComment);
    window.removeEventListener("sw-find", openFind);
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


  /* ── pictures dropped or pasted: copied into the workspace's assets ── */
  async function importImage(file: File): Promise<string | null> {
    try {
      if (!isTauri()) throw new Error(t("document.needsDesktop"));
      const dir = workspaceDir || (await getWorkspaceDir());
      const ext = (file.name.match(/\.([A-Za-z0-9]{2,5})$/)?.[1] ?? file.type.split("/")[1]?.replace("+xml", "") ?? "png").toLowerCase();
      // a plain, safe name: the original's letters, or the time for a pasted screenshot
      const base = file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "image";
      const taken = new Set(await listAssets(dir).catch(() => [] as string[]));
      let name = `${base}.${ext}`;
      if (base === "image" || taken.has(name)) name = `${base}-${Date.now()}.${ext}`;
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const path = await copyFileToAssets(dir, name, bytes);
      exportStatus.set({ exporting: false, label: t("image.dropped", { name }) });
      setTimeout(() => exportStatus.set({ exporting: false, label: "" }), 2500);
      return path;
    } catch (e) {
      exportStatus.set({ exporting: false, label: "", error: t("image.importFailed", { error: e instanceof Error ? e.message : String(e) }) });
      setTimeout(() => exportStatus.set({ exporting: false, label: "" }), 6000);
      return null;
    }
  }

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

  /* ── find and replace (Ctrl+F / Ctrl+H, the ribbon) ── */
  let findOpen = false;
  let findReplace = false;
  let findQuery = "";
  let replaceText = "";
  let findExact = false;
  let findWhole = false;
  let replaced = 0;
  let findInput: HTMLInputElement;
  let findInfo = { count: 0, current: -1 };
  function runFind() {
    replaced = 0;
    findInfo = wp?.find(findQuery, { exact: findExact, wholeWord: findWhole }) ?? findInfo;
  }
  function openFind(e: Event) {
    const d = (e as CustomEvent<{ replace?: boolean; query?: string }>).detail ?? {};
    findOpen = true;
    findReplace = !!d.replace || findReplace;
    if (d.query && !d.query.includes("\n")) findQuery = d.query;
    void tick().then(() => {
      findInput?.focus();
      findInput?.select();
      if (findQuery) runFind();
    });
  }
  function closeFind() {
    findOpen = false;
    wp?.clearFind();
    wp?.focus();
  }
</script>

<div class="wp" class:focus={focusOn} class:review={$appMode === "review"}>
  <!-- the editor has no toolbar of its own: its commands are on the ribbon (redesign) -->
  {#if findOpen}
    <div class="find-bar glass-pop" dir="rtl" role="search" aria-label={t("find.title")}>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="find-input"
        bind:this={findInput}
        bind:value={findQuery}
        placeholder={t("find.find")}
        aria-label={t("find.find")}
        autofocus
        on:input={runFind}
        on:keydown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); findInfo = wp?.findStep(e.shiftKey ? -1 : 1) ?? findInfo; }
          if (e.key === "Escape") closeFind();
        }}
      />
      <span class="find-count">{findQuery ? (findInfo.count ? t("find.count", { current: findInfo.current + 1, count: findInfo.count }) : t("find.none")) : ""}</span>
      <button title={t("find.previous")} aria-label={t("find.previous")} on:mousedown|preventDefault={() => (findInfo = wp?.findStep(-1) ?? findInfo)}><Icon name="chevronUp" size={15} /></button>
      <button title={t("find.next")} aria-label={t("find.next")} on:mousedown|preventDefault={() => (findInfo = wp?.findStep(1) ?? findInfo)}><Icon name="chevronDown" size={15} /></button>
      <label class="find-opt" title={t("find.exactHint")}><input type="checkbox" bind:checked={findExact} on:change={runFind} />{t("find.exact")}</label>
      <label class="find-opt"><input type="checkbox" bind:checked={findWhole} on:change={runFind} />{t("find.whole")}</label>
      <button class="find-toggle" class:on={findReplace} title={t("find.replace")} aria-pressed={findReplace} on:mousedown|preventDefault={() => (findReplace = !findReplace)}>{t("find.replace")}</button>
      <button title={t("common.close")} aria-label={t("common.close")} on:mousedown|preventDefault={closeFind}><Icon name="close" size={15} /></button>
      {#if findReplace}
        <div class="find-row">
          <input class="find-input" bind:value={replaceText} placeholder={t("find.replaceWith")} aria-label={t("find.replaceWith")} on:keydown={(e) => { if (e.key === "Enter") { e.preventDefault(); findInfo = wp?.replaceOne(replaceText) ?? findInfo; } if (e.key === "Escape") closeFind(); }} />
          <button on:mousedown|preventDefault={() => (findInfo = wp?.replaceOne(replaceText) ?? findInfo)}>{t("find.replaceOne")}</button>
          <button class="primary" on:mousedown|preventDefault={() => { replaced = wp?.replaceEvery(replaceText) ?? 0; findInfo = { count: 0, current: -1 }; }}>{t("find.replaceAll")}</button>
          {#if replaced}<span class="find-count">{t("find.replaced", { count: replaced })}</span>{/if}
        </div>
      {/if}
    </div>
  {/if}
  {#if commentDraft !== null}
    <div class="comment-box glass-pop" dir="rtl">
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
      <button on:mousedown|preventDefault={() => (commentDraft = null)} aria-label={t("common.close")}><Icon name="close" size={16} /></button>
    </div>
  {/if}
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
</div>

<style>
  .find-bar { position: absolute; top: 10px; inset-inline-end: 24px; z-index: 31; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px; max-width: min(620px, 90%); font-family: var(--font-sans); }
  .find-bar button { height: 28px; padding: 0 9px; border: none; border-radius: 8px; background: var(--btn-bg); color: var(--fg); box-shadow: inset 0 0 0 1px var(--glass-edge); cursor: pointer; font: inherit; font-size: 0.8rem; display: inline-flex; align-items: center; }
  .find-bar button:hover { background: var(--hover-tint); }
  .find-bar button.on { background: var(--sel); box-shadow: var(--sel-edge); }
  .find-bar button.primary { background: var(--accent); color: #fff; box-shadow: none; }
  .find-input { width: 200px; height: 28px; padding: 0 8px; border: none; border-radius: 8px; background: var(--field); color: var(--fg); box-shadow: inset 0 0 0 1px var(--glass-edge); font: inherit; font-size: 0.85rem; }
  .find-input:focus { outline: none; box-shadow: inset 0 0 0 1px var(--accent); }
  .find-count { font-size: 0.75rem; color: var(--fg-muted); min-width: 52px; }
  .find-opt { display: inline-flex; align-items: center; gap: 3px; font-size: 0.75rem; color: var(--fg-muted); cursor: pointer; }
  .find-row { display: flex; align-items: center; gap: 6px; width: 100%; }
  .wp {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: transparent;
    position: relative;
  }
  .comment-box { position: absolute; top: 12px; inset-inline-start: 50%; transform: translateX(50%); z-index: 30; display: flex; gap: 6px; align-items: center; padding: 8px; }
  .comment-box button { height: 30px; padding: 0 10px; border: none; border-radius: 8px; background: var(--btn-bg); color: var(--fg); box-shadow: var(--raise-sm); cursor: pointer; font: inherit; display: inline-flex; align-items: center; }
  .comment-input {
    width: 260px;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--accent);
    border-radius: 5px;
    background: var(--bg);
    color: var(--fg);
    font: inherit;
  }
  /* the page zoom (U5), from the View tab or the status bar */
  .wp-page { zoom: var(--doc-zoom, 1); }
  /* Review (VW2): room for the comment cards beside the page */
  .wp.review .wp-scroller { padding-inline-end: 300px; }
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
    box-shadow: var(--paper-shadow);
    border-radius: 3px;
  }
</style>
