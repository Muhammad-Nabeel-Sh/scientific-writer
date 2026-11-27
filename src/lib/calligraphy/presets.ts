/**
 * Composition presets (CL9): a named spec the dialog can apply whole, or in
 * parts (look / layout). Built-ins live here as plain data; user presets are
 * stored in `{workspace}/calligraphy-presets.json` (calligraphy-presets.ts) so
 * a workspace carries its own gallery. Pure: no DOM, no Tauri.
 */
import {
  DEFAULT_SPEC,
  LAYOUTS,
  MAX_DRAW_STROKES,
  calligraphyMarkdown,
  parseCalligraphy,
  serializeCalligraphy,
  specLines,
  type CalligraphySpec,
  type DrawStroke,
} from './spec';

export interface CalligraphyPreset {
  id: string;
  nameAr: string;
  builtin?: boolean;
  spec: CalligraphySpec;
}

/** `all` replaces the whole composition; `look` keeps the text/layout; `layout` keeps the look/text. */
export type PresetApplyMode = 'all' | 'look' | 'layout';

const LOOK_KEYS = ['font', 'weight', 'variations', 'size', 'color', 'color2', 'palette', 'outlineColor', 'outlineWidth', 'shadowColor', 'frame', 'frameColor', 'frameWidth', 'framePadding', 'background', 'framePath', 'features', 'draw', 'ornaments'] as const;
const LAYOUT_KEYS = ['layout', 'dir', 'lang', 'angle', 'path'] as const;

const presetSpec = (text: string, over: Partial<CalligraphySpec> = {}): CalligraphySpec => ({
  ...DEFAULT_SPEC,
  features: [],
  adjust: [],
  letters: [],
  marks: [],
  text,
  ...over,
});

/** Built-in gallery. The text is a starting point; the dialog can apply look or layout only. */
export const BUILTIN_PRESETS: CalligraphyPreset[] = [
  {
    id: 'builtin-basmala-gold',
    nameAr: 'بسملة مذهّبة',
    builtin: true,
    spec: presetSpec('بسم الله الرحمن الرحيم', {
      font: 'ruqaa',
      layout: 'arc',
      size: 78,
      color: 'gold',
      frame: 'sarlawh',
      frameColor: 'gold',
      frameWidth: 3,
      background: '#fdf6df',
      source: 'quran الفاتحة:1',
    }),
  },
  {
    id: 'builtin-title-naskh',
    nameAr: 'عنوان نسخي',
    builtin: true,
    spec: presetSpec('عنوان الفصل', {
      font: 'naskh',
      layout: 'line',
      size: 90,
      color: 'text',
      frame: 'border',
      frameColor: 'text',
    }),
  },
  {
    id: 'builtin-title-kufi',
    nameAr: 'عنوان كوفي',
    builtin: true,
    spec: presetSpec('العلم نور', {
      font: 'kufi',
      layout: 'line',
      size: 88,
      color: 'blue',
      frame: 'rule',
      frameColor: 'blue',
    }),
  },
  {
    id: 'builtin-divider-gold',
    nameAr: 'فاصل مذهّب',
    builtin: true,
    spec: presetSpec('', {
      font: 'ruqaa',
      layout: 'line',
      size: 42,
      color: 'gold',
      frame: 'divider-star',
      frameColor: 'gold',
    }),
  },
  {
    id: 'builtin-dua-circle',
    nameAr: 'دعاء دائري',
    builtin: true,
    spec: presetSpec('اللهم صل على محمد وعلى آل محمد', {
      font: 'naskh',
      layout: 'circle',
      size: 64,
      color: 'green',
      frame: 'medallion',
      frameColor: 'gold',
      background: '#fbf8ef',
    }),
  },
  {
    id: 'builtin-poem-verse',
    nameAr: 'بيت شعري',
    builtin: true,
    spec: presetSpec('إذا الشعبُ يومًا أرادَ الحياةَ\nفلا بدَّ أن يستجيبَ القدرْ', {
      font: 'naskh',
      layout: 'poem',
      size: 82,
      color: 'text',
      frame: 'corner',
      frameColor: 'accent',
    }),
  },
  {
    id: 'builtin-arch',
    nameAr: 'قوس معماري',
    builtin: true,
    spec: presetSpec('بسم الله الرحمن الرحيم', {
      font: 'kufi',
      layout: 'path',
      path: 'M-5 0 Q0 -4 5 0',
      size: 78,
      color: 'accent',
    }),
  },
  {
    id: 'builtin-spiral-dhikr',
    nameAr: 'ذكر حلزوني',
    builtin: true,
    spec: presetSpec('سبحان الله وبحمده سبحان الله العظيم', {
      font: 'naskh',
      layout: 'spiral',
      size: 62,
      color: 'green',
      frame: 'seal',
      frameColor: 'gold',
      background: '#fcfaf2',
    }),
  },
];

