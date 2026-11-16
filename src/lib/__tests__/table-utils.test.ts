import { describe, expect, it } from 'vitest';
import { cloneTable, extractTableAt, parseCsv, tableToMarkdown, type ParsedTable } from '$lib/table-utils';

const SIMPLE_TABLE = ['جدول: نتيجة', '| الاسم | العمر |', '| :--- | ---: |', '| أحمد | 30 |', '| سارة | 25 |'].join(
  '\n',
);

function parsedAt(text: string, pos: number): ParsedTable {
  const found = extractTableAt(text, pos);
  expect(found).not.toBeNull();
  return found!.table;
}

describe('extractTableAt', () => {
  it('finds the table around the cursor and its source range', () => {
    const text = `مقدمة\n\n${SIMPLE_TABLE}\n\nبعد الجدول`;
    const pos = text.indexOf('أحمد');
    const found = extractTableAt(text, pos);
    expect(found).not.toBeNull();
    expect(found!.start).toBe(text.indexOf('| الاسم'));
    expect(found!.end).toBe(text.indexOf('\n\nبعد الجدول'));
    expect(found!.table.caption).toBe('نتيجة');
    expect(found!.table.header.map((c) => c.text)).toEqual(['الاسم', 'العمر']);
    expect(found!.table.body.length).toBe(2);
    expect(found!.table.align).toEqual(['left', 'right']);
  });

  it('returns null outside a table and for a table without a delimiter row', () => {
    expect(extractTableAt('نص عادي فقط', 3)).toBeNull();
    const broken = '| a | b |\n| not a delimiter |';
    expect(extractTableAt(broken, 2)).toBeNull();
  });

  it('handles a table at the very end of the file', () => {
    const found = extractTableAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('سارة'));
    expect(found).not.toBeNull();
    expect(found!.end).toBe(SIMPLE_TABLE.length);
  });
});

describe('tableToMarkdown', () => {
  it('is a round-trip identity for pipe tables (parse → serialise → parse)', () => {
    const first = parsedAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('أحمد'));
    const markdown = tableToMarkdown(first);
    const second = parsedAt(markdown, markdown.indexOf('سارة'));
    expect(second).toEqual(first);
  });

  it('keeps alignment and caption', () => {
    const markdown = tableToMarkdown(parsedAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('|')));
    expect(markdown).toContain('جدول: نتيجة');
    expect(markdown).toContain('| :--- | ---: |');
  });

  it('serialises merged cells as HTML so they survive a round trip', () => {
    const table = parsedAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('أحمد'));
    table.header[0].colspan = 2;
    const markdown = tableToMarkdown(table);
    expect(markdown).toContain('<table dir="rtl">');
    expect(markdown).toContain('colspan="2"');
    expect(markdown).toContain('جدول: نتيجة');
  });

  it('numbers rows when autoNumber is enabled', () => {
    const table = parsedAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('أحمد'));
    table.autoNumber = true;
    const markdown = tableToMarkdown(table);
    expect(markdown).toContain('| 1 | 30 |');
    expect(markdown).toContain('| 2 | 25 |');
  });
});

describe('parseCsv', () => {
  it('parses commas, tabs and quoted commas', () => {
    expect(parseCsv('a,b\n1,2').body[0].map((c) => c.text)).toEqual(['1', '2']);
    expect(parseCsv('a\tb\n1\t2').header.map((c) => c.text)).toEqual(['a', 'b']);
    expect(parseCsv('a,b\n"x, y",2').body[0][0].text).toBe('x, y');
  });
});

describe('cloneTable', () => {
  it('does not share cells with the original', () => {
    const table = parsedAt(SIMPLE_TABLE, SIMPLE_TABLE.indexOf('|'));
    const copy = cloneTable(table);
    copy.header[0].text = 'مختلف';
    copy.body[0][0].text = 'مختلف';
    expect(table.header[0].text).toBe('الاسم');
    expect(table.body[0][0].text).toBe('أحمد');
  });
});
