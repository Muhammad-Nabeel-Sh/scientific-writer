/**
 * Full renders of a note for the word processor (UE5): in a Web Worker when
 * there is one (the app), on the main thread otherwise (tests). Only the
 * latest request is answered; older ones are dropped.
 */
import { renderDocument, type RenderOptions } from '$lib/markdown';
import { getSymbols, getSymbolSource, type MathSymbol } from '$lib/math';
import type { RenderReply, RenderRequest } from './render-worker';

export interface BlockRender {
  blockHtml: string[];
  blockRanges: ([number, number] | null)[];
}

let worker: Worker | null = null;
let failed = false;
let seq = 0;
const waiting = new Map<number, (r: BlockRender | null) => void>();
let sentSymbols = '';

function userSymbols(): MathSymbol[] {
  return getSymbols().filter((s) => getSymbolSource(s.name) === 'user');
}

function getWorker(): Worker | null {
  if (failed || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<RenderReply>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      done?.(e.data.error ? null : { blockHtml: e.data.blockHtml, blockRanges: e.data.blockRanges });
    };
    worker.onerror = () => {
      // the worker could not start (CSP, old WebView): render on the main thread from now on
      failed = true;
      worker = null;
      for (const [, done] of waiting) done(null);
      waiting.clear();
    };
  } catch {
    failed = true;
    worker = null;
  }
  return worker;
}

/** Render `markdown`; resolves null when a newer request replaced this one. */
export function renderBlocks(markdown: string, options: RenderOptions): Promise<BlockRender | null> {
  const id = ++seq;
  // only the newest request matters
  for (const [old, done] of waiting) if (old < id) (waiting.delete(old), done(null));
  const w = getWorker();
  if (!w) {
    return new Promise((resolve) =>
      setTimeout(() => {
        if (id !== seq) return resolve(null);
        const r = renderDocument(markdown, options);
        resolve({ blockHtml: r.blockHtml, blockRanges: r.blockRanges });
      }, 0),
    );
  }
  const symbols = userSymbols();
  const key = JSON.stringify(symbols);
  const req: RenderRequest = { id, markdown, options };
  if (key !== sentSymbols) {
    req.userSymbols = symbols;
    sentSymbols = key;
  }
  return new Promise((resolve) => {
    waiting.set(id, (r) => {
      if (!r && failed) {
        // fall back once on the main thread
        const d = renderDocument(markdown, options);
        resolve({ blockHtml: d.blockHtml, blockRanges: d.blockRanges });
      } else resolve(r);
    });
    w.postMessage(req);
  });
}
