/**
 * The app's commands, in one registry (U2, U6): the ribbon draws its tabs from
 * it and the command palette searches it, so every command is reachable both
 * ways and is described once. Commands act through the word processor
 * ($wordProcessor), the dialog host (activeDialog) and window events the
 * panels listen to — never by touching another component's DOM.
 */
import { get } from 'svelte/store';
import { t, type MessageKey } from '$lib/i18n';
import { activeDialog, activeNoteId, editorApi, type EditorDialog } from '$lib/stores';
import { calligraphyMarkdown, DEFAULT_SPEC } from '$lib/calligraphy/spec';
import { wordProcessor, wpInfo, inspectorTab, type InspectorTab } from '$lib/wysiwyg/store';
import { suggestMode } from '$lib/review/review-workspace';
import { focusWriting } from '$lib/writer';
import { appMode, usesWordProcessor, type AppMode } from '$lib/modes';
import { REFERENCES_ID } from '$lib/note-saver';
import { pagedMode, layoutWindows, toggleLayout } from '$lib/publish/store';
import { bookMode } from '$lib/publish/book';
import { zoomBy, zoomReset, toggleTheme } from '$lib/ui/view-settings';

export type RibbonTab = 'home' | 'insert' | 'publish' | 'references' | 'review' | 'view' | 'table';

export const RIBBON_TABS: [RibbonTab, MessageKey][] = [
  ['home', 'ribbon.home'],
  ['insert', 'ribbon.insert'],
  ['references', 'ribbon.references'],
  ['review', 'ribbon.review'],
  ['view', 'ribbon.view'],
  ['publish', 'ribbon.publish'],
];

export interface AppCommand {
  id: string;
  label: MessageKey;
  /** Extra words the palette matches (English names, synonyms). */
  keywords: string;
  tab: RibbonTab;
  group: MessageKey;
  icon: string;
  keys?: string;
  run(): void;
  /** Drawn as pressed. */
  active?(): boolean;
}

const wp = () => get(wordProcessor);
const dialog = (id: string) => () => activeDialog.set({ id } as EditorDialog);
const inspector = (tab: InspectorTab) => () => inspectorTab.set(get(inspectorTab) === tab ? null : tab);
const view = (mode: AppMode) => () => window.dispatchEvent(new CustomEvent('sw-view', { detail: { mode } }));
const emit = (name: string, detail?: unknown) => () => window.dispatchEvent(new CustomEvent(name, { detail }));
const inTable = () => !!get(wpInfo)?.inTable;

/** An ornamental divider (CL8): a calligraphy block that is only an ornament. */
function insertOrnamentDivider() {
  const md = '\n' + calligraphyMarkdown({ ...DEFAULT_SPEC, features: [], adjust: [], size: 40, color: 'accent', frame: 'divider-star', text: '' }) + '\n';
  const w = wp();
  if (usesWordProcessor(get(appMode)) && w) w.insertMarkdown(md);
  else get(editorApi)?.insertAtCursor(md);
}

