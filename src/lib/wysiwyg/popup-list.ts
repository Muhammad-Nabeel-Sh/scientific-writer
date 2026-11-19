/**
 * A floating list of actions (UE1/UE2): the block menu and the slash menu.
 * Plain DOM; the owner drives the keyboard (move / choose) so the caret can
 * stay in the editor while the slash menu is open.
 */

export interface PopupItem {
  id: string;
  label: string;
  /** A shortcut or short description, shown faintly at the end. */
  hint?: string;
  /** A glyph shown at the start. */
  icon?: string;
  /** Items are grouped under this heading, in the order groups first appear. */
  group?: string;
  checked?: boolean;
  disabled?: boolean;
  run(): void;
}

export class PopupList {
  readonly el: HTMLElement;
  private items: PopupItem[] = [];
  private active = 0;
  private emptyText: string;

  constructor(className: string, emptyText = '') {
    this.el = document.createElement('div');
    this.el.className = `wp-menu ${className}`;
    this.el.dir = 'rtl';
    this.el.setAttribute('role', 'menu');
    this.emptyText = emptyText;
    // keep the editor's focus and selection while clicking items
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    document.body.appendChild(this.el);
  }

  setItems(items: PopupItem[]): void {
    this.items = items;
    this.active = Math.max(0, items.findIndex((i) => !i.disabled));
    this.draw();
  }

  get count(): number {
    return this.items.length;
  }

  /** Move the highlight by `delta`, skipping disabled items. */
  move(delta: number): void {
    const n = this.items.length;
    if (!n) return;
    let i = this.active;
    for (let k = 0; k < n; k++) {
      i = (i + delta + n) % n;
      if (!this.items[i].disabled) break;
    }
    this.active = i;
    this.draw();
  }

  /** Run the highlighted item; false when there is none. */
  choose(): boolean {
    const item = this.items[this.active];
    if (!item || item.disabled) return false;
    item.run();
    return true;
  }

  /** Show below `anchor` (above it when there is no room), aligned to its inline start. */
  place(anchor: DOMRect): void {
    const el = this.el;
    el.style.visibility = 'hidden';
    el.style.left = '0px';
    el.style.top = '0px';
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.min(Math.max(8, anchor.right - w), window.innerWidth - w - 8);
    const below = anchor.bottom + 4;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, anchor.top - h - 4) : below;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.visibility = '';
  }

  destroy(): void {
    this.el.remove();
  }

  private draw(): void {
    const out: HTMLElement[] = [];
    let group: string | undefined;
    if (!this.items.length && this.emptyText) {
      const empty = document.createElement('div');
      empty.className = 'wp-menu-empty';
      empty.textContent = this.emptyText;
      out.push(empty);
    }
    this.items.forEach((item, i) => {
      if (item.group && item.group !== group) {
        group = item.group;
        const h = document.createElement('div');
        h.className = 'wp-menu-group';
        h.textContent = group;
        out.push(h);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'wp-menu-item' + (i === this.active ? ' active' : '');
      b.disabled = !!item.disabled;
      b.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemradio');
      if (item.checked !== undefined) b.setAttribute('aria-checked', String(item.checked));
      const icon = document.createElement('span');
      icon.className = 'wp-menu-icon';
      icon.textContent = item.checked ? '✓' : (item.icon ?? '');
      const label = document.createElement('span');
      label.className = 'wp-menu-label';
      label.textContent = item.label;
      b.append(icon, label);
      if (item.hint) {
        const hint = document.createElement('span');
        hint.className = 'wp-menu-hint';
        hint.textContent = item.hint;
        b.appendChild(hint);
      }
      b.addEventListener('mouseenter', () => {
        if (item.disabled) return;
        this.active = i;
        this.el.querySelectorAll('.wp-menu-item').forEach((x, k) => x.classList.toggle('active', k === i));
      });
      b.addEventListener('click', () => {
        if (!item.disabled) item.run();
      });
      out.push(b);
    });
    this.el.replaceChildren(...out);
    (this.el.querySelector('.wp-menu-item.active') as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
  }
}

/**
 * A menu that takes the keyboard itself (the block menu): arrows, Enter,
 * Esc; a click outside closes it.
 */
export function openMenu(items: PopupItem[], anchor: DOMRect, onClose: () => void): { close(): void } {
  const list = new PopupList('wp-block-menu');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', outside, true);
    list.destroy();
    onClose();
  };
  const wrap = (item: PopupItem): PopupItem => ({
    ...item,
    run: () => {
      close();
      item.run();
    },
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') list.move(e.key === 'ArrowDown' ? 1 : -1);
    else if (e.key === 'Enter') list.choose();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const outside = (e: MouseEvent) => {
    if (!list.el.contains(e.target as Node)) close();
  };
  list.setItems(items.map(wrap));
  list.place(anchor);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', outside, true);
  return { close };
}
