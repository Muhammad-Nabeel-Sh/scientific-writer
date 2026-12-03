/** CL32: diacritics as marks — classification, optical placement, dot groups, stacking, storage. */
import { describe, it, expect } from 'vitest';
import { applyPlacements, guessMark, markBox, markKind, suggestPlacements } from '$lib/calligraphy/diacritics';
import { getBrushPreset, nibFromPreset, parseStroke, serializeStroke, type BrushStroke, type StrokeSample } from '$lib/calligraphy/brush';

const EM = 1000;
const nib = nibFromPreset(getBrushPreset('qalam-naskh')!, 'text');
const B = nib.size * EM; // one nib width: 100 units
const isColor = (c: string) => c === 'text' || /^#[0-9a-f]{6}$/i.test(c);

let clock = 0;
function stroke(points: [number, number][], extra: Partial<BrushStroke> = {}): BrushStroke {
  const pts: StrokeSample[] = points.map(([x, y], i) => ({ x, y, p: 0.7, t: i * 12, alt: 55, az: 200, tw: 2 }));
  clock += 1000;
  return { id: `s${String(clock).padStart(5, '0')}`, nib: { ...nib }, points: pts, startedAt: 1_700_000_000_000 + clock, ...extra };
}

/** A bāʾ-like bowl, written right to left: flat with a shallow dip, ~7 nib widths long. */
function bowl(x = 0): BrushStroke {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push([x + 700 * (1 - t), 60 * Math.sin(Math.PI * t) - (t < 0.1 ? (0.1 - t) * 900 : 0)]);
  }
  return stroke(pts);
}

/** A nuqṭa: one short push of the flat nib. */
const dot = (x: number, y: number) => stroke([[x, y], [x + 25, y + 30], [x + 45, y + 55]]);
/** A fatḥa: a short slanted stroke. */
const fatha = (x: number, y: number) => stroke([[x + 160, y - 90], [x + 80, y - 45], [x, y]]);

/** The host's ink top/bottom under a box (from its own footprints, via markBox on a slice). */
function clearance(host: BrushStroke, mark: BrushStroke, side: 'above' | 'below'): number {
  const m = markBox(mark, EM)!;
  const near = host.points.filter((q) => q.x >= m.minX - B && q.x <= m.maxX + B);
  const hb = markBox({ ...host, points: near }, EM)!;
  return side === 'above' ? hb.minY - m.maxY : m.minY - hb.maxY;
}
const centre = (s: BrushStroke) => {
  const b = markBox(s, EM)!;
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, h: b.maxY - b.minY };
};

describe('marks are read from their size (CL32)', () => {
  it('reads dots, ḥarakāt, small signs and letters', () => {
    expect(guessMark(dot(0, 0), EM)).toBe('dot');
    expect(guessMark(fatha(0, 0), EM)).toBe('haraka');
    const shadda = stroke([[0, 0], [40, 60], [80, 0], [120, 60], [160, 0], [200, 60], [240, 0]]);
    expect(guessMark(shadda, EM)).toBe('mark');
    expect(guessMark(bowl(), EM)).toBeNull();
  });

  it('lets the writer say otherwise', () => {
    expect(markKind({ ...dot(0, 0), mark: 'none' }, EM)).toBeNull();
    expect(markKind({ ...bowl(), mark: 'haraka' }, EM)).toBe('haraka');
  });

  it('stores the kind and the host in the ink, and reads them back', () => {
    const s = { ...dot(10, 20), mark: 'dot' as const, on: 'abcd1234' };
    const back = parseStroke(serializeStroke(s), isColor)!;
    expect(back.mark).toBe('dot');
    expect(back.on).toBe('abcd1234');
    expect(back.points).toEqual(s.points);
    expect(serializeStroke(dot(0, 0))).not.toMatch(/\bk=|\bon=/); // nothing guessed into the file
    expect(parseStroke(serializeStroke(s).replace('k=dot', 'k=blob'), isColor)).toBeNull();
    expect(parseStroke(serializeStroke(s).replace('on=abcd1234', 'on=../x'), isColor)).toBeNull();
  });
});

