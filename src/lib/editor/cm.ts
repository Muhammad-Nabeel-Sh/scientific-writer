/**
 * CodeMirror 6 setup for the note editor (X1).
 *
 * - per-line text direction (Arabic and English lines each read correctly)
 * - Markdown highlighting + LaTeX highlighting inside math
 * - native history (one EditorState, and so one undo stack, per note:
 *   CodeEditor.svelte keeps the states in a map)
 * - Enter continues lists (list-continuation.ts)
 * - `\` autocomplete inside math from the symbol registry, with previews
 * - diagnostics (math problems, spelling) through @codemirror/lint
 *
 * Components never touch the view directly: they use `EditorApi`, the same
 * operations the textarea editor exposed (insertAtCursor …), so the dialogs
 * did not change.
 */
import { EditorState, EditorSelection, Compartment, Prec, RangeSetBuilder, StateField, type Extension } from '@codemirror/state';
import {
  EditorView,
  keymap,
  ViewPlugin,
  Decoration,
  Direction,
  drawSelection,
  highlightActiveLine,
  placeholder as placeholderExt,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo, redo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, type CompletionContext, type CompletionResult, type Completion } from '@codemirror/autocomplete';
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import { continueList } from '$lib/list-continuation';
import { detectDir } from '$lib/bidi';
import { renderMath, getSymbol } from '$lib/math';
import { sanitizeHtml } from '$lib/sanitize';
import { findMathRanges, mathRangeAt, texTokens, updateMathRanges, type MathRange } from './math-ranges';
import { mathCompletions } from './math-completions';
import { attributeBlocksInLine, styleMarkersInLine } from '$lib/md/styles';
import { t } from '$lib/i18n';
import { paragraphAt, type LineRange } from '$lib/writer';

/* ── API used by the toolbar and dialogs ── */

export interface EditorApi {
  getValue(): string;
  getSelection(): { from: number; to: number };
  /** Replace the selection with `text`; caret after it (or at `caretOffset` within it). */
  insertAtCursor(text: string, caretOffset?: number): void;
  appendText(text: string): void;
  wrapSelection(wrapper: string, placeholder?: string): void;
  insertAtLineStart(text: string): void;
  replaceRange(from: number, to: number, text: string, caret?: number): void;
  replaceAll(search: string, replacement: string): void;
  undo(): void;
  redo(): void;
  focus(): void;
  /** Scroll so that 0-based `line` is at the top. */
  scrollToLine(line: number): void;
  /** Put the caret at `pos` and scroll it to the top (mode switches, F1). */
  scrollToPos(pos: number): void;
  /** Put the caret at `pos`, scrolled into view mid-screen, and focus (click in the preview, WR3). */
  revealPos(pos: number): void;
}

export function createEditorApi(view: EditorView): EditorApi {
  const sel = () => view.state.selection.main;
  const change = (from: number, to: number, insert: string, caret: number) => {
    view.dispatch({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(caret),
      scrollIntoView: true,
      userEvent: 'input',
    });
    view.focus();
  };
  return {
    getValue: () => view.state.doc.toString(),
    getSelection: () => ({ from: sel().from, to: sel().to }),
    insertAtCursor(text, caretOffset) {
      const { from, to } = sel();
      change(from, to, text, from + (caretOffset ?? text.length));
    },
    appendText(text) {
      const end = view.state.doc.length;
      change(end, end, text, end + text.length);
    },
    wrapSelection(wrapper, placeholder = 'text') {
      const { from, to } = sel();
      const inner = from === to ? placeholder : view.state.sliceDoc(from, to);
      const insert = wrapper + inner + wrapper;
      change(from, to, insert, from + insert.length);
    },
    insertAtLineStart(text) {
      const line = view.state.doc.lineAt(sel().from);
      change(line.from, line.from, text, line.from + text.length);
    },
    replaceRange(from, to, text, caret) {
      change(from, to, text, caret ?? from + text.length);
    },
    replaceAll(search, replacement) {
      if (!search) return;
      const doc = view.state.doc.toString();
      const changes = [];
      for (let i = doc.indexOf(search); i !== -1; i = doc.indexOf(search, i + search.length)) {
        changes.push({ from: i, to: i + search.length, insert: replacement });
      }
      if (changes.length) view.dispatch({ changes, userEvent: 'input.replace' });
    },
    undo: () => void undo(view),
    redo: () => void redo(view),
    focus: () => view.focus(),
    scrollToLine(line) {
      const n = Math.min(Math.max(line + 1, 1), view.state.doc.lines);
      const pos = view.state.doc.line(n).from;
      view.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'start' }) });
      view.focus();
    },
    revealPos(pos) {
      const p = Math.max(0, Math.min(pos, view.state.doc.length));
      view.dispatch({ selection: EditorSelection.cursor(p), effects: EditorView.scrollIntoView(p, { y: 'center' }) });
      view.focus();
    },
    scrollToPos(pos) {
      const p = Math.max(0, Math.min(pos, view.state.doc.length));
      view.dispatch({ selection: EditorSelection.cursor(p), effects: EditorView.scrollIntoView(p, { y: 'start', yMargin: 40 }) });
      view.focus();
    },
  };
}

