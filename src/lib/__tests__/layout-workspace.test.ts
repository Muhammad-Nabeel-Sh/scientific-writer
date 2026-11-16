import { describe, it, expect, vi } from 'vitest';

vi.mock('$lib/fs', () => ({ readLayoutFile: vi.fn(), writeLayoutFile: vi.fn() }));

import { parseProjectLayout } from '$lib/layout-workspace';
import { parseDocument } from '$lib/publishing/document';
import { resolveLayout } from '$lib/layout';

describe('layout.json (F5)', () => {
  it('missing file → default preset, no problems', () => {
    expect(parseProjectLayout(null)).toEqual({ layout: { preset: 'modern-book' }, problems: [] });
  });

  it('keeps valid parts and reports invalid ones', () => {
    const { layout, problems } = parseProjectLayout(
      JSON.stringify({
        preset: 'thesis',
        page: { columns: 9 },
        styles: [{ name: 'جيد', kind: 'character', bold: true }, { name: 'bad name', kind: 'paragraph' }],
      }),
    );
    expect(layout.preset).toBe('thesis');
    expect(layout.page).toBeUndefined();
    expect(layout.styles?.map((s) => s.name)).toEqual(['جيد']);
    expect(problems.length).toBe(2);
  });

  it('broken JSON falls back without throwing', () => {
    expect(parseProjectLayout('{oops').problems).toEqual(['layout.json ليس JSON صالحًا']);
  });

  it('front-matter `layout:` names a preset and wins over the project choice', () => {
    const doc = parseDocument('---\nlayout: hashiya\n---\n\nنص');
    expect(doc.meta.layoutPreset).toBe('hashiya');
    expect(doc.meta.layout).toBeUndefined();
    expect(resolveLayout({ preset: 'thesis' }, doc.meta.layoutPreset).preset.id).toBe('hashiya');
  });
});
