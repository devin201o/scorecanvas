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
  it('puts a chord tone of the bar on strong beats and long notes', () => {
    const out = streamline(zigzag, ctx());
    for (const e of out.filter(
      (e) => e.start % 2 === 0 || (Number.isInteger(e.start) && e.duration >= 1),
    ))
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

describe('streamline over 8 bars', () => {
  it('ends the first 4-bar phrase on V and restarts on I', () => {
    const line = drawn(12, [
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
    const out = streamline(line, ctx({ totalBeats: 32 }));
    for (const e of out.filter((e) => Number.isInteger(e.start))) {
      const chord = e.start < 16 ? [7, 11, 2] : [0, 4, 7];
      expect(chord).toContain(pc(e));
    }
  });
});

describe('streamline on a 16th grid', () => {
  // A fast line: one scale step per 16th, rising over two bars.
  const names = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5'];
  const fast = seq(
    ...Array.from(
      { length: 32 },
      (_, i) => [i * 0.25, 0.25, names[Math.min(i, 31 - i, 11)]] as [number, number, string],
    ),
  );

  it('writes no 16ths unless the grid allows them', () => {
    const out = streamline(fast, ctx({ totalBeats: 32 }));
    expect(out.some((e) => e.duration < 0.5)).toBe(false);
  });

  it('writes 16th figures where the drawing moves fast', () => {
    const out = streamline(fast, ctx({ totalBeats: 32, sixteenths: true }));
    expect(out.some((e) => Math.abs(e.duration - 0.25) < 1e-6)).toBe(true);
    // Every note starts on the 16th grid and the figures move by step.
    for (const e of out) expect(Number.isInteger(e.start * 4)).toBe(true);
    for (let i = 1; i < out.length; i++)
      if (out[i].duration <= 0.25 && out[i - 1].duration <= 0.25)
        expect(
          Math.abs(diatonic(out[i].pitches[0]) - diatonic(out[i - 1].pitches[0])),
        ).toBeLessThanOrEqual(1);
  });
});

describe('streamline phrasing', () => {
  // A rising-then-falling line over 8 bars, one point per 8th (staff steps above E4).
  const STEPS_C = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const name = (d: number) => `${STEPS_C[(d + 2) % 7]}${4 + Math.floor((d + 2) / 7)}`;
  const arch = seq(
    ...Array.from({ length: 64 }, (_, i) => {
      const b = i / 2;
      return [b, 0.5, name(Math.round(b < 16 ? b / 2 : 16 - b / 2))] as [number, number, string];
    }),
  );
  const out = streamline(arch, ctx({ totalBeats: 32 }));
  const rhythmOf = (bar: number) =>
    out
      .filter((e) => e.start >= bar * 4 && e.start < bar * 4 + 4)
      .map((e) => [e.start - bar * 4, e.duration]);

  it('repeats a bar rhythm as a motif', () => {
    expect(rhythmOf(1)).toEqual(rhythmOf(0));
  });

  it('ends each 4-bar phrase on a long note', () => {
    for (const end of [16, 32]) {
      const last = out.filter((e) => e.start < end).at(-1)!;
      expect(last.start + last.duration).toBe(end);
      expect(last.duration).toBeGreaterThanOrEqual(2);
    }
  });

  it('ends on the tonic', () => {
    expect(pc(out.at(-1)!)).toBe(0);
  });
});
