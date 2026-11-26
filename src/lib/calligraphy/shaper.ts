/**
 * Text → glyph outlines with HarfBuzz (CL4, docs/cl0-calligraphy-spike.md).
 * Pure: takes the loaded harfbuzzjs module and font bytes, so the same code
 * runs in the app (engine.ts) and in Node tests.
 */
import type * as HB from 'harfbuzzjs';
import type { FontAxis } from './fonts';

/** One shaped glyph of a word, at its position inside that word (font units, y up). */
export interface GlyphPart {
  /** Glyph outline at its own origin. */
  path: string;
  /** Origin of the glyph inside the word (pen position + shaping offsets). */
  x: number;
  y: number;
  /** Advance the glyph added to the pen (font units). */
  advance: number;
  /** Outline bounds at its own origin (for rotating/scaling a letter about its centre). */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface ShapedWord {
  /** Outline in font units, y up, origin at the word's left baseline: one SVG path. */
  path: string;
  /** Advance width in font units. */
  advance: number;
  /** Per-glyph outlines, in the order HarfBuzz returns them (visual order). */
  parts: GlyphPart[];
}

/** Axis-aligned bounds of an absolute path (control points included). */
export function pathBounds(d: string): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      if (n[i] < minX) minX = n[i];
      if (n[i] > maxX) maxX = n[i];
      if (n[i + 1] < minY) minY = n[i + 1];
      if (n[i + 1] > maxY) maxY = n[i + 1];
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

export interface FontMetrics {
  upem: number;
  /** Space advance, font units. */
  space: number;
  /** Typical ink height above / below the baseline (font units, descender negative). */
  ascender: number;
  descender: number;
}

export interface ShapeOptions {
  /** Word direction; when omitted HarfBuzz guesses from the first strong character. */
  direction?: 'rtl' | 'ltr';
  /** BCP-47 language tag (selects `locl` forms in Urdu/Persian fonts). */
  lang?: string;
  /** `wght` axis position for variable fonts; static bold is loaded as a separate font id. */
  weight?: number;
  /** Other variation axes by tag (the shaper ignores tags the font does not expose). */
  variations?: Record<string, number>;
}

export interface Shaper {
  metrics(fontId: string): FontMetrics | null;
  /** Variation axes the loaded font exposes (workspace-font discovery and the UI). */
  axes(fontId: string): FontAxis[];
  /** Null when the font is not loaded (or cannot be shaped). */
  shapeWord(fontId: string, word: string, features: string[], options?: ShapeOptions): ShapedWord | null;
}

type HbModule = typeof HB;

interface LoadedFont {
  font: HB.Font;
  metrics: FontMetrics;
  axes: FontAxis[];
}

/** Translate every coordinate pair of an absolute path (M/L/Q/C/Z, as glyphToPath writes it). */
export function offsetPath(d: string, dx: number, dy = 0): string {
  if (!dx && !dy) return d;
  return d.replace(/([MLQCZ])([^MLQCZ]*)/g, (_m, cmd: string, args: string) => {
    const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
    const out: number[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) out.push(+(n[i] + dx).toFixed(2), +(n[i + 1] + dy).toFixed(2));
    return cmd + out.join(' ');
  });
}

export class HbShaper implements Shaper {
  private fonts = new Map<string, LoadedFont>();
  private cache = new Map<string, ShapedWord>();

  constructor(private hb: HbModule) {}

  has(fontId: string): boolean {
    return this.fonts.has(fontId);
  }

  /** Forget one font (workspace switch, failed reload). */
  removeFont(fontId: string): void {
    this.fonts.delete(fontId);
    for (const k of [...this.cache.keys()]) if (k.startsWith(fontId + '\u0000')) this.cache.delete(k);
  }

  /** Forget every loaded font and shaped word. */
  clear(): void {
    this.fonts.clear();
    this.cache.clear();
  }

