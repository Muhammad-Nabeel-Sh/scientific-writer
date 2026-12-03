# CL30 — Editable stroke skeletons

Roadmap: *Stroke intelligence* — "maintain a stroke skeleton beneath rendered
ink so the path can be edited without destroying its ink treatment."

## Model

No new stored data. The skeleton **is** the stroke's samples (CL29): the
rendered ink was always derived from them. Editing moves sample positions;
everything else a sample carries (pressure, time, tilt, twist) and the
stroke's nib, id, preset and pen-down clock are untouched. So an edited
stroke keeps its thick-and-thin, can still be re-inked with another nib, and
still replays at the pace it was written.

## Handles (`calligraphy/skeleton.ts`)

`skeletonHandles(points, { em })` picks the samples to show as handles:

- both ends;
- every **intentional corner** (a turn sharper than 55° over a short span,
  so pen jitter does not count), one handle per corner;
- Ramer–Douglas–Peucker points (tolerance 0.02 em) so the handles follow the
  curve, coarsened until there are at most 24.

Handles are view state: recomputed when a stroke is selected, and a
double-click adds one at the nearest sample. They are never saved.

## Moving a handle

`moveHandle(points, handles, h, dx, dy)` moves sample `i` by
`w(i) · (dx, dy)`. The weight is 1 at the handle and eases (raised cosine,
by arc length) to 0 at the neighbouring handles, so only the part of the
stroke between them bends and there is no kink where the bend starts. An end
handle also carries the samples beyond it (the stroke's own tip moves with
it).

## Undo

The Draw tab's history becomes snapshots of the ink (`strokes` and the old
`draw` outlines) taken before every change — a new stroke, an erase, a
re-ink, a delete, a clear, and one per handle drag (taken at pointer-down;
the drag itself updates live without filling the history). Undo and redo
step through those snapshots, so every edit, not just the last stroke, can
be undone.

## Packages

None.

## Manual QA checklist

1. Draw a stroke with a corner (e.g. a rāʾ hooked into a long tail). Choose
   the Edit tool and click the stroke: a thin centre line and handles appear,
   including one on the corner.
2. Drag a handle in the middle: only the part between its neighbours bends;
   the ends do not move; the thick-and-thin of the nib is kept.
3. Drag an end handle: the tip moves and the stroke follows smoothly.
4. Double-click on the centre line between handles: a handle appears there.
5. With a handle selected, the arrow keys nudge it (Shift for bigger steps).
6. Ctrl+Z undoes the drag in one step; Ctrl+Y redoes it. Undo also undoes an
   erase, a re-ink or a clear.
7. Replay the drawing: the edited stroke plays at its recorded pace along its
   new path.
8. Insert, reopen: the edited shape is kept; export SVG/PNG/LaTeX shows it.
