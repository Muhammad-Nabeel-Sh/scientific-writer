import { describe, it, expect } from 'vitest';
import { featureGroups, featureInfo, isDefaultOn } from '$lib/calligraphy/feature-info';

describe('font feature descriptions (CL12)', () => {
  it('names stylistic sets, character variants and default ligatures', () => {
    expect(featureInfo('liga')).toMatchObject({ labelAr: 'ربط الحروف', defaultOn: true });
    expect(featureInfo('ss03').labelAr).toContain('3');
    expect(featureInfo('cv12').labelAr).toContain('12');
    expect(isDefaultOn('calt')).toBe(true);
    expect(isDefaultOn('ss01')).toBe(false);
    expect(featureInfo('made-up').labelAr).toBe('made-up');
  });

  it('groups tags by kind without dropping any', () => {
    const tags = ['ss01', 'cv01', 'liga', 'dlig', 'salt', 'swsh', 'calt'];
    const groups = featureGroups(tags);
    expect(groups.flatMap((g) => g.tags).sort()).toEqual([...tags].sort());
    expect(groups.find((g) => g.key === 'ligature')?.tags).toEqual(['liga', 'dlig']);
    expect(groups.find((g) => g.key === 'stylistic')?.tags).toContain('ss01');
  });
});
