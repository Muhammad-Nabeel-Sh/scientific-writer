/**
 * Lazy rendering for the word processor (SP1). A 300-page note has thousands
 * of formulas and protected blocks; rendering and sanitising all of them when
 * the note opens took ~20 s and built 300 000 DOM nodes. Instead:
 *  - an item is drawn as light placeholder text and rendered when it comes
 *    near the screen (one shared IntersectionObserver)
 *  - rendered, sanitised HTML is cached by its input, so the same formula is
 *    sanitised once and re-mounted items (undo, mode switches) are instant
 * The HTML still always goes through sanitizeHtml (AGENTS.md: every HTML sink).
 */
import { sanitizeHtml } from '$lib/sanitize';

const MAX_CACHE = 5000;
const cache = new Map<string, string>();

/** Sanitised HTML for `key`, rendered by `render` the first time. */
export function cachedHtml(key: string, render: () => string): string {
  let html = cache.get(key);
  if (html === undefined) {
    html = sanitizeHtml(render());
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(key, html);
  }
  return html;
}

export function isCached(key: string): boolean {
  return cache.has(key);
}

let observer: IntersectionObserver | null = null;
const pending = new Map<Element, () => void>();

/** Run `draw` when `el` comes within ~a screen of the viewport (at once without IntersectionObserver). */
export function whenNear(el: Element, draw: () => void): void {
  if (typeof IntersectionObserver === 'undefined') {
    draw();
    return;
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const fn = pending.get(e.target);
        pending.delete(e.target);
        observer!.unobserve(e.target);
        fn?.();
      }
    },
    { rootMargin: '1200px 0px' },
  );
  pending.set(el, draw);
  observer.observe(el);
}

/** Stop waiting for `el` (its node view was destroyed). */
export function forget(el: Element): void {
  if (!pending.delete(el)) return;
  observer?.unobserve(el);
}
