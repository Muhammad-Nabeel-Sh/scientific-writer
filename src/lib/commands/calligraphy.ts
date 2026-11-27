/**
 * The ribbon's خط عربي tab (CL26): calligraphy commands that act directly.
 *
 * Each button does one thing to the panel at the caret (selected, or beside
 * the caret) — its font, layout, frame, ink, size, angle, preset, seal — or
 * inserts a panel, or saves one as a file. They are greyed out when there is
 * no panel to act on. Only the last button, «المحرر الكامل», opens the full
 * dialog, for what needs its canvas or lists (drawing, letter dragging,
 * Quran search, history, captions …).
 */
import { get } from 'svelte/store';
import { t } from '$lib/i18n';
import { activeDialog, editorApi, exportStatus, noteContent } from '$lib/stores';
import { wordProcessor } from '$lib/wysiwyg/store';
import { appMode, usesWordProcessor } from '$lib/modes';
import { listFonts } from '$lib/calligraphy/fonts';
import { ORNAMENTS } from '$lib/calligraphy/ornaments';
import { BUILTIN_PRESETS, applyPreset } from '$lib/calligraphy/presets';
import { SEAL_LABELS, SEAL_MODES, sealSpec, type SealMode } from '$lib/calligraphy/seal';
import { quranSource } from '$lib/calligraphy/quran-check';
import {
  DEFAULT_SPEC,
  LAYOUTS,
  NAMED_COLORS,
  calligraphyMarkdown,
  parseCalligraphy,
  serializeCalligraphy,
  type CalligraphyLayout,
  type CalligraphySpec,
} from '$lib/calligraphy/spec';
import type { MessageKey } from '$lib/i18n';
import type { AppCommand } from './registry';

const TAB = 'calligraphy' as const;
const wp = () => get(wordProcessor);
const editing = () => usesWordProcessor(get(appMode));

/** Text a new panel gets when nothing is selected (note content, not a UI label). */
const PLACEHOLDER_TEXT = 'نص اللوحة';

/* ── the panel at the caret ── */

function panel(): { content: string; pos: number } | null {
  return editing() ? wp()?.selectedCalligraphy() ?? null : null;
}
const hasPanel = () => !!panel();
function panelSpec(): CalligraphySpec | null {
  const p = panel();
  return p ? parseCalligraphy(p.content).spec : null;
}

/** Change the panel at the caret: one undo step, its other settings untouched. */
export function editPanel(change: (s: CalligraphySpec) => CalligraphySpec): boolean {
  const p = panel();
  const w = wp();
  if (!p || !w) return false;
  const next = serializeCalligraphy(change(parseCalligraphy(p.content).spec));
  return w.updateCalligraphy(p.pos, next);
}

function freshSpec(over: Partial<CalligraphySpec> = {}): CalligraphySpec {
  const base = parseCalligraphy('').spec;
  return { ...base, ...DEFAULT_SPEC, features: [], adjust: [], letters: [], marks: [], ornaments: [], strokes: [], draw: [], ...over } as CalligraphySpec;
}

/** Put a calligraphy fence at the caret, in whichever editor is showing. */
export function insertCalligraphyMarkdown(spec: CalligraphySpec): void {
  const md = '\n' + calligraphyMarkdown(spec) + '\n';
  const w = wp();
  if (editing() && w) w.insertMarkdown(md);
  else get(editorApi)?.insertAtCursor(md);
}

/** The selected text becomes the panel's text (and leaves the paragraph); else a placeholder. */
function takeText(): string {
  const w = wp();
  return (editing() && w?.takeSelectedText()) || PLACEHOLDER_TEXT;
}

/** The full dialog, on the panel at the caret or a new one. */
export function openCalligraphyEditor(): void {
  const p = panel();
  activeDialog.set({ id: 'calligraphy', content: p?.content, pos: p?.pos });
}

function notify(label: string, error = false): void {
  exportStatus.set(error ? { exporting: false, label: '', error: label } : { exporting: false, label });
  setTimeout(() => exportStatus.set({ exporting: false, label: '' }), 4000);
}

/* ── files ── */

async function panelSvg(): Promise<{ svg: string; width: number; height: number; name: string } | null> {
  const spec = panelSpec();
  if (!spec) return null;
  const [{ composeWhenReady }, { fileStemOf }] = await Promise.all([import('$lib/calligraphy/engine'), import('$lib/calligraphy/export-files')]);
  const c = await composeWhenReady(spec);
  if (!c?.svg) {
    notify(t('calligraphy.cannotDraw'), true);
    return null;
  }
  return { svg: c.svg, width: c.width, height: c.height, name: fileStemOf(spec.text || 'calligraphy') };
}

