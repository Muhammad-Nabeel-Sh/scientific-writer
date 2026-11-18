/**
 * SP1 measurement harness (browser only): builds a WordProcessor on the
 * 300-page fixture in an off-screen-sized host and times, synchronously,
 * creation + layout and single keystrokes (dispatch + forced layout).
 * Run from the dev page: `(await import('/src/lib/__tests__/fixtures/sp1-bench.ts')).bench()`.
 */
import { WordProcessor } from '$lib/wysiwyg/editor';
import { longDocument } from './long-document';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { renderMath } from '$lib/math';
import { sanitizeHtml } from '$lib/sanitize';
import { renderDocument } from '$lib/markdown';

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((s.length * p) / 100))] * 10) / 10;
}

/** Where creation time goes: building the document vs rendering every formula. */
export function breakdown(chapters = 60) {
  const md = longDocument(chapters);
  const t0 = performance.now();
  const { doc } = markdownToDoc(md, { renderBlocks: false });
  const t1 = performance.now();
  let formulas = 0;
  let html = 0;
  doc.descendants((n) => {
    if (n.type.name === 'raw_inline' && n.attrs.kind === 'math') {
      formulas++;
      html += sanitizeHtml(renderMath(n.attrs.display, { display: false })).length;
    }
    return true;
  });
  const t2 = performance.now();
  const r = renderDocument(md, {});
  const t3 = performance.now();
  for (const h of r.blockHtml) sanitizeHtml(h);
  const t4 = performance.now();
  const katex = new Set<string>();
  const k0 = performance.now();
  doc.descendants((n) => {
    if (n.type.name === 'raw_inline' && n.attrs.kind === 'math') {
      if (!katex.has(n.attrs.display)) renderMath(n.attrs.display, { display: false });
      katex.add(n.attrs.display);
    }
    return true;
  });
  const k1 = performance.now();
  return {
    renderDocumentMs: Math.round(t3 - t2),
    sanitizeAllBlocksMs: Math.round(t4 - t3),
    uniqueFormulas: katex.size,
    katexOnlyMs: Math.round(k1 - k0),
    buildDocMs: Math.round(t1 - t0), formulas, renderAndSanitizeMathMs: Math.round(t2 - t1), mathHtmlKB: Math.round(html / 1024) };
}

export function bench(chapters = 60, keys = 40) {
  const md = longDocument(chapters);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0 auto auto 0;width:820px;height:900px;overflow:auto;opacity:0;pointer-events:none;';
  document.body.appendChild(host);
  const heap0 = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
  const t0 = performance.now();
  const wp = new WordProcessor(host, md, { onMarkdown: () => {}, isSuggesting: () => false });
  const t1 = performance.now();
  void host.scrollHeight; // first layout
  const t2 = performance.now();
  const heap1 = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;

  const view = (wp as unknown as { view: import('prosemirror-view').EditorView }).view;
  // caret in a paragraph in the middle of the book
  let target = 0;
  const mid = Math.floor(view.state.doc.childCount / 2);
  view.state.doc.forEach((n, off, i) => {
    if (!target && i >= mid && n.type.name === 'paragraph') target = off + 5;
  });
  const typing: number[] = [];
  const serialize: number[] = [];
  for (let i = 0; i < keys; i++) {
    const a = performance.now();
    view.dispatch(view.state.tr.insertText('ب', target + i));
    void host.scrollHeight;
    const b = performance.now();
    wp.computeMarkdown();
    const c = performance.now();
    typing.push(b - a);
    serialize.push(c - b);
  }
  const enter: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = performance.now();
    view.dispatch(view.state.tr.split(target + 3));
    void host.scrollHeight;
    enter.push(performance.now() - a);
  }
  const result = {
    chars: md.length,
    blocks: view.state.doc.childCount,
    createMs: Math.round(t1 - t0),
    firstLayoutMs: Math.round(t2 - t1),
    heapMB: Math.round((heap1 - heap0) / 1e6),
    domNodes: host.getElementsByTagName('*').length,
    keystrokeMs: { p50: pct(typing, 50), p95: pct(typing, 95), max: pct(typing, 100) },
    enterMs: { p50: pct(enter, 50), p95: pct(enter, 95) },
    toMarkdownMs: { p50: pct(serialize, 50), p95: pct(serialize, 95) },
  };
  wp.destroy();
  host.remove();
  return result;
}
