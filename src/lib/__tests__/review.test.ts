// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { findCriticMarks, acceptMark, rejectMark, acceptAll, rejectAll } from '$lib/review/critic';
import { createComment, anchorComment, parseReviewFile, serializeReviewFile, addReply } from '$lib/review/comments';
import { renderDocument } from '$lib/markdown';
import { parseDocument } from '$lib/publishing/document';
import { LatexExporter } from '$lib/publishing/latex-exporter';

describe('CriticMarkup suggestions (ED4)', () => {
  const text = 'كتب {--الطالب--}{++التلميذ++} الدرس و{~~بسرعة~>ببطء~~} و$a{--}$ و`{++x++}`';

  it('finds suggestions but not inside formulas or code', () => {
    expect(findCriticMarks(text).map((m) => m.kind)).toEqual(['delete', 'insert', 'substitute']);
  });

  it('accepts and rejects one or all', () => {
    const [del] = findCriticMarks(text);
    expect(acceptMark(text, del).startsWith('كتب {++التلميذ++}')).toBe(true);
    expect(rejectMark(text, del).startsWith('كتب الطالب{++')).toBe(true);
    expect(acceptAll(text)).toBe('كتب التلميذ الدرس وببطء و$a{--}$ و`{++x++}`');
    expect(rejectAll(text)).toBe('كتب الطالب الدرس وبسرعة و$a{--}$ و`{++x++}`');
  });

  it('the preview marks them; Markdown inside is still parsed', () => {
    const html = renderDocument('نص {++**جديد**++} و{--قديم--}').html;
    expect(html).toContain('<ins class="sw-ins"><strong>جديد</strong></ins>');
    expect(html).toContain('<del class="sw-del">قديم</del>');
  });

  it('exports show the text before the suggestions', () => {
    const tex = new LatexExporter().export(parseDocument('كتب {--الطالب--}{++التلميذ++} الدرس')).content as string;
    expect(tex).toContain('الطالب');
    expect(tex).not.toContain('التلميذ');
  });

  it('never collides with Quran braces or attribute blocks', () => {
    expect(findCriticMarks('قال تعالى: {إن الصلاة} {.حاشية}')).toEqual([]);
  });
});

describe('review comments (ED4)', () => {
  const source = 'الفقرة الأولى فيها كلمة مهمة. والفقرة الثانية فيها كلمة مهمة أيضا.';

  it('stays in place while the text around it is unchanged', () => {
    const from = source.lastIndexOf('كلمة مهمة');
    const c = createComment(source, from, from + 9, 'راجع هذا');
    expect(anchorComment(source, c).from).toBe(from);
  });

  it('follows its quote after edits, choosing the occurrence with matching context', () => {
    const from = source.lastIndexOf('كلمة مهمة');
    const c = createComment(source, from, from + 9, 'راجع هذا');
    const edited = 'مقدمة جديدة. ' + source;
    const moved = anchorComment(edited, c);
    expect(moved.from).toBe(edited.lastIndexOf('كلمة مهمة'));
    expect(moved.detached).toBe(false);
  });

  it('is detached when its quote is gone', () => {
    const c = createComment(source, 0, 6, 'ملاحظة');
    expect(anchorComment('نص مختلف تماما', c).detached).toBe(true);
  });

  it('round-trips through the review file, dropping bad entries', () => {
    const c = createComment(source, 0, 6, 'ملاحظة');
    const back = parseReviewFile(serializeReviewFile([{ ...c, detached: true }]));
    expect(back).toHaveLength(1);
    expect(back[0].detached).toBeUndefined();
    expect(parseReviewFile('{"comments":[{"id":1}]}')).toEqual([]);
    expect(parseReviewFile('oops')).toEqual([]);
  });
});

describe('comment threads (VW2)', () => {
  it('replies are added, saved and read back; bad replies are dropped', () => {
    const c = addReply(createComment('نص للتعليق', 0, 3, 'ملاحظة', new Date(0)), 'رد', new Date(1000));
    expect(c.replies).toEqual([{ text: 'رد', created: new Date(1000).toISOString() }]);
    const back = parseReviewFile(serializeReviewFile([c]));
    expect(back[0].replies).toEqual(c.replies);
    const bad = JSON.stringify({ comments: [{ ...c, replies: [{ text: 1 }, { text: 'ok', created: 'x' }] }] });
    expect(parseReviewFile(bad)[0].replies).toEqual([{ text: 'ok', created: 'x' }]);
  });
});
