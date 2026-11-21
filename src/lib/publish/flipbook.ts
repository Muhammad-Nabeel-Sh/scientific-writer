/**
 * The flip book (Publish → "a book to leaf through"), shown full screen: the
 * paged view's spreads one at a time, turned with a page curl in the manner
 * of StPageFlip (page-curl.ts) — drag a page by its corner, or turn it with
 * the wheel, the arrow keys or a click.
 *
 * The pages stay where the paged view lays them out (two per row); a turn
 * lays copies of the moving parts over the book, scrolls the next spread
 * into place underneath, and redraws the curl every frame: the flat part of
 * the turning page, its turned-over back (the next page), a shadow on the
 * page being revealed and shading along the fold. In a right-to-left book
 * the next page is on the left: turning forward lifts the left page.
 */
import { constrain, curl, polygon, type Pt, type Rect } from './page-curl';

export interface FlipOptions {
  /** The pages and the spacer, in layout order (two per spread). */
  items: () => HTMLElement[];
  scroller: HTMLElement;
  /** Fill a page's content before it is copied (pages fill lazily). */
  fill: (page: HTMLElement) => void;
  duration?: number;
}

const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

interface Turn {
  dir: 1 | -1;
  page: Rect;
  spineX: number;
  backLeft: number;
  corner: Pt;
  layer: HTMLElement;
  front: HTMLElement;
  frontShade: HTMLElement;
  back: HTMLElement;
  backShade: HTMLElement;
  under: HTMLElement;
  underShade: HTMLElement;
  m: Pt;
  from: number;
}

export class FlipBook {
  private spread = 0;
  private current: Turn | null = null;
  private animating = false;

  constructor(private o: FlipOptions) {}

