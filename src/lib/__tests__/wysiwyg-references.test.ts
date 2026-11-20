/** UE4: what the @, [[ and cross-reference pickers offer. */
import { describe, it, expect } from 'vitest';
import { citationChoices, noteChoices, refTargets } from '$lib/wysiwyg/references';
import type { BibEntry } from '$lib/bibliography';

const BIB: BibEntry[] = [
  { key: 'ibn-khaldun', type: 'book', fields: { author: 'ابن خلدون', title: 'المقدمة', year: '1377' } },
  { key: 'knuth84', type: 'book', fields: { author: 'Knuth, Donald E.', title: 'The {TeX}book', year: '1984' } },
  { key: 'sibawayh', type: 'book', fields: { author: 'سيبويه', title: 'الكتاب', year: '180' } },
];

describe('citation choices (@)', () => {
  it('lists every reference with author, year and title', () => {
    const all = citationChoices(BIB, '');
    expect(all.map((c) => c.id)).toEqual(['ibn-khaldun', 'knuth84', 'sibawayh']);
    expect(all[0]).toMatchObject({ label: 'ابن خلدون، 1377 — المقدمة', hint: 'ibn-khaldun', markdown: '[@ibn-khaldun]' });
    expect(all[1].label).toBe('Knuth، 1984 — The TeXbook');
  });

  it('finds by author, title or key', () => {
    expect(citationChoices(BIB, 'خلدون')[0].id).toBe('ibn-khaldun');
    expect(citationChoices(BIB, 'الكتاب')[0].id).toBe('sibawayh');
    expect(citationChoices(BIB, 'knuth')[0].id).toBe('knuth84');
  });
});

describe('note choices ([[)', () => {
  it('filters notes by name', () => {
    const notes = [
      { id: 'a', name: 'الفصل الأول' },
      { id: 'b', name: 'المراجع' },
    ];
    expect(noteChoices(notes, '').length).toBe(2);
    expect(noteChoices(notes, 'الأول')[0]).toMatchObject({ id: 'a', markdown: '[[الفصل الأول]]' });
  });
});

describe('cross-reference targets', () => {
  const NOTE = [
    '$$',
    'x^2 + y^2 = 1',
    '$$ {#eq:circle}',
    '',
    '$$',
    'a = b',
    '$$',
    '',
    '::: نظرية {#pyth}',
    'نص النظرية.',
    ':::',
    '',
  ].join('\n');

  it('offers labelled equations and blocks only, with what the reference will show', () => {
    const targets = refTargets(NOTE);
    expect(targets.map((t) => t.markdown)).toEqual(['[ref:eq:circle]', '[ref:theorem:pyth]']);
    expect(targets[0].display).toBe('(١)');
    expect(targets[1].display).toBe('نظرية ١');
    expect(refTargets(NOTE, false)[0].display).toBe('(1)');
  });
});
