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
| `Alt` + draw                     | Chromatic snapping (instead of the key's scale) |
| `Space`                          | Play / stop                                     |
| `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z` | Undo / redo                                     |
| `?`                              | Shortcut overlay                                |

Drawing gestures: a **line** gives a melody. A **short vertical stroke** gives a chord in stacked 3rds. A **click** gives a single note of grid length. A **scribble** erases the notes under it.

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

The drawing only guides the _shape_; streamline recomposes it into a simple tonal melody:

1. **Harmony:** one chord per bar. If the other part plays in that bar, the best-fitting triad (I, V, IV, vi, ii); otherwise a fixed progression (I … IV/vi … V I, so I–IV–V–I over 4 bars).
2. **Beat skeleton:** on each beat, the chord tone nearest the drawn pitch (at most 3 scale steps away), preferring small steps and avoiding 2nds/7ths/tritones and parallel 5ths/octaves against the other part.
3. **Off-beats:** an 8th is added only where the drawing moves within the beat: a passing tone between chord tones a 3rd apart, a neighbour tone for a clear bump (≥ 2 steps, so hand jitter is ignored), or an arpeggiated chord tone across a leap. Quarter grid: no off-beats.
4. **Ending:** a stroke that closes a bar ends on a note held for 2 beats; at the end of the score that note is the tonic.
5. **Merge:** repeated pitches join into longer notes, so flat stretches become half or whole notes.

## Next steps

- Lasso selection, with a radial menu of actions on the selection.
- Rule-based transforms (`src/transforms`): transpose, invert, retrograde, rhythm augmentation.
- A red/green diff preview built on `diffEvents(before, after)`, with partial accept.
- A/B playback of the original and the proposed version.
- LLM-backed actions: tone brush, smudge-as-variation, reharmonise, fill. Each one sends the selection as ABC notation, then parses and validates the result (in range, in key, measures filled) before it is shown as a diff.