/** A fresh id for a user preset. */
export function newPresetId(): string {
  return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** A preset from the dialog's current spec. */
export function presetFromSpec(name: string, spec: CalligraphySpec, id = newPresetId()): CalligraphyPreset {
  return {
    id,
    nameAr: name.trim().slice(0, 80) || 'لوحة',
    spec: {
      ...spec,
      variations: { ...spec.variations },
      palette: [...spec.palette],
      draw: [...spec.draw],
      strokes: [...spec.strokes],
      features: [...spec.features],
      adjust: [...spec.adjust],
      letters: [...spec.letters],
      marks: [...spec.marks],
      ornaments: [...spec.ornaments],
    },
  };
}

/** Apply a preset to the current spec; `look` and `layout` keep what they do not own. */
export function applyPreset(current: CalligraphySpec, preset: CalligraphyPreset, mode: PresetApplyMode): CalligraphySpec {
  if (mode === 'all') {
    return {
      ...preset.spec,
      variations: { ...preset.spec.variations },
      palette: [...preset.spec.palette],
      draw: [...preset.spec.draw],
      strokes: [...(preset.spec.strokes ?? [])],
      features: [...preset.spec.features],
      adjust: [...preset.spec.adjust],
      letters: [...preset.spec.letters],
      marks: [...preset.spec.marks],
      ornaments: [...preset.spec.ornaments],
    };
  }
  const out: CalligraphySpec = { ...current };
  const keys = mode === 'look' ? LOOK_KEYS : LAYOUT_KEYS;
  for (const key of keys) {
    const value = preset.spec[key];
    if (key === 'features') out.features = [...(value as string[])];
    else if (key === 'palette') out.palette = [...(value as string[])];
    else if (key === 'variations') out.variations = { ...(value as Record<string, number>) };
    else (out as unknown as Record<string, unknown>)[key] = Array.isArray(value) ? [...value] : value;
  }
  return out;
}

export interface ParsedPresets {
  presets: CalligraphyPreset[];
  problems: string[];
}

const ID_RE = /^[a-z][a-z0-9-]{0,60}$/;

/** Validate one raw preset object from JSON (unknown keys are ignored). */
export function parsePreset(raw: unknown): CalligraphyPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null;
  if (typeof r.nameAr !== 'string' || !r.nameAr.trim() || r.nameAr.length > 80) return null;
  if (!r.spec || typeof r.spec !== 'object') return null;
  const s = r.spec as Record<string, unknown>;
  const candidate: CalligraphySpec = {
    ...DEFAULT_SPEC,
    features: [],
    adjust: [],
    letters: [],
    text: typeof s.text === 'string' ? s.text : '',
  };
  for (const key of Object.keys(DEFAULT_SPEC) as (keyof Omit<CalligraphySpec, 'text'>)[]) {
    if (!(key in s)) continue;
    const value = s[key];
    const def = DEFAULT_SPEC[key];
    if (key === 'features') {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return null;
      candidate.features = value as string[];
    } else if (key === 'variations') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const axes = value as Record<string, unknown>;
      if (Object.entries(axes).some(([tag, n]) => !/^[A-Za-z]{4}$/.test(tag) || typeof n !== 'number' || !Number.isFinite(n) || n < -1000 || n > 1000)) return null;
      candidate.variations = axes as Record<string, number>;
    } else if (key === 'palette') {
      if (!Array.isArray(value) || value.some((c) => typeof c !== 'string')) return null;
      candidate.palette = value as string[];
    } else if (key === 'draw') {
      if (
        !Array.isArray(value) ||
        value.length > MAX_DRAW_STROKES ||
        value.some((s) => !s || typeof s !== 'object' || typeof (s as { color?: unknown }).color !== 'string' || typeof (s as { d?: unknown }).d !== 'string')
      ) return null;
      candidate.draw = value as DrawStroke[];
    } else if (key === 'adjust') {
      if (!Array.isArray(value) || !value.every((a) => a && typeof a === 'object' && ['word', 'dx', 'dy', 'scale'].every((k) => typeof (a as Record<string, unknown>)[k] === 'number'))) return null;
      candidate.adjust = value as CalligraphySpec['adjust'];
    } else if (key === 'letters') {
      if (!Array.isArray(value) || !value.every((a) => a && typeof a === 'object' && ['word', 'letter', 'dx', 'dy', 'scale', 'rotate'].every((k) => typeof (a as Record<string, unknown>)[k] === 'number'))) return null;
      candidate.letters = value as CalligraphySpec['letters'];
    } else if (key === 'marks') {
      if (!Array.isArray(value) || !value.every((a) => a && typeof a === 'object' && ['word', 'letter', 'dx', 'dy', 'scale', 'rotate'].every((k) => typeof (a as Record<string, unknown>)[k] === 'number'))) return null;
      candidate.marks = value as CalligraphySpec['marks'];
    } else if (key === 'ornaments') {
      if (!Array.isArray(value) || !value.every((o) => o && typeof o === 'object' && ['id', 'x', 'y', 'scale', 'rotate', 'color', 'opacity', 'layer'].every((k) => typeof (o as Record<string, unknown>)[k] === (k === 'id' || k === 'color' || k === 'layer' ? 'string' : 'number')))) return null;
      candidate.ornaments = value as CalligraphySpec['ornaments'];
    } else if (Array.isArray(def)) {
      if (Array.isArray(value)) (candidate as unknown as Record<string, unknown>)[key] = value;
    } else if (typeof value === typeof def) {
      (candidate as unknown as Record<string, unknown>)[key] = value;
    }
  }
  if (!LAYOUTS.includes(candidate.layout)) return null;
  // parse the canonical fence: it validates colours, paths, ranges and references
  let parsed: ReturnType<typeof parseCalligraphy>;
  try {
    parsed = parseCalligraphy(serializeCalligraphy(candidate));
  } catch {
    return null;
  }
  if (parsed.problems.length) return null;
  return { id: r.id, nameAr: r.nameAr.trim(), spec: parsed.spec };
}