/* ── Enter continues lists ── */

function continueListCommand(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const edit = continueList(view.state.doc.toString(), from, to);
  if (!edit) return false;
  // Apply as a minimal change so history and other ranges map cleanly.
  const old = view.state.doc.toString();
  let start = 0;
  while (start < old.length && start < edit.value.length && old[start] === edit.value[start]) start++;
  let endOld = old.length;
  let endNew = edit.value.length;
  while (endOld > start && endNew > start && old[endOld - 1] === edit.value[endNew - 1]) {
    endOld--;
    endNew--;
  }
  view.dispatch({
    changes: { from: start, to: endOld, insert: edit.value.slice(start, endNew) },
    selection: EditorSelection.cursor(edit.cursor),
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
}

/* ── LaTeX highlighting inside math ── */

// Each formula is an isolated left-to-right run: TeX keeps its order inside
// Arabic lines, and the cursor moves through it logically.
const mathMark = Decoration.mark({ class: 'cm-math', bidiIsolate: Direction.LTR, attributes: { dir: 'ltr' } });
// Arabic runs inside a formula are right-to-left islands of their own, so
// digits and brackets between Arabic letters (\rsum_{ك=1}^{ن}) keep source order.
const arabicInMath = Decoration.mark({ class: 'cm-math-ar', bidiIsolate: Direction.RTL, attributes: { dir: 'rtl' } });
const ARABIC_RUN = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+(?:[ \u00A0]+[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+)*/g;

function arabicRuns(tex: string, offset: number): [number, number][] {
  return [...tex.matchAll(ARABIC_RUN)].map((m) => [offset + m.index!, offset + m.index! + m[0].length]);
}

const lineDir = { rtl: Decoration.line({ attributes: { dir: 'rtl' } }), ltr: Decoration.line({ attributes: { dir: 'ltr' } }) };
const LETTER = /\p{L}/u;
const delimMark = Decoration.mark({ class: 'cm-math-delim' });
const tokenMarks = {
  command: Decoration.mark({ class: 'cm-tex-command' }),
  registry: Decoration.mark({ class: 'cm-tex-command cm-tex-registry' }),
  brace: Decoration.mark({ class: 'cm-tex-brace' }),
  script: Decoration.mark({ class: 'cm-tex-script' }),
  comment: Decoration.mark({ class: 'cm-tex-comment' }),
};

/** Math ranges of the document, updated incrementally on each change (X3). */
const mathRangesField = StateField.define<MathRange[]>({
  create: (state) => findMathRanges(state.doc.toString()),
  update(ranges, tr) {
    if (!tr.docChanged) return ranges;
    let from = Infinity;
    let toNew = -1;
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      from = Math.min(from, fromB);
      toNew = Math.max(toNew, toB);
    });
    return updateMathRanges(ranges, tr.newDoc.toString(), from, toNew, tr.newDoc.length - tr.startState.doc.length);
  },
});

export function mathRangesOf(state: EditorState): MathRange[] {
  return state.field(mathRangesField, false) ?? findMathRanges(state.doc.toString());
}

function buildMathDecorations(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const ranges = mathRangesOf(view.state);
  let last = -1;
  for (const { from: vFrom, to: vTo } of view.visibleRanges) {
    for (const r of ranges) {
      if (r.to < vFrom || r.from <= last) continue;
      if (r.from > vTo) break;
      last = r.from;
      const marks: [number, number, Decoration][] = [];
      if (r.contentFrom > r.from) marks.push([r.from, r.contentFrom, delimMark]);
      const tex = view.state.sliceDoc(r.contentFrom, r.contentTo);
      for (const t of texTokens(tex)) {
        const deco = t.kind === 'command' && t.name && getSymbol(t.name) ? tokenMarks.registry : tokenMarks[t.kind];
        marks.push([r.contentFrom + t.from, r.contentFrom + t.to, deco]);
      }
      for (const [f, t] of arabicRuns(tex, r.contentFrom)) marks.push([f, t, arabicInMath]);
      if (r.to > r.contentTo) marks.push([r.contentTo, r.to, delimMark]);
      // background for the whole formula first, then the token marks (sorted by from)
      b.add(r.from, r.to, mathMark);
      marks.sort((a, c) => a[0] - c[0]);
      for (const [f, t, d] of marks) if (t > f) b.add(f, t, d);
    }
  }
  return b.finish();
}

/** Only the formula marks, for EditorView.bidiIsolatedRanges. */
function buildIsolates(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  let last = -1;
  for (const { from: vFrom, to: vTo } of view.visibleRanges) {
    for (const r of mathRangesOf(view.state)) {
      if (r.to < vFrom || r.from <= last) continue;
      if (r.from > vTo) break;
      b.add(r.from, r.to, mathMark);
      for (const [f, t] of arabicRuns(view.state.sliceDoc(r.contentFrom, r.contentTo), r.contentFrom)) b.add(f, t, arabicInMath);
      last = r.from;
    }
  }
  return b.finish();
}

/**
 * An explicit dir on every visible line with letters: CodeMirror then reads
 * each line's direction (perLineTextDirection). The formula's TeX does not
 * count, so an Arabic sentence starting with $x$ stays right to left.
 */
function stripMath(text: string): string {
  return text.replace(/\$\$?[^$]*\$?\$?|\\[A-Za-z]+/g, ' ');
}

function buildLineDirs(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      // first strong letter decides (math excluded); lines without letters inherit the editor direction
      const text = stripMath(line.text);
      if (LETTER.test(text)) b.add(line.from, line.from, lineDir[detectDir(text)]);
      pos = line.to + 1;
    }
  }
  return b.finish();
}

const mathHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    isolates: DecorationSet;
    lines: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildMathDecorations(view);
      this.isolates = buildIsolates(view);
      this.lines = buildLineDirs(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) {
        this.decorations = buildMathDecorations(u.view);
        this.isolates = buildIsolates(u.view);
        this.lines = buildLineDirs(u.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (plugin) => [
      EditorView.bidiIsolatedRanges.of((view) => view.plugin(plugin)?.isolates ?? Decoration.none),
      EditorView.decorations.of((view) => view.plugin(plugin)?.lines ?? Decoration.none),
    ],
  },
);

/* ── `\` autocomplete inside math ── */

function mathCompletionSource(ctx: CompletionContext): CompletionResult | null {
  const word = ctx.matchBefore(/\\[A-Za-z؀-ۿ]*/);
  if (!word) return null;
  if (!mathRangeAt(mathRangesOf(ctx.state), ctx.pos)) return null;
  if (word.text === '\\' && !ctx.explicit && ctx.pos === word.from) return null;
  const options: Completion[] = mathCompletions(word.text.slice(1)).map((c) => ({
    label: '\\' + c.name,
    detail: c.detail,
    type: c.boost ? 'arabic' : 'katex',
    boost: c.boost,
    apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
      const insert = '\\' + c.insert;
      view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.cursor(from + 1 + c.caret),
        userEvent: 'input.complete',
      });
    },
    info: () => {
      const el = document.createElement('div');
      el.className = 'cm-math-completion-preview';
      el.dir = 'ltr';
      el.innerHTML = sanitizeHtml(renderMath(c.preview, { display: true }));
      return el;
    },
  }));
  return { from: word.from, options, validFor: /^\\[A-Za-z؀-ۿ]*$/, filter: false };
}

/* ── theme ── */

const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading, color: '#7fb2ff', fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: '#6fb3d2' },
  { tag: tags.quote, color: '#b8b8b8' },
  { tag: tags.monospace, color: '#e5a06a' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.list], color: '#d17fd1' },
  { tag: tags.meta, color: '#8a8a8a' },
]);

