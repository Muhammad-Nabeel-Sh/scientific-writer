import { describe, it, expect } from 'vitest';
import { SEAL_LABELS, SEAL_MODES, sealName, sealSpec } from '$lib/calligraphy/seal';
import { DEFAULT_SPEC, parseCalligraphy, serializeCalligraphy } from '$lib/calligraphy/spec';

const base = (over = {}) => ({ ...DEFAULT_SPEC, features: [], adjust: [], letters: [], text: 'محمد', source: 'quran الفاتحة:1', ...over });

describe('seal and tughra generator (CL13)', () => {
  it('generates all four seal modes as valid calligraphy fences', () => {
    for (const mode of SEAL_MODES) {
      const spec = sealSpec('محمد', mode, base());
      expect(spec.text).toBe('محمد');
      expect(spec.letters).toEqual([]);
      expect(spec.source).toBe('quran الفاتحة:1');
      const parsed = parseCalligraphy(serializeCalligraphy(spec));
      expect(parsed.problems, mode).toEqual([]);
    }
  });

  it('uses a distinct geometry per mode and keeps the base font', () => {
    const tughra = sealSpec('محمد', 'tughra', base({ font: 'naskh' }));
    const circle = sealSpec('محمد', 'circle', base({ font: 'naskh' }));
    const stamp = sealSpec('محمد', 'stamp', base({ font: 'naskh' }));
    const mirror = sealSpec('محمد', 'mirror', base({ font: 'naskh' }));
    expect(tughra).toMatchObject({ layout: 'spiral', frame: 'seal', font: 'naskh' });
    expect(circle).toMatchObject({ layout: 'circle', frame: 'medallion' });
    expect(stamp).toMatchObject({ layout: 'stack', frame: 'border' });
    expect(mirror).toMatchObject({ layout: 'mirror', frame: 'seal' });
    expect(tughra.adjust[0]).toMatchObject({ word: 0, scale: 1.55 });
    expect(new Set([tughra.layout, circle.layout, stamp.layout, mirror.layout]).size).toBe(4);
  });

  it('keeps a matching source and clears it when the text changes', () => {
    expect(sealSpec('محمد', 'circle', base({ text: 'محمد' })).source).toBe('quran الفاتحة:1');
    expect(sealSpec('أحمد', 'circle', base()).source).toBe('');
  });

  it('has a readable preset name for each mode', () => {
    for (const mode of SEAL_MODES) expect(sealName(mode)).toBe(SEAL_LABELS[mode]);
  });
});
