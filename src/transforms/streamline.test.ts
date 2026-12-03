import { describe, expect, it } from 'vitest';
import { diatonic, midi } from '../score/keys';
import type { NoteEvent, Pitch } from '../score/types';
import { streamline, type StreamlineContext } from './streamline';

const P = (name: string): Pitch => {
  const [, step, acc, oct] = name.match(/^([A-G])([#b]?)(\d)$/)!;
  return {
    step: step as Pitch['step'],
    alter: acc === '#' ? 1 : acc === 'b' ? -1 : 0,
    octave: +oct,
  };
};
/** Notes from [start, duration, name] triples. */
const seq = (...ns: [number, number, string][]): NoteEvent[] =>
  ns.map(([start, duration, n], i) => ({ id: `n${i}`, start, duration, pitches: [P(n)] }));
/** A drawn line: one 8th per name, starting at `start`. */
const drawn = (start: number, names: string[]) =>
  seq(...names.map((n, i) => [start + i * 0.5, 0.5, n] as [number, number, string]));
const ctx = (over: Partial<StreamlineContext> = {}): StreamlineContext => ({
  key: 'C',
  beatsPerMeasure: 4,
  totalBeats: 16,
  other: [],
  subdivide: true,
  ...over,
});

// Fixed progression in C over 4 bars: I IV V I.
const CHORDS = [
  [0, 4, 7],
  [5, 9, 0],
  [7, 11, 2],
  [0, 4, 7],
];
const pc = (e: NoteEvent) => midi(e.pitches[0]) % 12;
const zigzag = drawn(0, [
  'E4',
  'G4',
  'B4',
  'D5',
  'C5',
  'A4',
  'F4',
  'A4',
  'C5',
  'E5',
  'D5',
  'B4',
  'G4',
  'A4',
  'B4',
  'C5',
]);

describe('streamline', () => {
  it('puts a chord tone of the bar on every beat', () => {
    const out = streamline(zigzag, ctx());
    for (const e of out.filter((e) => Number.isInteger(e.start)))
      expect(CHORDS[Math.floor(e.start / 4)]).toContain(pc(e));
  });

  it('connects off-beat notes by step or with a chord tone', () => {
    const out = streamline(zigzag, ctx());
    out.forEach((e, i) => {
      if (Number.isInteger(e.start) || i === 0 || i === out.length - 1) return;
      const d = diatonic(e.pitches[0]);
      const stepwise =
        Math.abs(d - diatonic(out[i - 1].pitches[0])) === 1 &&
        Math.abs(d - diatonic(out[i + 1].pitches[0])) === 1;
      const chordTone = CHORDS[Math.floor(e.start / 4)].includes(pc(e));
      expect(stepwise || chordTone).toBe(true);
    });
  });

  it('turns a flat line into one long note', () => {
    const out = streamline(seq([0, 4, 'G4']), ctx());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ start: 0, duration: 4 });
    expect(pc(out[0])).toBe(7);
  });

  it('keeps a rising line rising beat to beat', () => {
    const out = streamline(drawn(0, ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']), ctx());
    const m = out.map((e) => midi(e.pitches[0]));
    m.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(m[i]));
  });

  it('ends the score long, on the tonic', () => {
    const out = streamline(
      drawn(8, [
        'G4',
        'A4',
        'B4',
        'D5',
        'C5',
        'B4',
        'A4',
        'G4',
        'A4',
        'B4',
        'G4',
        'E4',
        'D4',
        'E4',
        'F4',
        'D4',
      ]),
      ctx(),
    );
    const last = out[out.length - 1];
    expect(pc(last)).toBe(0);
    expect(last.duration).toBeGreaterThanOrEqual(2);
  });

  it('stays consonant on the beat against the other part', () => {
    const other = seq([0, 4, 'C4'], [4, 4, 'C4']);
    const out = streamline(zigzag, ctx({ other }));
    for (const e of out.filter((e) => Number.isInteger(e.start)))
      expect([1, 2, 6, 10, 11]).not.toContain((midi(e.pitches[0]) - 60) % 12);
  });

  it('fills exactly the drawn range', () => {
    const input = drawn(1.5, ['E4', 'F4', 'G4', 'A4', 'G4']);
    const out = streamline(input, ctx());
    expect(out[0].start).toBe(1.5);
    expect(out.reduce((s, e) => s + e.duration, 0)).toBe(2.5);
    out.slice(1).forEach((e, i) => expect(e.start).toBe(out[i].start + out[i].duration));
  });

  it('ignores small jitter instead of trilling', () => {
    const out = streamline(drawn(0, ['G4', 'A4', 'G4', 'A4', 'G4', 'A4', 'G4', 'A4']), ctx());
    expect(out.filter((e) => !Number.isInteger(e.start))).toHaveLength(0);
  });

  it('uses no off-beats on a quarter grid', () => {
    const out = streamline(zigzag, ctx({ subdivide: false }));
    expect(out.every((e) => Number.isInteger(e.start))).toBe(true);
  });
});
