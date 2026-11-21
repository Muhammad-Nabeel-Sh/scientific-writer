/**
 * Pictures in the word processor, built on prosemirror-image-plugin: its
 * `image` block node and node view give the picture, the corner resize
 * handles, drop / paste with a placeholder while the file is copied, and a
 * caption typed under the picture. Around it, this module adds what the
 * note needs:
 *
 * - the Markdown: a paragraph that is only `![caption](src){…}` is an
 *   `image` block (from-markdown.ts), written back by `pictureMarkdown`; an
 *   untouched picture keeps its exact source;
 * - sizes: the plugin keeps pixels (`width`, `height`, `maxWidth`); the note
 *   keeps `width=N%` of the text width (`pct`). `adoptPictureSizes` turns the
 *   plugin's measuring into display-only sizes (no edit, no undo step) and a
 *   resize into a new percentage. Pixel sizes are never saved (format.ts);
 * - the toolbar in the plugin's overlay: width, placement, text wrapping,
 *   frame, crop (a dialog, image-crop.ts), the figure's name for
 *   cross-references, delete.
 *
 * Images inside running text stay `raw_inline` atoms, shown by
 * `InlineImageView`.
 */
import { Fragment, type Node as PMNode, type Schema } from 'prosemirror-model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import { ReplaceAroundStep } from 'prosemirror-transform';
import type { EditorView, NodeView } from 'prosemirror-view';
import { defaultSettings, imagePlugin, imagePluginKey, updateImageNode, type ImagePluginSettings } from 'prosemirror-image-plugin';
import { t } from '$lib/i18n';
import { formatImageAttrs, parseImageAttrs, type ImageAttrs, type ImagePlace } from '$lib/md/image-attrs';
import { iconElement } from '$lib/ui/icons';

/* ── the Markdown of one picture ── */

const SOURCE = /^!\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)(\{[^{}]*\})?$/;

export interface ImageSource {
  alt: string;
  src: string;
  title: string;
  attrs: ImageAttrs;
}

export function parseImageSource(source: string): ImageSource | null {
  const m = SOURCE.exec(source.trim());
  if (!m) return null;
  const attrs = m[4] ? parseImageAttrs(m[4].slice(1, -1)) : {};
  if (!attrs) return null;
  return { alt: m[1], src: m[2], title: m[3] ?? '', attrs };
}

export function formatImageSource(s: ImageSource): string {
  return `![${s.alt}](${s.src}${s.title})${formatImageAttrs(s.attrs)}`;
}

