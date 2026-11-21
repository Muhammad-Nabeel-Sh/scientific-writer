/** The review fixes: code highlighting in the editor, underline as a named style. */
import { describe, it, expect } from 'vitest';
import { highlightSpans } from '$lib/wysiwyg/code-highlight';
import { DEFAULT_STYLES, styleToCssDeclarations, styleToTypst } from '$lib/layout/styles';
import { renderDocument } from '$lib/markdown';

describe('code highlighting in the editor', () => {
  it('gives the same highlight.js classes as the preview, at the right offsets', () => {
    const code = 'const a = "<b>";';
    const spans = highlightSpans(code, 'js');
    const word = (cls: string) => spans.filter((s) => s.cls === cls).map((s) => code.slice(s.from, s.to));
    expect(word('hljs-keyword')).toEqual(['const']);
    expect(word('hljs-string')).toEqual(['"<b>"']); // escaped characters counted once
    const html = renderDocument('```js\n' + code + '\n```\n', {}).html;
    expect(html).toContain('<span class="hljs-keyword">const</span>');
  });

  it('nothing for an unknown language', () => {
    expect(highlightSpans('x', 'no-such-language')).toEqual([]);
    expect(highlightSpans('x', '')).toEqual([]);
  });
});

describe('underline (U)', () => {
  it('is a named character style in every output', () => {
    const u = DEFAULT_STYLES.find((s) => s.name === 'تسطير')!;
    expect(u).toMatchObject({ kind: 'character', underline: true });
    expect(styleToCssDeclarations(u)).toContain('text-decoration: underline');
    expect(styleToTypst(u)).toContain('underline(body)');
    expect(renderDocument('[نص]{.تسطير}\n', {}).html).toContain('class="تسطير"');
  });
});
