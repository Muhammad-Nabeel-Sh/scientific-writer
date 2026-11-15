/**
 * Math regions in Markdown source, for the editor (LaTeX highlighting and the
 * `\` autocomplete scope). A light scanner that follows the preview's syntax
 * (src/lib/md/math.ts): `$…$`, `\(…\)`, `$$…$$` (with an optional `[rtl]`),
 * `\[…\]`; it skips fenced code blocks and inline code spans, and `\$`.
 */

export interface MathRange {
  /** Start of the opening delimiter. */
  from: number;
  /** End of the closing delimiter (or of the text, when unclosed). */
  to: number;
  /** The TeX between the delimiters. */
  contentFrom: number;
  contentTo: number;
  display: boolean;
  /** No closing delimiter yet (the user is still typing). */
  open: boolean;
}

const FENCE_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;

export function findMathRanges(text: string): MathRange[] {
  const out: MathRange[] = [];
  scan(text, 0, (r) => void out.push(r));
  return out;
}

/**
 * Scan from `start` (0, or the end of a range found by an earlier scan of the
 * same text: the scanner is in its normal state there). `onRange` returns
 * true to stop.
 */
function scan(text: string, start: number, onRange: (r: MathRange) => boolean | void): void {
  const out = { push: (r: MathRange) => onRange(r) === true };
  let i = start;
  let lineStart = start === 0 || text[start - 1] === '\n';
  const n = text.length;
  while (i < n) {
    // fenced code block: skip to the closing fence
    if (lineStart) {
      const lineEnd = text.indexOf('\n', i) === -1 ? n : text.indexOf('\n', i);
      const fence = FENCE_RE.exec(text.slice(i, lineEnd));
      if (fence) {
        const marker = fence[1];
        let j = lineEnd + 1;
        let closed = false;
        while (j < n) {
          const e = text.indexOf('\n', j) === -1 ? n : text.indexOf('\n', j);
          const l = text.slice(j, e).trim();
          if (l.startsWith(marker[0].repeat(marker.length)) && /^(`{3,}|~{3,})$/.test(l)) {
            i = e + 1;
            closed = true;
            break;
          }
          j = e + 1;
        }
        if (!closed) return;
        lineStart = true;
        continue;
      }
    }
    const c = text[i];
    lineStart = false;
    if (c === '\n') {
      lineStart = true;
      i++;
      continue;
    }
    if (c === '\\') {
      const next = text[i + 1];
      if (next === '[' || next === '(') {
        const close = next === '[' ? '\\]' : '\\)';
        const end = text.indexOf(close, i + 2);
        const to = end === -1 ? n : end + 2;
        if (out.push({ from: i, to, contentFrom: i + 2, contentTo: end === -1 ? n : end, display: next === '[', open: end === -1 })) return;
        i = to;
        continue;
      }
      i += 2; // escaped char (\$, \*, …)
      continue;
    }
    if (c === '`') {
      let k = i;
      while (text[k] === '`') k++;
      const ticks = text.slice(i, k);
      // a code span closes within its paragraph (as in Markdown)
      const end = text.indexOf(ticks, k);
      const para = text.indexOf('\n\n', k);
      i = end === -1 || (para !== -1 && end > para) ? k : end + ticks.length;
      continue;
    }
    if (c === '$') {
      if (text[i + 1] === '$') {
        let contentFrom = i + 2;
        if (text.startsWith('[rtl]', contentFrom)) contentFrom += 5;
        const end = text.indexOf('$$', contentFrom);
        const to = end === -1 ? n : end + 2;
        if (out.push({ from: i, to, contentFrom, contentTo: end === -1 ? n : end, display: true, open: end === -1 })) return;
        i = to;
        continue;
      }
      // inline: closes on the same paragraph; not "$ " opening (currency)
      let j = i + 1;
      let end = -1;
      while (j < n) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '$') { end = j; break; }
        if (text[j] === '\n' && text[j + 1] === '\n') break;
        j++;
      }
      const to = end === -1 ? j : end + 1;
      if (out.push({ from: i, to, contentFrom: i + 1, contentTo: end === -1 ? j : end, display: false, open: end === -1 })) return;
      i = to;
      continue;
    }
    i++;
  }
}

const sameShape = (a: MathRange, b: MathRange, delta: number) =>
  a.from + delta === b.from &&
  a.to + delta === b.to &&
  a.contentFrom + delta === b.contentFrom &&
  a.contentTo + delta === b.contentTo &&
  a.display === b.display &&
  a.open === b.open;

const shift = (r: MathRange, d: number): MathRange =>
  d === 0 ? r : { ...r, from: r.from + d, to: r.to + d, contentFrom: r.contentFrom + d, contentTo: r.contentTo + d };

/**
 * findMathRanges after an edit, without rescanning the whole document (a
 * full scan of a 300-page book takes ~20 ms, on every keystroke).
 *
 * `prev` are the ranges of the old text; the edit replaced old
 * [changeFrom, changeFrom + oldLength) with new [changeFrom, changeToNew),
 * and `delta` = new length − old length. Ranges ending before the edit are
 * kept; scanning resumes after the last of them and stops as soon as a range
 * found after the edit matches an old range shifted by `delta` (from there on
 * the scanner sees the same text in the same state, so the rest is the same).
 */
export function updateMathRanges(
  prev: MathRange[],
  text: string,
  changeFrom: number,
  changeToNew: number,
  delta: number,
): MathRange[] {
  // Inline constructs look ahead only within their paragraph (an unclosed `$`
  // peeks one character past the blank line), so ranges that end before the
  // paragraph break preceding the edit cannot be affected by it.
  const safe = changeFrom < 2 ? -1 : text.lastIndexOf('\n\n', changeFrom - 2);
  let k = 0;
  while (k < prev.length && prev[k].to <= safe) k++;
  const out = prev.slice(0, k);
  const resume = k > 0 ? prev[k - 1].to : 0;
  let p = k;
  scan(text, resume, (r) => {
    if (r.from >= changeToNew) {
      const oldFrom = r.from - delta;
      while (p < prev.length && prev[p].from < oldFrom) p++;
      if (p < prev.length && sameShape(prev[p], r, delta)) {
        for (let q = p; q < prev.length; q++) out.push(shift(prev[q], delta));
        return true;
      }
    }
    out.push(r);
  });
  return out;
}

/** The math range whose content contains `pos` (caret positions at the closing delimiter count). */
export function mathRangeAt(ranges: MathRange[], pos: number): MathRange | null {
  for (const r of ranges) {
    if (pos >= r.contentFrom && pos <= r.contentTo) return r;
    if (r.from > pos) break;
  }
  return null;
}

export interface TexToken {
  from: number;
  to: number;
  kind: 'command' | 'brace' | 'script' | 'comment';
  /** For commands: the name without backslash. */
  name?: string;
}

/** Tokens to highlight inside a TeX string (offsets relative to `tex`). */
export function texTokens(tex: string): TexToken[] {
  const out: TexToken[] = [];
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(tex.slice(i));
      if (m) {
        out.push({ from: i, to: i + m[0].length, kind: 'command', name: m[1] });
        i += m[0].length - 1;
      }
    } else if (c === '{' || c === '}') out.push({ from: i, to: i + 1, kind: 'brace' });
    else if (c === '^' || c === '_') out.push({ from: i, to: i + 1, kind: 'script' });
    else if (c === '%') {
      const e = tex.indexOf('\n', i);
      const to = e === -1 ? tex.length : e;
      out.push({ from: i, to, kind: 'comment' });
      i = to - 1;
    }
  }
  return out;
}
