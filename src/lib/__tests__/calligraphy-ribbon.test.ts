// @vitest-environment jsdom
/**
 * CL26: the ribbon's خط عربي tab. Buttons act directly on the panel at the
 * caret (or insert one); only «المحرر الكامل» opens the full dialog.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { WordProcessor } from '$lib/wysiwyg/editor';
import { wordProcessor } from '$lib/wysiwyg/store';
import { activeDialog } from '$lib/stores';
import { setMode } from '$lib/modes';
import { COMPACT_TABS, RIBBON_TABS, appCommands, commandLabel, menuChoices, ribbonGroups, type AppCommand } from '$lib/commands/registry';
import { parseCalligraphy, type CalligraphySpec } from '$lib/calligraphy/spec';
import { applyFrame, insertOrnamentBlock } from '$lib/commands/calligraphy';
import { t } from '$lib/i18n';

beforeEach(() => {
  const rect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON() {} });
  (Range.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = rect;
  (Range.prototype as unknown as { getClientRects: () => unknown }).getClientRects = () => [rect()];
  (document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null;
});

let host: HTMLElement;
let wp: WordProcessor;
let written = '';
const FENCE = '```calligraphy\nfont: ruqaa\n---\nبسم الله\n```';

function make(md: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  written = md;
  wp = new WordProcessor(host, md, { onMarkdown: (m) => (written = m), isSuggesting: () => false });
  wordProcessor.set(wp);
  setMode('write');
  return wp;
}

const cmd = (id: string): AppCommand => appCommands().find((c) => c.id === id)!;
const run = (id: string) => cmd(id).run();
const choose = (id: string, value: string) => cmd(id).select!.choose(value);

/** Select the (first) calligraphy panel. */
function selectPanel() {
  let pos = -1;
  wp.view.state.doc.forEach((n, off) => {
    if (pos < 0 && n.type.name === 'calligraphy') pos = off;
  });
  wp.view.dispatch(wp.view.state.tr.setSelection(NodeSelection.create(wp.view.state.doc, pos)));
}

/** The specs of the note's panels, as written. */
function panels(): CalligraphySpec[] {
  wp.flush();
  return [...written.matchAll(/```calligraphy\n([\s\S]*?)\n```/g)].map((m) => parseCalligraphy(m[1]).spec);
}

afterEach(() => {
  wp?.destroy();
  host?.remove();
  wordProcessor.set(null);
  activeDialog.set(null);
});

