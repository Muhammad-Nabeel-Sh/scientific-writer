/** UE1: block commands (move, duplicate, delete, turn into). */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { moveBlock, duplicateBlock, deleteBlock, turnInto, blockKind, currentBlock } from '$lib/wysiwyg/blocks';

const NOTE = '# عنوان\n\nالفقرة الأولى.\n\nالفقرة الثانية.\n\n- بند\n- بند آخر\n';

function setup(md = NOTE, blockIndex = 1, offset = 2) {
  const { doc } = markdownToDoc(md, { renderBlocks: false });
  let state = EditorState.create({ doc, plugins: [history()] });
  let pos = 0;
  for (let i = 0; i < blockIndex; i++) pos += state.doc.child(i).nodeSize;
  state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + offset))));
  const run = (cmd: Command) => cmd(state, (tr) => (state = state.apply(tr)));
  return { get state() { return state; }, run, md: () => docToMarkdown(state.doc) };
}

describe('block commands (UE1)', () => {
  it('moves a paragraph down and back up, keeping the caret in it', () => {
    const t = setup();
    expect(t.run(moveBlock(1))).toBe(true);
    expect(t.md()).toBe('# عنوان\n\nالفقرة الثانية.\n\nالفقرة الأولى.\n\n- بند\n- بند آخر\n');
    expect(t.state.selection.$from.parent.textContent).toBe('الفقرة الأولى.');
    expect(t.run(moveBlock(-1))).toBe(true);
    expect(t.md()).toBe(NOTE);
  });

  it('the first block keeps the start of the note (no gap before it)', () => {
    const t = setup(NOTE, 1);
    t.run(moveBlock(-1));
    expect(t.md().startsWith('الفقرة الأولى.\n\n# عنوان')).toBe(true);
  });

  it('cannot move past the ends', () => {
    expect(setup(NOTE, 0).run(moveBlock(-1))).toBe(false);
    expect(setup(NOTE, 3, 3).run(moveBlock(1))).toBe(false);
  });

  it('moves a whole list as one block', () => {
    const t = setup(NOTE, 3, 3);
    t.run(moveBlock(-1));
    expect(t.md()).toBe('# عنوان\n\nالفقرة الأولى.\n\n- بند\n- بند آخر\n\nالفقرة الثانية.\n');
  });

  it('duplicates and deletes; each is one undo step', () => {
    const t = setup();
    t.run(duplicateBlock());
    expect(t.md()).toBe('# عنوان\n\nالفقرة الأولى.\n\nالفقرة الأولى.\n\nالفقرة الثانية.\n\n- بند\n- بند آخر\n');
    t.run(deleteBlock());
    t.run(deleteBlock());
    expect(t.md()).toBe('# عنوان\n\nالفقرة الثانية.\n\n- بند\n- بند آخر\n');
    t.run(undo);
    t.run(undo);
    t.run(undo);
    expect(t.md()).toBe(NOTE);
  });

  it('deleting the only block leaves an empty paragraph', () => {
    const t = setup('وحيدة\n', 0);
    t.run(deleteBlock());
    expect(t.state.doc.childCount).toBe(1);
    expect(t.state.doc.child(0).type.name).toBe('paragraph');
    expect(t.state.doc.child(0).textContent).toBe('');
  });

  it('turns a paragraph into a heading, a list and a quote, and back', () => {
    const t = setup();
    expect(blockKind(t.state)).toBe('paragraph');
    t.run(turnInto('h2'));
    expect(t.md()).toContain('\n## الفقرة الأولى.\n');
    t.run(turnInto('bullet'));
    expect(blockKind(t.state)).toBe('bullet');
    expect(t.md()).toContain('- الفقرة الأولى.');
    t.run(turnInto('ordered'));
    expect(blockKind(t.state)).toBe('ordered');
    expect(t.md()).toContain('1. الفقرة الأولى.');
    t.run(turnInto('quote'));
    expect(t.md()).toContain('> الفقرة الأولى.');
    t.run(turnInto('paragraph'));
    expect(t.md()).toBe(NOTE);
  });

  it('turning a list item into a paragraph takes it out of the list', () => {
    const t = setup(NOTE, 3, 3);
    expect(blockKind(t.state)).toBe('bullet');
    t.run(turnInto('paragraph'));
    expect(blockKind(t.state)).toBe('paragraph');
    expect(t.md()).toContain('\n\nبند\n');
  });

  it('knows the block a selection is in', () => {
    const t = setup(NOTE, 2);
    expect(currentBlock(t.state)?.index).toBe(2);
  });
});
