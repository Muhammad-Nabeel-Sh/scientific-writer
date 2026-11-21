/**
 * The diacritics and Quranic marks palette's catalogue (DiacriticDialog).
 * `char` is what is inserted; `desc` is shown when the mark is focused.
 */
export interface Diacritic {
  char: string;
  name: string;
  desc?: string;
}

export interface DiacriticGroup {
  id: string;
  name: string;
  items: Diacritic[];
}

export const DIACRITIC_GROUPS: DiacriticGroup[] = [
  {
    id: 'harakat',
    name: 'الحركات الأساسية',
    items: [
      { char: '\u064E', name: 'فتحة', desc: 'الفتحة العادية' },
      { char: '\u064F', name: 'ضمة', desc: 'الضمة العادية' },
      { char: '\u0650', name: 'كسرة', desc: 'الكسرة العادية' },
    ],
  },
  {
    id: 'sukun',
    name: 'علامات السكون والتشديد والقلب',
    items: [
      { char: '\u0652', name: 'سكون' },
      { char: '\u06E1', name: 'السكون القرآني', desc: 'السكون القرآني (رأس خاء خالية من النقط)' },
      { char: '\u0651', name: 'شدة' },
      { char: '\u06E2', name: 'قلب', desc: 'الميم الصغيرة فوق الحرف (علامة الإقلاب)' },
      { char: '\u0651\u064E', name: 'شدة فتحة' },
      { char: '\u0651\u064F', name: 'شدة ضمة' },
      { char: '\u0651\u0650', name: 'شدة كسرة' },
    ],
  },
  {
    id: 'tanwin',
    name: 'التنوين',
    items: [
      { char: '\u064B', name: 'تنوين فتح', desc: 'تنوين الفتح المتراكب (الإظهار)' },
      { char: '\u064C', name: 'تنوين ضم', desc: 'تنوين الضم المتراكب (الإظهار)' },
      { char: '\u064D', name: 'تنوين كسر', desc: 'تنوين الكسر المتراكب (الإظهار)' },
      { char: '\u08F0', name: 'تنوين فتح', desc: 'تنوين الفتح المتتابع (الإخفاء/الإدغام)' },
      { char: '\u08F1', name: 'تنوين ضم', desc: 'تنوين الضم المتتابع (الإخفاء/الإدغام)' },
      { char: '\u08F2', name: 'تنوين كسر', desc: 'تنوين الكسر المتتابع (الإخفاء/الإدغام)' },
    ],
  },
  {
    id: 'madd',
    name: 'علامات الزيادة والحذف والمد',
    items: [
      { char: '\u06DF', name: 'الصفر المستدير', desc: 'الصفر المستدير (الحرف الزائد مطلقاً)' },
      { char: '\u06E0', name: 'الصفر المستطيل', desc: 'الصفر المستطيل القائم (الزيادة وصلاً لا وقفاً)' },
      { char: '\u0670', name: 'الألف الخنجرية', desc: 'الألف الخنجرية (الحرف الزائد المُحَدَّد)' },
      { char: '\u06E5', name: 'الواو الصغيرة', desc: 'الواو الصغيرة (علامة مد صغرى)' },
      { char: '\u06E6', name: 'الياء الصغيرة', desc: 'الياء الصغيرة (علامة مد صغرى)' },
      { char: '\u06E8', name: 'النون الصغيرة', desc: 'النون الصغيرة المرتفعة' },
      { char: '\u0653', name: 'المد الطويل', desc: 'علامة المد الطويل (المطّة فوق الحرف)' },
      { char: '\u0671', name: 'همزة الوصل', desc: 'همزة الوصل (توضع فوق الألف)' },
    ],
  },
  {
    id: 'hamza',
    name: 'الهمزات',
    items: [
      { char: '\u0621', name: 'همزة' },
      { char: '\u0623', name: 'أ' },
      { char: '\u0625', name: 'إ' },
      { char: '\u0622', name: 'آ' },
      { char: '\u0624', name: 'ؤ' },
      { char: '\u0626', name: 'ئ' },
    ],
  },
  {
    id: 'special',
    name: 'علامات خاصة',
    items: [
      { char: '\u0671', name: 'وصلة' },
      { char: '\u0640', name: 'تطويل' },
      { char: '\u060C', name: 'فاصلة' },
      { char: '\u061B', name: 'فاصلة منقوطة' },
      { char: '\u061F', name: 'استفهام' },
      { char: '\u0614', name: 'التصحيح', desc: 'توضع فوق الكلمة الملحقة أو المصححة في الهامش لتدل على أن هذه الرواية صحيحة وثابتة' },
      { char: '\u062D', name: 'التحويل', desc: 'حاء مهملة مفردة تُستعمل عند الانتقال من سند إلى سند آخر في الحديث' },
    ],
  },
  {
    id: 'quran',
    name: 'علامات قرآنية',
    items: [
      { char: '\u06DD', name: 'نهاية آية' },
      { char: '\u06DE', name: 'بداية حزب' },
      { char: '\u06E9', name: 'علامة سجدة' },
    ],
  },
  {
    id: 'waqf',
    name: 'الوقف',
    items: [
      { char: '\u06D6', name: 'صلي', desc: 'تفيد بأن الوصل أولى مع جواز الوقف' },
      { char: '\u06D7', name: 'قلي', desc: 'تفيد بأن الوقف أولى مع جواز الوصل' },
      { char: '\u06DA', name: 'ج', desc: 'تفيد جواز الوقف' },
      { char: '\u06DB', name: 'النقط المثلثة', desc: 'تعانق الوقف يفيد جواز الوقف بأحد الموضعين وليس في كليهما' },
      { char: '\u06D8', name: 'لزوم الوقف' },
      { char: '\u06D9', name: 'النهي عن الوقف' },
      { char: '\u25CA', name: 'الإمالة / الإشمام', desc: 'المعين خالي الوسط (الإمالة / الإشمام)' },
      { char: '\u08E2', name: 'التسهيل', desc: 'النقطة المستديرة المسدودة (التسهيل)' },
      { char: '\u06EA', name: 'وقف منخفض' },
      { char: '\u06EB', name: 'وقف مرتفع' },
    ],
  },
  {
    id: 'salawat',
    name: 'بسملة وصلوات',
    items: [
      { char: '\uFDFD', name: 'بسملة' },
      { char: '\uFDFB', name: 'جل جلاله' },
      { char: '\uFDFA', name: 'صلى الله عليه وسلم' },
      { char: '\uFDF4', name: 'محمد' },
    ],
  },
];

/** A combining mark (shown on a dotted circle so it can be seen alone). */
export const isCombining = (s: string) => /^\p{M}+$/u.test(s);

/** Code points of a mark, as U+064E. */
export const codePoints = (s: string) =>
  [...s].map((c) => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ');

