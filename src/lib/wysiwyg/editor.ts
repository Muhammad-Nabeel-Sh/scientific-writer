/**
 * The word processor behind Editor mode (Phase 8.2): a ProseMirror view over
 * the note, with
 *  - native undo/redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z) and the usual keys
 *  - paragraph and character styles, headings, lists, bold/italic/strike
 *  - word-processor input rules ("- " → list, "# " → heading, "> " → quote)
 *  - protected items (formulas, tables, footnotes …) rendered, not editable;
 *    double-click opens their source in Writer mode
 *  - suggestion mode and comment highlights
 * Markdown in and out goes through from-markdown.ts / to-markdown.ts.
 */
import { EditorState, Plugin, PluginKey, TextSelection, NodeSelection, type Transaction, type Command } from 'prosemirror-state';
import { EditorView, Decoration, DecorationSet, type NodeView } from 'prosemirror-view';
import type { Node as PMNode, MarkType, Mark } from 'prosemirror-model';
import { history, undo, redo, undoDepth, redoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark, chainCommands, splitBlockAs, newlineInCode, createParagraphNear, liftEmptyBlock } from 'prosemirror-commands';
import { splitListItem, liftListItem, sinkListItem, wrapInList } from 'prosemirror-schema-list';
import { gapCursor } from 'prosemirror-gapcursor';
import { dropCursor } from 'prosemirror-dropcursor';
import { inputRules, wrappingInputRule, textblockTypeInputRule, InputRule } from 'prosemirror-inputrules';
import {
  tableEditing,
  goToNextCell,
  addRowAfter,
  addRowBefore,
  addColumnAfter,
  addColumnBefore,
  deleteRow,
  deleteColumn,
  deleteTable,
  isInTable,
  mergeCells,
  splitCell,
  columnResizing,
  TableView,
} from 'prosemirror-tables';
import { sortTable } from './table-tools';

/** prosemirror-tables' table view (column resizing), with the table's caption above it. */
class CaptionTableView extends TableView {
  private caption: HTMLElement | null = null;
  constructor(node: PMNode, cellMinWidth: number) {
    super(node, cellMinWidth);
    this.table.classList.add('wp-table');
    this.table.dir = 'auto';
    this.setCaption(node);
  }
  private setCaption(node: PMNode) {
    if (node.attrs.caption) {
      this.caption ??= Object.assign(document.createElement('caption'), { contentEditable: 'false' });
      this.caption.textContent = node.attrs.caption;
      if (!this.caption.isConnected) this.table.prepend(this.caption);
    } else this.caption?.remove();
  }
  update(node: PMNode): boolean {
    if (!super.update(node)) return false;
    this.setCaption(node);
    return true;
  }
  ignoreMutation(record: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return (record.target === this.caption || this.caption?.contains(record.target as Node)) || super.ignoreMutation(record as MutationRecord);
  }
}
import { renderMath } from '$lib/math';
import { cachedHtml, isCached, whenNear, forget } from './lazy-render';
import { sanitizeHtml } from '$lib/sanitize';
import { calligraphyHtml } from '$lib/calligraphy/render';
import { calligraphyVersion } from '$lib/calligraphy/engine';
import { LAYOUTS, NAMED_COLORS, parseCalligraphy, serializeCalligraphy, specWords, type CalligraphyLayout, type CalligraphySpec } from '$lib/calligraphy/spec';
import { listFonts } from '$lib/calligraphy';
import { checkCalligraphySource } from '$lib/calligraphy/quran-check';
import { openAtomEditor, closeAtomEditor } from './atom-editor';
import { findFootnote, replaceFootnote, footnoteLabel, definedLabels, nextFootnoteLabel } from './footnotes';
import { footnotePlugin, joinOverHiddenDefs, isHidden } from './footnote-plugin';
import { foldPlugin, toggleFoldAtCaret } from './fold-plugin';
import { focusModePlugin, focusKey, spellingPlugin, spellKey } from './write-view';
import { cleanPastedHtml } from './paste';
import { codeHighlightPlugin } from './code-highlight';
import { mathSource, MATH_TYPED, parseDisplayMath, displayMathSource } from './math-source';
import { wpSchema as S } from './schema';
import { markdownToDoc } from './from-markdown';
import { Slice, Fragment } from 'prosemirror-model';
import { moveBlock, duplicateBlock, deleteBlock, turnInto, blockKind, blockAt, convertSelectionDigits, type BlockKind } from './blocks';
import { blockHandlePlugin } from './block-handle';
import { slashMenuPlugin, openSlashMenu, type SlashItem } from './slash-menu';
import { triggerMenuPlugin, openTriggerMenu, type TriggerState } from './trigger-menu';
import { citationChoices, noteChoices, refTargets } from './references';
import { bubblePlugin, UNDERLINE_STYLE } from './bubble';
import { poemKeymap, newPoem } from './poem';
import { SacredView } from './sacred';
import { InlineImageView, picturePlugins, adoptPictureSizes, liftPictures, PICTURE_META } from './image-view';
import { findWrapping, liftTarget } from 'prosemirror-transform';
import { COLUMNS_NAME } from '$lib/md/columns';
import { findPlugin, findKey, setSearch, step, replaceCurrent, replaceAll, clearSearch, type FindOptions } from './find';

/** The character style the U button and Ctrl+U toggle: Markdown has no underline, a named style does. */
export const UNDERLINE = UNDERLINE_STYLE;
import { openMenu, type PopupItem } from './popup-list';
import { t, type MessageKey } from '$lib/i18n';
import { renderDocument, type DigitStyle } from '$lib/markdown';
import { renderBlocks } from './block-renderer';
import { usesArabicNumbers } from '$lib/md/parser';
import { parseFrontMatter } from '$lib/frontmatter';
import { ALIGNMENT_STYLES, LINE_SPACING_STYLES, INDENT_STYLES, SIZE_STYLES, PARAGRAPH_MODIFIERS } from '$lib/layout/styles';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const CALLI_LAYOUT_LABEL: Record<CalligraphyLayout, MessageKey> = {
  line: 'calligraphy.layoutLine',
  stack: 'calligraphy.layoutStack',
  arc: 'calligraphy.layoutArc',
  circle: 'calligraphy.layoutCircle',
  mirror: 'calligraphy.layoutMirror',
  path: 'calligraphy.layoutPath',
  vertical: 'calligraphy.layoutVertical',
  poem: 'calligraphy.layoutPoem',
  lines: 'calligraphy.layoutLines',
  spiral: 'calligraphy.layoutSpiral',
  diamond: 'calligraphy.layoutDiamond',
};
const CALLI_COLOR_LABEL: Record<string, MessageKey> = {
  text: 'calligraphy.colorText',
  accent: 'calligraphy.colorAccent',
  gold: 'calligraphy.colorGold',
  green: 'calligraphy.colorGreen',
  blue: 'calligraphy.colorBlue',
};
/** Alignment styles (layout/styles.ts ALIGNMENT_STYLES): beside a paragraph's own style. */
const ALIGN_NAMES = Object.values(ALIGNMENT_STYLES);
const SPACING_NAMES: readonly string[] = LINE_SPACING_STYLES;
const INDENT_NAMES: readonly string[] = INDENT_STYLES;
const SIZE_NAMES: readonly string[] = SIZE_STYLES;
/** Size steps, smaller → larger, with null as the body size. */
const SIZE_STEPS: (string | null)[] = [SIZE_STYLES[0], null, SIZE_STYLES[1], SIZE_STYLES[2]];
/** The marks the format painter copies. */
const PAINTED: string[] = ['strong', 'em', 'strike', 'underline', 'char_style'];
import { blockMarkdown } from './to-markdown';
import { suggestionPlugin, listSuggestions, decide, decideAll, type Suggestion } from './suggest';
import type { BibEntry } from '$lib/bibliography';

export interface WpInfo {
  paragraphStyle: string | null;
  /** 0 = paragraph, 1–6 = heading level */
  headingLevel: number;
  charStyle: string | null;
  /** Every character style on the caret's text (styles add up, M2). */
  charStyles: string[];
  /** The caret paragraph's alignment style, if any. */
  alignment: string | null;
  /** The caret paragraph's line-spacing style (LINE_SPACING_STYLES), if any. */
  lineSpacing: string | null;
  /** The caret paragraph's indent style (INDENT_STYLES), if any. */
  indent: string | null;
  /** The caret text's size style (SIZE_STYLES), if any. */
  charSize: string | null;
  /** Every style name on the caret's paragraph: its own style and the ones beside it. */
  paragraphNames: string[];
  /** Inline code on the caret's text. */
  code: boolean;
  /** The caret's block is in a block quote. */
  quote: boolean;
  /** The format painter is armed. */
  painting: boolean;
  underline: boolean;
  strong: boolean;
  em: boolean;
  strike: boolean;
  list: 'bullet' | 'ordered' | null;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  /** The caret is in a table (the toolbar shows row/column actions). */
  inTable: boolean;
}

export interface WpOptions {
  bibEntries?: BibEntry[];
  /** The app's digit setting (lists, footnote marks and equation numbers follow the preview). */
  digitStyle?(): DigitStyle;
  /** Called (debounced) with the note's new Markdown after edits. */
  onMarkdown(markdown: string): void;
  /** The note's document for this Markdown, when one is open (document/cache.ts). */
  documentFor?: (markdown: string) => { doc: PMNode; sources?: WeakMap<PMNode, string> } | null;
  /** Toolbar state after every transaction. */
  onInfo?(info: WpInfo): void;
  /** Double-click on a protected item: open the source at this position in Writer mode. */
  onOpenSource?(sourcePos: number): void;
  /** Key events before the editor's own keymap (shared keybindings); true = handled. */
  onKeydown?(e: KeyboardEvent): boolean;
  isSuggesting(): boolean;
  /** The document changed (comments re-anchor). */
  onDocChange?(): void;
  /** Open one of the app's insert dialogs (Quran, hadith, citation …) from the slash menu. */
  onOpenDialog?(id: 'quran' | 'hadith' | 'citation' | 'equation' | 'environment' | 'wikilink' | 'code' | 'date' | 'tafqit' | 'diacritic' | 'dictionary' | 'calligraphy'): void;
  /** Open the full calligraphy dialog (double-click, or «فتح المحرر» in the inline editor). */
  onEditCalligraphy?(content: string, pos: number): void;
  /** Open the custom math symbol editor (slash menu). */
  onNewSymbol?(): void;
  /** The project's notes, for “[[”. */
  notes?(): { id: string; name: string }[];
  /** Folded sections of this note (UE8): remembered across sessions. */
  folds?: { load(): string[]; save(ids: string[]): void };
  /** Create a new page next to this note; its title (to link to), or null (UE9). */
  onNewPage?(): string | null;
  /** Open the note a link points to (click on an internal link). */
  onOpenNote?(name: string): void;
  /** Rendered HTML with `src="assets/…"` turned into the workspace file's URL (images). */
  resolveAssets?(html: string): string;
  /** The layout's paragraph styles: pasted Word paragraphs keep a style of the same name (UE11). */
  paragraphStyles?(): { name: string; label: string }[];
  /** The layout's character styles, for the selection toolbar. */
  characterStyles?(): { name: string; label: string }[];
  /** "Comment" in the selection toolbar. */
  onComment?(): void;
  /**
   * A picture dropped on the page or pasted: copy it into the workspace's
   * assets and give its path (`assets/name.png`), or null when it cannot be.
   */
  importImage?(file: File): Promise<string | null>;
  /** A picture's address as the page can load it (waits for the workspace folder). */
  resolveImage?(src: string): Promise<string>;
  /** Open the crop dialog for a picture (its loadable address and current crop). */
  cropImage?(url: string, crop: [number, number, number, number] | null, done: (crop: [number, number, number, number] | null) => void): void;
}

/* ── node views for protected items ── */

class RawBlockView implements NodeView {
  dom: HTMLElement;
  constructor(node: PMNode, open: () => void) {
    this.dom = document.createElement('div');
    this.dom.className = `wp-raw wp-raw-${node.attrs.kind}` + (isHidden(node) ? ' wp-raw-hidden' : '');
    this.dom.contentEditable = 'false';
    const html: string = node.attrs.html;
    const key = 'b:' + html;
    if (html && isCached(key)) this.dom.innerHTML = cachedHtml(key, () => html);
    else {
      // the source as light text until the block is near the screen
      const pre = document.createElement('pre');
      pre.className = 'wp-raw-source';
      pre.dir = 'auto';
      pre.textContent = node.attrs.source;
      this.dom.appendChild(pre);
      if (html) whenNear(this.dom, () => (this.dom.innerHTML = cachedHtml(key, () => html)));
    }
    this.dom.addEventListener('dblclick', (e) => {
      e.preventDefault();
      open();
    });
  }
  stopEvent() {
    return false;
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    forget(this.dom);
  }
}

