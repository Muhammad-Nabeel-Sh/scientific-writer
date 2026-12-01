// @vitest-environment jsdom
/** CL5: calligraphy blocks in the word processor — slash item, click to edit, in-place update as one undo step. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { wordProcessorApi } from '$lib/wysiwyg/editor-api';
import { calligraphyMarkdown, DEFAULT_SPEC, parseCalligraphy } from '$lib/calligraphy/spec';
import { findAll } from '$lib/wysiwyg/find';
import { appCommands } from '$lib/commands/registry';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
});

let host: HTMLElement;
let wp: WordProcessor;
let written = '';
const opened: string[] = [];
const edits: { content: string; pos: number }[] = [];

const FENCE = '```calligraphy\nfont: ruqaa\nlayout: stack\n---\nبسم الله الرحمن الرحيم\n```';

function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  written = md;
  wp = new WordProcessor(host, md, {
    onMarkdown: (m) => (written = m),
    isSuggesting: () => false,
    onOpenDialog: (id) => opened.push(id),
    onEditCalligraphy: (content, pos) => edits.push({ content, pos }),
  });
  return wp;
}

afterEach(() => {
  wp?.destroy();
  host?.remove();
  opened.length = 0;
  edits.length = 0;
});

describe('calligraphy in the word processor (CL5)', () => {
  it('the slash menu and the ribbon offer it', () => {
    make('فقرة\n');
    const item = wp.slashItems().find((i) => i.id === 'calligraphy');
    expect(item).toBeDefined();
    item!.run();
    expect(opened).toEqual(['calligraphy']);
    const ids = appCommands().filter((c) => c.tab === 'calligraphy').map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['calligraphy', 'calligraphyOrnaments']));
  });

  it('a block shows a calligraphy view; clicking opens the inline editor, not the dialog', () => {
    make(`فقرة\n\n${FENCE}\n`);
    const view = host.querySelector('.wp-calligraphy') as HTMLElement;
    expect(view).not.toBeNull();
    view.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(edits).toHaveLength(0);
    const inline = view.querySelector('.wp-calli-inline') as HTMLElement;
    expect(inline).not.toBeNull();
    const text = inline.querySelector('textarea') as HTMLTextAreaElement;
    expect(text.value).toBe('بسم الله الرحمن الرحيم');
    text.value = 'الحمد لله';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    text.dispatchEvent(new Event('change', { bubbles: true }));
    wp.flush();
    expect(parseCalligraphy(/```calligraphy\n([\s\S]*?)\n```/.exec(written)![1]).spec.text).toBe('الحمد لله');
    const open = [...inline.querySelectorAll('button')].find((b) => b.textContent === 'فتح المحرر') as HTMLButtonElement;
    open.click();
    expect(edits).toHaveLength(1);
    expect(parseCalligraphy(edits[0].content).spec.text).toBe('الحمد لله');
    expect(wp.view.state.doc.nodeAt(edits[0].pos)?.type.name).toBe('calligraphy');
  });

  it('updateCalligraphy rewrites the block in place, one undo step; a wrong position changes nothing', () => {
    make(`فقرة\n\n${FENCE}\n`);
    let pos = -1;
    wp.view.state.doc.forEach((n, off) => {
      if (n.type.name === 'calligraphy') pos = off;
    });
    expect(wp.updateCalligraphy(pos, 'font: kufi\n---\nالحمد لله')).toBe(true);
    wp.flush();
    expect(written).toBe('فقرة\n\n```calligraphy\nfont: kufi\n---\nالحمد لله\n```\n');
    wp.undo();
    wp.flush();
    expect(written).toBe(`فقرة\n\n${FENCE}\n`);
    expect(wp.updateCalligraphy(0, 'x')).toBe(false);
  });

  it('a new block from the dialog goes in through the editor API', () => {
    make('فقرة\n');
    const api = wordProcessorApi(wp, null);
    api.insertAtCursor('\n' + calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], text: 'بسم الله' }) + '\n');
    expect(wp.view.state.doc.child(1)?.type.name).toBe('calligraphy');
  });

  it('counts the words inside a calligraphy block', () => {
    make(`فقرة\n\n${FENCE}\n`);
    expect(wp.wordCount()).toBe(5); // فقرة + بسم الله الرحمن الرحيم
  });

  it('finds and replaces text inside a calligraphy block', () => {
    make(`فقرة\n\n${FENCE}\n`);
    expect(findAll(wp.view.state.doc, 'الله', { exact: false, wholeWord: false })).toHaveLength(1);
    const found = wp.find('الله', { exact: false, wholeWord: false });
    expect(found.count).toBe(1);
    expect(wp.replaceEvery('رب')).toBe(1);
    wp.flush();
    const fence = /```calligraphy\n([\s\S]*?)\n```/.exec(written);
    expect(fence).toBeTruthy();
    const { spec } = parseCalligraphy(fence![1]);
    expect(spec.text).toBe('بسم رب الرحمن الرحيم');
  });

  it('replaces every match inside one calligraphy block in a single rewrite', () => {
    make('فقرة\n\n```calligraphy\nfont: ruqaa\n---\nالله الله\n```\n');
    expect(findAll(wp.view.state.doc, 'الله', { exact: false, wholeWord: false })).toHaveLength(2);
    expect(wp.find('الله', { exact: false, wholeWord: false }).count).toBe(2);
    expect(wp.replaceEvery('رب')).toBe(2);
    wp.flush();
    const fence = /```calligraphy\n([\s\S]*?)\n```/.exec(written);
    expect(fence).toBeTruthy();
    expect(parseCalligraphy(fence![1]).spec.text).toBe('رب رب');
  });
});
