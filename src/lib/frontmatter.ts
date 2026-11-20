/**
 * Minimal YAML front-matter reader.
 *
 * Supports the flat `key: value` metadata the app needs (`lang`, `direction`,
 * `title`, `author`, `date`, …). Nested YAML is intentionally not parsed.
 */
export interface FrontMatterResult {
  meta: Record<string, string>;
  body: string;
  /** Lines removed before `body` starts; add it to body-relative line numbers. */
  bodyLineOffset: number;
  hasFrontMatter: boolean;
}

export function parseFrontMatter(text: string): FrontMatterResult {
  const normalized = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const lines = normalized.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { meta: {}, body: text, bodyLineOffset: 0, hasFrontMatter: false };
  }

  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { meta: {}, body: text, bodyLineOffset: 0, hasFrontMatter: false };
  }

  const meta: Record<string, string> = {};
  let metaLines = 0;
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    if (!key) continue;
    metaLines++;
    let value = line.slice(colon + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    meta[key] = value;
  }

  // `---` is also a horizontal rule: only strip the block when it holds metadata.
  if (metaLines === 0) {
    return { meta: {}, body: text, bodyLineOffset: 0, hasFrontMatter: false };
  }

  const afterHeader = lines.slice(end + 1).join('\n');
  const body = afterHeader.replace(/^\n+/, '');
  return {
    meta,
    body,
    bodyLineOffset: end + 1 + (afterHeader.length - body.length),
    hasFrontMatter: true,
  };
}

/**
 * `text` with front-matter `key` set to `value` (VW4 page info). The line is
 * changed in place; other lines and comments stay as written. An empty value
 * removes the key; a note without front matter gets one when a value is set.
 */
export function setFrontMatterField(text: string, key: string, value: string): string {
  const quote = (v: string) => (/[:#'"]|^\s|\s$/.test(v) ? JSON.stringify(v) : v);
  const lines = text.split('\n');
  const fm = parseFrontMatter(text);
  if (!fm.hasFrontMatter) {
    if (!value) return text;
    return `---\n${key}: ${quote(value)}\n---\n${text}`;
  }
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  const at = lines.findIndex((l, i) => i > 0 && i < end && l.slice(0, l.indexOf(':')).trim() === key && l.includes(':'));
  if (at !== -1) {
    if (value) lines[at] = `${key}: ${quote(value)}`;
    else lines.splice(at, 1);
  } else if (value) lines.splice(end, 0, `${key}: ${quote(value)}`);
  return lines.join('\n');
}

export function frontMatterLanguage(meta: Record<string, string>): 'ar' | 'en' | undefined {
  return meta.lang === 'ar' || meta.lang === 'en' ? meta.lang : undefined;
}

/**
 * `number-sections: ar|en|none` (or `section-numbering`). Returns undefined
 * when the front matter does not mention it, so callers can fall back to their
 * own option.
 */
export function frontMatterSectionNumbering(
  meta: Record<string, string>,
): 'ar' | 'en' | 'none' | undefined {
  const raw = (meta['number-sections'] ?? meta['section-numbering'] ?? meta['numberSections'] ?? '')
    .trim()
    .toLowerCase();
  if (!raw) return undefined;
  if (raw === 'none' || raw === 'off' || raw === 'false') return 'none';
  if (raw === 'ar' || raw === 'arabic' || raw === 'arabic-words') return 'ar';
  if (raw === 'en' || raw === 'english' || raw === 'western') return 'en';
  return undefined;
}
