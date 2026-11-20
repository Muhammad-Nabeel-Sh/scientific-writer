/**
 * A small popover that edits one inline item in place (SP1 / UE4): a formula's
 * TeX with a live preview and `\` symbol completion, or a footnote's text.
 * Enter (or a click elsewhere) keeps the change, Esc cancels. Plain DOM, so
 * ProseMirror node views and plugins can open it without Svelte.
 */
import { mathCompletions, type MathCompletion } from '$lib/editor/math-completions';
import { renderMath } from '$lib/math';
import { sanitizeHtml } from '$lib/sanitize';
import { t } from '$lib/i18n';

export interface AtomEditorSpec {
  kind: 'math' | 'footnote' | 'citation' | 'block';
  value: string;
  /** Formulas: a display equation (rendered as a block, with a label field). */
  display?: boolean;
  /** Display equations: the label (`{#eq:label}`) for cross-references. */
  label?: string;
  /** Non-math kinds: HTML preview of the value (sanitised here), e.g. a formatted citation. */
  preview?(value: string): string;
  /** Formulas only: right-to-left math. */
  rtl?: boolean;
  /** Where to show the popover (the item's rectangle on screen). */
  anchor: DOMRect;
  commit(value: string, rtl: boolean, label?: string): void;
  cancel(): void;
}

let current: { close(keep: boolean): void } | null = null;

/** Close the open popover, keeping its value (true) or not. */
export function closeAtomEditor(keep = true): void {
  current?.close(keep);
}

export function openAtomEditor(spec: AtomEditorSpec): void {
  closeAtomEditor(true);
  const math = spec.kind === 'math';
  const box = document.createElement('div');
  box.className = `wp-popover wp-popover-${spec.kind}`;
  box.dir = 'rtl';

  const input = document.createElement('textarea');
  input.className = 'wp-popover-input';
  input.value = spec.value;
  const citation = spec.kind === 'citation';
  // a block's Markdown source (UE5): several lines; Enter is a new line, Ctrl+Enter keeps it
  const block = spec.kind === 'block';
  input.rows = block ? Math.min(14, Math.max(4, spec.value.split('\n').length + 1)) : spec.display ? 3 : math || citation ? 1 : 3;
  input.dir = math ? 'ltr' : 'auto';
  input.spellcheck = !math && !citation && !block;
  input.placeholder = t(math ? 'wp.mathPlaceholder' : citation ? 'wp.citationPlaceholder' : block ? 'wp.blockPlaceholder' : 'wp.footnotePlaceholder');
  if (block) box.classList.add('wp-popover-wide');
  box.appendChild(input);

  let rtl = !!spec.rtl;
  const labelInput = document.createElement('input');
  const preview = document.createElement('div');
  const list = document.createElement('ul');
  let items: MathCompletion[] = [];
  let active = 0;

  if (spec.preview) {
    preview.className = 'wp-popover-preview wp-popover-preview-text';
    box.appendChild(preview);
  }
  if (math) {
    preview.className = 'wp-popover-preview';
    box.appendChild(preview);
    const row = document.createElement('label');
    row.className = 'wp-popover-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = rtl;
    cb.addEventListener('change', () => {
      rtl = cb.checked;
      draw();
      input.focus();
    });
    row.append(cb, document.createTextNode(' ' + t('wp.mathRtl')));
    box.appendChild(row);
    if (spec.label !== undefined) {
      const lr = document.createElement('label');
      lr.className = 'wp-popover-row';
      labelInput.className = 'wp-popover-label';
      labelInput.dir = 'ltr';
      labelInput.value = spec.label;
      labelInput.placeholder = 'eq:…';
      labelInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          close(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          close(false);
        }
        e.stopPropagation();
      });
      lr.append(document.createTextNode(t('wp.equationLabel') + ' '), labelInput);
      box.appendChild(lr);
    }
    list.className = 'wp-popover-completions';
    list.hidden = true;
    box.appendChild(list);
  }
  const hint = document.createElement('div');
  hint.className = 'wp-popover-hint';
  hint.textContent = t(math ? 'wp.mathHint' : citation ? 'wp.citationHint' : block ? 'wp.blockHint' : 'wp.footnoteHint');
  box.appendChild(hint);

  function draw() {
    if (spec.preview && !math) {
      preview.innerHTML = sanitizeHtml(spec.preview(input.value.trim()));
      return;
    }
    if (!math) return;
    const tex = input.value.trim();
    preview.innerHTML = tex ? sanitizeHtml(renderMath(tex, { display: !!spec.display, dir: rtl ? 'rtl' : undefined })) : '';
    // `\prefix` right before the caret → symbol completions
    const before = input.value.slice(0, input.selectionStart ?? input.value.length);
    const m = /\\([\p{L}\p{N}]*)$/u.exec(before);
    items = m ? mathCompletions(m[1], 8) : [];
    active = 0;
    drawList();
  }

  function drawList() {
    list.hidden = items.length === 0;
    list.replaceChildren(
      ...items.map((c, i) => {
        const li = document.createElement('li');
        li.className = i === active ? 'active' : '';
        const glyph = document.createElement('span');
        glyph.className = 'glyph';
        glyph.innerHTML = sanitizeHtml(renderMath(c.preview, { display: false }));
        const name = document.createElement('code');
        name.textContent = '\\' + c.name;
        const detail = document.createElement('span');
        detail.className = 'detail';
        detail.textContent = c.detail;
        li.append(glyph, name, detail);
        li.addEventListener('mousedown', (e) => {
          e.preventDefault();
          accept(c);
        });
        return li;
      }),
    );
  }

  function accept(c: MathCompletion) {
    const caret = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, caret).replace(/\\[\p{L}\p{N}]*$/u, '');
    input.value = before + '\\' + c.insert + input.value.slice(caret);
    const at = before.length + 1 + c.caret;
    input.setSelectionRange(at, at);
    draw();
    items = [];
    drawList();
  }

  let closed = false;
  function close(keep: boolean) {
    if (closed) return;
    closed = true;
    current = null;
    document.removeEventListener('mousedown', outside, true);
    box.remove();
    if (keep) spec.commit(block ? input.value.replace(/\s+$/, '') : input.value.trim(), rtl, labelInput.value.trim());
    else spec.cancel();
  }
  const outside = (e: MouseEvent) => {
    if (!box.contains(e.target as Node)) close(true);
  };

  input.addEventListener('input', draw);
  input.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') draw();
  });
  input.addEventListener('keydown', (e) => {
    if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      drawList();
      return;
    }
    if (items.length && (e.key === 'Enter' || e.key === 'Tab')) {
      e.preventDefault();
      accept(items[active]);
      return;
    }
    if (e.key === 'Enter' && (block || spec.display) && !(e.ctrlKey || e.metaKey)) {
      e.stopPropagation(); // a new line in the source
      return;
    }
    if (e.key === 'Enter' && (!e.shiftKey || citation)) {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(false);
    }
    e.stopPropagation(); // the editor and the app's shortcuts stay out of it
  });

  document.body.appendChild(box);
  // below the item, kept on screen
  const w = box.offsetWidth;
  const left = Math.min(Math.max(8, spec.anchor.right - w), window.innerWidth - w - 8);
  const below = spec.anchor.bottom + 6;
  box.style.left = `${left}px`;
  box.style.top = `${below + box.offsetHeight > window.innerHeight ? Math.max(8, spec.anchor.top - box.offsetHeight - 6) : below}px`;
  document.addEventListener('mousedown', outside, true);
  current = { close };
  draw();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
