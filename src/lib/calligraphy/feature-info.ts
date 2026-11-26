/**
 * Arabic descriptions for the OpenType feature tags a calligraphy font may
 * offer (CL12). The tags themselves come from the font (font-inspect.ts);
 * this table gives them a readable name and a hint, and flags the features
 * HarfBuzz applies by default. Pure data.
 */

export interface FeatureInfo {
  tag: string;
  labelAr: string;
  descriptionAr: string;
  /** Applied by the shaper even when the fence does not name it. */
  defaultOn: boolean;
  kind: 'ligature' | 'contextual' | 'stylistic' | 'alternate' | 'other';
}

const DEFAULT_ON = new Set(['liga', 'calt']);

const FIXED: Record<string, Omit<FeatureInfo, 'tag'>> = {
  liga: {
    labelAr: 'ربط الحروف',
    descriptionAr: 'يربط الحروف المتلاصقة في شكل واحد (مفعّل أصلًا في أغلب الخطوط).',
    defaultOn: true,
    kind: 'ligature',
  },
  dlig: {
    labelAr: 'ربط اختياري',
    descriptionAr: 'روابط زخرفية إضافية لا تُستعمل إلا عند تفعيلها.',
    defaultOn: false,
    kind: 'ligature',
  },
  calt: {
    labelAr: 'بدائل سياقية',
    descriptionAr: 'يبدّل شكل الحرف بحسب ما قبله وما بعده (مفعّل أصلًا).',
    defaultOn: true,
    kind: 'contextual',
  },
  jalt: {
    labelAr: 'بدائل الرقعة',
    descriptionAr: 'أشكال بديلة للسياق في خط الرقعة، تُستعمل للزخرفة لا للضبط.',
    defaultOn: false,
    kind: 'contextual',
  },
  salt: {
    labelAr: 'بديل الشكل',
    descriptionAr: 'يستبدل الحرف ببديل بديل اختياري من الخط.',
    defaultOn: false,
    kind: 'alternate',
  },
  swsh: {
    labelAr: 'زخرفة الكلمة',
    descriptionAr: 'يزخرف الكلمة كلها بامتدادات وأشكال احتفالية.',
    defaultOn: false,
    kind: 'stylistic',
  },
};

/** Information for a feature tag; ssXX/cvXX get a numbered Arabic label. */
export function featureInfo(tag: string): FeatureInfo {
  const fixed = FIXED[tag];
  if (fixed) return { tag, ...fixed, defaultOn: fixed.defaultOn || DEFAULT_ON.has(tag) };
  const ss = /^ss(\d{2})$/.exec(tag);
  if (ss) {
    return {
      tag,
      labelAr: `بديل أسلوبي ${Number(ss[1])}`,
      descriptionAr: 'مجموعة بدائل أسلوبية من تصميم الخط؛ تختلف من خط إلى آخر.',
      defaultOn: false,
      kind: 'stylistic',
    };
  }
  const cv = /^cv(\d{2})$/.exec(tag);
  if (cv) {
    return {
      tag,
      labelAr: `تنويع حرف ${Number(cv[1])}`,
      descriptionAr: 'شكل بديل لحرف بعينه؛ يعرضه الخط كتنويع مستقل.',
      defaultOn: false,
      kind: 'alternate',
    };
  }
  return {
    tag,
    labelAr: tag,
    descriptionAr: 'خاصية OpenType إضافية من الخط.',
    defaultOn: DEFAULT_ON.has(tag),
    kind: 'other',
  };
}

/** Does the shaper apply this tag when the fence does not name it? */
export function isDefaultOn(tag: string): boolean {
  return featureInfo(tag).defaultOn;
}

/** Group tags for the dialog: ligatures, stylistic sets, character variants, then others. */
export function featureGroups(tags: string[]): { key: FeatureInfo['kind']; tags: string[] }[] {
  const order: FeatureInfo['kind'][] = ['ligature', 'contextual', 'stylistic', 'alternate', 'other'];
  return order
    .map((key) => ({ key, tags: tags.filter((tag) => featureInfo(tag).kind === key) }))
    .filter((g) => g.tags.length > 0);
}