/** A caption as the Markdown can hold it: one line, no brackets. */
function cleanCaption(text: string): string {
  return text.replace(/[[\]\n⁣]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* ── the node ── */

/** Attributes only the screen uses (pixels): never saved, never written. */
export const PICTURE_VIEW_ATTRS = ['width', 'height', 'maxWidth', 'natW', 'ratio', 'align'];

const EXTRA_ATTRS: Record<string, string | null> = {
  align: 'center',
  gap: '\n\n',
  source: null,
  title: null,
  pct: null,
  place: null,
  wrap: null,
  frame: null,
  crop: null,
  label: null,
  natW: null,
  ratio: null,
};

/** What the schema and the plugin must agree on. */
const SHARED = { hasTitle: true, isBlock: true, extraAttributes: EXTRA_ATTRS } as const;

/** The schema's nodes with the plugin's `image` block (caption: plain text). */
export function withPictureNode(nodes: Schema['spec']['nodes']): Schema['spec']['nodes'] {
  const map = updateImageNode(nodes, { ...defaultSettings, ...SHARED });
  const spec = map.get('image')!;
  return map.update('image', {
    ...spec,
    content: 'text*',
    marks: '',
    // pasted or dropped whole: never opened to take only its caption
    isolating: true,
    // copied within the editor (or dragged): carried as its Markdown
    toDOM: (n: PMNode) => ['div', { class: 'imagePluginRoot', 'data-md': pictureMarkdown(n) }, 0],
    parseDOM: [
      {
        tag: 'div.imagePluginRoot[data-md]',
        getAttrs: (d: HTMLElement | string) => {
          const p = typeof d === 'string' ? null : parseImageSource(d.getAttribute('data-md') ?? '');
          return p ? pictureAttrs(p, d instanceof HTMLElement ? d.getAttribute('data-md') : null) : false;
        },
        getContent: (d: Node, schema: Schema) => {
          const p = parseImageSource((d as HTMLElement).getAttribute('data-md') ?? '');
          const caption = p ? cleanCaption(p.alt) : '';
          return caption ? Fragment.from(schema.text(caption)) : Fragment.empty;
        },
      },
    ],
  });
}

function pictureAttrs(p: ImageSource, source: string | null, gap = '\n\n'): Record<string, unknown> {
  const a = p.attrs;
  return {
    src: p.src,
    alt: null,
    title: p.title || null,
    source,
    gap,
    pct: a.width ?? null,
    place: a.place ?? null,
    wrap: a.wrap ? true : null,
    frame: a.frame ? true : null,
    crop: a.crop ?? null,
    label: a.label ?? null,
    // the plugin doubles side drags for a centred picture
    align: !a.place || a.place === 'center' ? 'center' : 'left',
  };
}

/** The `image` block for a picture's Markdown, or null when it is not one. */
export function pictureNode(schema: Schema, source: string, gap = '\n\n'): PMNode | null {
  const p = parseImageSource(source);
  if (!p || !schema.nodes.image) return null;
  const caption = cleanCaption(p.alt);
  return schema.nodes.image.create(pictureAttrs(p, source, gap), caption ? schema.text(caption) : null);
}

function pictureSource(node: PMNode): ImageSource {
  const a = node.attrs;
  const attrs: ImageAttrs = {};
  if (a.pct) attrs.width = a.pct;
  if (a.crop && (a.crop as number[]).some((x) => x > 0)) attrs.crop = a.crop;
  if (a.label) attrs.label = a.label;
  if (a.place) attrs.place = a.place;
  if (a.wrap) attrs.wrap = true;
  if (a.frame) attrs.frame = true;
  return { alt: cleanCaption(node.textContent), src: String(a.src ?? ''), title: a.title ?? '', attrs };
}

/** The picture's Markdown: its source as written when nothing in it changed. */
export function pictureMarkdown(node: PMNode): string {
  const now = formatImageSource(pictureSource(node));
  const source: string | null = node.attrs.source;
  if (source) {
    const was = parseImageSource(source);
    if (was && formatImageSource({ ...was, alt: cleanCaption(was.alt) }) === now) return source;
  }
  return now;
}

/** Paragraphs that are only a picture become `image` blocks (documents saved before them). */
export function liftPictures(doc: PMNode, sources: WeakMap<PMNode, string>): PMNode {
  const schema = doc.type.schema;
  let changed = false;
  const blocks: PMNode[] = [];
  doc.forEach((node) => {
    const only = node.type.name === 'paragraph' && node.childCount === 1 ? node.firstChild! : null;
    const pic =
      only && only.type.name === 'raw_inline' && only.attrs.kind === 'image' && !node.attrs.style && !node.attrs.extra
        ? pictureNode(schema, String(only.attrs.source), node.attrs.gap)
        : null;
    if (pic) {
      const src = sources.get(node);
      if (src !== undefined) sources.set(pic, src);
      changed = true;
    }
    blocks.push(pic ?? node);
  });
  return changed ? doc.copy(Fragment.from(blocks)) : doc;
}

/* ── sizes: pixels on screen, a percentage in the note ── */

/** Meta on the picture's own transactions: { kind: 'measured' | 'edit', pos, before }. */
export const PICTURE_META = 'sw-picture';

function shownRatio(a: Record<string, any>): number | null {
  if (!a.ratio) return null;
  const c: number[] = a.crop ?? [0, 0, 0, 0];
  return (a.ratio * (100 - c[1] - c[3])) / (100 - c[0] - c[2]);
}

/** The display sizes for the attributes' percentage and crop (when measured). */
function sized(a: Record<string, any>): Record<string, any> {
  const ratio = shownRatio(a);
  if (!a.maxWidth || !ratio) return a;
  const width = a.pct ? (a.pct / 100) * a.maxWidth : Math.min(a.natW || a.maxWidth, a.maxWidth);
  return { ...a, width: Math.round(width), height: Math.round(width / ratio) };
}

/**
 * The plugin's own size changes, read for the note: its first measurement
 * (natural size) becomes display sizes for the note's percentage, as no
 * edit; a drag of a handle becomes a new percentage. Null: not one of them.
 */
export function adoptPictureSizes(state: EditorState, tr: Transaction): Transaction | null {
  if (tr.steps.length !== 1 || tr.getMeta(PICTURE_META)) return null;
  const step = tr.steps[0];
  if (!(step instanceof ReplaceAroundStep)) return null;
  const pos = (step as unknown as { from: number }).from;
  const before = state.doc.nodeAt(pos);
  const after = tr.doc.nodeAt(pos);
  if (before?.type.name !== 'image' || after?.type.name !== 'image') return null;
  const b = before.attrs;
  const a = after.attrs;
  if (!(b.width && b.height && b.maxWidth)) {
    if (!a.width || !a.height || !a.maxWidth) return null;
    const attrs = sized({ ...b, natW: a.width, ratio: a.width / a.height, maxWidth: a.maxWidth });
    return state.tr.setNodeMarkup(pos, undefined, attrs).setMeta('addToHistory', false).setMeta(PICTURE_META, { kind: 'measured', pos, before });
  }
  if (a.width !== b.width || a.maxWidth !== b.maxWidth) {
    const pct = Math.max(5, Math.min(100, Math.round((a.width / a.maxWidth) * 100)));
    return state.tr.setNodeMarkup(pos, undefined, sized({ ...a, pct })).setMeta(PICTURE_META, { kind: 'edit', pos });
  }
  return null;
}

/* ── the toolbar (the plugin's overlay) ── */

export interface PictureHost {
  /** The address the page can load (assets/… in the workspace). */
  resolve(src: string): Promise<string>;
  /** Copy a dropped / pasted picture into the assets; its path, or null. */
  importImage?(file: File): Promise<string | null>;
  /** Open the crop dialog; `done` gets the new crop (or null: none). */
  crop?(url: string, crop: [number, number, number, number] | null, done: (crop: [number, number, number, number] | null) => void): void;
}

function change(view: EditorView, getPos: () => number | undefined, f: (a: Record<string, any>) => Record<string, any>) {
  const pos = getPos();
  const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
  if (pos === undefined || node?.type.name !== 'image') return;
  view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, sized(f({ ...node.attrs }))).setMeta(PICTURE_META, { kind: 'edit', pos }));
}

