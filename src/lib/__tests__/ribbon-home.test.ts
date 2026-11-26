// @vitest-environment jsdom
/** The Home tab's font and paragraph commands: named styles only, round-tripping through Markdown. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { appCommands, ribbonGroups, menuChoices, COMPACT_TABS } from '$lib/commands/registry';
import { wordProcessor, wpInfo } from '$lib/wysiwyg/store';
import {
  DEFAULT_STYLES,
  LINE_SPACING_STYLES,
  INDENT_STYLES,
  SIZE_STYLES,
  COLOR_STYLES,
  SCRIPT_STYLES,
  PARAGRAPH_TOGGLES,
  PARAGRAPH_MODIFIERS,
  CHARACTER_MODIFIERS,
  validateStyle,
  styleToCssDeclarations,
  styleToTypst,
  stylesToLatex,
} from '$lib/layout/styles';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
});

let host: HTMLElement;
let wp: WordProcessor;

function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  wp = new WordProcessor(host, md, { onMarkdown: () => {}, isSuggesting: () => false });
  return wp;
}
/** Select from `from` to `to` (document positions). */
function select(from: number, to = from) {
  wp.command((state, dispatch) => {
    dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
    return true;
  });
}
const md = () => wp.computeMarkdown();

afterEach(() => {
  wp?.destroy();
  host?.remove();
});

describe('Home tab styles', () => {
  it('the spacing, indent and size steps are valid built-in styles', () => {
    for (const name of [...LINE_SPACING_STYLES, ...INDENT_STYLES, ...SIZE_STYLES, ...COLOR_STYLES, ...Object.values(SCRIPT_STYLES), ...Object.values(PARAGRAPH_TOGGLES)]) {
      const s = DEFAULT_STYLES.find((x) => x.name === name);
      expect(s, name).toBeDefined();
      expect(validateStyle(s)).toEqual([]);
    }
  });
});

describe('Home tab commands in the word processor', () => {
  it('line spacing sits beside the paragraph style and replaces itself', () => {
    make('نص الفقرة {.شرح}\n');
    select(2);
    wp.setLineSpacing(LINE_SPACING_STYLES[2]);
    expect(md()).toBe(`نص الفقرة {.شرح .${LINE_SPACING_STYLES[2]}}\n`);
    expect(wp.info().lineSpacing).toBe(LINE_SPACING_STYLES[2]);
    wp.setLineSpacing(LINE_SPACING_STYLES[0]);
    expect(md()).toBe(`نص الفقرة {.شرح .${LINE_SPACING_STYLES[0]}}\n`);
    wp.setLineSpacing(null);
    expect(md()).toBe('نص الفقرة {.شرح}\n');
  });

  it('indent steps through the indent styles and back out', () => {
    make('نص\n');
    select(2);
    wp.stepIndent(1);
    wp.stepIndent(1);
    expect(wp.info().indent).toBe(INDENT_STYLES[1]);
    expect(md()).toBe(`نص {.${INDENT_STYLES[1]}}\n`);
    wp.stepIndent(-1);
    wp.stepIndent(-1);
    wp.stepIndent(-1);
    expect(md()).toBe('نص\n');
  });

  it('removing the paragraph style keeps the alignment beside it', () => {
    make('نص {.شرح .توسيط}\n');
    select(2);
    wp.setParagraphStyle(null);
    expect(md()).toBe('نص {.توسيط}\n');
    wp.setParagraphStyle(null);
    expect(md()).toBe('نص {.توسيط}\n');
  });

  it('grow / shrink put one size style on the selection', () => {
    make('كلمة أخرى\n');
    select(1, 5);
    wp.stepCharSize(1);
    expect(md()).toBe(`[كلمة]{.${SIZE_STYLES[1]}} أخرى\n`);
    wp.stepCharSize(1);
    expect(md()).toBe(`[كلمة]{.${SIZE_STYLES[2]}} أخرى\n`);
    wp.stepCharSize(-1);
    wp.stepCharSize(-1);
    expect(md()).toBe('كلمة أخرى\n');
    wp.stepCharSize(-1);
    expect(md()).toBe(`[كلمة]{.${SIZE_STYLES[0]}} أخرى\n`);
  });

  it('a size style adds up with a character style, and "no style" keeps the size', () => {
    make('كلمة\n');
    select(1, 5);
    wp.toggleCharStyle('مصطلح');
    wp.stepCharSize(1);
    expect(md()).toBe(`[كلمة]{.مصطلح .${SIZE_STYLES[1]}}\n`);
    wp.clearCharStyles(CHARACTER_MODIFIERS);
    expect(md()).toBe(`[كلمة]{.${SIZE_STYLES[1]}}\n`);
  });
});

