import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BUILTIN_FONTS,
  applyWorkspaceFonts,
  firstFamily,
  fontByFamily,
  getFont,
  listFonts,
  parseCalligraphyFile,
  readFontFamily,
  isFontData,
  serializeCalligraphyFile,
  stretchFor,
  validateFont,
  workspaceFontId,
  type CalligraphyFont,
} from '$lib/calligraphy';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const staticPath = (url: string) => ROOT + 'static' + url;

const wsFont = (over: Partial<CalligraphyFont> = {}): CalligraphyFont => ({
  id: workspaceFontId('My Thuluth'),
  family: 'My Thuluth',
  labelAr: 'ثلث خاص',
  script: 'thuluth',
  file: 'MyThuluth.ttf',
  stretch: 'tatweel',
  licence: 'user',
  workspace: true,
  ...over,
});

afterEach(() => applyWorkspaceFonts([]));

describe('built-in calligraphy fonts', () => {
  it('are registered and valid', () => {
    for (const f of BUILTIN_FONTS) {
      expect(validateFont(f)).toEqual([]);
      expect(getFont(f.id)).toBe(f);
    }
  });

  it('ship their files with an OFL licence beside them', () => {
    for (const f of BUILTIN_FONTS.filter((f) => f.file.startsWith('/fonts/calligraphy/'))) {
      for (const file of [f.file, f.boldFile].filter(Boolean) as string[]) {
        expect(existsSync(staticPath(file)), file).toBe(true);
        const dir = file.slice(0, file.lastIndexOf('/'));
        expect(readFileSync(staticPath(dir + '/OFL.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE');
      }
    }
  });

  it('family names match the names inside the font files (Typst and fontspec look them up)', () => {
    for (const f of BUILTIN_FONTS.filter((f) => f.file.endsWith('.ttf'))) {
      expect(readFontFamily(new Uint8Array(readFileSync(staticPath(f.file))))).toBe(f.family);
    }
  });

  it('have an @font-face rule in app.css', () => {
    const css = readFileSync(ROOT + 'src/app.css', 'utf8');
    for (const f of BUILTIN_FONTS.filter((f) => f.file.startsWith('/fonts/calligraphy/'))) {
      expect(css).toContain(`font-family: '${f.family}'; src: url('${f.file}')`);
    }
  });

  it('Nastaliq and Kufi are never stretched with tatweel', () => {
    expect(stretchFor('"Noto Nastaliq Urdu", serif')).toBe('none');
    expect(stretchFor("'Reem Kufi'")).toBe('none');
    expect(stretchFor('Aref Ruqaa')).toBe('tatweel');
    expect(stretchFor('Some Unknown Font, serif')).toBe('tatweel');
  });
});

describe('validateFont', () => {
  it('rejects bad ids, families, files and features', () => {
    expect(validateFont(wsFont())).toEqual([]);
    expect(validateFont(wsFont({ id: 'Bad Id' }))).not.toEqual([]);
    expect(validateFont(wsFont({ family: 'x;}body{color:red' }))).not.toEqual([]);
    expect(validateFont(wsFont({ file: '../evil.ttf' }))).not.toEqual([]);
    expect(validateFont(wsFont({ file: 'sub/f.ttf' }))).not.toEqual([]);
    expect(validateFont(wsFont({ file: 'f.woff2' }))).not.toEqual([]);
    expect(validateFont(wsFont({ features: ['ss21'] }))).not.toEqual([]);
    expect(validateFont(wsFont({ features: ['ss01', 'jalt', 'cv12'] }))).toEqual([]);
    expect(validateFont(wsFont({ script: 'gothic' as never }))).not.toEqual([]);
    expect(validateFont(wsFont({ stretch: 'jalt' as never }))).not.toEqual([]);
    // a built-in must point under /fonts/
    expect(validateFont({ ...wsFont(), workspace: undefined, file: 'C:/x.ttf' })).not.toEqual([]);
  });
});

describe('calligraphy.json', () => {
  it('round-trips workspace fonts and skips bad entries', () => {
    const json = serializeCalligraphyFile([wsFont(), ...BUILTIN_FONTS]);
    const parsed = parseCalligraphyFile(json);
    expect(parsed.problems).toEqual([]);
    expect(parsed.fonts).toEqual([wsFont()]);
    expect(JSON.parse(json).fonts[0].workspace).toBeUndefined();

    const bad = parseCalligraphyFile(JSON.stringify({ version: 1, fonts: [wsFont({ file: '../x.ttf' }), wsFont({ id: 'naskh' })] }));
    expect(bad.fonts).toEqual([]);
    expect(bad.problems).toHaveLength(2);
  });

  it('missing or broken files are not fatal', () => {
    expect(parseCalligraphyFile(null)).toEqual({ fonts: [], problems: [] });
    expect(parseCalligraphyFile('{').problems).toHaveLength(1);
    expect(parseCalligraphyFile('{"fonts": 3}').problems).toHaveLength(1);
  });

  it('applyWorkspaceFonts replaces workspace fonts and keeps built-ins', () => {
    applyWorkspaceFonts([wsFont()]);
    expect(fontByFamily('my thuluth')?.script).toBe('thuluth');
    applyWorkspaceFonts([]);
    expect(fontByFamily('My Thuluth')).toBeUndefined();
    expect(listFonts().length).toBe(BUILTIN_FONTS.length);
  });

  it('workspace font ids are stable, ASCII and distinct', () => {
    expect(workspaceFontId('My Thuluth')).toBe(workspaceFontId('My Thuluth'));
    expect(workspaceFontId('خط ثلث')).toMatch(/^ws-[a-z0-9]+$/);
    expect(workspaceFontId('A')).not.toBe(workspaceFontId('B'));
  });
});

describe('font file helpers', () => {
  it('firstFamily strips quotes and fallbacks', () => {
    expect(firstFamily(`"Aref Ruqaa", var(--font-serif, serif)`)).toBe('Aref Ruqaa');
  });

  it('readFontFamily rejects non-fonts and truncated data', () => {
    expect(isFontData(new TextEncoder().encode('<svg></svg>'))).toBe(false);
    expect(readFontFamily(new Uint8Array([0, 1, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0]))).toBeNull();
    const real = new Uint8Array(readFileSync(staticPath('/fonts/calligraphy/rakkas/Rakkas-Regular.ttf')));
    expect(readFontFamily(real.subarray(0, 300))).toBeNull();
  });
});