async function exportPanelSvg() {
  const p = await panelSvg();
  if (!p) return;
  const { downloadBlob } = await import('$lib/calligraphy/export-files');
  downloadBlob(new Blob([p.svg], { type: 'image/svg+xml;charset=utf-8' }), `${p.name}.svg`);
}

async function exportPanelPng() {
  const p = await panelSvg();
  if (!p) return;
  const { downloadBlob, svgToPng } = await import('$lib/calligraphy/export-files');
  const blob = await svgToPng(p.svg, 1600, Math.max(200, Math.round((1600 * p.height) / p.width)));
  if (blob) downloadBlob(blob, `${p.name}.png`);
  else notify(t('calligraphy.cannotDraw'), true);
}

async function copyPanelSvg() {
  const p = await panelSvg();
  if (!p) return;
  try {
    await navigator.clipboard.writeText(p.svg);
    notify(t('calligraphy.copied'));
  } catch {
    notify(t('calligraphy.copyFailed'), true);
  }
}

async function exportAllPanels() {
  const w = wp();
  const markdown = editing() && w ? (w.flush(), w.computeMarkdown()) : get(noteContent);
  const { exportAllCalligraphy } = await import('$lib/calligraphy/export-files');
  const count = await exportAllCalligraphy(markdown);
  notify(count ? t('calligraphy.exportedAll', { count }) : t('calligraphy.noCalligraphyBlocks'), !count);
}

/* ── labels ── */

const LAYOUT_LABEL: Record<CalligraphyLayout, MessageKey> = {
  line: 'calligraphy.layoutLine',
  stack: 'calligraphy.layoutStack',
  arc: 'calligraphy.layoutArc',
  circle: 'calligraphy.layoutCircle',
  mirror: 'calligraphy.layoutMirror',
  path: 'calligraphy.layoutPath',
  vertical: 'calligraphy.layoutVertical',
  poem: 'calligraphy.layoutPoem',
  lines: 'calligraphy.layoutLines',
  spiral: 'calligraphy.layoutSpiral',
  diamond: 'calligraphy.layoutDiamond',
};
const COLOR_LABEL: Record<string, MessageKey> = {
  text: 'calligraphy.colorText',
  accent: 'calligraphy.colorAccent',
  gold: 'calligraphy.colorGold',
  green: 'calligraphy.colorGreen',
  blue: 'calligraphy.colorBlue',
};
const PAPER = '#f6efe0';
const SHADOW = '#555555';

/* ── commands ── */

const base = (id: string, label: MessageKey, group: MessageKey, icon: string, keywords: string, run: () => void, extra: Partial<AppCommand> = {}): AppCommand => ({
  id,
  label,
  group,
  icon,
  keywords,
  tab: TAB,
  run,
  ...extra,
});

/** A command on the panel at the caret: greyed out without one. */
const onPanel = (id: string, label: MessageKey, group: MessageKey, icon: string, keywords: string, change: (s: CalligraphySpec) => CalligraphySpec, extra: Partial<AppCommand> = {}): AppCommand =>
  base(id, label, group, icon, keywords, () => void editPanel(change), { enabled: hasPanel, ...extra });

