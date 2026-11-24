/**
 * Ornaments (CL8): frames drawn around a composition, and stand-alone
 * dividers. Geometry only, generated as SVG in the composition's units, in
 * its colour, so they print the same on paper in both themes.
 */
import type { BBox } from './compose';

export interface Ornament {
  id: string;
  labelAr: string;
  /** Frames go around a composition; dividers stand alone between paragraphs. */
  kind: 'frame' | 'divider';
}

export const ORNAMENTS: Ornament[] = [
  { id: 'rule', labelAr: 'خطّان فوق وتحت', kind: 'frame' },
  { id: 'border', labelAr: 'إطار مزدوج', kind: 'frame' },
  { id: 'sarlawh', labelAr: 'سرلوح (خرطوشة)', kind: 'frame' },
  { id: 'medallion', labelAr: 'شمسة', kind: 'frame' },
  { id: 'divider-star', labelAr: 'فاصل بنجمة', kind: 'divider' },
  { id: 'divider-knot', labelAr: 'فاصل بعقدة', kind: 'divider' },
];

export function getOrnament(id: string): Ornament | undefined {
  return ORNAMENTS.find((o) => o.id === id);
}

const r1 = (n: number) => +n.toFixed(1);

/** An eight-pointed star (two squares) centred at (cx, cy). */
function star(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rad = ((i * 22.5 - 90) * Math.PI) / 180;
    const rr = i % 2 === 0 ? r : r * 0.62;
    pts.push(`${r1(cx + rr * Math.cos(rad))} ${r1(cy + rr * Math.sin(rad))}`);
  }
  return `M${pts.join('L')}Z`;
}

/**
 * Draw frame `id` around `box` (composition units). Returns the SVG elements
 * (drawn under the text) and the enlarged box. Unknown ids draw nothing.
 */
export function drawFrame(id: string, box: BBox, color: string, em: number): { svg: string; box: BBox } | null {
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const sw = r1(em * 0.025);
  const stroke = `fill="none" stroke="${color}" stroke-width="${sw}"`;
  switch (id) {
    case 'rule': {
      const pad = em * 0.25;
      const x1 = r1(box.minX - pad);
      const x2 = r1(box.maxX + pad);
      const lines = [box.minY - pad, box.minY - pad - em * 0.08, box.maxY + pad, box.maxY + pad + em * 0.08]
        .map((y) => `<line x1="${x1}" x2="${x2}" y1="${r1(y)}" y2="${r1(y)}" stroke="${color}" stroke-width="${sw}"/>`)
        .join('');
      return { svg: lines, box: { minX: x1, maxX: x2, minY: box.minY - pad - em * 0.1, maxY: box.maxY + pad + em * 0.1 } };
    }
    case 'border': {
      const p1 = em * 0.3;
      const p2 = em * 0.42;
      const rect = (p: number) => `<rect x="${r1(box.minX - p)}" y="${r1(box.minY - p)}" width="${r1(w + 2 * p)}" height="${r1(h + 2 * p)}" ${stroke}/>`;
      const corners = [
        [box.minX - p2, box.minY - p2],
        [box.maxX + p2, box.minY - p2],
        [box.minX - p2, box.maxY + p2],
        [box.maxX + p2, box.maxY + p2],
      ]
        .map(([x, y]) => `<path fill="${color}" d="${star(x, y, em * 0.12)}"/>`)
        .join('');
      const out = p2 + em * 0.12;
      return { svg: rect(p1) + rect(p2) + corners, box: { minX: box.minX - out, minY: box.minY - out, maxX: box.maxX + out, maxY: box.maxY + out } };
    }
    case 'sarlawh': {
      // a cartouche: rounded body with pointed ends, a second outline inside
      const padX = em * 0.6;
      const padY = em * 0.3;
      const shape = (k: number) => {
        const l = box.minX - padX * k;
        const r = box.maxX + padX * k;
        const t = box.minY - padY * k;
        const b = box.maxY + padY * k;
        const tip = (b - t) / 2;
        return `M${r1(l)} ${r1(cy)}Q${r1(l + tip * 0.6)} ${r1(t)} ${r1(l + tip * 1.4)} ${r1(t)}L${r1(r - tip * 1.4)} ${r1(t)}Q${r1(r - tip * 0.6)} ${r1(t)} ${r1(r)} ${r1(cy)}Q${r1(r - tip * 0.6)} ${r1(b)} ${r1(r - tip * 1.4)} ${r1(b)}L${r1(l + tip * 1.4)} ${r1(b)}Q${r1(l + tip * 0.6)} ${r1(b)} ${r1(l)} ${r1(cy)}Z`;
      };
      const ends = [box.minX - padX * 1.3 - em * 0.15, box.maxX + padX * 1.3 + em * 0.15]
        .map((x) => `<path fill="${color}" d="${star(x, cy, em * 0.14)}"/>`)
        .join('');
      const out = { minX: box.minX - padX * 1.3 - em * 0.3, maxX: box.maxX + padX * 1.3 + em * 0.3, minY: box.minY - padY * 1.3, maxY: box.maxY + padY * 1.3 };
      return { svg: `<path ${stroke} d="${shape(1.3)}"/><path ${stroke} d="${shape(1)}"/>` + ends, box: out };
    }
    case 'medallion': {
      // a shamsa: a circle with a ring of petals
      const r = Math.max(w, h) / 2 + em * 0.35;
      const petals: string[] = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        const x = cx + (r + em * 0.12) * Math.cos(a);
        const y = cy + (r + em * 0.12) * Math.sin(a);
        petals.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(em * 0.07)}" fill="${color}"/>`);
      }
      const outR = r + em * 0.25;
      return {
        svg: `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" ${stroke}/><circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r + em * 0.24)}" ${stroke}/>` + petals.join(''),
        box: { minX: cx - outR, maxX: cx + outR, minY: cy - outR, maxY: cy + outR },
      };
    }
  }
  return null;
}

/** A stand-alone divider (one em high, `width` em wide) as a complete SVG. */
export function dividerSvg(id: string, color: string, label: string): string | null {
  const em = 100;
  const W = 12 * em;
  const cy = em / 2;
  const sw = 3;
  let body = '';
  if (id === 'divider-star') {
    body =
      `<line x1="0" x2="${W / 2 - em * 0.7}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 0.7}" x2="${W}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<path fill="${color}" d="${star(W / 2, cy, em * 0.45)}"/>` +
      `<path fill="${color}" d="${star(W / 2 - em * 1.3, cy, em * 0.18)}"/><path fill="${color}" d="${star(W / 2 + em * 1.3, cy, em * 0.18)}"/>`;
  } else if (id === 'divider-knot') {
    const loops: string[] = [];
    for (let i = -2; i <= 2; i++) {
      const x = W / 2 + i * em * 0.7;
      loops.push(`<ellipse cx="${x}" cy="${cy}" rx="${em * 0.45}" ry="${em * 0.25}" fill="none" stroke="${color}" stroke-width="${sw}"/>`);
    }
    body =
      `<line x1="${em}" x2="${W / 2 - em * 1.9}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      `<line x1="${W / 2 + em * 1.9}" x2="${W - em}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="${sw}"/>` +
      loops.join('');
  } else return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="calligraphy-divider" viewBox="0 0 ${W} ${em}" role="img" aria-label="${label}">${body}</svg>`;
}
