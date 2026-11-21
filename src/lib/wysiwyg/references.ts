/**
 * What the inline pickers offer (UE4): references for “@”, notes for “[[”,
 * and the labelled equations and blocks a cross-reference can point to.
 * Pure data, so the pickers and the tests share it.
 */
import Fuse from 'fuse.js';
import type { BibEntry } from '$lib/bibliography';
import { analyzeMarkdown } from '$lib/markdown';
import { blockRefText } from '$lib/blocks';
import { formatNumber, createEnv } from '$lib/md/env';

export interface Choice {
  id: string;
  label: string;
  hint?: string;
  /** Markdown to insert. */
  markdown: string;
}

/** Surname-ish short author: the first author's last word ("ابن خلدون" stays whole). */
function shortAuthor(author: string | undefined): string {
  if (!author) return '';
  const first = author.split(/\s+and\s+|\s*[؛;]\s*/)[0].trim();
  if (first.includes(',')) return first.split(',')[0].trim();
  return first;
}

/** References matching `query` (key, author, title, year), for “@”. */
export function citationChoices(entries: BibEntry[], query: string, limit = 30): Choice[] {
  const rows = entries.map((e) => ({
    key: e.key,
    author: e.fields.author ?? e.fields.editor ?? '',
    title: (e.fields.title ?? '').replace(/[{}]/g, ''),
    year: e.fields.year ?? e.fields.date ?? '',
  }));
  const q = query.trim();
  const found = q
    ? new Fuse(rows, {
        keys: [
          { name: 'key', weight: 2 },
          { name: 'author', weight: 2 },
          { name: 'title', weight: 1 },
          { name: 'year', weight: 0.5 },
        ],
        threshold: 0.35,
        ignoreLocation: true,
      })
        .search(q)
        .map((r) => r.item)
    : rows;
  return found.slice(0, limit).map((r) => {
    const who = shortAuthor(r.author);
    const head = [who, r.year].filter(Boolean).join('، ');
    return {
      id: r.key,
      label: head ? `${head} — ${r.title}` : r.title || r.key,
      hint: r.key,
      markdown: `[@${r.key}]`,
    };
  });
}

/** Notes matching `query`, for “[[”. */
export function noteChoices(notes: { id: string; name: string }[], query: string, limit = 30): Choice[] {
  const q = query.trim();
  const found = q ? new Fuse(notes, { keys: ['name'], threshold: 0.4, ignoreLocation: true }).search(q).map((r) => r.item) : notes;
  return found.slice(0, limit).map((n) => ({ id: n.id, label: n.name, markdown: `[[${n.name}]]` }));
}

export interface RefTarget extends Choice {
  /** What the reference shows, e.g. “(٣)” or “نظرية ٢”. */
  display: string;
}

/**
 * Everything in the note a cross-reference can point to: labelled equations
 * (`$$ … $$ {#eq:label}`) and labelled numbered blocks (`::: theorem {#label}`).
 */
export function refTargets(markdown: string, arabicNumbers = true): RefTarget[] {
  const a = analyzeMarkdown(markdown);
  const env = createEnv({ digitStyle: arabicNumbers ? 'eastern' : 'western' });
  env.arabicNumbers = arabicNumbers;
  const out: RefTarget[] = [];
  for (const e of a.equations) {
    if (!e.label) continue;
    const n = formatNumber(env, e.number);
    out.push({
      id: `eq:${e.label}`,
      label: `(${n})  ${e.latex.replace(/\s+/g, ' ').slice(0, 40)}`,
      hint: e.label,
      markdown: `[ref:eq:${e.label}]`,
      display: `(${n})`,
    });
  }
  // figures: by their name when they have one, else by their id
  for (const f of a.figures) {
    const n = formatNumber(env, f.number);
    const name = arabicNumbers ? 'الشكل' : 'Figure';
    out.push({
      id: `fig:${f.id}`,
      label: `${name} ${n}${f.caption ? ' — ' + f.caption.slice(0, 40) : ''}`,
      hint: f.label ?? f.id,
      markdown: `[ref:fig:${f.label ?? f.id}]`,
      display: `${name} ${n}`,
    });
  }
  for (const b of a.blocks) {
    if (!b.label) continue;
    const text = blockRefText(b.type, formatNumber(env, b.number), b.lang ?? (arabicNumbers ? 'ar' : 'en')) ?? `${b.type} ${b.number}`;
    out.push({ id: `${b.type}:${b.label}`, label: text, hint: b.label, markdown: `[ref:${b.type}:${b.label}]`, display: text });
  }
  return out;
}
