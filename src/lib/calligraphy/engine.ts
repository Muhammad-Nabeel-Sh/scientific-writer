/**
 * The app's calligraphy engine (CL4): loads HarfBuzz (WASM, ~450 KB) and the
 * fonts the first time a calligraphy block is drawn, then draws synchronously
 * — like KaTeX — so the Markdown renderer can call it. Until then a block
 * shows its text in its font (fallbackHtml) and `calligraphyVersion` bumps
 * when the engine or a font becomes ready, so views re-render.
 *
 * Built-in fonts are fetched from the app; workspace fonts are handed over
 * by calligraphy-workspace.ts (provideFontBytes), which already reads them.
 * Loading only starts where there is a document (never in the render worker).
 */
import { writable } from 'svelte/store';
import { getFont } from './fonts';
import { HbShaper } from './shaper';
import { compose, type Composition } from './compose';
import type { CalligraphySpec } from './spec';

export const calligraphyVersion = writable(0);
let version = 0;
const bump = () => calligraphyVersion.set(++version);

let shaper: HbShaper | null = null;
let engineLoading: Promise<HbShaper | null> | null = null;
const fontLoading = new Map<string, Promise<void>>();
const providedBytes = new Map<string, Uint8Array>();
/** Fonts that cannot be shaped (WOFF2 only, missing file): drawn as text. */
const unshapeable = new Set<string>();

const canLoad = () => typeof document !== 'undefined' && typeof fetch === 'function';

function loadEngine(): Promise<HbShaper | null> {
  engineLoading ??= import('harfbuzzjs')
    .then((hb) => {
      shaper = new HbShaper(hb);
      for (const [id, bytes] of providedBytes) shaper.addFont(id, bytes);
      return shaper;
    })
    .catch((e) => {
      console.warn('[calligraphy] HarfBuzz failed to load:', e);
      return null;
    });
  return engineLoading;
}

async function fetchFontBytes(id: string): Promise<Uint8Array | null> {
  if (providedBytes.has(id)) return providedBytes.get(id)!;
  const font = getFont(id);
  if (!font || font.workspace || !/\.(ttf|otf)$/i.test(font.file)) return null;
  const res = await fetch(font.file);
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer());
}

/** Start loading the engine and font `id`; resolves when it can be drawn (or never will). */
export function ensureFont(id: string): Promise<void> {
  if (!canLoad()) return Promise.resolve();
  if (shaper?.has(id) || unshapeable.has(id)) return Promise.resolve();
  let p = fontLoading.get(id);
  if (!p) {
    p = (async () => {
      const [s, bytes] = await Promise.all([loadEngine(), fetchFontBytes(id).catch(() => null)]);
      if (!s) return;
      if (!bytes) unshapeable.add(id);
      else {
        try {
          s.addFont(id, bytes);
        } catch (e) {
          console.warn(`[calligraphy] font ${id} could not be loaded:`, e);
          unshapeable.add(id);
        }
      }
      // views redraw: with the drawing, or knowing this font stays text
      bump();
    })().finally(() => fontLoading.delete(id));
    fontLoading.set(id, p);
  }
  return p;
}

/** A workspace font's bytes (from calligraphy-workspace.ts). Replaces an earlier copy. */
export function provideFontBytes(id: string, bytes: Uint8Array): void {
  providedBytes.set(id, bytes);
  unshapeable.delete(id);
  if (shaper) {
    shaper.addFont(id, bytes);
    bump();
  }
}

/** Draw now if the engine and font are ready; otherwise start loading and return null. */
export function composeNow(spec: CalligraphySpec): Composition | null {
  if (shaper?.has(spec.font)) return compose(spec, shaper);
  void ensureFont(spec.font);
  return null;
}

/** Is this font drawn as text for good (not loading, cannot be shaped)? */
export function isUnshapeable(id: string): boolean {
  return unshapeable.has(id) || !getFont(id);
}

/** The engine as loaded, for exports that need to wait for it. */
export async function composeWhenReady(spec: CalligraphySpec): Promise<Composition | null> {
  await ensureFont(spec.font);
  return shaper?.has(spec.font) ? compose(spec, shaper) : null;
}
