// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { DEFAULT_STYLES, styleToCssDeclarations, styleToTypst, stylesToLatex, validateStyle, type TextStyle } from '$lib/layout';
import { fontByFamily } from '$lib/calligraphy';
import { canStretch } from '$lib/kashida';

const ruqaa: TextStyle = { name: 'رقعة-مزخرفة', kind: 'character', font: 'Aref Ruqaa', fontFeatures: ['ss01', 'jalt'] };

describe('calligraphic named styles (CL2)', () => {
  it('the built-in calligraphic styles are valid and use registered fonts', () => {
    const calligraphic = DEFAULT_STYLES.filter((s) => s.font);
    expect(calligraphic.map((s) => s.name)).toEqual(
      expect.arrayContaining(['عنوان-رقعة', 'عنوان-كوفي', 'عنوان-نستعليق', 'عنوان-زخرفي', 'رقعة', 'كوفي', 'نستعليق']),
    );
    for (const s of calligraphic) {
      expect(validateStyle(s), s.name).toEqual([]);
      expect(fontByFamily(s.font!), s.font).toBeDefined();
    }
  });

  it('fontFeatures is allow-listed', () => {
    expect(validateStyle(ruqaa)).toEqual([]);
    for (const bad of [['kern'], ['ss21'], ['ss01; color: red'], ['"ss01" 1'], 'ss01'] as unknown[]) {
      expect(validateStyle({ ...ruqaa, fontFeatures: bad }), String(bad)).not.toEqual([]);
    }
  });

  it('features reach CSS, Typst and LaTeX', () => {
    expect(styleToCssDeclarations(ruqaa)).toContain(`font-feature-settings: "ss01" 1, "jalt" 1`);
    expect(styleToTypst(ruqaa)).toContain(`features: ("ss01", "jalt",)`);
    const { definitions } = stylesToLatex([ruqaa]);
    expect(definitions).toContain(String.raw`\fontspec[RawFeature=+ss01,RawFeature=+jalt]{Aref Ruqaa}`);
    const noFont = stylesToLatex([{ name: 'بديل', kind: 'character', fontFeatures: ['salt'] }]).definitions;
    expect(noFont).toContain(String.raw`\addfontfeatures{RawFeature=+salt}`);
  });

  it('styles without features are unchanged', () => {
    const plain: TextStyle = { name: 'علم', kind: 'character', bold: true };
    expect(styleToCssDeclarations(plain)).not.toContain('font-feature-settings');
    expect(styleToTypst(plain)).not.toContain('features');
  });
});

describe('kashida respects the font (CL2)', () => {
  const textIn = (font: string) => {
    const span = document.createElement('span');
    span.style.fontFamily = font;
    span.textContent = 'بسم الله';
    document.body.append(span);
    return span.firstChild as Text;
  };

  it('never stretches Nastaliq or Kufi text', () => {
    expect(canStretch(textIn('"Noto Nastaliq Urdu", serif'))).toBe(false);
    expect(canStretch(textIn("'Reem Kufi'"))).toBe(false);
  });

  it('stretches Naskh, Ruq\'ah and unknown fonts', () => {
    expect(canStretch(textIn('Amiri, serif'))).toBe(true);
    expect(canStretch(textIn('"Aref Ruqaa"'))).toBe(true);
    expect(canStretch(textIn('Times'))).toBe(true);
  });
});