describe('the خط عربي ribbon tab (CL26)', () => {
  it('is a compact tab after Insert, its features split into groups, the editor last', () => {
    const ids = RIBBON_TABS.map(([id]) => id);
    expect(ids.indexOf('calligraphy')).toBe(ids.indexOf('insert') + 1);
    expect(COMPACT_TABS).toContain('calligraphy');
    expect(t('ribbon.tabCalligraphy')).toBe('خط عربي');
    const groups = ribbonGroups('calligraphy');
    expect(groups.map(([g]) => g)).toEqual(['ribbon.gCalInsert', 'ribbon.gCalBrushes', 'ribbon.gCalFont', 'ribbon.gCalLayout', 'ribbon.gCalInk', 'ribbon.gCalPresets', 'ribbon.gCalExport', 'ribbon.gCalEditor']);
    expect(groups[groups.length - 1][1].map((c) => c.id)).toEqual(['calligraphy']);
    expect(ribbonGroups('insert').flatMap(([, c]) => c.map((x) => x.id)).filter((id) => /calligraph|importFont/i.test(id))).toEqual([]);
    for (const c of groups.flatMap(([, cmds]) => cmds)) expect(commandLabel(c), c.id).not.toMatch(/^ribbon\./);
  });

  it('panel buttons act in place; the full editor opens the dialog', () => {
    make(`فقرة\n\n${FENCE}\n`);
    selectPanel();
    const pos = wp.selectedCalligraphy()!.pos;
    for (const id of ['calligraphyBigger', 'calligraphyRotateLeft', 'calligraphyPaper', 'calligraphyShadow', 'calligraphyBold']) {
      run(id);
      expect(get(activeDialog), id).toBeNull();
    }
    run('calligraphy');
    expect(get(activeDialog)).toMatchObject({ id: 'calligraphy', pos });
  });

  it('the brush gallery previews every brush and draws with the one chosen', () => {
    make(`فقرة\n\n${FENCE}\n`);
    const gallery = cmd('calligraphyBrushes').gallery!;
    const items = gallery.items();
    expect(items.map((i) => i.id)).toEqual(expect.arrayContaining(['qalam-naskh', 'qalam-thuluth', 'brush-pointed', 'pen-fine']));
    expect(items.length).toBeGreaterThanOrEqual(10);
    for (const i of items) {
      expect(i.d, i.id).toMatch(/^M/);
      expect(i.viewBox, i.id).toMatch(/^-?\d+ -?\d+ \d+ \d+$/);
    }
    expect(gallery.visible).toBeLessThan(items.length); // a strip, paged, like Office

    // nothing selected: a new hand-drawn panel, Draw tab, that brush in hand
    gallery.choose('qalam-thuluth');
    expect(get(activeDialog)).toMatchObject({ id: 'calligraphy', tab: 'draw', blank: true, brush: 'qalam-thuluth', pos: undefined });
    expect(gallery.value()).toBe('qalam-thuluth');

    // a panel selected: draw on it
    selectPanel();
    const pos = wp.selectedCalligraphy()!.pos;
    gallery.choose('brush-pointed');
    expect(get(activeDialog)).toMatchObject({ tab: 'draw', blank: false, brush: 'brush-pointed', pos });
    // the large button draws with the last brush
    run('calligraphyDrawing');
    expect(get(activeDialog)).toMatchObject({ tab: 'draw', brush: 'brush-pointed' });
  });

  it('panel buttons are greyed out without a panel at the caret', () => {
    make('فقرة\n');
    for (const id of ['calligraphyFontBox', 'calligraphyLayoutBox', 'calligraphyBigger', 'calligraphyRotateRight', 'calligraphyInk', 'calligraphyExportSvg', 'calligraphyCopySvg']) {
      expect(cmd(id).enabled?.(), id).toBe(false);
    }
    // inserting needs no panel
    for (const id of ['calligraphyNew', 'calligraphyBasmala', 'calligraphyOrnaments', 'calligraphyFrames', 'calligraphySeal', 'calligraphyPresetBox', 'calligraphyExportAll', 'calligraphy']) {
      expect(cmd(id).enabled?.() ?? true, id).toBe(true);
    }
  });

  it('font, layout, frame, ink, size, angle and toggles change the selected panel in place', () => {
    make(`فقرة\n\n${FENCE}\n`);
    selectPanel();
    expect(cmd('calligraphyFontBox').enabled!()).toBe(true);
    choose('calligraphyFontBox', 'kufi');
    selectPanel();
    choose('calligraphyLayoutBox', 'arc');
    selectPanel();
    applyFrame('sarlawh', 'gold'); // the gallery's frame tile
    selectPanel();
    menuChoices(cmd('calligraphyInk')).find((c) => c.id === 'calInk-gold')!.run();
    selectPanel();
    run('calligraphyBigger');
    selectPanel();
    run('calligraphyRotateRight');
    selectPanel();
    run('calligraphyPaper');
    selectPanel();
    run('calligraphyBold');
    const [p] = panels();
    expect(p).toMatchObject({ font: 'kufi', layout: 'arc', frame: 'sarlawh', color: 'gold', size: 80, angle: 15, background: '#f6efe0', weight: 700, text: 'بسم الله' });
    // the select boxes and toggles read the panel back
    selectPanel();
    expect(cmd('calligraphyLayoutBox').select!.value()).toBe('arc');
    expect(cmd('calligraphyPaper').active!()).toBe(true);
    run('calligraphyResetAdjust');
    expect(panels()[0].angle).toBe(0);
  });

  it('each panel change is one undo step', () => {
    make(`فقرة\n\n${FENCE}\n`);
    selectPanel();
    choose('calligraphyLayoutBox', 'stack');
    expect(panels()[0].layout).toBe('stack');
    wp.undo();
    expect(panels()[0].layout).toBe('line');
  });

  it('a new panel takes the selected text; basmala, dividers and seals insert in one click', () => {
    make('بسم الله الرحمن الرحيم\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 1, 9)));
    run('calligraphyNew');
    run('calligraphyBasmala');
    insertOrnamentBlock('divider-knot', 'gold', 60); // the gallery's separator tile
    const ps = panels();
    expect(ps.some((s) => s.text === 'بسم الله')).toBe(true);
    // the selected words left the paragraph; the rest of it stays
    expect(written.split('\n')[0].trim()).toBe('الرحمن الرحيم');
    expect(ps.some((s) => s.source === 'quran الفاتحة:1' && s.frame === 'sarlawh')).toBe(true);
    expect(ps.some((s) => s.frame === 'divider-knot' && !s.text)).toBe(true);
  });

  it('separators, motifs and frames live in the ornament gallery', () => {
    make('فقرة\n');
    run('calligraphyOrnaments');
    expect(get(activeDialog)).toEqual({ id: 'ornaments', category: 'separator' });
    run('calligraphyFrames');
    expect(get(activeDialog)).toEqual({ id: 'ornaments', category: 'frame' });
    // a motif goes in as its own block, at the chosen size and ink
    insertOrnamentBlock('divider-khatima', '#b71c1c', 25);
    const motif = panels().find((s) => s.frame === 'divider-khatima')!;
    expect(motif).toMatchObject({ text: '', size: 25, frameColor: '#b71c1c' });
    // with no panel at the caret, a frame wraps the selected text in a new panel
    make('بسم الله الرحمن الرحيم\n');
    wp.view.dispatch(wp.view.state.tr.setSelection(TextSelection.create(wp.view.state.doc, 1, 9)));
    applyFrame('jadwal-red', 'text');
    expect(panels()[0]).toMatchObject({ text: 'بسم الله', frame: 'jadwal-red', frameColor: 'text' });
    // and '' takes the frame off the panel at the caret
    selectPanel();
    applyFrame('', 'text');
    expect(panels()[0].frame).toBe('');
  });

  it('a seal turns the selected panel into a seal; a preset restyles it, keeping its text', () => {
    make(`فقرة\n\n${FENCE}\n`);
    selectPanel();
    menuChoices(cmd('calligraphySeal')).find((c) => c.id === 'calSeal-circle')!.run();
    expect(panels()[0]).toMatchObject({ layout: 'circle', text: 'بسم الله' });
    selectPanel();
    choose('calligraphyPresetBox', 'builtin-title-kufi');
    const p = panels()[0];
    expect(p.text).toBe('بسم الله');
    expect(p.font).toBe('kufi');
    expect(panels()).toHaveLength(1);
  });
});
