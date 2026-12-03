<script lang="ts">
  /**
   * Insert or edit a calligraphy block (CL5): text, font, layout, size,
   * colour, ornament, font features, Quran source (CL6), presets (CL9),
   * custom paths, letter-level composition (CL10), and direct manipulation
   * (CL11) with a live drawing. Writes the ```calligraphy fence: a new block
   * at the caret, or the block at `pos` in the word processor.
   */
  import { createEventDispatcher, onDestroy, onMount, tick } from "svelte";
  import type { CalligraphyDialogTab, CalligraphyDialogFocus } from "$lib/stores";
  import { exportAllCalligraphy } from "$lib/calligraphy/export-files";
  import { t, type MessageKey } from "$lib/i18n";
  import { sanitizeHtml } from "$lib/sanitize";
  import {
    listFonts,
    getFont,
    shapeFontId,
    groupFonts,
    AXIS_LABELS,
  } from "$lib/calligraphy";
  import { calligraphyHtml } from "$lib/calligraphy/render";
  import { calligraphyToTikz } from "$lib/calligraphy/latex-tikz";
  import { featureGroups, featureInfo } from "$lib/calligraphy/feature-info";
  import {
    SEAL_MODES,
    SEAL_LABELS,
    sealSpec,
    sealName,
    type SealMode,
  } from "$lib/calligraphy/seal";
  import {
    historyAdd,
    historyRemove,
    type CalligraphyHistoryEntry,
  } from "$lib/calligraphy/history";
  import {
    loadCalligraphyHistory,
    saveCalligraphyHistory,
  } from "$lib/calligraphy-history";
  import {
    ALIF_DOTS,
    BRUSH_PRESETS,
    NIB_SHAPES,
    StrokeCapture,
    clampNib,
    getBrushPreset,
    nibFromPreset,
    nibPolygon,
    nibSample,
    newStrokeId,
    nuqtaLadder,
    pressureFactor,
    strokeInk,
    type BrushStroke,
    type NibSettings,
    type NibShape,
    type RawPointer,
  } from "$lib/calligraphy/brush";
  import { penAt, planReplay, strokeStats, strokesAt, type ReplayPlan } from "$lib/calligraphy/replay";
  import { cleanStroke, cleanupReport } from "$lib/calligraphy/cleanup";
  import { cutStrokes, restoreStrokes } from "$lib/calligraphy/erase";
  import { applyPlacements, guessMark, markKind, suggestPlacements } from "$lib/calligraphy/diacritics";
  import { addHandle, handleAt, moveHandle, sampleAt, skeletonHandles, skeletonPath } from "$lib/calligraphy/skeleton";
  import {
    MAX_ORNAMENTS,
    type OrnamentPlacement,
  } from "$lib/calligraphy/spec";
  import { PLACEABLE_ORNAMENTS } from "$lib/calligraphy/ornaments";
  import {
    ornamentFromPlacement,
    type OrnamentPreset,
  } from "$lib/calligraphy/ornaments-library";
  import {
    loadWorkspaceOrnaments,
    saveWorkspaceOrnaments,
  } from "$lib/ornaments-workspace";
  import { copyFileToAssets, getWorkspaceDir } from "$lib/fs";
  import { searchQuran, type Verse } from "$lib/quran";
  import {
    calligraphyError,
    calligraphyVersion,
    composeNow,
    composeWhenReady,
    isMissingFont,
    isUnshapeable,
    retryEngine,
  } from "$lib/calligraphy/engine";
  import {
    CUSTOM_FRAME,
    ORNAMENTS,
  } from "$lib/calligraphy/ornaments";
  import {
    DEFAULT_SPEC,
    DIRECTIONS,
    LANG_RE,
    LAYOUTS,
    MAX_BRUSH_STROKES,
    MAX_CALLIGRAPHY_CHARS,
    MAX_CALLIGRAPHY_WORDS,
    NAMED_COLORS,
    calligraphyMarkdown,
    hasNamedColor,
    isDividerFrame,
    isOrnamentOnly,
    isPathData,
    parseCalligraphy,
    serializeCalligraphy,
    specWords,
    type CalligraphyDirection,
    type CalligraphyLayout,
    type CalligraphySpec,
    type DrawStroke,
    type LetterAdjust,
    type WordAdjust,
  } from "$lib/calligraphy/spec";
  import {
    checkCalligraphySource,
    quranSource,
    sourceLabel,
    withoutDiacritics,
    type CalligraphyQuranCheck,
  } from "$lib/calligraphy/quran-check";
  import {
    BUILTIN_PRESETS,
    applyPreset,
    presetFromSpec,
    type CalligraphyPreset,
    type PresetApplyMode,
  } from "$lib/calligraphy/presets";
  import {
    loadWorkspacePresets,
    saveWorkspacePresets,
  } from "$lib/calligraphy-presets";

  /** Fence content of the block being edited; empty for a new block. */
  export let content = "";
  /** The block's position in the word processor (editing), or undefined (new). */
  export let pos: number | undefined = undefined;
  export let insertAtCursor: (text: string) => void;
  /** Replace the block at `pos`; false when it is gone (then it is inserted instead). */
  export let updateAt: ((pos: number, content: string) => boolean) | undefined =
    undefined;
  /** The note's Markdown, for "export all calligraphy blocks". */
  export let noteContent = "";
  /** Open at this tab (the ribbon's خط عربي tab opens features directly). */
  export let initialTab: CalligraphyDialogTab = "content";
  /** Open this section of the tab, scrolled into view. */
  export let focus: CalligraphyDialogFocus | undefined = undefined;
  /** Start a panel drawn by hand: no text, Draw tab. */
  export let blank = false;
  /** Brush preset to draw with (the ribbon's brush gallery). */
  export let initialBrush: string | undefined = undefined;
  /** Bibliography keys in the workspace, for `source: bib <key>` checking. */
  export let bibKeys: string[] = [];

  const dispatch = createEventDispatcher<{ close: void }>();
  const editing = pos !== undefined && !!content;
  const initial = content ? parseCalligraphy(content) : null;

  let spec: CalligraphySpec = initial?.spec ?? {
    ...DEFAULT_SPEC,
    features: [],
    adjust: [],
    letters: [],
    // a panel drawn by hand starts with no text
    text: blank ? "" : "بسم الله الرحمن الرحيم",
    source: "",
  };
  /** Problems in the source fence, shown until the user edits it. */
  let problems = initial?.problems ?? [];
  /** The word selected for manual adjustment. */
  let word = 0;
  /** The shaped glyph selected for letter-level adjustment, or null. */
  let letter: number | null = null;
  /** Whether dragging/arrow keys move the selected word or its selected letter. */
  let editLevel: "word" | "letter" = "word";
  /** The live preview element, for drag-to-adjust and standalone export. */
  let previewEl: HTMLElement;
  /** CL13: seal/tughra generator state. */
  let sealText = spec.text;
  let sealMode: SealMode = "tughra";
  let sealNotice = "";
  let sealTouched = false;
  /** CL12: hovered font feature (description hint). */
  let hoveredFeature: string | null = null;
  /** CL14: Quran picker state. */
  let quranQuery = "";
  let quranResults: Verse[] = [];
  let quranKeepDiacritics = true;
  /** CL15: PNG export choices and feedback. */
  let pngWidth = 1600;
  let pngBackground: "white" | "transparent" | "paper" = "white";
  let exportNotice = "";
  /** CL25: brush drawing — a nib, a pen capture and a canvas that stays put while you draw. */
  let brushColor = "text";
  let brushPresetId = initialBrush && getBrushPreset(initialBrush) ? initialBrush : "qalam-naskh";
  let nib: NibSettings = nibFromPreset(getBrushPreset(brushPresetId)!, "text");
  $: nib = { ...nib, color: brushColor };
  let drawTool: "pen" | "eraser" | "select" | "edit" = "pen";
  let smoothing = 0.3;
  let simulatePressure = true;
  /** CL31: cleanup strength (light 0.3 / medium 0.6 / strong 1), clean-as-you-draw, and the last report. */
  let cleanStrength = 0.6;
  let cleanAsYouDraw = false;
  let cleanMessage = "";
  /** CL32: diacritic placement — gap (nib widths), ghosts of the suggestions, snapping on pen-up. */
  let markGap = 0.6;
  let showMarkHints = false;
  let snapMarks = false;
  let markMessage = "";
  let capture: StrokeCapture | null = null;
  let liveStroke: BrushStroke | null = null;
  let liveFrame = 0;
  let drawingPointer: number | null = null;
  let erasing = false;
  /** CL33: eraser mode (whole stroke, vector cut, texture restore), its size (em), the ring under the pointer, one undo per drag. */
  let eraserMode: "stroke" | "cut" | "restore" = "stroke";
  let eraserSize = 0.05;
  let eraserAt: { x: number; y: number } | null = null;
  let eraseSnapped = false;
  /** CL30: ink history — snapshots before every change, so any change can be undone. */
  type InkSnapshot = { strokes: BrushStroke[]; draw: DrawStroke[] };
  let inkPast: InkSnapshot[] = [];
  let inkFuture: InkSnapshot[] = [];
  /** CL30: the selected stroke's skeleton handles (sample indices), the active one, and a drag. */
  let editHandles: number[] = [];
  let activeHandle: number | null = null;
  let handleDrag: { pointerId: number; h: number; x0: number; y0: number; base: BrushStroke["points"]; moved: boolean } | null = null;
  let selectedStroke: number | null = null;
  let guides = false;
  let guideNuqta = false;
  let guideAngle = false;
  let scriptId = "naskh";
  let alifDots = 5;
  let device = { pen: false, pressure: false, tilt: false, twist: false };
  let drawSvgEl: SVGSVGElement | undefined;
  /** The canvas's viewBox, fixed when the Draw tab opens (the composition's own box grows with each stroke). */
  let canvasVb = "";
  $: em = font?.unitsPerEm ?? 1000;
  $: drawingMode = tab === "draw";
  $: previewVb = /viewBox="([^"]+)"/.exec(preview)?.[1] ?? "";
  $: if (tab === "draw" && !canvasVb) canvasVb = fitCanvas(previewVb);
  $: if (tab !== "draw" && canvasVb) canvasVb = "";
  $: if (tab !== "draw" && drawingPointer !== null) drawCancel();
  /** CL29: wall-clock pen-down time of the stroke being drawn. */
  let strokeStartedAt = 0;
  /** CL29: replay — the timeline, the playhead (ms), and whether it is running. */
  let replayPlan: ReplayPlan | null = null;
  let replayT = 0;
  let replaying = false;
  let replaySpeed = 1;
  let replayFrame = 0;
  let replayClock = 0;
  $: if (tab !== "draw" && replayPlan) stopReplay();
  $: replayInks = replayPlan ? strokesAt(replayPlan, replayT).map((st) => ({ st, ink: strokeInk(st, em) })) : [];
  $: replayPen = replayPlan ? penAt(replayPlan, replayT) : null;
  $: replayNib = replayPen
    ? (() => {
        const n = clampNib(replayPen.stroke.nib);
        const poly = nibPolygon(n, replayPen.sample, n.size * em * pressureFactor(n, replayPen.sample.p), em);
        return `M${poly.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("L")}Z`;
      })()
    : "";
  $: replayStats = replayPen ? strokeStats(replayPen.stroke, em) : null;
  // in the Draw tab the composition is shown in the fixed canvas, so strokes and letters line up
  $: shownPreview = tab === "draw" && canvasVb ? preview.replace(/viewBox="[^"]+"/, `viewBox="${canvasVb}"`) : preview;
  $: hasArt = preview.includes("<svg");
  $: liveInk = liveStroke ? strokeInk(liveStroke, em) : null;
  $: markSuggestions = drawingMode && showMarkHints && !replayPlan ? suggestPlacements(spec.strokes, { em, gap: markGap }) : [];
  $: markGhosts = markSuggestions.map((p) => ({ p, ink: strokeInk(spec.strokes[p.index], em) })).filter((g) => g.ink);
  $: selectedKind = selectedStroke !== null && spec.strokes[selectedStroke] ? markKind(spec.strokes[selectedStroke], em) : null;
  $: selectedInk = selectedStroke !== null && spec.strokes[selectedStroke] && drawTool !== "edit" ? strokeInk(spec.strokes[selectedStroke], em) : null;
  // the skeleton shows only in the Edit tool
  $: if (drawTool !== "edit" && (editHandles.length || activeHandle !== null)) {
    editHandles = [];
    activeHandle = null;
  }
  $: editStroke = drawTool === "edit" && selectedStroke !== null ? spec.strokes[selectedStroke] ?? null : null;
  $: handleR = vbNumbers(canvasVb)[2] * 0.0065;
  $: nibUnits = nib.size * em;
  $: ladder = guideNuqta ? nuqtaLadder(nibUnits, alifDots, vbNumbers(canvasVb)[0] + nibUnits * 1.2, 0) : null;
  const brushThumbs = BRUSH_PRESETS.map((p) => ({ preset: p, ink: nibSample(nibFromPreset(p, "text"), 1000) }));
  /** The controls are grouped in tabs so the dialog stays short. */
  type DialogTab = CalligraphyDialogTab;
  let tab: DialogTab = initialTab;
  // a section the ribbon asked for: opened and scrolled to once the tab is drawn
  onMount(() => {
    if (!focus) return;
    void tick().then(() => {
      const el = document.querySelector<HTMLElement>(`.calligraphy-dialog [data-focus="${focus}"]`);
      if (!el) return;
      if (el instanceof HTMLDetailsElement) el.open = true;
      el.scrollIntoView({ block: "nearest" });
      el.querySelector<HTMLElement>("input, textarea, select, button, summary")?.focus();
    });
  });
  const TABS: { id: DialogTab; label: MessageKey }[] = [
    { id: "content", label: "calligraphy.tabContent" },
    { id: "draw", label: "calligraphy.tabDraw" },
    { id: "font", label: "calligraphy.tabFont" },
    { id: "format", label: "calligraphy.tabFormat" },
    { id: "adjust", label: "calligraphy.tabAdjust" },
    { id: "library", label: "calligraphy.tabLibrary" },
  ];

  const frames = ORNAMENTS;
  const LAYOUT_LABEL: Record<CalligraphyLayout, MessageKey> = {
    line: "calligraphy.layoutLine",
    stack: "calligraphy.layoutStack",
    arc: "calligraphy.layoutArc",
    circle: "calligraphy.layoutCircle",
    mirror: "calligraphy.layoutMirror",
    path: "calligraphy.layoutPath",
    vertical: "calligraphy.layoutVertical",
    poem: "calligraphy.layoutPoem",
    lines: "calligraphy.layoutLines",
    spiral: "calligraphy.layoutSpiral",
    diamond: "calligraphy.layoutDiamond",
  };
  const DIR_LABEL: Record<CalligraphyDirection, MessageKey> = {
    rtl: "calligraphy.dirRtl",
    ltr: "calligraphy.dirLtr",
  };
  const FEATURE_KIND_LABEL: Record<
    "ligature" | "contextual" | "stylistic" | "alternate" | "other",
    MessageKey
  > = {
    ligature: "calligraphy.featureLigature",
    contextual: "calligraphy.featureContextual",
    stylistic: "calligraphy.featureStylistic",
    alternate: "calligraphy.featureAlternate",
    other: "calligraphy.featureOther",
  };
  const NIB_SHAPE_LABEL: Record<NibShape, MessageKey> = {
    flat: "calligraphy.shapeFlat",
    round: "calligraphy.shapeRound",
    oval: "calligraphy.shapeOval",
  };
  const COLOR_LABEL: Record<string, MessageKey> = {
    text: "calligraphy.colorText",
    accent: "calligraphy.colorAccent",
    gold: "calligraphy.colorGold",
    green: "calligraphy.colorGreen",
    blue: "calligraphy.colorBlue",
  };
  const QUICK: { label: MessageKey; text: string; source: string }[] = [
    {
      label: "calligraphy.basmala",
      text: "بسم الله الرحمن الرحيم",
      source: quranSource("الفاتحة", 1),
    },
    {
      label: "calligraphy.hamdala",
      text: "الحمد لله رب العالمين",
      source: quranSource("الفاتحة", 2),
    },
    {
      label: "calligraphy.salawat",
      text: "اللهم صل على محمد وعلى آل محمد",
      source: "",
    },
  ];
  const PATH_EXAMPLES: { label: MessageKey; d: string }[] = [
    { label: "calligraphy.pathArch", d: "M-5 0 Q0 -4 5 0" },
    {
      label: "calligraphy.pathWave",
      d: "M-5 0 C-3 -2 -1 2 1 0 C2 -1 4 -1 5 0",
    },
    {
      label: "calligraphy.pathCrescent",
      d: "M-4 0 C-2 -4 2 -4 4 0 C2 -2 -2 -2 -4 0 Z",
    },
    { label: "calligraphy.pathDiamond", d: "M0 -5 L5 0 L0 5 L-5 0 Z" },
    { label: "calligraphy.pathHexagon", d: "M-4 -3 L4 -3 L6 0 L4 3 L-4 3 L-6 0 Z" },
    { label: "calligraphy.pathOval", d: "M-5 0 C-5 -3 5 -3 5 0 C5 3 -5 3 -5 0 Z" },
    {
      label: "calligraphy.pathTeardrop",
      d: "M0 -5 C4 -2 5 2 2 4 C0 5 -2 4 -2 2 C-2 0 0 -2 0 -5 Z",
    },
  ];

  const fontAt = (id: string, _version: number) => getFont(id);
  $: font = fontAt(spec.font, $calligraphyVersion);
  const fontGroupsAt = (_version: number) => groupFonts(listFonts());
  $: familyGroups = fontGroupsAt($calligraphyVersion);
  $: offered = font?.features ?? [];
  $: featureList = featureGroups(offered);
  $: featureShown = hoveredFeature ?? featureList[0]?.tags[0] ?? null;
  $: extraAxes = (font?.axes ?? []).filter((axis) => axis.tag !== "wght");
  $: coverageWarning = !font?.coverage
    ? ""
    : !font.coverage.arabic
      ? t("calligraphy.coverageNoArabic")
      : !font.coverage.quran
        ? t("calligraphy.coverageNoQuran")
        : !font.coverage.latin
          ? t("calligraphy.coverageNoLatin")
          : "";
  // a variable font exposes its real axis; a static font with a bold file offers 400/700
  $: weightAxis =
    font?.axes?.find((axis) => axis.tag === "wght") ??
    (font?.boldFile
      ? { tag: "wght", min: 400, default: 400, max: 700 }
      : undefined);
  $: weightStep = font?.axes?.some((axis) => axis.tag === "wght")
    ? Math.max(
        1,
        Math.round(((weightAxis?.max ?? 700) - (weightAxis?.min ?? 400)) / 100),
      )
    : 300;
  $: words = specWords(spec.text);
  $: fence = serializeCalligraphy(spec);
  // the drawing; $calligraphyVersion redraws it when the engine or font has loaded
  const draw = (src: string, _version: number) =>
    sanitizeHtml(calligraphyHtml(src));
  $: preview = draw(fence, $calligraphyVersion);
  $: drawnAsText = preview.includes('data-state="text"');
  // the drawing can stay the same text while the engine learns the font cannot be shaped
  const missingFontAt = (id: string, _version: number) => isMissingFont(id);
  const unshapeableAt = (id: string, _version: number) => isUnshapeable(id);
  $: missingFont = missingFontAt(spec.font, $calligraphyVersion);
  $: activeFont = shapeFontId(spec);
  $: textOnly =
    drawnAsText &&
    (unshapeableAt(activeFont, $calligraphyVersion) || missingFont);
  const retry = () => retryEngine();

  /* glyph counts per word (letter-level selection) */
  const composedAt = (src: string, _version: number) => {
    try {
      return composeNow(parseCalligraphy(src).spec);
    } catch {
      return null;
    }
  };
  $: composition = composedAt(fence, $calligraphyVersion);
  $: glyphs = composition?.glyphs ?? [];
  $: glyphAdvances = composition?.glyphAdvances ?? [];
  $: glyphCount = glyphs[word] ?? 0;
  $: pathOk = !spec.path || isPathData(spec.path);
  $: framePathOk = !spec.framePath || isPathData(spec.framePath);

  /* CL9: composition presets */
  let userPresets: CalligraphyPreset[] = [];
  let presetProblems: string[] = [];
  let presetNotice = "";
  let presetName = "";
  $: presets = [
    ...BUILTIN_PRESETS,
    ...userPresets.filter((p) => !BUILTIN_PRESETS.some((b) => b.id === p.id)),
  ];
  const presetPreviewsAt = (list: CalligraphyPreset[], _version: number) =>
    list.map((p) =>
      sanitizeHtml(calligraphyHtml(serializeCalligraphy(p.spec))),
    );
  $: presetPreviews = presetPreviewsAt(presets, $calligraphyVersion);

  /* CL25: independent ornaments and the workspace ornament library */
  let ornamentDraft: OrnamentPlacement = {
    id: "star-eight",
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    color: "",
    opacity: 1,
    layer: "front",
  };
  let ornamentName = "";
  let ornamentPresets: OrnamentPreset[] = [];
  let ornamentProblems: string[] = [];
  let ornamentNotice = "";
  const ornamentLabel = (id: string) =>
    PLACEABLE_ORNAMENTS.find((o) => o.id === id)?.labelAr ?? id;

  const addOrnament = () => {
    if (spec.ornaments.length >= MAX_ORNAMENTS) {
      ornamentNotice = t("calligraphy.ornamentLimit");
      return;
    }
    set("ornaments", [...spec.ornaments, { ...ornamentDraft }]);
    ornamentNotice = "";
  };
  const removeOrnament = (index: number) =>
    set(
      "ornaments",
      spec.ornaments.filter((_, i) => i !== index),
    );
  const editOrnament = (index: number) => {
    const placement = spec.ornaments[index];
    if (!placement) return;
    ornamentDraft = { ...placement };
    removeOrnament(index);
  };
  async function saveOrnamentToLibrary() {
    const name =
      ornamentName.trim() ||
      t("calligraphy.ornamentDefaultName", { n: ornamentPresets.length + 1 });
    const preset = ornamentFromPlacement(name, { ...ornamentDraft });
    const next = [...ornamentPresets, preset];
    try {
      await saveWorkspaceOrnaments(next);
      ornamentPresets = next;
      ornamentProblems = [];
      ornamentNotice = t("calligraphy.ornamentSaved");
    } catch (e) {
      ornamentProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }
  function applySavedOrnament(preset: OrnamentPreset) {
    if (spec.ornaments.length >= MAX_ORNAMENTS) {
      ornamentNotice = t("calligraphy.ornamentLimit");
      return;
    }
    set("ornaments", [...spec.ornaments, { ...preset.placement }]);
  }
  async function deleteSavedOrnament(preset: OrnamentPreset) {
    const next = ornamentPresets.filter((p) => p.id !== preset.id);
    try {
      await saveWorkspaceOrnaments(next);
      ornamentPresets = next;
      ornamentProblems = [];
    } catch (e) {
      ornamentProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }

  /* CL14: recent compositions */
  let history: CalligraphyHistoryEntry[] = [];  let historyProblems: string[] = [];
  let historyNotice = "";
  let compareA = "";
  let compareB = "";
  $: historyPreviews = history.map((e) =>
    sanitizeHtml(calligraphyHtml(serializeCalligraphy(e.spec))),
  );
  $: compareAIndex = history.findIndex((e) => e.id === compareA);
  $: compareBIndex = history.findIndex((e) => e.id === compareB);
  async function rememberHistory(source: CalligraphySpec, name?: string) {
    history = historyAdd(history, source, name);
    try {
      await saveCalligraphyHistory(history);
      if (!destroyed) historyNotice = t("calligraphy.historySaved");
    } catch (e) {
      if (!destroyed)
        historyProblems = [
          t("calligraphy.presetSaveFailed", { error: errorText(e) }),
        ];
    }
  }
  function restoreHistory(entry: CalligraphyHistoryEntry) {
    spec = {
      ...entry.spec,
      variations: { ...entry.spec.variations },
      palette: [...entry.spec.palette],
      features: [...entry.spec.features],
      adjust: [...entry.spec.adjust],
      letters: [...entry.spec.letters],
      marks: [...entry.spec.marks],
      draw: [...entry.spec.draw],
      ornaments: [...entry.spec.ornaments],
    };
    problems = [];
    word = 0;
    letter = null;
    presetName = entry.name;
    sealText = entry.spec.text;
    historyNotice = "";
  }
  async function deleteHistory(entry: CalligraphyHistoryEntry) {
    history = historyRemove(history, entry.id);
    try {
      await saveCalligraphyHistory(history);
    } catch (e) {
      historyProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }
  async function clearHistory() {
    history = [];
    compareA = compareB = "";
    try {
      await saveCalligraphyHistory(history);
    } catch (e) {
      historyProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }

  onMount(() => {
    void (async () => {
      const [loaded, saved, ornaments] = await Promise.all([
        loadWorkspacePresets(),
        loadCalligraphyHistory(),
        loadWorkspaceOrnaments(),
      ]);
      if (destroyed) return;
      userPresets = loaded.presets;
      presetProblems = loaded.problems;
      history = saved.entries;
      historyProblems = saved.problems;
      ornamentPresets = ornaments.presets;
      ornamentProblems = ornaments.problems;
    })();
  });
  const errorText = (e: unknown) =>
    e instanceof Error ? e.message : String(e);

  function applyPresetToSpec(preset: CalligraphyPreset, mode: PresetApplyMode) {
    problems = [];
    presetNotice = "";
    spec = applyPreset(spec, preset, mode);
    if (mode === "all") {
      word = 0;
      letter = null;
    }
    void rememberHistory(spec, preset.nameAr);
  }

  async function savePreset() {
    const check = parseCalligraphy(serializeCalligraphy(spec));
    if (check.problems.length) {
      presetProblems = check.problems;
      return;
    }
    const name =
      presetName.trim() ||
      t("calligraphy.presetDefaultName", { n: userPresets.length + 1 });
    const preset = presetFromSpec(name, check.spec);
    const next = [...userPresets, preset];
    try {
      await saveWorkspacePresets(next);
      userPresets = next;
      presetName = "";
      presetNotice = t("calligraphy.presetSaved", { name: preset.nameAr });
      presetProblems = [];
    } catch (e) {
      presetProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }

  async function removePreset(preset: CalligraphyPreset) {
    const next = userPresets.filter((p) => p.id !== preset.id);
    try {
      await saveWorkspacePresets(next);
      userPresets = next;
      presetNotice = "";
      presetProblems = [];
    } catch (e) {
      presetProblems = [
        t("calligraphy.presetSaveFailed", { error: errorText(e) }),
      ];
    }
  }

  /* CL6: Quran source check (debounced) */
  let check: CalligraphyQuranCheck | null = null;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let checkSeq = 0;
  let destroyed = false;
  $: scheduleCheck(spec.source, spec.text, bibKeys);
  function scheduleCheck(source: string, text: string, keys: string[]) {
    clearTimeout(checkTimer);
    check = null;
    const seq = ++checkSeq;
    checkTimer = setTimeout(async () => {
      try {
        const r = await checkCalligraphySource(
          { source, text },
          { bibKeys: keys },
        );
        if (!destroyed && seq === checkSeq) check = r;
      } catch {
        if (!destroyed && seq === checkSeq) check = "unknown";
      }
    }, 250);
  }
  onDestroy(() => {
    destroyed = true;
    cancelAnimationFrame(replayFrame);
    clearTimeout(checkTimer);
    if (dragging?.frame != null) clearTimeout(dragging.frame);
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragEnd);
    window.removeEventListener("pointercancel", dragEnd);
  });

  function set<K extends keyof CalligraphySpec>(
    key: K,
    value: CalligraphySpec[K],
  ) {
    problems = [];
    if (key === "text") {
      const count = specWords(String(value)).length;
      const adjust = spec.adjust.filter((a) => a.word < count);
      const letters = spec.letters.filter((a) => a.word < count);
      spec = { ...spec, text: String(value), adjust, letters };
      if (!sealTouched) sealText = String(value);
      if (word >= count) word = Math.max(0, count - 1);
      if (letter !== null && letter >= (glyphs[word] ?? 0)) letter = null;
      return;
    }
    spec = { ...spec, [key]: value };
  }

  function pickFont(id: string) {
    const next = getFont(id);
    const axis = next?.axes?.find((a) => a.tag === "wght");
    const range = axis ?? (next?.boldFile ? { min: 400, max: 700 } : undefined);
    const weight = range
      ? Math.min(range.max, Math.max(range.min, spec.weight))
      : 400;
    const tags = new Set((next?.axes ?? []).map((a) => a.tag));
    const variations = Object.fromEntries(
      Object.entries(spec.variations).filter(([tag]) => tags.has(tag)),
    );
    spec = {
      ...spec,
      font: id,
      weight,
      variations,
      features: spec.features.filter((f) => next?.features?.includes(f)),
    };
  }

  function setAxis(tag: string, value: number) {
    const axis = font?.axes?.find((a) => a.tag === tag);
    const next = { ...spec.variations };
    if (axis && value === axis.default) delete next[tag];
    else next[tag] = value;
    set("variations", next);
  }

  function toggleFeature(tag: string) {
    set(
      "features",
      spec.features.includes(tag)
        ? spec.features.filter((f) => f !== tag)
        : [...spec.features, tag],
    );
  }

  function quick(q: (typeof QUICK)[number]) {
    problems = [];
    spec = { ...spec, text: q.text, source: q.source, adjust: [], letters: [], marks: [] };
    sealText = q.text;
    word = 0;
    letter = null;
  }

  /* CL13: seal/tughra generator */
  function generateSeal() {
    problems = [];
    sealNotice = "";
    spec = sealSpec(sealText, sealMode, spec);
    word = 0;
    letter = null;
    presetName = sealName(sealMode);
    sealNotice = t("calligraphy.sealGenerated", {
      mode: SEAL_LABELS[sealMode],
    });
    void rememberHistory(spec, sealName(sealMode));
  }

  /* CL14: Quran picker */
  function quranSearch(event: Event & { currentTarget: HTMLInputElement }) {
    quranQuery = event.currentTarget.value;
    quranResults = quranQuery.trim()
      ? searchQuran(quranQuery).slice(0, 12)
      : [];
  }

  function useVerse(v: Verse) {
    problems = [];
    const text = quranKeepDiacritics ? v.text : withoutDiacritics(v.text);
    spec = {
      ...spec,
      text,
      source: quranSource(v.sname, v.ayah),
      adjust: [],
      letters: [],
      marks: [],
    };
    sealText = text;
    word = 0;
    letter = null;
    quranResults = [];
    quranQuery = `${v.sname}: ${v.ayah}`;
  }

  /* CL8: manual adjustment of one word */
  $: if (word >= words.length) word = Math.max(0, words.length - 1);
  $: if (letter !== null && letter >= glyphCount) letter = null;
  $: current = spec.adjust.find((a) => a.word === word);
  /** Zero-advance glyphs are diacritics, adjusted independently of their letters. */
  const isMarkGlyph = (w: number, l: number | null) =>
    l !== null && (glyphAdvances[w]?.[l] ?? 1) === 0;
  $: selectedIsMark = isMarkGlyph(word, letter);
  $: currentLetter = (selectedIsMark ? spec.marks : spec.letters).find(
    (a) => a.word === word && a.letter === letter,
  );

  function nudge(dx: number, dy: number, ds: number) {
    const a: WordAdjust = current ?? { word, dx: 0, dy: 0, scale: 1 };
    const next = {
      word,
      dx: Math.min(50, Math.max(-50, +(a.dx + dx).toFixed(2))),
      dy: Math.min(50, Math.max(-50, +(a.dy + dy).toFixed(2))),
      scale: Math.min(5, Math.max(0.2, +(a.scale + ds).toFixed(2))),
    };
    const rest = spec.adjust.filter((x) => x.word !== word);
    const neutral = next.dx === 0 && next.dy === 0 && next.scale === 1;
    set(
      "adjust",
      neutral ? rest : [...rest, next].sort((x, y) => x.word - y.word),
    );
  }

  function nudgeLetter(dx: number, dy: number, ds: number, dr = 0) {
    if (letter === null) return;
    const key = isMarkGlyph(word, letter) ? "marks" : "letters";
    const list = key === "marks" ? spec.marks : spec.letters;
    const a: LetterAdjust = currentLetter ?? {
      word,
      letter,
      dx: 0,
      dy: 0,
      scale: 1,
      rotate: 0,
    };
    const next: LetterAdjust = {
      word,
      letter,
      dx: Math.min(50, Math.max(-50, +(a.dx + dx).toFixed(2))),
      dy: Math.min(50, Math.max(-50, +(a.dy + dy).toFixed(2))),
      scale: Math.min(5, Math.max(0.2, +(a.scale + ds).toFixed(2))),
      rotate: Math.min(180, Math.max(-180, +(a.rotate + dr).toFixed(1))),
    };
    const rest = list.filter(
      (x) => !(x.word === word && x.letter === letter),
    );
    const neutral =
      next.dx === 0 && next.dy === 0 && next.scale === 1 && next.rotate === 0;
    set(
      key,
      neutral
        ? rest
        : [...rest, next].sort(
            (x, y) => x.word - y.word || x.letter - y.letter,
          ),
    );
  }

  function move(dx: number, dy: number, ds = 0, dr = 0) {
    if (editLevel === "letter" && letter !== null) nudgeLetter(dx, dy, ds, dr);
    else if (!dr) nudge(dx, dy, ds);
  }

  const resetWord = () =>
    set(
      "adjust",
      spec.adjust.filter((x) => x.word !== word),
    );
  const resetLetter = () => {
    if (letter !== null)
      set(
        selectedIsMark ? "marks" : "letters",
        (selectedIsMark ? spec.marks : spec.letters).filter(
          (x) => !(x.word === word && x.letter === letter),
        ),
      );
  };
  const resetAll = () => {
    set("adjust", []);
    set("letters", []);
    set("marks", []);
  };
  function setLevel(level: "word" | "letter") {
    editLevel = level;
    if (level === "letter" && letter === null && glyphCount > 0) letter = 0;
  }
  const selectWord = (i: number) => {
    word = i;
    letter = editLevel === "letter" && (glyphs[i] ?? 0) > 0 ? 0 : null;
  };

  /* CL11: direct manipulation: click a word or letter, drag it, or nudge with arrows */
  let dragging: {
    pointerId: number;
    kind: "word" | "letter";
    word: number;
    letter: number | null;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    currentDx: number;
    currentDy: number;
    lastX: number;
    lastY: number;
    frame: ReturnType<typeof setTimeout> | null;
    emPerPx: number;
  } | null = null;

  function previewEmPerPx(): number {
    const svg = previewEl?.querySelector("svg");
    if (!svg) return 0;
    const vb = svg
      .getAttribute("viewBox")
      ?.split(/[\s,]+/)
      .map(Number);
    const rect = svg.getBoundingClientRect();
    if (!vb || vb.length !== 4 || !rect.width) return 0;
    return vb[2] / rect.width / (font?.unitsPerEm ?? 1000);
  }

  /** Select the word/letter under the pointer (letter click also switches to letter level). */
  function pickFromEvent(event: PointerEvent) {
    const el = event.target as Element | null;
    const letterEl = el?.closest?.("[data-letter]") as Element | null;
    if (letterEl) {
      const w = Number(letterEl.getAttribute("data-word"));
      const l = Number(letterEl.getAttribute("data-letter"));
      if (Number.isInteger(w) && Number.isInteger(l)) {
        word = w;
        // in word mode a click picks the word; switch to "حرف" to pick a glyph
        letter = editLevel === "letter" ? l : null;
      }
      return;
    }
    const wordEl = el?.closest?.("[data-word]") as Element | null;
    if (wordEl) {
      const w = Number(wordEl.getAttribute("data-word"));
      if (Number.isInteger(w)) {
        word = w;
        letter = null;
      }
    }
  }

  function dragStart(event: PointerEvent) {
    if (tab === "draw") return;
    if (event.button !== 0 || !previewEl) return;
    pickFromEvent(event);
    if (!words.length) return;
    const emPerPx = previewEmPerPx();
    if (!emPerPx) return;
    const kind: "word" | "letter" =
      editLevel === "letter" && letter !== null ? "letter" : "word";
    const base =
      kind === "letter"
        ? (isMarkGlyph(word, letter) ? spec.marks : spec.letters).find(
            (a) => a.word === word && a.letter === letter,
          )
        : spec.adjust.find((a) => a.word === word);
    dragging = {
      pointerId: event.pointerId,
      kind,
      word,
      letter: kind === "letter" ? letter : null,
      startX: event.clientX,
      startY: event.clientY,
      dx: base?.dx ?? 0,
      dy: base?.dy ?? 0,
      currentDx: base?.dx ?? 0,
      currentDy: base?.dy ?? 0,
      lastX: event.clientX,
      lastY: event.clientY,
      frame: null,
      emPerPx,
    };
    event.preventDefault();
    window.addEventListener("pointermove", dragMove);
    window.addEventListener("pointerup", dragEnd);
    window.addEventListener("pointercancel", dragEnd);
  }

  /** Screen-space movement → composition units (undo the whole-turn angle). */
  function toCompositionDelta(
    sx: number,
    sy: number,
  ): { x: number; y: number } {
    const rad = (spec.angle * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: c * sx + s * sy, y: -s * sx + c * sy };
  }

  function draggedGroup(): SVGGElement | null {
    if (!dragging || !previewEl) return null;
    const wordEl = previewEl.querySelector(
      `g.cali-word[data-word="${dragging.word}"]`,
    ) as SVGGElement | null;
    if (dragging.kind === "letter" && dragging.letter !== null) {
      return (
        (wordEl?.querySelector(
          `g.cali-letter[data-letter="${dragging.letter}"]`,
        ) as SVGGElement | null) ?? null
      );
    }
    return wordEl;
  }

  /** Move only the selected SVG group while dragging; the note changes once on pointerup. */
  function applyDragPreview() {
    if (!dragging) return;
    const sx = (dragging.lastX - dragging.startX) * dragging.emPerPx;
    const sy = (dragging.lastY - dragging.startY) * dragging.emPerPx;
    const delta = toCompositionDelta(sx, sy);
    dragging.currentDx = +Math.min(
      50,
      Math.max(-50, dragging.dx + delta.x),
    ).toFixed(2);
    dragging.currentDy = +Math.min(
      50,
      Math.max(-50, dragging.dy + delta.y),
    ).toFixed(2);
    const upem = font?.unitsPerEm ?? 1000;
    draggedGroup()?.setAttribute(
      "transform",
      `translate(${(sx * upem).toFixed(2)} ${(sy * upem).toFixed(2)})`,
    );
  }

  function dragMove(event: PointerEvent) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    dragging.lastX = event.clientX;
    dragging.lastY = event.clientY;
    if (dragging.frame !== null) return;
    dragging.frame = setTimeout(() => {
      if (!dragging) return;
      dragging.frame = null;
      applyDragPreview();
    }, 16);
  }

  function dragEnd(event: PointerEvent) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    if (dragging.frame !== null) clearTimeout(dragging.frame);
    dragging.lastX = event.clientX;
    dragging.lastY = event.clientY;
    applyDragPreview();
    draggedGroup()?.removeAttribute("transform");
    const d = dragging;
    dragging = null;
    if (d.kind === "letter" && d.letter !== null) {
      const key = isMarkGlyph(d.word, d.letter) ? "marks" : "letters";
      const list = key === "marks" ? spec.marks : spec.letters;
      const base = list.find(
        (a) => a.word === d.word && a.letter === d.letter,
      );
      const next: LetterAdjust = {
        word: d.word,
        letter: d.letter,
        dx: d.currentDx,
        dy: d.currentDy,
        scale: base?.scale ?? 1,
        rotate: base?.rotate ?? 0,
      };
      const rest = list.filter(
        (x) => !(x.word === d.word && x.letter === d.letter),
      );
      const neutral =
        next.dx === 0 && next.dy === 0 && next.scale === 1 && next.rotate === 0;
      set(
        key,
        neutral
          ? rest
          : [...rest, next].sort(
              (x, y) => x.word - y.word || x.letter - y.letter,
            ),
      );
    } else {
      const base = spec.adjust.find((a) => a.word === d.word);
      const next: WordAdjust = {
        word: d.word,
        dx: d.currentDx,
        dy: d.currentDy,
        scale: base?.scale ?? 1,
      };
      const rest = spec.adjust.filter((x) => x.word !== d.word);
      const neutral = next.dx === 0 && next.dy === 0 && next.scale === 1;
      set(
        "adjust",
        neutral ? rest : [...rest, next].sort((x, y) => x.word - y.word),
      );
    }
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragEnd);
    window.removeEventListener("pointercancel", dragEnd);
  }

  /* ── CL25: brush drawing ── */

  function vbNumbers(vb: string): [number, number, number, number] {
    const n = vb.split(/\s+/).map(Number);
    return n.length === 4 && n.every(Number.isFinite) ? (n as [number, number, number, number]) : [-3 * em, -2 * em, 6 * em, 4 * em];
  }

  /** A canvas around the composition with room to draw (or a blank sheet when there is nothing yet). */
  function fitCanvas(vb: string): string {
    if (!vb) return [-3 * em, -2.2 * em, 6 * em, 4 * em].join(" ");
    const [x, y, w, h] = vbNumbers(vb);
    const mx = Math.max(w * 0.25, em * 0.8);
    const my = Math.max(h * 0.35, em * 0.8);
    return [x - mx, y - my, w + 2 * mx, h + 2 * my].map((n) => +n.toFixed(1)).join(" ");
  }

  function pickBrush(id: string) {
    const preset = getBrushPreset(id);
    if (!preset) return;
    brushPresetId = id;
    nib = nibFromPreset(preset, brushColor);
    if (preset.smoothing !== undefined) smoothing = preset.smoothing;
  }

  function setNib<K extends keyof NibSettings>(key: K, value: NibSettings[K]) {
    nib = clampNib({ ...nib, [key]: value });
    brushPresetId = "";
  }

  function pickScript(id: string) {
    scriptId = id;
    alifDots = ALIF_DOTS.find((s) => s.id === id)?.dots ?? alifDots;
  }

  /** Screen point → composition units (before the whole-turn angle), through the fixed canvas. */
  function canvasPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const ctm = drawSvgEl?.getScreenCTM();
    if (!drawSvgEl || !ctm) return null;
    const point = drawSvgEl.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const p = point.matrixTransform(ctm.inverse());
    const rad = (spec.angle * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: c * p.x + s * p.y, y: -s * p.x + c * p.y };
  }

  function rawPointer(e: PointerEvent): RawPointer | null {
    const p = canvasPoint(e.clientX, e.clientY);
    if (!p) return null;
    const ev = e as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number };
    return {
      x: p.x,
      y: p.y,
      pressure: e.pressure,
      pointerType: e.pointerType,
      time: e.timeStamp,
      altitude: ev.altitudeAngle,
      azimuth: ev.azimuthAngle,
      tiltX: e.tiltX,
      tiltY: e.tiltY,
      twist: e.twist,
    };
  }

  /**
   * The stroke (brush or old outline) under a screen point, as the composition
   * draws it. `radius` (screen px) makes a disc, so thin and tapered ink is
   * still easy to hit; the centre wins, then the nearest ring.
   */
  function strokeAt(clientX: number, clientY: number, radius = 0): { kind: "strokes" | "draw"; index: number } | null {
    const svg = previewEl?.querySelector("svg") as SVGSVGElement | null;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const inv = ctm.inverse();
    const probes: DOMPoint[] = [];
    for (const r of radius > 0 ? [0, radius / 2, radius] : [0]) {
      const n = r === 0 ? 1 : 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const point = svg.createSVGPoint();
        point.x = clientX + Math.cos(a) * r;
        point.y = clientY + Math.sin(a) * r;
        const p = point.matrixTransform(inv);
        probes.push(new DOMPoint(p.x, p.y));
      }
    }
    const paths = [...previewEl.querySelectorAll<SVGPathElement>("path[data-stroke-index], path[data-draw-index]")].reverse();
    for (const probe of probes) {
      for (const path of paths) {
        if (!path.isPointInFill?.(probe)) continue;
        if (path.dataset.strokeIndex !== undefined) return { kind: "strokes", index: Number(path.dataset.strokeIndex) };
        return { kind: "draw", index: Number(path.dataset.drawIndex) };
      }
    }
    return null;
  }

  function eraseAt(event: PointerEvent) {
    if (eraserMode !== "stroke") {
      // CL33: cut out what is under the disc, or take the texture off what it touches
      const p = canvasPoint(event.clientX, event.clientY);
      if (!p) return;
      eraserAt = p;
      const r = eraserSize * em;
      const next = eraserMode === "cut" ? cutStrokes(spec.strokes, p.x, p.y, r) : restoreStrokes(spec.strokes, p.x, p.y, r);
      if (next === spec.strokes) return;
      if (!eraseSnapped) {
        snapshotInk();
        eraseSnapped = true;
      }
      set("strokes", next);
      selectedStroke = null;
      return;
    }
    const hit = strokeAt(event.clientX, event.clientY, 8);
    if (!hit || !Number.isInteger(hit.index)) return;
    if (hit.kind === "strokes") {
      setInk(spec.strokes.filter((_, i) => i !== hit.index));
      selectedStroke = null;
    } else setInk(spec.strokes, spec.draw.filter((_, i) => i !== hit.index));
  }

  /* ── CL29: replay ── */

  function replayTick(now: number) {
    if (!replaying || !replayPlan) return;
    const dt = now - replayClock;
    replayClock = now;
    replayT = Math.min(replayPlan.duration, replayT + dt * replaySpeed);
    if (replayT >= replayPlan.duration) {
      replaying = false;
      return;
    }
    replayFrame = requestAnimationFrame(replayTick);
  }

  function playReplay() {
    if (!spec.strokes.length) return;
    drawCancel();
    selectedStroke = null;
    replayPlan = planReplay(spec.strokes, { em });
    if (replayT >= replayPlan.duration) replayT = 0;
    replaying = true;
    replayClock = performance.now();
    cancelAnimationFrame(replayFrame);
    replayFrame = requestAnimationFrame(replayTick);
  }

  function pauseReplay() {
    replaying = false;
    cancelAnimationFrame(replayFrame);
  }

  function stopReplay() {
    pauseReplay();
    replayPlan = null;
    replayT = 0;
  }

  function scrubReplay(ms: number) {
    if (!replayPlan) replayPlan = planReplay(spec.strokes, { em });
    pauseReplay();
    replayT = Math.min(replayPlan.duration, Math.max(0, ms));
  }

  const seconds = (ms: number) => (ms / 1000).toFixed(1);

  function drawDown(event: PointerEvent) {
    if (!drawingMode || event.button !== 0 || replayPlan) return;
    event.preventDefault();
    drawSvgEl?.focus({ preventScroll: true });
    if (drawTool === "select") {
      const hit = strokeAt(event.clientX, event.clientY, 6);
      selectedStroke = hit?.kind === "strokes" ? hit.index : null;
      return;
    }
    if (drawTool === "edit") {
      editDown(event);
      return;
    }
    if (drawTool === "eraser") {
      erasing = true;
      eraseSnapped = false;
      drawingPointer = event.pointerId;
      eraseAt(event);
    } else {
      const raw = rawPointer(event);
      if (!raw) return;
      capture = new StrokeCapture({ smoothing, simulatePressure, em });
      strokeStartedAt = Date.now();
      capture.add(raw);
      drawingPointer = event.pointerId;
      liveStroke = { nib: { ...nib }, points: capture.points.slice() };
    }
    try {
      drawSvgEl?.setPointerCapture?.(event.pointerId);
    } catch {
      // synthetic/older pointer implementations may not have an active pointer
    }
  }

  function drawMove(event: PointerEvent) {
    if (handleDrag && handleDrag.pointerId === event.pointerId) {
      editMove(event);
      return;
    }
    if (drawTool === "eraser" && eraserMode !== "stroke") eraserAt = canvasPoint(event.clientX, event.clientY);
    if (drawingPointer !== event.pointerId) return;
    event.preventDefault();
    if (erasing) {
      eraseAt(event);
      return;
    }
    if (!capture) return;
    const coalesced = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    for (const e of coalesced.length ? coalesced : [event]) {
      const raw = rawPointer(e);
      if (raw) capture.add(raw);
    }
    // redraw the live ink once per frame, however fast the pen reports
    if (!liveFrame) {
      liveFrame = requestAnimationFrame(() => {
        liveFrame = 0;
        if (capture) liveStroke = { nib: { ...nib }, points: capture.points.slice() };
      });
    }
  }

  function drawUp(event: PointerEvent) {
    if (handleDrag && handleDrag.pointerId === event.pointerId) {
      editUp(event);
      return;
    }
    if (drawingPointer !== event.pointerId) return;
    drawingPointer = null;
    try {
      drawSvgEl?.releasePointerCapture?.(event.pointerId);
    } catch {
      // synthetic pointer: nothing to release
    }
    if (erasing) {
      erasing = false;
      return;
    }
    if (!capture) return;
    const raw = rawPointer(event);
    const points = capture.finish(raw ?? undefined);
    device = {
      pen: event.pointerType === "pen" || device.pen,
      pressure: capture.sawPressure || device.pressure,
      tilt: capture.sawTilt || device.tilt,
      twist: capture.sawTwist || device.twist,
    };
    capture = null;
    liveStroke = null;
    if (liveFrame) cancelAnimationFrame(liveFrame);
    liveFrame = 0;
    if (!points.length) return;
    if (spec.strokes.length >= MAX_BRUSH_STROKES) {
      problems = [t("calligraphy.tooManyStrokes")];
      return;
    }
    let next: BrushStroke[] = [
      ...spec.strokes,
      {
        id: newStrokeId(),
        preset: brushPresetId || undefined,
        startedAt: strokeStartedAt || undefined,
        nib: { ...nib },
        points: cleanAsYouDraw ? cleanStroke(points, { em, strength: cleanStrength }).map((q) => ({ ...q })) : points.map((q) => ({ ...q })),
      },
    ];
    // CL32: a new mark lands at its optical place, against the marks already there
    if (snapMarks) next = applyPlacements(next, suggestPlacements(next, { em, gap: markGap, only: next.length - 1 }));
    setInk(next);
  }

  function drawCancel() {
    drawingPointer = null;
    erasing = false;
    capture = null;
    liveStroke = null;
  }

  /* ── CL30: ink history and the skeleton editor ── */

  function snapshotInk() {
    inkPast = [...inkPast, { strokes: spec.strokes, draw: spec.draw }].slice(-200);
    inkFuture = [];
  }

  /** Change the ink as one undoable step. */
  function setInk(strokes: BrushStroke[], draw: DrawStroke[] = spec.draw) {
    snapshotInk();
    set("strokes", strokes);
    if (draw !== spec.draw) set("draw", draw);
  }

  function restoreInk(to: InkSnapshot) {
    set("strokes", to.strokes);
    set("draw", to.draw);
    selectedStroke = null;
    editHandles = [];
    activeHandle = null;
  }

  function undoDrawing() {
    const prev = inkPast[inkPast.length - 1];
    if (!prev) return;
    inkPast = inkPast.slice(0, -1);
    inkFuture = [{ strokes: spec.strokes, draw: spec.draw }, ...inkFuture].slice(0, 200);
    restoreInk(prev);
  }

  function redoDrawing() {
    const [next, ...rest] = inkFuture;
    if (!next) return;
    inkFuture = rest;
    inkPast = [...inkPast, { strokes: spec.strokes, draw: spec.draw }].slice(-200);
    restoreInk(next);
  }

  function clearDrawing() {
    setInk([], []);
    selectedStroke = null;
  }

  /** Re-ink strokes with the current nib (their pen samples are kept, so this is lossless). */
  function applyNib(which: "selected" | "all") {
    setInk(spec.strokes.map((s, i) => (which === "all" || i === selectedStroke ? { ...s, nib: { ...nib }, preset: brushPresetId || undefined } : s)));
  }

  /** CL31: clean the selected stroke or every stroke at the chosen strength, as one undoable step. */
  function cleanStrokes(which: "selected" | "all") {
    let removed = 0;
    let maxShift = 0;
    let count = 0;
    const next = spec.strokes.map((s, i) => {
      if (which !== "all" && i !== selectedStroke) return s;
      const points = cleanStroke(s.points, { em, strength: cleanStrength });
      if (points === s.points) return s;
      const r = cleanupReport(s.points, points, em);
      removed += r.removed;
      maxShift = Math.max(maxShift, r.maxShift);
      count++;
      return { ...s, points };
    });
    if (!count) {
      cleanMessage = t("calligraphy.cleanNothing");
      return;
    }
    const keep = selectedStroke;
    setInk(next);
    if (which === "selected") selectedStroke = keep;
    cleanMessage = t("calligraphy.cleanReport", { n: count, removed, shift: (maxShift * 100).toFixed(1) });
  }

  /** CL32: move every mark to its suggested place (one undoable step). */
  function placeMarks() {
    const ps = suggestPlacements(spec.strokes, { em, gap: markGap });
    if (!ps.length) {
      markMessage = t("calligraphy.marksInPlace");
      return;
    }
    setInk(applyPlacements(spec.strokes, ps));
    markMessage = t("calligraphy.marksPlaced", { n: ps.length });
  }

  /** CL32: the writer says whether the selected stroke is a mark. */
  function setSelectedMark(isMark: boolean) {
    if (selectedStroke === null) return;
    const i = selectedStroke;
    const s = spec.strokes[i];
    const mark = isMark ? (guessMark({ ...s, mark: undefined }, em) ?? "mark") : "none";
    setInk(spec.strokes.map((st, k) => (k === i ? { ...st, mark } : st)));
    selectedStroke = i;
  }

  function deleteSelected() {
    if (selectedStroke === null) return;
    const i = selectedStroke;
    setInk(spec.strokes.filter((_, k) => k !== i));
    selectedStroke = null;
  }

  function selectForEdit(index: number | null) {
    selectedStroke = index;
    activeHandle = null;
    const st = index !== null ? spec.strokes[index] : undefined;
    editHandles = st ? skeletonHandles(st.points, { em }) : [];
  }

  /** The stroke being edited, with new samples (no history: the drag took its snapshot). */
  function replaceEdited(points: BrushStroke["points"]) {
    if (selectedStroke === null) return;
    const i = selectedStroke;
    spec = { ...spec, strokes: spec.strokes.map((st, k) => (k === i ? { ...st, points } : st)) };
  }

  function editDown(event: PointerEvent) {
    const p = canvasPoint(event.clientX, event.clientY);
    if (!p) return;
    const st = editStroke;
    if (st) {
      const h = handleAt(st.points, editHandles, p.x, p.y, handleR * 2.2);
      if (h >= 0) {
        activeHandle = h;
        snapshotInk();
        handleDrag = { pointerId: event.pointerId, h, x0: p.x, y0: p.y, base: st.points, moved: false };
        try {
          drawSvgEl?.setPointerCapture?.(event.pointerId);
        } catch {
          // synthetic pointer: nothing to capture
        }
        return;
      }
    }
    const hit = strokeAt(event.clientX, event.clientY, 6);
    selectForEdit(hit?.kind === "strokes" ? hit.index : null);
  }

  function editMove(event: PointerEvent) {
    if (!handleDrag) return;
    event.preventDefault();
    const p = canvasPoint(event.clientX, event.clientY);
    if (!p) return;
    const dx = p.x - handleDrag.x0;
    const dy = p.y - handleDrag.y0;
    if (Math.hypot(dx, dy) > 0.5) handleDrag.moved = true;
    replaceEdited(moveHandle(handleDrag.base, editHandles, handleDrag.h, dx, dy));
  }

  function editUp(event: PointerEvent) {
    if (!handleDrag) return;
    try {
      drawSvgEl?.releasePointerCapture?.(event.pointerId);
    } catch {
      // synthetic pointer: nothing to release
    }
    // a click on a handle without a drag changes nothing: drop its snapshot
    if (!handleDrag.moved) inkPast = inkPast.slice(0, -1);
    handleDrag = null;
  }

  /** Double-click on the centre line: a new handle there. */
  function editDoubleClick(event: MouseEvent) {
    if (drawTool !== "edit" || !editStroke) return;
    const p = canvasPoint(event.clientX, event.clientY);
    if (!p) return;
    const i = sampleAt(editStroke.points, p.x, p.y, handleR * 3);
    if (i < 0) return;
    const added = addHandle(editHandles, i);
    editHandles = added.handles;
    activeHandle = added.h;
  }

  /** Arrow keys nudge the active handle (Shift: five times further); each nudge can be undone. */
  function nudgeHandle(dx: number, dy: number) {
    const st = editStroke;
    if (!st || activeHandle === null) return;
    snapshotInk();
    replaceEdited(moveHandle(st.points, editHandles, activeHandle, dx, dy));
  }

  function drawKeydown(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z") {
      event.preventDefault();
      if (event.shiftKey) redoDrawing();
      else undoDrawing();
    } else if (mod && key === "y") {
      event.preventDefault();
      redoDrawing();
    } else if (event.key === "[" || event.key === "]") {
      event.preventDefault();
      setNib("size", +(nib.size * (event.key === "]" ? 1.15 : 1 / 1.15)).toFixed(4));
    } else if (drawTool === "edit" && activeHandle !== null && event.key.startsWith("Arrow")) {
      event.preventDefault();
      const step = em * (event.shiftKey ? 0.05 : 0.01);
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [0, 0];
      nudgeHandle(d[0], d[1]);
    } else if (event.key === "Escape" && drawTool === "edit" && selectedStroke !== null) {
      event.preventDefault();
      selectForEdit(null);
    } else if ((event.key === "Delete" || event.key === "Backspace") && selectedStroke !== null) {
      event.preventDefault();
      deleteSelected();
    } else if (!mod && key === "a") drawTool = "edit";
    else if (!mod && key === "b") drawTool = "pen";
    else if (!mod && key === "e") drawTool = "eraser";
    else if (!mod && key === "v") drawTool = "select";
  }

  function previewKeydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 0.25 : event.altKey ? 0.01 : 0.05;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    event.preventDefault();
    const delta = toCompositionDelta(dx, dy);
    move(delta.x, delta.y);
  }

  /** Mark the selected word/letter on the rendered SVG (after @html updates). */
  function markSelection(
    _html: string,
    w: number,
    l: number | null,
    _version: number,
  ) {
    void tick().then(() => {
      if (!previewEl) return;
      for (const g of previewEl.querySelectorAll("g[data-picked]"))
        g.removeAttribute("data-picked");
      const wordEl = previewEl.querySelector(`g.cali-word[data-word="${w}"]`);
      wordEl?.setAttribute("data-picked", "word");
      if (l !== null)
        wordEl
          ?.querySelector(`g.cali-letter[data-letter="${l}"]`)
          ?.setAttribute("data-picked", "letter");
    });
  }
  $: markSelection(preview, word, letter, $calligraphyVersion);

  /* Standalone SVG/PNG and workspace exports */
  $: exportable =
    preview.includes("<svg") && !drawnAsText && !$calligraphyError;
  function fileStemOf(text: string): string {
    const stem = text
      .trim()
      .replace(/[\r\n]+/g, " ")
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/[.\s]+$/, "")
      .slice(0, 40);
    return stem || "calligraphy";
  }
  const fileStem = () => fileStemOf(spec.text);
  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function exportSvg() {
    const composition = await composeWhenReady(spec);
    if (!composition?.svg) return;
    download(
      new Blob([composition.svg], { type: "image/svg+xml;charset=utf-8" }),
      `${fileStem()}.svg`,
    );
  }

  async function rasterizePng(
    svg: string,
    width: number,
    height: number,
    background: typeof pngBackground,
  ): Promise<Blob | null> {
    const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    try {
      const image = new Image();
      image.decoding = "async";
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("SVG rasterisation failed"));
        image.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      if (background !== "transparent") {
        ctx.fillStyle = background === "paper" ? "#fbf7ea" : "#ffffff";
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(image, 0, 0, width, height);
      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function pngBlob(): Promise<Blob | null> {
    const composition = await composeWhenReady(spec);
    if (!composition?.svg) return null;
    const height = Math.max(
      200,
      Math.round((pngWidth * composition.height) / composition.width),
    );
    return rasterizePng(composition.svg, pngWidth, height, pngBackground);
  }

  async function exportPng() {
    const blob = await pngBlob();
    if (blob) download(blob, `${fileStem()}.png`);
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      exportNotice = t("calligraphy.copied");
    } catch {
      exportNotice = t("calligraphy.copyFailed");
    }
  }

  async function copySvg() {
    const composition = await composeWhenReady(spec);
    if (composition?.svg) await copyText(composition.svg);
  }

  async function copyPng() {
    try {
      const blob = await pngBlob();
      if (!blob || typeof ClipboardItem === "undefined")
        throw new Error("clipboard");
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      exportNotice = t("calligraphy.copied");
    } catch {
      exportNotice = t("calligraphy.copyFailed");
    }
  }

  async function copyTikz() {
    const composition = await composeWhenReady(spec);
    const tikz = composition?.svg ? calligraphyToTikz(composition.svg) : null;
    if (tikz) await copyText(`${tikz.definitions}\n${tikz.picture}`);
    else exportNotice = t("calligraphy.copyFailed");
  }

  async function saveAsset(kind: "svg" | "png") {
    try {
      const composition = await composeWhenReady(spec);
      if (!composition?.svg) return;
      const workspace = await getWorkspaceDir();
      const name = `${fileStem()}.${kind}`;
      let bytes: Uint8Array;
      if (kind === "svg") bytes = new TextEncoder().encode(composition.svg);
      else {
        const blob = await pngBlob();
        if (!blob) return;
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
      const saved = await copyFileToAssets(workspace, name, Array.from(bytes));
      exportNotice = t("calligraphy.assetSaved", { name: saved });
    } catch (e) {
      exportNotice = t("calligraphy.assetFailed", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async function exportAll() {
    const count = await exportAllCalligraphy(noteContent);
    exportNotice = count ? t("calligraphy.exportedAll", { count }) : t("calligraphy.noCalligraphyBlocks");
  }

  function save() {
    if (spec.lang && !LANG_RE.test(spec.lang)) {
      problems = [`لغة غير صالحة: ${spec.lang}`];
      return;
    }
    if (
      spec.text.length > MAX_CALLIGRAPHY_CHARS ||
      specWords(spec.text).length > MAX_CALLIGRAPHY_WORDS
    ) {
      problems = [
        `النص أطول من الحد المسموح (${MAX_CALLIGRAPHY_WORDS} كلمة / ${MAX_CALLIGRAPHY_CHARS} حرف)`,
      ];
      return;
    }
    if (!spec.text.trim() && !isOrnamentOnly(spec)) return;
    const parsed = parseCalligraphy(serializeCalligraphy(spec));
    if (parsed.problems.length) {
      problems = parsed.problems;
      return;
    }
    const out = serializeCalligraphy(parsed.spec);
    void rememberHistory(parsed.spec);
    if (editing && pos !== undefined && updateAt) {
      if (updateAt(pos, out)) {
        dispatch("close");
        return;
      }
      problems = ["لم تعد اللوحة موجودة؛ لم يُحفظ التعديل"];
      return;
    }
    insertAtCursor("\n" + calligraphyMarkdown(parsed.spec) + "\n");
    dispatch("close");
  }

  const checkLabel: Record<CalligraphyQuranCheck, MessageKey> = {
    ok: "calligraphy.sourceOk",
    differs: "calligraphy.sourceDiffers",
    unknown: "calligraphy.sourceUnknown",
  };
  const colorChoice = (value: string) =>
    value === "" ? "" : hasNamedColor(value) ? value : "custom";
  const drawColor = (value: string) => (hasNamedColor(value) ? NAMED_COLORS[value] : value);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="dialog-overlay"
  on:click={() => dispatch("close")}
  on:keydown
  role="presentation"
>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div
    class="dialog calligraphy-dialog"
    on:click|stopPropagation
    on:keydown
    role="dialog"
    aria-label={t(
      editing ? "calligraphy.editTitle" : "calligraphy.dialogTitle",
    )}
  >
    <h3>{t(editing ? "calligraphy.editTitle" : "calligraphy.dialogTitle")}</h3>

    <div class="body">
      <div class="controls">
        <div
          class="tabs"
          role="tablist"
          aria-label={t("calligraphy.dialogTitle")}
        >
          {#each TABS as item (item.id)}
            <button
              role="tab"
              aria-selected={tab === item.id}
              class:on={tab === item.id}
              on:click={() => (tab = item.id)}>{t(item.label)}</button
            >
          {/each}
        </div>
        {#if problems.length}
          <p class="check check-unknown" aria-live="polite">
            {problems.join(" · ")}
          </p>
        {/if}

        <div class="tab-scroll">
        {#if tab === "library"}
          <details class="presets" data-focus="presets" open>
            <summary>{t("calligraphy.presets")}</summary>
            <p class="hint">{t("calligraphy.presetHint")}</p>
            <div class="preset-grid">
              {#each presets as p, i (p.id)}
                <div class="preset">
                  <div
                    class="preset-thumb"
                    title={t("calligraphy.presetPreview")}
                  >
                    {@html presetPreviews[i]}
                  </div>
                  <div class="preset-name">
                    {p.nameAr}
                    {#if p.builtin}<span class="badge"
                        >{t("calligraphy.presetBuiltin")}</span
                      >{/if}
                  </div>
                  <div class="row">
                    <button
                      class="chip"
                      on:click={() => applyPresetToSpec(p, "all")}
                      >{t("calligraphy.presetAll")}</button
                    >
                    <button
                      class="chip"
                      on:click={() => applyPresetToSpec(p, "look")}
                      >{t("calligraphy.presetLook")}</button
                    >
                    <button
                      class="chip"
                      on:click={() => applyPresetToSpec(p, "layout")}
                      >{t("calligraphy.presetLayout")}</button
                    >
                    {#if !p.builtin}
                      <button class="chip" on:click={() => removePreset(p)}
                        >{t("calligraphy.presetDelete")}</button
                      >
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
            <div class="row preset-save">
              <input
                value={presetName}
                placeholder={t("calligraphy.presetName")}
                on:input={(e) => (presetName = e.currentTarget.value)}
              />
              <button class="chip" on:click={savePreset}
                >{t("calligraphy.presetSave")}</button
              >
            </div>
            {#if presetNotice}<p class="check check-ok" aria-live="polite">
                {presetNotice}
              </p>{/if}
            {#if presetProblems.length}<p class="check check-unknown">
                {presetProblems.join(" · ")}
              </p>{/if}
            {#if !userPresets.length && !presetProblems.length}<p class="hint">
                {t("calligraphy.presetsEmpty")}
              </p>{/if}
          </details>

          <details class="history" data-focus="history">
            <summary>{t("calligraphy.history")}</summary>
            {#if history.length}
              <div class="preset-grid">
                {#each history as e, i (e.id)}
                  <div class="preset">
                    <div class="preset-thumb">{@html historyPreviews[i]}</div>
                    <div class="preset-name">{e.name}</div>
                    <div class="row">
                      <button class="chip" on:click={() => restoreHistory(e)}
                        >{t("calligraphy.historyRestore")}</button
                      >
                      <button class="chip" on:click={() => deleteHistory(e)}
                        >{t("calligraphy.historyDelete")}</button
                      >
                    </div>
                  </div>
                {/each}
              </div>
              <div class="field">
                <span>{t("calligraphy.historyCompare")}</span>
                <div class="row">
                  <select
                    bind:value={compareA}
                    aria-label={t("calligraphy.historyA")}
                  >
                    <option value="">{t("calligraphy.historyA")}</option>
                    {#each history as e (e.id)}<option value={e.id}
                        >{e.name}</option
                      >{/each}
                  </select>
                  <select
                    bind:value={compareB}
                    aria-label={t("calligraphy.historyB")}
                  >
                    <option value="">{t("calligraphy.historyB")}</option>
                    {#each history as e (e.id)}<option value={e.id}
                        >{e.name}</option
                      >{/each}
                  </select>
                </div>
                {#if compareAIndex >= 0 && compareBIndex >= 0}
                  <div class="compare-grid">
                    <div class="preset-thumb">
                      {@html historyPreviews[compareAIndex]}
                    </div>
                    <div class="preset-thumb">
                      {@html historyPreviews[compareBIndex]}
                    </div>
                  </div>
                {/if}
              </div>
              <div class="row">
                <button class="chip" on:click={clearHistory}
                  >{t("calligraphy.historyClear")}</button
                >
              </div>
            {:else}
              <p class="hint">{t("calligraphy.historyEmpty")}</p>
            {/if}
            {#if historyNotice}<p class="hint" aria-live="polite">
                {historyNotice}
              </p>{/if}
            {#if historyProblems.length}<p class="check check-unknown">
                {historyProblems.join(" · ")}
              </p>{/if}
          </details>
        {/if}

        {#if tab === "content"}
          <label>
            <span>{t("calligraphy.text")}</span>
            <textarea
              dir={spec.dir}
              rows="2"
              value={spec.text}
              title={t("calligraphy.textHint")}
              on:input={(e) => set("text", e.currentTarget.value)}></textarea>
          </label>
          <div class="row" role="group" aria-label={t("calligraphy.quick")}>
            {#each QUICK as q}
              <button class="chip" on:click={() => quick(q)}
                >{t(q.label)}</button
              >
            {/each}
          </div>

          <details class="seal" data-focus="seal">
            <summary>{t("calligraphy.sealGenerator")}</summary>
            <p class="hint">{t("calligraphy.sealHint")}</p>
            <label>
              <span>{t("calligraphy.sealText")}</span>
              <input
                value={sealText}
                dir={spec.dir}
                on:input={(e) => {
                  sealTouched = true;
                  sealText = e.currentTarget.value;
                }}
              />
            </label>
            <div
              class="row"
              role="radiogroup"
              aria-label={t("calligraphy.sealGenerator")}
            >
              {#each SEAL_MODES as m}
                <button
                  role="radio"
                  aria-checked={sealMode === m}
                  class="chip"
                  class:on={sealMode === m}
                  on:click={() => (sealMode = m)}>{SEAL_LABELS[m]}</button
                >
              {/each}
            </div>
            <div class="row">
              <button
                class="chip"
                disabled={!sealText.trim()}
                on:click={generateSeal}>{t("calligraphy.generateSeal")}</button
              >
            </div>
            {#if sealNotice}<p class="hint" aria-live="polite">
                {sealNotice}
              </p>{/if}
          </details>
        {/if}

        {#if tab === "draw"}
          <div class="field draw-panel">
            <p class="hint">{t("calligraphy.drawHint")}</p>
            <div class="row" role="radiogroup" aria-label={t("calligraphy.drawTool")}>
              <button class="chip" role="radio" aria-checked={drawTool === "pen"} class:on={drawTool === "pen"} title="B" on:click={() => (drawTool = "pen")}>{t("calligraphy.pen")}</button>
              <button class="chip" role="radio" aria-checked={drawTool === "eraser"} class:on={drawTool === "eraser"} title="E" on:click={() => (drawTool = "eraser")}>{t("calligraphy.eraser")}</button>
              <button class="chip" role="radio" aria-checked={drawTool === "select"} class:on={drawTool === "select"} title="V" on:click={() => (drawTool = "select")}>{t("calligraphy.toolSelect")}</button>
              <button class="chip" role="radio" aria-checked={drawTool === "edit"} class:on={drawTool === "edit"} title={`${t("calligraphy.toolEditHint")} (A)`} on:click={() => (drawTool = "edit")}>{t("calligraphy.toolEdit")}</button>
              <span class="row-gap"></span>
              <button class="chip" disabled={!inkPast.length} title="Ctrl+Z" on:click={undoDrawing}>{t("calligraphy.undoStroke")}</button>
              <button class="chip" disabled={!inkFuture.length} title="Ctrl+Y" on:click={redoDrawing}>{t("calligraphy.redoStroke")}</button>
              <button class="chip" disabled={!spec.strokes.length && !spec.draw.length} on:click={clearDrawing}>{t("calligraphy.clearDraw")}</button>
            </div>
            {#if drawTool === "eraser"}
              <div class="row" role="radiogroup" aria-label={t("calligraphy.eraserMode")}>
                {#each [{ id: "stroke", label: t("calligraphy.eraseStroke"), hint: t("calligraphy.eraseStrokeHint") }, { id: "cut", label: t("calligraphy.eraseCut"), hint: t("calligraphy.eraseCutHint") }, { id: "restore", label: t("calligraphy.eraseRestore"), hint: t("calligraphy.eraseRestoreHint") }] as m}
                  <button class="chip" role="radio" aria-checked={eraserMode === m.id} class:on={eraserMode === m.id} title={m.hint} on:click={() => (eraserMode = m.id === "cut" ? "cut" : m.id === "restore" ? "restore" : "stroke")}>{m.label}</button>
                {/each}
                {#if eraserMode !== "stroke"}
                  <label>
                    <span>{t("calligraphy.eraserSize")}: {eraserSize.toFixed(2)}</span>
                    <input type="range" min="0.01" max="0.3" step="0.01" bind:value={eraserSize} />
                  </label>
                {/if}
              </div>
            {/if}

            <span class="caption">{t("calligraphy.nibs")}</span>
            <div class="nib-gallery" role="radiogroup" aria-label={t("calligraphy.nibs")}>
              {#each brushThumbs as b (b.preset.id)}
                <button
                  role="radio"
                  aria-checked={brushPresetId === b.preset.id}
                  class:on={brushPresetId === b.preset.id}
                  title={b.preset.hintAr}
                  on:click={() => pickBrush(b.preset.id)}
                >
                  {#if b.ink}
                    <svg viewBox="{b.ink.minX - 40} {b.ink.minY - 40} {b.ink.maxX - b.ink.minX + 80} {b.ink.maxY - b.ink.minY + 80}" aria-hidden="true">
                      <path d={b.ink.d} />
                    </svg>
                  {/if}
                  <span>{b.preset.labelAr}</span>
                </button>
              {/each}
            </div>

            <div class="grid nib-grid">
              <label>
                <span>{t("calligraphy.nibShape")}</span>
                <select value={nib.shape} on:change={(e) => setNib("shape", e.currentTarget.value as NibShape)}>
                  {#each NIB_SHAPES as shape}
                    <option value={shape}>{t(NIB_SHAPE_LABEL[shape])}</option>
                  {/each}
                </select>
              </label>
              <label>
                <span>{t("calligraphy.brush")}</span>
                <select value={brushColor} on:change={(e) => (brushColor = e.currentTarget.value)}>
                  {#each Object.keys(NAMED_COLORS) as c}
                    <option value={c}>{t(COLOR_LABEL[c])}</option>
                  {/each}
                </select>
              </label>
              <label>
                <span>{t("calligraphy.nibSize")}: {(nib.size * 100).toFixed(1)}٪</span>
                <input type="range" min="0.5" max="60" step="0.5" value={nib.size * 100} on:input={(e) => setNib("size", Number(e.currentTarget.value) / 100)} />
              </label>
              <label>
                <span>{t("calligraphy.nibAngle")}: {nib.angle}°</span>
                <input type="range" min="0" max="180" step="1" value={nib.angle} on:input={(e) => setNib("angle", Number(e.currentTarget.value))} />
              </label>
              {#if nib.shape !== "round"}
                <label>
                  <span>{t(nib.shape === "flat" ? "calligraphy.nibThin" : "calligraphy.nibAspect")}: {Math.round(nib.thin * 100)}٪</span>
                  <input type="range" min="2" max="100" step="1" value={nib.thin * 100} on:input={(e) => setNib("thin", Number(e.currentTarget.value) / 100)} />
                </label>
              {/if}
              <label>
                <span>{t("calligraphy.nibPressure")}: {Math.round(nib.pressure * 100)}٪</span>
                <input type="range" min="0" max="100" step="1" value={nib.pressure * 100} on:input={(e) => setNib("pressure", Number(e.currentTarget.value) / 100)} />
              </label>
              <label>
                <span>{t("calligraphy.nibCurve")}: {nib.curve.toFixed(2)}</span>
                <input type="range" min="0.2" max="4" step="0.05" value={nib.curve} on:input={(e) => setNib("curve", Number(e.currentTarget.value))} />
              </label>
              <label>
                <span>{t("calligraphy.opacity")}: {Math.round(nib.opacity * 100)}٪</span>
                <input type="range" min="5" max="100" step="1" value={nib.opacity * 100} on:input={(e) => setNib("opacity", Number(e.currentTarget.value) / 100)} />
              </label>
              <label title={t("calligraphy.nibSoftHint")}>
                <span>{t("calligraphy.nibSoft")}: {Math.round((nib.soft ?? 0) * 100)}٪</span>
                <input type="range" min="0" max="100" step="1" value={(nib.soft ?? 0) * 100} on:input={(e) => setNib("soft", Number(e.currentTarget.value) / 100)} />
              </label>
              <label title={t("calligraphy.nibLoadHint")}>
                <span>{t("calligraphy.nibLoad")}: {Math.round((nib.load ?? 1) * 100)}٪</span>
                <input type="range" min="10" max="100" step="1" value={(nib.load ?? 1) * 100} on:input={(e) => setNib("load", Number(e.currentTarget.value) / 100)} />
              </label>
              <label>
                <span>{t("calligraphy.taperStart")}: {nib.taperStart.toFixed(2)}</span>
                <input type="range" min="0" max="2" step="0.05" value={nib.taperStart} on:input={(e) => setNib("taperStart", Number(e.currentTarget.value))} />
              </label>
              <label>
                <span>{t("calligraphy.taperEnd")}: {nib.taperEnd.toFixed(2)}</span>
                <input type="range" min="0" max="2" step="0.05" value={nib.taperEnd} on:input={(e) => setNib("taperEnd", Number(e.currentTarget.value))} />
              </label>
              <label>
                <span>{t("calligraphy.nibTilt")}: {Math.round(nib.tilt * 100)}٪</span>
                <input type="range" min="0" max="100" step="1" value={nib.tilt * 100} on:input={(e) => setNib("tilt", Number(e.currentTarget.value) / 100)} />
              </label>
              <label>
                <span>{t("calligraphy.smoothing")}: {Math.round(smoothing * 100)}٪</span>
                <input type="range" min="0" max="90" step="1" value={smoothing * 100} on:input={(e) => (smoothing = Number(e.currentTarget.value) / 100)} />
              </label>
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" checked={nib.twist} on:change={(e) => setNib("twist", e.currentTarget.checked)} />{t("calligraphy.nibTwist")}</label>
              <label class="check"><input type="checkbox" bind:checked={simulatePressure} />{t("calligraphy.simulatePressure")}</label>
            </div>

            <span class="caption">{t("calligraphy.cleanup")}</span>
            <div class="row cleanup" role="radiogroup" aria-label={t("calligraphy.cleanStrength")}>
              {#each [{ value: 0.3, label: t("calligraphy.cleanLight") }, { value: 0.6, label: t("calligraphy.cleanMedium") }, { value: 1, label: t("calligraphy.cleanStrong") }] as level}
                <button class="chip" role="radio" aria-checked={cleanStrength === level.value} class:on={cleanStrength === level.value} on:click={() => (cleanStrength = level.value)}>{level.label}</button>
              {/each}
            </div>
            <div class="row">
              <button class="chip" disabled={selectedStroke === null} title={t("calligraphy.cleanHint")} on:click={() => cleanStrokes("selected")}>{t("calligraphy.cleanSelected")}</button>
              <button class="chip" disabled={!spec.strokes.length} title={t("calligraphy.cleanHint")} on:click={() => cleanStrokes("all")}>{t("calligraphy.cleanAll")}</button>
              <label class="check"><input type="checkbox" bind:checked={cleanAsYouDraw} />{t("calligraphy.cleanAsYouDraw")}</label>
            </div>
            {#if cleanMessage}<p class="hint" aria-live="polite">{cleanMessage}</p>{/if}

            <span class="caption">{t("calligraphy.marks")}</span>
            <div class="row">
              <label>
                <span>{t("calligraphy.markGap")}: {markGap.toFixed(1)}</span>
                <input type="range" min="0.2" max="1.5" step="0.1" bind:value={markGap} />
              </label>
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" bind:checked={showMarkHints} />{t("calligraphy.showMarkHints")}</label>
              <label class="check"><input type="checkbox" bind:checked={snapMarks} />{t("calligraphy.snapMarks")}</label>
            </div>
            <div class="row">
              <button class="chip" disabled={!spec.strokes.length} title={t("calligraphy.placeMarksHint")} on:click={placeMarks}>{t("calligraphy.placeMarks")}</button>
              {#if showMarkHints}<span class="hint">{t("calligraphy.markHintCount", { n: markSuggestions.length })}</span>{/if}
            </div>
            {#if markMessage}<p class="hint" aria-live="polite">{markMessage}</p>{/if}

            {#if selectedStroke !== null}
              <div class="row selected-stroke" aria-live="polite">
                <span>{t("calligraphy.strokeSelected", { n: selectedStroke + 1 })}</span>
                <button class="chip" on:click={() => applyNib("selected")}>{t("calligraphy.applyNibSelected")}</button>
                <button class="chip" on:click={deleteSelected}>{t("calligraphy.deleteStroke")}</button>
              </div>
              <div class="row selected-stroke">
                <span>{selectedKind ? t(`calligraphy.markKind_${selectedKind}`) : t("calligraphy.markKind_letter")}</span>
                {#if selectedKind}
                  <button class="chip" on:click={() => setSelectedMark(false)}>{t("calligraphy.notAMark")}</button>
                {:else}
                  <button class="chip" on:click={() => setSelectedMark(true)}>{t("calligraphy.isAMark")}</button>
                {/if}
              </div>
            {/if}
            {#if spec.strokes.length > 1}
              <div class="row"><button class="chip" on:click={() => applyNib("all")}>{t("calligraphy.applyNibAll")}</button></div>
            {/if}

            <span class="caption">{t("calligraphy.guides")}</span>
            <div class="row">
              <button class="chip" class:on={guides} title={t("calligraphy.guidesHint")} on:click={() => (guides = !guides)}>{t("calligraphy.guideGrid")}</button>
              <button class="chip" class:on={guideNuqta} title={t("calligraphy.nuqtaHint")} on:click={() => (guideNuqta = !guideNuqta)}>{t("calligraphy.guideNuqta")}</button>
              <button class="chip" class:on={guideAngle} on:click={() => (guideAngle = !guideAngle)}>{t("calligraphy.guideAngle")}</button>
              <button class="chip" on:click={() => (canvasVb = fitCanvas(previewVb))}>{t("calligraphy.fitCanvas")}</button>
            </div>
            {#if guideNuqta}
              <div class="grid">
                <label>
                  <span>{t("calligraphy.script")}</span>
                  <select value={scriptId} on:change={(e) => pickScript(e.currentTarget.value)}>
                    {#each ALIF_DOTS as s}
                      <option value={s.id}>{s.labelAr}</option>
                    {/each}
                  </select>
                </label>
                <label>
                  <span>{t("calligraphy.alifDots")}: {alifDots}</span>
                  <input type="range" min="1" max="12" step="1" value={alifDots} on:input={(e) => (alifDots = Number(e.currentTarget.value))} />
                </label>
              </div>
            {/if}
            <p class="hint device" aria-live="polite">
              {#if device.pen}
                {t("calligraphy.deviceStatus", {
                  pressure: t(device.pressure ? "calligraphy.yes" : "calligraphy.no"),
                  tilt: t(device.tilt ? "calligraphy.yes" : "calligraphy.no"),
                  twist: t(device.twist ? "calligraphy.yes" : "calligraphy.no"),
                })}
              {:else}
                {t("calligraphy.deviceNone")}
              {/if}
            </p>

            <span class="caption">{t("calligraphy.replay")}</span>
            <div class="replay" role="group" aria-label={t("calligraphy.replay")}>
              {#if replaying}
                <button class="chip" on:click={pauseReplay}>{t("calligraphy.replayPause")}</button>
              {:else}
                <button class="chip" disabled={!spec.strokes.length} on:click={playReplay}>{t("calligraphy.replayPlay")}</button>
              {/if}
              <button class="chip" disabled={!replayPlan} on:click={stopReplay}>{t("calligraphy.replayStop")}</button>
              <select aria-label={t("calligraphy.replaySpeed")} value={String(replaySpeed)} on:change={(e) => (replaySpeed = Number(e.currentTarget.value))}>
                {#each [0.5, 1, 2, 4] as k}<option value={String(k)}>×{k}</option>{/each}
              </select>
              <input
                class="grow"
                type="range"
                min="0"
                max={replayPlan?.duration ?? 0}
                step="10"
                value={replayT}
                disabled={!spec.strokes.length}
                aria-label={t("calligraphy.replayPosition")}
                on:input={(e) => scrubReplay(Number(e.currentTarget.value))}
              />
              <span class="replay-time">{seconds(replayT)} / {seconds(replayPlan?.duration ?? 0)} {t("calligraphy.seconds")}</span>
            </div>
            {#if replayPen && replayStats}
              <p class="hint" aria-live="polite">
                {t("calligraphy.replayStroke", { n: replayPen.index + 1, total: replayPlan?.strokes.length ?? 0 })}
                {#if replayStats.duration !== null}
                  · {t("calligraphy.replayStats", { time: seconds(replayStats.duration), speed: (replayStats.speed ?? 0).toFixed(1), pauses: replayStats.pauses })}
                {:else}
                  · {t("calligraphy.replayUntimed")}
                {/if}
              </p>
            {/if}
          </div>
        {/if}

        {#if tab === "font"}
          <div class="field">
            <span>{t("calligraphy.font")}</span>
            {#each familyGroups as group (group.family)}
              <div class="font-family">
                <span class="family-label"
                  >{group.labelAr} · {group.family}</span
                >
                <div class="fonts" role="radiogroup" aria-label={group.labelAr}>
                  {#each group.fonts as f (f.id)}
                    <button
                      role="radio"
                      aria-checked={spec.font === f.id}
                      class:on={spec.font === f.id}
                      on:click={() => pickFont(f.id)}
                      title={f.labelAr}
                    >
                      <span class="sample" style="font-family: '{f.family}'"
                        >{f.labelAr}</span
                      >
                      <span class="face-badges">
                        {#if f.boldFile}<span class="face-badge"
                            >{t("calligraphy.faceBold")}</span
                          >{/if}
                        {#if f.axes?.length}<span class="face-badge"
                            >{t("calligraphy.faceVariable")}</span
                          >{/if}
                        {#if f.workspace}<span class="face-badge"
                            >{t("calligraphy.faceWorkspace")}</span
                          >{/if}
                      </span>
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
            {#if coverageWarning}<p class="check check-unknown">
                {coverageWarning}
              </p>{/if}
          </div>

          <div class="grid">
            {#if weightAxis}
              <label>
                <span>{t("calligraphy.weight")}: {spec.weight}</span>
                <input
                  type="range"
                  min={weightAxis.min}
                  max={weightAxis.max}
                  step={weightStep}
                  value={spec.weight}
                  on:input={(e) => set("weight", Number(e.currentTarget.value))}
                />
                <div class="row">
                  <button
                    class="chip"
                    class:on={spec.weight === weightAxis.default}
                    on:click={() => set("weight", weightAxis.default)}
                    >{t("calligraphy.axisRegular")}</button
                  >
                  {#if weightAxis.max > weightAxis.default}
                    <button
                      class="chip"
                      class:on={spec.weight === weightAxis.max}
                      on:click={() => set("weight", weightAxis.max)}
                      >{t("calligraphy.axisBold")}</button
                    >
                  {/if}
                </div>
              </label>
            {/if}
            {#each extraAxes as axis (axis.tag)}
              <label>
                <span
                  >{AXIS_LABELS[axis.tag] ?? axis.tag} ({axis.tag}): {spec
                    .variations[axis.tag] ?? axis.default}</span
                >
                <input
                  type="range"
                  min={axis.min}
                  max={axis.max}
                  step={Math.max(
                    0.1,
                    +((axis.max - axis.min) / 100).toFixed(2),
                  )}
                  value={spec.variations[axis.tag] ?? axis.default}
                  on:input={(e) =>
                    setAxis(axis.tag, Number(e.currentTarget.value))}
                />
              </label>
            {/each}
            {#if extraAxes.length && Object.keys(spec.variations).length}
              <div class="row wide">
                <button class="chip" on:click={() => set("variations", {})}
                  >{t("calligraphy.axisReset")}</button
                >
              </div>
            {/if}
          </div>
        {/if}

        {#if tab === "format"}
          <div class="field">
            <span>{t("calligraphy.layout")}</span>
            <div
              class="row"
              role="radiogroup"
              aria-label={t("calligraphy.layout")}
            >
              {#each LAYOUTS as l}
                <button
                  role="radio"
                  aria-checked={spec.layout === l}
                  class="chip"
                  class:on={spec.layout === l}
                  on:click={() => set("layout", l)}>{t(LAYOUT_LABEL[l])}</button
                >
              {/each}
            </div>
          </div>

          {#if spec.layout === "path"}
            <label>
              <span>{t("calligraphy.path")}</span>
              <textarea
                class="code"
                dir="ltr"
                rows="2"
                value={spec.path}
                title={t("calligraphy.pathHint")}
                on:input={(e) => set("path", e.currentTarget.value)}></textarea>
            </label>
            <div class="row">
              {#each PATH_EXAMPLES as ex}
                <button class="chip" on:click={() => set("path", ex.d)}
                  >{t(ex.label)}</button
                >
              {/each}
            </div>
            {#if !pathOk}<p class="check check-unknown">
                {t("calligraphy.pathInvalid")}
              </p>{/if}
          {/if}

          <div class="field">
            <span>{t("calligraphy.direction")}</span>
            <div
              class="row"
              role="radiogroup"
              aria-label={t("calligraphy.direction")}
            >
              {#each DIRECTIONS as d}
                <button
                  role="radio"
                  aria-checked={spec.dir === d}
                  class="chip"
                  class:on={spec.dir === d}
                  on:click={() => set("dir", d)}>{t(DIR_LABEL[d])}</button
                >
              {/each}
            </div>
          </div>

          <label>
            <span>{t("calligraphy.language")}</span>
            <input
              dir="ltr"
              value={spec.lang}
              placeholder="ar / fa / ur"
              title={t("calligraphy.languageHint")}
              on:input={(e) => set("lang", e.currentTarget.value.trim())}
            />
          </label>

          <div class="grid">
            <label>
              <span>{t("calligraphy.size")}: {spec.size}</span>
              <input
                type="range"
                min="10"
                max="100"
                step="5"
                value={spec.size}
                on:input={(e) => set("size", Number(e.currentTarget.value))}
              />
            </label>
            <label>
              <span>{t("calligraphy.angle")}: {spec.angle}°</span>
              <input
                type="range"
                min="-360"
                max="360"
                step="5"
                value={spec.angle}
                on:input={(e) => set("angle", Number(e.currentTarget.value))}
              />
            </label>
            <label>
              <span>{t("calligraphy.color")}</span>
              <select
                value={colorChoice(spec.color)}
                on:change={(e) =>
                  set(
                    "color",
                    e.currentTarget.value === "custom"
                      ? "#5d4037"
                      : e.currentTarget.value,
                  )}
              >
                {#each Object.keys(NAMED_COLORS) as c}
                  <option value={c}>{t(COLOR_LABEL[c])}</option>
                {/each}
                <option value="custom">#…</option>
              </select>
            </label>
            {#if !hasNamedColor(spec.color)}
              <label>
                <span>#rrggbb</span>
                <input
                  type="color"
                  value={spec.color}
                  on:change={(e) => set("color", e.currentTarget.value)}
                />
              </label>
            {/if}
            <label>
              <span>{t("calligraphy.frame")}</span>
              <select
                value={spec.frame}
                on:change={(e) => set("frame", e.currentTarget.value)}
              >
                <option value="">{t("calligraphy.frameNone")}</option>
                {#each frames as o}
                  <option value={o.id}>{o.labelAr}</option>
                {/each}
                <option value={CUSTOM_FRAME}
                  >{t("calligraphy.frameCustom")}</option
                >
                {#if spec.frame && spec.frame !== CUSTOM_FRAME && !frames.some((o) => o.id === spec.frame)}
                  <option value={spec.frame}>{spec.frame}</option>
                {/if}
              </select>
            </label>
            {#if spec.frame}
              <label>
                <span>{t("calligraphy.frameColor")}</span>
                <select
                  value={colorChoice(spec.frameColor)}
                  on:change={(e) =>
                    set(
                      "frameColor",
                      e.currentTarget.value === "custom"
                        ? "#a67c00"
                        : e.currentTarget.value,
                    )}
                >
                  <option value="">{t("calligraphy.frameColorInk")}</option>
                  {#each Object.keys(NAMED_COLORS) as c}
                    <option value={c}>{t(COLOR_LABEL[c])}</option>
                  {/each}
                  <option value="custom">#…</option>
                </select>
              </label>
              {#if spec.frameColor && !hasNamedColor(spec.frameColor)}
                <label>
                  <span>#rrggbb</span>
                  <input
                    type="color"
                    value={spec.frameColor}
                    on:change={(e) => set("frameColor", e.currentTarget.value)}
                  />
                </label>
              {/if}
              <label>
                <span>{t("calligraphy.frameWidth")}: {spec.frameWidth}</span>
                <input
                  type="range"
                  min="0.5"
                  max="8"
                  step="0.5"
                  value={spec.frameWidth}
                  on:input={(e) =>
                    set("frameWidth", Number(e.currentTarget.value))}
                />
              </label>
              <label>
                <span>{t("calligraphy.framePadding")}: {spec.framePadding}</span
                >
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.05"
                  value={spec.framePadding}
                  on:input={(e) =>
                    set("framePadding", Number(e.currentTarget.value))}
                />
              </label>
            {/if}
            {#if spec.frame === CUSTOM_FRAME}
              <label class="wide">
                <span>{t("calligraphy.framePath")}</span>
                <textarea
                  class="code"
                  dir="ltr"
                  rows="2"
                  value={spec.framePath}
                  title={t("calligraphy.framePathHint")}
                  on:input={(e) => set("framePath", e.currentTarget.value)}
                ></textarea>
              </label>
              {#if !framePathOk}<p class="check check-unknown">
                  {t("calligraphy.framePathInvalid")}
                </p>{/if}
            {/if}
            <label>
              <span>{t("calligraphy.background")}</span>
              <select
                value={colorChoice(spec.background)}
                on:change={(e) =>
                  set(
                    "background",
                    e.currentTarget.value === "custom"
                      ? "#fdf6df"
                      : e.currentTarget.value,
                  )}
              >
                <option value="">{t("calligraphy.backgroundNone")}</option>
                {#each Object.keys(NAMED_COLORS) as c}
                  <option value={c}>{t(COLOR_LABEL[c])}</option>
                {/each}
                <option value="custom">#…</option>
              </select>
            </label>
            {#if spec.background && !hasNamedColor(spec.background)}
              <label>
                <span>#rrggbb</span>
                <input
                  type="color"
                  value={spec.background}
                  on:change={(e) => set("background", e.currentTarget.value)}
                />
              </label>
            {/if}
            <div class="wide ornaments-box">
              <span>{t("calligraphy.ornaments")}</span>
              <p class="hint">{t("calligraphy.ornamentHint")}</p>
              <div class="grid">
                <label>
                  <span>{t("calligraphy.ornamentType")}</span>
                  <select
                    value={ornamentDraft.id}
                    on:change={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        id: e.currentTarget.value,
                      })}
                  >
                    {#each PLACEABLE_ORNAMENTS as o}
                      <option value={o.id}>{o.labelAr}</option>
                    {/each}
                  </select>
                </label>
                <label>
                  <span>{t("calligraphy.ornamentColor")}</span>
                  <select
                    value={colorChoice(ornamentDraft.color)}
                    on:change={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        color:
                          e.currentTarget.value === "custom"
                            ? "#a67c00"
                            : e.currentTarget.value,
                      })}
                  >
                    <option value="">{t("calligraphy.inkColor")}</option>
                    {#each Object.keys(NAMED_COLORS) as c}
                      <option value={c}>{t(COLOR_LABEL[c])}</option>
                    {/each}
                    <option value="custom">#…</option>
                  </select>
                </label>
                {#if ornamentDraft.color && !hasNamedColor(ornamentDraft.color)}
                  <label>
                    <span>#rrggbb</span>
                    <input
                      type="color"
                      value={ornamentDraft.color}
                      on:change={(e) =>
                        (ornamentDraft = {
                          ...ornamentDraft,
                          color: e.currentTarget.value,
                        })}
                    />
                  </label>
                {/if}
                <label>
                  <span>{t("calligraphy.ornamentX")}: {ornamentDraft.x}</span>
                  <input
                    type="range"
                    min="-20"
                    max="20"
                    step="0.25"
                    value={ornamentDraft.x}
                    on:input={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        x: Number(e.currentTarget.value),
                      })}
                  />
                </label>
                <label>
                  <span>{t("calligraphy.ornamentY")}: {ornamentDraft.y}</span>
                  <input
                    type="range"
                    min="-20"
                    max="20"
                    step="0.25"
                    value={ornamentDraft.y}
                    on:input={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        y: Number(e.currentTarget.value),
                      })}
                  />
                </label>
                <label>
                  <span>{t("calligraphy.ornamentScale")}: {ornamentDraft.scale}</span>
                  <input
                    type="range"
                    min="0.1"
                    max="4"
                    step="0.05"
                    value={ornamentDraft.scale}
                    on:input={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        scale: Number(e.currentTarget.value),
                      })}
                  />
                </label>
                <label>
                  <span>{t("calligraphy.ornamentRotate")}: {ornamentDraft.rotate}</span>
                  <input
                    type="range"
                    min="-180"
                    max="180"
                    step="5"
                    value={ornamentDraft.rotate}
                    on:input={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        rotate: Number(e.currentTarget.value),
                      })}
                  />
                </label>
                <label>
                  <span>{t("calligraphy.ornamentOpacity")}: {ornamentDraft.opacity}</span>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={ornamentDraft.opacity}
                    on:input={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        opacity: Number(e.currentTarget.value),
                      })}
                  />
                </label>
                <label>
                  <span>{t("calligraphy.ornamentLayer")}</span>
                  <select
                    value={ornamentDraft.layer}
                    on:change={(e) =>
                      (ornamentDraft = {
                        ...ornamentDraft,
                        layer:
                          e.currentTarget.value === "behind" ? "behind" : "front",
                      })}
                  >
                    <option value="front">{t("calligraphy.ornamentFront")}</option>
                    <option value="behind">{t("calligraphy.ornamentBehind")}</option>
                  </select>
                </label>
              </div>
              <div class="row">
                <button class="chip" on:click={addOrnament}
                  >{t("calligraphy.addOrnament")}</button
                >
                <input
                  class="ornament-name"
                  value={ornamentName}
                  placeholder={t("calligraphy.ornamentName")}
                  on:input={(e) => (ornamentName = e.currentTarget.value)}
                />
                <button class="chip" on:click={saveOrnamentToLibrary}
                  >{t("calligraphy.saveOrnament")}</button
                >
              </div>
              {#if spec.ornaments.length}
                <div class="row">
                  {#each spec.ornaments as placement, i}
                    <span class="ornament-item">
                      <button
                        class="chip"
                        title={t("calligraphy.editOrnament")}
                        on:click={() => editOrnament(i)}
                        >{ornamentLabel(placement.id)}</button
                      >
                      <button
                        class="chip"
                        aria-label={t("calligraphy.removeOrnament")}
                        on:click={() => removeOrnament(i)}>✕</button
                      >
                    </span>
                  {/each}
                </div>
              {/if}
              {#if ornamentPresets.length}
                <div class="row">
                  <span class="hint">{t("calligraphy.ornamentLibrary")}</span>
                  {#each ornamentPresets as preset}
                    <span class="ornament-item">
                      <button
                        class="chip"
                        title={t("calligraphy.applyOrnament")}
                        on:click={() => applySavedOrnament(preset)}
                        >{preset.nameAr}</button
                      >
                      <button
                        class="chip"
                        aria-label={t("calligraphy.deleteOrnament")}
                        on:click={() => deleteSavedOrnament(preset)}>✕</button
                      >
                    </span>
                  {/each}
                </div>
              {/if}
              {#if ornamentNotice}<p class="hint">{ornamentNotice}</p>{/if}
              {#each ornamentProblems as problem}<p class="check check-unknown">{problem}</p>{/each}
            </div>
          </div>

          <details class="ink">
            <summary>{t("calligraphy.advancedInk")}</summary>
            <div class="grid">
              <label>
                <span>{t("calligraphy.color2")}</span>
                <select
                  value={colorChoice(spec.color2)}
                  on:change={(e) =>
                    set(
                      "color2",
                      e.currentTarget.value === "custom"
                        ? "#a67c00"
                        : e.currentTarget.value,
                    )}
                >
                  <option value="">{t("calligraphy.color2None")}</option>
                  {#each Object.keys(NAMED_COLORS) as c}
                    <option value={c}>{t(COLOR_LABEL[c])}</option>
                  {/each}
                  <option value="custom">#…</option>
                </select>
              </label>
              {#if spec.color2 && !hasNamedColor(spec.color2)}
                <label>
                  <span>#rrggbb</span>
                  <input
                    type="color"
                    value={spec.color2}
                    on:change={(e) => set("color2", e.currentTarget.value)}
                  />
                </label>
              {/if}
              <label class="wide">
                <span>{t("calligraphy.palette")}</span>
                <input
                  dir="ltr"
                  value={spec.palette.join(" ")}
                  placeholder="accent gold"
                  title={t("calligraphy.paletteHint")}
                  on:change={(e) => {
                    const colors = e.currentTarget.value
                      .split(/[\s,]+/)
                      .filter(
                        (c) => hasNamedColor(c) || /^#[0-9a-fA-F]{6}$/.test(c),
                      )
                      .slice(0, 8);
                    set("palette", colors);
                  }}
                />
              </label>
              <label>
                <span>{t("calligraphy.outline")}</span>
                <select
                  value={colorChoice(spec.outlineColor)}
                  on:change={(e) =>
                    set(
                      "outlineColor",
                      e.currentTarget.value === "custom"
                        ? "#1a1a1a"
                        : e.currentTarget.value,
                    )}
                >
                  <option value="">{t("calligraphy.outlineNone")}</option>
                  {#each Object.keys(NAMED_COLORS) as c}
                    <option value={c}>{t(COLOR_LABEL[c])}</option>
                  {/each}
                  <option value="custom">#…</option>
                </select>
              </label>
              {#if spec.outlineColor && !hasNamedColor(spec.outlineColor)}
                <label>
                  <span>#rrggbb</span>
                  <input
                    type="color"
                    value={spec.outlineColor}
                    on:change={(e) =>
                      set("outlineColor", e.currentTarget.value)}
                  />
                </label>
              {/if}
              {#if spec.outlineColor}
                <label>
                  <span
                    >{t("calligraphy.outlineWidth")}: {spec.outlineWidth}</span
                  >
                  <input
                    type="range"
                    min="0.5"
                    max="10"
                    step="0.5"
                    value={spec.outlineWidth}
                    on:input={(e) =>
                      set("outlineWidth", Number(e.currentTarget.value))}
                  />
                </label>
              {/if}
              <label>
                <span>{t("calligraphy.shadow")}</span>
                <select
                  value={colorChoice(spec.shadowColor)}
                  on:change={(e) =>
                    set(
                      "shadowColor",
                      e.currentTarget.value === "custom"
                        ? "#8a6d3b"
                        : e.currentTarget.value,
                    )}
                >
                  <option value="">{t("calligraphy.shadowNone")}</option>
                  {#each Object.keys(NAMED_COLORS) as c}
                    <option value={c}>{t(COLOR_LABEL[c])}</option>
                  {/each}
                  <option value="custom">#…</option>
                </select>
              </label>
              {#if spec.shadowColor && !hasNamedColor(spec.shadowColor)}
                <label>
                  <span>#rrggbb</span>
                  <input
                    type="color"
                    value={spec.shadowColor}
                    on:change={(e) => set("shadowColor", e.currentTarget.value)}
                  />
                </label>
              {/if}
            </div>
          </details>
        {/if}

        {#if tab === "font"}
          {#if offered.length}
            <div class="field">
              <span>{t("calligraphy.features")}</span>
              <p class="hint">{t("calligraphy.featureHint")}</p>
              {#each featureList as group (group.key)}
                <div class="feature-group">
                  <span class="feature-group-label"
                    >{t(FEATURE_KIND_LABEL[group.key])}</span
                  >
                  <div class="row">
                    {#each group.tags as tag}
                      {@const info = featureInfo(tag)}
                      <button
                        class="chip feature-chip"
                        aria-pressed={spec.features.includes(tag)}
                        class:on={spec.features.includes(tag)}
                        title={`${info.descriptionAr}${info.defaultOn ? ` · ${t("calligraphy.defaultOn")}` : ""}`}
                        on:mouseenter={() => (hoveredFeature = tag)}
                        on:focus={() => (hoveredFeature = tag)}
                        on:click={() => toggleFeature(tag)}
                      >
                        <span>{info.labelAr}</span>
                        <span class="mono tag">{tag}</span>
                        {#if info.defaultOn}<span
                            class="default-dot"
                            aria-hidden="true"
                          ></span>{/if}
                      </button>
                    {/each}
                  </div>
                </div>
              {/each}
              {#if featureShown}
                <div class="feature-info" aria-live="polite">
                  <p class="hint">
                    {featureInfo(featureShown).descriptionAr}{featureInfo(
                      featureShown,
                    ).defaultOn
                      ? ` · ${t("calligraphy.defaultOn")}`
                      : ""}
                  </p>
                  <p
                    class="feature-preview"
                    dir={spec.dir}
                    style={`font-family: '${font?.family ?? "serif"}'; font-feature-settings: "${featureShown}" 1`}
                  >
                    {spec.text.slice(0, 80)}
                  </p>
                </div>
              {/if}
            </div>
          {/if}
        {/if}

        {#if tab === "content"}
          <label>
            <span>{t("calligraphy.source")}</span>
            <input
              dir="rtl"
              value={spec.source}
              placeholder="quran الفاتحة:1"
              title={t("calligraphy.sourceHint")}
              on:input={(e) => set("source", e.currentTarget.value)}
            />
          </label>
          <div class="grid">
            <label>
              <span>{t("calligraphy.caption")}</span>
              <input
                dir={spec.dir}
                value={spec.caption}
                placeholder={t("calligraphy.captionHint")}
                on:input={(e) => set("caption", e.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("calligraphy.figureLabel")}</span>
              <input
                dir="ltr"
                value={spec.label}
                placeholder="fig:..."
                title={t("calligraphy.figureLabelHint")}
                on:input={(e) => set("label", e.currentTarget.value.trim())}
              />
            </label>
            <label class="wide">
              <span>{t("calligraphy.altText")}</span>
              <input
                dir={spec.dir}
                value={spec.alt}
                placeholder={t("calligraphy.altHint")}
                on:input={(e) => set("alt", e.currentTarget.value)}
              />
            </label>
          </div>
          <div class="field quran-picker" data-focus="quran">
            <span>{t("calligraphy.quranPicker")}</span>
            <div class="row">
              <input
                class="grow"
                dir="rtl"
                value={quranQuery}
                placeholder={t("calligraphy.quranSearchHint")}
                on:input={quranSearch}
              />
              <label class="inline">
                <input type="checkbox" bind:checked={quranKeepDiacritics} />
                {t("calligraphy.keepDiacritics")}
              </label>
            </div>
            {#if quranResults.length}
              <div class="quran-results">
                {#each quranResults as v (v.surah + "-" + v.ayah)}
                  <button class="quran-result" on:click={() => useVerse(v)}>
                    <span class="ref">{v.sname}: {v.ayah}</span>
                    <span class="verse">{v.text}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
          {#if check}
            <p class="check check-{check}" aria-live="polite">
              {t(checkLabel[check])}
            </p>
          {/if}
        {/if}

        {#if tab === "format"}
          {#if spec.frame && spec.frame !== CUSTOM_FRAME && !frames.some((o) => o.id === spec.frame)}
            <p class="check check-unknown">الزخرفة غير معروفة: {spec.frame}</p>
          {/if}
          {#if isDividerFrame(spec.frame) && spec.text.trim()}
            <p class="check check-unknown">{t("calligraphy.dividerText")}</p>
          {/if}
        {/if}

        {#if tab === "adjust"}
          <details class="adjust" open>
            <summary>{t("calligraphy.adjust")}</summary>
            <p class="hint">{t("calligraphy.adjustHint")}</p>
            <p class="hint">{t("calligraphy.dragHint")}</p>
            <p class="hint">{t("calligraphy.keyboardHint")}</p>
            <div
              class="row"
              role="radiogroup"
              aria-label={t("calligraphy.editLevel")}
            >
              <button
                role="radio"
                aria-checked={editLevel === "word"}
                class="chip"
                class:on={editLevel === "word"}
                on:click={() => setLevel("word")}
                >{t("calligraphy.editWord")}</button
              >
              <button
                role="radio"
                aria-checked={editLevel === "letter"}
                class="chip"
                class:on={editLevel === "letter"}
                on:click={() => setLevel("letter")}
                >{t("calligraphy.editLetter")}</button
              >
            </div>
            <div
              class="row"
              role="radiogroup"
              aria-label={t("calligraphy.word")}
            >
              {#each words as w, i}
                <button
                  role="radio"
                  aria-checked={word === i}
                  class="chip"
                  class:on={word === i}
                  class:adjusted={spec.adjust.some((a) => a.word === i)}
                  on:click={() => selectWord(i)}>{w}</button
                >
              {/each}
            </div>
            {#if editLevel === "letter"}
              <p class="hint">{t("calligraphy.letterHint")}</p>
              <div
                class="row"
                role="radiogroup"
                aria-label={t("calligraphy.letter")}
              >
                {#each Array(glyphCount) as _glyph, i}
                  {@const isMark = (glyphAdvances[word]?.[i] ?? 1) === 0}
                  <button
                    role="radio"
                    aria-checked={letter === i}
                    class="chip"
                    class:on={letter === i}
                    class:mark={isMark}
                    class:adjusted={spec.letters.some(
                      (a) => a.word === word && a.letter === i,
                    ) ||
                      spec.marks.some(
                        (a) => a.word === word && a.letter === i,
                      )}
                    title={isMark ? t("calligraphy.mark") : undefined}
                    on:click={() => (letter = i)}>{i + 1}</button
                  >
                {/each}
                {#if !glyphCount}<span class="hint"
                    >{t("calligraphy.loading")}</span
                  >{/if}
              </div>
              {#if selectedIsMark}
                <p class="hint">{t("calligraphy.markHint")}</p>
              {/if}
            {/if}
            <div class="row">
              <button class="chip" on:click={() => move(0, -0.1)}
                >{t("calligraphy.moveUp")}</button
              >
              <button class="chip" on:click={() => move(0, 0.1)}
                >{t("calligraphy.moveDown")}</button
              >
              <button class="chip" on:click={() => move(0.1, 0)}
                >{t("calligraphy.moveRight")}</button
              >
              <button class="chip" on:click={() => move(-0.1, 0)}
                >{t("calligraphy.moveLeft")}</button
              >
              <button class="chip" on:click={() => move(0, 0, 0.1)}
                >{t("calligraphy.bigger")}</button
              >
              <button class="chip" on:click={() => move(0, 0, -0.1)}
                >{t("calligraphy.smaller")}</button
              >
              <button
                class="chip"
                disabled={editLevel !== "letter" || letter === null}
                on:click={() => move(0, 0, 0, -5)}
                >{t("calligraphy.rotateLeft")}</button
              >
              <button
                class="chip"
                disabled={editLevel !== "letter" || letter === null}
                on:click={() => move(0, 0, 0, 5)}
                >{t("calligraphy.rotateRight")}</button
              >
              <button
                class="chip"
                disabled={editLevel === "letter" ? letter === null : !current}
                on:click={() =>
                  editLevel === "letter" ? resetLetter() : resetWord()}
              >
                {t(
                  editLevel === "letter"
                    ? "calligraphy.resetLetter"
                    : "calligraphy.resetWord",
                )}
              </button>
              <button
                class="chip"
                disabled={!spec.adjust.length && !spec.letters.length && !spec.marks.length}
                on:click={resetAll}>{t("calligraphy.resetAll")}</button
              >
              {#if spec.letters.length}
                <button class="chip" on:click={() => set("letters", [])}
                  >{t("calligraphy.resetLetters")}</button
                >
              {/if}
              {#if spec.marks.length}
                <button class="chip" on:click={() => set("marks", [])}
                  >{t("calligraphy.resetMarks")}</button
                >
              {/if}
            </div>
          </details>
        {/if}
        </div>
      </div>

      <div class="preview-pane">
        <span class="caption">{t("calligraphy.preview")}</span>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
          class="eq-preview calligraphy-preview"
          bind:this={previewEl}
          role="group"
          tabindex="0"
          aria-label={t("calligraphy.preview")}
          on:pointerdown={dragStart}
          on:keydown={previewKeydown}
        >
          <div class="calli-canvas" class:drawing={drawingMode} class:replaying={!!replayPlan}>
            {@html shownPreview}
            {#if drawingMode && !hasArt}
              <svg class="blank-sheet" viewBox={canvasVb} aria-hidden="true"></svg>
            {/if}
            {#if guides || (drawingMode && (guideNuqta || guideAngle))}
              {@const vb = vbNumbers(drawingMode ? canvasVb : previewVb)}
              <svg class="guide-overlay" viewBox={drawingMode ? canvasVb : previewVb} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                {#if guides}
                  <line x1="50%" y1="0" x2="50%" y2="100%" />
                  <line x1="0" y1="50%" x2="100%" y2="50%" />
                  <line x1="25%" y1="0" x2="25%" y2="100%" />
                  <line x1="75%" y1="0" x2="75%" y2="100%" />
                  <line x1="0" y1="25%" x2="100%" y2="25%" />
                  <line x1="0" y1="75%" x2="100%" y2="75%" />
                {/if}
                <g transform={spec.angle ? `rotate(${spec.angle})` : undefined}>
                  {#if drawingMode && ladder}
                    <line class="baseline" x1={vb[0]} x2={vb[0] + vb[2]} y1="0" y2="0" />
                    {#each ladder.lines as y}
                      <line class="dot-line" x1={vb[0]} x2={vb[0] + vb[2]} y1={y} y2={y} />
                    {/each}
                    <path class="nuqta" d={ladder.dots} />
                  {/if}
                  {#if drawingMode && guideAngle}
                    {#each Array.from({ length: 13 }, (_, i) => i - 6) as k}
                      {@const step = Math.max(vb[2], vb[3]) / 6}
                      {@const cx = vb[0] + vb[2] / 2 + k * step}
                      {@const cy = vb[1] + vb[3] / 2}
                      {@const r = Math.max(vb[2], vb[3])}
                      {@const a = (nib.angle * Math.PI) / 180}
                      <line class="angle-line" x1={cx - Math.cos(a) * r} y1={cy + Math.sin(a) * r} x2={cx + Math.cos(a) * r} y2={cy - Math.sin(a) * r} />
                    {/each}
                  {/if}
                </g>
              </svg>
            {/if}
            {#if drawingMode}
              <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
              <svg
                bind:this={drawSvgEl}
                class="draw-overlay tool-{drawTool}"
                viewBox={canvasVb}
                preserveAspectRatio="xMidYMid meet"
                role="application"
                tabindex="0"
                aria-label={t("calligraphy.drawHint")}
                on:pointerdown={drawDown}
                on:pointermove={drawMove}
                on:pointerup={drawUp}
                on:pointercancel={drawCancel}
                on:pointerleave={() => (eraserAt = null)}
                on:dblclick={editDoubleClick}
                on:keydown={drawKeydown}
              >
                <g transform={spec.angle ? `rotate(${spec.angle})` : undefined}>
                  {#if editStroke}
                    <path class="skeleton-line" d={skeletonPath(editStroke.points)} />
                    {#each editHandles as idx, h}
                      {@const q = editStroke.points[idx]}
                      {#if q}<circle class="skeleton-handle" class:active={activeHandle === h} cx={q.x} cy={q.y} r={activeHandle === h ? handleR * 1.35 : handleR} />{/if}
                    {/each}
                  {/if}
                  {#if selectedInk}
                    <path class="selected-ink" d={selectedInk.d} />
                    <rect
                      class="selected-box"
                      x={selectedInk.minX - nibUnits * 0.3}
                      y={selectedInk.minY - nibUnits * 0.3}
                      width={selectedInk.maxX - selectedInk.minX + nibUnits * 0.6}
                      height={selectedInk.maxY - selectedInk.minY + nibUnits * 0.6}
                    />
                  {/if}
                  {#if eraserAt && drawTool === "eraser" && eraserMode !== "stroke"}
                    <circle class="eraser-ring" class:restore={eraserMode === "restore"} cx={eraserAt.x} cy={eraserAt.y} r={eraserSize * em} />
                  {/if}
                  {#each markGhosts as g}
                    <path class="mark-ghost" d={g.ink?.d} transform={`translate(${g.p.dx} ${g.p.dy})`} />
                  {/each}
                  {#if liveInk}<path d={liveInk.d} fill={drawColor(nib.color)} fill-opacity={nib.opacity} />{/if}
                  {#each replayInks as r}
                    {#if r.ink}<path d={r.ink.d} fill={drawColor(r.st.nib.color)} fill-opacity={r.st.nib.opacity} />{/if}
                  {/each}
                  {#if replayNib}<path class="replay-nib" d={replayNib} />{/if}
                </g>
              </svg>
            {/if}
          </div>
        </div>
        {#if spec.source}<p class="hint">
            {t("calligraphy.sourceLabel")}: {sourceLabel(spec.source)}
          </p>{/if}
        <div class="export-row">
          <button class="chip" disabled={!exportable} on:click={exportSvg}
            >{t("calligraphy.exportSvg")}</button
          >
          <button class="chip" disabled={!exportable} on:click={exportPng}
            >{t("calligraphy.exportPng")}</button
          >
        </div>
        <details class="export-more" data-focus="export">
          <summary>{t("calligraphy.exportMore")}</summary>
          <div class="export-row">
            <button class="chip" disabled={!exportable} on:click={copySvg}
              >{t("calligraphy.copySvg")}</button
            >
            <button class="chip" disabled={!exportable} on:click={copyPng}
              >{t("calligraphy.copyPng")}</button
            >
            <button class="chip" disabled={!exportable} on:click={copyTikz}
              >{t("calligraphy.copyTikz")}</button
            >
            <button
              class="chip"
              disabled={!exportable}
              on:click={() => saveAsset("svg")}
              >{t("calligraphy.saveAsset")} SVG</button
            >
            <button
              class="chip"
              disabled={!exportable}
              on:click={() => saveAsset("png")}
              >{t("calligraphy.saveAsset")} PNG</button
            >
            <button class="chip" disabled={!noteContent} on:click={exportAll}
              >{t("calligraphy.exportAll")}</button
            >
          </div>
          <div class="export-options">
            <label>
              <span>{t("calligraphy.pngWidth")}</span>
              <select
                value={String(pngWidth)}
                on:change={(e) => (pngWidth = Number(e.currentTarget.value))}
              >
                <option value="800">800 px</option>
                <option value="1600">1600 px</option>
                <option value="3200">3200 px</option>
              </select>
            </label>
            <label>
              <span>{t("calligraphy.pngBackground")}</span>
              <select
                value={pngBackground}
                on:change={(e) =>
                  (pngBackground = e.currentTarget
                    .value as typeof pngBackground)}
              >
                <option value="white">{t("calligraphy.pngWhite")}</option>
                <option value="transparent"
                  >{t("calligraphy.pngTransparent")}</option
                >
                <option value="paper">{t("calligraphy.pngPaper")}</option>
              </select>
            </label>
          </div>
        </details>
        {#if exportNotice}<p class="hint" aria-live="polite">
            {exportNotice}
          </p>{/if}
        {#if words.length}
          <p class="hint">{t("calligraphy.dragHint")}</p>
        {/if}
        {#if $calligraphyError}
          <p class="check check-differs" aria-live="polite">
            {t("calligraphy.engineFailed", { error: $calligraphyError })}
          </p>
          <button class="chip" on:click={retry}>{t("calligraphy.retry")}</button
          >
        {:else if missingFont}
          <p class="hint">
            {t("calligraphy.fontMissing", { font: spec.font })}
          </p>
        {:else if textOnly}
          <p class="hint">{t("calligraphy.asText")}</p>
        {:else if drawnAsText}
          <p class="hint">{t("calligraphy.loading")}</p>
        {/if}
      </div>
    </div>

    <div class="dialog-actions">
      <button class="btn-cancel" on:click={() => dispatch("close")}
        >{t("common.cancel")}</button
      >
      <button
        class="btn-insert"
        disabled={!spec.text.trim() && !isOrnamentOnly(spec)}
        on:click={save}
        >{t(editing ? "calligraphy.update" : "calligraphy.insert")}</button
      >
    </div>
  </div>
</div>

<style>
  .dialog-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
  }
  .dialog {
    background: var(--glass, var(--bg-panel));
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 14px;
    padding: 1.2rem 1.4rem;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(18px);
    width: min(1020px, 94vw);
    max-height: 90vh;
    overflow: hidden;
  }
  h3 {
    margin: 0;
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
    gap: 16px;
    align-items: start;
    min-height: 0;
  }
  .controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    min-width: 0;
    max-height: calc(90vh - 165px);
    height: calc(90vh - 165px);
    overflow: hidden;
    padding-top: 0;
  }
  .tab-scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding-inline-end: 4px;
    scrollbar-gutter: stable;
    overscroll-behavior: contain;
    contain: paint;
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    /* border-bottom: 1px solid var(--border); */
    padding-bottom: 5px;
    position: static;
    z-index: 1;
    background: var(--bg);
  }
  .tabs button {
    border: 0;
    background: transparent;
    color: var(--fg-muted);
    font: inherit;
    font-size: 0.86rem;
    cursor: pointer;
    padding: 5px 10px;
    border-radius: 7px;
  }
  .tabs button:hover {
    background: var(--hover-tint);
    color: var(--fg);
  }
  .tabs button.on {
    background: var(--sel);
    color: var(--fg);
    box-shadow: var(--sel-edge);
  }
  label,
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--fg-muted);
    font-size: 0.85rem;
  }
  textarea,
  input:not([type="range"]):not([type="color"]),
  select {
    padding: 5px 8px;
    background: var(--bg-panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 6px;
    font: inherit;
    font-size: 1rem;
  }
  textarea {
    resize: vertical;
  }
  textarea.code {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }
  .grid {
    display: grid;
    /* grid-template-columns: 1fr 1fr; */
    gap: 8px;
  }
  .grid .wide {
    grid-column: 1 / -1;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
  }
  .chip,
  .fonts button {
    padding: 3px 10px;
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 999px;
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .chip:hover,
  .fonts button:hover {
    background: var(--hover-tint);
  }
  .chip.on,
  .fonts button.on {
    background: var(--sel);
    box-shadow: var(--sel-edge);
  }
  .chip:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .chip.mono {
    font-family: var(--font-mono);
  }
  .chip.adjusted {
    text-decoration: underline dotted;
  }
  .chip.mark {
    font-style: italic;
    border-bottom: 2px solid var(--accent);
  }
  .ornaments-box {
    border-top: 1px solid var(--border);
    padding-top: 8px;
    gap: 6px;
  }
  .ornament-item {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .ornament-item .chip:last-child {
    padding: 3px 6px;
  }
  input.ornament-name {
    flex: 1 1 8rem;
    min-width: 6rem;
  }
  .fonts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 4px;
  }
  .fonts button {
    border-radius: 8px;
    padding: 4px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .font-family {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-bottom: 4px;
  }
  .family-label {
    color: var(--fg-muted);
    font-size: 0.75rem;
  }
  .face-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .face-badge {
    font-size: 0.6rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0 5px;
    color: var(--fg-muted);
  }
  .feature-group {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-top: 3px;
  }
  .feature-group-label {
    font-size: 0.75rem;
    color: var(--fg-muted);
  }
  .feature-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .feature-chip .tag {
    font-size: 0.7rem;
    color: var(--fg-muted);
  }
  .feature-preview {
    margin: 0;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 1.3rem;
    line-height: 1.6;
    background: #fff;
    color: #1a1a1a;
    flex: 0 0 44px;
    overflow: hidden;
  }
  .feature-info {
    display: flex;
    flex-direction: column;
    gap: 4px;
    height: 112px;
    overflow: hidden;
    margin-top: 4px;
  }
  .default-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent);
  }
  .quran-results {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 180px;
    overflow: auto;
    margin-top: 4px;
  }
  .quran-result {
    display: flex;
    gap: 8px;
    align-items: baseline;
    text-align: start;
    background: var(--bg-panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 4px 8px;
    font: inherit;
    cursor: pointer;
  }
  .quran-result:hover {
    background: var(--hover-tint);
  }
  .quran-result .ref {
    color: var(--accent);
    font-size: 0.75rem;
    white-space: nowrap;
  }
  .quran-result .verse {
    font-family: var(--font-serif);
    font-size: 0.95rem;
  }
  input.grow {
    flex: 1 1 160px;
  }
  .inline {
    flex-direction: row !important;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .export-options {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .export-options label {
    flex: 1 1 130px;
  }
  .seal summary,
  .ink summary {
    cursor: pointer;
    color: var(--fg);
  }
  .seal,
  .ink {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .sample {
    font-size: 1.2rem;
    line-height: 1.8;
  }
  .presets summary {
    cursor: pointer;
    color: var(--fg);
    font-weight: 600;
  }
  .presets {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .preset-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 8px;
  }
  .compare-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 4px;
  }
  .compare-grid .preset-thumb {
    height: 150px;
  }
  .preset {
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 10px;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .preset-thumb {
    background: #fff;
    border-radius: 6px;
    height: 86px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 4px;
  }
  .preset-thumb :global(.calligraphy-block) {
    margin: 0;
    width: 100%;
  }
  .preset-thumb :global(.calligraphy-art) {
    width: 100% !important;
  }
  .preset-thumb :global(svg) {
    max-height: 76px;
    width: 100%;
  }
  .preset-name {
    font-size: 0.85rem;
    color: var(--fg);
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .badge {
    font-size: 0.7rem;
    color: var(--fg-muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0 6px;
  }
  .preset-save input {
    flex: 1 1 120px;
  }
  .preview-pane {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    position: static;
  }
  .caption {
    color: var(--fg-muted);
    font-size: 0.85rem;
  }
  .calligraphy-preview {
    background: #fff;
    color: #1a1a1a;
    border-radius: 8px;
    min-height: 260px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
    touch-action: none;
    user-select: none;
    cursor: grab;
    outline: none;
  }
  .calligraphy-preview:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .calligraphy-preview:active {
    cursor: grabbing;
  }
  .calli-canvas {
    position: relative;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  /* CL29: while replaying, the drawing is shown by the replay alone */
  .calli-canvas.replaying :global(.cali-brush),
  .calli-canvas.replaying :global(.cali-draw) {
    visibility: hidden;
  }
  /* CL30: the skeleton of the stroke being edited */
  .draw-overlay .skeleton-line {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5px;
    stroke-dasharray: 5 4;
    vector-effect: non-scaling-stroke;
  }
  .draw-overlay .skeleton-handle {
    fill: #fff;
    stroke: var(--accent);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .draw-overlay .skeleton-handle.active {
    fill: var(--accent);
  }
  .draw-overlay.tool-edit {
    cursor: default;
  }
  .draw-overlay .replay-nib {
    fill: var(--accent);
    fill-opacity: 0.35;
    stroke: var(--accent);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .replay {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .replay .grow {
    flex: 1;
    min-width: 120px;
  }
  .replay-time {
    color: var(--fg-muted);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .calli-canvas.drawing :global(.calligraphy-art) {
    width: 100% !important;
  }
  .calli-canvas.drawing :global(.calligraphy-block) {
    width: 100%;
  }
  .blank-sheet {
    display: block;
    width: 100%;
    height: auto;
    min-height: 260px;
  }
  .draw-overlay.tool-eraser {
    cursor: cell;
  }
  .draw-overlay.tool-select {
    cursor: pointer;
  }
  .draw-overlay:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .draw-overlay .eraser-ring {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .draw-overlay .eraser-ring.restore {
    stroke-dasharray: 4 3;
  }
  .draw-overlay .mark-ghost {
    fill: var(--accent);
    fill-opacity: 0.25;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
  }
  .draw-overlay .selected-ink {
    fill: var(--accent);
    fill-opacity: 0.45;
  }
  .draw-overlay .selected-box {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5px;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
  }
  .guide-overlay .baseline {
    stroke: #c62828;
    stroke-opacity: 0.45;
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .guide-overlay .dot-line,
  .guide-overlay .angle-line {
    stroke: #1565c0;
    stroke-opacity: 0.22;
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .guide-overlay .nuqta {
    fill: #1565c0;
    fill-opacity: 0.35;
  }
  .nib-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 4px;
  }
  .nib-gallery button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border: 1px solid var(--glass-edge, var(--border));
    border-radius: 8px;
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    font-size: 0.78rem;
    cursor: pointer;
  }
  .nib-gallery button:hover {
    background: var(--hover-tint);
  }
  .nib-gallery button.on {
    background: var(--sel);
    box-shadow: var(--sel-edge);
  }
  .nib-gallery svg {
    width: 100%;
    height: 34px;
    background: #fff;
    border-radius: 4px;
  }
  .nib-gallery svg path {
    fill: #1a1a1a;
  }
  .nib-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .row-gap {
    flex: 1;
  }
  .draw-panel label.check {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    color: var(--fg);
  }
  .draw-panel .caption {
    margin-top: 4px;
  }
  .selected-stroke {
    align-items: center;
  }
  .draw-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
    cursor: crosshair;
  }
  .draw-overlay path {
    pointer-events: none;
  }
  .guide-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .guide-overlay line {
    stroke: var(--accent);
    stroke-opacity: 0.28;
    stroke-width: 1px;
    stroke-dasharray: 4 4;
    vector-effect: non-scaling-stroke;
  }
  .calligraphy-preview :global(g.cali-word[data-picked] path),
  .calligraphy-preview :global(g.cali-letter[data-picked] path) {
    stroke: var(--accent);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
    paint-order: stroke;
  }
  .calligraphy-preview :global(g.cali-letter[data-picked] path) {
    stroke-dasharray: 3 2;
  }
  .export-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .export-more summary {
    cursor: pointer;
    color: var(--fg-muted);
    font-size: 0.82rem;
  }
  .export-more {
    display: flex;
    flex-direction: column;
    gap: 5px;
    border-top: 1px solid var(--border);
    padding-top: 4px;
  }
  .calligraphy-preview :global(.calligraphy-block) {
    margin: 0;
    width: 100%;
  }
  .hint {
    margin: 0;
    color: var(--fg-muted);
    font-size: 0.8rem;
  }
  .check {
    margin: 0;
    font-size: 0.85rem;
  }
  .check-ok {
    color: var(--ok, #2e7d32);
  }
  .check-differs,
  .check-unknown {
    color: var(--warn);
  }
  .adjust summary {
    cursor: pointer;
    color: var(--fg);
  }
  .adjust {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .dialog-actions button {
    padding: 6px 16px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-panel);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .dialog-actions .btn-insert {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .dialog-actions .btn-insert:disabled {
    opacity: 0.5;
    cursor: default;
  }
  @media (max-width: 760px) {
    .body {
      grid-template-columns: 1fr;
    }
    .controls {
      max-height: none;
      height: auto;
      overflow: visible;
    }
    .tab-scroll {
      overflow: visible;
    }
    .preview-pane {
      position: static;
    }
    .dialog {
      overflow: auto;
    }
  }
</style>
