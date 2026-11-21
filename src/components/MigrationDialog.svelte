<script lang="ts">
  /**
   * Convert the workspace's Markdown notes to documents (M7), or go back.
   * First a dry run (what will be converted, what stays protected), then the
   * conversion on the user's confirmation; the Markdown files are moved to
   * `.backups/`, never deleted.
   */
  import { createEventDispatcher, onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "$lib/i18n";
  import { dialogA11y } from "$lib/dialog-a11y";
  import { hierarchy, type TreeNode } from "$lib/stores";
  import { noteSaver } from "$lib/note-saver";
  import { getWorkspaceDir, workspaceFormat, workspaceIO, resetDocumentState } from "$lib/fs";
  import {
    planMigration,
    migrateWorkspace,
    restoreMarkdownWorkspace,
    migrationBackup,
    type MigrationReport,
  } from "$lib/document/migrate";

  const dispatch = createEventDispatcher<{ close: void; done: { path: string } }>();

  let format: "native" | "markdown" | null = null;
  let plan: MigrationReport | null = null;
  let result: MigrationReport | null = null;
  let backup: string | null = null;
  let busy = false;
  let error = "";
  let dir = "";

  function notesOf(nodes: TreeNode[]): { id: string; name: string }[] {
    const out: { id: string; name: string }[] = [];
    for (const n of nodes) {
      if (n.type === "note") out.push({ id: n.id, name: n.name.replace(/\.md$/i, "") });
      if (n.children) out.push(...notesOf(n.children));
    }
    return out;
  }

  onMount(async () => {
    try {
      dir = await getWorkspaceDir();
      format = await workspaceFormat();
      if (format === "markdown") plan = await planMigration(dir, notesOf(get(hierarchy)), workspaceIO());
      else backup = await migrationBackup(dir, workspaceIO());
    } catch (e) {
      error = String(e instanceof Error ? e.message : e);
    }
  });

  $: toConvert = plan ? plan.notes.filter((n) => !n.done && !n.error) : [];
  $: protectedCount = plan ? plan.notes.reduce((s, n) => s + n.protected.length, 0) : 0;
  $: protectedKinds = plan ? [...new Set(plan.notes.flatMap((n) => n.protected))] : [];
  $: comments = plan ? plan.notes.reduce((s, n) => s + n.comments, 0) : 0;
  $: unreadable = plan ? plan.notes.filter((n) => n.error) : [];

  async function convert() {
    if (busy || !plan) return;
    busy = true;
    error = "";
    try {
      await noteSaver.flush();
      result = await migrateWorkspace(dir, notesOf(get(hierarchy)), workspaceIO());
      resetDocumentState();
      format = "native";
    } catch (e) {
      error = String(e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  }

  async function restore() {
    if (busy || !confirm(t("migration.restoreConfirm"))) return;
    busy = true;
    error = "";
    try {
      await noteSaver.flush();
      result = await restoreMarkdownWorkspace(dir, notesOf(get(hierarchy)), workspaceIO());
      resetDocumentState();
      format = "markdown";
    } catch (e) {
      error = String(e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  }

  function close() {
    if (busy) return;
    // the notes are read again in their new format
    if (result) dispatch("done", { path: dir });
    dispatch("close");
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="overlay" on:click={close} role="presentation">
  <div class="dialog" on:click|stopPropagation role="dialog" tabindex="-1" dir="rtl" aria-labelledby="mig-title" use:dialogA11y={{ onClose: close }}>
    <div class="dialog-header">
      <h2 id="mig-title">{t("migration.title")}</h2>
      <button class="close-btn" on:click={close} disabled={busy} aria-label={t("common.close")}>✕</button>
    </div>
    <div class="dialog-body">
      {#if error}<div class="error-msg">{error}</div>{/if}
      {#if format === null && !error}
        <p>{t("migration.checking")}</p>
      {:else if result}
        <p>{t(format === "native" ? "migration.done" : "migration.restored", { count: result.migrated })}</p>
        {#if result.failed}<p class="warn">{t("migration.failed", { count: result.failed })}</p>
          <ul>{#each result.notes.filter((n) => n.error) as n}<li>{n.name}: {n.error}</li>{/each}</ul>{/if}
        {#if result.backupDir}<p class="muted">{t("migration.backupAt", { path: result.backupDir })}</p>{/if}
      {:else if format === "markdown" && plan}
        <p>{t("migration.intro")}</p>
        <ul class="facts">
          <li>{t("migration.notes", { count: toConvert.length })}</li>
          {#if comments}<li>{t("migration.comments", { count: comments })}</li>{/if}
          <li>
            {protectedCount ? t("migration.protected", { count: protectedCount, kinds: protectedKinds.join("، ") }) : t("migration.noProtected")}
          </li>
          {#if unreadable.length}<li class="warn">{t("migration.unreadable", { names: unreadable.map((n) => n.name).join("، ") })}</li>{/if}
        </ul>
        <p class="muted">{t("migration.safety")}</p>
      {:else if format === "native"}
        <p>{t("migration.alreadyNative")}</p>
        {#if backup}<p class="muted">{t("migration.restoreHint")}</p>{/if}
      {/if}
    </div>
    <div class="dialog-footer">
      {#if !result && format === "markdown" && plan}
        <button class="primary" on:click={convert} disabled={busy || toConvert.length === 0}>{busy ? t("migration.working") : t("migration.convert")}</button>
      {:else if !result && format === "native" && backup}
        <button on:click={restore} disabled={busy}>{busy ? t("migration.working") : t("migration.restore")}</button>
      {/if}
      <button on:click={close} disabled={busy}>{result ? t("common.close") : t("migration.cancel")}</button>
    </div>
  </div>
</div>

<style>
  .overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
  .dialog { background: var(--field); color: var(--fg); border: 1px solid var(--hairline); border-radius: 10px; width: min(92vw, 540px); max-height: 85vh; display: flex; flex-direction: column; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4); }
  .dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 0.9rem 1.1rem; border-bottom: 1px solid var(--hairline); }
  .dialog-header h2 { margin: 0; font-size: 1.05rem; }
  .close-btn { background: none; border: none; color: inherit; cursor: pointer; font-size: 1rem; }
  .dialog-body { padding: 0.9rem 1.1rem; overflow: auto; font-size: 0.9rem; line-height: 1.7; }
  .dialog-footer { display: flex; gap: 8px; justify-content: flex-start; padding: 0.8rem 1.1rem; border-top: 1px solid var(--hairline); }
  .dialog-footer button { padding: 6px 14px; border-radius: 6px; border: 1px solid var(--hairline); background: var(--btn-bg); color: inherit; cursor: pointer; }
  .dialog-footer button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .dialog-footer button:disabled { opacity: 0.6; cursor: default; }
  .facts { margin: 0.4rem 0; padding-inline-start: 1.2rem; }
  .muted { color: var(--fg-muted); font-size: 0.82rem; }
  .warn { color: var(--warn); }
  .error-msg { color: #ff8080; margin-bottom: 0.5rem; }
</style>
