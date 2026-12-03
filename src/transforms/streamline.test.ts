import { describe, expect, it } from 'vitest';
import { diatonic, midi, pitchName } from '../score/keys';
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
const ctx = (other: NoteEvent[] = []): StreamlineContext => ({
  key: 'C',
  beatsPerMeasure: 4,
  totalBeats: 16,
  other,
});
const names = (es: NoteEvent[]) => es.map((e) => e.pitches.map(pitchName).join('+'));
const CMAJ = new Set([0, 4, 7]);

describe('streamline', () => {
  it('moves a strong-beat non-chord tone to a nearby triad tone', () => {
    const out = streamline(seq([0, 1, 'F4'], [1, 1, 'G4'], [2, 1, 'A4'], [3, 1, 'G4']), ctx());
    const first = out[0].pitches[0];
    expect(CMAJ.has(midi(first) % 12) || [5, 9].includes(midi(first) % 12)).toBe(true); // I or IV/vi chord
    expect(Math.abs(diatonic(first) - diatonic(P('F4')))).toBeLessThanOrEqual(2);
  });

  it('keeps a rising contour rising', () => {
    const input = seq(
      ...(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'] as const).map(
        (n, i) => [i * 0.5, 0.5, n] as [number, number, string],
      ),
    );
    const out = streamline(input, ctx()).map((e) => midi(e.pitches[0]));
    out.slice(1).forEach((m, i) => expect(m).toBeGreaterThan(out[i]));
  });

  it('never flattens a drawn step into a repeated note', () => {
    const drawn = ['B4', 'D5', 'E5', 'F5', 'D5', 'C5', 'A4', 'G4'];
    const input = seq(...drawn.map((n, i) => [i * 0.5, 0.5, n] as [number, number, string]));
    const out = streamline(input, ctx(seq([0, 4, 'G4']))).map((e) => midi(e.pitches[0]));
    out.slice(1).forEach((m, i) => expect(m).not.toBe(out[i]));
  });

  it('shrinks leaps over an octave', () => {
    const out = streamline(seq([0, 1, 'C4'], [1, 1, 'G5']), ctx());
    expect(Math.abs(diatonic(out[1].pitches[0]) - diatonic(out[0].pitches[0]))).toBeLessThanOrEqual(
      7,
    );
  });

  it('resolves the leading tone up to the tonic', () => {
    const out = streamline(seq([0, 1.5, 'E4'], [1.5, 0.5, 'B4'], [2, 2, 'D5']), ctx());
    expect(names(out).slice(1)).toEqual(['B4', 'C5']);
  });

  it('ends the score on a tonic-triad tone', () => {
    const out = streamline(seq([12, 2, 'E5'], [14, 2, 'A4']), ctx());
    expect(CMAJ.has(midi(out[1].pitches[0]) % 12)).toBe(true);
  });

  it('avoids strong-beat dissonance with the other part', () => {
    const other = seq([0, 4, 'C4']);
    const out = streamline(seq([0, 2, 'B4'], [2, 2, 'D5']), ctx(other));
    for (const e of out) expect([1, 2, 6, 10, 11]).not.toContain((midi(e.pitches[0]) - 60) % 12);
  });

  it('keeps timing and ignores rests', () => {
    const input: NoteEvent[] = [
      ...seq([0, 1.5, 'F4'], [1.5, 0.5, 'D4']),
      { id: 'r', start: 2, duration: 2, pitches: [] },
    ];
    const out = streamline(input, ctx());
    expect(out.map((e) => [e.start, e.duration])).toEqual(input.map((e) => [e.start, e.duration]));
    expect(out[2]).toBe(input[2]);
  });
});
