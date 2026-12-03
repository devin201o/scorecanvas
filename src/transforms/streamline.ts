/**
 * Streamline: nudge a drawn melody so it sounds intentional while keeping its contour.
 * Pure and rule-based. Changes pitches only; starts and durations stay.
 */
import { STEPS, diatonic, fromDiatonic, midi } from '../score/keys';
import type { NoteEvent, Pitch } from '../score/types';

export type StreamlineContext = {
  key: string;
  beatsPerMeasure: number;
  totalBeats: number;
  /** The other part's events, to harmonise against. */
  other: NoteEvent[];
};

const EPS = 1e-6;
const MAX_MOVE = 2; // diatonic steps a note may move from what was drawn (see `near`)
const CHORD_DEGREES = [0, 4, 3, 5, 1]; // I, V, IV, vi, ii (tie-break order)
const DISSONANT = new Set([1, 2, 6, 10, 11]); // m2, M2, tritone, m7, M7 (pitch-class intervals)

const sign = Math.sign;
const isInt = (v: number) => Math.abs(v - Math.round(v)) < EPS;
const mod = (a: number, n: number) => ((a % n) + n) % n;

export function streamline(events: NoteEvent[], ctx: StreamlineContext): NoteEvent[] {
  const { key, beatsPerMeasure: bpm, totalBeats } = ctx;
  const half = bpm / 2;
  const tonic = STEPS.indexOf(key[0] as Pitch['step']);
  const notes = events.filter((e) => e.pitches.length === 1);
  if (!notes.length) return events;

  const pcOf = (d: number) => mod(midi(fromDiatonic(d, key)), 12);
  const degree = (d: number) => mod(d - tonic, 7);
  const chordPcs = (deg: number) => new Set([0, 2, 4].map((k) => pcOf(tonic + deg + k)));
  const soundingAt = (beat: number) =>
    ctx.other.find(
      (e) => e.pitches.length && e.start <= beat + EPS && e.start + e.duration > beat + EPS,
    );

  // 1) One chord per half-measure: the triad covering the most sounding duration.
  const chordAt = new Map<number, number>();
  const chordOf = (beat: number) => {
    const span = Math.floor(beat / half + EPS);
    if (chordAt.has(span)) return chordAt.get(span)!;
    const [s0, s1] = [span * half, span * half + half];
    let best = 0;
    if (s1 < totalBeats - EPS) {
      let bestScore = 0;
      for (const deg of CHORD_DEGREES) {
        const pcs = chordPcs(deg);
        let score = 0;
        for (const e of [...notes, ...ctx.other]) {
          const overlap = Math.min(e.start + e.duration, s1) - Math.max(e.start, s0);
          if (overlap > EPS)
            for (const p of e.pitches) if (pcs.has(mod(midi(p), 12))) score += overlap;
        }
        if (score > bestScore + EPS) [best, bestScore] = [deg, score];
      }
    } // the last half-measure of the score is always I
    chordAt.set(span, best);
    return best;
  };

  const orig = notes.map((n) => diatonic(n.pitches[0]));
  const out = [...orig];
  const midiAt = (i: number) =>
    out[i] === orig[i] ? midi(notes[i].pitches[0]) : midi(fromDiatonic(out[i], key));
  const strong = (n: NoteEvent) =>
    isInt(n.start / half) || (isInt(n.start) && n.duration >= 1 - EPS);
  /** Direction to both neighbours (as they currently stand) matches the drawing. */
  const keepsContour = (i: number, d: number) =>
    (i === 0 || sign(d - out[i - 1]) === sign(orig[i] - orig[i - 1])) &&
    (i === notes.length - 1 || sign(out[i + 1] - d) === sign(orig[i + 1] - orig[i]));
  const isChordTone = (i: number, d: number) => chordPcs(chordOf(notes[i].start)).has(pcOf(d));
  /** Candidates within MAX_MOVE of the note's current pitch, nearest first. */
  const near = (i: number) => [0, -1, 1, -2, 2].map((o) => out[i] + o);

  /** Pick the first candidate that keeps the contour and passes `ok`; else leave the note. */
  const choose = (i: number, cands: number[], ok: (d: number) => boolean) => {
    const d = cands.find((c) => keepsContour(i, c) && ok(c));
    if (d !== undefined) out[i] = d;
  };

  const dissonantWithOther = (i: number, d: number) => {
    const o = soundingAt(notes[i].start);
    return (
      !!o && o.pitches.some((p) => DISSONANT.has(mod(midi(fromDiatonic(d, key)) - midi(p), 12)))
    );
  };

  let prevStrong = -1;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const isStrong = strong(n);

    // 2) Strong beats land on chord tones (and, if possible, consonant with the other part).
    if (isStrong) {
      choose(i, near(i), (d) => isChordTone(i, d) && !dissonantWithOther(i, d));
      if (!isChordTone(i, out[i])) choose(i, near(i), (d) => isChordTone(i, d));
    }

    if (i > 0) {
      // 3) Leaps over an octave shrink by an octave.
      while (Math.abs(out[i] - out[i - 1]) > 7) out[i] -= 7 * sign(out[i] - out[i - 1]);
      // 4) No melodic tritones.
      const tritone = (d: number) => mod(midi(fromDiatonic(d, key)) - midiAt(i - 1), 12) === 6;
      if (tritone(out[i]))
        choose(i, [out[i] - 1, out[i] + 1], (d) => !tritone(d) && (!isStrong || isChordTone(i, d)));
      // 5) After a leap bigger than a 5th, a weak note steps back (only if the drawing turned too).
      if (i > 1 && !isStrong) {
        const leap = out[i - 1] - out[i - 2];
        if (Math.abs(leap) > 4 && sign(orig[i] - orig[i - 1]) !== sign(leap))
          choose(i, [out[i - 1] - sign(leap)], () => true);
      }
    }

    // 6) Against the other part: fix remaining strong-beat dissonance and parallel 5ths/8ves.
    if (isStrong) {
      if (dissonantWithOther(i, out[i]))
        choose(i, [out[i] - 1, out[i] + 1], (d) => !dissonantWithOther(i, d));
      if (prevStrong >= 0) {
        const [o0, o1] = [soundingAt(notes[prevStrong].start), soundingAt(n.start)];
        if (o0 && o1 && midi(o0.pitches[0]) !== midi(o1.pitches[0])) {
          const ivl = (m: number, o: NoteEvent) => mod(m - midi(o.pitches[0]), 12);
          const perfect = (v: number) => v === 0 || v === 7;
          const prevIvl = ivl(midiAt(prevStrong), o0);
          const parallel = (d: number) =>
            perfect(prevIvl) && ivl(midi(fromDiatonic(d, key)), o1) === prevIvl;
          if (parallel(out[i]))
            choose(i, [out[i] - 1, out[i] + 1], (d) => !parallel(d) && !dissonantWithOther(i, d));
        }
      }
      prevStrong = i;
    }
  }

  // 7) Ending on a stable note: last note ends the score or a half-measure.
  const li = notes.length - 1;
  const end = notes[li].start + notes[li].duration;
  if (end >= totalBeats - EPS || isInt(end / half)) {
    const chord = chordOf(notes[li].start);
    const root = (d: number) => chord === 0 && degree(d) === 0;
    choose(
      li,
      [...near(li)].sort((a, b) => +root(b) - +root(a)),
      (d) => isChordTone(li, d),
    );
  }

  // 8) Last word: the leading tone resolves up to the tonic when the next strong note is close.
  for (let i = 0; i < notes.length - 1; i++) {
    if (degree(out[i]) !== 6 || !strong(notes[i + 1])) continue;
    const target = out[i] + 1;
    if (Math.abs(target - orig[i + 1]) <= MAX_MOVE && sign(orig[i + 1] - orig[i]) >= 0)
      out[i + 1] = target;
  }

  const changed = new Map(
    notes.map((n, i) => [n.id, out[i] === orig[i] ? n.pitches : [fromDiatonic(out[i], key)]]),
  );
  return events.map((e) => (changed.has(e.id) ? { ...e, pitches: changed.get(e.id)! } : e));
}
