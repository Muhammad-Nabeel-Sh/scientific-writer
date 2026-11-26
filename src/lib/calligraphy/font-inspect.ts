/**
 * Read OpenType metadata with HarfBuzz when a workspace font is imported:
 * the GSUB feature tags styles may switch on, and the variation axes the
 * composition editor exposes (`wght` in particular). Pure: takes the loaded
 * harfbuzzjs module and the font bytes.
 */
import type * as HB from 'harfbuzzjs';
import { FEATURE_RE, type FontAxis, type FontCoverage } from './fonts';

export interface FontInspection {
  features: string[];
  axes: FontAxis[];
  unitsPerEm: number;
  coverage: FontCoverage;
}

/** Inspect a TTF/OTF buffer. Never throws for a readable font; unknown parts are omitted. */
export function inspectFont(hb: typeof HB, bytes: Uint8Array): FontInspection {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const face = new hb.Face(new hb.Blob(copy));
  const axes: FontAxis[] = Object.entries(face.getAxisInfos() ?? {}).map(([tag, info]) => ({
    tag,
    min: info.min,
    default: info.default,
    max: info.max,
  }));
  const features = face
    .getTableFeatureTags('GSUB')
    .filter((tag) => FEATURE_RE.test(tag));
  const unicodes = new Set(face.collectUnicodes());
  const has = (text: string) => [...text].every((ch) => unicodes.has(ch.codePointAt(0) ?? 0));
  const coverage: FontCoverage = {
    arabic: has('بسم الله الرحمن الرحيم'),
    quran: has('ۖۗۘۙۚ'),
    latin: has('Aa'),
  };
  return { features: [...new Set(features)].sort(), axes, unitsPerEm: face.upem, coverage };
}
