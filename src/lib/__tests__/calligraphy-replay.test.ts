// @vitest-environment jsdom
/** CL29: complete stroke data (times, ids, presets, pen-down clock) and stroke replay. */
import { describe, it, expect } from 'vitest';
import {
  StrokeCapture,
  getBrushPreset,
  isTimed,
  newStrokeId,
  nibFromPreset,
  parseStroke,
  serializeStroke,
  type BrushStroke,
  type StrokeSample,
} from '$lib/calligraphy/brush';
import { penAt, planReplay, strokeStats, strokesAt } from '$lib/calligraphy/replay';
import { CALLIGRAPHY_VERSION, DEFAULT_SPEC, parseCalligraphy, serializeCalligraphy, type CalligraphySpec } from '$lib/calligraphy/spec';
import { markdownToDoc } from '$lib/wysiwyg/from-markdown';
import { docToMarkdown } from '$lib/wysiwyg/to-markdown';
import { importMarkdown, exportMarkdown } from '$lib/document/convert';
import { parseDocumentFile, serializeDocument } from '$lib/document/format';

const EM = 1000;
const isColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c) || ['text', 'accent', 'gold'].includes(c);
const naskh = (color = 'text') => nibFromPreset(getBrushPreset('qalam-naskh')!, color);
const timedLine = (x0: number, x1: number, n: number, ms: number): StrokeSample[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: 0, p: 0.6, t: Math.round((ms * i) / n) }));

describe('stroke encoding (CL29)', () => {
  const stroke: BrushStroke = {
    id: 'k3f9a2b1',
    preset: 'qalam-naskh',
    startedAt: 1796130178864,
    nib: naskh('accent'),
    points: [
      { x: 0, y: 0, p: 0.4, t: 0 },
      { x: 120.5, y: -30, p: 0.9, t: 48, alt: 60, az: 200, tw: 15 },
      { x: 240, y: 0, p: 0.7, t: 610 },
    ],
  };

  it('round-trips times, tilt, id, preset and pen-down clock', () => {
    const text = serializeStroke(stroke);
    expect(text).toMatch(/^v=2 id=k3f9a2b1 b=qalam-naskh t0=1796130178864 s=flat /);
    expect(text).toContain('| 0,0,0.4,0 120.5,-30,0.9,48,60,200,15 240,0,0.7,610');
    expect(parseStroke(text, isColor)).toEqual(stroke);
  });

  it('strokes from before CL29 keep their form and still parse', () => {
    const legacy: BrushStroke = { nib: naskh(), points: [{ x: 1, y: 2, p: 0.5 }, { x: 3, y: 4, p: 0.6, alt: 80, az: 10, tw: 0 }] };
    const text = serializeStroke(legacy);
    expect(text).not.toContain('v=2');
    expect(text).toContain('| 1,2,0.5 3,4,0.6,80,10,0');
    expect(parseStroke(text, isColor)).toEqual(legacy);
    expect(isTimed(legacy)).toBe(false);
  });

  it('rejects malformed timed strokes; times never run backwards', () => {
    const head = 'v=2 s=flat c=text';
    expect(parseStroke(`${head} | 1,2,0.5`, isColor)).toBeNull(); // timed stroke without a time
    expect(parseStroke(`${head} | 1,2,0.5,10,80`, isColor)).toBeNull(); // half a tilt
    expect(parseStroke(`v=3 s=flat c=text | 1,2,0.5`, isColor)).toBeNull();
    expect(parseStroke(`id=NOT-OK s=flat c=text | 1,2,0.5`, isColor)).toBeNull();
    expect(parseStroke(`b=../x s=flat c=text | 1,2,0.5`, isColor)).toBeNull();
    expect(parseStroke(`t0=-5 s=flat c=text | 1,2,0.5`, isColor)).toBeNull();
    const back = parseStroke(`${head} | 0,0,0.5,100 1,0,0.5,40 2,0,0.5,9999999999`, isColor)!;
    expect(back.points.map((q) => q.t)).toEqual([100, 100, 3_600_000]);
  });

  it('new stroke ids are short base-36', () => {
    expect(newStrokeId()).toMatch(/^[a-z0-9]{8}$/);
    expect(newStrokeId(() => 0)).toBe('00000000');
  });
});

describe('the ink: setting and its migration (CL29)', () => {
  const timed: BrushStroke = { id: 'aaaa1111', nib: naskh(), points: timedLine(0, 500, 5, 400) };
  const legacy: BrushStroke = { nib: naskh(), points: [{ x: 0, y: 100, p: 0.5 }, { x: 300, y: 100, p: 0.5 }] };
  const spec = (strokes: BrushStroke[]): CalligraphySpec => ({ ...(DEFAULT_SPEC as CalligraphySpec), strokes, text: 'نص' });

  it('writes ink: at version 5; reads legacy strokes: and moves it to ink:', () => {
    const md = serializeCalligraphy(spec([timed]));
    expect(md).toContain(`version: ${CALLIGRAPHY_VERSION}`);
    expect(CALLIGRAPHY_VERSION).toBe(5);
    expect(md).toMatch(/^ink: v=2 /m);
    expect(md).not.toMatch(/^strokes:/m);

    const old = `font: ruqaa\nversion: 4\nstrokes: ${serializeStroke(legacy)}\n---\nنص`;
    const read = parseCalligraphy(old);
    expect(read.problems).toEqual([]);
    expect(read.spec.strokes).toEqual([legacy]);
    const saved = serializeCalligraphy(read.spec);
    expect(saved).toMatch(/^ink: s=flat /m);
    expect(saved).not.toMatch(/^strokes:/m);
  });

  it('the migration is idempotent and keeps both forms together, in order', () => {
    const both = `font: ruqaa\nstrokes: ${serializeStroke(legacy)}\nink: ${serializeStroke(timed)}\n---\nنص`;
    const once = serializeCalligraphy(parseCalligraphy(both).spec);
    const twice = serializeCalligraphy(parseCalligraphy(once).spec);
    expect(twice).toBe(once);
    expect(parseCalligraphy(once).spec.strokes).toEqual([legacy, timed]);
  });
});

