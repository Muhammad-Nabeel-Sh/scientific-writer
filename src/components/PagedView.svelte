<script lang="ts">
  /**
   * The Publish view's pages (PB2/PB3/PB4): the preview renders the note at
   * the page's width (the "galley", hidden here); its blocks are measured and
   * cut into pages (src/lib/publish/paginate.ts); each page shows copies of
   * its blocks — only for pages near the screen, so long books stay light —
   * with its running head, page number and its own footnotes at the bottom.
   */
  import { onDestroy, tick } from "svelte";
  import { t } from "$lib/i18n";
  import { previewRef, noteContent, kashidaConfig } from "$lib/stores";
  import { previewRendered } from "$lib/modes";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout, formatPageNumber, paperSize } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { applyKashida } from "$lib/kashida";
  import { paginate, pageOfBlock, type BlockBox, type Page } from "$lib/publish/paginate";
  import { paged, pagedReveal } from "$lib/publish/store";
  import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
  import { getWorkspaceDir } from "$lib/fs";

  const MM = 96 / 25.4; // px per mm

  let mode: "pages" | "spreads" | "thumbs" = "pages";
  $: meta = parseFrontMatter($noteContent).meta;
  $: layout = resolveLayout($projectLayout, typeof meta.layout === "string" ? meta.layout : undefined).page;
  $: size = paperSize(layout);
  $: pageW = size.width * MM;
  $: pageH = size.height * MM;

  let blocks: HTMLElement[] = [];
  let typeset = "";

  let container: HTMLElement;
  // a request that comes after the pages are cut is served at once
  $: if ($pagedReveal !== null && pages.length && container) void tick().then(reveal);

  /** Scroll the panel (only it) to the page holding the source position a view switch left. */
  function reveal() {
    const pos = $pagedReveal;
    if (pos === null || !container) return;
    pagedReveal.set(null);
    const index = blocks.findIndex((b) => pos >= Number(b.dataset.srcFrom) && pos <= Number(b.dataset.srcTo));
    if (index < 0) return;
    const page = container.querySelectorAll<HTMLElement>(".paged-page:not(.cover):not(.toc)")[pageOfBlock(pages, index)];
    const scroller = container.closest(".panel") as HTMLElement | null;
    if (page && scroller) scroller.scrollTop = page.offsetTop - 40;
  }

  /** A page within ~two screens of the view (only those hold their blocks). */
  function isNear(node: Element): boolean {
    const r = node.getBoundingClientRect();
    return r.bottom > -1500 && r.top < window.innerHeight + 1500;
  }
  let notes = new Map<string, HTMLElement>();
  let pages: Page[] = [];
  let chapterAt: string[] = [];
  let tocEntries: { level: number; text: string; page: string }[] = [];
  $: withToc = meta.toc === "true" || meta.toc === "yes";
  $: withCover = meta.cover === "true";
  /** Front pages before the body: the cover (PB8) and the table of contents (PB3). */
  $: front = (withCover ? 1 : 0) + (withToc ? 1 : 0);

  // the cover's logo, from the workspace's assets
  let logoSrc = "";
  $: void resolveLogo(meta.logo);
  async function resolveLogo(name: string | undefined) {
    logoSrc = "";
    if (!name || !isTauri()) return;
    try {
      logoSrc = convertFileSrc(`${await getWorkspaceDir()}/assets/${name}`);
    } catch {
      logoSrc = "";
    }
  }

  /** Measure the galley's blocks and paginate. */
  async function measure() {
    await tick();
    const root = $previewRef;
    if (!root) return;
    const started = performance.now();
    // the pages are typeset exactly like the galley they were measured in
    const cs = getComputedStyle(root);
    typeset =
      `font-family: ${cs.fontFamily}; font-size: ${cs.fontSize}; line-height: ${cs.lineHeight}; font-weight: ${cs.fontWeight}; ` +
      `font-variation-settings: ${cs.fontVariationSettings}; font-feature-settings: ${cs.fontFeatureSettings};`;
    const all = [...root.children].filter((e) => e.classList.contains("pv-block")) as HTMLElement[];
    notes = new Map();
    blocks = [];
    for (const w of all) {
      const list = w.querySelector("ol.footnotes-list");
      if (list) {
        // the footnotes section: its notes go to the bottom of their pages instead
        for (const li of list.querySelectorAll<HTMLElement>("li.footnote-item")) notes.set(li.id, li);
        continue;
      }
      blocks.push(w);
    }
    const boxes: BlockBox[] = blocks.map((w) => {
      const first = w.firstElementChild;
      const level = first && /^H[1-6]$/.test(first.tagName) ? Number(first.tagName[1]) : undefined;
      let h = 0;
      for (const a of w.querySelectorAll<HTMLAnchorElement>("sup.footnote-ref a")) {
        const li = notes.get((a.getAttribute("href") ?? "").slice(1));
        if (li) h += li.getBoundingClientRect().height;
      }
      return { height: w.getBoundingClientRect().height, heading: level, notes: h };
    });
    const contentH = pageH - (layout.margins.top + layout.margins.bottom) * MM;
    const r = paginate(boxes, { pageHeight: contentH, chapterStart: layout.chapterStart });
    pages = r.pages;
    // running heads: the chapter (last level-1 heading) at each block
    let chapter = "";
    const headings: { index: number; level: number; text: string }[] = [];
    chapterAt = blocks.map((w, i) => {
      const lv = boxes[i].heading;
      if (lv) headings.push({ index: i, level: lv, text: w.textContent?.trim() ?? "" });
      if (lv === 1) chapter = w.textContent?.trim() ?? "";
      return chapter;
    });
    const offset = front;
    tocEntries = headings
      .filter((h) => h.level <= 2)
      .map((h) => ({ level: h.level, text: h.text, page: formatPageNumber(pageOfBlock(pages, h.index) + 1 + offset, layout.bodyNumbering) }));
    paged.set({ ...r, headings, front, pageWidthPx: pageW, pageHeightPx: pageH, ms: Math.round(performance.now() - started) });
    // pages already on screen show their new content
    for (const [node, fill] of fillers) if (isNear(node)) fill();
    await tick();
    reveal();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  $: $previewRendered, layout, front, (clearTimeout(timer), (timer = setTimeout(measure, 60)));
  onDestroy(() => {
    clearTimeout(timer);
    observer?.disconnect();
    paged.set(null);
  });

  /* ── pages near the screen get their blocks (copies of the galley's) ── */
  const fillers = new Map<Element, () => void>();
  let observer: IntersectionObserver | null = null;

  function pageBody(node: HTMLElement, index: number) {
    const fill = () => {
      const p = pages[index];
      const body = node.querySelector(".pp-body") as HTMLElement;
      const foot = node.querySelector(".pp-notes") as HTMLElement;
      if (!p || !body || !foot) return;
      const copies = blocks.slice(p.first, p.end).map((b) => b.cloneNode(true) as HTMLElement);
      body.replaceChildren(...copies);
      const own: HTMLElement[] = [];
      for (const c of copies)
        for (const a of c.querySelectorAll<HTMLAnchorElement>("sup.footnote-ref a")) {
          const li = notes.get((a.getAttribute("href") ?? "").slice(1));
          if (li) {
            const n = li.cloneNode(true) as HTMLElement;
            n.querySelector(".footnote-backref")?.remove();
            n.dataset.num = a.textContent ?? "";
            own.push(n);
          }
        }
      foot.replaceChildren(...own);
      foot.hidden = own.length === 0;
      // kashida per line, after the page's lines are set (PB4); Quran text is excluded by applyKashida
      if ($kashidaConfig.enabled) applyKashida(body, { enabled: true, targetFill: $kashidaConfig.targetFill });
    };
    const clear = () => {
      (node.querySelector(".pp-body") as HTMLElement)?.replaceChildren();
      (node.querySelector(".pp-notes") as HTMLElement)?.replaceChildren();
    };
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const f = fillers.get(e.target);
          if (e.isIntersecting) f?.();
          else (e.target as HTMLElement).querySelector(".pp-body")?.replaceChildren();
        }
      },
      { rootMargin: "1500px 0px" },
    );
    fillers.set(node, fill);
    observer.observe(node);
    return {
      update(i: number) {
        index = i;
        fill();
      },
      destroy() {
        observer?.unobserve(node);
        fillers.delete(node);
        clear();
      },
    };
  }

  /** Header / footer text for page `n` (1-based number shown), with {title}, {chapter}, {page}. */
  function running(tpl: string | undefined, n: number, chapter: string): string {
    if (!tpl) return "";
    return tpl
      .replace(/\{page\}/g, formatPageNumber(n, layout.bodyNumbering))
      .replace(/\{title\}/g, meta.title ?? "")
      .replace(/\{chapter\}/g, chapter);
  }

  /** Page margins in px; mirrored books put the inner margin on the binding side of each page. */
  function margins(i: number): string {
    const recto = i % 2 === 0;
    const inner = layout.margins.inner * MM;
    const outer = layout.margins.outer * MM;
    // Arabic books are bound on the right: a recto's inner margin is on its right
    const bindRight = layout.binding === "right";
    const innerOnRight = layout.mirrored ? (recto ? bindRight : !bindRight) : bindRight;
    const right = innerOnRight ? inner : outer;
    const left = innerOnRight ? outer : inner;
    return `padding: ${layout.margins.top * MM}px ${right}px ${layout.margins.bottom * MM}px ${left}px;`;
  }

  /** Print / save as PDF (PB6): every page gets its blocks first; pages far from the screen are normally empty. */
  async function print() {
    observer?.disconnect();
    for (const f of fillers.values()) f();
    await tick();
    window.print();
    // back to filling only the pages near the screen
    for (const node of fillers.keys()) observer?.observe(node);
  }

  // the printed page size is the layout's, with the margins drawn by the page frames
  let printStyle: HTMLStyleElement | null = null;
  $: if (typeof document !== "undefined") {
    printStyle ??= Object.assign(document.createElement("style"), { id: "sw-print-pages" });
    if (!printStyle.isConnected) document.head.appendChild(printStyle);
    printStyle.textContent = `@media print { @page { size: ${size.width}mm ${size.height}mm; margin: 0; } body * { visibility: hidden; } .paged, .paged * { visibility: visible; } .paged { position: absolute; inset: 0 auto auto 0; } }`;
  }
  onDestroy(() => printStyle?.remove());
