import { describe, expect, it } from 'vitest';
import { emptyScore } from '../score/model';
import { normalize, replaceRange } from '../score/ops';
import { pitchName } from '../score/keys';
import type { NoteEvent } from '../score/types';
import { beatToRow, beatToX, computeLayout, staffPosToY, xToBeat } from '../render/layout';
import { type ConvertContext, type StrokePoint, strokeToEdit } from './convert';

const score = emptyScore();
const layout = computeLayout(score);
const ctx: ConvertContext = { layout, part: 0, key: 'C', grid: 0.5, chromatic: false };
const total = layout.totalBeats;

/** Staff position (0 = E4 bottom line) -> y; beat -> x. */
const X = (beat: number) => beatToX(layout, beat);
const Y = (pos: number) => staffPosToY(layout, 0, pos);

/** Densely sample a polyline given as [beat, staffPos] vertices. */
function stroke(...verts: [number, number][]): StrokePoint[] {
  const pts: StrokePoint[] = [];
  for (let i = 0; i < verts.length - 1; i++) {
    const [b0, p0] = verts[i];
    const [b1, p1] = verts[i + 1];
    for (let s = 0; s < 20; s++) {
      const f = s / 20;
      pts.push({ x: X(b0 + (b1 - b0) * f), y: Y(p0 + (p1 - p0) * f), t: pts.length * 8 });
    }
  }
  const [b, p] = verts[verts.length - 1];
  pts.push({ x: X(b), y: Y(p), t: pts.length * 8 });
  return pts;
}

const names = (es: NoteEvent[]) =>
  es.filter((e) => e.pitches.length).map((e) => e.pitches.map(pitchName).join('+'));

