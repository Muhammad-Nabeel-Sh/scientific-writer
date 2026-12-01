<script lang="ts">
  /**
   * Dialog host for the editor (X2): one `activeDialog` store instead of a
   * boolean per dialog. Dialogs keep their props (insertAtCursor, appendText);
   * those go through $editorApi, or the word processor in Editor mode.
   * Mounted in App.svelte so dialogs show in every mode.
   */
  import { tick } from "svelte";
  import { editorApi, activeDialog, hierarchy, noteContent, spellingErrors, bibEntries } from "$lib/stores";
  import { dialogA11y } from "$lib/dialog-a11y";
  import { insertEnvironmentBlock } from "$lib/editor/commands";
  import { tableToMarkdown } from "$lib/table-utils";
  import { appMode, usesWordProcessor } from "$lib/modes";
  import { wordProcessor } from "$lib/wysiwyg/store";
  import { wordProcessorApi } from "$lib/wysiwyg/editor-api";
  import QuranDialog from "./QuranDialog.svelte";
  import HadithDialog from "./HadithDialog.svelte";
  import CitationDialog from "./CitationDialog.svelte";
  import EquationDialog from "./EquationDialog.svelte";
  import EnvironmentDialog from "./EnvironmentDialog.svelte";
  import DiacriticDialog from "./DiacriticDialog.svelte";
  import TafqitDialog from "./TafqitDialog.svelte";
  import DateDialog from "./DateDialog.svelte";
  import DictionaryDialog from "./DictionaryDialog.svelte";
  import CodeDialog from "./CodeDialog.svelte";
  import SpellCheckDialog from "./SpellCheckDialog.svelte";
  import TableEditor from "./TableEditor.svelte";
  import TypographySettings from "./TypographySettings.svelte";
  import CalligraphyDialog from "./CalligraphyDialog.svelte";
  import OrnamentGalleryDialog from "./OrnamentGalleryDialog.svelte";
  import FontImportDialog from "./FontImportDialog.svelte";

  $: dialog = $activeDialog;
  $: id = dialog?.id ?? null;
  $: bibKeys = $bibEntries.map((b) => b.key);

  // In Editor mode, dialogs insert at the word processor's caret (UE2)
  $: api = usesWordProcessor($appMode) && $wordProcessor ? wordProcessorApi($wordProcessor, $editorApi) : $editorApi;

  function close() {
    activeDialog.set(null);
    api?.focus();
  }

  const insertAtCursor = (text: string) => api?.insertAtCursor(text);
  const appendText = (text: string) => api?.appendText(text);
  const insertBlock = (type: string) => {
    if (api) insertEnvironmentBlock(api, type);
  };

  // TypographySettings closes itself through bind:show.
  let typographyShow = false;
  $: typographyShow = id === "typography";
  $: if (id === "typography" && !typographyShow) close();

  /* ── internal link dialog ── */
  let wikiLinkSearch = "";
  let wikiLinkInput: HTMLInputElement;

  $: flatNotes = (function collect(nodes: any[]): { id: string; name: string }[] {
    const result: { id: string; name: string }[] = [];
    for (const node of nodes) {
      if (node.type === "note") result.push({ id: node.id, name: node.name.replace(/\.md$/i, "") });
      if (node.children) result.push(...collect(node.children));
    }
    return result;
  })($hierarchy);

  $: filteredNotes = wikiLinkSearch
    ? flatNotes.filter((n) => n.name.toLowerCase().includes(wikiLinkSearch.toLowerCase()))
    : flatNotes;

  $: if (id === "wikilink") void tick().then(() => wikiLinkInput?.focus());

  function closeWikiLink() {
    wikiLinkSearch = "";
    close();
  }

  function insertWikiLink(name: string) {
    wikiLinkSearch = "";
    activeDialog.set(null);
    api?.insertAtCursor(`[[${name}]]`);
  }

  /* ── new table dialog ── */
  let tableRows = 3;
  let tableCols = 4;
  let tableLang: "arabic" | "english" = "arabic";
  let tableAlign: "left" | "center" | "right" = "left";

  function insertTable() {
    const isArabic = tableLang === "arabic";
    const h = isArabic ? "عنوان" : "Header";
    const c = isArabic ? "خلية" : "Cell";
    const sep = tableAlign === "left" ? ":---" : tableAlign === "center" ? ":---:" : "---:";
    const header = "| " + Array.from({ length: tableCols }, (_, i) => ` ${h} ${i + 1} `).join("|") + " |";
    const divider = "| " + Array.from({ length: tableCols }, () => sep).join(" | ") + " |";
    const rows = Array.from(
      { length: tableRows },
      (_, i) => "| " + Array.from({ length: tableCols }, (_, j) => ` ${c} ${i + 1}.${j + 1} `).join("|") + " |",
    ).join("\n");
    const captionLine = isArabic ? "جدول: " : "Table: ";
    activeDialog.set(null);
    api?.insertAtCursor("\n" + captionLine + "\n" + header + "\n" + divider + "\n" + rows + "\n");
  }
