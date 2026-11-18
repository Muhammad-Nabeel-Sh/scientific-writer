/**
 * CriticMarkup in the preview (Phase 8.2, ED4): suggested insertions and
 * deletions are shown marked; their content is parsed as normal inline
 * Markdown. Exports read the critic_* tokens and keep only the text as it is
 * before the suggestion (publishing/from-tokens.ts).
 */
import type MarkdownIt from 'markdown-it';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs';

const OPENERS: Record<string, { close: string; kind: 'ins' | 'del' | 'sub' }> = {
  '{++': { close: '++}', kind: 'ins' },
  '{--': { close: '--}', kind: 'del' },
  '{~~': { close: '~~}', kind: 'sub' },
};

function critic(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  if (src.charCodeAt(pos) !== 0x7b /* { */) return false;
  const open = OPENERS[src.slice(pos, pos + 3)];
  if (!open) return false;
  const end = src.indexOf(open.close, pos + 3);
  if (end === -1 || end + 3 > posMax) return false;
  if (silent) return true;

  const inner = (from: number, to: number, kind: 'ins' | 'del') => {
    const o = state.push(`critic_${kind}_open`, kind, 1);
    o.attrSet('class', kind === 'ins' ? 'sw-ins' : 'sw-del');
    state.pos = from;
    state.posMax = to;
    state.md.inline.tokenize(state);
    state.push(`critic_${kind}_close`, kind, -1);
  };

  if (open.kind === 'sub') {
    const sep = src.indexOf('~>', pos + 3);
    if (sep === -1 || sep > end) return false;
    inner(pos + 3, sep, 'del');
    inner(sep + 2, end, 'ins');
  } else {
    inner(pos + 3, end, open.kind);
  }
  state.pos = end + 3;
  state.posMax = posMax;
  return true;
}

export function criticPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('emphasis', 'sw_critic', critic);
}
