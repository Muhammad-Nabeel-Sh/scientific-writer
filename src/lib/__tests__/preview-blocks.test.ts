// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { PreviewBlocks } from '$lib/preview-blocks';
import { renderDocument } from '$lib/markdown';
import { sanitizeHtml } from '$lib/sanitize';
import { longDocument } from './fixtures/long-document';

function setup() {
  const sanitize = vi.fn((s: string) => s);
  const root = document.createElement('div');
  return { root, pb: new PreviewBlocks(sanitize), sanitize };
}

describe('PreviewBlocks', () => {
  it('renders all blocks first, then replaces only the changed one', () => {
    const { root, pb, sanitize } = setup();
    pb.update(root, ['<p>a</p>', '<p>b</p>', '<p>c</p>']);
    expect(root.textContent).toBe('abc');
    const [first, , third] = Array.from(root.children);
    sanitize.mockClear();
    const created = pb.update(root, ['<p>a</p>', '<p>B!</p>', '<p>c</p>']);
    expect(created).toHaveLength(1);
    expect(root.textContent).toBe('aB!c');
    expect(root.children[0]).toBe(first);
    expect(root.children[2]).toBe(third);
    expect(sanitize).toHaveBeenCalledTimes(1);
  });

  it('handles inserted and deleted blocks', () => {
    const { root, pb } = setup();
    pb.update(root, ['<p>a</p>', '<p>c</p>']);
    pb.update(root, ['<p>a</p>', '<p>b</p>', '<p>c</p>']);
    expect(root.textContent).toBe('abc');
    pb.update(root, ['<p>c</p>']);
    expect(root.textContent).toBe('c');
    expect(root.children).toHaveLength(1);
  });

  it('force rebuilds every block', () => {
    const { root, pb } = setup();
    pb.update(root, ['<p>a</p>']);
    const before = root.children[0];
    pb.update(root, ['<p>a</p>'], true);
    expect(root.children[0]).not.toBe(before);
  });

  it('sanitises each block (scripts never reach the DOM)', () => {
    const root = document.createElement('div');
    new PreviewBlocks(sanitizeHtml).update(root, ['<p>x<img src=x onerror="alert(1)"></p>', '<script>alert(1)</script>']);
    expect(root.innerHTML).not.toMatch(/onerror|<script/);
  });

  it('on a long book, one edited paragraph re-sanitises one block', () => {
    const doc = longDocument(20);
    const sanitize = vi.fn((s: string) => s);
    const pb = new PreviewBlocks(sanitize);
    const root = document.createElement('div');
    pb.update(root, renderDocument(doc).blockHtml);
    sanitize.mockClear();
    const created = pb.update(root, renderDocument(doc.replace('المفهوم رقم 1111', 'المفهوم رقم 1111 (معدّل)')).blockHtml);
    expect(created).toHaveLength(1);
    expect(sanitize).toHaveBeenCalledTimes(1);
  }, 60000);
});

describe('renderDocument blockHtml', () => {
  it('keeps raw HTML that wraps Markdown in one block', () => {
    const r = renderDocument('# t\n\n<div class="bibliography">\n\n1. a\n2. b\n\n</div>\n\nafter');
    const wrapped = r.blockHtml.find((b) => b.includes('bibliography'))!;
    expect(wrapped).toContain('<ol');
    expect(wrapped).toContain('</div>');
    expect(r.blockHtml.join('')).toBe(r.html);
    expect(r.blockHtml.at(-1)).toContain('after');
  });
});
