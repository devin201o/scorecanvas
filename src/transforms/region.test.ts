import { describe, expect, it } from 'vitest';
import { pitchName } from '../score/keys';
import { emptyScore } from '../score/model';
import { normalize } from '../score/ops';
import type { NoteEvent, Pitch } from '../score/types';
import { beatToX, computeLayout, staffPosToY } from '../render/layout';
import { marqueeToRange } from '../stroke/select';
import { type RegionContext, applyRegion, selectNotes } from './region';

const P = (name: string): Pitch => {
  const [, step, acc, oct] = name.match(/^([A-G])([#b]?)(\d)$/)!;
  return {
    step: step as Pitch['step'],
    alter: acc === '#' ? 1 : acc === 'b' ? -1 : 0,
    octave: +oct,
  };
};
/** A normalized part from [start, duration, name] triples. */
const part = (...ns: [number, number, string][]): NoteEvent[] =>
  normalize(
    ns.map(([start, duration, n], i) => ({ id: `n${i}`, start, duration, pitches: [P(n)] })),
    16,
    4,
  );
const ctx: RegionContext = { key: 'C', beatsPerMeasure: 4, totalBeats: 16, other: [], grid: 0.5 };
const notes = (es: NoteEvent[]) =>
  es.filter((e) => e.pitches.length).map((e) => [e.start, e.duration, pitchName(e.pitches[0])]);

// C D E F on beats 0..3, then G (half) on beats 4..5.
const base = part([0, 1, 'C4'], [1, 1, 'D4'], [2, 1, 'E4'], [3, 1, 'F4'], [4, 2, 'G4']);
const firstBar = selectNotes(base, 0, 4);

describe('selectNotes', () => {
  it('selects by start time and pitch', () => {
    expect([...firstBar]).toEqual(['n0', 'n1', 'n2', 'n3']);
    // D4..E4 only (diatonic 29..30).
    expect([...selectNotes(base, 0, 4, 29, 30)]).toEqual(['n1', 'n2']);
  });
});

describe('applyRegion', () => {
  it('moves the selection by a scale step and keeps it selected', () => {
    const r = applyRegion('up', base, firstBar, ctx);
    expect(
      notes(r.events)
        .slice(0, 4)
        .map((n) => n[2]),
    ).toEqual(['D4', 'E4', 'F4', 'G4']);
    expect(r.selected.size).toBe(4);
    expect(notes(r.events)[4]).toEqual([4, 2, 'G4']); // outside the selection: untouched
  });

  it('moves by an octave', () => {
    const r = applyRegion('octaveDown', base, firstBar, ctx);
    expect(notes(r.events)[0][2]).toBe('C3');
  });

  it('reverses in time within the selection span', () => {
    const r = applyRegion('reverse', base, firstBar, ctx);
    expect(
      notes(r.events)
        .slice(0, 4)
        .map((n) => n[2]),
    ).toEqual(['F4', 'E4', 'D4', 'C4']);
  });

  it('inverts around the lowest note of the first event', () => {
    const r = applyRegion('invert', base, firstBar, ctx);
    expect(
      notes(r.events)
        .slice(0, 4)
        .map((n) => n[2]),
    ).toEqual(['C4', 'B3', 'A3', 'G3']);
  });

  it('duplicates right after the selection and selects the copy', () => {
    const r = applyRegion('duplicate', base, firstBar, ctx);
    expect(notes(r.events).slice(4, 8)).toEqual([
      [4, 1, 'C4'],
      [5, 1, 'D4'],
      [6, 1, 'E4'],
      [7, 1, 'F4'],
    ]);
    const again = applyRegion('duplicate', r.events, r.selected, ctx);
    expect(notes(again.events)[8]).toEqual([8, 1, 'C4']);
  });

  it('deletes the selection, leaving rests', () => {
    const r = applyRegion('delete', base, firstBar, ctx);
    expect(notes(r.events)).toEqual([[4, 2, 'G4']]);
    expect(r.events.reduce((s, e) => s + e.duration, 0)).toBe(16);
    expect(r.selected.size).toBe(0);
  });

  it('moves a note tied across a barline as one', () => {
    const tied = part([3, 2, 'E4']); // E4 3..5, split at the barline into two tied pieces
    const sel = selectNotes(tied, 3, 4);
    const r = applyRegion('up', tied, sel, ctx);
    expect(notes(r.events)).toEqual([
      [3, 1, 'F4'],
      [4, 1, 'F4'],
    ]);
    expect(r.selected.size).toBe(2);
  });

  it('streamlines only the selected span', () => {
    const r = applyRegion('streamline', base, firstBar, ctx);
    const out = notes(r.events);
    // The recomposed bar stays inside beats 0..4; the G after it is untouched.
    const inside = out.slice(0, -1) as [number, number, string][];
    expect(inside.every(([s, d]) => s >= 0 && s + d <= 4 + 1e-6)).toBe(true);
    expect(out.at(-1)).toEqual([4, 2, 'G4']);
    expect(r.selected.size).toBeGreaterThan(0);
  });
});

describe('marqueeToRange', () => {
  const layout = computeLayout(emptyScore(), 800); // 2 bars per row
  const at = (beat: number, pos: number, row: number) => ({
    x: beatToX(layout, beat),
    y: staffPosToY(layout, 0, pos, row),
  });

  it('reads time and pitch inside one row', () => {
    const m = marqueeToRange(layout, 0, at(1, 4, 0), at(3, 0, 0));
    expect([m.from, m.to]).toEqual([1, 3]);
    expect([m.lo, m.hi]).toEqual([30, 34]); // E4..B4
  });

  it('clamps a rectangle started outside the score', () => {
    const m = marqueeToRange(layout, 0, { x: -50, y: -40 }, at(1.5, 0, 0));
    expect(m.from).toBe(0);
    expect(m.to).toBe(1.5);
    expect(m.hi).toBeGreaterThan(40); // far above the staff: every pitch up there is included
  });

  it('spans rows by time only', () => {
    const m = marqueeToRange(layout, 0, at(9, 2, 1), at(2, 2, 0));
    expect([m.from, m.to]).toEqual([2, 9]);
    expect([m.lo, m.hi]).toEqual([-Infinity, Infinity]);
  });
});
