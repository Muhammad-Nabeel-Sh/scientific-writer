/**
 * View settings for the whole app (U5): the document zoom and the light /
 * dark theme. Both are kept per user (localStorage) and applied as CSS
 * variables / an attribute on <html>, so components only read CSS.
 *
 * The page itself stays white in both themes; the theme is the app's chrome.
 */
import { writable, get } from 'svelte/store';

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: lasts for this session */
  }
}

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

/** The document's zoom (1 = 100 %), in Write, Review and Publish. */
export const docZoom = writable(clampZoom(Number(stored('sw_zoom')) || 1));
docZoom.subscribe((z) => {
  store('sw_zoom', String(z));
  if (typeof document !== 'undefined') document.documentElement.style.setProperty('--doc-zoom', String(z));
});

export function zoomBy(delta: number): void {
  docZoom.set(clampZoom(get(docZoom) + delta));
}
export function zoomReset(): void {
  docZoom.set(1);
}
export function setZoom(z: number): void {
  docZoom.set(clampZoom(z));
}

export type Theme = 'dark' | 'light' | 'system';

/**
 * 'system' follows the operating system. The default stays dark (the look
 * existing users know); light is chosen from the View tab or the title bar.
 */
export const theme = writable<Theme>(((): Theme => {
  const v = stored('sw_theme');
  return v === 'light' || v === 'system' ? v : 'dark';
})());

function effective(t: Theme): 'dark' | 'light' {
  if (t !== 'system') return t;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

theme.subscribe((t) => {
  store('sw_theme', t);
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = effective(t);
});
if (typeof matchMedia !== 'undefined') {
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (get(theme) === 'system') document.documentElement.dataset.theme = effective('system');
  });
}

/** Dark ⇄ light (from 'system', to the opposite of what is shown). */
export function toggleTheme(): void {
  theme.set(effective(get(theme)) === 'dark' ? 'light' : 'dark');
}

export const effectiveTheme = (t: Theme) => effective(t);