/**
 * A calligraphy block (CL5/CL13): drawn by the engine once near the screen,
 * redrawn when HarfBuzz or its font has loaded. A click opens a small inline
 * editor (text, font, colour, layout); double-click or «فتح المحرر» opens the
 * full dialog. Inline changes are saved as one undo step.
 */
class CalligraphyView implements NodeView {
  dom: HTMLElement;
  private art: HTMLElement;
  private inline: HTMLElement | null = null;
  private content: string;
  private spec!: CalligraphySpec;
  private savedContent: string;
  private saving = false;
  private unsubscribe: (() => void) | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private status: HTMLElement | null = null;
  private textarea: HTMLTextAreaElement | null = null;
  constructor(
    node: PMNode,
    private edit: (content: string) => void,
    private save: (content: string) => void,
  ) {
    this.dom = document.createElement('div');
    this.dom.className = 'wp-calligraphy';
    this.dom.contentEditable = 'false';
    this.dom.tabIndex = 0;
    this.dom.setAttribute('role', 'group');
    this.art = document.createElement('div');
    this.art.className = 'wp-calli-art';
    this.dom.appendChild(this.art);
    this.content = node.attrs.content;
    this.savedContent = this.content;
    this.sync();
    const pre = document.createElement('pre');
    pre.className = 'wp-raw-source';
    pre.dir = 'auto';
    pre.textContent = this.content;
    this.art.appendChild(pre);
    whenNear(this.dom, () => this.draw());
    this.dom.addEventListener('click', (e) => {
      if ((e.target as Element | null)?.closest?.('.wp-calli-inline')) return;
      e.preventDefault();
      this.openInline();
    });
    this.dom.addEventListener('dblclick', (e) => {
      if ((e.target as Element | null)?.closest?.('.wp-calli-inline')) return;
      e.preventDefault();
      this.closeInline();
      this.edit(this.content);
    });
    this.dom.addEventListener('keydown', (e) => {
      if (this.inline) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.openInline();
      }
    });
  }

  private sync() {
    this.spec = parseCalligraphy(this.content).spec;
    const spoken = this.spec.alt || this.spec.text;
    this.dom.setAttribute('aria-label', spoken ? `${t('calligraphy.editTitle')}: ${spoken}` : t('calligraphy.editTitle'));
  }

  private draw() {
    this.art.innerHTML = sanitizeHtml(calligraphyHtml(this.content));
    // drawn as text until the engine has the font: draw again when it does
    if (this.art.querySelector('[data-state="text"]') && !this.unsubscribe) {
      let first = true;
      this.unsubscribe = calligraphyVersion.subscribe(() => {
        if (first) return void (first = false);
        this.art.innerHTML = sanitizeHtml(calligraphyHtml(this.content));
        if (!this.art.querySelector('[data-state="text"]')) this.stop();
      });
    }
  }

  private scheduleCheck() {
    clearTimeout(this.checkTimer);
    if (!this.spec.source) {
      if (this.status) {
        this.status.textContent = '';
        this.status.className = 'wp-calli-status';
      }
      return;
    }
    const source = this.spec.source;
    const text = this.spec.text;
    this.checkTimer = setTimeout(() => {
      void checkCalligraphySource({ source, text })
        .then((r) => {
          if (!this.status) return;
          this.status.textContent = r === 'ok' ? t('calligraphy.sourceOk') : r === 'differs' ? t('calligraphy.sourceDiffers') : r === 'unknown' ? t('calligraphy.sourceUnknown') : '';
          this.status.className = `wp-calli-status${r === 'ok' ? ' ok' : r ? ' warn' : ''}`;
        })
        .catch(() => undefined);
    }, 250);
  }

  /** Redraw the local preview while editing; the note changes on commit. */
  private applyText(text: string) {
    const count = specWords(text).length;
    this.spec = {
      ...this.spec,
      text,
      adjust: this.spec.adjust.filter((a) => a.word < count),
      letters: this.spec.letters.filter((a) => a.word < count),
    };
    this.content = serializeCalligraphy(this.spec);
    this.draw();
    this.scheduleCheck();
  }

  private applyField<K extends keyof CalligraphySpec>(key: K, value: CalligraphySpec[K]) {
    this.spec = { ...this.spec, [key]: value };
    this.content = serializeCalligraphy(this.spec);
    this.draw();
    this.scheduleCheck();
    this.commit();
  }

  private commit() {
    if (this.content === this.savedContent) return;
    this.saving = true;
    this.savedContent = this.content;
    this.save(this.content);
    this.saving = false;
  }

  private closeInline(revert = false) {
    if (revert) {
      this.content = this.savedContent;
      this.sync();
      this.draw();
    } else this.commit();
    this.inline?.remove();
    this.inline = null;
    this.status = null;
    this.textarea = null;
    this.dom.focus();
  }

  private openInline() {
    if (this.inline) {
      this.textarea?.focus();
      return;
    }
    this.savedContent = this.content;
    this.sync();
    const panel = document.createElement('div');
    panel.className = 'wp-calli-inline';
    panel.dir = this.spec.dir;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', t('calligraphy.inlineHint'));

    const textarea = document.createElement('textarea');
    textarea.className = 'wp-calli-text';
    textarea.value = this.spec.text;
    textarea.rows = 2;
    textarea.dir = this.spec.dir;
    textarea.setAttribute('aria-label', t('calligraphy.text'));
    textarea.addEventListener('input', () => this.applyText(textarea.value));
    textarea.addEventListener('change', () => this.commit());
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeInline(true);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.closeInline();
      }
    });
    this.textarea = textarea;

    const tools = document.createElement('div');
    tools.className = 'wp-calli-tools';
    const font = document.createElement('select');
    font.setAttribute('aria-label', t('calligraphy.font'));
    for (const f of listFonts()) {
      const o = document.createElement('option');
      o.value = f.id;
      o.textContent = f.labelAr;
      o.selected = f.id === this.spec.font;
      font.appendChild(o);
    }
    font.addEventListener('change', () => this.applyField('font', font.value));

    const color = document.createElement('select');
    color.setAttribute('aria-label', t('calligraphy.color'));
    for (const key of Object.keys(NAMED_COLORS)) {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = t(CALLI_COLOR_LABEL[key] ?? 'calligraphy.colorText');
      o.selected = key === this.spec.color;
      color.appendChild(o);
    }
    color.addEventListener('change', () => this.applyField('color', color.value));

    const layout = document.createElement('select');
    layout.setAttribute('aria-label', t('calligraphy.layout'));
    for (const l of LAYOUTS) {
      const o = document.createElement('option');
      o.value = l;
      o.textContent = t(CALLI_LAYOUT_LABEL[l]);
      o.selected = l === this.spec.layout;
      layout.appendChild(o);
    }
    layout.addEventListener('change', () => this.applyField('layout', layout.value as CalligraphyLayout));

    const status = document.createElement('span');
    status.className = 'wp-calli-status';
    status.setAttribute('aria-live', 'polite');
    this.status = status;

    const openFull = document.createElement('button');
    openFull.type = 'button';
    openFull.className = 'wp-calli-open';
    openFull.textContent = t('calligraphy.inlineOpen');
    openFull.addEventListener('click', () => {
      this.commit();
      this.closeInline();
      this.edit(this.content);
    });
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'wp-calli-done';
    done.textContent = t('calligraphy.inlineDone');
    done.addEventListener('click', () => this.closeInline());

    tools.append(font, color, layout, openFull, done, status);
    panel.append(tools, textarea);
    this.dom.appendChild(panel);
    this.inline = panel;
    this.draw();
    textarea.focus();
    if (this.spec.source) this.scheduleCheck();
  }

  update(node: PMNode): boolean {
    if (node.type.name !== 'calligraphy') return false;
    this.content = node.attrs.content;
    this.savedContent = this.content;
    this.sync();
    this.draw();
    if (!this.saving) this.closeInline();
    return true;
  }

  private stop() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
  stopEvent(event: Event) {
    return !!this.inline && this.inline.contains(event.target as Node);
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    this.stop();
    clearTimeout(this.checkTimer);
    forget(this.dom);
  }
}

class RawInlineView implements NodeView {
  dom: HTMLElement;
  constructor(node: PMNode, open: () => void, arabicNumbers = false) {
    const kind = node.attrs.kind as string;
    this.dom = document.createElement(kind === 'footnote' ? 'sup' : 'span');
    this.dom.className = `wp-atom wp-atom-${kind}`;
    this.dom.contentEditable = 'false';
    if (kind === 'math') {
      const tex: string = node.attrs.display;
      const dir = node.attrs.dir ?? undefined;
      const key = `m:${dir ?? ''}:${tex}`;
      const draw = () => {
        this.dom.innerHTML = cachedHtml(key, () => renderMath(tex, { display: false, dir }));
        // a formula KaTeX could not read, or with an unknown command (UE10: math warnings in the text)
        this.dom.classList.toggle('wp-math-issue', !!this.dom.querySelector('.katex-error, .sw-math-issue, .sw-math-issue-macro'));
      };
      if (isCached(key)) draw();
      else {
        this.dom.textContent = tex;
        this.dom.classList.add('wp-pending');
        whenNear(this.dom, () => {
          this.dom.classList.remove('wp-pending');
          draw();
        });
      }
    } else {
      let text: string = node.attrs.display || node.attrs.source;
      // generated numbers follow the note's digits, as in the preview (the editor parses with Western digits)
      if ((kind === 'footnote' || kind === 'xref') && arabicNumbers) text = text.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]);
      this.dom.textContent = text;
    }
    this.dom.title = node.attrs.source;
    this.dom.addEventListener('dblclick', (e) => {
      e.preventDefault();
      open();
    });
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    forget(this.dom);
  }
}

/* ── comments ── */

const commentKey = new PluginKey<DecorationSet>('comments');

const commentPlugin = new Plugin<DecorationSet>({
  key: commentKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, set) {
      const next = tr.getMeta(commentKey) as DecorationSet | undefined;
      return next ?? set.map(tr.mapping, tr.doc);
    },
  },
  props: {
    decorations: (state) => commentKey.getState(state),
  },
});

/* ── text index (comments live in the document's plain-text space) ── */

export interface TextIndex {
  text: string;
  /** ProseMirror position of each character of `text`. */
  pos: number[];
}

/** Plain text of the document, one line per textblock; protected items count as one character. */
export function textIndex(doc: PMNode): TextIndex {
  let text = '';
  const pos: number[] = [];
  let first = true;
  doc.descendants((node, p) => {
    if (node.isTextblock) {
      if (!first) {
        text += '\n';
        pos.push(p);
      }
      first = false;
      return true;
    }
    if (node.isText) {
      for (let i = 0; i < node.text!.length; i++) {
        text += node.text![i];
        pos.push(p + i);
      }
    } else if (node.isAtom && node.isInline) {
      text += '￼';
      pos.push(p);
    }
    return node.type.name !== 'raw_block';
  });
  return { text, pos };
}

/* ── the editor ── */

function mathAtom(tex: string, rtl: boolean, old = '') {
  return S.nodes.raw_inline.create({ kind: 'math', source: mathSource(tex, rtl, old), display: tex, dir: rtl ? 'rtl' : null });
}

/** `---` typed alone in a top-level paragraph: a divider, and a fresh paragraph after it. */
const dividerInputRule = new InputRule(/^(?:---|\*\*\*|___)$/, (state, match, start) => {
  const $s = state.doc.resolve(start);
  if ($s.depth !== 1 || $s.parent.type !== S.nodes.paragraph) return null;
  const pos = $s.before(1);
  const para = $s.parent;
  const tr = state.tr.replaceWith(pos, pos + para.nodeSize, [
    S.nodes.horizontal_rule.create({ gap: para.attrs.gap, markup: match[0] }),
    S.nodes.paragraph.create({ gap: '\n\n' }),
  ]);
  return tr.setSelection(TextSelection.create(tr.doc, pos + 2));
});