describe('more font and paragraph commands', () => {
  it('superscript and subscript replace each other and switch off', () => {
    make('m2\n');
    select(2, 3);
    const cmds = appCommands();
    const sup = cmds.find((c) => c.id === 'superscript')!;
    const sub = cmds.find((c) => c.id === 'subscript')!;
    wordProcessor.set(wp);
    wpInfo.set(wp.info());
    sup.run();
    expect(md()).toBe(`m[2]{.${SCRIPT_STYLES.super}}\n`);
    wpInfo.set(wp.info());
    sub.run();
    expect(md()).toBe(`m[2]{.${SCRIPT_STYLES.sub}}\n`);
    wpInfo.set(wp.info());
    sub.run();
    expect(md()).toBe('m2\n');
    wordProcessor.set(null);
    wpInfo.set(null);
  });

  it('a font colour is one named style at a time', () => {
    make('كلمة\n');
    select(1, 5);
    wp.setCharStyleIn(COLOR_STYLES, COLOR_STYLES[0]);
    wp.setCharStyleIn(COLOR_STYLES, COLOR_STYLES[1]);
    expect(md()).toBe(`[كلمة]{.${COLOR_STYLES[1]}}\n`);
    wp.setCharStyleIn(COLOR_STYLES, null);
    expect(md()).toBe('كلمة\n');
  });

  it('inline code toggles', () => {
    make('x = 1\n');
    select(1, 6);
    wp.toggleMark('code');
    expect(md()).toBe('`x = 1`\n');
    expect(wp.info().code).toBe(true);
  });

  it('first-line indent and borders switch on and off beside the paragraph style', () => {
    make('نص {.شرح}\n');
    select(2);
    wp.toggleParagraphStyle(PARAGRAPH_TOGGLES.firstLine);
    wp.toggleParagraphStyle(PARAGRAPH_TOGGLES.border);
    expect(md()).toBe(`نص {.شرح .${PARAGRAPH_TOGGLES.firstLine} .${PARAGRAPH_TOGGLES.border}}\n`);
    wp.toggleParagraphStyle(PARAGRAPH_TOGGLES.firstLine);
    expect(md()).toBe(`نص {.شرح .${PARAGRAPH_TOGGLES.border}}\n`);
  });

  it('the quote button wraps the paragraph in a block quote and takes it out again', () => {
    make('قال الشاعر\n');
    select(2);
    wp.toggleQuote();
    expect(md()).toBe('> قال الشاعر\n');
    expect(wp.info().quote).toBe(true);
    wp.toggleQuote();
    expect(md()).toBe('قال الشاعر\n');
  });

  it('raised and lowered styles reach every target', () => {
    const sup = DEFAULT_STYLES.find((s) => s.name === SCRIPT_STYLES.super)!;
    expect(styleToCssDeclarations(sup)).toContain('vertical-align: super');
    expect(styleToTypst(sup)).toContain('super(body)');
    expect(stylesToLatex([sup]).definitions).toContain('\\textsuperscript{#1}');
    expect(validateStyle({ name: 'x', kind: 'paragraph', script: 'super' })).not.toEqual([]);
  });
});

describe('Home tab in the registry', () => {
  it('is compact, every drawn command has a row, and dropdown choices exist', () => {
    expect(COMPACT_TABS).toContain('home');
    const cmds = appCommands();
    const groups = ribbonGroups('home', cmds);
    expect(groups.map(([g]) => g)).toEqual(['ribbon.gEdit', 'ribbon.gFont', 'ribbon.gParagraph', 'ribbon.gStyles']);
    for (const [, list] of groups) for (const c of list) expect(c.row, c.id).toBeDefined();
    const ids = groups.flatMap(([, l]) => l.map((c) => c.id));
    expect(ids).toEqual(expect.arrayContaining(['superscript', 'subscript', 'inlineCode', 'fontColor', 'checklist', 'blockQuote', 'firstLineIndent', 'paragraphBorder', 'charStyle', 'growFont', 'shrinkFont', 'indent', 'outdent', 'lineSpacing', 'heading', 'paragraphStyle']));
    const spacing = cmds.find((c) => c.id === 'lineSpacing')!;
    expect(menuChoices(spacing, cmds).map((c) => c.id)).toEqual(['spacingDefault', 'spacingSingle', 'spacingOneHalf', 'spacingDouble', 'spaceBefore', 'spaceAfter', 'paragraphFormat']);
    // the spacing choices are palette-only
    expect(ids).not.toContain('spacingSingle');
  });

  it('the style boxes do not offer the modifier styles the buttons set', () => {
    const cmds = appCommands();
    const para = cmds.find((c) => c.id === 'paragraphStyle')!.select!.options().map(([v]) => v);
    const chars = cmds.find((c) => c.id === 'charStyle')!.select!.options().map(([v]) => v);
    for (const m of PARAGRAPH_MODIFIERS) expect(para).not.toContain(m);
    for (const m of CHARACTER_MODIFIERS) expect(chars).not.toContain(m);
    expect(para).toContain('شرح');
    expect(chars).toEqual(expect.arrayContaining(['رقعة', 'مصطلح']));
  });
});
