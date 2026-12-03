# CL31 — Character-preserving stroke cleanup

Roadmap: *Stroke intelligence* — "optical cleanup: remove wobble, preserve
intentional corners, simplify points … and balance terminals", and in the
first-release list, "character-preserving stabilisation".

## What cleanup does (`calligraphy/cleanup.ts`)

`cleanStroke(points, { em, strength })` returns new samples; `strength` is
0–1 (the Draw tab offers light 0.3, medium 0.6, strong 1).

1. **Anchors.** The ends and every intentional corner (a turn sharper than
   55° over a short span, the same rule the skeleton editor uses) are
   anchors. Anchors never move and smoothing never crosses one, so a rāʾ's
   hook or a dāl's angle stays sharp.
2. **Wobble.** Between anchors, each sample moves towards a Gaussian-weighted
   average of its neighbours by arc length (window up to 0.1 em × strength).
   Hand tremor is far shorter than the shapes of letters, so it goes while
   curves stay.
3. **Pressure.** The same smoothing, on a shorter window, removes pressure
   flicker without flattening deliberate swells.
4. **Terminals.** A pen landing often spikes or skids, and a lift often
   fades abruptly. Over the first and last 0.05 em, pressure is eased towards
   the stroke's own pressure just inside, so the ends match the stroke.
5. **Simplify.** Ramer–Douglas–Peucker removes samples the line does not
   need (tolerance 0.002–0.005 em), always keeping the anchors. Kept samples
   keep their time, tilt and twist, and the first and last are kept, so the
   stroke's total time is unchanged and replay keeps its rhythm.

What it never does: change the nib, the stroke's id, preset or pen-down
clock, move an end or a corner, or touch a stroke that is too short to have
wobble (fewer than 4 samples).

`cleanupReport()` says what changed: samples removed and the mean and
largest distance moved (in em), shown after a cleanup.

## Where it runs

- **Clean the selected stroke** or **all strokes** (Draw tab), at the
  chosen strength: one undoable step each.
- **Clean as you draw** (off by default): each new stroke is cleaned at the
  chosen strength when the pen lifts. The capture stabiliser (CL25) is a
  different thing: it lags the pen while drawing; cleanup reshapes after.

The raw samples are replaced by the cleaned ones; undo restores them within
the session. (Keeping both versions in the file would double the size of
every drawing; the roadmap does not require it.)

## Packages

None.

## Manual QA checklist

1. With a mouse, draw a slow, shaky curve and a stroke with a sharp corner.
2. Select the shaky curve → Clean (medium): the tremor goes, the curve's shape
   stays; the report shows how many samples were removed.
3. Clean the cornered stroke (strong): the corner stays sharp and in place.
4. The ends of both strokes have not moved.
5. Undo restores the original stroke exactly.
6. Replay a cleaned stroke: same duration and rhythm as before.
7. Turn on "clean as you draw", draw a shaky stroke: it is cleaned on lift.
8. Clean all strokes, insert, reopen: the cleaned shapes are kept.