const theme = EditorView.theme(
  {
    '&': { height: '100%', color: 'var(--fg)', backgroundColor: 'transparent', fontSize: '1.1rem' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-serif)', lineHeight: '1.6', overflow: 'auto' },
    '.cm-content': { caretColor: 'var(--fg)', padding: '4px 0' },
    '.cm-line': { padding: '0 4px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--fg)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: 'rgba(100, 150, 255, 0.3)' },
    '.cm-activeLine': { backgroundColor: 'rgba(255, 255, 255, 0.03)' },
    '.cm-math': { backgroundColor: 'rgba(120, 160, 255, 0.07)', borderRadius: '2px', unicodeBidi: 'isolate', direction: 'ltr' },
    '.cm-math-delim': { color: '#d19a66', fontWeight: '700' },
    '.cm-tex-command': { color: '#c678dd' },
    '.cm-tex-registry': { color: '#56b6c2', fontWeight: '600' },
    '.cm-tex-brace': { color: '#abb2bf' },
    '.cm-tex-script': { color: '#e5c07b' },
    '.cm-tex-comment': { color: '#7f848e', fontStyle: 'italic' },
    '.cm-tooltip': { backgroundColor: '#252526', border: '1px solid #3c3c3c', color: 'var(--fg)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#094771', color: '#fff' },
    // the list is monospace by default, which breaks Arabic joining
    '.cm-completionDetail': {
      marginInlineStart: '0.8em',
      color: '#9aa0a6',
      fontStyle: 'normal',
      fontFamily: "var(--font-serif), 'Amiri', serif",
    },
    '.cm-completionLabel': { direction: 'ltr', unicodeBidi: 'isolate', fontFamily: 'monospace' },
    '.cm-tooltip.cm-completionInfo': { padding: '6px 12px', background: '#fff', color: '#000', minWidth: '4em' },
    '.cm-lintRange-info': { backgroundImage: 'none', textDecoration: 'underline wavy #4fa3ff', textUnderlineOffset: '3px' },
    '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy #e37400', textUnderlineOffset: '3px' },
    '.cm-placeholder': { color: '#666' },
    // {.style} attribute blocks: quiet, and an isolated left-to-right run
    '.cm-attr': { color: '#8b949e', unicodeBidi: 'isolate', direction: 'ltr', fontSize: '0.9em' },
    '.cm-style-label': {
      display: 'inline-block',
      marginInlineStart: '6px',
      padding: '0 6px',
      borderRadius: '8px',
      background: 'rgba(124, 77, 255, 0.18)',
      color: '#b39ddb',
      fontSize: '0.72em',
      lineHeight: '1.5',
      verticalAlign: 'middle',
      cursor: 'default',
    },
    '.cm-style-label-span': { marginInlineStart: '2px', padding: '0 4px', fontSize: '0.65em', verticalAlign: 'super' },
    '.cm-styled-span': { borderBottom: '1px dotted #b39ddb' },
  },
  { dark: true },
);

/* ── setup ── */

export interface EditorCallbacks {
  onChange(doc: string): void;
  /** Called for key combos before CodeMirror's keymap; return true when handled. */
  onKeydown?(e: KeyboardEvent, view: EditorView): boolean;
  /** The caret moved (or the text changed under it). */
  onCaret?(pos: number): void;
}

export const readOnlyCompartment = new Compartment();
export const focusCompartment = new Compartment();

/* ── attribute blocks: left-to-right islands, like formulas ── */

const attrMark = Decoration.mark({ class: 'cm-attr', bidiIsolate: Direction.LTR, attributes: { dir: 'ltr' } });

function buildAttrMarks(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      if (line.text.includes('{')) {
        for (const [a, e] of attributeBlocksInLine(line.text)) b.add(line.from + a, line.from + e, attrMark);
      }
      pos = line.to + 1;
    }
  }
  return b.finish();
}

const attributeIsolates = ViewPlugin.fromClass(
  class {
    marks: DecorationSet;
    constructor(view: EditorView) {
      this.marks = buildAttrMarks(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.marks = buildAttrMarks(u.view);
    }
  },
  {
    decorations: (v) => v.marks,
    provide: (plugin) => EditorView.bidiIsolatedRanges.of((view) => view.plugin(plugin)?.marks ?? Decoration.none),
  },
);

/* ── style markers (8.2): `{.name}` and `[text]{.name}` shown as small labels,
   raw only on the caret's line, so Writer mode stays plain text to read ── */

class StyleLabel extends WidgetType {
  constructor(readonly name: string, readonly span: boolean) {
    super();
  }
  eq(other: StyleLabel) {
    return other.name === this.name && other.span === this.span;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = this.span ? 'cm-style-label cm-style-label-span' : 'cm-style-label';
    const label = this.name ? this.name.replace(/[-_]/g, ' ') : t('wp.markerFallback');
    el.textContent = label;
    el.title = t('wp.markerTitle', { name: label });
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

const hiddenBracket = Decoration.replace({});
const styledSpan = Decoration.mark({ class: 'cm-styled-span' });

function buildStyleMarkers(view: EditorView): DecorationSet {
  const ranges: { from: number; to: number; deco: Decoration }[] = [];
  const caretLines = new Set(view.state.selection.ranges.map((r) => view.state.doc.lineAt(r.head).number));
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      pos = line.to + 1;
      if (!line.text.includes('{') || caretLines.has(line.number)) continue;
      for (const m of styleMarkersInLine(line.text)) {
        const at = line.from;
        if (m.kind === 'paragraph') {
          ranges.push({ from: at + m.from, to: at + m.to, deco: Decoration.replace({ widget: new StyleLabel(m.name, false) }) });
        } else {
          ranges.push({ from: at + m.open, to: at + m.open + 1, deco: hiddenBracket });
          if (m.close > m.open + 1) ranges.push({ from: at + m.open + 1, to: at + m.close, deco: styledSpan });
          ranges.push({ from: at + m.close, to: at + m.to, deco: Decoration.replace({ widget: new StyleLabel(m.name, true) }) });
        }
      }
    }
  }
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  for (const r of ranges) b.add(r.from, r.to, r.deco);
  return b.finish();
}

const styleMarkers = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildStyleMarkers(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet) this.decorations = buildStyleMarkers(u.view);
    }
  },
  {
    decorations: (v) => v.decorations,
    // the caret steps over a folded marker as one unit
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
  },
);

