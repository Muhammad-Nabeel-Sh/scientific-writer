/**
 * Layout presets (Phase 8, F5): ready-made combinations of page model (F4)
 * and named styles (F3) for a purpose — thesis, journal article, classical
 * matn/sharh/hashiya … Presets are data, registered like templates
 * (`registerLayout`); a project stores its choice and overrides in
 * `{workspace}/layout.json` (layout-workspace.ts).
 */
import { defaultPageLayout, mergePageLayout, validatePageLayout, type PageLayout } from './page';
import { DEFAULT_STYLES, mergeStyles, validateStyle, type TextStyle } from './styles';

export type LayoutCategory = 'academic' | 'book' | 'classical' | 'other';

export interface LayoutPreset {
  /** Stable id, ASCII: used in layout.json and front-matter (`layout: sharh`). */
  id: string;
  nameAr: string;
  descriptionAr: string;
  category: LayoutCategory;
  /** Differences from defaultPageLayout(). */
  page: Partial<PageLayout>;
  /** Styles added to / replacing DEFAULT_STYLES. */
  styles?: TextStyle[];
  /** New-project templates that suggest this layout. */
  suggestedFor?: string[];
  /** Saved by the user (stored in layout.json), not built in. */
  user?: boolean;
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

const registry = new Map<string, LayoutPreset>();

/** Problems with a preset (empty = valid). */
export function validatePreset(p: unknown): string[] {
  const e: string[] = [];
  const pr = p as Partial<LayoutPreset> | null;
  if (!pr || typeof pr !== 'object') return ['التخطيط الجاهز ليس كائنًا'];
  if (typeof pr.id !== 'string' || !ID_RE.test(pr.id)) e.push('معرّف التخطيط: حروف لاتينية صغيرة وأرقام و-');
  if (typeof pr.nameAr !== 'string' || !pr.nameAr.trim()) e.push('اسم التخطيط مطلوب');
  e.push(...validatePageLayout(mergePageLayout(defaultPageLayout(), pr.page ?? {})));
  for (const s of pr.styles ?? []) e.push(...validateStyle(s));
  return e;
}

/** Register (or replace) a preset. Returns its problems; nothing is registered if there are any. */
export function registerLayout(preset: LayoutPreset): string[] {
  const errors = validatePreset(preset);
  if (errors.length === 0) registry.set(preset.id, preset);
  return errors;
}

export function unregisterLayout(id: string): boolean {
  return registry.delete(id);
}

export function getLayout(id: string): LayoutPreset | undefined {
  return registry.get(id);
}

export function listLayouts(category?: LayoutCategory): LayoutPreset[] {
  const all = [...registry.values()];
  return category ? all.filter((p) => p.category === category) : all;
}

/** The preset a new-project template suggests. */
export function layoutForTemplate(templateId: string): LayoutPreset | undefined {
  return listLayouts().find((p) => p.suggestedFor?.includes(templateId));
}

/* ── project layout (layout.json) ── */

export interface ProjectLayout {
  /** Chosen preset. */
  preset: string;
  /** Project-wide changes on top of the preset. */
  page?: Partial<PageLayout>;
  styles?: TextStyle[];
  /** Presets the user saved from the Publisher. */
  userPresets?: LayoutPreset[];
}

export const DEFAULT_PRESET = 'modern-book';

export interface ResolvedLayout {
  preset: LayoutPreset;
  page: PageLayout;
  styles: TextStyle[];
}

/**
 * The layout in effect for a document: preset (front-matter `layout:` wins
 * over the project's choice) → project overrides. Unknown presets fall back
 * to the default.
 */
export function resolveLayout(project?: ProjectLayout | null, frontMatterPreset?: string): ResolvedLayout {
  const preset =
    (frontMatterPreset && getLayout(frontMatterPreset)) ||
    (project?.preset && getLayout(project.preset)) ||
    getLayout(DEFAULT_PRESET)!;
  const page = mergePageLayout(mergePageLayout(defaultPageLayout(), preset.page), project?.page ?? {});
  const styles = mergeStyles(DEFAULT_STYLES, preset.styles, project?.styles);
  return { preset, page, styles };
}

/* ── built-in presets (Phase 8 plan, 8.4) ── */

const BUILTIN: LayoutPreset[] = [
  {
    id: 'thesis',
    nameAr: 'رسالة جامعية',
    descriptionAr: 'A4، تباعد ١٫٥، هامش تجليد، المقدمات بالأبجد، الفصول في صفحات فردية',
    category: 'academic',
    suggestedFor: ['thesis'],
    page: {
      margins: { top: 25, bottom: 25, inner: 35, outer: 25 },
      lineHeight: 1.5,
      chapterStart: 'odd',
      frontNumbering: 'abjad',
      bodyNumbering: 'arabic-indic',
      header: { start: '{chapter}' },
      footer: { center: '{page}' },
    },
  },
  {
    id: 'journal-article',
    nameAr: 'مقال محكّم',
    descriptionAr: 'A4، عمودان اختياريان، ملخص عربي وإنجليزي، ترويسة بعنوان المقال',
    category: 'academic',
    suggestedFor: ['article'],
    page: {
      margins: { top: 22, bottom: 22, inner: 20, outer: 20 },
      fontSize: 11,
      lineHeight: 1.35,
      header: { start: '{title}', end: '{page}' },
      footer: {},
    },
  },
  {
    id: 'modern-book',
    nameAr: 'كتاب حديث',
    descriptionAr: '١٧×٢٤ سم، هوامش متقابلة، صفحات افتتاح الفصول، ترويسة بعنوان الكتاب والفصل',
    category: 'book',
    suggestedFor: ['book'],
    page: {
      width: 170,
      height: 240,
      mirrored: true,
      margins: { top: 20, bottom: 22, inner: 22, outer: 16 },
      fontSize: 11.5,
      lineHeight: 1.55,
      chapterStart: 'odd',
      header: { start: '{title}', end: '{chapter}' },
      footer: { center: '{page}' },
    },
  },
  {
    id: 'lecture-notes',
    nameAr: 'مذكرة دراسية',
    descriptionAr: 'A4 بهامش خارجي عريض للملاحظات، صناديق للنظريات والتعريفات',
    category: 'academic',
    suggestedFor: ['lecture'],
    page: {
      margins: { top: 20, bottom: 20, inner: 18, outer: 45 },
      lineHeight: 1.45,
      header: { start: '{chapter}', end: '{page}' },
      footer: {},
      regions: [{ role: 'margin', side: 'outer', share: 0.22 }],
    },
  },
  {
    id: 'matn',
    nameAr: 'متن',
    descriptionAr: 'نص مشكول بخط نسخ كبير، تباعد واسع، توسيط، إطار للصفحة',
    category: 'classical',
    page: {
      width: 170,
      height: 240,
      margins: { top: 25, bottom: 25, inner: 25, outer: 25 },
      fontSize: 15,
      lineHeight: 2.1,
      footer: { center: '{page}' },
    },
    styles: [{ name: 'متن', kind: 'paragraph', labelAr: 'متن', size: 1.1, align: 'center', lineHeight: 2.2, spaceAfter: 0.5 }],
  },
  {
    id: 'sharh-mamzouj',
    nameAr: 'شرح ممزوج',
    descriptionAr: 'المتن يجري داخل الشرح بالأحمر أو العريض بين قوسين',
    category: 'classical',
    suggestedFor: ['classical-book'],
    page: {
      width: 170,
      height: 240,
      mirrored: true,
      margins: { top: 22, bottom: 22, inner: 22, outer: 18 },
      fontSize: 13,
      lineHeight: 1.9,
      header: { center: '{chapter}' },
      footer: { center: '{page}' },
    },
  },
  {
    id: 'sharh-separated',
    nameAr: 'شرح منفصل',
    descriptionAr: 'المتن في أعلى الصفحة، والشرح تحته بعد خط فاصل',
    category: 'classical',
    page: {
      width: 170,
      height: 240,
      mirrored: true,
      margins: { top: 22, bottom: 22, inner: 22, outer: 18 },
      fontSize: 13,
      lineHeight: 1.85,
      footer: { center: '{page}' },
      regions: [
        { role: 'main', style: 'متن', share: 0.3 },
        { role: 'commentary', style: 'شرح', share: 0.7, rule: true },
      ],
    },
  },
  {
    id: 'hashiya',
    nameAr: 'حاشية',
    descriptionAr: 'الصفحة التقليدية: الأصل في الوسط والحاشية تحيط به في الهوامش',
    category: 'classical',
    page: {
      width: 210,
      height: 297,
      margins: { top: 18, bottom: 18, inner: 15, outer: 15 },
      fontSize: 13,
      lineHeight: 1.8,
      footer: { center: '{page}' },
      regions: [
        { role: 'main', style: 'شرح', share: 0.55 },
        { role: 'margin', style: 'حاشية', side: 'around', share: 0.45, rule: true },
      ],
    },
  },
  {
    id: 'tahqiq',
    nameAr: 'تحقيق',
    descriptionAr: 'نص محقق مع أرقام الأسطر وعلامات أوراق المخطوط وحاشيتين: الفروق ثم التعليقات',
    category: 'classical',
    page: {
      width: 170,
      height: 240,
      mirrored: true,
      margins: { top: 20, bottom: 20, inner: 22, outer: 20 },
      fontSize: 13,
      lineHeight: 1.8,
      header: { start: '{title}', end: '{chapter}' },
      footer: { center: '{page}' },
      regions: [
        { role: 'main', share: 0.7 },
        { role: 'apparatus', share: 0.15, rule: true },
        { role: 'notes', share: 0.15, rule: true },
      ],
    },
  },
  {
    id: 'tafsir',
    nameAr: 'تفسير ونص قرآني',
    descriptionAr: 'الآيات بين قوسين مزخرفين بلا كشيدة، والتفسير تحتها',
    category: 'classical',
    page: {
      width: 170,
      height: 240,
      mirrored: true,
      margins: { top: 22, bottom: 22, inner: 22, outer: 18 },
      fontSize: 13,
      lineHeight: 1.9,
      header: { center: '{chapter}' },
      footer: { center: '{page}' },
      regions: [
        { role: 'main', style: 'آية', share: 0.35 },
        { role: 'commentary', style: 'شرح', share: 0.65, rule: true },
      ],
    },
  },
  {
    id: 'diwan',
    nameAr: 'ديوان شعر',
    descriptionAr: 'أبيات بشطرين متوازيين في الوسط، عنوان القصيدة وبحرها',
    category: 'book',
    page: {
      width: 140,
      height: 210,
      mirrored: true,
      margins: { top: 20, bottom: 20, inner: 18, outer: 14 },
      fontSize: 13,
      lineHeight: 2,
      footer: { center: '{page}' },
    },
  },
  {
    id: 'booklet-a5',
    nameAr: 'كتيّب A5',
    descriptionAr: 'A5 بعمود واحد وخط كبير — للخطب والنشرات',
    category: 'other',
    page: {
      width: 148,
      height: 210,
      margins: { top: 15, bottom: 15, inner: 15, outer: 15 },
      fontSize: 13,
      lineHeight: 1.7,
      footer: { center: '{page}' },
    },
  },
];

let builtinsLoaded = false;

/** Register the built-in presets once (rejections are programming errors). */
export function ensureBuiltinLayouts(): void {
  if (builtinsLoaded) return;
  builtinsLoaded = true;
  for (const p of BUILTIN) {
    const errors = registerLayout(p);
    if (errors.length) console.error(`[layout] built-in preset ${p.id} rejected:`, errors);
  }
}

ensureBuiltinLayouts();