export function appCommands(): AppCommand[] {
  const cmds: AppCommand[] = [
    /* الرئيسية */
    { id: 'undo', label: 'wp.undo', keywords: 'undo تراجع', tab: 'home', group: 'ribbon.gEdit', icon: 'undo', keys: 'Ctrl+Z', run: () => wp()?.undo() },
    { id: 'redo', label: 'wp.redo', keywords: 'redo إعادة', tab: 'home', group: 'ribbon.gEdit', icon: 'redo', keys: 'Ctrl+Y', run: () => wp()?.redo() },
    { id: 'bold', label: 'wp.bold', keywords: 'bold strong عريض', tab: 'home', group: 'ribbon.gFont', icon: 'bold', keys: 'Ctrl+B', run: () => wp()?.toggleMark('strong'), active: () => !!get(wpInfo)?.strong },
    { id: 'italic', label: 'wp.italic', keywords: 'italic emphasis مائل', tab: 'home', group: 'ribbon.gFont', icon: 'italic', keys: 'Ctrl+I', run: () => wp()?.toggleMark('em'), active: () => !!get(wpInfo)?.em },
    { id: 'underline', label: 'wp.underline', keywords: 'underline تسطير خط تحت', tab: 'home', group: 'ribbon.gFont', icon: 'underline', keys: 'Ctrl+U', run: () => wp()?.toggleUnderline(), active: () => !!get(wpInfo)?.underline },
    { id: 'strike', label: 'wp.strike', keywords: 'strike strikethrough يتوسطه', tab: 'home', group: 'ribbon.gFont', icon: 'strike', run: () => wp()?.toggleMark('strike'), active: () => !!get(wpInfo)?.strike },
    { id: 'clear', label: 'wp.clear', keywords: 'clear formatting إزالة التنسيق', tab: 'home', group: 'ribbon.gFont', icon: 'eraser', keys: 'Ctrl+Space', run: () => wp()?.clearFormatting() },
    { id: 'bullets', label: 'wp.bullets', keywords: 'bullets list نقطية قائمة', tab: 'home', group: 'ribbon.gParagraph', icon: 'list', run: () => wp()?.toggleList('bullet'), active: () => get(wpInfo)?.list === 'bullet' },
    { id: 'numbers', label: 'wp.numbers', keywords: 'numbered list مرقمة ترقيم', tab: 'home', group: 'ribbon.gParagraph', icon: 'listOrdered', run: () => wp()?.toggleList('ordered'), active: () => get(wpInfo)?.list === 'ordered' },
    { id: 'alignStart', label: 'ribbon.alignStart', keywords: 'align right محاذاة يمين', tab: 'home', group: 'ribbon.gParagraph', icon: 'alignStart', run: () => wp()?.setAlignment(get(wpInfo)?.alignment === 'محاذاة-يمين' ? null : 'محاذاة-يمين'), active: () => get(wpInfo)?.alignment === 'محاذاة-يمين' },
    { id: 'alignCenter', label: 'ribbon.alignCenter', keywords: 'align center توسيط', tab: 'home', group: 'ribbon.gParagraph', icon: 'alignCenter', keys: 'Ctrl+E', run: () => wp()?.setAlignment(get(wpInfo)?.alignment === 'توسيط' ? null : 'توسيط'), active: () => get(wpInfo)?.alignment === 'توسيط' },
    { id: 'alignEnd', label: 'ribbon.alignEnd', keywords: 'align left محاذاة يسار', tab: 'home', group: 'ribbon.gParagraph', icon: 'alignEnd', run: () => wp()?.setAlignment(get(wpInfo)?.alignment === 'محاذاة-يسار' ? null : 'محاذاة-يسار'), active: () => get(wpInfo)?.alignment === 'محاذاة-يسار' },
    { id: 'justify', label: 'ribbon.justify', keywords: 'justify ضبط', tab: 'home', group: 'ribbon.gParagraph', icon: 'justify', keys: 'Ctrl+J', run: () => wp()?.setAlignment(get(wpInfo)?.alignment === 'ضبط' ? null : 'ضبط'), active: () => get(wpInfo)?.alignment === 'ضبط' },
    { id: 'paragraphFormat', label: 'ribbon.paragraphFormat', keywords: 'paragraph spacing line spacing indent تنسيق الفقرة تباعد مسافة بادئة', tab: 'home', group: 'ribbon.gParagraph', icon: 'paragraph', run: emit('sw-paragraph-format') },
    { id: 'painter', label: 'ribbon.painter', keywords: 'format painter نسخ التنسيق فرشاة', tab: 'home', group: 'ribbon.gFont', icon: 'brush', run: () => wp()?.togglePainter(), active: () => !!get(wpInfo)?.painting },
    { id: 'find', label: 'find.ribbon', keywords: 'find replace search بحث استبدال', tab: 'home', group: 'ribbon.gEdit', icon: 'findReplace', keys: 'Ctrl+H', run: emit('sw-find', { replace: true }) },
    { id: 'styles', label: 'sidePanel.styles', keywords: 'styles أنماط', tab: 'home', group: 'ribbon.gStyles', icon: 'styles', run: inspector('styles'), active: () => get(inspectorTab) === 'styles' },

    /* إدراج */
    { id: 'table', label: 'wp.insertTable', keywords: 'table جدول', tab: 'insert', group: 'ribbon.gTables', icon: 'table', keys: 'Ctrl+T', run: () => wp()?.insertTable() },
    { id: 'math', label: 'wp.insertMath', keywords: 'equation math formula معادلة رياضيات', tab: 'insert', group: 'ribbon.gMath', icon: 'sigma', keys: 'Ctrl+M', run: () => wp()?.insertMath() },
    { id: 'displayMath', label: 'ribbon.displayMath', keywords: 'display equation block معادلة مستقلة', tab: 'insert', group: 'ribbon.gMath', icon: 'integral', run: () => wp()?.insertDisplayMath() },
    { id: 'equationDialog', label: 'ribbon.equationDialog', keywords: 'equation editor gallery محرر المعادلات', tab: 'insert', group: 'ribbon.gMath', icon: 'sigmaDialog', run: dialog('equation') },
    { id: 'calligraphy', label: 'ribbon.calligraphy', keywords: 'calligraphy basmala khatt lawha خط لوحة بسملة ثلث رقعة كوفي نستعليق', tab: 'insert', group: 'ribbon.gCalligraphy', icon: 'qalam', run: dialog('calligraphy') },
    { id: 'calligraphyDivider', label: 'ribbon.calligraphyDivider', keywords: 'ornament divider separator زخرفة فاصل مزخرف نجمة', tab: 'insert', group: 'ribbon.gCalligraphy', icon: 'ornament', run: () => insertOrnamentDivider() },
    { id: 'quran', label: 'slash.quran', keywords: 'quran ayah verse قرآن آية', tab: 'insert', group: 'ribbon.gSources', icon: 'book', run: dialog('quran') },
    { id: 'hadith', label: 'slash.hadith', keywords: 'hadith حديث', tab: 'insert', group: 'ribbon.gSources', icon: 'quote', run: dialog('hadith') },
    { id: 'poem', label: 'slash.poetry', keywords: 'poem poetry verse شعر قصيدة بيت', tab: 'insert', group: 'ribbon.gSources', icon: 'feather', run: () => wp()?.insertPoem() },
    { id: 'dictionary', label: 'slash.dictionary', keywords: 'dictionary lexicon قاموس معجم', tab: 'insert', group: 'ribbon.gSources', icon: 'dictionary', run: dialog('dictionary') },
    { id: 'footnote', label: 'ribbon.footnote', keywords: 'footnote حاشية', tab: 'insert', group: 'ribbon.gNotes', icon: 'footnote', keys: 'Ctrl+Alt+F', run: () => wp()?.insertFootnote() },
    { id: 'pagebreak', label: 'document.insertPageBreak', keywords: 'page break فاصل صفحة', tab: 'insert', group: 'ribbon.gPages', icon: 'pageBreak', keys: 'Ctrl+Enter', run: () => wp()?.insertPageBreak() },
    { id: 'divider', label: 'slash.divider', keywords: 'divider rule line فاصل خط', tab: 'insert', group: 'ribbon.gPages', icon: 'divider', run: () => wp()?.insertDivider() },
    { id: 'environment', label: 'ribbon.environment', keywords: 'theorem definition environment نظرية تعريف بيئة', tab: 'insert', group: 'ribbon.gBlocks', icon: 'box', run: dialog('environment') },
    { id: 'code', label: 'ribbon.code', keywords: 'code برمجة شيفرة', tab: 'insert', group: 'ribbon.gBlocks', icon: 'code', run: dialog('code') },
    { id: 'date', label: 'slash.date', keywords: 'date hijri تاريخ هجري', tab: 'insert', group: 'ribbon.gText', icon: 'calendar', run: dialog('date') },
    { id: 'tafqit', label: 'slash.tafqit', keywords: 'number words تفقيط', tab: 'insert', group: 'ribbon.gText', icon: 'hash', run: dialog('tafqit') },
    { id: 'diacritic', label: 'slash.diacritic', keywords: 'diacritics tashkeel تشكيل', tab: 'insert', group: 'ribbon.gText', icon: 'diacritic', run: dialog('diacritic') },
    { id: 'image', label: 'ribbon.image', keywords: 'image picture figure صورة شكل', tab: 'insert', group: 'ribbon.gBlocks', icon: 'image', run: emit('sw-assets') },

    /* نشر (the Publish tab is the paged view, U2 redesign) */
    { id: 'columns1', label: 'columns.one', keywords: 'one column عمود واحد', tab: 'insert', group: 'columns.group', icon: 'col1', run: () => wp()?.setColumns(1) },
    { id: 'columns2', label: 'columns.two', keywords: 'two columns عمودان', tab: 'insert', group: 'columns.group', icon: 'col2', run: () => wp()?.setColumns(2) },
    { id: 'columns3', label: 'columns.three', keywords: 'three columns ثلاثة أعمدة', tab: 'insert', group: 'columns.group', icon: 'col3', run: () => wp()?.setColumns(3) },
    { id: 'presets', label: 'layoutWindows.presets', keywords: 'layout presets template تخطيط جاهز قالب', tab: 'publish', group: 'ribbon.gPage', icon: 'layout', run: () => toggleLayout('presets'), active: () => get(layoutWindows).includes('presets') },
    { id: 'pageSetup', label: 'layoutWindows.page', keywords: 'page setup size margins إعداد الصفحة مقاس هوامش', tab: 'publish', group: 'ribbon.gPage', icon: 'page', run: () => toggleLayout('page'), active: () => get(layoutWindows).includes('page') },
    { id: 'headersFooters', label: 'headers.ribbon', keywords: 'header footer page numbers رأس تذييل ترقيم الصفحات', tab: 'publish', group: 'ribbon.gPage', icon: 'headerFooter', run: () => toggleLayout('headers'), active: () => get(layoutWindows).includes('headers') },
    { id: 'titlePage', label: 'layoutWindows.title', keywords: 'title page cover صفحة العنوان الغلاف', tab: 'publish', group: 'ribbon.gPage', icon: 'info', run: () => toggleLayout('title'), active: () => get(layoutWindows).includes('title') },
    { id: 'preflight', label: 'ribbon.preflight', keywords: 'preflight check before printing فحص قبل النشر', tab: 'publish', group: 'ribbon.gPage', icon: 'preflight', run: () => toggleLayout('preflight'), active: () => get(layoutWindows).includes('preflight') },
    { id: 'wholeBook', label: 'ribbon.wholeBook', keywords: 'whole book thesis all chapters الكتاب كامل الرسالة كل الفصول', tab: 'publish', group: 'ribbon.gPagesView', icon: 'book', run: () => bookMode.set(!get(bookMode)), active: () => get(bookMode) },
    { id: 'single', label: 'publish.single', keywords: 'single page صفحة واحدة', tab: 'publish', group: 'ribbon.gPagesView', icon: 'page', run: () => pagedMode.set('pages'), active: () => get(pagedMode) === 'pages' },
    { id: 'spreads', label: 'publish.spreads', keywords: 'spreads facing pages صفحتان متقابلتان', tab: 'publish', group: 'ribbon.gPagesView', icon: 'spread', run: () => pagedMode.set('spreads'), active: () => get(pagedMode) === 'spreads' },
    { id: 'bookFlip', label: 'ribbon.bookFlip', keywords: 'book flip leaf page turn كتاب تقليب الصفحات', tab: 'publish', group: 'ribbon.gPagesView', icon: 'bookFlip', run: () => pagedMode.set('book'), active: () => get(pagedMode) === 'book' },
    { id: 'thumbs', label: 'publish.thumbs', keywords: 'thumbnails مصغرات', tab: 'publish', group: 'ribbon.gPagesView', icon: 'layout', run: () => pagedMode.set('thumbs'), active: () => get(pagedMode) === 'thumbs' },
    { id: 'print', label: 'ribbon.print', keywords: 'print pdf طباعة', tab: 'publish', group: 'ribbon.gOutput', icon: 'printer', run: () => (get(appMode) === 'publish' ? emit('sw-paged-print')() : emit('sw-export', 'pdf')()) },
    { id: 'exportWord', label: 'ribbon.exportWord', keywords: 'export word docx تصدير وورد', tab: 'publish', group: 'ribbon.gOutput', icon: 'fileText', run: emit('sw-export', 'docx') },
    { id: 'exportLatex', label: 'ribbon.exportLatex', keywords: 'export latex تصدير لاتك', tab: 'publish', group: 'ribbon.gOutput', icon: 'fileTex', run: emit('sw-export', 'latex') },
    { id: 'exportMarkdown', label: 'fileMenu.exportMarkdown', keywords: 'export markdown md تصدير ماركداون', tab: 'publish', group: 'ribbon.gOutput', icon: 'markdown', run: emit('sw-export', 'markdown') },
    { id: 'noteFormat', label: 'fileMenu.convert', keywords: 'convert migrate format documents markdown تحويل صيغة', tab: 'view', group: 'ribbon.gShow', icon: 'fileType', run: emit('open-migration') },
    { id: 'about', label: 'fileMenu.about', keywords: 'about version حول', tab: 'view', group: 'ribbon.gShow', icon: 'info', run: emit('sw-about') },
    { id: 'exportTypst', label: 'ribbon.exportTypst', keywords: 'export typst تصدير', tab: 'publish', group: 'ribbon.gOutput', icon: 'fileType', run: emit('sw-export', 'typst') },

    /* مراجع */
    { id: 'citation', label: 'ribbon.citation', keywords: 'cite citation reference استشهاد مرجع', tab: 'references', group: 'ribbon.gCitations', icon: 'at', run: dialog('citation') },
    { id: 'xref', label: 'ribbon.crossRef', keywords: 'cross reference إحالة', tab: 'references', group: 'ribbon.gCitations', icon: 'xref', run: () => wp()?.pickRef() },
    { id: 'referencesPanel', label: 'inspector.references', keywords: 'references bibliography مراجع', tab: 'references', group: 'ribbon.gBibliography', icon: 'library', run: inspector('references'), active: () => get(inspectorTab) === 'references' },
    { id: 'bibFile', label: 'ribbon.bibFile', keywords: 'bib bibtex ملف المراجع', tab: 'references', group: 'ribbon.gBibliography', icon: 'fileBib', run: () => activeNoteId.set(REFERENCES_ID) },

    /* مراجعة */
    { id: 'reviewView', label: 'modes.review', keywords: 'review مراجعة', tab: 'review', group: 'ribbon.gTracking', icon: 'pen', run: view('review'), active: () => get(appMode) === 'review' },
    { id: 'suggest', label: 'review.suggestMode', keywords: 'track changes suggest تتبع التغييرات اقتراح', tab: 'review', group: 'ribbon.gTracking', icon: 'plusMinus', run: () => suggestMode.set(!get(suggestMode)), active: () => get(suggestMode) },
    { id: 'comment', label: 'wp.comment', keywords: 'comment تعليق', tab: 'review', group: 'ribbon.gComments', icon: 'comment', run: emit('sw-comment') },
    { id: 'reviewPanel', label: 'sidePanel.review', keywords: 'comments suggestions panel لوحة المراجعة', tab: 'review', group: 'ribbon.gComments', icon: 'sidebar', run: inspector('review'), active: () => get(inspectorTab) === 'review' },
    { id: 'checks', label: 'sidePanel.checks', keywords: 'checks consistency تدقيق اتساق', tab: 'review', group: 'ribbon.gProofing', icon: 'check', run: inspector('checks'), active: () => get(inspectorTab) === 'checks' },
    { id: 'spellcheck', label: 'ribbon.spellcheck', keywords: 'spelling spellcheck إملاء تدقيق إملائي', tab: 'review', group: 'ribbon.gProofing', icon: 'spell', run: dialog('spellcheck') },

    /* عرض */
    { id: 'writeView', label: 'modes.write', keywords: 'write كتابة', tab: 'view', group: 'ribbon.gViews', icon: 'pen', run: view('write'), active: () => get(appMode) === 'write' },
    { id: 'markdownView', label: 'modes.source', keywords: 'markdown source ماركداون مصدر', tab: 'view', group: 'ribbon.gViews', icon: 'markdown', run: view('source'), active: () => get(appMode) === 'source' },
    { id: 'focus', label: 'wp.focusMode', keywords: 'focus distraction free تركيز', tab: 'view', group: 'ribbon.gShow', icon: 'focus', keys: 'F11', run: () => focusWriting.set(!get(focusWriting)), active: () => get(focusWriting) },
    { id: 'outline', label: 'inspector.outline', keywords: 'outline headings مخطط عناوين', tab: 'view', group: 'ribbon.gShow', icon: 'outline', run: inspector('outline'), active: () => get(inspectorTab) === 'outline' },
    { id: 'zoomIn', label: 'ribbon.zoomIn', keywords: 'zoom in تكبير', tab: 'view', group: 'ribbon.gZoom', icon: 'zoomIn', keys: 'Ctrl+=', run: () => zoomBy(0.1) },
    { id: 'zoomOut', label: 'ribbon.zoomOut', keywords: 'zoom out تصغير', tab: 'view', group: 'ribbon.gZoom', icon: 'zoomOut', keys: 'Ctrl+-', run: () => zoomBy(-0.1) },
    { id: 'zoomReset', label: 'ribbon.zoomReset', keywords: 'zoom 100 actual size الحجم الفعلي', tab: 'view', group: 'ribbon.gZoom', icon: 'actualSize', keys: 'Ctrl+0', run: zoomReset },
    { id: 'theme', label: 'ribbon.theme', keywords: 'theme light dark سمة فاتح داكن', tab: 'view', group: 'ribbon.gShow', icon: 'contrast', run: toggleTheme },
    { id: 'shortcuts', label: 'ribbon.shortcuts', keywords: 'shortcuts keyboard اختصارات', tab: 'view', group: 'ribbon.gShow', icon: 'keyboard', run: emit('sw-shortcuts') },

    /* جدول (context tab) */
    { id: 'rowAbove', label: 'wp.rowAbove', keywords: 'row above صف', tab: 'table', group: 'ribbon.gRows', icon: 'rowAbove', run: () => wp()?.tableCommand('addRowBefore') },
    { id: 'rowBelow', label: 'wp.rowBelow', keywords: 'row below صف', tab: 'table', group: 'ribbon.gRows', icon: 'rowBelow', run: () => wp()?.tableCommand('addRowAfter') },
    { id: 'colBefore', label: 'wp.columnBefore', keywords: 'column before عمود', tab: 'table', group: 'ribbon.gColumns', icon: 'colBefore', run: () => wp()?.tableCommand('addColumnBefore') },
    { id: 'colAfter', label: 'wp.columnAfter', keywords: 'column after عمود', tab: 'table', group: 'ribbon.gColumns', icon: 'colAfter', run: () => wp()?.tableCommand('addColumnAfter') },
    { id: 'merge', label: 'wp.mergeCells', keywords: 'merge cells دمج', tab: 'table', group: 'ribbon.gCells', icon: 'merge', run: () => wp()?.tableCommand('mergeCells') },
    { id: 'split', label: 'wp.splitCell', keywords: 'split cell تقسيم', tab: 'table', group: 'ribbon.gCells', icon: 'split', run: () => wp()?.tableCommand('splitCell') },
    { id: 'sortAsc', label: 'tables.sortAsc', keywords: 'sort ascending فرز تصاعدي', tab: 'table', group: 'tables.gData', icon: 'sortAsc', run: () => wp()?.sortTable(true) },
    { id: 'sortDesc', label: 'tables.sortDesc', keywords: 'sort descending فرز تنازلي', tab: 'table', group: 'tables.gData', icon: 'sortDesc', run: () => wp()?.sortTable(false) },
    { id: 'delRow', label: 'wp.deleteRow', keywords: 'delete row حذف صف', tab: 'table', group: 'ribbon.gDelete', icon: 'trashRow', run: () => wp()?.tableCommand('deleteRow') },
    { id: 'delCol', label: 'wp.deleteColumn', keywords: 'delete column حذف عمود', tab: 'table', group: 'ribbon.gDelete', icon: 'trashCol', run: () => wp()?.tableCommand('deleteColumn') },
    { id: 'delTable', label: 'wp.deleteTable', keywords: 'delete table حذف جدول', tab: 'table', group: 'ribbon.gDelete', icon: 'trash', run: () => wp()?.tableCommand('deleteTable') },
  ];
  return cmds;
}

/** The tabs shown now: the context tab (table) only while the caret is in a table. */
export function visibleTabs(): [RibbonTab, MessageKey][] {
  return inTable() ? [...RIBBON_TABS, ['table', 'ribbon.tableTab']] : RIBBON_TABS;
}

/** A command's label as shown (without its shortcut in parentheses, which is shown apart). */
export function commandLabel(c: AppCommand): string {
  return t(c.label).replace(/\s*\([^)]*\)\s*$/, '');
}

/** Commands grouped for one ribbon tab, in order. */
export function ribbonGroups(tab: RibbonTab, cmds = appCommands()): [MessageKey, AppCommand[]][] {
  const groups = new Map<MessageKey, AppCommand[]>();
  for (const c of cmds) if (c.tab === tab) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  return [...groups];
}
