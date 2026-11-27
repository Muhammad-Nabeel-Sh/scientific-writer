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
import { getFont, resolveFontFile, shapeFontId } from './fonts';
import { HbShaper } from './shaper';
import { compose, type Composition } from './compose';
import { serializeCalligraphy, type CalligraphySpec } from './spec';

export const calligraphyVersion = writable(0);
/** A fatal engine error (WASM import/CSP/network) the user may retry. */
export const calligraphyError = writable<string | null>(null);
let version = 0;
let engineError: string | null = null;
const compositionCache = new Map<string, Composition | null>();
const COMPOSITION_CACHE_LIMIT = 200;
const rememberComposition = (key: string, composition: Composition | null): Composition | null => {
  if (compositionCache.size >= COMPOSITION_CACHE_LIMIT) compositionCache.clear();
  compositionCache.set(key, composition);
  return composition;
};
const bump = () => {
  version++;
  compositionCache.clear();
  calligraphyError.set(engineError);
  calligraphyVersion.set(version);
};
const cacheKey = (spec: CalligraphySpec) => `${version}\u0000${serializeCalligraphy(spec)}`;

let shaper: HbShaper | null = null;
let engineLoading: Promise<HbShaper | null> | null = null;
let engineGeneration = 0;
const fontLoading = new Map<string, Promise<void>>();
const providedBytes = new Map<string, Uint8Array>();
/** Fonts that cannot be shaped (missing/broken file): drawn as text. */
const unshapeable = new Set<string>();

const canLoad = () => typeof document !== 'undefined' && typeof fetch === 'function';

/**
 * Vite serves dependency modules with `Cache-Control: immutable`, so a changed
 * transform can otherwise keep replaying from the WebView cache. The literal
 * query forces a new module URL (and therefore the current wasm loader).
 */
function loadEngine(): Promise<HbShaper | null> {
  const generation = engineGeneration;
  engineLoading ??= import('harfbuzzjs?calligraphy=1')
    .then((hb) => {
      if (generation !== engineGeneration) return null;
      shaper = new HbShaper(hb);
      for (const [id, bytes] of providedBytes) {
        try {
          shaper.addFont(id, bytes);
        } catch (e) {
          console.warn(`[calligraphy] font ${id} could not be loaded:`, e);
          unshapeable.add(id);
        }
      }
      engineError = null;
      bump();
      return shaper;
    })
    .catch((e) => {
      console.warn('[calligraphy] HarfBuzz failed to load:', e);
      if (generation === engineGeneration) {
        engineError = e instanceof Error ? e.message : String(e);
        // allow a later retry (retryEngine clears the error)
        engineLoading = null;
        bump();
      }
      return null;
    });
  return engineLoading;
}

async function fetchFontBytes(id: string): Promise<Uint8Array | null> {
  if (providedBytes.has(id)) return providedBytes.get(id)!;
  const resolved = resolveFontFile(id);
  if (!resolved || resolved.font.workspace || !/\.(ttf|otf)$/i.test(resolved.file)) return null;
  const res = await fetch(resolved.file);
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer());
}

/** Start loading the engine and font `id`; resolves when it can be drawn (or never will). */
export function ensureFont(id: string): Promise<void> {
  if (!canLoad() || engineError) return Promise.resolve();
  if (shaper?.has(id) || unshapeable.has(id)) return Promise.resolve();
  let p = fontLoading.get(id);
  if (!p) {
    const generation = engineGeneration;
    p = (async () => {
      const [s, bytes] = await Promise.all([loadEngine(), fetchFontBytes(id).catch(() => null)]);
      if (!s || generation !== engineGeneration) return;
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
    })().finally(() => {
      if (fontLoading.get(id) === p) fontLoading.delete(id);
    });
    fontLoading.set(id, p);
  }
  return p;
}

/** A workspace font's bytes (from calligraphy-workspace.ts). Replaces an earlier copy. */
export function provideFontBytes(id: string, bytes: Uint8Array): void {
  providedBytes.set(id, bytes);
  unshapeable.delete(id);
  if (shaper) {
    try {
      shaper.addFont(id, bytes);
      engineError = null;
    } catch (e) {
      console.warn(`[calligraphy] font ${id} could not be loaded:`, e);
      unshapeable.add(id);
    }
    bump();
  }
}

/** Forget every loaded font and error (workspace switch, retry). */
export function resetCalligraphyEngine(): void {
  shaper?.clear();
  shaper = null;
  engineLoading = null;
  engineError = null;
  engineGeneration++;
  providedBytes.clear();
  unshapeable.clear();
  fontLoading.clear();
  bump();
}

/** Retry after a WASM/engine failure. */
export function retryEngine(): void {
  engineError = null;
  engineLoading = null;
  shaper = null;
  engineGeneration++;
  fontLoading.clear();
  bump();
}

/** Draw now if the engine and font are ready; otherwise start loading and return null. */
export function composeNow(spec: CalligraphySpec): Composition | null {
  const key = cacheKey(spec);
  if (compositionCache.has(key)) return compositionCache.get(key)!;
  const fontId = shapeFontId(spec);
  if (shaper?.has(fontId)) {
    const composition = compose(spec, shaper);
    rememberComposition(key, composition);
    return composition;
  }
  void ensureFont(fontId);
  return null;
}

/** Is this font drawn as text for good (not loading, cannot be shaped)? */
export function isUnshapeable(id: string): boolean {
  return unshapeable.has(id);
}

/** Is the spec's font absent from the registry? */
export function isMissingFont(id: string): boolean {
  return !getFont(id);
}

/** The engine as loaded, for exports that need to wait for it. */
export async function composeWhenReady(spec: CalligraphySpec): Promise<Composition | null> {
  const fontId = shapeFontId(spec);
  await ensureFont(fontId);
  const key = cacheKey(spec);
  if (compositionCache.has(key)) return compositionCache.get(key)!;
  const composition = shaper?.has(fontId) ? compose(spec, shaper) : null;
  rememberComposition(key, composition);
  return composition;
}
