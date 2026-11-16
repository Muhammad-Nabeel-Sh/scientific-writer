/**
 * Shared dialog behaviour: initial focus, a Tab focus trap, Escape to close and
 * optional Enter confirmation. Attach with `use:dialogA11y={{ … }}` to the
 * element that wraps the dialog (or to the dialog panel itself).
 *
 * Focus is not restored here: editor dialogs close through `EditorDialogs`,
 * which returns focus to CodeMirror; standalone dialogs restore their own
 * opener if needed.
 */
export interface DialogA11yOptions {
  /** Called for Escape. Omit when the dialog already has its own Escape handler. */
  onClose?: () => void;
  /** Called for Enter outside textareas/contenteditable/buttons. */
  onConfirm?: () => void;
  /** CSS selector to focus first (defaults to [autofocus], then the first field). */
  initialFocus?: string;
  trapFocus?: boolean;
  closeOnEscape?: boolean;
  confirmOnEnter?: boolean;
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('inert') && el.getAttribute('aria-hidden') !== 'true',
  );
}

function firstField(root: HTMLElement): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>('[autofocus]') ??
    root.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
    )
  );
}

export function dialogA11y(node: HTMLElement, options: DialogA11yOptions = {}) {
  let opts: DialogA11yOptions = {
    trapFocus: true,
    closeOnEscape: true,
    confirmOnEnter: options.onConfirm != null,
    ...options,
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && opts.closeOnEscape && opts.onClose) {
      event.preventDefault();
      event.stopPropagation();
      opts.onClose();
      return;
    }

    if (
      event.key === 'Enter' &&
      opts.confirmOnEnter &&
      !event.shiftKey &&
      !event.isComposing &&
      !event.defaultPrevented
    ) {
      const target = event.target as HTMLElement | null;
      if (target?.closest('textarea, [contenteditable="true"], .cm-editor')) return;
      if (target?.closest('button, a[href]')) return;
      event.preventDefault();
      opts.onConfirm?.();
      return;
    }

    if (event.key !== 'Tab' || !opts.trapFocus) return;
    const items = focusableElements(node);
    if (items.length === 0) {
      event.preventDefault();
      node.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && (active === first || !node.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !node.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  node.addEventListener('keydown', onKeydown);
  const frame = requestAnimationFrame(() => {
    // Keep the component's own initial focus (search boxes etc.) if it already ran.
    if (node.contains(document.activeElement)) return;
    const target = opts.initialFocus
      ? node.querySelector<HTMLElement>(opts.initialFocus)
      : firstField(node);
    (target ?? focusableElements(node)[0] ?? node).focus();
  });

  return {
    update(next: DialogA11yOptions) {
      opts = { ...opts, ...next };
    },
    destroy() {
      node.removeEventListener('keydown', onKeydown);
      cancelAnimationFrame(frame);
    },
  };
}
