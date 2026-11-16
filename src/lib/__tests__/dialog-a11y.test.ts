// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dialogA11y } from '$lib/dialog-a11y';

describe('dialogA11y', () => {
  let root: HTMLElement;
  let cleanup: { destroy(): void } | null = null;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    root = document.createElement('div');
    root.innerHTML = `
      <input id="first" />
      <textarea id="body"></textarea>
      <button id="last">OK</button>
    `;
    document.body.innerHTML = '';
    document.body.appendChild(root);
  });

  afterEach(() => {
    cleanup?.destroy();
    cleanup = null;
    vi.unstubAllGlobals();
  });

  it('focuses the first field after attaching', async () => {
    cleanup = dialogA11y(root, {});
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement).toBe(root.querySelector('#first'));
  });

  it('keeps focus inside on Tab and Shift+Tab', () => {
    cleanup = dialogA11y(root, {});
    const first = root.querySelector<HTMLElement>('#first')!;
    const last = root.querySelector<HTMLElement>('#last')!;

    last.focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(first);

    first.focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(document.activeElement).toBe(last);
  });

  it('closes on Escape and confirms on Enter outside text areas', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    cleanup = dialogA11y(root, { onClose, onConfirm });

    root.querySelector<HTMLElement>('#first')!.focus();
    root.querySelector<HTMLElement>('#first')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);

    root.querySelector<HTMLElement>('#body')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);

    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can leave component-owned Escape handling alone', () => {
    const onClose = vi.fn();
    cleanup = dialogA11y(root, { onClose, closeOnEscape: false });
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
