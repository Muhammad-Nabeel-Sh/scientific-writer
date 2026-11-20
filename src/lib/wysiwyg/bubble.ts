/**
 * The selection toolbar (UE3): selecting text shows a small bar above it —
 * bold, italic, strike, character style, link, “make a formula”, comment.
 * It never takes the focus (except the link field), so the selection stays.
 */
import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '$lib/i18n';
import { openMenu, type PopupItem } from './popup-list';
import { wpSchema as S } from './schema';

export interface BubbleHooks {
  toggleMark(name: 'strong' | 'em' | 'strike'): void;
  /** Named character styles of the layout. */
  characterStyles(): { name: string; label: string }[];
  toggleCharStyle(name: string): void;
  /** Set (or with '' remove) a link on the selection. */
  setLink(href: string): void;
  /** Turn the selected text into an inline formula. */
  toFormula(): void;
  clearFormatting(): void;
  /** Western ↔ Arabic-Indic digits in the selection (UE12). */
  convertDigits(): void;
  comment?(): void;
}

function button(label: string, title: string, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `wp-bubble-btn ${cls}`.trim();
  b.innerHTML = label; // static glyph markup only, never user text
  b.title = title;
  return b;
}

export function bubblePlugin(hooks: BubbleHooks): Plugin {
  return new Plugin({
    view(view) {
      const bar = document.createElement('div');
      bar.className = 'wp-bubble';
      bar.dir = 'rtl';
      bar.hidden = true;
      bar.setAttribute('role', 'toolbar');

      const bold = button('<b>ع</b>', t('wp.bold'));
      const italic = button('<i>م</i>', t('wp.italic'));
      const strike = button('<s>ش</s>', t('wp.strike'));
      const style = button('Aa ▾', t('wp.charStyle'));
      const link = button('🔗', t('wp.link'));
      const formula = button('∑', t('wp.toFormula'));
      const comment = button('💬', t('wp.comment'));
      const clear = button('⌫', t('wp.clear'));
      const digits = button('١٢٣', t('wp.convertDigits'));
      const linkInput = document.createElement('input');
      linkInput.className = 'wp-bubble-link';
      linkInput.dir = 'ltr';
      linkInput.placeholder = 'https://';
      linkInput.hidden = true;
       bar.append(bold, italic, strike, style, link, formula, digits, clear, ...(hooks.comment ? [comment] : []), linkInput);
      document.body.appendChild(bar);

      let mouseDown = false;
      let editingLink = false;
      let menu: { close(): void } | null = null;

      // buttons keep the editor's focus and selection
      bar.addEventListener('mousedown', (e) => {
        if (e.target !== linkInput) e.preventDefault();
      });
      bold.addEventListener('click', () => hooks.toggleMark('strong'));
      italic.addEventListener('click', () => hooks.toggleMark('em'));
      strike.addEventListener('click', () => hooks.toggleMark('strike'));
      formula.addEventListener('click', () => hooks.toFormula());
      clear.addEventListener('click', () => hooks.clearFormatting());
      digits.addEventListener('click', () => hooks.convertDigits());
      comment.addEventListener('click', () => hooks.comment?.());
      style.addEventListener('click', () => {
        const items: PopupItem[] = hooks.characterStyles().map((s) => ({
          id: s.name,
          label: s.label,
          checked: activeCharStyle(view) === s.name,
          run: () => hooks.toggleCharStyle(s.name),
        }));
        menu = openMenu(items, style.getBoundingClientRect(), () => (menu = null));
      });
      link.addEventListener('click', () => {
        editingLink = true;
        linkInput.hidden = false;
        linkInput.value = activeLink(view) ?? '';
        linkInput.focus();
        linkInput.select();
      });
      linkInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          hooks.setLink(linkInput.value.trim());
          endLink();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          endLink();
        }
        e.stopPropagation();
      });
      linkInput.addEventListener('blur', () => setTimeout(endLink, 0));
      function endLink() {
        if (!editingLink) return;
        editingLink = false;
        linkInput.hidden = true;
        view.focus();
        update();
      }

      const onDown = () => {
        mouseDown = true;
        bar.hidden = true;
      };
      const onUp = () => {
        mouseDown = false;
        setTimeout(update, 0);
      };
      view.dom.addEventListener('mousedown', onDown);
      document.addEventListener('mouseup', onUp);
      const onBlur = () =>
        setTimeout(() => {
          if (!editingLink && !menu && !view.hasFocus()) bar.hidden = true;
        }, 0);
      view.dom.addEventListener('blur', onBlur);

      function update() {
        const sel = view.state.selection;
        const show =
          editingLink ||
          (!mouseDown &&
            view.hasFocus() &&
            sel instanceof TextSelection &&
            !sel.empty &&
            !sel.$from.parent.type.spec.code &&
            view.state.doc.textBetween(sel.from, sel.to).trim() !== '');
        if (!show) {
          bar.hidden = true;
          return;
        }
        bold.classList.toggle('on', view.state.doc.rangeHasMark(sel.from, sel.to, S.marks.strong));
        italic.classList.toggle('on', view.state.doc.rangeHasMark(sel.from, sel.to, S.marks.em));
        strike.classList.toggle('on', view.state.doc.rangeHasMark(sel.from, sel.to, S.marks.strike));
        link.classList.toggle('on', !!activeLink(view));
        style.hidden = hooks.characterStyles().length === 0;
        bar.hidden = false;
        // centred above the selection (below it at the top of the window)
        const a = view.coordsAtPos(sel.from);
        const b = view.coordsAtPos(sel.to);
        const top = Math.min(a.top, b.top);
        const mid = (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2;
        const w = bar.offsetWidth;
        const h = bar.offsetHeight;
        bar.style.left = `${Math.min(Math.max(8, mid - w / 2), window.innerWidth - w - 8)}px`;
        bar.style.top = `${top - h - 8 < 8 ? Math.max(a.bottom, b.bottom) + 8 : top - h - 8}px`;
      }

      return {
        update,
        destroy() {
          menu?.close();
          view.dom.removeEventListener('mousedown', onDown);
          view.dom.removeEventListener('blur', onBlur);
          document.removeEventListener('mouseup', onUp);
          bar.remove();
        },
      };
    },
  });
}

function activeLink(view: EditorView): string | null {
  const { from, to } = view.state.selection;
  let href: string | null = null;
  view.state.doc.nodesBetween(from, to, (n) => {
    const m = S.marks.link.isInSet(n.marks);
    if (m) href = m.attrs.href;
  });
  return href;
}

function activeCharStyle(view: EditorView): string | null {
  const { from, to } = view.state.selection;
  let name: string | null = null;
  view.state.doc.nodesBetween(from, to, (n) => {
    const m = S.marks.char_style.isInSet(n.marks);
    if (m) name = m.attrs.name;
  });
  return name;
}
