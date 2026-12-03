# CL33 — Missing brush controls: edge softness, ink load, chisel marker, display brush, restoration eraser

Roadmap: *Brush families* — "flat qalam … expose nib width, cut angle,
edge softness, ink load, and rotation"; "chisel marker: predictable training
tool for beginners, mouse, and trackpad users"; "brush qalam: soft terminals
and pressure response for modern display work"; "eraser/restoration brush:
vector-aware erasing and a mode that removes texture without deleting the
underlying path"; and a *modern display* preset beside the script presets.

Nib width, cut angle and rotation (twist) already exist (CL25).

## Data model

Two optional nib fields, written in `ink:` only when they differ from the
default, so every existing drawing stays byte-identical:

| field  | token | range | default | meaning |
|--------|-------|-------|---------|---------|
| `soft` | `sf=` | 0–1   | 0 (absent) | edge softness: ink bleeding into the paper |
| `load` | `ld=` | 0.1–1 | 1 (absent) | ink load: how charged the pen is |

`BrushPreset` gains an optional `smoothing`, the stabiliser the tool is
meant to be used with; picking the preset sets it.

Migration: none. An older build reading `sf=`/`ld=` ignores them (unknown
head tokens were always accepted) and draws the stroke crisp and full —
the path is never lost. `CALLIGRAPHY_VERSION` stays 5.

## Rendering (`brush.ts`)

- **Ink load** thins the nib along the stroke: `inkLeft(load, s, em)` is 1
  at pen-down and falls to `1 − 0.6·(1 − load)` by 1.5 em — a pen that was
  not fully charged runs thin. It is a width change inside the one sweep, so
  there are no seams or double-dark overlaps.
- **Edge softness** is `strokeLayers()`: under the stroke, three translucent
  layers of the same sweep with every nib edge pushed out a little further
  (up to 0.3 nib widths × softness), so the edge fades into the paper. The
  hairline grows by the same amount as the width, the way real ink bleeds.
  Only filled paths with `fill-opacity`: SVG, PNG and TikZ all keep it, no
  filters. `compose.ts` emits the layers; only the stroke's own path carries
  `data-stroke-index`, so selection and erasing still hit the stroke.

## New presets

- **قلم تخطيط مشطوف** (`marker-chisel`): a flat tip at a fixed 45°, a
  marker's thick edge (0.3), no pressure, stabiliser 0.55. The same stroke
  from a mouse, trackpad or pen — for learning the nib angle.
- **فرشاة العرض** (`brush-display`): an oval brush for modern display
  work — pressure-led swell, tapered entries and exits, slight softness and
  a partly charged pen. Not a reed: it sits with the brushes.

## Eraser modes (`erase.ts`)

- **Stroke** (as before): deletes the stroke it touches.
- **Cut** (vector-aware): removes the samples inside the eraser's disc and
  cuts any step that passes through it; a stroke crossed in its middle
  becomes two. Pieces keep the nib, preset and mark; later pieces get new
  ids, and their clock restarts at their first sample with `t0` moved to
  match, so replay keeps their timing. A lone leftover sample is dropped.
- **Restore**: removes softness and ink load from the strokes it touches,
  leaving their paths as they are.

One drag of the eraser is one undo step. The eraser's size is a slider
(em) and a ring follows the pointer in cut and restore modes.

## Packages

None.

## Manual QA checklist

1. Pick فرشاة العرض, draw: entries/exits taper, the edge is soft, the
   stroke thins towards its end. Export SVG and PNG: the softness is there.
2. Copy TikZ: the soft layers come through as translucent fills.
3. Set ink load to 0.3 with a qalam: a long stroke visibly thins; 1 brings
   it back. Old notes look unchanged.
4. Pick قلم تخطيط مشطوف with a mouse: constant width, stabiliser at 55 %.
5. Eraser → Cut, drag across the middle of a stroke: it splits in two; the
   two pieces replay in order at the original timing. Undo restores the
   whole stroke in one step.
6. Eraser → Restore over a soft stroke: the halo and thinning go, the path
   does not move.
7. Eraser → Stroke still deletes whole strokes.