  /** The spread holding the page nearest the middle of the view. */
  sync(): void {
    const items = this.o.items();
    const sr = this.o.scroller.getBoundingClientRect();
    let best = 0;
    let bestD = Infinity;
    for (let s = 0; s * 2 < items.length; s++) {
      const d = Math.abs(items[s * 2].getBoundingClientRect().top - sr.top);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    this.spread = best;
    this.align();
  }

  /** The current spread, centred in the view. */
  align(): void {
    const el = this.o.items()[this.spread * 2];
    if (!el) return;
    const sr = this.o.scroller.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.o.scroller.scrollTop += r.top - sr.top - Math.max(16, (sr.height - r.height) / 2);
  }

  get busy(): boolean {
    return this.animating || !!this.current;
  }

  /** Turn one spread with the full animation: +1 forward, -1 back. */
  async turn(dir: 1 | -1): Promise<void> {
    if (this.busy) return;
    if (reduceMotion()) {
      if (this.canTurn(dir)) {
        this.spread += dir;
        this.align();
      }
      return;
    }
    if (!this.begin(dir, 'bottom')) return;
    await this.animateTo(1);
  }

  /** A press on a page: start dragging its outer corner (false when it cannot turn). */
  grab(pageEl: HTMLElement, x: number, y: number): boolean {
    if (this.busy) return false;
    const i = this.o.items().indexOf(pageEl);
    if (i < 0 || Math.floor(i / 2) !== this.spread) return false;
    const dir: 1 | -1 = i % 2 === 1 ? 1 : -1;
    const r = pageEl.getBoundingClientRect();
    if (!this.begin(dir, y < r.top + r.height / 2 ? 'top' : 'bottom')) return false;
    this.drag(x, y);
    return true;
  }

  drag(x: number, y: number): void {
    const t = this.current;
    if (!t || this.animating) return;
    t.m = constrain({ x, y }, t.corner, t.page, t.spineX);
    this.draw();
  }

  /** The press ends: finish the turn if the corner passed the spine, else let it fall back. */
  async release(): Promise<void> {
    const t = this.current;
    if (!t || this.animating) return;
    const passed = t.dir > 0 ? t.m.x > t.spineX - t.page.width * 0.15 : t.m.x < t.spineX + t.page.width * 0.15;
    await this.animateTo(passed ? 1 : 0);
  }

  private canTurn(dir: 1 | -1): boolean {
    const next = this.spread + dir;
    return next >= 0 && next * 2 < this.o.items().length;
  }

  private begin(dir: 1 | -1, edge: 'top' | 'bottom'): boolean {
    if (!this.canTurn(dir)) return false;
    const items = this.o.items();
    const next = this.spread + dir;
    // RTL spreads: [right, left]; forward turns the left page, back the right one
    const turning = items[this.spread * 2 + (dir > 0 ? 1 : 0)];
    const still = items[this.spread * 2 + (dir > 0 ? 0 : 1)];
    const backPage = items[next * 2 + (dir > 0 ? 0 : 1)];
    if (!turning) return false;
    for (const p of [turning, still, backPage]) if (p) this.o.fill(p);

    const r = turning.getBoundingClientRect();
    const page: Rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    const spineX = dir > 0 ? r.right : r.left;
    const backLeft = dir > 0 ? spineX : spineX - r.width;
    const corner = { x: dir > 0 ? r.left : r.right, y: edge === 'top' ? r.top + 1 : r.bottom - 1 };

    // a ".paged" layer: the copies are sized and zoomed as the pages they copy
    const layer = document.createElement('div');
    layer.className = 'paged flip-layer';
    const host = getComputedStyle(turning.parentElement ?? turning);
    for (const v of ['--pw', '--ph', '--book-fit']) layer.style.setProperty(v, host.getPropertyValue(v) || '1');

    // the page that does not move stays over the next spread until the leaf lands on it
    if (still) layer.appendChild(slotAt(copyOf(still), still.getBoundingClientRect()));
    const front = slotAt(copyOf(turning), r);
    const frontShade = strip('flip-shade-front');
    front.appendChild(frontShade);
    // the page being revealed: a shadow cast by the lifted leaf
    const under = slotAt(null, r);
    under.classList.add('flip-under');
    const underShade = strip('flip-shade-under');
    under.appendChild(underShade);
    const back = document.createElement('div');
    back.className = 'flip-back-slot';
    Object.assign(back.style, { width: `${r.width}px`, height: `${r.height}px` });
    back.appendChild(backPage ? copyOf(backPage) : blank());
    const backShade = strip('flip-shade-back');
    back.appendChild(backShade);
    const backWrap = document.createElement('div');
    backWrap.className = 'flip-back-wrap';
    backWrap.appendChild(back);
    layer.append(front, under, backWrap);
    document.body.appendChild(layer);

    // the next spread goes under the leaf, where the current one is
    const from = this.spread;
    const delta = (items[next * 2]?.getBoundingClientRect().top ?? r.top) - (items[from * 2]?.getBoundingClientRect().top ?? r.top);
    this.o.scroller.scrollTop += delta;
    this.spread = next;

    this.current = { dir, page, spineX, backLeft, corner, layer, front, frontShade, back, backShade, under, underShade, m: { ...corner }, from };
    this.draw();
    return true;
  }

  /** Move the corner to the far side (1: the turn completes) or back where it was (0). */
  private animateTo(target: 0 | 1): Promise<void> {
    const t = this.current;
    if (!t) return Promise.resolve();
    this.animating = true;
    const start = { ...t.m };
    const end = target === 1 ? { x: 2 * t.spineX - t.corner.x, y: t.corner.y } : { ...t.corner };
    const lower = t.corner.y > t.page.top + t.page.height / 2;
    const span = Math.abs(end.x - start.x) / (2 * t.page.width);
    const lift = t.page.height * 0.18 * (lower ? 1 : -1) * span;
    const ms = Math.max(260, (this.o.duration ?? 950) * span);
    const t0 = performance.now();
    return new Promise((resolve) => {
      const frame = (now: number) => {
        const k = Math.min(1, (now - t0) / ms);
        const e = ease(k);
        const m = { x: start.x + (end.x - start.x) * e, y: start.y + (end.y - start.y) * e - lift * Math.sin(Math.PI * e) };
        t.m = constrain(m, t.corner, t.page, t.spineX);
        this.draw();
        if (k < 1) {
          requestAnimationFrame(frame);
          return;
        }
        if (target === 0) {
          // the page fell back: the spread it came from returns under it
          const items = this.o.items();
          const delta = (items[t.from * 2]?.getBoundingClientRect().top ?? 0) - (items[this.spread * 2]?.getBoundingClientRect().top ?? 0);
          this.o.scroller.scrollTop += delta;
          this.spread = t.from;
        }
        t.layer.remove();
        this.current = null;
        this.animating = false;
        resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  private draw(): void {
    const t = this.current;
    if (!t) return;
    const c = curl(t.page, t.spineX, t.corner, t.m);
    t.front.style.clipPath = polygon(c.front);
    t.back.style.clipPath = polygon(c.back);
    t.back.style.transform = `matrix(${c.backMatrix.join(',')})`;
    // the area lifted off the page beneath = the folded part, in the page's coordinates
    const lifted = c.back.map((p) => ({ x: 2 * t.spineX - (p.x + t.backLeft) - t.page.left, y: p.y }));
    t.under.style.clipPath = polygon(lifted);
    // shading: dark along the fold, fading away from it; deepest mid-turn
    const depth = Math.sin(Math.PI * Math.min(1, c.progress * 1.1));
    const deg = (c.fold.angle * 180) / Math.PI;
    const fx = c.fold.x - t.page.left;
    const fy = c.fold.y - t.page.top;
    place(t.frontShade, fx, fy, deg + 180, 0.22 * depth);
    place(t.underShade, fx, fy, deg, 0.5 * depth + 0.1);
    // on the back page the fold is mirrored across the spine
    place(t.backShade, 2 * t.spineX - c.fold.x - t.backLeft, fy, 180 - deg, 0.3 * depth + 0.1);
  }
}

function copyOf(page: HTMLElement): HTMLElement {
  const copy = page.cloneNode(true) as HTMLElement;
  copy.classList.add('flip-copy');
  copy.removeAttribute('id');
  return copy;
}

function slotAt(child: HTMLElement | null, r: DOMRect): HTMLElement {
  const slot = document.createElement('div');
  slot.className = 'flip-slot';
  Object.assign(slot.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  if (child) slot.appendChild(child);
  return slot;
}

function blank(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'paged-page flip-copy';
  return el;
}

function strip(cls: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `flip-shade ${cls}`;
  return el;
}

/** A shade strip lying along the fold (at x, y, turned to `deg`), of strength `alpha`. */
function place(el: HTMLElement, x: number, y: number, deg: number, alpha: number): void {
  el.style.transform = `translate(${x}px, ${y}px) rotate(${deg}deg) translateY(-50%)`;
  el.style.opacity = String(Math.max(0, Math.min(1, alpha)));
}
