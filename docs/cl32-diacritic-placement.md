# CL32 — Diacritics as marks, with optical placement

Roadmap: *Stroke intelligence* — "treat diacritics as first-class objects
with snapping and optical-placement suggestions", and *optical diacritic
placement* in the first-release list.

## Data model

A drawn stroke may be a **mark**: a nuqṭa (`dot`), a short ḥaraka such as a
fatḥa or kasra (`haraka`), or another small sign (`mark`, e.g. a shadda or
sukūn). Two optional fields on `BrushStroke`:

| field  | ink token | meaning |
|--------|-----------|---------|
| `mark` | `k=dot\|haraka\|mark\|none` | what the stroke is; `none` = "not a mark", overriding the guess |
| `on`   | `on=<stroke id>` | the letter stroke it belongs to |

Both are absent on old ink, and nothing is guessed into the file: an unset
`mark` is classified on the fly (`classifyMark`) by its ink size against the
nib width and by its path length. A stroke becomes explicit only when the
user says so (the selected-stroke row) or when a placement is applied, which
also records its host in `on=`.

Migration: none needed. Old notes read as before (no `k=`/`on=`). An older
build reading new ink ignores the two tokens (unknown head tokens were
always accepted), so it loses only the attachment, which the guess
recovers; `CALLIGRAPHY_VERSION` stays 5.

## Placement (`calligraphy/diacritics.ts`, pure)

1. **Host.** A mark's host is its `on=` stroke if present, otherwise the
   non-mark stroke whose ink lies under (or over) the mark's centre and is
   nearest vertically. The side (above / below) is where the mark is now.
2. **Profile.** The host's ink is measured where the mark is: the nib's
   footprint at every sample (with pressure) inside the mark's horizontal
   span gives the ink's top and bottom there — the ink, not the centre line,
   because a flat qalam's thick and thin parts differ by a factor of ten.
3. **Gap.** A mark sits `gap` nib widths clear of what is under it (default
   0.6). Marks nearer the letter are placed first; a farther mark that
   overlaps one horizontally clears it too (so a fatḥa over a dotted letter
   stays above the dot — the diacritic hierarchy follows the user's order).
4. **Dot groups.** Dots of the same host and side within 2.5 dot sizes of
   each other are one group: two dots sit level, side by side, one and a
   third dot sizes apart; three dots make the triangle — two on the row
   nearer the letter and one centred on the far row (ث, ش above; the same
   rule below).
5. **Only translation.** A placement moves a mark's samples by (dx, dy):
   its shape, pressure, time, tilt and twist are untouched, so replay and
   re-inking still work. Horizontal position is the writer's choice (which
   letter it marks) and is changed only to space a dot group.

`suggestPlacements(strokes, { em, gap })` returns suggestions, one per mark
that would move by more than 0.15 nib widths; `applyPlacements()` applies
them as one change. With `only: i` it places one mark against the others as
they are — a dot joining a group aligns with its siblings without moving
them.

## Where it runs (Draw tab)

- A **Diacritics** section: gap slider, "show suggestions" (ghost outlines
  where the marks would sit), "place marks" (apply every suggestion: one
  undo step) and "snap marks as I draw" (off by default — the roadmap wants
  suggestions, not automatic corrections, unless the writer asks).
- The selected-stroke row says whether the stroke is read as a mark and
  lets the writer set it: **mark / not a mark**.

## Packages

None.

## Manual QA checklist

1. Draw a bāʾ-like bowl with a flat qalam, then a dot well below it and too
   far away: "show suggestions" draws its ghost just under the ink.
2. "Place marks": the dot moves only vertically; Undo puts it back exactly.
3. Draw a tāʾ: bowl + two dots above at uneven heights. Place: the dots are
   level and evenly spaced over the bowl.
4. Draw a thāʾ (three dots): place → a triangle, two near the letter.
5. Draw a fatḥa above the dots: place → it clears the dots, not the bowl.
6. Select a long stroke drawn very small: mark it "not a mark"; it is never
   moved again. Reopen the dialog: the choice is kept.
7. Turn on "snap marks as I draw" and dot a letter: the dot lands at the
   gap on pen-up; a second dot lines up with the first.
8. Replay the drawing: snapped marks replay at their new place, same timing.
