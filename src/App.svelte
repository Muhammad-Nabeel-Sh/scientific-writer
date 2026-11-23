<script lang="ts">
  import {
    hierarchy, activeNoteId, noteContent, bibEntries, backlinksIndex, activeDialog,
    openTabs, activeTabId, openNoteTab, closeNoteTab, updateTabContent, renameTab,
    openTabList, pushHierarchySnapshot, undoHierarchy, redoHierarchy,
    recentWorkspaces, loadRecentWorkspaces, addRecentWorkspace,
    lastBackupTime, BACKUP_INTERVAL, exportStatus,
    loadKeybindings, keybindings, highlightTheme, noteLoading,
    symbolEditorRequest, editorApi,
  } from "$lib/stores";
  import { noteSaver, REFERENCES_ID } from "$lib/note-saver";
  import { installExternalLinkHandler } from "$lib/external-links";
  import { onMount } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { isTauri } from "@tauri-apps/api/core";
  import { initWorkspace, readNote, ensureBibliography, backupNote, clearWorkspaceCache, writeNote, saveHierarchy, isReadOnlyNote } from "$lib/fs";
  import { createId } from "$lib/utils";
  import { t } from "$lib/i18n";
  import TitleBar from "./components/TitleBar.svelte";
  import Ribbon from "./components/Ribbon.svelte";
  import Icon from "./components/Icon.svelte";
  import AppStatusBar from "./components/AppStatusBar.svelte";
  import CommandPalette from "./components/CommandPalette.svelte";
  import StartScreen from "./components/StartScreen.svelte";
  import FloatingPanel from "./components/FloatingPanel.svelte";
  import ParagraphFormat from "./components/ParagraphFormat.svelte";
  import { layoutWindows, closeLayout, type LayoutWindow } from "$lib/publish/store";
  import type { MessageKey } from "$lib/i18n";
  const LAYOUT_TITLES: Record<LayoutWindow, MessageKey> = {
    presets: "layoutWindows.presets",
    page: "layoutWindows.page",
    headers: "headers.title",
    title: "layoutWindows.title",
    preflight: "preflight.title",
  };
  import NewProjectDialog from "./components/NewProjectDialog.svelte";
  import SearchDialog from "./components/SearchDialog.svelte";
  import MigrationDialog from "./components/MigrationDialog.svelte";
  import ImageCropDialog from "./components/ImageCropDialog.svelte";
  type CropRequest = { url: string; crop: [number, number, number, number] | null; done: (c: [number, number, number, number] | null) => void };
  let cropRequest: CropRequest | null = null;
  import { zoomBy, zoomReset } from "$lib/ui/view-settings";
  import { inspectorTab, type InspectorTab } from "$lib/wysiwyg/store";

  /* ── the shell (U1–U6) ── */
  let showPalette = false;
  let showParagraph = false;
  /* the dialog host: dialogs asked for by the start screen, the File menu and the tree */
  let showNewProject = false;
  let newProjectTemplate = "";
  let showSearch = false;
  let showMigration = false;
  /** The left navigator's tab (U3): the pages, the outline, or links and statistics. */
  let navTab: "pages" | "outline" | "links" = "pages";
  try {
    const v = localStorage.getItem("sw_nav_tab");
    if (v === "pages" || v === "outline" || v === "links") navTab = v;
  } catch {
    /* storage unavailable */
  }
  function setNavTab(v: typeof navTab) {
    navTab = v;
    try {
      localStorage.setItem("sw_nav_tab", v);
    } catch {
      /* storage unavailable */
    }
  }
  const shellEvents: [string, (e: Event) => void][] = [
    ["sw-palette", () => (showPalette = true)],
    ["sw-paragraph-format", () => (showParagraph = true)],
    ["sw-new-project", (e) => {
      newProjectTemplate = String((e as CustomEvent<string | undefined>).detail ?? "");
      showNewProject = true;
    }],
    ["sw-search", () => (showSearch = true)],
    ["open-migration", () => (showMigration = true)],
    ["sw-crop-image", (e) => (cropRequest = (e as CustomEvent<CropRequest>).detail)],
    ["sw-about", () => (showSplash = true)],
    ["sw-assets", () => (showAssets = true)],
    ["sw-inspector", (e) => inspectorTab.set((e as CustomEvent<InspectorTab>).detail)],
  ];
  onMount(() => {
    for (const [n, f] of shellEvents) window.addEventListener(n, f);
    return () => {
      for (const [n, f] of shellEvents) window.removeEventListener(n, f);
    };
  });
  import { WELCOME_NOTE, WELCOME_SEEN_KEY, welcomeNode } from "$lib/welcome";
  import { parseBibTeX } from "$lib/bibliography";
  import { buildBacklinksIndex, updateBacklinksForNote } from "$lib/backlinks";
  import { registerExporter } from "$lib/publishing";
  import { DocxExporter } from "$lib/publishing/docx-exporter";
  import { MarkdownExporter } from "$lib/publishing/markdown-exporter";
  import { LatexExporter } from "$lib/publishing/latex-exporter";
  import { TypstExporter } from "$lib/publishing/typst-exporter";
  import { PdfExporter } from "$lib/publishing/pdf-exporter";
  import HierarchyTree from "./components/HierarchyTree.svelte";
  import Outline from "./components/Outline.svelte";
  import BacklinksPanel from "./components/BacklinksPanel.svelte";
  import Stats from "./components/Stats.svelte";
  import Editor from "./components/Editor.svelte";
  import Preview from "./components/Preview.svelte";
  import SplashScreen from "./components/SplashScreen.svelte";
  import EditorSidePanel from "./components/EditorSidePanel.svelte";
  import WordProcessor from "./components/WordProcessor.svelte";
  import EditorDialogs from "./components/EditorDialogs.svelte";
  import ShortcutSheet from "./components/ShortcutSheet.svelte";
  import PagedView from "./components/PagedView.svelte";
  import LayoutPanel from "./components/LayoutPanel.svelte";
  import { appMode, usesWordProcessor } from "$lib/modes";
  import { focusWriting, isFocusShortcut } from "$lib/writer";
  import QuickOpen from "./components/QuickOpen.svelte";
  import AssetsPanel from "./components/AssetsPanel.svelte";
  import SymbolEditorDialog from "./components/SymbolEditorDialog.svelte";
  import { reloadWorkspaceSymbols } from "$lib/math-workspace";
  import { reloadWorkspaceFonts } from "$lib/calligraphy-workspace";
  import { reloadProjectLayout } from "$lib/layout-workspace";

  let showSplash = true;
  let leftWidth = 280;
  let rightWidth = 400;
  let isDragging = false;
  let dragTarget = "";
  let startX = 0;
  let startWidth = 0;
  let showQuickOpen = false;
  let showAssets = false;

  // `npm run dev` serves the frontend to a normal browser, where the Tauri IPC
  // bridge does not exist. Detect it so the UI degrades gracefully instead of
  // throwing "cannot read invoke/metadata" on startup.
  const isTauriRuntime = typeof window !== "undefined" && isTauri();

  function setProportions() {
    const w = window.innerWidth - 12;
    leftWidth = w * 0.2;
    rightWidth = w * 0.4;
  }

  async function init(fromWorkspace?: string) {
    setProportions();
    loadRecentWorkspaces();
    loadKeybindings();

    if (!isTauriRuntime) {
      console.warn(
        "[app] Tauri runtime not detected. Run `npm run tauri dev` to open the desktop app.",
      );
      showSplash = false;
      return;
    }

    let data = await initWorkspace(fromWorkspace);
    data = await addWelcomePage(data);
    $hierarchy = data;
    pushHierarchySnapshot(data);
    const symbolProblems = await reloadWorkspaceSymbols();
    if (symbolProblems.length > 0) {
      console.warn('[math] math-symbols.json:', symbolProblems);
      $exportStatus = { exporting: false, label: '', error: `مشكلات في الرموز المخصصة: ${symbolProblems[0]}` };
      setTimeout(() => ($exportStatus = { exporting: false, label: '' }), 8000);
    }
    const fontProblems = await reloadWorkspaceFonts();
    if (fontProblems.length > 0) {
      console.warn('[calligraphy] calligraphy.json:', fontProblems);
      $exportStatus = { exporting: false, label: '', error: t('calligraphy.problems', { first: fontProblems[0] }) };
      setTimeout(() => ($exportStatus = { exporting: false, label: '' }), 8000);
    }
    const layoutProblems = await reloadProjectLayout();
    if (layoutProblems.length > 0) console.warn('[layout] layout.json:', layoutProblems);
    const bibContent = await ensureBibliography();
    $bibEntries = parseBibTeX(bibContent);
    $backlinksIndex = await buildBacklinksIndex(data);
    registerExporter(new DocxExporter());
    registerExporter(new MarkdownExporter());
    registerExporter(new LatexExporter());
    registerExporter(new TypstExporter());
    registerExporter(new PdfExporter());
    startAutoRecovery();
  }

  /**
   * First run (VW5): an empty workspace gets the "ابدأ هنا" page, once, and
   * opens on it. Never added again after the user deletes it.
   */
  async function addWelcomePage(data: typeof $hierarchy): Promise<typeof $hierarchy> {
    let created = false;
    try {
      created = localStorage.getItem(WELCOME_SEEN_KEY) === '1';
    } catch {
      created = true; // no storage: do not risk adding it on every start
    }
    if (created || data.length > 0) return data;
    const id = createId();
    try {
      await writeNote(id, WELCOME_NOTE);
      const next = [welcomeNode(id), ...data];
      await saveHierarchy(next);
      localStorage.setItem(WELCOME_SEEN_KEY, '1');
      queueMicrotask(() => ($activeNoteId = id));
      return next;
    } catch (e) {
      console.warn('[welcome] could not create the welcome page:', e);
      return data;
    }
  }

  /* ── Handle workspace reinit without page reload ── */
  function handleReinit(e: CustomEvent<{ path: string }>) {
    // Clear all stores
    $hierarchy = [];
    $activeNoteId = null;
    $noteContent = '';
    $bibEntries = [];
    $backlinksIndex = new Map();
    $openTabs = new Map();
    $activeTabId = null;
    prevContent = '';

    import('$lib/fs').then(mod => {
      mod.clearWorkspaceCache();
    }).then(() => {
      init(e.detail.path);
    });
  }

  /* ── Tab integration: open note in tab on selection ──
     Runs only when the active note id changes (not on hierarchy edits),
     prefers the open tab's in-memory text over disk, and writes pending
     saves first so the disk copy is current. The editor is read-only while
     loading so keystrokes cannot land in the wrong note. */
  $: loadActiveNote($activeNoteId);

  let loadSeq = 0;
  async function loadActiveNote(id: string | null) {
    const seq = ++loadSeq;
    if (!id || id === REFERENCES_ID) return;
    const tab = $openTabs.get(id);
    if (tab) {
      prevContent = tab.content;
      $noteContent = tab.content;
      $activeTabId = id;
      return;
    }
    $noteLoading = true;
    try {
      await noteSaver.flush();
      let c: string;
      try {
        c = await readNote(id);
      } catch (e) {
        // a damaged document file: never open (and so never overwrite) it
        console.error('[open]', e);
        if (seq !== loadSeq) return;
        $activeNoteId = null;
        exportStatus.set({ exporting: false, label: '', error: t('document.openFailed', { error: String(e instanceof Error ? e.message : e) }) });
        setTimeout(() => exportStatus.set({ exporting: false, label: '' }), 8000);
        return;
      }
      if (seq !== loadSeq) return; // user already moved on
      if (isReadOnlyNote(id)) {
        exportStatus.set({ exporting: false, label: '', error: t('document.readOnly') });
        setTimeout(() => exportStatus.set({ exporting: false, label: '' }), 8000);
      }
      const node = findNode($hierarchy, id);
      const name = node ? node.name.replace(/\.md$/i, '') : id;
      openNoteTab(id, name, c);
      prevContent = c;
      $noteContent = c;
    } finally {
      if (seq === loadSeq) $noteLoading = false;
    }
  }

  function findNode(nodes: any[], id: string): any {
    for (const n of nodes) {
      if (n.id === id) return n;
      if (n.children) { const f = findNode(n.children, id); if (f) return f; }
    }
    return null;
  }

  /* ── Sync editor content back to tab store ── */
  let prevContent = '';
  $: if ($noteContent !== prevContent && $activeNoteId && $activeNoteId !== '__references__') {
    prevContent = $noteContent;
    updateTabContent($activeNoteId, $noteContent);
    updateBacklinksForNote($backlinksIndex, $activeNoteId, $noteContent, $hierarchy);
    $backlinksIndex = $backlinksIndex;
  }

  /* ── Tab navigation ── */
  function switchToTab(id: string) {
    $activeNoteId = id;
    const tab = $openTabs.get(id);
    if (tab) { $noteContent = tab.content; }
  }

  function onCloseTab(id: string) {
    if (id === $activeNoteId) $activeNoteId = null;
    closeNoteTab(id);
  }

  /* ── Keyboard shortcuts ── */
  function handleGlobalKeydown(e: KeyboardEvent) {
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    // Focus writing (WR1, UE10): F11 in Write and Source; Ctrl+Alt+F in Source only
    // (in Write it inserts a footnote, as in Word). Esc leaves it when no dialog is open.
    if ((isFocusShortcut(e) && $appMode === 'source') || (e.key === 'F11' && ($appMode === 'source' || $appMode === 'write'))) {
      e.preventDefault();
      $focusWriting = !$focusWriting;
      return;
    }
    if (key === 'escape' && $focusWriting && ($appMode === 'source' || $appMode === 'write') && !$activeDialog && !e.defaultPrevented) {
      $focusWriting = false;
      return;
    }

    // the command palette (U6); Ctrl+K stays "link" as in Word
    if (ctrl && e.shiftKey && (key === 'p' || e.code === 'KeyP')) {
      e.preventDefault();
      showPalette = true;
      return;
    }
    // zoom (U5): Ctrl+= / Ctrl+- / Ctrl+0
    if (ctrl && !e.altKey && (key === '=' || key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) {
      e.preventDefault();
      zoomBy(0.1);
      return;
    }
    if (ctrl && !e.altKey && (key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract')) {
      e.preventDefault();
      zoomBy(-0.1);
      return;
    }
    if (ctrl && !e.altKey && !e.shiftKey && (key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
      e.preventDefault();
      zoomReset();
      return;
    }
    if (ctrl && key === 'p') {
      e.preventDefault();
      showQuickOpen = true;
      return;
    }
    if (ctrl && key === 'w') {
      e.preventDefault();
      if ($activeTabId) onCloseTab($activeTabId);
      return;
    }
    if (ctrl && key === 'n') {
      e.preventDefault();
      // Dispatched to HierarchyTree via a custom event
      window.dispatchEvent(new CustomEvent('add-note'));
      return;
    }
    if (ctrl && key === 'z' && e.shiftKey) {
      e.preventDefault();
      redoHierarchy();
      return;
    }
    if (ctrl && key === 'z' && !e.shiftKey) {
      // Let Editor handle its own undo; we handle hierarchy undo if no editor focus
      if (document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        undoHierarchy();
      }
      return;
    }
  }

  /* ── Auto-recovery (periodic backup) ── */
  let recoveryTimer: ReturnType<typeof setInterval>;
  function startAutoRecovery() {
    recoveryTimer = setInterval(async () => {
      if ($activeNoteId && $activeNoteId !== '__references__' && $noteContent.trim()) {
        await backupNote($activeNoteId, $noteContent);
      }
    }, BACKUP_INTERVAL);
  }

  /* ── References editor ── */
  async function openReferences() {
    $noteLoading = true;
    try {
      await noteSaver.flush();
      $activeNoteId = REFERENCES_ID;
      $noteContent = await ensureBibliography();
    } finally {
      $noteLoading = false;
    }
  }

  onMount(() => {
    const uninstallLinks = installExternalLinkHandler();
    let unlisten: (() => void) | undefined;
    let disposed = false;
    let closing = false;

    // Flush the debounced save queue before the window actually closes, so
    // keystrokes from the last 500 ms are never lost. The first close request
    // is cancelled; after flushing we close again and let the second pass
    // through (the flag prevents an infinite loop).
    if (isTauriRuntime) {
      getCurrentWindow()
        .onCloseRequested(async (event) => {
          if (closing) return;
          closing = true;
          event.preventDefault();
          try {
            await noteSaver.flush();
            await getCurrentWindow().close();
          } catch (e) {
            closing = false;
            console.error("[window] close after flush failed:", e);
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch((e) => console.error("[window] close handler:", e));
    }

    return () => {
      disposed = true;
      unlisten?.();
      uninstallLinks();
    };
  });

  function startDrag(e: MouseEvent, target: string) {
    isDragging = true;
    dragTarget = target;
    startX = e.clientX;
    startWidth = target === "left" ? leftWidth : rightWidth;
    document.body.style.cursor = "col-resize";
    document.addEventListener("mousemove", onDrag);
    document.addEventListener("mouseup", stopDrag);
  }

  function onDrag(e: MouseEvent) {
    if (!isDragging) return;
    const delta = e.clientX - startX;
    if (dragTarget === "left")
      leftWidth = Math.max(150, Math.min(600, startWidth + delta));
    else rightWidth = Math.max(200, Math.min(800, startWidth - delta));
  }

  function stopDrag() {
    isDragging = false;
    document.body.style.cursor = "";
    document.removeEventListener("mousemove", onDrag);
    document.removeEventListener("mouseup", stopDrag);
  }

  init();

  $: {
    if (typeof window !== 'undefined') {
      window.addEventListener('reinit-workspace', handleReinit as EventListener);
    }
  }

  const hlThemeModules: Record<string, { default: string }> = import.meta.glob(
    '/node_modules/highlight.js/styles/*.css',
    { eager: true, query: '?raw' },
  );

  let hlThemeStyleEl: HTMLStyleElement | null = null;

  $: if ($highlightTheme) {
    if (hlThemeStyleEl) hlThemeStyleEl.remove();
    const key = Object.keys(hlThemeModules).find(k => k.endsWith($highlightTheme + '.css'));
    if (key) {
      hlThemeStyleEl = document.createElement('style');
      hlThemeStyleEl.textContent = hlThemeModules[key].default;
      document.head.appendChild(hlThemeStyleEl);
    }
  }
</script>

<svelte:window on:keydown={handleGlobalKeydown} />

<div class="app-shell">
<TitleBar {switchToTab} {onCloseTab} />
{#if !($focusWriting && ($appMode === "source" || $appMode === "write"))}<Ribbon />{/if}
<div class="app-layout" class:focus-writing={$focusWriting && ($appMode === "source" || $appMode === "write")}>
  <aside class="panel left" style="width: {leftWidth}px;">
    <div class="nav-tabs" role="tablist" aria-label={t("navigator.label")} dir="rtl">
      <button role="tab" aria-selected={navTab === "pages"} class:on={navTab === "pages"} on:click={() => setNavTab("pages")}>{t("navigator.pages")}</button>
      <button role="tab" aria-selected={navTab === "outline"} class:on={navTab === "outline"} on:click={() => setNavTab("outline")}>{t("navigator.outline")}</button>
      <button role="tab" aria-selected={navTab === "links"} class:on={navTab === "links"} on:click={() => setNavTab("links")}>{t("navigator.links")}</button>
      <button class="nav-search" title={t("navigator.search")} aria-label={t("navigator.search")} on:click={() => window.dispatchEvent(new CustomEvent("sw-search"))}><Icon name="search" size={16} /></button>
    </div>
    <div class="nav-pane" class:hidden={navTab !== "pages"}>
    <HierarchyTree on:about={() => (showSplash = true)} on:undo={undoHierarchy} />
    <div class="refs-row">
      <button
        class="refs-btn"
        class:active={$activeNoteId === '__references__'}
        on:click={openReferences}
      >
        <svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
        <span>المراجع</span>
      </button>
      <button class="refs-btn" title="إدارة الملفات" on:click={() => (showAssets = !showAssets)}>
        <svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
        </svg>
        <span>الملفات</span>
      </button>
    </div>
    </div>
    <div class="nav-pane" class:hidden={navTab !== "outline"}><Outline /></div>
    <div class="nav-pane" class:hidden={navTab !== "links"}><BacklinksPanel /><Stats /></div>
  </aside>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="handle" on:mousedown={(e) => startDrag(e, "left")}></div>

  <!-- Phase 8 (F1): one workspace, three modes over the same note. The editor
       stays mounted in every mode (its state and undo history live there). -->
  <div class="workspace mode-{$appMode}">
    {#if !isTauriRuntime}
      <div
        class="runtime-warning"
        dir="rtl"
        style="padding:8px 12px;background:#3a2a12;border-bottom:1px solid #5a4020;color:#f0c674;font-size:0.85rem;text-align:center;"
      >
        هذا عرض للمتصفح فقط. شغّل <code style="direction:ltr;unicode-bidi:isolate;">npm run tauri dev</code> لفتح التطبيق المكتبي وتفعيل الملفات والقواميس.
      </div>
    {/if}
    {#if !$activeNoteId}<StartScreen />{/if}
    <div class="workspace-body" class:hidden={!$activeNoteId}>
      <main class="panel center">
        <Editor />
      </main>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="handle writer-only" on:mousedown={(e) => startDrag(e, "right")}></div>

      <aside class="panel right" style={$appMode === "source" ? `width: ${rightWidth}px;` : ""}>
        <Preview />
        {#if $appMode === "publish"}<PagedView />{/if}
      </aside>
      {#if usesWordProcessor($appMode)}
        <!-- Write and Review share one editor (it is not remounted between them) -->
        <WordProcessor />
      {/if}
    </div>
  </div>
</div>

<AppStatusBar />
</div>

{#if showPalette}<CommandPalette on:close={() => (showPalette = false)} />{/if}
<!-- floating windows (redesign): the inspector, page setup, paragraph formatting -->
<EditorSidePanel />
{#each $layoutWindows as w, i (w)}
  <FloatingPanel key={"layout-" + w} title={t(LAYOUT_TITLES[w])} width={w === "presets" ? 330 : 340} offset={50 + i * 36} on:close={() => closeLayout(w)}>
    <LayoutPanel section={w} />
  </FloatingPanel>
{/each}
{#if showParagraph}<ParagraphFormat on:close={() => (showParagraph = false)} />{/if}
<NewProjectDialog bind:show={showNewProject} template={newProjectTemplate} />
<SearchDialog bind:show={showSearch} />
{#if showMigration}
  <MigrationDialog
    on:close={() => (showMigration = false)}
    on:done={(e) => window.dispatchEvent(new CustomEvent("reinit-workspace", { detail: { path: e.detail.path } }))}
  />
{/if}

{#if cropRequest}
  <ImageCropDialog url={cropRequest.url} crop={cropRequest.crop} done={cropRequest.done} on:close={() => (cropRequest = null)} />
{/if}

<EditorDialogs />
<ShortcutSheet />

{#if showSplash}
  <SplashScreen on:close={() => (showSplash = false)} />
{/if}

{#if showQuickOpen}
  <QuickOpen on:close={() => { showQuickOpen = false; $editorApi?.focus(); }} on:navigate={(e) => { switchToTab(e.detail.id); }} />
{/if}

{#if showAssets}
  <AssetsPanel on:close={() => { showAssets = false; $editorApi?.focus(); }} />
{/if}

{#if $symbolEditorRequest}
  <SymbolEditorDialog />
{/if}

{#if $exportStatus.exporting || $exportStatus.label || $exportStatus.error}
  <div class="export-toast" class:error={!!$exportStatus.error} dir="rtl">
    {#if $exportStatus.exporting}
      <span class="spinner"></span>
    {/if}
    <span>{$exportStatus.label || $exportStatus.error || ''}</span>
  </div>
{/if}