/**
 * Streamline: recompose a drawn line into a simple tonal melody that follows its shape.
 * The drawing only guides the contour; harmony, rhythm and non-chord tones are rule-based.
 * Pure: no DOM, no audio.
 */
import { STEPS, diatonic, fromDiatonic, midi } from '../score/keys';
import { id } from '../score/model';
import type { NoteEvent, Pitch } from '../score/types';

export type StreamlineContext = {
  key: string;
  beatsPerMeasure: number;
  totalBeats: number;
  /** The other part's events, to harmonise against. */
  other: NoteEvent[];
  /** Allow off-beat 8ths (false when the grid is a quarter). */
  subdivide: boolean;
};

const EPS = 1e-6;
const CHORD_DEGREES = [0, 4, 3, 5, 1]; // I, V, IV, vi, ii (tie-break order)
const DISSONANT = new Set([1, 2, 6, 10, 11]); // 2nds, tritone, 7ths (pitch-class intervals)
const OFFSETS = [0, -1, 1, -2, 2, -3, 3]; // a beat note sits at most 3 scale steps from the drawing

const mod = (a: number, n: number) => ((a % n) + n) % n;
const isInt = (v: number) => Math.abs(v - Math.round(v)) < EPS;

export function streamline(events: NoteEvent[], ctx: StreamlineContext): NoteEvent[] {
  const notes = events.filter((e) => e.pitches.length);
  if (!notes.length) return events;
  const { key, beatsPerMeasure: bpm, totalBeats } = ctx;
  const from = Math.min(...events.map((e) => e.start));
  const to = Math.max(...events.map((e) => e.start + e.duration));
  const lastBar = Math.round(totalBeats / bpm) - 1;
  const tonic = STEPS.indexOf(key[0] as Pitch['step']);

  const midiOf = (d: number) => midi(fromDiatonic(d, key));
  const degree = (d: number) => mod(d - tonic, 7);
  const chordPcs = (deg: number) => new Set([0, 2, 4].map((k) => mod(midiOf(tonic + deg + k), 12)));

  /** 1) The drawn (diatonic) pitch at a beat. */
  const target = (beat: number) => {
    const b = Math.min(Math.max(beat, from), to - EPS);
    const e =
      notes.find((n) => n.start <= b + EPS && n.start + n.duration > b + EPS) ??
      notes.reduce((a, n) => (Math.abs(n.start - b) < Math.abs(a.start - b) ? n : a));
    return diatonic(e.pitches[0]);
  };
  const otherAt = (beat: number) => {
    const e = ctx.other.find(
      (o) => o.pitches.length && o.start <= beat + EPS && o.start + o.duration > beat + EPS,
    );
    return e ? midi(e.pitches[0]) : null;
  };

  // 2) One chord per bar: fitted to the other part if it plays there, else I … IV/vi … V I.
  const chordCache = new Map<number, number>();
  const chordOfBar = (m: number) => {
    if (chordCache.has(m)) return chordCache.get(m)!;
    const [s0, s1] = [m * bpm, (m + 1) * bpm];
    const playing = ctx.other.filter(
      (o) => o.pitches.length && o.start < s1 - EPS && o.start + o.duration > s0 + EPS,
    );
    let chord: number;
    if (playing.length) {
      let best = -1;
      chord = 0;
      for (const deg of CHORD_DEGREES) {
        const pcs = chordPcs(deg);
        let score = 0;
        for (const o of playing) {
          const overlap = Math.min(o.start + o.duration, s1) - Math.max(o.start, s0);
          for (const p of o.pitches) if (pcs.has(mod(midi(p), 12))) score += overlap;
        }
        if (score > best + EPS) [best, chord] = [score, deg];
      }
    } else if (m === lastBar || m === 0) chord = 0;
    else if (m === lastBar - 1) chord = 4;
    else chord = m % 2 ? 3 : 5;
    chordCache.set(m, chord);
    return chord;
  };
  const chordAt = (beat: number) => chordPcs(chordOfBar(Math.floor(beat / bpm + EPS)));

  // 3) Beat skeleton: nearest chord tone to the drawing, preferring small steps and consonance.
  const beats: number[] = [];
  for (let b = Math.floor(from + EPS); b < to - EPS; b++) beats.push(b);
  const sk: number[] = [];
  beats.forEach((b, k) => {
    const at = Math.max(b, from);
    const t = target(b);
    const pcs = chordAt(at);
    const prev = sk[k - 1];
    const o = otherAt(at);
    const oPrev = k > 0 ? otherAt(Math.max(beats[k - 1], from)) : null;
    let best = t;
    let bestCost = Infinity;
    for (const off of OFFSETS) {
      const d = t + off;
      if (!pcs.has(mod(midiOf(d), 12))) continue;
      let cost = Math.abs(off);
      if (prev !== undefined) cost += 0.5 * Math.max(0, Math.abs(d - prev) - 2);
      if (o !== null && DISSONANT.has(mod(midiOf(d) - o, 12))) cost += 3;
      if (o !== null && oPrev !== null && prev !== undefined && o !== oPrev && d !== prev) {
        const [i0, i1] = [mod(midiOf(prev) - oPrev, 12), mod(midiOf(d) - o, 12)];
        if (i0 === i1 && (i1 === 0 || i1 === 7)) cost += 2; // parallel 5ths/octaves
      }
      if (cost < bestCost) [best, bestCost] = [d, cost];
    }
    sk.push(best);
  });

  // 5) Ending: a phrase that closes a bar ends on a long note; at the end of the score, the tonic.
  const range = to - from;
  let finalFrom = Infinity;
  if (range >= 2 - EPS && (to >= totalBeats - EPS || isInt(to / bpm))) {
    finalFrom = to - Math.min(2, range);
    const k0 = beats.findIndex((b) => b >= finalFrom - EPS);
    const t = target(beats[beats.length - 1]);
    const end =
      to >= totalBeats - EPS ? OFFSETS.map((o) => t + o).find((d) => degree(d) === 0)! : sk[k0];
    for (let k = k0; k < beats.length; k++) sk[k] = end;
  }

  // 4) Rhythm: a beat note, plus an off-beat 8th only where the drawing moves within the beat.
  type N = { start: number; dur: number; d: number };
  const out: N[] = [];
  beats.forEach((b, k) => {
    const start = Math.max(b, from);
    const end = Math.min(b + 1, to);
    const [s, n] = [sk[k], sk[k + 1]];
    let od: number | null = null;
    const moves = target(b + 0.5) !== target(b);
    if (
      ctx.subdivide &&
      end - start >= 1 - EPS &&
      start < finalFrom - EPS &&
      moves &&
      n !== undefined
    ) {
      const diff = n - s;
      if (Math.abs(diff) === 2)
        od = s + Math.sign(diff); // passing tone
      else if (diff === 0 && Math.abs(target(b + 0.5) - target(b)) >= 2)
        od = s + Math.sign(target(b + 0.5) - target(b)); // neighbour tone, only for a clear bump (not jitter)
      else if (Math.abs(diff) >= 3) {
        // arpeggiate: a chord tone between the two, nearest the middle
        const pcs = chordAt(start);
        const mid = (s + n) / 2;
        for (let d = Math.min(s, n) + 1; d < Math.max(s, n); d++)
          if (
            pcs.has(mod(midiOf(d), 12)) &&
            (od === null || Math.abs(d - mid) < Math.abs(od - mid))
          )
            od = d;
      }
    }
    if (od !== null)
      out.push({ start, dur: 0.5, d: s }, { start: start + 0.5, dur: end - start - 0.5, d: od });
    else out.push({ start, dur: end - start, d: s });
  });

  // 6) Merge repeated pitches into longer notes.
  const merged: N[] = [];
  for (const n of out) {
    const last = merged[merged.length - 1];
    if (last && last.d === n.d) last.dur += n.dur;
    else merged.push({ ...n });
  }
  return merged.map((n) => ({
    id: id(),
    start: n.start,
    duration: n.dur,
    pitches: [fromDiatonic(n.d, key)],
  }));
}