describe('optical placement (CL32)', () => {
  it('brings a dot that strayed below a bāʾ to the gap, moving it only vertically', () => {
    const host = bowl();
    const d = dot(330, 420); // far below
    const strokes = [host, d];
    const [p, ...rest] = suggestPlacements(strokes, { em: EM, gap: 0.6 });
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ index: 1, host: 0, side: 'below', kind: 'dot', dx: 0 });
    const placed = applyPlacements(strokes, [p]);
    expect(clearance(host, placed[1], 'below')).toBeCloseTo(0.6 * B, -1);
    // applied once, nothing more to suggest
    expect(suggestPlacements(placed, { em: EM })).toEqual([]);
  });

  it('keeps everything but the position: pressure, time, tilt, twist; records kind and host', () => {
    const strokes = [bowl(), dot(330, 420)];
    const placed = applyPlacements(strokes, suggestPlacements(strokes, { em: EM }));
    const before = strokes[1].points;
    placed[1].points.forEach((q, i) => {
      expect([q.p, q.t, q.alt, q.az, q.tw]).toEqual([before[i].p, before[i].t, before[i].alt, before[i].az, before[i].tw]);
    });
    expect(placed[1].mark).toBe('dot');
    expect(placed[1].on).toBe(strokes[0].id);
    expect(placed[0]).toBe(strokes[0]); // the letter is never touched
  });

  it('sets the two dots of a tāʾ level and evenly spaced', () => {
    const strokes = [bowl(), dot(280, -260), dot(420, -330)];
    const placed = applyPlacements(strokes, suggestPlacements(strokes, { em: EM }));
    const [a, c] = [centre(placed[1]), centre(placed[2])];
    expect(Math.abs(a.y - c.y)).toBeLessThan(1);
    const size = (Math.max(markBox(strokes[1], EM)!.maxX - markBox(strokes[1], EM)!.minX, a.h) + Math.max(markBox(strokes[2], EM)!.maxX - markBox(strokes[2], EM)!.minX, c.h)) / 2;
    expect(Math.abs(c.x - a.x)).toBeCloseTo(size * 1.3, 0);
    // the pair is still over the same place
    expect((a.x + c.x) / 2).toBeCloseTo((centre(strokes[1]).x + centre(strokes[2]).x) / 2, 0);
    expect(clearance(strokes[0], placed[1], 'above')).toBeGreaterThan(0.5 * B);
  });

  it('makes the triangle of a thāʾ: two near the letter, one centred beyond', () => {
    const strokes = [bowl(), dot(280, -250), dot(430, -280), dot(350, -520)];
    const placed = applyPlacements(strokes, suggestPlacements(strokes, { em: EM }));
    const [a, c, top] = [centre(placed[1]), centre(placed[2]), centre(placed[3])];
    expect(Math.abs(a.y - c.y)).toBeLessThan(1);
    expect(top.x).toBeCloseTo((a.x + c.x) / 2, 0);
    expect(top.y).toBeLessThan(a.y - a.h * 0.9); // further from the letter (above = smaller y)
  });

  it('stacks a fatḥa above the dots, clearing them rather than the letter', () => {
    const strokes = [bowl(), dot(300, -250), dot(420, -250), fatha(300, -330)];
    const placed = applyPlacements(strokes, suggestPlacements(strokes, { em: EM }));
    const dots = [markBox(placed[1], EM)!, markBox(placed[2], EM)!];
    const f = markBox(placed[3], EM)!;
    expect(Math.min(...dots.map((b) => b.minY)) - f.maxY).toBeCloseTo(0.6 * B, -1);
  });

  it('snaps one dot against its sibling without moving the sibling', () => {
    const first = dot(300, -250);
    const strokes = [bowl(), first, dot(430, -330)];
    const ps = suggestPlacements(strokes, { em: EM, only: 2 });
    expect(ps.map((p) => p.index)).toEqual([2]);
    const placed = applyPlacements(strokes, ps);
    expect(placed[1]).toBe(first);
    expect(centre(placed[2]).y).toBeCloseTo(centre(first).y, 5);
  });

  it('never moves a stroke the writer marked as not a mark', () => {
    const strokes = [bowl(), { ...dot(330, 420), mark: 'none' as const }];
    expect(suggestPlacements(strokes, { em: EM })).toEqual([]);
  });

  it('has nothing to say without a letter', () => {
    expect(suggestPlacements([dot(0, 0), dot(200, 0)], { em: EM })).toEqual([]);
  });
});
