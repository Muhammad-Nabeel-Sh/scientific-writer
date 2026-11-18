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
import type { Node as PMNode, MarkType } from 'prosemirror-model';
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
} from 'prosemirror-tables';
import { renderMath } from '$lib/math';
import { cachedHtml, isCached, whenNear, forget } from './lazy-render';
import { openAtomEditor, closeAtomEditor } from './atom-editor';
import { findFootnote, replaceFootnote, footnoteLabel } from './footnotes';
import { mathSource, MATH_TYPED } from './math-source';
import { wpSchema as S } from './schema';
import { markdownToDoc } from './from-markdown';
import { renderDocument, type DigitStyle } from '$lib/markdown';
import { usesArabicNumbers } from '$lib/md/parser';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
import { blockMarkdown } from './to-markdown';
import { suggestionPlugin, listSuggestions, decide, decideAll, type Suggestion } from './suggest';
import type { BibEntry } from '$lib/bibliography';

export interface WpInfo {
  paragraphStyle: string | null;
  /** 0 = paragraph, 1–6 = heading level */
  headingLevel: number;
  charStyle: string | null;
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
  /** Toolbar state after every transaction. */
  onInfo?(info: WpInfo): void;
  /** Double-click on a protected item: open the source at this position in Writer mode. */
  onOpenSource?(sourcePos: number): void;
  /** Key events before the editor's own keymap (shared keybindings); true = handled. */
  onKeydown?(e: KeyboardEvent): boolean;
  isSuggesting(): boolean;
  /** The document changed (comments re-anchor). */
  onDocChange?(): void;
}

/* ── node views for protected items ── */