function updateToolbar(bar: HTMLElement, getPos: () => number | undefined, view: EditorView, node: PMNode, host: PictureHost) {
  const a = node.attrs;
  bar.replaceChildren();
  const button = (label: string, on: boolean, run: () => void, icon?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(on));
    if (on) b.classList.add('on');
    const ic = icon ? iconElement(icon, 16) : null;
    if (ic) b.appendChild(ic);
    else b.textContent = label;
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    });
    b.addEventListener('click', (e) => e.stopPropagation());
    bar.appendChild(b);
  };
  const sep = () => bar.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
  for (const w of [25, 50, 75, 100]) button(`${w}%`, a.pct === w, () => change(view, getPos, (s) => ({ ...s, pct: s.pct === w ? null : w })));
  sep();
  const places: [ImagePlace, string, string][] = [
    ['start', 'image.placeStart', 'alignStart'],
    ['center', 'image.placeCenter', 'alignCenter'],
    ['end', 'image.placeEnd', 'alignEnd'],
  ];
  for (const [place, label, icon] of places)
    button(t(label as never), (a.place ?? 'center') === place, () =>
      change(view, getPos, (s) => ({ ...s, place: place === 'center' ? null : place, align: place === 'center' ? 'center' : 'left' })),
    icon);
  button(t('image.wrap'), !!a.wrap, () => change(view, getPos, (s) => ({ ...s, wrap: s.wrap ? null : true, place: !s.wrap && !s.place ? 'start' : s.place, align: !s.wrap && !s.place ? 'left' : s.align })), 'wrapText');
  sep();
  button(t('image.frame'), !!a.frame, () => change(view, getPos, (s) => ({ ...s, frame: s.frame ? null : true })), 'frame');
  if (host.crop)
    button(t('image.crop'), !!a.crop, async () => {
      const url = await host.resolve(String(a.src));
      host.crop!(url, a.crop, (crop) => change(view, getPos, (s) => ({ ...s, crop: crop && crop.some((x) => x > 0) ? crop : null })));
    }, 'crop');
  button(t('image.label'), !!a.label, () => {
    const suggested =
      a.label ??
      (cleanCaption(node.textContent) || String(a.src).replace(/^.*[/\\]/, '').replace(/\.[^.]+$/, ''))
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{N}_-]/gu, '')
        .slice(0, 40);
    const next = prompt(t('image.labelPrompt'), suggested);
    if (next === null) return;
    const label = next.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 60);
    change(view, getPos, (s) => ({ ...s, label: label || null }));
  }, 'xref');
  sep();
  button(t('image.remove'), false, () => {
    const pos = getPos();
    const n = pos === undefined ? null : view.state.doc.nodeAt(pos);
    if (pos !== undefined && n) view.dispatch(view.state.tr.delete(pos, pos + n.nodeSize));
  }, 'trash');

  // the picture itself: loaded lazily, the crop shown, an empty caption invites one
  const root = bar.parentElement;
  const img = root?.querySelector('img');
  if (img) {
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    const c = a.crop as number[] | null;
    img.style.setProperty('object-view-box', c ? `inset(${c.map((x) => `${x}%`).join(' ')})` : '');
  }
  root?.classList.toggle('wp-pic-empty', node.content.size === 0);
  root?.querySelector(':scope > .text')?.setAttribute('data-placeholder', t('image.captionPlaceholder'));
}