/* ── focus writing (WR1): dim all but the current paragraph, typewriter scrolling ── */

/** The caret's paragraph, looked for within a window of lines (cheap on long notes). */
export function caretParagraph(state: EditorState, pos: number): LineRange {
  const doc = state.doc;
  const line = doc.lineAt(pos).number;
  const first = doc.line(Math.max(1, line - 300));
  const last = doc.line(Math.min(doc.lines, line + 300));
  const r = paragraphAt(doc.sliceString(first.from, last.to), pos - first.from);
  const lineOffset = first.number - 1;
  return { fromLine: r.fromLine + lineOffset, toLine: r.toLine + lineOffset, from: r.from + first.from, to: r.to + first.from };
}

const dimmedLine = Decoration.line({ class: 'cm-dimmed' });

function buildDimming(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const p = caretParagraph(view.state, view.state.selection.main.head);
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const n = line.number - 1;
      if (n < p.fromLine || n > p.toLine) b.add(line.from, line.from, dimmedLine);
      pos = line.to + 1;
    }
  }
  return b.finish();
}

const dimOthers = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDimming(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = buildDimming(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** Keep the caret's line in the middle of the editor while typing or moving. */
const typewriter = EditorView.updateListener.of((u) => {
  if (!(u.docChanged || u.selectionSet) || !u.view.hasFocus) return;
  const head = u.state.selection.main.head;
  requestAnimationFrame(() => {
    if (u.view.state.selection.main.head !== head) return;
    u.view.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'center' }) });
  });
});

const focusTheme = EditorView.theme({
  '.cm-line': { transition: 'opacity 0.2s' },
  '.cm-line.cm-dimmed': { opacity: '0.3' },
  // room above and below so the first and last lines can reach the middle
  '.cm-content': { paddingTop: '40vh', paddingBottom: '40vh' },
});

export function focusExtensions(on: boolean): Extension {
  return on ? [dimOthers, typewriter, focusTheme] : [];
}

export function editorExtensions(cb: EditorCallbacks, readOnly = false, focus = false): Extension[] {
  return [
    history(),
    drawSelection(),
    highlightActiveLine(),
    EditorView.lineWrapping,
    EditorView.perLineTextDirection.of(true),
    EditorView.contentAttributes.of({ spellcheck: 'false' }),
    placeholderExt('ابدأ الكتابة…'),
    markdown(),
    syntaxHighlighting(markdownHighlight),
    mathRangesField,
    mathHighlighter,
    autocompletion({ override: [mathCompletionSource], icons: false, activateOnTyping: true }),
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (e, view) => cb.onKeydown?.(e, view) ?? false,
      }),
    ),
    Prec.high(keymap.of([{ key: 'Enter', run: continueListCommand }])),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    readOnlyCompartment.of(EditorState.readOnly.of(readOnly)),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) cb.onChange(u.state.doc.toString());
      if (u.docChanged || u.selectionSet) cb.onCaret?.(u.state.selection.main.head);
    }),
    attributeIsolates,
    styleMarkers,
    focusCompartment.of(focusExtensions(focus)),
    theme,
  ];
}

/* ── diagnostics ── */

export interface EditorDiagnostic {
  from: number;
  to: number;
  severity: 'info' | 'warning' | 'error';
  message: string;
  source: 'math' | 'spelling';
}

export function applyDiagnostics(view: EditorView, diags: EditorDiagnostic[]): void {
  const len = view.state.doc.length;
  const valid: Diagnostic[] = diags
    .filter((d) => d.from >= 0 && d.to <= len && d.to >= d.from)
    .sort((a, b) => a.from - b.from)
    .map((d) => ({ from: d.from, to: d.to, severity: d.severity, message: d.message, source: d.source }));
  view.dispatch(setDiagnostics(view.state, valid));
}
