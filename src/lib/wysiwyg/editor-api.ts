/**
 * The app's dialogs (Quran, hadith, citation, equation …) insert through an
 * EditorApi. In Editor mode they get this one, so what they insert lands at
 * the word processor's caret (UE2) instead of the hidden source editor.
 * Edits at source positions (replaceRange, replaceAll) still go to the
 * source editor; the word processor then reloads the changed note.
 */
import type { EditorApi } from '$lib/editor/cm';
import { turnInto } from './blocks';
import type { WordProcessor } from './editor';

export function wordProcessorApi(wp: WordProcessor, source: EditorApi | null): EditorApi {
  const markdown = () => {
    wp.flush();
    return wp.computeMarkdown();
  };
  const lineStart = (line: number) => {
    const md = markdown();
    let pos = 0;
    for (let i = 0; i < line && pos !== -1; i++) pos = md.indexOf('\n', pos) + 1 || -1;
    return Math.max(0, pos);
  };
  return {
    getValue: markdown,
    getSelection: () => {
      const p = wp.selectionSource();
      return { from: p, to: p };
    },
    insertAtCursor: (text) => wp.insertMarkdown(text),
    appendText: (text) => wp.insertMarkdown(text.startsWith('\n') ? text : '\n' + text),
    wrapSelection: (wrapper, placeholder = '') => {
      if (wrapper === '**') wp.toggleMark('strong');
      else if (wrapper === '*' || wrapper === '_') wp.toggleMark('em');
      else if (wrapper === '~~') wp.toggleMark('strike');
      else wp.insertMarkdown(wrapper + (wp.selectionText()?.text ?? placeholder) + wrapper);
    },
    insertAtLineStart: (text) => {
      const mark = text.trim();
      const heading = /^(#{1,3})$/.exec(mark);
      if (mark === '>') wp.command(turnInto('quote'));
      else if (heading) wp.command(turnInto(`h${heading[1].length}` as 'h1' | 'h2' | 'h3'));
      else if (mark === '-' || mark === '*') wp.command(turnInto('bullet'));
      else if (/^\d+\.$/.test(mark)) wp.command(turnInto('ordered'));
      else wp.insertMarkdown(text);
    },
    replaceRange: (from, to, text, caret) => {
      wp.flush();
      source?.replaceRange(from, to, text, caret);
    },
    replaceAll: (search, replacement) => {
      wp.flush();
      source?.replaceAll(search, replacement);
    },
    undo: () => wp.undo(),
    redo: () => wp.redo(),
    focus: () => wp.focus(),
    scrollToLine: (line) => wp.revealSource(lineStart(line)),
    scrollToPos: (pos) => wp.revealSource(pos),
    revealPos: (pos) => wp.revealSource(pos),
  };
}
