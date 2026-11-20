<script lang="ts">
  /**
   * Above the page (UE9): breadcrumbs (the folders above this note), the
   * page's icon, and its title — editing the title renames the note.
   */
  import { t } from "$lib/i18n";
  import { hierarchy, activeNoteId, renameTab, pushHierarchySnapshot } from "$lib/stores";
  import { saveHierarchy } from "$lib/fs";
  import { pathTo, pageTitle, renamePage, setPageIcon } from "$lib/pages";
  import { openMenu } from "$lib/wysiwyg/popup-list";

  export let onEnter: () => void = () => {};

  const ICONS = ["📄", "📘", "📗", "📙", "📝", "📐", "🧮", "🔬", "🕌", "📜", "🖋️", "📚", "⭐", "💡", "📌"];

  $: path = $activeNoteId ? pathTo($hierarchy, $activeNoteId) : null;
  $: node = path?.at(-1) ?? null;
  $: crumbs = path?.slice(0, -1) ?? [];
  $: title = node ? pageTitle(node) : "";

  let titleEl: HTMLElement;

  function commit(tree: typeof $hierarchy | null) {
    if (!tree) return;
    $hierarchy = tree;
    pushHierarchySnapshot(tree);
    void saveHierarchy(tree).catch(() => {
      /* browser preview: no workspace */
    });
  }

  function saveTitle() {
    if (!node) return;
    const text = titleEl.textContent ?? "";
    const next = renamePage($hierarchy, node.id, text);
    if (next) {
      commit(next);
      renameTab(node.id, `${text.trim()}.md`);
    } else titleEl.textContent = title; // empty or unchanged
  }

  function chooseIcon(e: MouseEvent) {
    if (!node) return;
    const id = node.id;
    openMenu(
      [
        ...ICONS.map((icon) => ({ id: icon, label: icon, checked: node?.icon === icon, run: () => commit(setPageIcon($hierarchy, id, icon)) })),
        { id: "none", label: t("page.noIcon"), run: () => commit(setPageIcon($hierarchy, id, "")) },
      ],
      (e.currentTarget as HTMLElement).getBoundingClientRect(),
      () => {},
    );
  }
</script>

{#if node}
  <header class="page-header" dir="rtl">
    {#if crumbs.length}
      <nav class="crumbs" aria-label={t("page.path")}>
        {#each crumbs as c, i}<span>{c.icon ?? ""}{pageTitle(c)}</span>{#if i < crumbs.length - 1}<span class="sep">‹</span>{/if}{/each}
      </nav>
    {/if}
    <button class="icon" class:empty={!node.icon} title={t("page.icon")} on:click={chooseIcon}>{node.icon ?? "＋"}</button>
    <div
      class="title"
      contenteditable="true"
      spellcheck="false"
      role="textbox"
      tabindex="0"
      aria-label={t("page.title")}
      bind:this={titleEl}
      on:blur={saveTitle}
      on:keydown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveTitle();
          onEnter();
        } else if (e.key === "Escape") {
          titleEl.textContent = title;
          titleEl.blur();
        }
      }}
    >{title}</div>
  </header>
{/if}

<style>
  .page-header { padding: 40px 72px 0; color: #1a1a1a; }
  .crumbs { font-size: 0.8rem; color: #888; margin-bottom: 10px; display: flex; gap: 6px; flex-wrap: wrap; }
  .sep { opacity: 0.6; }
  .icon { font-size: 2.2rem; line-height: 1; padding: 2px 4px; border: none; background: none; cursor: pointer; border-radius: 6px; }
  .icon.empty { font-size: 1rem; color: #bbb; opacity: 0; }
  .page-header:hover .icon.empty { opacity: 1; }
  .icon:hover { background: #f0f0ee; }
  .title { margin: 6px 0 0; font-size: 2rem; font-weight: 700; outline: none; border-bottom: 1px solid transparent; }
  .title:focus { border-bottom-color: #e0e0e0; }
</style>