class RawBlockView implements NodeView {
  dom: HTMLElement;
  constructor(node: PMNode, open: () => void) {
    this.dom = document.createElement('div');
    this.dom.className = `wp-raw wp-raw-${node.attrs.kind}`;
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
      const draw = () => (this.dom.innerHTML = cachedHtml(key, () => renderMath(tex, { display: false, dir })));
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
      if (kind === 'footnote' && arabicNumbers) text = text.replace(/[0-9]/g, (d) => ARABIC_INDIC[+d]);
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

const mathInputRule = new InputRule(MATH_TYPED, (state, match, start, end) =>
  state.tr.replaceWith(start + match[1].length, end, mathAtom(match[2], false)),
);

/** Formulas and footnote marks open an editor on click or Enter. */
const editableAtom = (node: PMNode | null | undefined) =>
  !!node && node.type === S.nodes.raw_inline && (node.attrs.kind === 'math' || node.attrs.kind === 'footnote');

/** Meta on the transaction that fills in rendered blocks (not an edit). */
const renderedKey = 'wp-rendered-blocks';

export class WordProcessor {
  view: EditorView;
  private destroyed = false;
  /** Numbers in Arabic-Indic digits (decided per note like the preview). */
  arabicNumbers = false;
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
      attributes: () => ({ class: self.arabicNumbers ? 'preview wp-doc wp-num-ai' : 'preview wp-doc', dir: 'rtl', spellcheck: 'false' }),
      nodeViews: {
        raw_block: (node, view, getPos) => new RawBlockView(node, () => self.openSourceAt(getPos())),
        raw_inline: (node, view, getPos) => new RawInlineView(node, () => self.openSourceAt(getPos()), self.arabicNumbers),
      },
      handleKeyDown: (_view, e) => opts.onKeydown?.(e) ?? false,
      // a formula or footnote mark opens its editor on a click (SP1 / UE4)
      handleClickOn: (_view, _pos, node, nodePos) => {
        if (!editableAtom(node)) return false;
        self.editAtom(nodePos);
        return true;
      },
      dispatchTransaction(tr) {
        const state = self.view.state.apply(tr);
        self.view.updateState(state);
        if (tr.docChanged && !tr.getMeta(renderedKey)) {
          self.scheduleWrite();
          opts.onDocChange?.();
        }
        opts.onInfo?.(self.info());
      },
    });
    this.computeMarkdown(); // block starts
    opts.onInfo?.(this.info());
    this.renderBlocksLater(markdown);
  }

  private createState(markdown: string): EditorState {
    const { doc, sources } = markdownToDoc(markdown, { bibEntries: this.opts.bibEntries, renderBlocks: false });
    this.arabicNumbers = usesArabicNumbers(markdown, { digitStyle: this.opts.digitStyle?.() });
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
          ],
        }),
        suggestionPlugin(() => opts.isSuggesting()),
        // tables: Tab / Shift+Tab move between cells; Enter does nothing (a cell is one line in Markdown)
        tableEditing(),
        keymap({
          Tab: goToNextCell(1),
          'Shift-Tab': goToNextCell(-1),
          Enter: (state) => isInTable(state) && !(state.selection instanceof NodeSelection),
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
  private renderBlocksLater(markdown: string) {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => {
      if (this.destroyed) return;
      const r = renderDocument(markdown, { bibEntries: this.opts.bibEntries, digitStyle: this.opts.digitStyle?.() });
      const bySource = new Map<string, string>();
      r.blockRanges.forEach((range, k) => {
        if (range) bySource.set(markdown.slice(range[0], range[1]).trim(), r.blockHtml[k]);
      });
      const state = this.view.state;
      const tr = state.tr;
      const moved: [number, PMNode][] = [];
      state.doc.forEach((node, offset, index) => {
        if (node.type !== S.nodes.raw_block || node.attrs.html) return;
        const html = bySource.get(String(node.attrs.source).trim());
        if (!html) return;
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
    }, 50);
  }

  private scheduleWrite() {
    clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => this.flush(), 120);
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

  undo() {
    this.run(undo);
  }
  redo() {
    this.run(redo);
  }
  toggleMark(name: 'strong' | 'em' | 'strike') {
    this.run(toggleMark(S.marks[name] as MarkType));
  }

  /** Apply a paragraph style (null removes it) to every paragraph/heading in the selection. */
  setParagraphStyle(name: string | null) {
    this.run((state, dispatch) => {
      const tr = state.tr;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (node.isTextblock) tr.setNodeMarkup(pos, undefined, { ...node.attrs, style: name });
        return !node.isTextblock;
      });
      if (dispatch) dispatch(tr);
      return true;
    });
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

  /** Toggle a named character style on the selection. */
  toggleCharStyle(name: string) {
    this.run((state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (empty) return false;
      const has = state.doc.rangeHasMark(from, to, S.marks.char_style) && this.info().charStyle === name;
      const tr = has ? state.tr.removeMark(from, to, S.marks.char_style) : state.tr.addMark(from, to, S.marks.char_style.create({ name }));
      if (dispatch) dispatch(tr);
      return true;
    });
  }

  private clearFormattingCmd(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
    const { from, to, empty } = state.selection;
    if (empty) return false;
    let tr = state.tr;
    for (const m of [S.marks.strong, S.marks.em, S.marks.strike, S.marks.char_style, S.marks.code]) tr = tr.removeMark(from, to, m);
    if (dispatch) dispatch(tr);
    return true;
  }

  clearFormatting() {
    this.run((s, d) => this.clearFormattingCmd(s, d));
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

  tableCommand(name: 'addRowAfter' | 'addRowBefore' | 'addColumnAfter' | 'addColumnBefore' | 'deleteRow' | 'deleteColumn' | 'deleteTable') {
    const cmds = { addRowAfter, addRowBefore, addColumnAfter, addColumnBefore, deleteRow, deleteColumn, deleteTable };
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

  /** Open the popover editor for the formula or footnote mark at `pos`. */
  editAtom(pos: number, isNew = false) {
    const node = this.view.state.doc.nodeAt(pos);
    const dom = this.view.nodeDOM(pos) as HTMLElement | null;
    if (!node || !editableAtom(node) || !dom) return;
    const anchor = dom.getBoundingClientRect();
    const done = () => this.view.focus();
    // the deferred block render can replace nodes (same positions): look the item up again
    const stillThere = () => this.view.state.doc.nodeAt(pos)?.type === S.nodes.raw_inline;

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
    openAtomEditor({
      kind: 'footnote',
      value,
      anchor,
      commit: (text) => {
        if (text === value || !text) return done();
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
      cancel: done,
    });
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
    const csMarks = empty ? marks : (state.doc.nodeAt(from)?.marks ?? []);
    for (const m of csMarks) if (m.type.name === 'char_style') charStyle = m.attrs.name;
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