  /** Load a TTF/OTF under `fontId` (replacing an earlier one). */
  addFont(fontId: string, bytes: Uint8Array): void {
    const { hb } = this;
    const face = new hb.Face(new hb.Blob(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
    const font = new hb.Font(face);
    const upem = face.upem;
    const sample = this.measure(font, 'ـكلم');
    const space = this.measure(font, ' ').advance || upem / 4;
    const ext = font.hExtents();
    this.fonts.set(fontId, {
      font,
      metrics: {
        upem,
        space,
        ascender: ext?.ascender || sample.top || upem * 0.8,
        descender: ext?.descender || sample.bottom || -upem * 0.3,
      },
      axes: Object.entries(face.getAxisInfos() ?? {}).map(([tag, info]) => ({
        tag,
        min: info.min,
        default: info.default,
        max: info.max,
      })),
    });
    for (const k of [...this.cache.keys()]) if (k.startsWith(fontId + '\u0000')) this.cache.delete(k);
  }

  metrics(fontId: string): FontMetrics | null {
    return this.fonts.get(fontId)?.metrics ?? null;
  }

  axes(fontId: string): FontAxis[] {
    return this.fonts.get(fontId)?.axes ?? [];
  }

  shapeWord(fontId: string, word: string, features: string[], options: ShapeOptions = {}): ShapedWord | null {
    const loaded = this.fonts.get(fontId);
    if (!loaded) return null;
    const key = `${fontId}\u0000${options.direction ?? ''}\u0000${options.lang ?? ''}\u0000${options.weight ?? ''}\u0000${JSON.stringify(options.variations ?? {})}\u0000${features.join(',')}\u0000${word}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { hb } = this;
    const buf = new hb.Buffer();
    buf.addText(word);
    buf.guessSegmentProperties();
    if (options.direction) buf.setDirection(options.direction === 'rtl' ? hb.Direction.RTL : hb.Direction.LTR);
    if (options.lang) buf.setLanguage(options.lang);
    const weightAxis = loaded.axes.find((a) => a.tag === 'wght');
    if (loaded.axes.length) {
      // always set every axis: a later call must not inherit the last values
      const wanted = loaded.axes.map(
        (axis) => new hb.Variation(axis.tag, axis.tag === 'wght' ? (options.weight ?? weightAxis?.default ?? axis.default) : (options.variations?.[axis.tag] ?? axis.default)),
      );
      loaded.font.setVariations(wanted);
    }
    const feats = features.map((f) => new hb.Feature(f, 1));
    hb.shape(loaded.font, buf, feats);
    const glyphs = buf.getGlyphInfosAndPositions();
    let x = 0;
    const parts: string[] = [];
    const glyphParts: GlyphPart[] = [];
    for (const g of glyphs) {
      const raw = loaded.font.glyphToPath(g.codepoint);
      const gx = x + (g.xOffset ?? 0);
      const gy = g.yOffset ?? 0;
      if (raw) {
        parts.push(offsetPath(raw, gx, gy));
        glyphParts.push({ path: raw, x: gx, y: gy, advance: g.xAdvance ?? 0, bounds: pathBounds(raw) });
      }
      x += g.xAdvance ?? 0;
    }
    const out = { path: parts.join(''), advance: x, parts: glyphParts };
    if (this.cache.size > 2000) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  private measure(font: HB.Font, text: string): { advance: number; top: number; bottom: number } {
    const { hb } = this;
    const buf = new hb.Buffer();
    buf.addText(text);
    buf.guessSegmentProperties();
    hb.shape(font, buf);
    let advance = 0;
    let top = 0;
    let bottom = 0;
    for (const g of buf.getGlyphInfosAndPositions()) {
      advance += g.xAdvance ?? 0;
      const e = font.glyphExtents(g.codepoint);
      if (e) {
        top = Math.max(top, e.yBearing);
        bottom = Math.min(bottom, e.yBearing + e.height);
      }
    }
    return { advance, top, bottom };
  }
}
