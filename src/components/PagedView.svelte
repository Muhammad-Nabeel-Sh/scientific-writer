<script lang="ts">
  import { onMount } from "svelte";
  /**
   * The Publish view's pages (PB2/PB3/PB4): the preview renders the note at
   * the page's width (the "galley", hidden here); its blocks are measured and
   * cut into pages (src/lib/publish/paginate.ts); each page shows copies of
   * its blocks — only for pages near the screen, so long books stay light —
   * with its running head, page number and its own footnotes at the bottom.
   */
  import { onDestroy, tick } from "svelte";
  import { t } from "$lib/i18n";
  import { previewRef, noteContent, kashidaConfig, activeNoteId } from "$lib/stores";
  import { previewRendered } from "$lib/modes";
  import { projectLayout } from "$lib/layout-workspace";
  import { resolveLayout, formatPageNumber, paperSize } from "$lib/layout";
  import { parseFrontMatter } from "$lib/frontmatter";
  import { applyKashida } from "$lib/kashida";
  import { paginate, pageOfBlock, type BlockBox, type Page } from "$lib/publish/paginate";
  import { paged, pagedMode, pagedReveal, openLayout } from "$lib/publish/store";
  import { currentBook } from "$lib/publish/book";
  import { FlipBook } from "$lib/publish/flipbook";
  import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
  import { getWorkspaceDir } from "$lib/fs";

  const MM = 96 / 25.4; // px per mm

  // single pages / spreads / thumbnails: the ribbon's Publish tab sets it
  $: mode = $pagedMode;
  // the whole book takes its title page, contents and cover settings from its first page
  $: meta = parseFrontMatter($currentBook?.markdown ?? $noteContent).meta;
  $: layout = resolveLayout($projectLayout, typeof meta.layout === "string" ? meta.layout : undefined).page;
  $: size = paperSize(layout);
  $: pageW = size.width * MM;
  $: pageH = size.height * MM;

  let blocks: HTMLElement[] = [];
  let heights: number[] = [];

  /**
   * Where block `w` may be cut across pages (PB2): between table rows, or between
   * lines of text — halfway between a line's bottom and the next line's top, so no
   * line is sliced. Headings, display equations and figures are never cut.
   */
  function cutPoints(w: HTMLElement): number[] {
    const first = w.firstElementChild;
    if (!first || /^H[1-6]$/.test(first.tagName) || first.matches(".katex-display, figure:not(.academic-block):not(.table-figure), img, .math-block") || w.querySelector(".sw-columns")) return [];
    const top = w.getBoundingClientRect().top;
    const rows = w.querySelectorAll("tr");
    if (rows.length) return [...rows].slice(0, -1).map((r) => r.getBoundingClientRect().bottom - top);
    // the lines: text rectangles grouped by their vertical position
    // the text's own rectangles (a range over the whole block would also return the
    // paragraph's box, which spans every line and merged them all into one)
    const rects: DOMRect[] = [];
    const walker = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim() || n.parentElement?.closest(".katex-mathml")) continue;
      range.selectNodeContents(n);
      rects.push(...range.getClientRects());
    }
    // formulas are drawn by KaTeX in boxes, not text: count their boxes as lines too
    for (const k of w.querySelectorAll(".katex")) rects.push(...k.getClientRects());
    // a glyph box is taller than the line spacing, so lines overlap: group by vertical centre
    // (words on one line share it), and cut halfway between the centres of two lines
    const centres: number[] = [];
    for (const r of rects.sort((a, b) => a.top - b.top)) {
      if (r.height === 0) continue;
      const c = (r.top + r.bottom) / 2;
      const last = centres[centres.length - 1];
      if (last === undefined || c - last > r.height / 2) centres.push(c);
    }
    const cuts: number[] = [];
    for (let k = 0; k + 1 < centres.length; k++) cuts.push((centres[k] + centres[k + 1]) / 2 - top);
    return cuts;
  }
  let typeset = "";

  let container: HTMLElement;
  // a request that comes after the pages are cut is served at once
  $: if ($pagedReveal !== null && pages.length && container) void tick().then(reveal);

  /** Scroll the panel (only it) to the page holding the source position a view switch left. */
  function reveal() {
    let pos = $pagedReveal;
    if (pos === null || !container) return;
    pagedReveal.set(null);
    // in the whole book, the open page starts further down
    if ($currentBook && $activeNoteId) pos += $currentBook.starts.get($activeNoteId) ?? 0;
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
      const height = w.getBoundingClientRect().height;
      if (first?.classList.contains("page-break")) return { height: 0, pageBreak: true };
      // a style kept with the next paragraph travels with it, like a heading
      const keep = !level && first instanceof HTMLElement && getComputedStyle(first).breakAfter === "avoid-page";
      if (keep) return { height, heading: 6, notes: h };
      // a table repeats its header row on the pages it continues on
      const thead = w.querySelector("thead");
      const repeatHeader = thead ? thead.getBoundingClientRect().height : undefined;
      return { height, heading: level, notes: h, breaks: () => cutPoints(w), ...(repeatHeader ? { repeatHeader } : {}) };
    });
    heights = boxes.map((b) => b.height);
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
      // a block carried over from the page before, or on to the next, is shown in slices (PB2)
      const copies: HTMLElement[] = [];
      const withNotes: HTMLElement[] = [];
      for (let k = p.first; k < p.end; k++) {
        const copy = blocks[k].cloneNode(true) as HTMLElement;
        const from = k === p.first ? (p.startOffset ?? 0) : 0;
        const to = k === p.end - 1 && p.endOffset !== undefined ? p.endOffset : heights[k];
        if (from === 0) withNotes.push(copy); // its footnotes are on the page where it starts
        if (from === 0 && to >= heights[k]) {
          copies.push(copy);
          continue;
        }
        const slice = document.createElement("div");
        slice.className = "pp-slice";
        // a table continued from the page before: its header row again, at the top
        const thead = from > 0 ? copy.querySelector("thead") : null;
        const hh = thead ? (blocks[k].querySelector("thead")?.getBoundingClientRect().height ?? 0) : 0;
        slice.style.height = `${to - from + hh}px`;
        copy.style.marginTop = `${-from + hh}px`;
        if (thead && hh) {
          const table = copy.querySelector("table");
          const head = document.createElement("table");
          head.className = (table?.className ?? "") + " pp-repeat-head";
          head.setAttribute("dir", table?.getAttribute("dir") ?? "auto");
          head.style.width = `${table?.getBoundingClientRect().width || blocks[k].querySelector("table")?.getBoundingClientRect().width || 0}px`;
          head.appendChild(thead.cloneNode(true));
          slice.appendChild(head);
        }
        slice.appendChild(copy);
        copies.push(slice);
      }
      body.replaceChildren(...copies);
      const own: HTMLElement[] = [];
      for (const c of withNotes)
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
  /** Facing pages (mirrored layouts): the outer side of a left-hand page is its other side. */
  function side(r: { start?: string; end?: string } | undefined, n: number, which: "start" | "end"): string | undefined {
    const verso = layout.mirrored && n % 2 === 0;
    return verso ? r?.[which === "start" ? "end" : "start"] : r?.[which];
  }
  function editRunning(part: "header" | "footer") {
    openLayout(part === "header" ? "headers" : "footers");
  }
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

  /*
   * ── the flip book, full screen: one spread at a time, turned with a page
   * curl — drag a page by its corner, or the wheel, the arrows, a click ──
   */
  let flip: FlipBook | null = null;
  let wheelSum = 0;
  let scroller: HTMLElement | null = null;
  let previousMode: "pages" | "spreads" | "thumbs" = "pages";
  $: if (mode !== "book") previousMode = mode;
  const bookItems = () => [...container.children].filter((c) => c.classList.contains("paged-page") || c.classList.contains("paged-spacer")) as HTMLElement[];
  $: void setBook(mode === "book" && !!container);
  async function setBook(on: boolean) {
    await tick();
    if (on && container && !flip) {
      scroller = container.closest(".panel") as HTMLElement | null;
      if (!scroller) return;
      scroller.classList.add("book-stage");
      // the whole screen (the window's own full screen where the system allows it)
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      } catch {
        /* not allowed: the stage still fills the window */
      }
      await tick();
      fitBook();
      window.addEventListener("resize", fitBook);
      document.addEventListener("fullscreenchange", onFullscreen);
      flip = new FlipBook({ items: bookItems, scroller, fill: (p) => fillers.get(p)?.() });
      await tick();
      flip.sync();
      scroller.addEventListener("wheel", onWheel, { passive: false });
    } else if (!on && flip) {
      window.removeEventListener("resize", fitBook);
      document.removeEventListener("fullscreenchange", onFullscreen);
      container?.style.removeProperty("--book-fit");
      scroller?.removeEventListener("wheel", onWheel);
      scroller?.classList.remove("book-stage");
      flip = null;
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    }
  }
  /** Leaving full screen (Esc) closes the book. */
  function onFullscreen() {
    if (!document.fullscreenElement && mode === "book") closeBook();
  }
  function closeBook() {
    pagedMode.set(previousMode);
  }
  /** The whole spread fits the screen (both pages side by side), at any zoom. */
  function fitBook() {
    if (!container || !scroller) return;
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue("--doc-zoom")) || 1;
    const fit = Math.min(1.6, (scroller.clientWidth - 120) / (2 * pageW * zoom), (scroller.clientHeight - 150) / (pageH * zoom));
    container.style.setProperty("--book-fit", String(Math.max(0.2, fit)));
    flip?.align();
  }
  function onWheel(e: WheelEvent) {
    if (!flip || e.ctrlKey) return;
    e.preventDefault();
    wheelSum += e.deltaY;
    if (Math.abs(wheelSum) < 40) return;
    void flip.turn(wheelSum > 0 ? 1 : -1);
    wheelSum = 0;
  }
  function bookKeys(e: KeyboardEvent) {
    if (!flip || e.defaultPrevented || (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeBook();
      return;
    }
    // a right-to-left book: the next page is to the left
    const dir = ({ ArrowLeft: 1, PageDown: 1, " ": 1, ArrowRight: -1, PageUp: -1 } as Record<string, 1 | -1>)[e.key];
    if (!dir) return;
    e.preventDefault();
    void flip.turn(dir);
  }
  /* a press on a page grabs its corner; a press without a drag turns the page */
  let pressAt: { x: number; y: number } | null = null;
  let dragging = false;
  function bookDown(e: PointerEvent) {
    if (!flip || e.button !== 0) return;
    const page = (e.target as HTMLElement).closest(".paged-page, .paged-spacer") as HTMLElement | null;
    if (!page) return;
    e.preventDefault();
    pressAt = { x: e.clientX, y: e.clientY };
    dragging = false;
    const start = { page, x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => {
      if (!flip) return;
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) {
        dragging = flip.grab(start.page, ev.clientX, ev.clientY);
      }
      if (dragging) flip.drag(ev.clientX, ev.clientY);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!flip) return;
      if (dragging) void flip.release();
      else {
        const i = bookItems().indexOf(start.page);
        // the left page of a spread (odd place) turns forward, the right one back
        void flip.turn(i % 2 === 1 ? 1 : -1);
      }
      dragging = false;
      pressAt = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  onDestroy(() => {
    scroller?.removeEventListener("wheel", onWheel);
    scroller?.classList.remove("book-stage");
    document.removeEventListener("fullscreenchange", onFullscreen);
  });
  // the ribbon's Print (Publish tab) prints these pages
  onMount(() => {
    const onPrint = () => print();
    window.addEventListener("sw-paged-print", onPrint);
    return () => window.removeEventListener("sw-paged-print", onPrint);
  });
</script>


<svelte:window on:keydown={bookKeys} />

{#if mode === "book"}
  <div class="book-bar glass" dir="rtl">
    <span>{t("publish.bookHint")}</span>
    <button on:click={closeBook} aria-label={t("publish.closeBook")} title={t("publish.closeBook")}>✕ {t("publish.closeBook")}</button>
  </div>
{/if}

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div class="paged {mode === 'book' ? 'spreads book' : mode}" dir="rtl" bind:this={container} style="--pw: {pageW}px; --ph: {pageH}px;" on:pointerdown={bookDown}>
  {#if mode === "spreads" || mode === "book"}<div class="paged-spacer"></div>{/if}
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
        <!-- a double click edits the header (the layout panel's Headers & footers) -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <header class="pp-head" title={t("headers.editHint")} on:dblclick={() => editRunning("header")}>
          <span>{running(side(layout.header, n, "start"), n, chapter)}</span>
          <span>{running(layout.header?.center, n, chapter)}</span>
          <span>{running(side(layout.header, n, "end"), n, chapter)}</span>
        </header>
      {/if}
      <div class="pp-body preview" style={typeset}></div>
      <ol class="pp-notes preview" style={typeset} hidden></ol>
      {#if !p.blank}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <footer class="pp-foot" title={t("headers.editHint")} on:dblclick={() => editRunning("footer")}>
          <span>{running(side(layout.footer, n, "start"), n, chapter)}</span>
          <span>{running(layout.footer?.center ?? "{page}", n, chapter)}</span>
          <span>{running(side(layout.footer, n, "end"), n, chapter)}</span>
        </footer>
      {/if}
    </section>
  {/each}
</div>

<style>
  .paged { display: flex; flex-direction: column; align-items: center; gap: 22px; }
  .paged.spreads { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 22px 0; width: calc(var(--pw) * 2 + 2px); margin: 0 auto; }
  .paged-spacer { width: var(--pw); height: var(--ph); }
  /* the flip book: a little more room between spreads, a spine shadow, a hand cursor */
  .paged.book { gap: 80px 0; padding-bottom: 60vh; width: calc(var(--pw) * 2 * var(--doc-zoom, 1) * var(--book-fit, 1) + 2px); }
  .paged.book .paged-page { cursor: grab; touch-action: none; user-select: none; }
  .paged.book .paged-page:active { cursor: grabbing; }
  .book-bar { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 1200; display: flex; align-items: center; gap: 14px; padding: 6px 8px 6px 14px; border-radius: 999px; color: #e9e9ee; font-size: 0.82rem; font-family: var(--font-sans); }
  .book-bar button { border: none; border-radius: 999px; padding: 5px 12px; background: var(--accent); color: #fff; cursor: pointer; font: inherit; }
  .paged.book .paged-page:nth-child(even) { box-shadow: inset -18px 0 24px -18px rgba(0, 0, 0, 0.35), 0 2px 12px rgba(0, 0, 0, 0.35); }
  .paged.book .paged-page:nth-child(odd) { box-shadow: inset 18px 0 24px -18px rgba(0, 0, 0, 0.35), 0 2px 12px rgba(0, 0, 0, 0.35); }
  .paged.thumbs { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 14px; zoom: 0.22; }
  .paged-page { position: relative; box-sizing: border-box; width: var(--pw); height: var(--ph); overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #1a1a1a; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.35); }
  .paged-page.blank { background: #fbfbfb; }
  .pp-head, .pp-foot { position: absolute; inset-inline: 0; display: grid; grid-template-columns: 1fr auto 1fr; padding: 0 12mm; font-size: 9pt; color: #666; }
  .pp-head { top: 8mm; }
  :global(.pp-repeat-head) { position: absolute; top: 0; z-index: 1; margin: 0 auto; inset-inline: 0; background: #fff; }
  .pp-head:hover, .pp-foot:hover { outline: 1px dashed rgba(226, 74, 125, 0.6); outline-offset: 3px; cursor: text; }
  .pp-foot { bottom: 8mm; }
  .pp-head span:last-child, .pp-foot span:last-child { text-align: end; }
  .pp-body :global(.pp-slice) { overflow: hidden; position: relative; }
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

    .paged { display: block; zoom: 1; width: auto; }
    .paged-spacer { display: none; }
    .paged-page { box-shadow: none; break-after: page; }
  }
</style>