/** Backspace at the very start of a list item: outdent it (instead of merging it into the item above). */
const liftAtItemStart: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.depth < 2) return false;
  if ($from.node(-1).type !== S.nodes.list_item || $from.index(-1) !== 0) return false;
  return liftListItem(S.nodes.list_item)(state, dispatch);
};

/** "[] " or "[x] " typed at the start of a list item: a checklist item (UE7). */
const taskInputRule = new InputRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => {
  const $s = state.doc.resolve(start);
  if ($s.depth < 2 || $s.node(-1).type !== S.nodes.list_item || $s.index(-1) !== 0) return null;
  const itemPos = $s.before(-1);
  const item = $s.node(-1);
  return state.tr.delete(start, end).setNodeMarkup(itemPos, undefined, { ...item.attrs, checked: /x/i.test(match[1]) });
});

const mathInputRule = new InputRule(MATH_TYPED, (state, match, start, end) =>
  state.tr.replaceWith(start + match[1].length, end, mathAtom(match[2], false)),
);

/** Inline items that open an editor or a picker on click or Enter (UE4). */
const EDITABLE_KINDS = new Set(['math', 'footnote', 'citation', 'xref', 'wiki']);
const editableAtom = (node: PMNode | null | undefined) =>
  !!node && node.type === S.nodes.raw_inline && EDITABLE_KINDS.has(node.attrs.kind);

/** “@” cites a reference, “[[” links a note (UE4). */
export const citeKey = new PluginKey<TriggerState | null>('cite');
export const wikiKey = new PluginKey<TriggerState | null>('wiki');

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A paragraph that is only an internal link shows as a page card (a sub-page link, UE9). */
const pageLinkPlugin = new Plugin({
  props: {
    decorations(state) {
      const decos: Decoration[] = [];
      state.doc.forEach((n, pos) => {
        if (n.type === S.nodes.paragraph && n.childCount === 1 && n.firstChild!.type === S.nodes.raw_inline && n.firstChild!.attrs.kind === 'wiki') {
          decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'wp-page-link' }));
        }
      });
      return DecorationSet.create(state.doc, decos);
    },
  },
});

/** Meta on the transaction that fills in rendered blocks (not an edit). */
const renderedKey = 'wp-rendered-blocks';

export class WordProcessor {
  view: EditorView;
  private destroyed = false;
  /** Numbers in Arabic-Indic digits (decided per note like the preview). */
  arabicNumbers = false;
  /** Numbered lists in abjad letters (front matter `list-numbering: abjad`, UE7). */
  abjadLists = false;
  private sources = new WeakMap<PMNode, string>();
  private memo = new WeakMap<PMNode, string>();
  private blockStarts: number[] = [];
  private writeTimer: ReturnType<typeof setTimeout> | undefined;
  private opts: WpOptions;