/** Read user presets from `calligraphy-presets.json`; a broken file yields no presets, never a throw. */
export function parsePresetsFile(json: string | null): ParsedPresets {
  if (!json?.trim()) return { presets: [], problems: [] };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { presets: [], problems: ['تعذّرت قراءة ملف اللوحات الجاهزة'] };
  }
  const list = Array.isArray(data) ? data : (data as { presets?: unknown })?.presets;
  if (!Array.isArray(list)) return { presets: [], problems: ['ملف اللوحات الجاهزة غير صالح'] };
  const presets: CalligraphyPreset[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const p = parsePreset(raw);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      presets.push(p);
    } else if (!p) {
      problems.push('لوحة جاهزة غير صالحة أُهملت');
    }
  }
  return { presets, problems };
}

/** Canonical `calligraphy-presets.json` (user presets only; built-ins ship with the app). */
export function serializePresetsFile(presets: CalligraphyPreset[]): string {
  return JSON.stringify(
    {
      version: 1,
      presets: presets.filter((p) => !p.builtin).map((p) => ({ id: p.id, nameAr: p.nameAr, spec: p.spec })),
    },
    null,
    2,
  ) + '\n';
}

/** A preset's Markdown fence (for a gallery preview). */
export function presetMarkdown(preset: CalligraphyPreset): string {
  return calligraphyMarkdown(preset.spec);
}

/** Non-empty text lines of a preset (poem/line previews). */
export function presetLines(preset: CalligraphyPreset): string[] {
  return specLines(preset.spec.text);
}