describe('capture stamps time (CL29)', () => {
  const ev = (x: number, time: number) => ({ x, y: 0, pressure: 0.6, pointerType: 'pen', time });

  it('times count from pen-down; a rest shows as a late sample; a rest before lifting is kept', () => {
    const c = new StrokeCapture({ smoothing: 0, simulatePressure: false, em: EM });
    c.add(ev(0, 5000));
    c.add(ev(50, 5016));
    c.add(ev(50, 5300)); // resting: not sampled again
    c.add(ev(100, 5640)); // moves on: this sample is late
    const pts = c.finish(ev(100, 6200)); // rested, then lifted
    expect(pts.map((q) => q.t)).toEqual([0, 16, 640, 1200]);
    expect(pts[3]).toMatchObject({ x: 100, y: 0 });
    const s = strokeStats({ nib: naskh(), points: pts }, EM);
    expect(s.pauses).toBe(2);
    expect(s.duration).toBe(1200);
  });
});

describe('replay (CL29)', () => {
  it('lays strokes on one timeline: recorded times, rests shortened, real gaps clamped', () => {
    const a: BrushStroke = { startedAt: 10_000, nib: naskh(), points: [...timedLine(0, 100, 2, 200), { x: 100, y: 0, p: 0.6, t: 5200 }] };
    const b: BrushStroke = { startedAt: 15_600, nib: naskh(), points: timedLine(0, 100, 2, 300) };
    const plan = planReplay([a, b], { em: EM });
    // a: 200 ms writing + a 5 s rest shortened to 1.2 s
    expect(plan.strokes[0].times).toEqual([0, 100, 200, 1400]);
    // b starts 400 ms after a's pen-up (15600 − 15200): inside [150, 1000]
    expect(plan.strokes[1].start).toBe(1400 + 400);
    expect(plan.duration).toBe(1800 + 300);
  });

  it('strokes before CL29 replay at a nominal speed', () => {
    const legacy: BrushStroke = { nib: naskh(), points: [{ x: 0, y: 0, p: 0.5 }, { x: 3000, y: 0, p: 0.5 }] };
    const plan = planReplay([legacy], { em: EM, nominalSpeed: 3 });
    expect(plan.duration).toBeCloseTo(1000); // 3 em at 3 em/s
    expect(strokeStats(legacy, EM)).toMatchObject({ duration: null, speed: null, length: 3 });
  });

  it('shows finished strokes whole and the current one cut where the pen is', () => {
    const a: BrushStroke = { nib: naskh(), points: timedLine(0, 1000, 2, 1000) };
    const b: BrushStroke = { nib: naskh(), points: timedLine(0, 400, 1, 400) };
    const plan = planReplay([a, b], { em: EM, minGap: 200 });
    const mid = strokesAt(plan, 750);
    expect(mid).toHaveLength(1);
    expect(mid[0].points.map((q) => q.x)).toEqual([0, 500, 750]);
    expect(penAt(plan, 750)?.sample.x).toBe(750);
    expect(penAt(plan, 1100)).toBeNull(); // between strokes: pen up
    const all = strokesAt(plan, plan.duration);
    expect(all).toEqual([a, b]);
    expect(strokesAt(plan, 0)[0].points).toHaveLength(1);
  });
});

describe('an Arabic panel with timed ink survives the editor and the file (CL29 fixture)', () => {
  // diacritics, lām-alif ligatures, a Quranic small alif, mixed Arabic/Latin and digits
  const TEXT = 'بِسْمِ اللَّهِ الرَّحْمَـٰنِ — لا إله إلا الله — Naskh v5 “٢٠٢٦/2026”';
  const ink: BrushStroke[] = [
    { id: 'aaaa1111', preset: 'qalam-thuluth', startedAt: 1796130000000, nib: nibFromPreset(getBrushPreset('qalam-thuluth')!, 'gold'), points: timedLine(-800, 800, 8, 640).map((q, i) => ({ ...q, y: 1200 - i * 3, alt: 55, az: 210, tw: i })) },
    { id: 'bbbb2222', nib: naskh(), points: [{ x: 0, y: -900, p: 0.8 }, { x: 10, y: -200, p: 0.3 }] },
  ];
  const fence = '```calligraphy\n' + serializeCalligraphy({ ...(DEFAULT_SPEC as CalligraphySpec), font: 'naskh', strokes: ink, text: TEXT }) + '\n```';
  const note = `# عنوان\n\nفقرة قبل اللوحة.\n\n${fence}\n\nفقرة بعدها.\n`;

  it('the fence reads back exactly: text byte for byte, ink sample for sample', () => {
    const { spec, problems } = parseCalligraphy(fence.split('\n').slice(1, -1).join('\n'));
    expect(problems).toEqual([]);
    expect(spec.text).toBe(TEXT);
    expect(spec.strokes).toEqual(ink);
  });

  it('round-trips through the word processor and the native document file', () => {
    const { doc, sources } = markdownToDoc(note);
    expect(docToMarkdown(doc, sources)).toBe(note);
    expect(docToMarkdown(doc)).toBe(note);
    const loaded = parseDocumentFile(serializeDocument(importMarkdown(note)));
    expect(loaded.repaired).toEqual([]);
    expect(exportMarkdown(loaded.doc)).toContain(fence);
  });
});
