# CL29 — Complete stroke data and stroke replay

Roadmap: *Stroke intelligence* (preserve full stylus data; stroke replay for
teaching and critique). This slice records **when** each sample was drawn and
**which tool** drew each stroke, and replays a drawing as it was written.

## Data model (`calligraphy/brush.ts`)

```ts
interface StrokeSample {
  x: number; y: number;   // composition units (y down)
  p: number;              // pressure 0–1
  t?: number;             // NEW: ms since this stroke's pen-down (integer)
  alt?: number; az?: number; tw?: number; // tilt / barrel twist when reported
}

interface BrushStroke {
  id?: string;            // NEW: stable id (base-36), survives re-inking
  preset?: string;        // NEW: BRUSH_PRESETS id it was drawn with ('' = custom nib)
  startedAt?: number;     // NEW: wall-clock ms at pen-down (gaps between strokes)
  nib: NibSettings;       // the nib, embedded: a preset change never alters old ink
  points: StrokeSample[]; // the source of truth
}
```

What the roadmap asks to preserve, and where it lives:

| Stylus data | Kept as |
|---|---|
| position, pressure | `x`, `y`, `p` (as before) |
| tilt, twist | `alt`, `az`, `tw` (as before; altitude/azimuth, convertible from tiltX/tiltY) |
| time | `t` per sample, `startedAt` per stroke |
| speed | derived from `x`, `y`, `t` (never stored twice) |
| pauses | a time gap between consecutive samples (a resting pen is one sample, then the next sample is late) |
| pen-up | the end of a stroke; the gap to the next stroke's `startedAt` |

The rendered outline stays derived data: `strokeInk()` recomputes it from the
samples and nib, cached by the stroke's encoding (`compose.ts`).

## Fence encoding and migration

New strokes are written under a **new key, `ink:`**, not `strokes:`:

```
ink: v=2 id=k3f9a2 b=qalam-naskh t0=1796130178864 s=flat w=0.1 a=70 … c=text | x,y,p,t x,y,p,t,alt,az,tw …; …
```

- `v=2` marks samples as `x,y,p,t[,alt,az,tw]`. A stroke without `v=2` keeps the
  old `x,y,p[,alt,az,tw]` form, so a stroke drawn before CL29 is written back
  unchanged except for its key.
- `CALLIGRAPHY_VERSION` 4 → 5.
- **Why a new key:** an app at version 4 knows `strokes:` and would reject a
  sample with 7 numbers, dropping the stroke when it saves. It does not know
  `ink:`, so it keeps the whole line verbatim in `extra` (and reports the newer
  version). No data loss in either direction.
- **Migration** is on read and idempotent: `strokes:` and `ink:` are both read
  (in that order) into `spec.strokes`; saving always writes `ink:`. Reading the
  result again gives the same spec.
- Native documents store the fence content verbatim, so they need no schema
  migration.

## Replay (`calligraphy/replay.ts`)

`planReplay(strokes, { em })` lays the strokes on one timeline:

- Within a stroke: the recorded `t`; long rests are shortened to at most
  `maxPause` (default 1.2 s) so a replay stays watchable. Strokes without
  times (before CL29) get times from their length at a nominal writing speed.
- Between strokes: the real gap from `startedAt`, clamped to
  `[minGap, maxGap]` (0.15–1 s); without `startedAt`, `minGap`.

`strokesAt(plan, t)` gives the finished strokes plus the one being written,
cut at an interpolated point, and `penAt(plan, t)` gives the pen's position,
so the Draw tab can show the nib travelling. `strokeStats()` reports each
stroke's duration, length, mean speed and pauses for critique.

## Module boundaries

- `brush.ts`: data types, encoding, capture (`StrokeCapture` now stamps `t`).
- `replay.ts`: pure timeline logic, no DOM.
- `spec.ts`: the `ink:` / `strokes:` keys and the version.
- `CalligraphyDialog.svelte`: replay controls; the dialog gives new strokes an
  `id`, `preset` and `startedAt`.

## New packages

None. Replay is timeline arithmetic over the samples already stored.

## Manual QA checklist

1. Draw three strokes with a tablet pen (or a mouse), pausing mid-stroke on one.
   Insert. Reopen the panel: the strokes are unchanged.
2. Draw tab → Replay: strokes appear in order, at the recorded pace; the pause
   is visible; the nib marker follows the pen.
3. Speed ×2 / ×4 shortens the replay; the scrubber jumps to any moment;
   pause resumes from where it stopped.
4. While replaying, drawing is disabled; switching tabs stops the replay.
5. Open a note with a panel drawn before CL29 (`strokes:`): it renders the same,
   replays at a nominal pace, and saves as `ink:`.
6. Export SVG / PNG / LaTeX: the ink is identical to before.
7. Re-ink a stroke with another nib: its id and samples are kept; the replay
   still runs.
