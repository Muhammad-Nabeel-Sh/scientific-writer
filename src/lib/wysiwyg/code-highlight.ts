/**
 * Syntax highlighting in the editor's code blocks: highlight.js — the same
 * highlighter and theme as the preview — as decorations, so the note's text
 * never changes. Each block's spans are cached by node (nodes are immutable),
 * so only edited blocks are highlighted again.
 */
import hljs from 'highlight.js';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

interface Span {
  from: number;
  to: number;
  cls: string;
}

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

/** The highlighted spans of `code` in `lang` (offsets in the plain text); [] for an unknown language. */
export function highlightSpans(code: string, lang: string): Span[] {
  if (!lang || !hljs.getLanguage(lang)) return [];
  const html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  const spans: Span[] = [];
  const stack: { cls: string; from: number }[] = [];
  let offset = 0;
  // highlight.js output is only <span class="…">, </span> and escaped text
  const re = /<span class="([^"]*)">|<\/span>|(&[#\w]+;)|([^<&]+)/g;
  for (const m of html.matchAll(re)) {
    if (m[1] !== undefined) stack.push({ cls: m[1], from: offset });
    else if (m[0] === '</span>') {
      const open = stack.pop();
      if (open && offset > open.from) spans.push({ from: open.from, to: offset, cls: open.cls });
    } else offset += m[2] ? (ENTITIES[m[2]] ?? m[2]).length : m[3].length;
  }
  return spans;
}

const cache = new WeakMap<PMNode, Span[]>();

function build(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return !node.isTextblock;
    let spans = cache.get(node);
    if (!spans) {
      spans = highlightSpans(node.textContent, node.attrs.lang ?? '');
      cache.set(node, spans);
    }
    for (const s of spans) decos.push(Decoration.inline(pos + 1 + s.from, pos + 1 + s.to, { class: s.cls }));
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export const codeHighlightKey = new PluginKey<DecorationSet>('code-highlight');

export function codeHighlightPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeHighlightKey,
    state: {
      init: (_c, state) => build(state.doc),
      apply: (tr, set) => (tr.docChanged ? build(tr.doc) : set),
    },
    props: {
      decorations: (state) => codeHighlightKey.getState(state),
    },
  });
}
