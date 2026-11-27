/**
 * Seal and tughra generator (CL13): turn a name or a short phrase into a
 * ready calligraphy spec using the existing layouts, frames and adjustments.
 * The result is a normal spec, so it can be edited, previewed, exported and
 * saved as a preset like any other composition. Pure.
 */
import type { CalligraphySpec } from './spec';

export type SealMode = 'tughra' | 'circle' | 'stamp' | 'mirror';

export const SEAL_MODES: readonly SealMode[] = ['tughra', 'circle', 'stamp', 'mirror'];

export const SEAL_LABELS: Record<SealMode, string> = {
  tughra: 'طغراء',
  circle: 'خاتم دائري',
  stamp: 'خاتم مستطيل',
  mirror: 'خاتم متناظر',
};

/** A generated seal keeps the base font/variations/ink but takes its own geometry. */
export function sealSpec(text: string, mode: SealMode, base: CalligraphySpec): CalligraphySpec {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sameText = clean === base.text.replace(/\s+/g, ' ').trim();
  const gold = base.color === 'text' ? 'gold' : base.color;
  const accent = base.color === 'text' ? 'accent' : base.color;
  const common: CalligraphySpec = {
    ...base,
    text: clean,
    letters: [],
    marks: [],
    adjust: [],
    path: '',
    framePath: '',
    angle: 0,
    frameWidth: 3,
    framePadding: 0.12,
    source: sameText ? base.source : '',
  };
  switch (mode) {
    case 'tughra':
      return {
        ...common,
        layout: 'spiral',
        size: 74,
        color: gold,
        frame: 'seal',
        frameColor: 'gold',
        background: base.background || '#fdf8e9',
        adjust: [{ word: 0, dx: 0, dy: -0.12, scale: 1.55 }],
      };
    case 'circle':
      return {
        ...common,
        layout: 'circle',
        size: 58,
        color: gold,
        frame: 'medallion',
        frameColor: 'gold',
        background: base.background || '#fbf8ef',
      };
    case 'stamp':
      return {
        ...common,
        layout: 'stack',
        size: 70,
        color: accent,
        frame: 'border',
        frameColor: accent,
        background: base.background || '#fffdf7',
      };
    case 'mirror':
      return {
        ...common,
        layout: 'mirror',
        size: 66,
        color: accent,
        frame: 'seal',
        frameColor: accent,
        background: base.background || '#fdf8e9',
      };
  }
}

/** The name used when a generated seal is saved as a preset. */
export function sealName(mode: SealMode): string {
  return SEAL_LABELS[mode];
}