</script>

<div class="paged-bar" dir="rtl">
  <span>{t("publish.pages", { count: pages.length + front })}</span>
  {#if $paged}<span class="muted">{t("publish.paginatedIn", { ms: $paged.ms })}</span>{/if}
  <span class="views">
    <button class:on={mode === "pages"} on:click={() => (mode = "pages")}>{t("publish.single")}</button>
    <button class:on={mode === "spreads"} on:click={() => (mode = "spreads")}>{t("publish.spreads")}</button>
    <button class:on={mode === "thumbs"} on:click={() => (mode = "thumbs")}>{t("publish.thumbs")}</button>
  </span>
  <button class="print" on:click={print}>{t("publish.print")}</button>
</div>

<div class="paged {mode}" dir="rtl" bind:this={container} style="--pw: {pageW}px; --ph: {pageH}px;">
  {#if mode === "spreads"}<div class="paged-spacer"></div>{/if}
  {#if withCover}
    <!-- the title page, from the front matter (PB8) -->
    <section class="paged-page cover" style={margins(0)}>
      {#if logoSrc}<img class="logo" src={logoSrc} alt="" />{/if}
      {#if meta.institution}<div class="institution">{meta.institution}</div>{/if}
      <div class="title">{meta.title ?? ""}</div>
      {#if meta.subtitle}<div class="subtitle">{meta.subtitle}</div>{/if}
      {#if meta.author}<div class="author">{meta.author}</div>{/if}
      <div class="imprint">
        {#if meta.place}<span>{meta.place}</span>{/if}
        {#if meta["date-hijri"]}<span>{formatPageNumber(Number(meta["date-hijri"]) || 0, layout.bodyNumbering)} هـ</span>{/if}
        {#if meta.year}<span>{formatPageNumber(Number(meta.year) || 0, layout.bodyNumbering)} م</span>{/if}
      </div>
    </section>
  {/if}
  {#if withToc}
    <!-- the table of contents with page numbers (PB3) -->
    <section class="paged-page toc" style={margins(withCover ? 1 : 0)}>
      <h2>{t("publish.toc")}</h2>
      {#each tocEntries as e}
        <div class="toc-row l{e.level}"><span>{e.text}</span><span class="dots"></span><span>{e.page}</span></div>
      {/each}
    </section>
  {/if}
  {#each pages as p, i (i)}
    {@const n = i + 1 + front}
    {@const chapter = p.blank ? "" : chapterAt[p.first] ?? ""}
    {@const opening = !p.blank && p.first < blocks.length && blocks[p.first].firstElementChild?.tagName === "H1"}
    <section class="paged-page" class:blank={p.blank} style={margins(n - 1)} use:pageBody={i}>
      {#if !p.blank && !(opening && layout.plainChapterOpenings)}
        <header class="pp-head">
          <span>{running(layout.header?.start, n, chapter)}</span>
          <span>{running(layout.header?.center, n, chapter)}</span>
          <span>{running(layout.header?.end, n, chapter)}</span>
        </header>
      {/if}
      <div class="pp-body preview" style={typeset}></div>
      <ol class="pp-notes preview" style={typeset} hidden></ol>
      {#if !p.blank}
        <footer class="pp-foot">
          <span>{running(layout.footer?.start, n, chapter)}</span>
          <span>{running(layout.footer?.center ?? "{page}", n, chapter)}</span>
          <span>{running(layout.footer?.end, n, chapter)}</span>
        </footer>
      {/if}
    </section>
  {/each}
</div>

<style>
  .paged-bar { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; gap: 12px; margin: -24px -24px 18px; padding: 6px 14px; background: #6f7277; color: #fff; font-size: 0.8rem; }
  .muted { opacity: 0.7; }
  .views { display: inline-flex; gap: 2px; margin-inline-start: auto; }
  .paged-bar button { padding: 2px 8px; border: 1px solid rgba(255, 255, 255, 0.4); border-radius: 4px; background: transparent; color: #fff; font: inherit; cursor: pointer; }
  .paged-bar button.on { background: #fff; color: #333; }
  .paged { display: flex; flex-direction: column; align-items: center; gap: 22px; }
  .paged.spreads { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 22px 0; width: calc(var(--pw) * 2 + 2px); margin: 0 auto; }
  .paged-spacer { width: var(--pw); height: var(--ph); }
  .paged.thumbs { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 14px; zoom: 0.22; }
  .paged-page { position: relative; box-sizing: border-box; width: var(--pw); height: var(--ph); overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #1a1a1a; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.35); }
  .paged-page.blank { background: #fbfbfb; }
  .pp-head, .pp-foot { position: absolute; inset-inline: 0; display: grid; grid-template-columns: 1fr auto 1fr; padding: 0 12mm; font-size: 9pt; color: #666; }
  .pp-head { top: 8mm; }
  .pp-foot { bottom: 8mm; }
  .pp-head span:last-child, .pp-foot span:last-child { text-align: end; }
  .pp-body { flex: 1; min-height: 0; padding: 0 !important; overflow: hidden; }
  /* the page's footnotes: as tall as they measured in the galley (no .preview padding), under a short rule */
  .pp-notes { margin: 0; padding: 4px 0 0 !important; font-size: 0.8em; list-style: none; }
  .pp-notes::before { content: ""; display: block; width: 40%; margin-bottom: 4px; border-top: 0.5px solid #999; }
  /* the note's number beside its text (not a line of its own) */
  .pp-notes :global(li) { display: flex; gap: 0.35em; align-items: baseline; }
  .pp-notes :global(li)::before { content: attr(data-num); color: #555; flex-shrink: 0; }
  .pp-notes :global(li > p) { flex: 1; min-width: 0; margin: 0 !important; padding: 0 !important; }
  .cover { align-items: center; justify-content: center; gap: 14px; text-align: center; }
  .cover .logo { max-width: 40%; max-height: 22%; object-fit: contain; }
  .cover .institution { font-size: 13pt; color: #444; }
  .cover .title { font-size: 26pt; font-weight: 700; line-height: 1.4; }
  .cover .subtitle { font-size: 15pt; color: #444; }
  .cover .author { margin-top: 24px; font-size: 14pt; }
  .cover .imprint { position: absolute; bottom: 30mm; display: flex; gap: 18px; font-size: 11pt; color: #555; }
  .toc h2 { margin: 0 0 16px; }
  .toc-row { display: flex; gap: 6px; font-size: 0.95em; margin: 4px 0; }
  .toc-row.l2 { padding-inline-start: 18px; font-size: 0.88em; }
  .toc-row .dots { flex: 1; border-bottom: 1px dotted #aaa; margin-bottom: 4px; }
  @media print {
    .paged-bar { display: none; }
    .paged { display: block; zoom: 1; width: auto; }
    .paged-spacer { display: none; }
    .paged-page { box-shadow: none; break-after: page; }
  }
</style>
