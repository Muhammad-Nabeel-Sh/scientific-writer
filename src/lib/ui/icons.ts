/**
 * The app's icon set (redesign): monochrome line icons on a 24-unit grid,
 * drawn with `currentColor` so they take the text colour and never carry a
 * colour of their own. Each icon is a list of SVG elements as plain data, so
 * they render without {@html} (Icon.svelte) or into DOM menus (iconElement).
 */
export type IconPart = ['path', string] | ['circle', number, number, number] | ['rect', number, number, number, number, number?];

const p = (d: string): IconPart => ['path', d];

export const ICONS: Record<string, IconPart[]> = {
  undo: [p('M9 14 4 9l5-5'), p('M4 9h11a5 5 0 0 1 0 10h-3')],
  redo: [p('m15 14 5-5-5-5'), p('M20 9H9a5 5 0 0 0 0 10h3')],
  bold: [p('M7 4h7a4 4 0 0 1 0 8H7z'), p('M7 12h8a4 4 0 0 1 0 8H7z')],
  italic: [p('M19 4h-9'), p('M14 20H5'), p('M15 4 9 20')],
  underline: [p('M6 4v6a6 6 0 0 0 12 0V4'), p('M4 20h16')],
  strike: [p('M16 4H9a3 3 0 0 0-2.8 4'), p('M14 12a4 4 0 0 1 0 8H6'), p('M4 12h16')],
  eraser: [p('m7 21-4-4 10-10 7 7-7 7'), p('M14 21H7'), p('m8 12 6 6')],
  list: [p('M9 6h12M9 12h12M9 18h12'), ['circle', 4, 6, 1], ['circle', 4, 12, 1], ['circle', 4, 18, 1]],
  listOrdered: [p('M10 6h11M10 12h11M10 18h11'), p('M4 4v4M3 4h1'), p('M3 14a1.5 1.5 0 0 1 3 0c0 1-3 2-3 4h3')],
  styles: [p('M4 7V4h16v3'), p('M9 20h6'), p('M12 4v16')],
  table: [['rect', 3, 4, 18, 16, 2], p('M3 10h18M3 15h18M9 4v16M15 4v16')],
  sigma: [p('M18 7V4H6l6 8-6 8h12v-3')],
  integral: [p('M15 4c-2 0-3 1-3 3v10c0 2-1 3-3 3'), p('M15 4a1.5 1.5 0 0 1 1.5 1.5'), p('M9 20a1.5 1.5 0 0 1-1.5-1.5')],
  function: [p('M9 20c2 0 3-1 3-3V7c0-2 1-3 3-3'), p('M8 11h7')],
  book: [p('M2 5c3-1 7-1 10 1v14c-3-2-7-2-10-1z'), p('M22 5c-3-1-7-1-10 1v14c3-2 7-2 10-1z')],
  quote: [p('M4 14V9a4 4 0 0 1 4-4'), p('M4 14h4v5H4z'), p('M14 14V9a4 4 0 0 1 4-4'), p('M14 14h4v5h-4z')],
  feather: [p('M20 4c-6 0-12 4-13 13l-3 3'), p('M7 17c6 0 11-4 13-13'), p('M10 14h6')],
  dictionary: [p('M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z'), p('M5 18a2 2 0 0 1 2-2h12'), p('M9 8h6')],
  footnote: [p('M4 18 9 6l5 12'), p('M5.5 14h7'), p('M17 4h3v6'), p('M17 10h5')],
  pageBreak: [p('M6 3h12v6H6z'), p('M6 15h12v6H6z'), p('M2 12h3M8 12h3M13 12h3M19 12h3')],
  divider: [p('M3 12h18'), p('M8 7h8M8 17h8')],
  box: [['rect', 3, 4, 18, 16, 2], p('M3 9h18'), p('M7 13h7M7 16h5')],
  code: [p('m8 7-5 5 5 5'), p('m16 7 5 5-5 5'), p('m14 4-4 16')],
  calendar: [['rect', 3, 5, 18, 16, 2], p('M3 10h18M8 3v4M16 3v4')],
  hash: [p('M5 9h15M4 15h15M10 4 8 20M16 4l-2 16')],
  diacritic: [p('M5 20 10 8l5 12'), p('M6.7 16h6.6'), p('M15 4l4 2')],
  image: [['rect', 3, 4, 18, 16, 2], ['circle', 9, 10, 2], p('m21 16-5-5-9 9')],
  page: [p('M6 2h9l5 5v15H6z'), p('M14 2v6h6'), p('M9 13h7M9 17h5')],
  info: [['circle', 12, 12, 9], p('M12 11v6'), p('M12 7.5v.5')],
  printer: [p('M6 9V3h12v6'), ['rect', 3, 9, 18, 8, 2], p('M7 14h10v7H7z')],
  fileText: [p('M6 2h9l5 5v15H6z'), p('M14 2v6h6'), p('M9 12l1.5 6 1.5-4 1.5 4 1.5-6')],
  fileTex: [p('M6 2h9l5 5v15H6z'), p('M14 2v6h6'), p('M8.5 12h5M11 12v6')],
  fileType: [p('M6 2h9l5 5v15H6z'), p('M14 2v6h6'), p('M9 12h6M12 12v6')],
  at: [['circle', 12, 12, 4], p('M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8')],
  xref: [p('M7 17 17 7'), p('M8 7h9v9'), p('M4 20h7')],
  library: [p('M4 4v16M9 4v16'), p('m14 4 4 16'), p('M3 20h18')],
  fileBib: [p('M6 2h9l5 5v15H6z'), p('M14 2v6h6'), p('M9 13h2M9 17h6M13 13h3')],
  pen: [p('M12 20h9'), p('M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z')],
  plusMinus: [p('M12 4v8M8 8h8'), p('M8 18h8')],
  comment: [p('M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z')],
  sidebar: [['rect', 3, 4, 18, 16, 2], p('M15 4v16')],
  check: [p('M4 12l5 5L20 6')],
  spell: [p('M4 15 7.5 6 11 15'), p('M5.2 12h4.6'), p('m14 15 2.5 3L21 11')],
  publish: [['rect', 4, 3, 16, 18, 1], p('M8 7h8M8 11h8M8 15h5')],
  markdown: [p('M8 6l-6 6 6 6'), p('M16 6l6 6-6 6')],
  focus: [['circle', 12, 12, 3], p('M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3')],
  outline: [p('M4 6h16'), p('M8 12h12'), p('M12 18h8')],
  zoomIn: [['circle', 11, 11, 7], p('m20 20-4-4'), p('M11 8v6M8 11h6')],
  zoomOut: [['circle', 11, 11, 7], p('m20 20-4-4'), p('M8 11h6')],
  actualSize: [['rect', 4, 4, 16, 16, 2], p('M9 15V9l-1.5 1.5M14 9h2v6')],
  contrast: [['circle', 12, 12, 9], p('M12 3v18a9 9 0 0 0 0-18')],
  keyboard: [['rect', 2, 6, 20, 12, 2], p('M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10')],
  rowAbove: [['rect', 3, 12, 18, 8, 2], p('M12 3v6M9 6h6')],
  rowBelow: [['rect', 3, 4, 18, 8, 2], p('M12 15v6M9 18h6')],
  colBefore: [['rect', 3, 3, 8, 18, 2], p('M15 12h6M18 9v6')],
  colAfter: [['rect', 13, 3, 8, 18, 2], p('M3 12h6M6 9v6')],
  merge: [['rect', 3, 5, 18, 14, 2], p('M8 12h8M10 10l-2 2 2 2M14 10l2 2-2 2')],
  split: [['rect', 3, 5, 18, 14, 2], p('M12 5v14')],
  trash: [p('M3 6h18'), p('M8 6V4h8v2'), p('M6 6l1 15h10l1-15')],
  trashRow: [p('M3 6h18'), p('M6 6l1 15h10l1-15'), p('M9 13h6')],
  trashCol: [p('M3 6h18'), p('M6 6l1 15h10l1-15'), p('M12 10v7')],
  plus: [p('M12 5v14M5 12h14')],
  home: [p('M3 11 12 4l9 7'), p('M5 10v10h5v-6h4v6h5V10')],
  folderPlus: [p('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'), p('M12 11v6M9 14h6')],
  folder: [p('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z')],
  search: [['circle', 11, 11, 7], p('m20 20-4-4')],
  menu: [p('M4 6h16M4 12h16M4 18h16')],
  command: [p('M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z')],
  sun: [['circle', 12, 12, 4], p('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')],
  moon: [p('M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z')],
  close: [p('M6 6l12 12M18 6 6 18')],
  import: [p('M12 3v12'), p('m7 10 5 5 5-5'), p('M4 21h16')],
  layout: [['rect', 3, 3, 18, 18, 2], p('M3 9h18M9 9v12')],
  preflight: [p('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'), p('m9 12 2 2 4-4')],
  bookFlip: [p('M12 5c-2.5-1.5-6-1.5-9-.5v14c3-1 6.5-1 9 .5'), p('M12 5c1.5-1 3.5-1.6 5.5-1.7L21 19.5c-3-.5-6.5-.3-9 1'), p('M12 5v15')],
  alignStart: [p('M4 6h16M10 10h10M4 14h16M10 18h10')],
  alignCenter: [p('M4 6h16M7 10h10M4 14h16M7 18h10')],
  alignEnd: [p('M4 6h16M4 10h10M4 14h16M4 18h10')],
  justify: [p('M4 6h16M4 10h16M4 14h16M4 18h16')],
  paragraph: [p('M13 4v16M17 4v16'), p('M19 4H9.5a4.5 4.5 0 0 0 0 9H13')],
  brush: [p('M18 3l3 3-9 9-3-3z'), p('M9 12c-3 0-5 2-5 5 0 1-1 2-2 2 2 2 6 2 8 0 1.5-1.5 1.5-3.5 1-5')],
  headerFooter: [['rect', 4, 3, 16, 18, 1], p('M7 6.5h10M7 17.5h10'), p('M8 10h8M8 13h5')],
  chevronUp: [p('m6 15 6-6 6 6')],
  chevronDown: [p('m6 9 6 6 6-6')],
  findReplace: [['circle', 10, 10, 6], p('m20 20-5.5-5.5'), p('M7.5 10h5')],
  sortAsc: [p('M7 4v16M3 16l4 4 4-4'), p('M14 6h7M14 11h5M14 16h3')],
  sortDesc: [p('M7 4v16M3 16l4 4 4-4'), p('M14 6h3M14 11h5M14 16h7')],
  wrapText: [['rect', 3, 5, 8, 8, 1], p('M14 6h7M14 10h7M3 17h18M3 21h12')],
  col1: [['rect', 5, 4, 14, 16, 1], p('M8 8h8M8 12h8M8 16h8')],
  col2: [['rect', 3, 4, 18, 16, 1], p('M12 4v16'), p('M6 8h3M6 12h3M15 8h3M15 12h3')],
  col3: [['rect', 2, 4, 20, 16, 1], p('M8.7 4v16M15.3 4v16')],
  qalam: [p('M4 20l5-5'), p('M9 15l8-8 3 3-8 8z'), p('M15 9l3 3'), p('M4 20h5')],
  /* خط عربي tab (CL26) */
  nib: [p('M12 3l5 9-5 9-5-9z'), p('M12 12v9'), ['circle', 12, 11, 1.2]],
  seal: [['circle', 12, 12, 8], ['circle', 12, 12, 5], p('M12 9l1 2.2 2.4.3-1.8 1.6.5 2.4-2.1-1.2-2.1 1.2.5-2.4-1.8-1.6 2.4-.3z')],
  move: [p('M12 3v18M3 12h18'), p('m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3')],
  history: [p('M3 12a9 9 0 1 0 3-6.7L3 8'), p('M3 3v5h5'), p('M12 7v5l3 2')],
  exportAll: [p('M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4'), p('M12 3v12'), p('m7 10 5 5 5-5')],
  shapeText: [p('M4 16c3-8 13-8 16 0'), p('M7 12l-1-3M12 9V6M17 12l1-3')],
  rotateLeft: [p('M4 9a8 8 0 1 1 1.6 7'), p('M4 4v5h5')],
  rotateRight: [p('M20 9a8 8 0 1 0-1.6 7'), p('M20 4v5h-5')],
  copy: [['rect', 8, 8, 12, 12, 2], p('M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3')],
  editorFull: [['rect', 3, 4, 18, 16, 2], p('M3 8h18'), p('m9 17 1-3 5-5 2 2-5 5z')],
  ornament: [p('M3 12h5M16 12h5'), p('M12 7l1.5 3.5L17 12l-3.5 1.5L12 17l-1.5-3.5L7 12l3.5-1.5z')],
  frame: [['rect', 3, 3, 18, 18, 1], ['rect', 7, 7, 10, 10, 0]],
  crop: [p('M6 2v14a2 2 0 0 0 2 2h14'), p('M18 22V8a2 2 0 0 0-2-2H2')],
  spread: [['rect', 2, 5, 9, 14, 1], ['rect', 13, 5, 9, 14, 1]],
  sigmaDialog: [['rect', 3, 3, 18, 18, 3], p('M15 8H9l3 4-3 4h6')],
  growFont: [p('M2 20 7.5 6 13 20'), p('M4.4 15h6.2'), p('M16 10l3-3 3 3'), p('M19 7v9')],
  shrinkFont: [p('M2 20 7.5 6 13 20'), p('M4.4 15h6.2'), p('M16 13l3 3 3-3'), p('M19 7v9')],
  // RTL: lines start at the right, the indent pushes them to the left
  indent: [p('M3 5h18M3 19h18'), p('M3 10h12M3 14h12'), p('M21 9l-3 3 3 3')],
  outdent: [p('M3 5h18M3 19h18'), p('M3 10h12M3 14h12'), p('M18 9l3 3-3 3')],
  lineSpacing: [p('M11 6h10M11 12h10M11 18h10'), p('M3 8l2.5-3L8 8'), p('M3 16l2.5 3L8 16'), p('M5.5 5v14')],
  superscript: [p('M3 8l9 11M12 8l-9 11'), p('M16 6a2 2 0 0 1 4 0c0 1.5-4 2.5-4 5h4')],
  subscript: [p('M3 5l9 11M12 5l-9 11'), p('M16 15a2 2 0 0 1 4 0c0 1.5-4 2.5-4 5h4')],
  codeInline: [p('M9 8l-4 4 4 4'), p('M15 8l4 4-4 4')],
  fontColor: [p('M6 16 12 3l6 13'), p('M8.3 11h7.4'), ['rect', 4, 19, 16, 2, 1]],
  checklist: [p('M3 6l1.5 1.5L7 5'), p('M3 12l1.5 1.5L7 11'), p('M3 18l1.5 1.5L7 17'), p('M10 6h11M10 12h11M10 18h11')],
  // RTL: the first line starts further in, at the right
  firstLineIndent: [p('M3 5h12'), p('M3 10h18M3 15h18M3 20h18'), p('M21 3v4')],
  paragraphBorder: [['rect', 3, 3, 18, 18, 2], p('M7 8h10M7 12h10M7 16h6')],
  spaceBefore: [p('M3 12h18M3 17h18M3 21h12'), p('M12 3v5'), p('M9.5 5.5 12 8l2.5-2.5')],
  spaceAfter: [p('M3 3h18M3 7h18M3 12h12'), p('M12 16v5'), p('M9.5 18.5 12 16l2.5 2.5')],
  more: [['circle', 5, 12, 1.3], ['circle', 12, 12, 1.3], ['circle', 19, 12, 1.3]],
};

/** An icon as an SVG element (for menus built in TypeScript, e.g. the slash menu). */
export function iconElement(name: string, size = 18): SVGSVGElement | null {
  const parts = ICONS[name];
  if (!parts || typeof document === 'undefined') return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const part of parts) {
    const el = document.createElementNS(NS, part[0]);
    if (part[0] === 'path') el.setAttribute('d', part[1]);
    else if (part[0] === 'circle') {
      el.setAttribute('cx', String(part[1]));
      el.setAttribute('cy', String(part[2]));
      el.setAttribute('r', String(part[3]));
    } else {
      el.setAttribute('x', String(part[1]));
      el.setAttribute('y', String(part[2]));
      el.setAttribute('width', String(part[3]));
      el.setAttribute('height', String(part[4]));
      if (part[5]) el.setAttribute('rx', String(part[5]));
    }
    svg.appendChild(el);
  }
  return svg;
}
