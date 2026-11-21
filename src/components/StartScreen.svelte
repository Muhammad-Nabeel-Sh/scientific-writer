<script lang="ts">
  /**
   * The start screen (U4), shown when no page is open: start a page or a
   * project from a template, import a file, reopen a recent workspace, or
   * reopen one of this workspace's pages.
   */
  import { t } from "$lib/i18n";
  import { hierarchy, activeNoteId, recentWorkspaces, type TreeNode } from "$lib/stores";
  import { getAllTemplates } from "$lib/templates";
  import Icon from "./Icon.svelte";

  const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

  function notesOf(nodes: TreeNode[]): TreeNode[] {
    const out: TreeNode[] = [];
    for (const n of nodes) {
      if (n.type === "note") out.push(n);
      if (n.children) out.push(...notesOf(n.children));
    }
    return out;
  }
  $: pages = notesOf($hierarchy).slice(0, 12);
  const templates = getAllTemplates();
</script>

<div class="start" dir="rtl">
  <h1>{t("start.title")}</h1>

  <section>
    <h2>{t("start.new")}</h2>
    <div class="cards">
      <button class="card primary" on:click={() => emit("add-note")}>
        <span class="ic"><Icon name="plus" size={30} /></span><span>{t("start.blank")}</span>
      </button>
      {#each templates as tpl (tpl.id)}
        <button class="card" on:click={() => emit("sw-new-project", tpl.id)} title={t("start.fromTemplate")}>
          <span class="ic"><Icon name="page" size={30} /></span><span>{tpl.name}</span>
        </button>
      {/each}
      <button class="card" on:click={() => emit("sw-import")}>
        <span class="ic"><Icon name="import" size={30} /></span><span>{t("start.import")}</span>
      </button>
    </div>
  </section>

  {#if pages.length}
    <section>
      <h2>{t("start.pages")}</h2>
      <ul class="list">
        {#each pages as p (p.id)}
          <li><button on:click={() => activeNoteId.set(p.id)}><Icon name="page" size={16} /><span>{p.name.replace(/\.md$/i, "")}</span></button></li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if $recentWorkspaces.length}
    <section>
      <h2>{t("start.workspaces")}</h2>
      <ul class="list">
        {#each $recentWorkspaces as w (w.path)}
          <li><button title={w.path} on:click={() => emit("sw-switch-workspace", w.path)}><Icon name="folder" size={16} /><span>{w.label}</span></button></li>
        {/each}
      </ul>
      <button class="link" on:click={() => emit("sw-open-workspace")}>{t("start.openWorkspace")}</button>
    </section>
  {/if}
</div>

<style>
  .start { flex: 1; overflow-y: auto; padding: 44px 52px; color: var(--fg); font-family: var(--font-sans); }
  h1 { font-size: 1.7rem; margin: 0 0 6px; font-weight: 600; }
  h2 { font-size: 0.95rem; color: var(--fg-muted); margin: 30px 0 12px; font-weight: 500; }
  .cards { display: flex; flex-wrap: wrap; gap: 16px; }
  .card { width: 150px; height: 120px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; border: none; border-radius: 18px; background: var(--btn-bg); color: inherit; box-shadow: var(--raise-sm); cursor: pointer; font: inherit; font-size: 0.88rem; padding: 10px; text-align: center; transition: box-shadow 0.15s; }
  .card:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .card:active { background: var(--sel); color: var(--sel-fg); box-shadow: var(--sel-edge); }
  .card:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .card.primary { box-shadow: var(--sel-edge); }
  .card.primary .ic { color: var(--accent); }
  .ic { color: var(--fg-muted); display: inline-flex; }
  .list { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
  .list button, .link { width: 100%; display: flex; align-items: center; gap: 8px; text-align: start; padding: 8px 12px; border: none; border-radius: 12px; background: var(--btn-bg); color: inherit; box-shadow: var(--raise-sm); cursor: pointer; font: inherit; font-size: 0.88rem; overflow: hidden; white-space: nowrap; }
  .list button span { overflow: hidden; text-overflow: ellipsis; }
  .list button:hover, .link:hover { background: var(--hover-tint); box-shadow: var(--hover-edge); }
  .link { width: auto; display: inline-flex; margin-top: 12px; }
  @media (prefers-reduced-motion: reduce) { .card { transition: none; } }
</style>