  constructor(parent: HTMLElement, markdown: string, opts: WpOptions) {
    this.opts = opts;
    const self = this;
    this.view = new EditorView(parent, {
      state: this.createState(markdown),
      // wp-num-ai: Arabic-Indic list numbers, as in the preview
      attributes: () => ({
        class: 'preview wp-doc' + (self.abjadLists ? ' wp-num-abjad' : self.arabicNumbers ? ' wp-num-ai' : ''),
        dir: 'rtl',
        spellcheck: 'false',
      }),
      nodeViews: {
        raw_block: (node, view, getPos) => new RawBlockView(node, () => self.openSourceAt(getPos())),
        // pictures show as pictures, with their own toolbar when selected
        // (picture blocks are drawn by prosemirror-image-plugin: picturePlugins)
        raw_inline: (node, view, getPos) =>
          node.attrs.kind === 'image'
            ? new InlineImageView(node, (src) => self.resolveImage(src))
            : new RawInlineView(node, () => self.openSourceAt(getPos()), self.arabicNumbers),
        // Quran and hadith quotations (M2): protected, the Quran text checked
        quran: (node) => new SacredView(node, self.arabicNumbers),
        // calligraphy blocks (CL5/CL13): inline text/toolbar, full dialog on open
        calligraphy: (node, _view, getPos) =>
          new CalligraphyView(
            node,
            (content) => {
              const pos = getPos();
              if (pos !== undefined) self.opts.onEditCalligraphy?.(content, pos);
            },
            (content) => {
              const pos = getPos();
              if (pos !== undefined) self.updateCalligraphy(pos, content);
            },
          ),
        hadith: (node) => new SacredView(node, self.arabicNumbers),
        // checklist items (UE7): a box to click; the text stays editable
        list_item: (node, view, getPos) => {
          const dom = document.createElement('li');
          dom.dir = 'auto';
          if (node.attrs.checked === null) return { dom, contentDOM: dom };
          dom.className = 'wp-task' + (node.attrs.checked ? ' wp-task-done' : '');
          const box = document.createElement('span');
          box.className = 'wp-task-box';
          box.contentEditable = 'false';
          box.textContent = node.attrs.checked ? '☑' : '☐';
          box.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const pos = getPos();
            if (pos === undefined) return;
            const n = view.state.doc.nodeAt(pos);
            if (n) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, checked: !n.attrs.checked }));
          });
          const content = document.createElement('div');
          content.className = 'wp-task-text';
          dom.append(box, content);
          return { dom, contentDOM: content };
        },
        // a ::: container (UE6): its heading in the note's digits; the content is editable
        // drawn with the preview's own markup and classes, so it looks the same in every view
        container: (node) => {
          const digits = (x: string) => (self.arabicNumbers ? x.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]) : x);
          const academic = String(node.attrs.cls).startsWith('academic-block');
          const dom = document.createElement(academic ? 'figure' : 'div');
          dom.className = node.attrs.cls || `wp-container wp-container-${node.attrs.kind}`;
          dom.dir = node.attrs.dir ?? 'auto';
          if (!academic) {
            if (!node.attrs.cls) dom.dataset.label = digits(String(node.attrs.label));
            return { dom, contentDOM: dom };
          }
          // the preview's <summary>: the block's label in its colour, then its title
          const head = document.createElement('div');
          head.className = 'wp-summary';
          head.contentEditable = 'false';
          const label = document.createElement('span');
          label.className = 'block-label';
          label.textContent = digits(String(node.attrs.label));
          head.appendChild(label);
          if (node.attrs.title) {
            const title = document.createElement('span');
            title.className = 'block-title';
            title.textContent = ' ' + node.attrs.title;
            head.appendChild(title);
          }
          const body = document.createElement('div');
          body.className = 'wp-block-body';
          dom.append(head, body);
          return { dom, contentDOM: body };
        },
      },
      handleKeyDown: (_view, e) => opts.onKeydown?.(e) ?? false,
      // pasted HTML from Word / Google Docs / the web: cleaned first (UE11)
      transformPastedHTML: (html) => cleanPastedHtml(html, opts.paragraphStyles?.() ?? []),
      // a formula or footnote mark opens its editor on a click (SP1 / UE4)
      handleClickOn: (_view, _pos, node, nodePos, _e, direct) => {
        if (editableAtom(node)) {
          self.editAtom(nodePos);
          return true;
        }
        // a protected block (equation, poem, figure, theorem …) opens its editor (UE5)
        if (direct && node.type === S.nodes.raw_block && !isHidden(node)) {
          self.editBlock(nodePos);
          return true;
        }
        return false;
      },
      dispatchTransaction(tr) {
        // a picture's measured or dragged size, in the note's terms (percent of the text width)
        tr = adoptPictureSizes(self.view.state, tr) ?? tr;
        const picture = tr.getMeta(PICTURE_META) as { kind: string; pos: number; before?: PMNode } | undefined;
        const state = self.view.state.apply(tr);
        self.view.updateState(state);
        if (picture?.kind === 'measured') {
          // only the screen changed: the picture keeps its source, nothing is written
          const src = picture.before && self.sources.get(picture.before);
          const now = state.doc.nodeAt(picture.pos);
          if (src !== undefined && now) self.sources.set(now, src);
        } else if (tr.docChanged && !tr.getMeta(renderedKey)) {
          self.scheduleWrite();
          opts.onDocChange?.();
          // numbering in protected blocks (equations, theorems) follows edits once typing settles
          self.renderBlocksLater(undefined, 1000);
        }
        opts.onInfo?.(self.info());
      },
    });
    this.computeMarkdown(); // block starts
    // the format painter paints when a selection is made with the mouse
    this.view.dom.addEventListener('mouseup', () => setTimeout(() => this.paint(), 0));
    opts.onInfo?.(this.info());
    this.renderBlocksLater(markdown);
  }

  private createState(markdown: string): EditorState {
    // the note's open document when it has one (M1): no Markdown parse
    const open = this.opts.documentFor?.(markdown);
    const loaded = open
      ? { doc: open.doc, sources: open.sources ?? new WeakMap<PMNode, string>() }
      : markdownToDoc(markdown, { bibEntries: this.opts.bibEntries, renderBlocks: false });
    const sources = loaded.sources;
    // documents saved before picture blocks: their picture paragraphs become pictures
    const doc = liftPictures(loaded.doc, sources);
    this.arabicNumbers = usesArabicNumbers(markdown, { digitStyle: this.opts.digitStyle?.() });
    this.abjadLists = /^(abjad|أبجد|ابجد)$/i.test(String(parseFrontMatter(markdown).meta['list-numbering'] ?? '').trim());
    this.sources = sources;
    this.memo = new WeakMap();
    const opts = this.opts;
    const listItem = S.nodes.list_item;
    return EditorState.create({
      doc,
      plugins: [
        inputRules({
          rules: [
            wrappingInputRule(/^\s*([-+*])\s$/, S.nodes.bullet_list),
            wrappingInputRule(/^(\d+)\.\s$/, S.nodes.ordered_list, (m) => ({ order: Number(m[1]) })),
            wrappingInputRule(/^\s*>\s$/, S.nodes.blockquote),
            textblockTypeInputRule(/^(#{1,6})\s$/, S.nodes.heading, (m) => ({ level: m[1].length })),
            mathInputRule,
            taskInputRule,
            // ``` (and a language) starts a code block; --- on its own line is a divider (UE5)
            textblockTypeInputRule(/^```([A-Za-z0-9_+#.-]*)\s$/, S.nodes.code_block, (m) => ({ lang: m[1] })),
            dividerInputRule,
          ],
        }),
        // before the keymaps: while open, the slash menu owns the arrows, Enter, Tab and Esc
        slashMenuPlugin(() => this.slashItems()),
        // poems (M2): Enter / Tab between hemistichs and verses
        poemKeymap(),
        // find and replace (Ctrl+F / Ctrl+H): highlighted matches
        findPlugin(),
        // pictures: prosemirror-image-plugin (drop, paste, resize, caption) and their toolbar
        ...picturePlugins({
          resolve: (src) => this.resolveImage(src),
          importImage: opts.importImage,
          crop: opts.cropImage,
        }),
        triggerMenuPlugin({
          key: citeKey,
          trigger: '@',
          className: 'wp-cite-menu',
          emptyText: t('wp.citationEmpty'),
          items: (q) => citationChoices(this.opts.bibEntries ?? [], q).map((c) => ({ ...c, icon: '@', run: () => this.insertMarkdown(c.markdown) })),
        }),
        triggerMenuPlugin({
          key: wikiKey,
          trigger: '[[',
          className: 'wp-wiki-menu',
          emptyText: t('wp.notesEmpty'),
          items: (q) => noteChoices(this.opts.notes?.() ?? [], q).map((c) => ({ ...c, icon: '🔗', run: () => this.insertMarkdown(c.markdown) })),
        }),
        suggestionPlugin(() => opts.isSuggesting()),
        // tables: Tab / Shift+Tab move between cells; Enter does nothing (a cell is one line in Markdown)
        // drag a column's border to size it (Word's column widths); the table keeps its caption
        columnResizing({ View: CaptionTableView, cellMinWidth: 40, lastColumnResizable: false }),
        tableEditing(),
        keymap({
          Tab: goToNextCell(1),
          'Shift-Tab': goToNextCell(-1),
          Enter: (state) => isInTable(state) && !(state.selection instanceof NodeSelection),
          // hidden footnote definitions are stepped over (footnote-plugin.ts)
          // Backspace at the start of a list item outdents it, as in Word (UE7)
          Backspace: chainCommands(joinOverHiddenDefs(-1), liftAtItemStart),
          Delete: joinOverHiddenDefs(1),
          'Mod-Alt-f': () => {
            this.insertFootnote();
            return true;
          },
          'Mod-t': () => {
            this.insertTable();
            return true;
          },
        }),
        keymap({
          'Mod-z': undo,
          'Mod-y': redo,
          'Shift-Mod-z': redo,
          'Mod-b': toggleMark(S.marks.strong),
          'Mod-i': toggleMark(S.marks.em),
          'Mod-Space': (state, dispatch) => this.clearFormattingCmd(state, dispatch),
          // blocks (UE1)
          'Mod-Shift-ArrowUp': moveBlock(-1),
          'Mod-Shift-ArrowDown': moveBlock(1),
          'Mod-d': duplicateBlock(),
          // fold / unfold the caret's section (UE8)
          'Mod-.': toggleFoldAtCaret,
          // a page break, as in Word (M2)
          'Mod-Enter': () => {
            this.insertPageBreak();
            return true;
          },
          // find and replace, as in Word
          'Mod-f': () => (window.dispatchEvent(new CustomEvent('sw-find', { detail: { replace: false, query: this.selectionText()?.text ?? '' } })), true),
          'Mod-h': () => (window.dispatchEvent(new CustomEvent('sw-find', { detail: { replace: true, query: this.selectionText()?.text ?? '' } })), true),
          // alignment, as in Word (Ctrl+E centre, Ctrl+J justify)
          'Mod-e': () => (this.setAlignment(this.info().alignment === 'توسيط' ? null : 'توسيط'), true),
          'Mod-j': () => (this.setAlignment(this.info().alignment === 'ضبط' ? null : 'ضبط'), true),
          // grow / shrink the selected text one size style, as in Word (Ctrl+Shift+> / <;
          // Ctrl+] / [ already move list items)
          'Mod->': () => (this.stepCharSize(1), true),
          'Mod-<': () => (this.stepCharSize(-1), true),
          'Mod-Shift-.': () => (this.stepCharSize(1), true),
          'Mod-Shift-,': () => (this.stepCharSize(-1), true),
          'Mod-u': () => {
            this.toggleUnderline();
            return true;
          },
          'Mod-m': () => {
            this.insertMath();
            return true;
          },
          // Enter: a new paragraph keeps the paragraph style and the note's line layout
          // (after a heading: a plain paragraph)
          Enter: chainCommands(
            (state) => {
              // Enter on a selected formula or footnote mark edits it
              const sel = state.selection;
              if (!(sel instanceof NodeSelection) || !editableAtom(sel.node)) return false;
              this.editAtom(sel.from);
              return true;
            },
            splitListItem(listItem),
            newlineInCode,
            createParagraphNear,
            liftEmptyBlock,
            splitBlockAs((node, atEnd) => {
              const heading = node.type === S.nodes.heading;
              if (heading && atEnd) return { type: S.nodes.paragraph, attrs: { gap: node.attrs.gap } };
              return { type: node.type, attrs: { ...node.attrs } };
            }),
          ),
          'Mod-[': liftListItem(listItem),
          'Mod-]': sinkListItem(listItem),
          'Shift-Tab': liftListItem(listItem),
          Tab: sinkListItem(listItem),
        }),
        keymap(baseKeymap),
        history(),
        gapCursor(),
        dropCursor(),
        commentPlugin,
        pageLinkPlugin,
        codeHighlightPlugin(),
        focusModePlugin(),
        spellingPlugin(),
        foldPlugin(
          (ids) => this.opts.folds?.save(ids),
          () => this.opts.folds?.load() ?? [],
        ),
        footnotePlugin(
          (pos) => this.editAtom(pos),
          () => this.arabicNumbers,
        ),
        blockHandlePlugin({
          openMenu: (index, anchor) => this.openBlockMenu(index, anchor),
          addBelow: (index) => this.addBelow(index),
        }),
        bubblePlugin({
          toggleMark: (name) => this.toggleMark(name),
          toggleUnderline: () => this.toggleUnderline(),
          characterStyles: () => opts.characterStyles?.() ?? [],
          toggleCharStyle: (name) => this.toggleCharStyle(name),
          setLink: (href) => this.setLink(href),
          toFormula: () => this.selectionToFormula(),
          clearFormatting: () => this.clearFormatting(),
          convertDigits: () => this.run(convertSelectionDigits),
          comment: opts.onComment ? () => opts.onComment!() : undefined,
        }),
      ],
    });
  }

  /* ── Markdown sync ── */

  /** Replace the document (the note changed outside the editor). Undo history starts afresh. */
  setMarkdown(markdown: string): void {
    clearTimeout(this.writeTimer);
    this.view.updateState(this.createState(markdown));
    this.computeMarkdown();
    this.opts.onInfo?.(this.info());
    this.renderBlocksLater(markdown);
  }

  /**
   * Protected blocks (equations, tables, theorems …) are shown as their source
   * at first and get their rendered HTML once the document is on screen (SP1):
   * rendering a long note up front took seconds. The full render keeps the
   * numbering (equations, footnotes) right. Not an edit: no undo step, no write.
   */
  private renderTimer: ReturnType<typeof setTimeout> | undefined;
  private renderBlocksLater(markdown?: string, delay = 50) {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(async () => {
      if (this.destroyed) return;
      const md = markdown ?? this.computeMarkdown();
      // in a worker (UE5): the page stays responsive; numbering follows the whole note
      const r = await renderBlocks(md, { bibEntries: this.opts.bibEntries, digitStyle: this.opts.digitStyle?.() });
      if (!r || this.destroyed) return;
      const bySource = new Map<string, string>();
      r.blockRanges.forEach((range, k) => {
        if (range) bySource.set(md.slice(range[0], range[1]).trim(), r.blockHtml[k]);
      });
      const state = this.view.state;
      const tr = state.tr;
      const moved: [number, PMNode][] = [];
      state.doc.forEach((node, offset, index) => {
        if (node.type !== S.nodes.raw_block) return;
        const raw = bySource.get(String(node.attrs.source).trim());
        // images point into the workspace (assets/…), as in the preview
        const html = raw && this.opts.resolveAssets ? this.opts.resolveAssets(raw) : raw;
        // new or changed (an equation number moved): update; the node view re-renders lazily
        if (!html || html === node.attrs.html) return;
        tr.setNodeMarkup(offset, undefined, { ...node.attrs, html });
        moved.push([index, node]);
      });
      if (!tr.docChanged) return;
      tr.setMeta(renderedKey, true).setMeta('addToHistory', false);
      this.view.dispatch(tr);
      // the new nodes still have their old (byte-identical) source
      const doc = this.view.state.doc;
      for (const [index, old] of moved) {
        const src = this.sources.get(old);
        if (src !== undefined) this.sources.set(doc.child(index), src);
      }
    }, delay);
  }

  private scheduleWrite() {
    clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => this.flush(), 120);
  }

  /** The document as it is now, with the original Markdown of untouched imported blocks. */
  currentDocument(): { doc: PMNode; sources: WeakMap<PMNode, string> } {
    return { doc: this.view.state.doc, sources: this.sources };
  }

  /** Write pending changes now (before a mode switch, a save …). */
  flush(): void {
    clearTimeout(this.writeTimer);
    this.writeTimer = undefined;
    this.opts.onMarkdown(this.computeMarkdown());
  }

  /** The note's Markdown; also records where each top-level block starts in it. */
  computeMarkdown(): string {
    const doc = this.view.state.doc;
    let out = '';
    const starts: number[] = [];
    doc.forEach((node, _o, i) => {
      const gap: string = node.attrs.gap ?? '';
      out += i === 0 ? gap : gap.includes('\n') ? gap : '\n\n';
      starts.push(out.length);
      let md = this.sources.get(node) ?? this.memo.get(node);
      if (md === undefined) {
        md = blockMarkdown(node);
        this.memo.set(node, md);
      }
      out += md;
    });
    this.blockStarts = starts;
    return out + (doc.attrs.tail ?? '');
  }

  /** Source position of the top-level block holding document position `pos`. */
  private sourceOfPos(pos: number): number {
    const index = this.view.state.doc.resolve(Math.min(pos, this.view.state.doc.content.size)).index(0);
    return this.blockStarts[index] ?? 0;
  }

  private openSourceAt(pos: number | undefined) {
    if (pos === undefined) return;
    this.flush();
    this.opts.onOpenSource?.(this.sourceOfPos(pos));
  }

  /** Scroll to (and put the caret at) the block holding source position `pos`. */
  revealSource(pos: number): void {
    let index = 0;
    for (let i = 0; i < this.blockStarts.length; i++) if (this.blockStarts[i] <= pos) index = i;
    const doc = this.view.state.doc;
    let p = 0;
    doc.forEach((_n, offset, i) => {
      if (i === index) p = offset;
    });
    const node = doc.child(Math.min(index, doc.childCount - 1));
    const inside = node.isTextblock ? p + 1 : p;
    const sel = node.isTextblock || node.isBlock && !node.isAtom ? TextSelection.near(doc.resolve(inside)) : TextSelection.near(doc.resolve(p));
    this.view.dispatch(this.view.state.tr.setSelection(sel).scrollIntoView());
    this.view.focus();
  }

  /** Source position of the first block visible in the scroller (mode switches). */
  topSource(scroller: HTMLElement): number {
    const top = scroller.getBoundingClientRect().top + 4;
    const hit = this.view.posAtCoords({ left: scroller.getBoundingClientRect().left + scroller.clientWidth / 2, top });
    return hit ? this.sourceOfPos(hit.pos) : 0;
  }

  /* ── commands ── */

  private run(cmd: Command): boolean {
    const ok = cmd(this.view.state, this.view.dispatch);
    this.view.focus();
    return ok;
  }

  /** Run a ProseMirror command on the document (editor-api.ts, side panels). */
  command(cmd: Command): boolean {
    return this.run(cmd);
  }

  /** Source position of the caret's block (dialogs that ask for the selection). */
  selectionSource(): number {
    this.computeMarkdown();
    return this.sourceOfPos(this.view.state.selection.from);
  }

  undo() {
    this.run(undo);
  }
  redo() {
    this.run(redo);
  }
  toggleMark(name: 'strong' | 'em' | 'strike' | 'code') {
    this.run(toggleMark(S.marks[name] as MarkType));
  }

  /** Apply a paragraph style (null removes it) to every paragraph/heading in the selection. */
  setParagraphStyle(name: string | null) {
    this.run((state, dispatch) => {
      const tr = state.tr;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (node.isTextblock) {
          // an alignment held as the style moves beside the new style, so it is kept
          const cur = node.attrs.style as string | null;
          const extra = node.attrs.extra as { classes?: string[]; style?: string } | null;
          if (cur && PARAGRAPH_MODIFIERS.includes(cur) && name && !PARAGRAPH_MODIFIERS.includes(name)) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, style: name, extra: { ...(extra ?? {}), classes: [...(extra?.classes ?? []), cur] } });
          } else if (!name && cur && PARAGRAPH_MODIFIERS.includes(cur)) {
            // no own style to remove: the alignment / spacing / indent stays
          } else if (!name && extra?.classes?.length) {
            // the own style goes; the first name beside it takes its place
            const [first, ...rest] = extra.classes;
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, style: first, extra: rest.length || extra.style ? { ...(extra.style ? { style: extra.style } : {}), classes: rest } : null });
          } else tr.setNodeMarkup(pos, undefined, { ...node.attrs, style: name });
        }
        return !node.isTextblock;
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  /**
   * Align the selected paragraphs (Word's alignment buttons): an alignment
   * style beside the paragraph's own style; null removes it.
   */
  setAlignment(name: string | null) {
    this.setParagraphModifier(ALIGN_NAMES, name);
  }

  /** Switch a paragraph style that sits beside the paragraph's own (borders, first-line indent …) on or off. */
  toggleParagraphStyle(name: string) {
    const on = this.info().paragraphNames.includes(name);
    this.setParagraphModifier([name], on ? null : name);
  }

  /** Put the caret's block in a block quote, or take it out (Word's quote button). */
  toggleQuote() {
    this.run(turnInto(blockKind(this.view.state) === 'quote' ? 'paragraph' : 'quote'));
  }

  /** Line spacing (a LINE_SPACING_STYLES name, null = the style's own). */
  setLineSpacing(name: string | null) {
    this.setParagraphModifier(SPACING_NAMES, name);
  }

  /**
   * Increase / decrease indent: a list item moves a level in or out; a
   * paragraph steps through the indent styles (INDENT_STYLES).
   */
  stepIndent(dir: 1 | -1) {
    const info = this.info();
    if (info.list) {
      this.run(dir > 0 ? sinkListItem(S.nodes.list_item) : liftListItem(S.nodes.list_item));
      return;
    }
    const i = info.indent ? INDENT_NAMES.indexOf(info.indent) : -1;
    const next = Math.max(-1, Math.min(INDENT_NAMES.length - 1, i + dir));
    this.setParagraphModifier(INDENT_NAMES, next < 0 ? null : INDENT_NAMES[next]);
  }

  /**
   * Set one name of a family of paragraph styles (alignment, spacing, indent)
   * beside each selected paragraph's own style, replacing the family's other
   * names; null removes the family's name.
   */
  private setParagraphModifier(family: readonly string[], name: string | null) {
    this.run((state, dispatch) => {
      const tr = state.tr;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (!node.isTextblock) return true;
        const extra = node.attrs.extra as { classes?: string[]; style?: string } | null;
        let style = node.attrs.style as string | null;
        const classes = (extra?.classes ?? []).filter((c) => !family.includes(c));
        if (style && family.includes(style)) style = classes.shift() ?? null;
        if (name) {
          if (style) classes.push(name);
          else style = name;
        }
        const nextExtra = classes.length || extra?.style ? { ...(extra?.style ? { style: extra.style } : {}), classes } : null;
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, style, extra: nextExtra });
        return false;
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  /** An image's address as the page can load it, once the workspace is known. */
  resolveImage(src: string): Promise<string> {
    return this.opts.resolveImage ? this.opts.resolveImage(src) : Promise.resolve(this.assetUrl(src));
  }

  /** An image's address as the page can load it (assets/… in the workspace). */
  assetUrl(src: string): string {
    if (!/^assets\//.test(src) || !this.opts.resolveAssets) return src;
    const m = /src="([^"]*)"/.exec(this.opts.resolveAssets(`src="${src}"`));
    return m ? m[1] : src;
  }

  /* ── find and replace (find.ts) ── */

  /** Search the document; returns the number of matches and the current one (0-based). */
  find(query: string, o: FindOptions): { count: number; current: number } {
    this.view.dispatch(setSearch(this.view.state, query, o));
    const s = findKey.getState(this.view.state);
    if (s && s.current >= 0) {
      const tr = step(this.view.state, 1);
      // step moves on; go back to the first match at or after the caret
      if (tr) this.view.dispatch(step(this.view.state.apply(tr), -1) ?? tr);
    }
    const after = findKey.getState(this.view.state);
    return { count: after?.matches.length ?? 0, current: after?.current ?? -1 };
  }

  findStep(dir: 1 | -1): { count: number; current: number } {
    const tr = step(this.view.state, dir);
    if (tr) this.view.dispatch(tr);
    const s = findKey.getState(this.view.state);
    return { count: s?.matches.length ?? 0, current: s?.current ?? -1 };
  }

  replaceOne(text: string): { count: number; current: number } {
    const tr = replaceCurrent(this.view.state, text);
    if (tr) this.view.dispatch(tr);
    return this.findStep(1);
  }

  replaceEvery(text: string): number {
    const r = replaceAll(this.view.state, text);
    if (!r) return 0;
    this.view.dispatch(r.tr);
    return r.count;
  }

  clearFind() {
    this.view.dispatch(clearSearch(this.view.state));
  }

  /* ── the format painter: copy the caret's formatting, paint it on the next selection ── */
  private painter: { marks: readonly Mark[]; style: string | null; extra: unknown } | null = null;

  /** Arm the painter with the formatting at the caret (a second call disarms it). */
  togglePainter() {
    if (this.painter) {
      this.painter = null;
    } else {
      const { $from } = this.view.state.selection;
      const marks = (this.view.state.storedMarks ?? $from.marks()).filter((m) => PAINTED.includes(m.type.name));
      this.painter = { marks, style: $from.parent.attrs.style ?? null, extra: $from.parent.attrs.extra ?? null };
    }
    this.view.dom.classList.toggle('wp-painting', !!this.painter);
    this.opts.onInfo?.(this.info());
    this.view.focus();
  }

  /** Paint the armed formatting on the selection (called when a selection is made). */
  private paint() {
    const p = this.painter;
    const { from, to, empty } = this.view.state.selection;
    if (!p || empty) return;
    const tr = this.view.state.tr;
    for (const name of PAINTED) tr.removeMark(from, to, S.marks[name]);
    for (const m of p.marks) tr.addMark(from, to, m);
    this.view.state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock) tr.setNodeMarkup(pos, undefined, { ...node.attrs, style: p.style, extra: p.extra });
      return !node.isTextblock;
    });
    this.view.dispatch(tr);
    this.painter = null;
    this.view.dom.classList.remove('wp-painting');
    this.opts.onInfo?.(this.info());
  }

  /** 0 = paragraph, 1–6 = heading. */
  setHeading(level: number) {
    this.run((state, dispatch) => {
      const tr = state.tr;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (!node.isTextblock) return true;
        const type = level ? S.nodes.heading : S.nodes.paragraph;
        tr.setNodeMarkup(pos, type, level ? { ...node.attrs, level } : { gap: node.attrs.gap, style: node.attrs.style, extra: node.attrs.extra });
        return false;
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  toggleList(kind: 'bullet' | 'ordered') {
    const type = kind === 'bullet' ? S.nodes.bullet_list : S.nodes.ordered_list;
    const current = this.info().list;
    if (current === kind) this.run(liftListItem(S.nodes.list_item));
    else this.run(chainCommands(wrapInList(type), liftListItem(S.nodes.list_item)));
  }

  /** Underline (U, Ctrl+U): the "تسطير" character style, stored as [text]{.تسطير}. */
  toggleUnderline() {
    this.run(toggleMark(S.marks.underline));
  }

  /**
   * Toggle a named character style on the selection (M2: styles add up —
   * a word can be both a term and a foreign word). Removed when every
   * selected character already has it.
   */
  toggleCharStyle(name: string) {
    if (name === UNDERLINE) return this.toggleUnderline();
    this.run((state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (empty) return false;
      const type = S.marks.char_style;
      const names = (m: Mark | undefined) => (m ? [String(m.attrs.name), ...((m.attrs.extra?.classes as string[] | undefined) ?? [])] : []);
      let all = true;
      state.doc.nodesBetween(from, to, (n) => {
        if (n.isText && !names(type.isInSet(n.marks)).includes(name)) all = false;
      });
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (!n.isText) return;
        const a = Math.max(from, pos);
        const b = Math.min(to, pos + n.nodeSize);
        const m = type.isInSet(n.marks);
        const style = m?.attrs.extra?.style as string | undefined;
        let list = names(m);
        list = all ? list.filter((x) => x !== name) : list.includes(name) ? list : [...list, name];
        tr.removeMark(a, b, type);
        if (list.length)
          tr.addMark(a, b, type.create({ name: list[0], extra: list.length > 1 || style ? { classes: list.slice(1), ...(style ? { style } : {}) } : null }));
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  /**
   * Grow / shrink the selected text one step (Word's A↑ / A↓): the size
   * character styles (SIZE_STYLES), one at a time, beside the span's others.
   */
  stepCharSize(dir: 1 | -1) {
    const cur = this.info().charSize;
    const i = SIZE_STEPS.indexOf(cur);
    const next = SIZE_STEPS[Math.max(0, Math.min(SIZE_STEPS.length - 1, (i < 0 ? 1 : i) + dir))];
    this.setCharFamily(SIZE_NAMES, next);
  }

  /** Remove every character style except the ribbon's own (underline, size): the character-style box's "none". */
  clearCharStyles(keep: readonly string[]) {
    this.run((state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (empty) return false;
      const type = S.marks.char_style;
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (!n.isText) return;
        const m = type.isInSet(n.marks);
        if (!m) return;
        const a = Math.max(from, pos);
        const b = Math.min(to, pos + n.nodeSize);
        const style = m.attrs.extra?.style as string | undefined;
        const list = [String(m.attrs.name), ...((m.attrs.extra?.classes as string[] | undefined) ?? [])].filter((x) => keep.includes(x));
        // a span with direct formatting (style="…") and no style left keeps its mark: never drop what the note holds
        if (!list.length && style) return;
        tr.removeMark(a, b, type);
        if (list.length)
          tr.addMark(a, b, type.create({ name: list[0], extra: list.length > 1 || style ? { classes: list.slice(1), ...(style ? { style } : {}) } : null }));
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  /** Put one name of a family of character styles on the selection (null removes the family). */
  setCharStyleIn(family: readonly string[], name: string | null) {
    this.setCharFamily(family, name);
  }

  private setCharFamily(family: readonly string[], name: string | null) {
    this.run((state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (empty) return false;
      const type = S.marks.char_style;
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (!n.isText) return;
        const a = Math.max(from, pos);
        const b = Math.min(to, pos + n.nodeSize);
        const m = type.isInSet(n.marks);
        const style = m?.attrs.extra?.style as string | undefined;
        const list = (m ? [String(m.attrs.name), ...((m.attrs.extra?.classes as string[] | undefined) ?? [])] : []).filter((x) => !family.includes(x));
        if (name) list.push(name);
        tr.removeMark(a, b, type);
        if (list.length)
          tr.addMark(a, b, type.create({ name: list[0], extra: list.length > 1 || style ? { classes: list.slice(1), ...(style ? { style } : {}) } : null }));
      });
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  private clearFormattingCmd(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
    const { from, to, empty } = state.selection;
    if (empty) return false;
    let tr = state.tr;
    for (const m of [S.marks.strong, S.marks.em, S.marks.strike, S.marks.underline, S.marks.char_style, S.marks.code]) tr = tr.removeMark(from, to, m);
    if (dispatch) dispatch(tr);
    return true;
  }

  clearFormatting() {
    this.run((s, d) => this.clearFormattingCmd(s, d));
  }

  /* ── blocks (UE1) ── */

  /** Put the caret at the start of block `index` (so block commands act on it). */
  private selectBlock(index: number): boolean {
    const b = blockAt(this.view.state.doc, index);
    if (!b) return false;
    const sel = b.node.isTextblock || !b.node.isAtom ? TextSelection.near(this.view.state.doc.resolve(b.pos + 1)) : NodeSelection.create(this.view.state.doc, b.pos);
    this.view.dispatch(this.view.state.tr.setSelection(sel));
    return true;
  }

  /** The block handle's menu: turn into…, duplicate, move, delete. */
  openBlockMenu(index: number, anchor: DOMRect) {
    if (!this.selectBlock(index)) return;
    const state = this.view.state;
    const textual = state.selection.$from.parent.isTextblock && !state.selection.$from.parent.type.spec.tableRole;
    const kind = textual ? blockKind(state) : null;
    const kinds: [BlockKind, string, string][] = [
      ['paragraph', t('wp.body'), '¶'],
      ['h1', t('wp.heading', { level: 1 }), 'H1'],
      ['h2', t('wp.heading', { level: 2 }), 'H2'],
      ['h3', t('wp.heading', { level: 3 }), 'H3'],
      ['bullet', t('wp.bullets'), '•'],
      ['ordered', t('wp.numbers'), '١.'],
      ['quote', t('blockMenu.quote'), '❝'],
    ];
    const items: PopupItem[] = [
      ...kinds.map(([k, label, icon]) => ({
        id: k,
        label,
        icon,
        group: t('blockMenu.turnInto'),
        checked: textual ? kind === k : undefined,
        disabled: !textual,
        run: () => this.run(turnInto(k)),
      })),
      { id: 'duplicate', label: t('blockMenu.duplicate'), icon: '⧉', hint: 'Ctrl+D', group: t('blockMenu.block'), run: () => this.run(duplicateBlock(index)) },
      { id: 'up', label: t('blockMenu.moveUp'), icon: '↑', hint: 'Ctrl+Shift+↑', group: t('blockMenu.block'), disabled: index === 0, run: () => this.run(moveBlock(-1, index)) },
      {
        id: 'down',
        label: t('blockMenu.moveDown'),
        icon: '↓',
        hint: 'Ctrl+Shift+↓',
        group: t('blockMenu.block'),
        disabled: index >= state.doc.childCount - 1,
        run: () => this.run(moveBlock(1, index)),
      },
      { id: 'delete', label: t('blockMenu.delete'), icon: '🗑', group: t('blockMenu.block'), run: () => this.run(deleteBlock(index)) },
    ];
    const b = blockAt(state.doc, index);
    if (b && b.node.type === S.nodes.container) {
      items.unshift({ id: 'settings', label: t('blockMenu.settings'), icon: '⚙', group: t('blockMenu.block'), run: () => this.editContainerHead(b.pos, anchor) });
    }
    openMenu(items, anchor, () => this.view.focus());
  }

  /** Edit a container's opening line (type, label, title — `::: نظرية {#pyth} عنوان`), UE6. */
  editContainerHead(pos: number, anchor: DOMRect) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== S.nodes.container) return;
    openAtomEditor({
      kind: 'citation', // one line, with a preview
      value: node.attrs.open,
      anchor,
      preview: (line) => {
        const { doc } = markdownToDoc(`${line}\n…\n${/^\s*(:{3,})/.exec(line)?.[1] ?? ':::'}\n`, { renderBlocks: false });
        const c = doc.firstChild;
        return c && c.type === S.nodes.container ? escapeHtml(c.attrs.label) : `<span class="wp-popover-invalid">${escapeHtml(t('blockMenu.notContainer'))}</span>`;
      },
      commit: (line) => {
        const now = this.view.state.doc.nodeAt(pos);
        if (!now || now.type !== S.nodes.container || !line || line === now.attrs.open) return this.view.focus();
        // re-read the container with its new opening line, so its kind and heading follow
        const md = blockMarkdown(now.type.create({ ...now.attrs, open: line }, now.content));
        const { doc } = markdownToDoc(md + '\n', { bibEntries: this.opts.bibEntries, renderBlocks: false });
        const fresh = doc.firstChild;
        if (!fresh || doc.childCount !== 1) return this.view.focus();
        this.view.dispatch(this.view.state.tr.replaceWith(pos, pos + now.nodeSize, fresh.type.create({ ...fresh.attrs, gap: now.attrs.gap }, fresh.content)));
        this.view.focus();
      },
      cancel: () => this.view.focus(),
    });
  }

  /** “+” on a block: an empty paragraph below it, with the slash menu open. */
  addBelow(index: number) {
    const b = blockAt(this.view.state.doc, index);
    if (!b) return;
    const after = b.pos + b.node.nodeSize;
    const tr = this.view.state.tr.insert(after, S.nodes.paragraph.create({ gap: '\n\n' }));
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
    openSlashMenu(this.view);
  }

  /* ── slash menu (UE2) ── */

  /** Everything “/” can insert. Dialog items open the app's dialogs, which insert here (editor-api.ts). */
  slashItems(): SlashItem[] {
    const block = (k: BlockKind) => () => this.run(turnInto(k));
    const dialog = (id: Parameters<NonNullable<WpOptions['onOpenDialog']>>[0]) => () => this.opts.onOpenDialog?.(id);
    const basic = t('slash.basic');
    const math = t('slash.math');
    const sources = t('slash.sources');
    const refs = t('slash.references');
    const tools = t('slash.tools');
    const items: SlashItem[] = [
      { id: 'text', label: t('wp.body'), icon: '¶', group: basic, keywords: 'text paragraph نص فقرة', run: block('paragraph') },
      { id: 'h1', label: t('wp.heading', { level: 1 }), icon: 'H1', group: basic, keywords: 'heading title h1 عنوان رئيسي', run: block('h1') },
      { id: 'h2', label: t('wp.heading', { level: 2 }), icon: 'H2', group: basic, keywords: 'heading h2 عنوان فرعي', run: block('h2') },
      { id: 'h3', label: t('wp.heading', { level: 3 }), icon: 'H3', group: basic, keywords: 'heading h3 عنوان', run: block('h3') },
      { id: 'bullet', label: t('wp.bullets'), icon: '•', group: basic, keywords: 'bullet list ul قائمة نقاط', run: block('bullet') },
      { id: 'tasks', label: t('slash.tasks'), icon: '☑', hint: '[] ', group: basic, keywords: 'todo task checklist checkbox مهام قائمة مهمة', run: () => this.makeTaskList() },
      { id: 'ordered', label: t('wp.numbers'), icon: '١.', group: basic, keywords: 'numbered ordered list ol قائمة ترقيم', run: block('ordered') },
      { id: 'quote', label: t('blockMenu.quote'), icon: '❝', group: basic, keywords: 'quote blockquote اقتباس نقل', run: block('quote') },
      { id: 'table', label: t('slash.table'), icon: '▦', group: basic, keywords: 'table grid جدول', run: () => this.insertTable() },
      { id: 'math', label: t('slash.inlineMath'), icon: '∑', hint: 'Ctrl+M', group: math, keywords: 'math formula equation inline latex tex معادلة صيغة رياضيات', run: () => this.insertMath() },
      { id: 'equation', label: t('slash.equation'), icon: '∫', group: math, keywords: 'equation display numbered latex معادلة مرقمة مستقلة', run: () => this.insertDisplayMath() },
      { id: 'environment', label: t('slash.environment'), icon: '▢', group: math, keywords: 'theorem definition lemma proof example نظرية تعريف مبرهنة برهان مثال', run: dialog('environment') },
      { id: 'quran', label: t('slash.quran'), icon: '﴿﴾', group: sources, keywords: 'quran ayah verse surah قرآن آية سورة', run: dialog('quran') },
      { id: 'hadith', label: t('slash.hadith'), icon: '❞', group: sources, keywords: 'hadith sunnah bukhari muslim حديث سنة', run: dialog('hadith') },
      { id: 'citation', label: t('slash.citation'), icon: '@', hint: '@', group: refs, keywords: 'cite citation reference bibliography مرجع استشهاد توثيق', run: () => openTriggerMenu(this.view, citeKey, '@') },
      { id: 'footnote', label: t('slash.footnote'), icon: '¹', hint: 'Ctrl+Alt+F', group: refs, keywords: 'footnote note حاشية هامش تعليق', run: () => this.insertFootnote() },
      ...(this.opts.onNewPage
        ? [{ id: 'subpage', label: t('slash.subpage'), icon: '📄', group: refs, keywords: 'page subpage new note صفحة فرعية جديدة ملاحظة', run: () => this.newSubPage() }]
        : []),
      { id: 'xref', label: t('slash.xref'), icon: '↗', group: refs, keywords: 'cross reference ref equation theorem label إحالة مرجع داخلي معادلة نظرية', run: () => this.pickRef() },
      { id: 'wikilink', label: t('slash.wikilink'), icon: '🔗', hint: '[[', group: refs, keywords: 'link note page wiki رابط ملاحظة صفحة', run: () => openTriggerMenu(this.view, wikiKey, '[[') },
      { id: 'code', label: t('slash.code'), icon: '</>', hint: '```', group: tools, keywords: 'code program شيفرة برمجة', run: block('code') },
      { id: 'pagebreak', label: t('document.pageBreak'), icon: '⤓', hint: 'Ctrl+Enter', group: basic, keywords: 'page break new page فاصل صفحة جديدة', run: () => this.insertPageBreak() },
      { id: 'divider', label: t('slash.divider'), icon: '—', hint: '---', group: basic, keywords: 'divider rule line separator فاصل خط', run: () => this.insertDivider() },
      { id: 'date', label: t('slash.date'), icon: '📅', group: tools, keywords: 'date hijri gregorian تاريخ هجري ميلادي', run: dialog('date') },
      { id: 'tafqit', label: t('slash.tafqit'), icon: '١٢٣', group: tools, keywords: 'number words tafqit تفقيط رقم كتابة', run: dialog('tafqit') },
      { id: 'diacritic', label: t('slash.diacritic'), icon: 'ـَ', group: tools, keywords: 'diacritics tashkeel harakat تشكيل حركات', run: dialog('diacritic') },
      { id: 'dictionary', label: t('slash.dictionary'), icon: '📖', group: tools, keywords: 'dictionary lexicon meaning قاموس معجم لسان معنى', run: dialog('dictionary') },
      { id: 'calligraphy', label: t('slash.calligraphy'), icon: '✒', group: sources, keywords: 'calligraphy basmala khatt lawha خط لوحة بسملة ثلث رقعة كوفي نستعليق زخرفة', run: dialog('calligraphy') },
      {
        id: 'poetry',
        label: t('slash.poetry'),
        icon: '❦',
        group: sources,
        keywords: 'poetry verse poem shi3r شعر بيت قصيدة',
        run: () => this.insertPoem(),
      },
    ];
    if (this.opts.onNewSymbol) {
      const open = this.opts.onNewSymbol;
      items.push({ id: 'symbol', label: t('slash.symbol'), icon: 'ℵ', group: math, keywords: 'symbol custom macro command رمز مخصص أمر', run: () => open() });
    }
    // dialogs need the app; without it (tests) those items are left out
    const needsApp = ['environment', 'quran', 'hadith', 'date', 'tafqit', 'diacritic', 'dictionary', 'calligraphy'];
    const all = this.opts.onOpenDialog ? items : items.filter((i) => !needsApp.includes(i.id));
    // keep the groups together (the order of first appearance)
    const order = [...new Set(all.map((i) => i.group))];
    return all.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }

  /**
   * Insert Markdown from a dialog at the caret: a one-line snippet goes into
   * the text (a citation, a formula, a date); anything else becomes blocks
   * after the caret's block (an empty paragraph is replaced).
   */
  insertMarkdown(md: string) {
    const trimmed = md.replace(/^\s*\n|\n\s*$/g, '');
    if (!trimmed.trim()) return;
    const { doc, sources } = markdownToDoc(trimmed + '\n', { bibEntries: this.opts.bibEntries, renderBlocks: false });
    const state = this.view.state;
    const oneLine = !trimmed.includes('\n') && !md.startsWith('\n') && doc.childCount === 1 && doc.child(0).type === S.nodes.paragraph;
    let tr: Transaction;
    if (oneLine && state.selection.$from.parent.isTextblock) {
      // Markdown drops a paragraph's edge spaces; a snippet keeps them (" [@key]")
      const lead = /^[ \t]*/.exec(trimmed)![0];
      const trail = /[ \t]*$/.exec(trimmed)![0];
      let content = doc.child(0).content;
      if (lead) content = Fragment.from(S.text(lead)).append(content);
      if (trail && trail !== trimmed) content = content.append(Fragment.from(S.text(trail)));
      tr = state.tr.replaceSelection(new Slice(content, 0, 0));
    } else {
      const $from = state.selection.$from;
      const here = $from.depth > 0 ? $from.node(1) : null;
      const replaceEmpty = !!here && here.type === S.nodes.paragraph && here.content.size === 0;
      // the blocks are written back exactly as the dialog wrote them (their parsed source is kept)
      const blocks: PMNode[] = [];
      doc.forEach((n, _o, i) => {
        const gap = i > 0 ? n.attrs.gap : replaceEmpty ? here!.attrs.gap : '\n\n';
        const node = i === 0 ? n.type.create({ ...n.attrs, gap }, n.content, n.marks) : n;
        const src = sources.get(n);
        if (src !== undefined) this.sources.set(node, src);
        blocks.push(node);
      });
      if (replaceEmpty) {
        const pos = $from.before(1);
        tr = state.tr.replaceWith(pos, pos + here!.nodeSize, blocks);
      } else {
        const after = $from.depth > 0 ? $from.after(1) : state.selection.to;
        tr = state.tr.insert(after, blocks);
      }
    }
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
    // protected blocks (equations, theorem boxes …) get their rendering
    this.renderBlocksLater(this.computeMarkdown());
  }

  /** The caret's block becomes a checklist (a bulleted list whose items have boxes), UE7. */
  makeTaskList() {
    this.run(turnInto('bullet'));
    this.run((state, dispatch) => {
      const $f = state.selection.$from;
      for (let d = $f.depth; d > 0; d--) {
        if ($f.node(d).type === S.nodes.list_item) {
          dispatch?.(state.tr.setNodeMarkup($f.before(d), undefined, { ...$f.node(d).attrs, checked: false }));
          return true;
        }
      }
      return false;
    });
  }

  /** A new page next to this note, and a link to it as a block of its own (UE9). */
  newSubPage() {
    const title = this.opts.onNewPage?.();
    if (title) this.insertMarkdown(`
[[${title}]]
`);
  }

  /* ── Write view (UE10) ── */

  /** Focus mode: dim all but the caret's block, typewriter scrolling. */
  setFocusMode(on: boolean) {
    if (focusKey.getState(this.view.state) === on) return;
    this.view.dispatch(this.view.state.tr.setMeta(focusKey, on).setMeta('addToHistory', false));
  }

  /** Underline these misspelled words (the spell check's result). */
  setMisspelled(words: string[]) {
    this.view.dispatch(this.view.state.tr.setMeta(spellKey, words).setMeta('addToHistory', false));
  }

  /** Words in the note (for the status bar). */
  wordCount(): number {
    let n = 0;
    this.view.state.doc.descendants((node) => {
      if (node.type === S.nodes.calligraphy) {
        n += specWords(parseCalligraphy(node.attrs.content).spec.text).length;
        return false;
      }
      if (node.isText) n += node.text!.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
      return true;
    });
    return n;
  }

  /* ── selection toolbar (UE3) ── */

  setLink(href: string) {
    this.run((state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (empty) return false;
      const tr = state.tr.removeMark(from, to, S.marks.link);
      if (href) tr.addMark(from, to, S.marks.link.create({ href }));
      dispatch?.(tr);
      return true;
    });
  }

  /** The selected text becomes an inline formula (its TeX is the text). */
  selectionToFormula() {
    const { from, to, empty } = this.view.state.selection;
    if (empty) return;
    const tex = this.view.state.doc.textBetween(from, to, ' ', ' ').replace(/^\$+|\$+$/g, '').trim();
    if (!tex) return;
    const tr = this.view.state.tr.replaceWith(from, to, mathAtom(tex, false));
    tr.setSelection(NodeSelection.create(tr.doc, from));
    this.view.dispatch(tr);
    this.view.focus();
  }

  /* ── protected blocks edited in place (UE5) ── */

  /**
   * Edit the protected block at `pos`: a display equation in the formula
   * popover (TeX, RTL, label); anything else as Markdown with a live preview.
   * A block whose new source parses into editable blocks becomes those blocks.
   */
  editBlock(pos: number, isNew = false) {
    const node = this.view.state.doc.nodeAt(pos);
    const dom = this.view.nodeDOM(pos) as HTMLElement | null;
    if (!node || node.type !== S.nodes.raw_block || !dom) return;
    const r = dom.getBoundingClientRect();
    const anchor = new DOMRect(r.left, r.top, r.width, Math.min(r.height, 40));
    const done = () => this.view.focus();
    const removeNew = () => {
      if (isNew && this.view.state.doc.nodeAt(pos) === node) this.view.dispatch(this.view.state.tr.delete(pos, pos + node.nodeSize));
      done();
    };
    const apply = (source: string) => {
      const now = this.view.state.doc.nodeAt(pos);
      if (!now || now.type !== S.nodes.raw_block) return done();
      if (!source.trim()) return removeNew();
      if (source === now.attrs.source) return done();
      const { doc, sources } = markdownToDoc(source + '\n', { bibEntries: this.opts.bibEntries, renderBlocks: false });
      const nodes: PMNode[] = [];
      doc.forEach((n, _o, i) => {
        const copy = n.type.create({ ...n.attrs, gap: i === 0 ? now.attrs.gap : n.attrs.gap }, n.content, n.marks);
        const src = sources.get(n);
        if (src !== undefined) this.sources.set(copy, src);
        nodes.push(copy);
      });
      this.view.dispatch(this.view.state.tr.replaceWith(pos, pos + now.nodeSize, nodes).scrollIntoView());
      this.renderBlocksLater(undefined, 0);
      done();
    };

    const eq = node.attrs.kind === 'math_block' ? parseDisplayMath(node.attrs.source) : null;
    if (eq) {
      openAtomEditor({
        kind: 'math',
        display: true,
        value: eq.tex,
        rtl: eq.rtl,
        label: eq.label,
        anchor,
        commit: (tex, rtl, label) => (tex ? apply(displayMathSource(tex, rtl, label ?? '')) : removeNew()),
        cancel: removeNew,
      });
      return;
    }
    openAtomEditor({
      kind: 'block',
      value: node.attrs.source,
      anchor,
      preview: (src) => {
        if (!src.trim()) return '';
        const html = renderDocument(src, { bibEntries: this.opts.bibEntries, digitStyle: this.opts.digitStyle?.() }).html;
        return this.opts.resolveAssets ? this.opts.resolveAssets(html) : html;
      },
      commit: (src) => apply(src),
      cancel: removeNew,
    });
  }

  /** A display equation after the caret's block (an empty paragraph is replaced), with its editor open. */
  insertDisplayMath() {
    const pos = this.insertBlockNode(S.nodes.raw_block.create({ gap: '\n\n', source: '$$\n\n$$', html: '', kind: 'math_block' }));
    this.editBlock(pos, true);
  }

  /** A new poem (M2), the caret in its first hemistich. */
  insertPoem() {
    const pos = this.insertBlockNode(newPoem());
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, pos + 3)));
    this.view.focus();
  }

  /** A page break below the caret's block; the caret goes to a new paragraph after it (M2). */
  insertPageBreak() {
    const pos = this.insertBlockNode(S.nodes.page_break.create({ gap: '\n\n' }));
    const tr = this.view.state.tr.insert(pos + 1, S.nodes.paragraph.create({ gap: '\n\n' }));
    tr.setSelection(TextSelection.create(tr.doc, pos + 2));
    this.view.dispatch(tr);
    this.view.focus();
  }

  /**
   * Give the calligraphy block at `pos` new fence content (CL5), as one undo
   * step. False when there is no calligraphy block there any more.
   */
  /**
   * The calligraphy panel the selection is on (selected, or next to the
   * caret), for the ribbon's خط عربي tab: it edits that panel instead of
   * inserting a new one. Null when there is none.
   */
  /**
   * The selected text as plain text, removed from the note (the ribbon turns it
   * into a calligraphy panel). Empty when nothing is selected.
   */
  takeSelectedText(): string {
    const sel = this.view.state.selection;
    if (sel.empty || !(sel instanceof TextSelection)) return '';
    const text = this.view.state.doc.textBetween(sel.from, sel.to, '\n', ' ').trim();
    if (text) this.view.dispatch(this.view.state.tr.deleteSelection());
    return text;
  }

  selectedCalligraphy(): { content: string; pos: number } | null {
    const sel = this.view.state.selection;
    if (sel instanceof NodeSelection && sel.node.type === S.nodes.calligraphy) return { content: sel.node.attrs.content, pos: sel.from };
    const $from = sel.$from;
    const after = $from.nodeAfter;
    if (after?.type === S.nodes.calligraphy) return { content: after.attrs.content, pos: $from.pos };
    const before = $from.nodeBefore;
    if (before?.type === S.nodes.calligraphy) return { content: before.attrs.content, pos: $from.pos - before.nodeSize };
    return null;
  }

  updateCalligraphy(pos: number, content: string): boolean {
    const node = this.view.state.doc.nodeAt(pos);
    if (node?.type !== S.nodes.calligraphy) return false;
    if (node.attrs.content !== content) {
      this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, content }));
    }
    this.view.focus();
    return true;
  }

  insertDivider() {
    const pos = this.insertBlockNode(S.nodes.horizontal_rule.create({ gap: '\n\n' }));
    const tr = this.view.state.tr.insert(pos + 1, S.nodes.paragraph.create({ gap: '\n\n' }));
    tr.setSelection(TextSelection.create(tr.doc, pos + 2));
    this.view.dispatch(tr);
    this.view.focus();
  }

  /** Put a top-level block after the caret's block (replacing an empty paragraph); its position. */
  private insertBlockNode(node: PMNode): number {
    const state = this.view.state;
    const $from = state.selection.$from;
    const here = $from.depth > 0 ? $from.node(1) : null;
    let tr: Transaction;
    let pos: number;
    if (here && here.type === S.nodes.paragraph && here.content.size === 0) {
      pos = $from.before(1);
      tr = state.tr.replaceWith(pos, pos + here.nodeSize, node.type.create({ ...node.attrs, gap: here.attrs.gap }, node.content));
    } else {
      pos = $from.depth > 0 ? $from.after(1) : state.selection.to;
      tr = state.tr.insert(pos, node);
    }
    this.view.dispatch(tr.scrollIntoView());
    return pos;
  }

  /* ── tables (SP1 / UE5) ── */

  /** Insert a table (a header row and two rows of three columns) after the caret's block. */
  insertTable(rows = 3, cols = 3) {
    const cell = (header: boolean) => (header ? S.nodes.table_header : S.nodes.table_cell).create({ align: null });
    const table = S.nodes.table.create(
      { gap: '\n\n', caption: null },
      Array.from({ length: rows }, (_, r) => S.nodes.table_row.create(null, Array.from({ length: cols }, () => cell(r === 0)))),
    );
    this.run((state, dispatch) => {
      const $from = state.selection.$from;
      const after = $from.depth > 0 ? $from.after(1) : state.selection.to;
      const tr = state.tr.insert(after, table);
      tr.setSelection(TextSelection.create(tr.doc, after + 3)); // the first header cell
      dispatch?.(tr.scrollIntoView());
      return true;
    });
  }

  /**
   * Columns for part of the document (Word's Columns): the selected blocks go
   * into a `::: أعمدة n` section; inside one already, `n` changes its count
   * and 1 takes the blocks out again.
   */
  setColumns(n: number) {
    this.run((state, dispatch) => {
      const { $from, $to } = state.selection;
      // already in a column section: change it
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type === S.nodes.container && node.attrs.kind === 'columns') {
          const pos = $from.before(d);
          if (!dispatch) return true;
          if (n <= 1) {
            const range = state.doc.resolve(pos + 1).blockRange(state.doc.resolve(pos + node.nodeSize - 1));
            const target = range && liftTarget(range);
            if (range && target !== null && target !== undefined) dispatch(state.tr.lift(range, target));
          } else {
            dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open: `::: ${COLUMNS_NAME} ${n}`, cls: `sw-columns cols-${n}`, label: '' }));
          }
          return true;
        }
      }
      if (n <= 1) return false;
      const range = $from.blockRange($to);
      if (!range) return false;
      // the section takes the place (and the blank lines before it) of the first block it holds
      const gap = range.parent.child(range.startIndex).attrs.gap ?? '\n\n';
      const wrapping = findWrapping(range, S.nodes.container, { open: `::: ${COLUMNS_NAME} ${n}`, kind: 'columns', cls: `sw-columns cols-${n}`, label: '', gap });
      if (!wrapping) return false;
      if (dispatch) dispatch(state.tr.wrap(range, wrapping).scrollIntoView());
      return true;
    });
  }

  /** Sort the table's body rows by the caret's column. */
  sortTable(ascending: boolean) {
    this.run(sortTable(ascending));
  }

  tableCommand(
    name: 'addRowAfter' | 'addRowBefore' | 'addColumnAfter' | 'addColumnBefore' | 'deleteRow' | 'deleteColumn' | 'deleteTable' | 'mergeCells' | 'splitCell',
  ) {
    // merging / splitting cells (M2): select cells by dragging across them, then merge
    const cmds = { addRowAfter, addRowBefore, addColumnAfter, addColumnBefore, deleteRow, deleteColumn, deleteTable, mergeCells, splitCell };
    this.run(cmds[name]);
  }

  /* ── inline items edited in place (SP1 / UE4) ── */

  /** Insert an empty formula at the caret and open its editor. */
  insertMath() {
    const { state } = this.view;
    const pos = state.selection.from;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const node = S.nodes.raw_inline.create({ kind: 'math', source: '$$', display: '', dir: null }, undefined, marks);
    this.view.dispatch(state.tr.replaceSelectionWith(node, false));
    this.editAtom(pos, true);
  }

  /** The citation atom for `[inner]`, formatted with the bibliography; null when it is not a citation. */
  private citationAtom(inner: string): PMNode | null {
    if (!inner.trim().startsWith('@') && !inner.includes('@')) return null;
    const { doc } = markdownToDoc(`[${inner.trim()}]\n`, { bibEntries: this.opts.bibEntries, renderBlocks: false });
    const p = doc.firstChild;
    const atom = p && p.childCount === 1 ? p.firstChild : null;
    return atom && atom.type === S.nodes.raw_inline && atom.attrs.kind === 'citation' ? atom : null;
  }

  /** Use a new bibliography for citations from now on (the project's references.bib changed). */
  setBibEntries(entries: BibEntry[]) {
    this.opts.bibEntries = entries;
  }

  /**
   * Pick what a cross-reference points to: the labelled equations and blocks
   * of this note. Replaces the reference at `replacePos`, or inserts one at the caret.
   */
  pickRef(anchor?: DOMRect, replacePos?: number) {
    const targets = refTargets(this.computeMarkdown(), this.arabicNumbers);
    const at = replacePos ?? this.view.state.selection.from;
    const rect = anchor ?? (() => {
      const c = this.view.coordsAtPos(at);
      return new DOMRect(c.left, c.top, Math.max(1, c.right - c.left), c.bottom - c.top);
    })();
    const current = replacePos !== undefined ? this.view.state.doc.nodeAt(replacePos)?.attrs.source : null;
    const items: PopupItem[] = targets.length
      ? targets.map((r) => ({
          id: r.id,
          label: r.label,
          hint: r.hint,
          group: t('wp.refTitle'),
          checked: current ? current === r.markdown : undefined,
          run: () => {
            const atom = S.nodes.raw_inline.create({ kind: 'xref', source: r.markdown, display: r.display });
            const tr = this.view.state.tr;
            if (replacePos !== undefined && this.view.state.doc.nodeAt(replacePos)?.attrs.kind === 'xref') {
              tr.replaceWith(replacePos, replacePos + 1, atom.mark(this.view.state.doc.nodeAt(replacePos)!.marks));
            } else tr.replaceSelectionWith(atom, true);
            this.view.dispatch(tr.scrollIntoView());
          },
        }))
      : [{ id: 'none', label: t('wp.refEmpty'), disabled: true, run() {} }];
    openMenu(items, rect, () => this.view.focus());
  }

  /** Open the popover editor for the formula or footnote mark at `pos`. */
  editAtom(pos: number, isNew = false) {
    const node = this.view.state.doc.nodeAt(pos);
    const dom = this.view.nodeDOM(pos) as HTMLElement | null;
    if (!node || !editableAtom(node) || !dom) return;
    const anchor = dom.getBoundingClientRect();
    const done = () => this.view.focus();
    // the deferred block render can replace nodes (same positions): look the item up again
    const stillThere = () => this.view.state.doc.nodeAt(pos)?.type === S.nodes.raw_inline;

    if (node.attrs.kind === 'wiki') {
      // an internal link opens its note (as in the preview)
      const m = /^\[\[([^\]|]+)/.exec(node.attrs.source);
      if (m) this.opts.onOpenNote?.(m[1].trim());
      return;
    }
    if (node.attrs.kind === 'xref') {
      this.pickRef(anchor, pos);
      return;
    }
    if (node.attrs.kind === 'citation') {
      const inner = String(node.attrs.source).slice(1, -1); // "[@key, ص 12]" → "@key, ص 12"
      openAtomEditor({
        kind: 'citation',
        value: inner,
        anchor,
        preview: (v) => {
          const atom = this.citationAtom(v);
          return atom ? escapeHtml(atom.attrs.display) : `<span class="wp-popover-invalid">${escapeHtml(t('wp.citationInvalid'))}</span>`;
        },
        commit: (v) => {
          const atom = v && v !== inner ? this.citationAtom(v) : null;
          if (!stillThere() || !atom) return done();
          this.view.dispatch(this.view.state.tr.replaceWith(pos, pos + 1, atom.mark(node.marks)));
          done();
        },
        cancel: done,
      });
      return;
    }

    if (node.attrs.kind === 'math') {
      openAtomEditor({
        kind: 'math',
        value: node.attrs.display,
        rtl: node.attrs.dir === 'rtl',
        anchor,
        commit: (tex, rtl) => {
          if (!stillThere()) return done();
          const unchanged = tex === node.attrs.display && rtl === (node.attrs.dir === 'rtl');
          if (unchanged && tex) return done();
          const tr = this.view.state.tr;
          if (!tex) tr.delete(pos, pos + 1);
          else {
            tr.replaceWith(pos, pos + 1, mathAtom(tex, rtl, node.attrs.source).mark(node.marks));
            tr.setSelection(TextSelection.create(tr.doc, pos + 1));
          }
          this.view.dispatch(tr);
          done();
        },
        cancel: () => {
          if (isNew && stillThere() && !this.view.state.doc.nodeAt(pos)!.attrs.display) {
            this.view.dispatch(this.view.state.tr.delete(pos, pos + 1));
          }
          done();
        },
      });
      return;
    }

    // footnote: an inline note ^[…] edits its own text; [^label] edits the definition wherever it is
    const label = footnoteLabel(node.attrs.source);
    let defPos = -1;
    let value = '';
    if (label === null) value = String(node.attrs.source).slice(2, -1);
    else {
      this.view.state.doc.forEach((n, offset) => {
        if (defPos !== -1 || n.type !== S.nodes.raw_block) return;
        const f = findFootnote(n.attrs.source, label);
        if (f) {
          defPos = offset;
          value = f.text;
        }
      });
      if (defPos === -1) return; // defined outside this note: edit it in the Source view
    }
    // a new footnote left empty (or cancelled) is removed again; the footnote plugin drops its definition
    const removeNew = () => {
      if (isNew && this.view.state.doc.nodeAt(pos)?.attrs.kind === 'footnote') {
        this.view.dispatch(this.view.state.tr.delete(pos, pos + 1));
      }
      done();
    };
    openAtomEditor({
      kind: 'footnote',
      value,
      anchor,
      commit: (text) => {
        if (!text) return isNew ? removeNew() : done();
        if (text === value) return done();
        const tr = this.view.state.tr;
        if (label !== null) {
          const block = this.view.state.doc.nodeAt(defPos);
          const next = block?.type === S.nodes.raw_block ? replaceFootnote(block.attrs.source, label, text) : null;
          if (!block || next === null) return done();
          tr.setNodeMarkup(defPos, undefined, { ...block.attrs, source: next, html: '' });
        } else {
          if (!stillThere()) return done();
          // an inline note stays on one line; brackets are escaped
          const safe = text.replace(/\s*\n\s*/g, ' ').replace(/[[\]]/g, (c) => '\\' + c);
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, source: `^[${safe}]` });
        }
        this.view.dispatch(tr);
        done();
      },
      cancel: removeNew,
    });
  }

  /** A new footnote at the caret (the next free [^n]), its definition at the end, and its editor open. */
  insertFootnote() {
    const state = this.view.state;
    const used: string[] = [];
    state.doc.descendants((n) => {
      if (n.type === S.nodes.raw_block) {
        used.push(...definedLabels(n.attrs.source));
        return false;
      }
      if (n.type === S.nodes.raw_inline && n.attrs.kind === 'footnote') {
        const l = footnoteLabel(n.attrs.source);
        if (l) used.push(l);
      }
      return true;
    });
    const label = nextFootnoteLabel(used);
    const pos = state.selection.from;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const mark = S.nodes.raw_inline.create({ kind: 'footnote', source: `[^${label}]`, display: '' }, undefined, marks);
    const tr = state.tr.replaceSelectionWith(mark, false);
    tr.insert(tr.doc.content.size, S.nodes.raw_block.create({ gap: '\n\n', source: `[^${label}]: `, html: '', kind: 'footnotes' }));
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
    this.view.dispatch(tr.scrollIntoView());
    this.editAtom(pos, true);
  }

  /* ── suggestions ── */

  suggestions(): Suggestion[] {
    return listSuggestions(this.view.state.doc);
  }
  decide(s: Suggestion, accept: boolean) {
    this.view.dispatch(decide(this.view.state, s, accept));
  }
  decideAll(accept: boolean) {
    this.view.dispatch(decideAll(this.view.state, accept));
  }
  revealPos(pos: number) {
    const doc = this.view.state.doc;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(doc.resolve(Math.min(pos, doc.content.size)))).scrollIntoView());
    this.view.focus();
  }

  /* ── comments ── */

  textIndex(): TextIndex {
    return textIndex(this.view.state.doc);
  }

  /** The selection in plain-text space, with the selected text. */
  selectionText(): { from: number; to: number; text: string } | null {
    const { from, to, empty } = this.view.state.selection;
    if (empty) return null;
    const idx = this.textIndex();
    const a = idx.pos.findIndex((p) => p >= from);
    let b = idx.pos.findIndex((p) => p >= to);
    if (b === -1) b = idx.text.length;
    if (a === -1 || b <= a) return null;
    return { from: a, to: b, text: idx.text.slice(a, b) };
  }

  /** Put the caret at plain-text offset `offset` (a comment's start). */
  revealText(offset: number) {
    const idx = this.textIndex();
    const p = idx.pos[Math.min(offset, idx.pos.length - 1)];
    if (p !== undefined) this.revealPos(p);
  }

  /** Highlight comment ranges given in plain-text space. */
  setComments(ranges: { from: number; to: number; active: boolean }[]) {
    const idx = this.textIndex();
    const decos: Decoration[] = [];
    for (const r of ranges) {
      const a = idx.pos[r.from];
      const b = r.to > 0 ? idx.pos[r.to - 1] + 1 : undefined;
      if (a === undefined || b === undefined || b <= a) continue;
      decos.push(Decoration.inline(a, b, { class: r.active ? 'wp-comment wp-comment-active' : 'wp-comment' }));
    }
    const set = DecorationSet.create(this.view.state.doc, decos);
    this.view.dispatch(this.view.state.tr.setMeta(commentKey, set).setMeta('addToHistory', false));
  }

  /* ── state for the toolbar ── */

  info(): WpInfo {
    const state = this.view.state;
    const { $from, from, to, empty } = state.selection;
    const block = $from.parent;
    const marks = empty ? state.storedMarks ?? $from.marks() : [];
    const has = (name: string) =>
      empty ? marks.some((m) => m.type.name === name) : state.doc.rangeHasMark(from, to, S.marks[name] as MarkType);
    let charStyle: string | null = null;
    let charStyles: string[] = [];
    const csMarks = empty ? marks : (state.doc.nodeAt(from)?.marks ?? []);
    for (const m of csMarks)
      if (m.type.name === 'char_style') {
        charStyle = m.attrs.name;
        charStyles = [m.attrs.name, ...((m.attrs.extra?.classes as string[] | undefined) ?? [])];
      }
    let list: WpInfo['list'] = null;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d).type.name;
      if (n === 'bullet_list') {
        list = 'bullet';
        break;
      }
      if (n === 'ordered_list') {
        list = 'ordered';
        break;
      }
    }
    return {
      paragraphStyle: block.isTextblock ? block.attrs.style ?? null : null,
      headingLevel: block.type.name === 'heading' ? block.attrs.level : 0,
      charStyle,
      charStyles,
      alignment: (() => {
        if (!block.isTextblock) return null;
        const names = [block.attrs.style, ...((block.attrs.extra?.classes as string[] | undefined) ?? [])];
        return names.find((n) => n && ALIGN_NAMES.includes(n)) ?? null;
      })(),
      lineSpacing: block.isTextblock ? [block.attrs.style, ...((block.attrs.extra?.classes as string[] | undefined) ?? [])].find((n) => n && SPACING_NAMES.includes(n)) ?? null : null,
      indent: block.isTextblock ? [block.attrs.style, ...((block.attrs.extra?.classes as string[] | undefined) ?? [])].find((n) => n && INDENT_NAMES.includes(n)) ?? null : null,
      charSize: charStyles.find((n) => SIZE_NAMES.includes(n)) ?? null,
      paragraphNames: block.isTextblock ? [block.attrs.style, ...((block.attrs.extra?.classes as string[] | undefined) ?? [])].filter((n): n is string => !!n) : [],
      code: has('code'),
      quote: blockKind(state) === 'quote',
      painting: !!this.painter,
      underline: has('underline'),
      strong: has('strong'),
      em: has('em'),
      strike: has('strike'),
      list,
      canUndo: undoDepth(state) > 0,
      canRedo: redoDepth(state) > 0,
      hasSelection: !empty,
      inTable: isInTable(state),
    };
  }

  focus() {
    this.view.focus();
  }

  destroy() {
    closeAtomEditor(true);
    if (this.writeTimer) this.flush();
    this.destroyed = true;
    clearTimeout(this.renderTimer);
    this.view.destroy();
  }
}
