/**
 * The family name stored inside a TTF/OTF (`name` table). Workspace fonts are
 * registered under this name, because Typst and fontspec find fonts by it.
 */

const sig = (b: DataView) => b.getUint32(0);
const TRUETYPE = 0x00010000;
const OTTO = 0x4f54544f;
const TRUE = 0x74727565;

function utf16be(b: DataView, at: number, len: number): string {
  let s = '';
  for (let i = 0; i + 1 < len; i += 2) s += String.fromCharCode(b.getUint16(at + i));
  return s;
}

function latin1(b: DataView, at: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(b.getUint8(at + i));
  return s;
}

/** Is this the start of a TrueType/OpenType font (the same check as Rust's validate_font_file)? */
export function isFontData(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const v = sig(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return v === TRUETYPE || v === OTTO || v === TRUE;
}

/**
 * Typographic family (name ID 16) or, failing that, the family (ID 1).
 * Windows-platform English names are preferred. Null when the font has none
 * or the data is not a font.
 */
export function readFontFamily(bytes: Uint8Array): string | null {
  if (!isFontData(bytes)) return null;
  const b = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const numTables = b.getUint16(4);
    let nameAt = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (latin1(b, rec, 4) === 'name') nameAt = b.getUint32(rec + 8);
    }
    if (nameAt < 0) return null;
    const count = b.getUint16(nameAt + 2);
    const strings = nameAt + b.getUint16(nameAt + 4);
    let best: { score: number; name: string } | null = null;
    for (let i = 0; i < count; i++) {
      const r = nameAt + 6 + i * 12;
      const platform = b.getUint16(r);
      const language = b.getUint16(r + 4);
      const nameId = b.getUint16(r + 6);
      if (nameId !== 1 && nameId !== 16) continue;
      const len = b.getUint16(r + 8);
      const at = strings + b.getUint16(r + 10);
      let name: string;
      if (platform === 3 || platform === 0) name = utf16be(b, at, len);
      else if (platform === 1) name = latin1(b, at, len);
      else continue;
      name = name.trim();
      if (!name) continue;
      const score = (nameId === 16 ? 4 : 0) + (platform === 3 ? 2 : 0) + (language === 0x409 || platform === 0 ? 1 : 0);
      if (!best || score > best.score) best = { score, name };
    }
    return best?.name ?? null;
  } catch {
    return null; // truncated or malformed table
  }
}
