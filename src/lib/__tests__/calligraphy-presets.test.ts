import { describe, it, expect } from 'vitest';
import {
  BUILTIN_PRESETS,
  applyPreset,
  parsePreset,
  parsePresetsFile,
  presetFromSpec,
  serializePresetsFile,
  type CalligraphyPreset,
} from '$lib/calligraphy/presets';
import { DEFAULT_SPEC, LAYOUTS, parseCalligraphy, serializeCalligraphy } from '$lib/calligraphy/spec';

const spec = (over = {}) => ({ ...DEFAULT_SPEC, features: [], adjust: [], letters: [], text: 'نص', ...over });

describe('calligraphy presets (CL9)', () => {
  it('ships built-ins that all serialize and parse cleanly with unique ids', () => {
    expect(BUILTIN_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(BUILTIN_PRESETS.map((p) => p.id)).size).toBe(BUILTIN_PRESETS.length);
    for (const p of BUILTIN_PRESETS) {
      expect(p.builtin, p.id).toBe(true);
      const { problems } = parseCalligraphy(serializeCalligraphy(p.spec));
      expect(problems, p.id).toEqual([]);
      expect(LAYOUTS).toContain(p.spec.layout);
    }
  });

  it('applies all / look / layout without losing what the other mode owns', () => {
    const current = spec({ text: 'النص الحالي', layout: 'stack', font: 'kufi', color: 'blue', frame: 'rule', path: '', angle: 0 });
    const preset = BUILTIN_PRESETS.find((p) => p.id === 'builtin-basmala-gold')!;
    const all = applyPreset(current, preset, 'all');
    expect(all).toEqual(preset.spec);
    const look = applyPreset(current, preset, 'look');
    expect(look.text).toBe('النص الحالي');
    expect(look.layout).toBe('stack');
    expect(look.font).toBe(preset.spec.font);
    expect(look.color).toBe(preset.spec.color);
    expect(look.background).toBe(preset.spec.background);
    const layout = applyPreset(current, preset, 'layout');
    expect(layout.text).toBe('النص الحالي');
    expect(layout.layout).toBe(preset.spec.layout);
    expect(layout.font).toBe('kufi');
    expect(layout.color).toBe('blue');
  });

  it('normalizes and round-trips user presets', () => {
    const user = presetFromSpec('  لوحتي  ', spec({ font: 'naskh', layout: 'circle', letters: [{ word: 0, letter: 0, dx: 1, dy: 0, scale: 1, rotate: 5 }], marks: [{ word: 0, letter: 1, dx: 0, dy: -0.3, scale: 1.2, rotate: 0 }], ornaments: [{ id: 'seal-round', x: 2, y: 2, scale: 0.5, rotate: 0, color: 'gold', opacity: 1, layer: 'front' }] }), 'preset-test');
    const json = serializePresetsFile([...BUILTIN_PRESETS, user]);
    const parsed = parsePresetsFile(json);
    expect(parsed.problems).toEqual([]);
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.presets[0].nameAr).toBe('لوحتي');
    expect(parsed.presets[0].spec).toEqual(user.spec);
  });

  it('rejects malformed presets and malformed files instead of throwing', () => {
    expect(parsePresetsFile('{ broken')).toEqual({ presets: [], problems: ['تعذّرت قراءة ملف اللوحات الجاهزة'] });
    expect(parsePresetsFile('{"presets": "no"}').presets).toEqual([]);
    expect(parsePreset({ id: 'Bad Id', nameAr: 'x', spec: spec() })).toBeNull();
    expect(parsePreset({ id: 'ok', nameAr: '', spec: spec() })).toBeNull();
    expect(parsePreset({ id: 'ok', nameAr: 'x', spec: { ...spec(), color: 'red' } })).toBeNull();
    expect(parsePreset({ id: 'ok', nameAr: 'x', spec: { ...spec(), layout: 'bogus' } })).toBeNull();
    expect(parsePreset({ id: 'ok', nameAr: 'x', spec: { ...spec(), adjust: [{ word: 0, dx: 'x' }] } })).toBeNull();
  });

  it('the preview fence is a calligraphy block', () => {
    const p: CalligraphyPreset = BUILTIN_PRESETS[0];
    const { spec: parsed, problems } = parseCalligraphy(serializeCalligraphy(p.spec));
    expect(problems).toEqual([]);
    expect(parsed.text).toBe(p.spec.text);
  });

  it('keeps variation axes and advanced ink in a saved preset', () => {
    const user = presetFromSpec('حبر', spec({
      variations: { wdth: 90 },
      color2: 'gold',
      outlineColor: 'accent',
      outlineWidth: 3,
      shadowColor: 'green',
    }), 'preset-ink');
    const parsed = parsePresetsFile(serializePresetsFile([user]));
    expect(parsed.problems).toEqual([]);
    expect(parsed.presets[0].spec).toMatchObject(user.spec);
  });
});
