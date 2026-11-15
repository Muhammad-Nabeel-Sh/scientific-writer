/**
 * Incremental preview (X3). The preview holds one wrapper per top-level block
 * (`display: contents`, so layout and CSS are unchanged). After each render
 * only the blocks whose HTML changed are sanitised and replaced: typing in a
 * paragraph of a 300-page book touches one block, not 11 MB of HTML.
 */

const RAW = Symbol('raw-block-html');
type BlockEl = HTMLElement & { [RAW]?: string };

export class PreviewBlocks {
  /** raw block HTML → sanitised HTML, for the blocks currently shown. */
  private clean = new Map<string, string>();

  constructor(private sanitize: (html: string) => string) {}

  private sanitized(raw: string, next: Map<string, string>): string {
    const s = next.get(raw) ?? this.clean.get(raw) ?? this.sanitize(raw);
    next.set(raw, s);
    return s;
  }

  /**
   * Make `root` show `blocks` (raw, unsanitised HTML per block). Keeps the
   * unchanged leading and trailing blocks; returns the wrappers it created.
   * `force` rebuilds everything (e.g. kashida settings changed).
   */
  update(root: HTMLElement, blocks: string[], force = false): HTMLElement[] {
    const nextClean = new Map<string, string>();
    const old = Array.from(root.children) as BlockEl[];
    const managed = old.every((el) => el[RAW] !== undefined);
    if (force || !managed) {
      root.textContent = '';
      old.length = 0;
    }
    let start = 0;
    while (start < old.length && start < blocks.length && old[start][RAW] === blocks[start]) start++;
    let oldEnd = old.length;
    let newEnd = blocks.length;
    while (oldEnd > start && newEnd > start && old[oldEnd - 1][RAW] === blocks[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    // keep sanitised HTML of the blocks that stay
    for (const el of [...old.slice(0, start), ...old.slice(oldEnd)]) {
      const raw = el[RAW]!;
      const s = this.clean.get(raw);
      if (s !== undefined) nextClean.set(raw, s);
    }
    for (let i = start; i < oldEnd; i++) old[i].remove();
    const anchor = old[oldEnd] ?? null;
    const created: HTMLElement[] = [];
    const doc = root.ownerDocument;
    const frag = doc.createDocumentFragment();
    for (let i = start; i < newEnd; i++) {
      const el = doc.createElement('div') as BlockEl;
      el.className = 'pv-block';
      el.innerHTML = this.sanitized(blocks[i], nextClean);
      el[RAW] = blocks[i];
      frag.appendChild(el);
      created.push(el);
    }
    root.insertBefore(frag, anchor);
    this.clean = nextClean;
    return created;
  }
}
