/**
 * Text → glyph outlines with HarfBuzz (CL4, docs/cl0-calligraphy-spike.md).
 * Pure: takes the loaded harfbuzzjs module and font bytes, so the same code
 * runs in the app (engine.ts) and in Node tests.
 */
import type * as HB from 'harfbuzzjs';

export interface ShapedWord {
  /** Outline in font units, y up, origin at the word's left baseline: one SVG path. */
  path: string;
  /** Advance width in font units. */
  advance: number;
}

export interface FontMetrics {
  upem: number;
  /** Space advance, font units. */
  space: number;
  /** Typical ink height above / below the baseline (font units, descender negative). */
  ascender: number;
  descender: number;
}

export interface Shaper {
  metrics(fontId: string): FontMetrics | null;
  /** Null when the font is not loaded (or cannot be shaped). */
  shapeWord(fontId: string, word: string, features: string[]): ShapedWord | null;
}

type HbModule = typeof HB;

interface LoadedFont {
  font: HB.Font;
  metrics: FontMetrics;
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
    });
    for (const k of [...this.cache.keys()]) if (k.startsWith(fontId + '\u0000')) this.cache.delete(k);
  }

  metrics(fontId: string): FontMetrics | null {
    return this.fonts.get(fontId)?.metrics ?? null;
  }

  shapeWord(fontId: string, word: string, features: string[]): ShapedWord | null {
    const loaded = this.fonts.get(fontId);
    if (!loaded) return null;
    const key = `${fontId}\u0000${features.join(',')}\u0000${word}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { hb } = this;
    const buf = new hb.Buffer();
    buf.addText(word);
    buf.guessSegmentProperties();
    const feats = features.map((f) => new hb.Feature(f, 1));
    hb.shape(loaded.font, buf, feats);
    const glyphs = buf.getGlyphInfosAndPositions();
    let x = 0;
    const parts: string[] = [];
    for (const g of glyphs) {
      const d = loaded.font.glyphToPath(g.codepoint);
      if (d) parts.push(offsetPath(d, x + (g.xOffset ?? 0), g.yOffset ?? 0));
      x += g.xAdvance ?? 0;
    }
    const out = { path: parts.join(''), advance: x };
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