</script>

{#if id}
<div class="dialog-host" use:dialogA11y={{ onClose: close }}>
{#if id === "quran"}
  <QuranDialog on:close={close} {appendText} />
{:else if id === "hadith"}
  <HadithDialog on:close={close} {appendText} />
{:else if id === "citation"}
  <CitationDialog on:close={close} {insertAtCursor} />
{:else if id === "equation"}
  <EquationDialog on:close={close} {insertAtCursor} />
{:else if id === "environment"}
  <EnvironmentDialog on:close={close} {insertBlock} />
{:else if id === "diacritic"}
  <DiacriticDialog on:close={close} {insertAtCursor} />
{:else if id === "tafqit"}
  <TafqitDialog on:close={close} {insertAtCursor} />
{:else if id === "date"}
  <DateDialog on:close={close} {insertAtCursor} />
{:else if id === "typography"}
  <TypographySettings bind:show={typographyShow} />
{:else if id === "dictionary"}
  <DictionaryDialog on:close={close} {appendText} />
{:else if id === "code"}
  <CodeDialog on:close={close} {insertAtCursor} />
{:else if dialog?.id === "calligraphy"}
  <CalligraphyDialog
    content={dialog.content ?? ""}
    pos={dialog.pos}
    initialTab={dialog.tab ?? (dialog.blank ? "draw" : "content")}
    focus={dialog.focus}
    blank={!!dialog.blank}
    initialBrush={dialog.brush}
    noteContent={$noteContent}
    bibKeys={bibKeys}
    {insertAtCursor}
    updateAt={usesWordProcessor($appMode) && $wordProcessor ? (p, c) => $wordProcessor?.updateCalligraphy(p, c) ?? false : undefined}
    on:close={close}
  />
{:else if dialog?.id === "ornaments"}
  <OrnamentGalleryDialog initialCategory={dialog.category ?? "separator"} on:close={close} />
{:else if id === "fontImport"}
  <FontImportDialog on:close={close} />
{:else if id === "spellcheck"}
  <SpellCheckDialog
    text={api?.getValue() ?? $noteContent}
    on:close={close}
    on:checked={(e) => spellingErrors.set(e.detail)}
    on:replace={(e) => api?.replaceAll(e.detail.word, e.detail.replacement)}
  />
{:else if dialog?.id === "table-editor"}
  <TableEditor
    table={dialog.table}
    start={dialog.start}
    end={dialog.end}
    on:save={(e) => {
      const { table, start, end } = e.detail;
      activeDialog.set(null);
      api?.replaceRange(start, end, tableToMarkdown(table));
    }}
    on:cancel={close}
  />
{:else if id === "wikilink"}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="dialog-overlay"
      on:click={closeWikiLink}
      on:keydown
      role="presentation"
    >
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div
        class="dialog wiki-link-dialog"
        on:click|stopPropagation
        on:keydown
        role="dialog"
      >
        <h3>إدراج رابط داخلي</h3>
        <input
          bind:this={wikiLinkInput}
          type="text"
          class="wiki-search"
          placeholder="ابحث عن ملاحظة..."
          bind:value={wikiLinkSearch}
          on:keydown={(e) => {
            if (e.key === "Enter" && filteredNotes[0]) {
              e.preventDefault();
              insertWikiLink(filteredNotes[0].name);
            }
          }}
        />
        <div class="wiki-note-list">
          {#if filteredNotes.length === 0}
            <div class="empty-msg">لا توجد ملاحظات</div>
          {:else}
            {#each filteredNotes as note (note.id)}
              <button
                class="wiki-note-item"
                on:click={() => insertWikiLink(note.name)}
              >
                <svg
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  fill="none"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="link-icon"
                >
                  <path
                    d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"
                  />
                  <path
                    d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"
                  />
                </svg>
                <span>{note.name}</span>
              </button>
            {/each}
          {/if}
        </div>
        <div class="dialog-actions">
          <button
            class="btn-cancel"
            on:click={closeWikiLink}>إلغاء</button
          >
        </div>
      </div>
    </div>
{:else if id === "table"}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="dialog-overlay"
    on:click={close}
    on:keydown
    role="presentation"
  >
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="dialog"
      on:click|stopPropagation
      on:keydown={(e) => {
        if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          insertTable();
        }
      }}
      role="dialog"
    >
      <h3>إدراج جدول</h3>
      <label
        ><span>الصفوف</span><input
          type="number"
          bind:value={tableRows}
          min="1"
          max="30"
        /></label
      >
      <label
        ><span>الأعمدة</span><input
          type="number"
          bind:value={tableCols}
          min="1"
          max="20"
        /></label
      >
      <label
        ><span>اللغة</span>
        <select bind:value={tableLang}>
          <option value="arabic">عربية</option>
          <option value="english">English</option>
        </select>
      </label>
      <label
        ><span>محاذاة</span>
        <select bind:value={tableAlign}>
          <option value="left">يسار</option>
          <option value="center">وسط</option>
          <option value="right">يمين</option>
        </select>
      </label>
      <div class="dialog-actions">
        <button class="btn-cancel" on:click={close}
          >إلغاء</button
        >
        <button class="btn-insert" on:click={insertTable}>إدراج</button>
      </div>
    </div>
  </div>
{/if}
</div>
{/if}

<style>
  .dialog-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
  }
  .dialog {
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 1.5rem;
    min-width: 280px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  }
  .dialog h3 {
    margin: 0;
    font-size: 1.1rem;
  }
  .dialog label {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .dialog label span {
    min-width: 70px;
    font-size: 0.9rem;
  }
  .dialog input,
  .dialog select {
    flex: 1;
    background: var(--btn-bg);
    border: 1px solid var(--border);
    color: var(--fg);
    padding: 4px 8px;
    border-radius: 4px;
    font-family: inherit;
    font-size: 0.9rem;
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
  .dialog-actions button {
    padding: 6px 16px;
    border-radius: 6px;
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.9rem;
  }
  .btn-cancel {
    background: var(--btn-bg);
    color: var(--fg);
  }
  .btn-insert {
    background: var(--accent);
    color: #fff;
  }
  .btn-insert:hover {
    filter: brightness(1.15);
  }
  .btn-cancel:hover {
    background: var(--btn-bg);
  }
  .wiki-link-dialog {
    max-height: 400px;
    display: flex;
    flex-direction: column;
  }
  .wiki-search {
    background: var(--btn-bg);
    border: 1px solid var(--border);
    color: var(--fg);
    padding: 6px 10px;
    border-radius: 6px;
    font-family: inherit;
    font-size: 0.9rem;
    width: 100%;
    box-sizing: border-box;
  }
  .wiki-search:focus {
    outline: none;
    border-color: var(--accent);
  }
  .wiki-note-list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 8px;
    max-height: 250px;
  }
  .wiki-note-item {
    display: flex;
    align-items: center;
    gap: 8px;
    background: none;
    border: none;
    color: var(--fg);
    cursor: pointer;
    padding: 6px 10px;
    border-radius: 4px;
    font-family: inherit;
    font-size: 0.85rem;
    text-align: start;
    width: 100%;
    transition: background 0.15s;
  }
  .wiki-note-item:hover {
    background: var(--bg-hover);
  }
  .wiki-note-item .link-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--accent);
  }
  .wiki-note-item span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wiki-link-dialog .empty-msg {
    color: var(--fg-muted);
    font-size: 0.85rem;
    padding: 12px 10px;
    text-align: center;
  }
</style>
