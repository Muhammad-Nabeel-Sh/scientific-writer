/**
 * The native document file (docs/native-document-migration.md, M1).
 *
 * A note is stored as `{id}.swdoc.json`: the word processor's document
 * (ProseMirror JSON of `wpSchema`) plus its review data, under a format name
 * and a schema version. Attributes equal to their default and rendered-HTML
 * caches are left out; keys are written in a fixed order and each top-level
 * block on its own line, so a git diff shows the paragraphs that changed.
 *
 * `meta` is a summary for other tools (title, language …) taken from the
 * note's front matter; the document itself stays the truth.
 */
import { Node as PMNode, type Schema } from 'prosemirror-model';
import { wpSchema } from '$lib/wysiwyg/schema';
import { PICTURE_VIEW_ATTRS } from '$lib/wysiwyg/image-view';
import { migrateDocument } from './migrations';

export const DOCUMENT_FORMAT = 'scientific-writer/document';
export const DOCUMENT_VERSION = 1;
export const DOCUMENT_EXT = '.swdoc.json';

export interface DocumentFile {
  format: typeof DOCUMENT_FORMAT;
  version: number;
  meta: Record<string, unknown>;
  /** Review data: the comments file's contents (review/comments.ts), when there are any. */
  review?: { comments: unknown[] };
  doc: Record<string, unknown>;
}

export interface LoadedDocument {
  doc: PMNode;
  meta: Record<string, unknown>;
  review?: { comments: unknown[] };
  /** The file was written by a newer version of the app: show it, never overwrite it. */
  readOnly: boolean;
  /** Content the schema does not know, kept as visible blocks (never dropped). */
  repaired: string[];
}

export class DocumentFormatError extends Error {}

/* ── writing ── */

/** Attributes that are not content: caches filled in when the note is shown. */
const CACHE_ATTRS = new Set(['html']);

function compactAttrs(schema: Schema, typeName: string, attrs: Record<string, unknown> | undefined, isMark: boolean) {
  if (!attrs) return undefined;
  const spec = isMark ? schema.marks[typeName]?.spec.attrs : schema.nodes[typeName]?.spec.attrs;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(attrs).sort()) {
    if (CACHE_ATTRS.has(key)) continue;
    // a picture's pixel sizes are the screen's, not the document's
    if (typeName === 'image' && PICTURE_VIEW_ATTRS.includes(key)) continue;
    const def = spec?.[key] && 'default' in spec[key] ? spec[key].default : undefined;
    if (spec?.[key] && 'default' in spec[key] && JSON.stringify(attrs[key]) === JSON.stringify(def)) continue;
    out[key] = attrs[key];
  }
  return Object.keys(out).length ? out : undefined;
}

/** A node's JSON with defaults left out and keys in a fixed order. */
export function compactNode(json: any, schema: Schema = wpSchema): any {
  const out: any = { type: json.type };
  const attrs = compactAttrs(schema, json.type, json.attrs, false);
  if (attrs) out.attrs = attrs;
  if (json.marks?.length) {
    out.marks = json.marks.map((m: any) => {
      const a = compactAttrs(schema, m.type, m.attrs, true);
      return a ? { type: m.type, attrs: a } : { type: m.type };
    });
  }
  if (json.text !== undefined) out.text = json.text;
  if (json.content?.length) out.content = json.content.map((c: any) => compactNode(c, schema));
  return out;
}

export function serializeDocument(doc: PMNode, meta: Record<string, unknown> = {}, review?: { comments: unknown[] }): string {
  const json = compactNode(doc.toJSON());
  const blocks: any[] = json.content ?? [];
  const head: string[] = [
    `"format": ${JSON.stringify(DOCUMENT_FORMAT)}`,
    `"version": ${DOCUMENT_VERSION}`,
    `"meta": ${JSON.stringify(meta)}`,
  ];
  if (review && review.comments.length) head.push(`"review": ${JSON.stringify(review)}`);
  const docAttrs = json.attrs ? `"attrs": ${JSON.stringify(json.attrs)}, ` : '';
  const body = blocks.map((b) => JSON.stringify(b)).join(',\n');
  head.push(`"doc": {"type": "doc", ${docAttrs}"content": [\n${body}\n]}`);
  return `{\n${head.join(',\n')}\n}\n`;
}

/* ── reading ── */

/**
 * Replace what the schema does not know instead of failing: an unknown block
 * becomes a protected block showing its text, an unknown inline item its
 * text, an unknown mark is dropped (its text stays). Each one is reported.
 */
function repair(json: any, schema: Schema, report: string[], inline: boolean): any {
  if (!json || typeof json !== 'object') return null;
  const type = schema.nodes[json.type];
  if (!type) {
    report.push(String(json.type));
    const text = collectText(json);
    if (inline) return text ? { type: 'text', text } : null;
    return { type: 'raw_block', attrs: { source: text, kind: 'unknown' } };
  }
  const out: any = { ...json };
  if (json.marks) {
    out.marks = json.marks.filter((m: any) => {
      if (schema.marks[m?.type]) return true;
      report.push(`mark:${m?.type}`);
      return false;
    });
  }
  if (Array.isArray(json.content)) {
    const childInline = type.inlineContent;
    out.content = json.content.map((c: any) => repair(c, schema, report, childInline)).filter(Boolean);
  }
  return out;
}

function collectText(json: any): string {
  if (typeof json?.text === 'string') return json.text;
  if (Array.isArray(json?.content)) return json.content.map(collectText).join(json.content.some((c: any) => c?.content) ? '\n\n' : '');
  if (typeof json?.attrs?.source === 'string') return json.attrs.source;
  return '';
}

export function isDocumentFile(text: string): boolean {
  return /^\s*\{[\s\S]*"format"\s*:\s*"scientific-writer\/document"/.test(text.slice(0, 200));
}

export function parseDocumentFile(text: string, schema: Schema = wpSchema): LoadedDocument {
  let file: any;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new DocumentFormatError(`not JSON: ${e instanceof Error ? e.message : e}`);
  }
  if (file?.format !== DOCUMENT_FORMAT) throw new DocumentFormatError('not a document file');
  const version = Number(file.version);
  if (!Number.isInteger(version) || version < 1) throw new DocumentFormatError(`bad version: ${file.version}`);
  const readOnly = version > DOCUMENT_VERSION;
  const migrated = readOnly ? file : migrateDocument(file, DOCUMENT_VERSION);
  const repaired: string[] = [];
  const json = repair(migrated.doc, schema, repaired, false);
  if (!json || json.type !== 'doc') throw new DocumentFormatError('no document');
  if (!json.content?.length) json.content = [{ type: 'paragraph' }];
  let doc: PMNode;
  try {
    doc = PMNode.fromJSON(schema, json);
    doc.check();
  } catch (e) {
    throw new DocumentFormatError(`invalid document: ${e instanceof Error ? e.message : e}`);
  }
  return {
    doc,
    meta: migrated.meta && typeof migrated.meta === 'object' ? migrated.meta : {},
    review: Array.isArray(migrated.review?.comments) ? migrated.review : undefined,
    readOnly,
    repaired,
  };
}