/* ── the plugin ── */

/** Marks a new picture's caption until it is emptied (the plugin needs some text). */
const NEW_CAPTION = '⁣';

function imageFiles(data: DataTransfer | null | undefined): File[] {
  return data ? [...data.files].filter((f) => /^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(f.type)) : [];
}

export function picturePlugins(host: PictureHost): Plugin[] {
  const settings: ImagePluginSettings = {
    ...defaultSettings,
    ...SHARED,
    uploadFile: async (file) => {
      const path = await host.importImage?.(file);
      if (!path) throw new Error('not imported');
      return path;
    },
    // never delete a file: a node view is also destroyed when it is redrawn
    deleteSrc: () => Promise.resolve(),
    downloadImage: (src) => host.resolve(src),
    defaultTitle: NEW_CAPTION,
    defaultAlt: '',
    imageMargin: 0,
    minSize: 40,
    maxSize: 4000,
    scaleImage: true,
    showPreviewDuringUpload: true,
    createOverlay: () => {
      const bar = document.createElement('div');
      bar.className = 'imagePluginOverlay wp-img-bar';
      bar.contentEditable = 'false';
      bar.dir = 'rtl';
      return bar;
    },
    updateOverlay: (bar, getPos, view, node) => updateToolbar(bar as HTMLElement, getPos, view, node, host),
  };
  const plugin = imagePlugin(settings);
  // only picture files go to the plugin (not other files, nor text dragged in)
  const events = (plugin.props as { handleDOMEvents?: Record<string, (view: EditorView, e: Event) => boolean> }).handleDOMEvents!;
  const drop = events.drop;
  const paste = events.paste;
  events.drop = (view, e) => (host.importImage && imageFiles((e as DragEvent).dataTransfer).length ? drop(view, e) : false);
  events.paste = (view, e) => (host.importImage && imageFiles((e as ClipboardEvent).clipboardData).length ? paste(view, e) : false);

  // a new picture's caption starts empty
  const captions = new Plugin({
    appendTransaction(trs, _old, state) {
      if (!trs.some((tr) => tr.getMeta(imagePluginKey)?.type === 'remove')) return null;
      let tr: Transaction | null = null;
      state.doc.descendants((n, pos) => {
        if (n.type.name === 'image') {
          if (n.textContent === NEW_CAPTION) (tr ??= state.tr).delete(tr.mapping.map(pos + 1), tr.mapping.map(pos + n.nodeSize - 1));
          return false;
        }
        return !n.isTextblock;
      });
      return tr;
    },
  });
  return [plugin, captions];
}

/* ── a picture inside running text ── */

export class InlineImageView implements NodeView {
  dom: HTMLElement;

  constructor(node: PMNode, resolve: (src: string) => Promise<string>) {
    const p = parseImageSource(String(node.attrs.source));
    this.dom = document.createElement('span');
    this.dom.className = 'wp-img-inline';
    this.dom.contentEditable = 'false';
    const img = document.createElement('img');
    img.alt = p?.alt ?? '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    if (p?.attrs.width) this.dom.style.width = `${p.attrs.width}%`;
    this.dom.appendChild(img);
    if (p) void resolve(p.src).then((url) => (img.src = url));
  }

  ignoreMutation() {
    return true;
  }
}
