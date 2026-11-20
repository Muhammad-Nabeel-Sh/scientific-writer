/// <reference lib="webworker" />
/**
 * Renders a note's blocks off the main thread (UE5), for the word processor's
 * protected blocks (equations, theorem boxes, poetry …). The full render keeps
 * numbering and citations right; it took up to 2.7 s on the 300-page fixture
 * when it ran on the main thread (docs/sp1-editor-spike.md).
 * The HTML is sanitised on the main thread, when a block is shown.
 */
import { renderDocument, type RenderOptions } from '$lib/markdown';
import { clearUserSymbols, defineSymbols, type MathSymbol } from '$lib/math';

export interface RenderRequest {
  id: number;
  markdown: string;
  options: RenderOptions;
  /** The workspace's custom symbols (math-symbols.json), when they changed. */
  userSymbols?: MathSymbol[];
}

export interface RenderReply {
  id: number;
  blockHtml: string[];
  blockRanges: ([number, number] | null)[];
  error?: string;
}

self.onmessage = (e: MessageEvent<RenderRequest>) => {
  const { id, markdown, options, userSymbols } = e.data;
  try {
    if (userSymbols) {
      clearUserSymbols();
      defineSymbols(userSymbols, 'user');
    }
    const r = renderDocument(markdown, options);
    const reply: RenderReply = { id, blockHtml: r.blockHtml, blockRanges: r.blockRanges };
    self.postMessage(reply);
  } catch (err) {
    self.postMessage({ id, blockHtml: [], blockRanges: [], error: String(err) } satisfies RenderReply);
  }
};
