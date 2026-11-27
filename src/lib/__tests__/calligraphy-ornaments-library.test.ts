import { describe, it, expect } from 'vitest';
import {
  ornamentFromPlacement,
  parseOrnamentsFile,
  placementLine,
  serializeOrnamentsFile,
  validatePlacement,
} from '$lib/calligraphy/ornaments-library';
import type { OrnamentPlacement } from '$lib/calligraphy/spec';

const placement = (over: Partial<OrnamentPlacement> = {}): OrnamentPlacement => ({
  id: 'star-eight',
  x: 1.5,
  y: -0.5,
  scale: 0.8,
  rotate: 15,
  color: 'gold',
  opacity: 0.7,
  layer: 'behind',
  ...over,
});

describe('workspace ornament library (CL25)', () => {
  it('validates a placement with the same ranges as the fence', () => {
    expect(validatePlacement(placement())).toEqual(placement());
    expect(validatePlacement(placement({ scale: 99 }))).toBeNull();
    expect(validatePlacement(placement({ opacity: 0 }))).toBeNull();
    expect(validatePlacement(placement({ x: 500 }))).toBeNull();
    expect(validatePlacement(placement({ color: 'not-a-colour' }))).toBeNull();
    expect(validatePlacement(placement({ layer: 'middle' as 'front' }))).toBeNull();
    expect(placementLine(placement({ color: '' }))).toContain('ink');
  });

  it('round-trips saved ornaments, skipping broken entries', () => {
    const preset = ornamentFromPlacement('  زاوية ذهبية  ', placement(), 'orn-test');
    const json = serializeOrnamentsFile([preset]);
    const parsed = parseOrnamentsFile(json);
    expect(parsed.problems).toEqual([]);
    expect(parsed.presets).toEqual([preset]);
    const broken = JSON.parse(json);
    broken.ornaments.push({ id: 'bad', nameAr: 'x', placement: { ...placement(), scale: 0 } });
    broken.ornaments.push({ id: 'BAD ID', nameAr: 'x', placement: placement() });
    expect(parseOrnamentsFile(JSON.stringify(broken)).presets).toEqual([preset]);
    expect(parseOrnamentsFile('{oops').presets).toEqual([]);
    expect(parseOrnamentsFile(null)).toEqual({ presets: [], problems: [] });
  });
});