describe('strokeToEdit', () => {
  it('flat line -> one long note', () => {
    const edit = strokeToEdit(stroke([0, 2], [1.99, 2]), ctx)!;
    expect(edit.kind).toBe('notes');
    expect(edit.events).toHaveLength(1);
    expect(edit.events[0]).toMatchObject({ start: 0, duration: 2 });
    expect(names(edit.events)).toEqual(['G4']);
  });

  it('rising diagonal -> scale run in key', () => {
    // One staff step per 8th: C4 (pos -2) up to C5 (pos 5); each 8th centred on a staff step.
    const edit = strokeToEdit(stroke([0, -2.5], [4, 5.5]), ctx)!;
    expect(names(edit.events)).toEqual(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']);
    expect(edit.events.every((e) => e.duration === 0.5)).toBe(true);
  });

  it('respects the key signature', () => {
    const edit = strokeToEdit(stroke([0, 1], [0.99, 1]), { ...ctx, key: 'D' })!;
    expect(names(edit.events)).toEqual(['F#4']);
  });

  it('chromatic (Alt) snaps between letters', () => {
    const edit = strokeToEdit(stroke([0, -1.5], [0.99, -1.5]), { ...ctx, chromatic: true })!;
    expect(names(edit.events)).toEqual(['C#4']);
  });

  it('zig-zag keeps its peaks and troughs', () => {
    // Narrow peaks: up and back within one beat, so step averaging alone would flatten them.
    const edit = strokeToEdit(stroke([0, 0], [0.6, 6], [1.2, 0], [1.8, 6], [2.4, 0]), ctx)!;
    const ns = names(edit.events);
    expect(ns.filter((n) => n === 'D5')).toHaveLength(2);
    expect(ns).toContain('E4');
  });

  it('vertical stroke -> chord in stacked 3rds', () => {
    const edit = strokeToEdit(stroke([1, 0], [1.05, 4]), ctx)!;
    expect(edit.kind).toBe('chord');
    expect(names(edit.events)).toEqual(['E4+G4+B4']);
    expect(edit.events[0]).toMatchObject({ start: 1, duration: 0.5 });
  });

  it('click -> single note of grid length', () => {
    const edit = strokeToEdit([{ x: X(2.1), y: Y(3), t: 0 }], ctx)!;
    expect(edit.kind).toBe('single');
    expect(edit.events[0]).toMatchObject({ start: 2, duration: 0.5 });
    expect(names(edit.events)).toEqual(['A4']);
  });

  it('scribble -> erase', () => {
    const edit = strokeToEdit(
      stroke([1, 2], [1.8, 3], [1, 2], [1.8, 3], [1, 2], [1.8, 3], [1, 2]),
      ctx,
    )!;
    expect(edit.kind).toBe('erase');
    expect(edit.from).toBe(1);
    expect(edit.to).toBe(2);
  });
});

describe('overwrite', () => {
  it('replaces only the stroke time range', () => {
    const run = strokeToEdit(stroke([0, -2.5], [4, 5.5]), ctx)!;
    const before = replaceRange([], run.from, run.to, run.events, total, 4);
    const mid = strokeToEdit(stroke([1, 8], [1.99, 8]), ctx)!; // flat F5 over beats 1-2
    const after = replaceRange(before, mid.from, mid.to, mid.events, total, 4);
    expect(names(after)).toEqual(['C4', 'D4', 'F5', 'G4', 'A4', 'B4', 'C5']);
    // Untouched events keep their identity.
    expect(after[0].id).toBe(before[0].id);
    expect(after.find((e) => e.start === 3.5)!.id).toBe(before.find((e) => e.start === 3.5)!.id);
    // Rests fill the rest of the score.
    expect(after.reduce((s, e) => s + e.duration, 0)).toBe(total);
  });

  it('erase leaves rests', () => {
    const run = strokeToEdit(stroke([0, 2], [1.99, 2]), ctx)!;
    const before = replaceRange([], run.from, run.to, run.events, total, 4);
    const after = replaceRange(before, 0.5, 1, [], total, 4);
    expect(after.slice(0, 3).map((e) => [e.start, e.duration, e.pitches.length])).toEqual([
      [0, 0.5, 1],
      [0.5, 0.5, 0],
      [1, 1, 1],
    ]);
  });
});

describe('normalize', () => {
  it('splits notes at barlines with a tie', () => {
    const out = normalize(
      [{ id: 'a', start: 3, duration: 2, pitches: [{ step: 'C', alter: 0, octave: 5 }] }],
      total,
      4,
    );
    const notes = out.filter((e) => e.pitches.length);
    expect(notes.map((e) => [e.start, e.duration, e.tieToNext])).toEqual([
      [3, 1, true],
      [4, 1, false],
    ]);
  });
});

describe('wrapped layout', () => {
  // 800px fits 2 bars of 4/4 per row, so 8 bars make 4 rows.
  const wrapped = computeLayout(score, 800);
  const wctx: ConvertContext = { ...ctx, layout: wrapped };
  const row = (beat: number) => beatToRow(wrapped, beat);

  it('wraps bars onto rows that fit the width', () => {
    expect(wrapped.rows).toHaveLength(4);
    expect(wrapped.width).toBeLessThanOrEqual(800);
    expect([0, 4, 8, 12, 31].map(row)).toEqual([0, 0, 1, 1, 3]);
  });

  it('maps x back to beats within each row', () => {
    for (const b of [0, 2.5, 8, 9.5, 13, 30])
      expect(xToBeat(wrapped, beatToX(wrapped, b), row(b))).toBeCloseTo(b);
  });

  it('reads a stroke against the row it is drawn in', () => {
    // A rising line over bar 3 (beats 8..12), which starts the second row.
    const pts: StrokePoint[] = [];
    for (let i = 0; i <= 40; i++) {
      const b = 8 + (i / 40) * 3.99;
      pts.push({ x: beatToX(wrapped, b), y: staffPosToY(wrapped, 0, (i / 40) * 3, 1), t: i * 8 });
    }
    const edit = strokeToEdit(pts, wctx)!;
    expect(edit.kind).toBe('notes');
    expect(edit.from).toBe(8);
    expect(edit.to).toBe(12);
    expect(names(edit.events)[0]).toBe('E4');
    expect(names(edit.events).at(-1)).toBe('A4');
  });
});
