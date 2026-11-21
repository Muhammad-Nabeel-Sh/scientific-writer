<script lang="ts">
  /** Publish — preflight (PB7): what to fix before printing; run on demand, from the paged view's facts. */
  import { t, type MessageKey } from "$lib/i18n";
  import { previewRef, renderWarnings, noteContent, fontSettings } from "$lib/stores";
  import { paged } from "$lib/publish/store";
  import { preflight, type PreflightIssue, type PreflightKind } from "$lib/publish/preflight";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { pageOfBlock } from "$lib/publish/paginate";

  const MM = 96 / 25.4;
  let issues: PreflightIssue[] | null = null;

  /** A font is available when text set in it measures differently from the fallbacks. */
  function fontAvailable(family: string): boolean {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return true;
    const sample = "أبجد هوز حطي abcdefgh 0123";
    return ["monospace", "serif"].some((fallback) => {
      ctx.font = `48px ${fallback}`;
      const base = ctx.measureText(sample).width;
      ctx.font = `48px "${family}", ${fallback}`;
      return ctx.measureText(sample).width !== base;
    });
  }

  function run() {
    const p = $paged;
    const root = $previewRef;
    if (!p || !root) return;
    const meta = parseFrontMatter($noteContent).meta;
    const resolved = resolveLayout($projectLayout, typeof meta.layout === "string" ? meta.layout : undefined);
    const blocks = [...root.children].filter((e) => e.classList.contains("pv-block"));
    const fonts = [...new Set([$fontSettings.family, ...resolved.styles.map((s) => s.font).filter((f): f is string => !!f)])];
    issues = preflight(
      {
        // page numbers as printed: the cover and contents pages come first
        pageCount: p.pages.length + p.front,
        overfullPages: p.overfull.map((i) => pageOfBlock(p.pages, i) + 1 + p.front),
        blankPages: p.pages.flatMap((pg, i) => (pg.blank ? [i + 1 + p.front] : [])),
        references: $renderWarnings.filter((w) => w.kind === "ref" || w.kind === "citation").map((w) => w.message),
        images: [...root.querySelectorAll("img")].map((img) => {
          const wrapper = img.closest(".pv-block");
          const index = wrapper ? blocks.indexOf(wrapper) : -1;
          return {
            src: img.getAttribute("src")?.split("/").pop() ?? "",
            naturalWidth: img.naturalWidth,
            placedMm: img.getBoundingClientRect().width / MM,
            page: index >= 0 ? pageOfBlock(p.pages, index) + 1 + p.front : undefined,
          };
        }),
        fonts: fonts.map((family) => ({ family, available: fontAvailable(family) })),
        booklet: resolved.preset.id === "booklet-a5",
      },
      (kind: PreflightKind, data) => t(`preflight.${kind}` as MessageKey, data),
    );
  }
</script>

<button class="run" disabled={!$paged} on:click={run}>{t("preflight.run")}</button>
{#if issues}
  {#if issues.length === 0}
    <p class="ok">{t("preflight.none")}</p>
  {:else}
    {#each issues as i}
      <div class="issue {i.severity}">{i.detail}</div>
    {/each}
  {/if}
{/if}

<style>
  .run { width: 100%; padding: 5px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--fg); font: inherit; font-size: 0.8rem; cursor: pointer; }
  .ok { font-size: 0.78rem; color: #66bb6a; }
  .issue { margin-top: 5px; padding: 4px 8px; border-inline-start: 3px solid var(--warn); border-radius: 3px; background: var(--bg); font-size: 0.76rem; }
  .issue.error { border-inline-start-color: #ef5350; }
</style>