export function calligraphyCommands(): AppCommand[] {
  const G_PANEL: MessageKey = 'ribbon.gCalInsert';
  const G_FONT: MessageKey = 'ribbon.gCalFont';
  const G_LAYOUT: MessageKey = 'ribbon.gCalLayout';
  const G_INK: MessageKey = 'ribbon.gCalInk';
  const G_PRESETS: MessageKey = 'ribbon.gCalPresets';
  const G_EXPORT: MessageKey = 'ribbon.gCalExport';
  const G_EDITOR: MessageKey = 'ribbon.gCalEditor';

  const dividers = ORNAMENTS.filter((o) => o.kind === 'divider');
  const frames = ORNAMENTS.filter((o) => o.kind === 'frame');

  const dividerCmds = dividers.map((o) =>
    base(`calDivider-${o.id}`, 'ribbon.calligraphyDivider', G_PANEL, 'ornament', `divider ornament ${o.id} فاصل زخرفة ${o.labelAr}`, () => insertCalligraphyMarkdown(freshSpec({ size: 40, color: 'accent', frame: o.id, text: '' })), { hidden: true, text: o.labelAr }),
  );
  const sealCmds = SEAL_MODES.map((mode: SealMode) =>
    base(`calSeal-${mode}`, 'ribbon.calligraphySeal', G_PANEL, 'seal', `seal tughra stamp ${mode} ختم طغراء ${SEAL_LABELS[mode]}`, () => {
      // the panel at the caret becomes a seal; otherwise the selected text does
      if (!editPanel((s) => sealSpec(s.text, mode, s))) insertCalligraphyMarkdown(sealSpec(takeText(), mode, freshSpec()));
    }, { hidden: true, text: SEAL_LABELS[mode] }),
  );
  const colorCmds = Object.keys(NAMED_COLORS).map((c) =>
    onPanel(`calInk-${c}`, COLOR_LABEL[c] ?? 'calligraphy.color', G_INK, 'fontColor', `ink colour color حبر لون ${c}`, (s) => ({ ...s, color: c, color2: '', palette: [] }), {
      hidden: true,
      swatch: () => NAMED_COLORS[c],
      active: () => panelSpec()?.color === c,
    }),
  );

  return [
    /* لوحات */
    base('calligraphyNew', 'ribbon.calligraphyNew', G_PANEL, 'qalam', 'new calligraphy panel from selection لوحة جديدة من النص المحدد', () => insertCalligraphyMarkdown(freshSpec({ text: takeText() })), { large: true }),
    base('calligraphyBasmala', 'ribbon.calligraphyBasmala', G_PANEL, 'shapeText', 'basmala bismillah بسملة بسم الله', () =>
      insertCalligraphyMarkdown(freshSpec({ color: 'accent', frame: 'sarlawh', source: quranSource('الفاتحة', 1), text: 'بسم الله الرحمن الرحيم' })), { large: true }),
    base('calligraphyDivider', 'ribbon.calligraphyDivider', G_PANEL, 'ornament', 'ornament divider separator زخرفة فاصل مزخرف', () => dividerCmds[0].run(), { large: true, menu: dividerCmds.map((c) => c.id) }),
    base('calligraphySeal', 'ribbon.calligraphySeal', G_PANEL, 'seal', 'seal tughra stamp monogram ختم طغراء', () => sealCmds[0].run(), { large: true, menu: sealCmds.map((c) => c.id) }),
    ...dividerCmds,
    ...sealCmds,

    /* الخط */
    base('calligraphyFontBox', 'ribbon.calligraphyFont', G_FONT, 'styles', 'calligraphy font خط', () => openCalligraphyEditor(), {
      row: 1,
      enabled: hasPanel,
      select: {
        width: 150,
        options: () => listFonts().map((f) => [f.id, f.labelAr] as [string, string]),
        value: () => panelSpec()?.font ?? '',
        choose: (id) => void editPanel((s) => ({ ...s, font: id, features: [], variations: {} })),
      },
    }),
    onPanel('calligraphyBigger', 'ribbon.calligraphyBigger', G_FONT, 'growFont', 'bigger larger size أكبر حجم', (s) => ({ ...s, size: Math.min(100, s.size + 10) }), { row: 2 }),
    onPanel('calligraphySmaller', 'ribbon.calligraphySmaller', G_FONT, 'shrinkFont', 'smaller size أصغر حجم', (s) => ({ ...s, size: Math.max(10, s.size - 10) }), { row: 2 }),
    onPanel('calligraphyBold', 'ribbon.calligraphyBold', G_FONT, 'bold', 'bold weight عريض وزن', (s) => ({ ...s, weight: s.weight >= 600 ? 400 : 700 }), {
      row: 2,
      active: () => (panelSpec()?.weight ?? 400) >= 600,
    }),
    base('importFont', 'ribbon.importFont', G_FONT, 'import', 'font import workspace ttf otf خط استيراد إضافة', () => activeDialog.set({ id: 'fontImport' }), { row: 2 }),

    /* الترتيب */
    base('calligraphyLayoutBox', 'ribbon.calligraphyLayout', G_LAYOUT, 'shapeText', 'layout arrangement arc circle stack ترتيب قوس دائرة طبقات', () => openCalligraphyEditor(), {
      row: 1,
      enabled: hasPanel,
      select: {
        width: 120,
        options: () => LAYOUTS.map((l) => [l, t(LAYOUT_LABEL[l])] as [string, string]),
        value: () => panelSpec()?.layout ?? '',
        choose: (l) => void editPanel((s) => ({ ...s, layout: l as CalligraphyLayout })),
      },
    }),
    onPanel('calligraphyRotateLeft', 'ribbon.calligraphyRotateLeft', G_LAYOUT, 'rotateLeft', 'rotate turn left تدوير يسار', (s) => ({ ...s, angle: Math.max(-360, s.angle - 15) }), { row: 2 }),
    onPanel('calligraphyRotateRight', 'ribbon.calligraphyRotateRight', G_LAYOUT, 'rotateRight', 'rotate turn right تدوير يمين', (s) => ({ ...s, angle: Math.min(360, s.angle + 15) }), { row: 2 }),
    onPanel('calligraphyResetAdjust', 'ribbon.calligraphyResetAdjust', G_LAYOUT, 'eraser', 'reset adjustments letters words إلغاء الضبط', (s) => ({ ...s, adjust: [], letters: [], marks: [], angle: 0 }), { row: 2 }),

    /* الزخرفة والحبر */
    base('calligraphyFrameBox', 'ribbon.calligraphyFrame', G_INK, 'frame', 'frame ornament border cartouche إطار زخرفة سرلوح', () => openCalligraphyEditor(), {
      row: 1,
      enabled: hasPanel,
      select: {
        width: 140,
        options: () => [['', t('calligraphy.frameNone')] as [string, string], ...frames.map((o) => [o.id, o.labelAr] as [string, string])],
        value: () => panelSpec()?.frame ?? '',
        choose: (id) => void editPanel((s) => ({ ...s, frame: id })),
      },
    }),
    onPanel('calligraphyInk', 'ribbon.calligraphyInk', G_INK, 'fontColor', 'ink colour color حبر لون', (s) => s, { row: 2, menu: colorCmds.map((c) => c.id) }),
    ...colorCmds,
    onPanel('calligraphyPaper', 'ribbon.calligraphyPaper', G_INK, 'page', 'paper background wash ورق خلفية', (s) => ({ ...s, background: s.background ? '' : PAPER }), {
      row: 2,
      active: () => !!panelSpec()?.background,
    }),
    onPanel('calligraphyShadow', 'ribbon.calligraphyShadow', G_INK, 'contrast', 'shadow ظل', (s) => ({ ...s, shadowColor: s.shadowColor ? '' : SHADOW }), {
      row: 2,
      active: () => !!panelSpec()?.shadowColor,
    }),

    /* القوالب */
    base('calligraphyPresetBox', 'ribbon.calligraphyPresets', G_PRESETS, 'library', 'presets styles gallery قوالب جاهزة', () => openCalligraphyEditor(), {
      row: 1,
      select: {
        width: 150,
        options: () => [['', t('ribbon.calligraphyPresetPick')] as [string, string], ...BUILTIN_PRESETS.map((p) => [p.id, p.nameAr] as [string, string])],
        value: () => '',
        // the panel at the caret takes the preset's look; with none, the preset is inserted whole
        choose: (id) => {
          const preset = BUILTIN_PRESETS.find((p) => p.id === id);
          if (!preset) return;
          if (!editPanel((s) => applyPreset(s, preset, 'look'))) insertCalligraphyMarkdown(applyPreset(freshSpec(), preset, 'all'));
        },
      },
    }),

    /* تصدير */
    base('calligraphyExportSvg', 'ribbon.calligraphyExportSvg', G_EXPORT, 'image', 'export svg تصدير صورة متجهة', () => void exportPanelSvg(), { row: 1, enabled: hasPanel }),
    base('calligraphyExportPng', 'ribbon.calligraphyExportPng', G_EXPORT, 'exportAll', 'export png image تصدير صورة', () => void exportPanelPng(), { row: 1, enabled: hasPanel }),
    base('calligraphyCopySvg', 'ribbon.calligraphyCopySvg', G_EXPORT, 'copy', 'copy svg clipboard نسخ', () => void copyPanelSvg(), { row: 2, enabled: hasPanel }),
    base('calligraphyExportAll', 'ribbon.calligraphyExportAll', G_EXPORT, 'fileText', 'export all panels svg تصدير كل اللوحات', () => void exportAllPanels(), { row: 2 }),

    /* المحرر الكامل: the one button that opens the dialog */
    base('calligraphy', 'ribbon.calligraphyEditor', G_EDITOR, 'editorFull', 'calligraphy editor dialog full draw brush quran history محرر اللوحة الكامل رسم', () => openCalligraphyEditor(), { large: true }),
  ];
}
