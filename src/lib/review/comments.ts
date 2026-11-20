/**
 * Review comments (Phase 8.2, ED4), stored beside the note in
 * `{workspace}/{note}.review.json`, never in the Markdown.
 *
 * A comment is anchored by its source range *and* the quoted text with a
 * little context. After edits the range is re-found: the same place if the
 * quote is still there, otherwise the occurrence whose context matches best
 * (nearest to the old place on a tie). A comment whose quote is gone is
 * "detached": it stays in the list, without a highlight.
 */

export interface ReviewComment {
  id: string;
  from: number;
  to: number;
  quote: string;
  prefix: string;
  suffix: string;
  text: string;
  created: string;
  resolved?: boolean;
  /** Set when the quote can no longer be found. */
  detached?: boolean;
  /** Answers in the comment's thread (VW2). */
  replies?: CommentReply[];
}

export interface CommentReply {
  text: string;
  created: string;
}

/** `c` with a reply added at the end of its thread. */
export function addReply(c: ReviewComment, text: string, now = new Date()): ReviewComment {
  return { ...c, replies: [...(c.replies ?? []), { text, created: now.toISOString() }] };
}

const CONTEXT = 24;

export function createComment(source: string, from: number, to: number, text: string, now = new Date()): ReviewComment {
  return {
    id: `c${now.getTime().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    from,
    to,
    quote: source.slice(from, to),
    prefix: source.slice(Math.max(0, from - CONTEXT), from),
    suffix: source.slice(to, to + CONTEXT),
    text,
    created: now.toISOString(),
  };
}

/** Length of the common end of `a` and `b` (for prefixes) / common start (suffixes). */
function commonTail(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function commonHead(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** Re-find a comment in the current source. */
export function anchorComment(source: string, c: ReviewComment): ReviewComment {
  if (!c.quote) return { ...c, detached: true };
  if (source.slice(c.from, c.to) === c.quote) return { ...c, detached: false };
  let best = -1;
  let bestScore = -1;
  for (let i = source.indexOf(c.quote); i !== -1; i = source.indexOf(c.quote, i + 1)) {
    const score =
      commonTail(source.slice(Math.max(0, i - CONTEXT), i), c.prefix) +
      commonHead(source.slice(i + c.quote.length, i + c.quote.length + CONTEXT), c.suffix) -
      Math.abs(i - c.from) / 1e6; // nearest wins a tie
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best === -1) return { ...c, detached: true };
  return {
    ...c,
    from: best,
    to: best + c.quote.length,
    prefix: source.slice(Math.max(0, best - CONTEXT), best),
    suffix: source.slice(best + c.quote.length, best + c.quote.length + CONTEXT),
    detached: false,
  };
}

export function anchorAll(source: string, comments: ReviewComment[]): ReviewComment[] {
  return comments.map((c) => anchorComment(source, c));
}

/** Parse a review file; bad entries are dropped. */
export function parseReviewFile(json: string | null): ReviewComment[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json);
    const list = Array.isArray(raw?.comments) ? raw.comments : [];
    return list.filter(
      (c: Partial<ReviewComment>) =>
        typeof c?.id === 'string' &&
        typeof c.quote === 'string' &&
        typeof c.text === 'string' &&
        Number.isInteger(c.from) &&
        Number.isInteger(c.to),
    ).map((c: ReviewComment) => {
      // replies: keep the well-formed ones
      const replies = Array.isArray(c.replies) ? c.replies.filter((r) => typeof r?.text === 'string' && typeof r.created === 'string') : [];
      const { replies: _r, ...rest } = c;
      return replies.length ? { ...rest, replies } : rest;
    });
  } catch {
    return [];
  }
}

export function serializeReviewFile(comments: ReviewComment[]): string {
  return JSON.stringify({ version: 1, comments: comments.map(({ detached: _d, ...c }) => c) }, null, 2) + '\n';
}
