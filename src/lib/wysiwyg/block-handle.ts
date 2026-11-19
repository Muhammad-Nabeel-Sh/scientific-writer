/**
 * The block handle (UE1): hovering a block shows, on its inline-start side,
 *  - “+”  add an empty paragraph below and open the slash menu
 *  - “⋮⋮” click for the block menu; drag to move the block
 * Works the same for every top-level block (text, list, table, equation …).
 * Dragging goes through ProseMirror's own drag state, so the drop cursor,
 * the drop and undo are the editor's.
 */
import { Plugin, NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '$lib/i18n';
import { blockAt } from './blocks';

export interface BlockHandleHooks {
  /** The grip was clicked: show the menu for block `index` next to `anchor`. */
  openMenu(index: number, anchor: DOMRect): void;
  /** “+” was clicked on block `index`. */
  addBelow(index: number): void;
}

/** The top-level block under the pointer: its index and element. */
function blockUnder(view: EditorView, y: number): { index: number; el: HTMLElement } | null {
  const kids = view.dom.children;
  let lo = 0;
  let hi = kids.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = (kids[mid] as HTMLElement).getBoundingClientRect();
    if (y < r.top) hi = mid - 1;
    else if (y > r.bottom) lo = mid + 1;
    else {
      const el = kids[mid] as HTMLElement;
      if (el.classList.contains('ProseMirror-gapcursor') || el.classList.contains('ProseMirror-widget')) return null;
      try {
        const pos = view.posAtDOM(el, 0);
        return { index: view.state.doc.resolve(pos).index(0), el };
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function blockHandlePlugin(hooks: BlockHandleHooks): Plugin {
  return new Plugin({
    view(view) {
      const page = view.dom.parentElement!;
      const handle = document.createElement('div');
      handle.className = 'wp-handle';
      handle.hidden = true;
      handle.contentEditable = 'false';
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.className = 'wp-handle-plus';
      plus.textContent = '+';
      plus.title = t('wp.addBelow');
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'wp-handle-grip';
      grip.textContent = '⋮⋮';
      grip.title = t('wp.blockGrip');
      grip.draggable = true;
      handle.append(plus, grip);
      page.appendChild(handle);

      let index = -1;
      let hideTimer: ReturnType<typeof setTimeout> | undefined;

      const show = (b: { index: number; el: HTMLElement }) => {
        clearTimeout(hideTimer);
        index = b.index;
        const pr = page.getBoundingClientRect();
        const br = b.el.getBoundingClientRect();
        // beside the first line, on the block's inline-start side (the right in Arabic).
        // The block's own direction: the document container is LTR, blocks are dir="auto".
        const rtl = b.el.matches(':dir(rtl)') || getComputedStyle(b.el).direction === 'rtl';
        handle.hidden = false;
        const lineTop = Math.min(br.height, parseFloat(getComputedStyle(b.el).lineHeight) || 24) / 2;
        handle.style.top = `${br.top - pr.top + lineTop - handle.offsetHeight / 2}px`;
        handle.style.left = rtl ? `${br.right - pr.left + 6}px` : `${br.left - pr.left - handle.offsetWidth - 6}px`;
      };
      const hideSoon = () => {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => (handle.hidden = true), 300);
      };

      const onMove = (e: MouseEvent) => {
        if (handle.contains(e.target as Node)) return clearTimeout(hideTimer);
        const b = blockUnder(view, e.clientY);
        if (b) show(b);
        else hideSoon();
      };
      page.addEventListener('mousemove', onMove);
      page.addEventListener('mouseleave', hideSoon);

      plus.addEventListener('mousedown', (e) => e.preventDefault());
      plus.addEventListener('click', () => {
        if (index >= 0) hooks.addBelow(index);
      });
      grip.addEventListener('click', () => {
        if (index >= 0) hooks.openMenu(index, grip.getBoundingClientRect());
      });
      grip.addEventListener('dragstart', (e) => {
        const b = blockAt(view.state.doc, index);
        if (!b || !e.dataTransfer) return;
        const sel = NodeSelection.create(view.state.doc, b.pos);
        view.dispatch(view.state.tr.setSelection(sel));
        view.dragging = { slice: sel.content(), move: true };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', b.node.textContent);
        const dom = view.nodeDOM(b.pos);
        if (dom instanceof HTMLElement) e.dataTransfer.setDragImage(dom, dom.offsetWidth - 8, 8);
      });
      grip.addEventListener('dragend', () => {
        view.dragging = null;
        handle.hidden = true;
      });

      return {
        update(v, prev) {
          // the document changed under the handle: hide until the pointer moves again
          if (!prev.doc.eq(v.state.doc)) handle.hidden = true;
        },
        destroy() {
          clearTimeout(hideTimer);
          page.removeEventListener('mousemove', onMove);
          page.removeEventListener('mouseleave', hideSoon);
          handle.remove();
        },
      };
    },
  });
}
