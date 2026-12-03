# Score Canvas

A drawable music score. You draw on an empty staff with the mouse, and your strokes become notation. This is an HCI research prototype. It applies the ideas of _Textoshop_ (drawing-software interactions for text editing) to music scores.

```
npm install
npm run dev     # opens the app
npm test        # stroke-conversion tests (Vitest)
npm run build
```

## Keyboard

| Key                              | Action                                          |
| -------------------------------- | ----------------------------------------------- |
| `1` / `2`                        | Active part                                     |
| `S`                              | Toggle streamline pen (raw ↔ musical cleanup)   |
| `G`                              | Grid step: 1/16, 1/8, 1/4                       |
| `B`                              | Bars: 4, 8, 12, 16 (default 8); wraps to fit    |
| `Alt` + draw                     | Chromatic snapping (instead of the key's scale) |
| `Space`                          | Play / stop                                     |
| `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z` | Undo / redo                                     |
| `?`                              | Shortcut overlay                                |
| Right-click                      | Radial menu: pen, grid, bars, key, play         |

Drawing gestures: a **line** gives a melody. A **short vertical stroke** gives a chord in stacked 3rds. A **click** gives a single note of grid length. A **scribble** erases the notes under it.

### Radial menu (right-click)

Right-click anywhere (except in text fields) opens a radial menu at the cursor instead of the browser's context menu: **raw** / **streamline** pen, **grid ›**, **bars ›**, **key ›** (laid out round the circle of fifths) and **play / stop**. It pops open from the cursor in about 0.1 s; sub-rings swap in place without re-animating. Each slice shows its current value, the current setting has a bright arc on its rim, the hovered slice eases outward and its name shows in the centre, and a small arc on the inner ring points at the cursor. Motion is off with the system's reduced-motion setting. Pick by **flicking** (hold the right button, move onto a slice, release) or by **clicking** (right-click, then click a slice). A › slice opens its options in place; the centre goes back (or closes), and `Esc` or a click outside closes. Code: `src/ui/radial.ts`.

### Selection (`Shift` + drag)

Drag a rectangle with `Shift` held to select notes in the active part. Within one row the rectangle selects by time and pitch; dragged across rows it selects the whole time span between its corners. A note tied across a barline is selected as a whole. A menu appears above the selection, and each action has a key:

| Key                    | Action                                                                      |
| ---------------------- | --------------------------------------------------------------------------- |
| `↑` / `↓`              | Move by a scale step                                                        |
| `Shift+↑` / `Shift+↓`  | Move by an octave                                                           |
| `R`                    | Reverse (retrograde) within the selection's span                            |
| `I`                    | Invert around the first note                                                |
| `Enter`                | Streamline the span (replaces everything in it)                             |
| `D`                    | Duplicate right after the selection; the copy is selected, so repeat with D |
| `Delete` / `Backspace` | Delete (leaves rests)                                                       |
| `Esc`                  | Clear the selection (as does `Shift` + click)                               |

Operations live in `src/transforms/region.ts` (pure); the rectangle mapping in `src/stroke/select.ts`. Drawing a new stroke clears the selection. The rectangle may start outside the score (in the margins); a plain click on empty page space clears the selection.

## Architecture

The score model is the source of truth. Every view is derived from it.

```
src/score/       types, emptyScore, keys/scales, ops (normalize, replaceRange), diffEvents, History (snapshot undo)
src/stroke/      capture.ts (pointer -> points), convert.ts (pure stroke -> edit) + tests
src/render/      layout.ts (fixed beat grid shared with stroke mapping), durations.ts, vexflow.ts, overlay.ts (canvas)
src/audio/       player.ts (Tone.js PolySynth per part, Transport scheduling)
src/transforms/  ScoreTransform interface + transposeDiatonic (example selection transform)
src/ui/          top bar readouts + help overlay
src/main.ts      wiring
```

- **Layout first.** `computeLayout` gives every beat a fixed x position. The stroke mapping uses that layout. The renderer formats each measure with VexFlow, then moves each note's TickContext to the layout x. So a note always sits where you drew it.
- **Canonical events.** `normalize` keeps each part's events sorted and free of overlaps. It splits notes at barlines (and ties the pieces) and fills every gap with rests. Each edit is a `replaceRange(from, to, events)`.
- **Notation values are derived.** `splitDuration` breaks each event into standard, beat-aligned values, largest first (a quarter on a beat stays a quarter). Ties join the pieces. Beams are grouped by beat with `Beam.generateBeams`. `Accidental.applyAccidentals` adds accidentals against the key.
- **Undo** stores `structuredClone` snapshots of the whole score.
- **Rendering style.** VexFlow draws white on black: the context fill and stroke are white, and CSS overrides the elements that hard-code black. Each part is an SVG group. The inactive part is dimmed to `--ink-3`.

## Stroke → notes algorithm (`src/stroke/convert.ts`)

The input is the stroke points `{x, y, t}` in score coordinates, plus the layout, the active part, the key, the grid step and the chromatic flag.

1. **Gestures**, checked first:
   - A bounding box under 6 px is a **single note**.
   - Four or more x-reversals inside a small box is an **erase**.
   - A stroke narrower than one grid step and taller than 1.5 staff spaces is a **chord**: every other scale degree from the bottom pitch to the top pitch.
2. **Time.** Map x to beats through the layout. Then resample at the grid step, taking the mean y of the points in each step.
3. **Pitch.** Map y to a staff position (in half-spaces), then snap it to the key's scale. With Alt, the y is interpolated between letters and rounded to a semitone.
4. **Keypoints.** Peaks and troughs (zig-zag detection with hysteresis) and sharp corners (more than 60°) snap to the nearest grid step. There they override the mean. When two keypoints collide in one step, the more extreme one wins.
5. **Merge.** Consecutive steps with the same pitch become one longer note.
6. **Overwrite.** `replaceRange` replaces the active part only inside the stroke's time range. Notes that straddle the range edges are trimmed. `normalize` then splits notes at barlines (with ties) and fills the rests.

## Streamline pen (`S`, `src/transforms/streamline.ts`)

The drawing guides the _shape_ and how busy each bar is; streamline recomposes it into a tonal melody:

1. **Harmony:** one chord per bar. If the other part plays in that bar, the best-fitting triad (I, V, IV, vi, ii); otherwise a fixed progression in 4-bar phrases: each phrase starts on I and ends on V (a half cadence), and the score ends V–I. So I–IV–V–I over 4 bars, I–IV–vi–V | I–IV–V–I over 8.
2. **Rhythm:** each bar takes a pattern from a small vocabulary (half notes, quarters, dotted quarter + 8th, 8ths, and 16th figures on a 1/16 grid), picked by how much the drawing moves in that bar. Back-and-forth jitter of one step does not count. Patterns repeat to make motifs: the 2nd bar of a phrase echoes the 1st, and each phrase echoes the one before. The 3rd bar contrasts. A phrase's last bar (and the last bar of a stroke that closes a bar) ends on a 2-beat note. The grid limits the shortest value: 1/4 gives quarters and longer, 1/8 adds 8ths, 1/16 adds 16ths.
3. **Pitch:** all notes are chosen together by dynamic programming, each at most 3 scale steps from the drawing. The costs favour chord tones on strong beats (beats 1 and 3, notes of a beat or longer, the first and last note), mostly stepwise motion, non-chord tones approached and left by step, a step back after a leap, following the drawing's direction, and consonance (no 2nds/7ths/tritones on the beat, no parallel 5ths/octaves) with the other part. At the end of the score the last note is the tonic.
4. **Motif:** a bar that repeats an earlier bar's rhythm also takes that bar's melody, transposed, if it fits the drawing nearly as well. This gives sequences, such as the same figure a step higher.
5. **Merge:** repeated pitches join into longer notes, so flat stretches become half or whole notes.

Playback accents the bar: downbeats loudest, then mid-bar, other beats, and off-beats softest.

## Next steps

- Freeform lasso selection, and more region actions (rhythm: double/halve speed; harmony: reharmonise).
- Rule-based transforms (`src/transforms`): transpose, invert, retrograde, rhythm augmentation.
- A red/green diff preview built on `diffEvents(before, after)`, with partial accept.
- A/B playback of the original and the proposed version.
- LLM-backed actions: tone brush, smudge-as-variation, reharmonise, fill. Each one sends the selection as ABC notation, then parses and validates the result (in range, in key, measures filled) before it is shown as a diff.
