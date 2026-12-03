/**
 * Streamline: recompose a drawn line into a tonal melody that follows its shape.
 * The drawing guides the contour and how busy each bar is; the rest is rule-based:
 *
 * 1. Harmony: one chord per bar, fitted to the other part or a fixed phrase progression.
 * 2. Rhythm: each bar takes a pattern from a small vocabulary, picked by how much the drawing
 *    moves there. Patterns repeat to make motifs (bar 2 echoes bar 1, a phrase echoes the one
 *    before), and phrase ends get a long note.
 * 3. Pitch: all notes are chosen together (dynamic programming) to stay near the drawing with
 *    chord tones on strong beats, mostly stepwise motion, non-chord tones approached and left by
 *    step, leaps recovered by a step back, and consonance with the other part.
 * 4. Motif: a bar that repeats an earlier bar's rhythm also repeats its melody, transposed,
 *    when that still fits the drawing nearly as well.
 *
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
  /** Allow 16th notes where the drawing moves fast (grid is a 16th). */
  sixteenths?: boolean;
};

const EPS = 1e-6;
const INF = Number.POSITIVE_INFINITY;
const CHORD_DEGREES = [0, 4, 3, 5, 1]; // I, V, IV, vi, ii (tie-break order)
const DISSONANT = new Set([1, 2, 6, 10, 11]); // 2nds, tritone, 7ths (pitch-class intervals)
const OFFSETS = [0, -1, 1, -2, 2, -3, 3]; // a note sits at most 3 scale steps from the drawing
/** Cost of a melodic interval by size in scale steps: steps are best, a repeat or a big leap worst. */
const INTERVAL_COST = [1, 0, 0.3, 0.8, 1.2, 2, 2.5, 3, 6];
const MOTIF_SLACK = 3; // how much worse a repeated motif may fit than the best free melody

const mod = (a: number, n: number) => ((a % n) + n) % n;
const isInt = (v: number) => Math.abs(v - Math.round(v)) < EPS;

/** Rhythm cells, as [offset, duration] in beats from a beat. */
const CELLS: Record<string, [number, number][]> = {
  DH: [[0, 3]],
  H: [[0, 2]],
  DQE: [
    [0, 1.5],
    [1.5, 0.5],
  ],
  Q: [[0, 1]],
  E: [
    [0, 0.5],
    [0.5, 0.5],
  ],
  ES: [
    [0, 0.5],
    [0.5, 0.25],
    [0.75, 0.25],
  ],
  SE: [
    [0, 0.25],
    [0.25, 0.25],
    [0.5, 0.5],
  ],
  S: [
    [0, 0.25],
    [0.25, 0.25],
    [0.5, 0.25],
    [0.75, 0.25],
  ],
};
const cellBeats = (c: string) => CELLS[c].reduce((s, [, d]) => s + d, 0);

/** 4/4 bar rhythms by activity level: 0 calm … 3 busy 8ths, 4 with 16ths. */
const RHYTHMS_44: string[][][] = [
  [
    ['H', 'H'],
    ['DH', 'Q'],
  ],
  [
    ['Q', 'Q', 'H'],
    ['DQE', 'H'],
    ['H', 'Q', 'Q'],
  ],
  [
    ['Q', 'E', 'Q', 'Q'],
    ['DQE', 'Q', 'Q'],
    ['Q', 'Q', 'E', 'Q'],
  ],
  [
    ['E', 'E', 'Q', 'Q'],
    ['Q', 'E', 'E', 'Q'],
    ['E', 'Q', 'E', 'Q'],
  ],
  [
    ['ES', 'E', 'Q', 'Q'],
    ['Q', 'SE', 'E', 'Q'],
    ['S', 'Q', 'E', 'Q'],
  ],
];

/** Other meters: one pattern per level, built beat by beat. */
function genericRhythm(level: number, bpm: number): string[] {
  const cells: string[] = [];
  let left = bpm;
  for (let b = 0; left > EPS; b++) {
    let c: string;
    if (level === 0 && left >= 2 - EPS) c = left >= 3 - EPS ? 'DH' : 'H';
    else if (level <= 1) c = 'Q';
    else if (level === 2) c = b % 2 ? 'E' : 'Q';
    else if (level === 3) c = b % 3 === 2 ? 'Q' : 'E';
    else c = b === 0 ? 'ES' : b % 2 ? 'E' : 'Q';
    cells.push(c);
    left -= cellBeats(c);
  }
  return cells;
}

/** Quarters, then a long note over the last 2 beats: a phrase ending. */
function cadenceRhythm(bpm: number): string[] {
  if (bpm < 2 + EPS) return bpm >= 2 - EPS ? ['H'] : ['Q'];
  return [...Array<string>(Math.max(0, Math.ceil(bpm - 2 - EPS))).fill('Q'), 'H'];
}

type Note = {
  start: number;
  dur: number;
  bar: number;
  /** Drawn (diatonic) pitch at the note. */
  t: number;
  pcs: Set<number>;
  strong: boolean;
  onBeat: boolean;
  needsChord: boolean;
  /** Last note of a stroke that ends the score: must be the tonic. */
  final: boolean;
  /** The other part's pitch (midi) sounding at the note's start. */
  other: number | null;
};

export function streamline(events: NoteEvent[], ctx: StreamlineContext): NoteEvent[] {
  const drawnNotes = events.filter((e) => e.pitches.length);
  if (!drawnNotes.length) return events;
  const { key, beatsPerMeasure: bpm, totalBeats } = ctx;
  const from = Math.min(...events.map((e) => e.start));
  const to = Math.max(...events.map((e) => e.start + e.duration));
  const lastBar = Math.round(totalBeats / bpm) - 1;
  const tonic = STEPS.indexOf(key[0] as Pitch['step']);

  const midiOf = (d: number) => midi(fromDiatonic(d, key));
  const pc = (d: number) => mod(midiOf(d), 12);
  const degree = (d: number) => mod(d - tonic, 7);
  const chordPcs = (deg: number) => new Set([0, 2, 4].map((k) => pc(tonic + deg + k)));

  /** The drawn (diatonic) pitch at a beat. */
  const target = (beat: number) => {
    const b = Math.min(Math.max(beat, from), to - EPS);
    const e =
      drawnNotes.find((n) => n.start <= b + EPS && n.start + n.duration > b + EPS) ??
      drawnNotes.reduce((a, n) => (Math.abs(n.start - b) < Math.abs(a.start - b) ? n : a));
    return diatonic(e.pitches[0]);
  };
  const otherAt = (beat: number) => {
    const e = ctx.other.find(
      (o) => o.pitches.length && o.start <= beat + EPS && o.start + o.duration > beat + EPS,
    );
    return e ? midi(e.pitches[0]) : null;
  };

  // 1) One chord per bar: fitted to the other part if it plays there, else 4-bar phrases
  //    I … V (half cadence), and V I at the end of the score.
  const chordOfBar = (m: number) => {
    const [s0, s1] = [m * bpm, (m + 1) * bpm];
    const playing = ctx.other.filter(
      (o) => o.pitches.length && o.start < s1 - EPS && o.start + o.duration > s0 + EPS,
    );
    if (playing.length) {
      let [best, chord] = [-1, 0];
      for (const deg of CHORD_DEGREES) {
        const pcs = chordPcs(deg);
        let score = 0;
        for (const o of playing) {
          const overlap = Math.min(o.start + o.duration, s1) - Math.max(o.start, s0);
          for (const p of o.pitches) if (pcs.has(mod(midi(p), 12))) score += overlap;
        }
        if (score > best + EPS) [best, chord] = [score, deg];
      }
      return chord;
    }
    if (m === lastBar || m % 4 === 0) return 0;
    if (m === lastBar - 1 || m % 4 === 3) return 4;
    return m % 2 ? 3 : 5;
  };

  // 2) Rhythm per bar.
  const minStep = !ctx.subdivide ? 1 : ctx.sixteenths ? 0.25 : 0.5;
  const allowed = (cells: string[]) =>
    cells.every((c) => CELLS[c].every(([o, d]) => isInt(o / minStep) && isInt(d / minStep)));
  /** How much the drawing moves in [s0, s1), per beat, ignoring back-and-forth jitter of one step. */
  const movesPerBeat = (s0: number, s1: number, step: number) => {
    const ts: number[] = [];
    for (let x = s0; x < s1 - EPS; x += step) ts.push(target(x));
    let moves = 0;
    for (let i = 1; i < ts.length; i++) {
      const jitter = i >= 2 && ts[i] === ts[i - 2] && Math.abs(ts[i] - ts[i - 1]) === 1;
      if (ts[i] !== ts[i - 1] && !jitter) moves++;
    }
    return moves / Math.max(s1 - s0, step);
  };
  const levelOf = (s0: number, s1: number) => {
    if (ctx.sixteenths && movesPerBeat(s0, s1, 0.25) >= 2.5) return 4;
    const r = movesPerBeat(s0, s1, 0.5);
    return r < EPS ? 0 : r <= 0.5 + EPS ? 1 : r <= 1 + EPS ? 2 : 3;
  };
  const rhythmsFor = (level: number) => {
    for (let l = level; l >= 0; l--) {
      const list = (bpm === 4 ? RHYTHMS_44[l] : [genericRhythm(l, bpm)]).filter(allowed);
      if (list.length) return list;
    }
    return [cadenceRhythm(bpm)];
  };

  const firstBar = Math.floor(from / bpm + EPS);
  const strokeLastBar = Math.ceil(to / bpm - EPS) - 1;
  const endsScore = to >= totalBeats - EPS;
  const closesBar = isInt(to / bpm) && to - from >= 2 - EPS;
  const bars = new Map<number, { cells: string[]; level: number; full: boolean }>();
  /** Bar -> the earlier bar whose rhythm (and maybe melody) it repeats. */
  const modelOf = new Map<number, number>();
  for (let m = firstBar; m <= strokeLastBar; m++) {
    const [s0, s1] = [m * bpm, (m + 1) * bpm];
    const full = from <= s0 + EPS && to >= s1 - EPS;
    const level = levelOf(Math.max(s0, from), Math.min(s1, to));
    const phrasePos = m % 4;
    let cells: string[];
    if (full && ((m === strokeLastBar && closesBar) || (phrasePos === 3 && m !== lastBar)))
      cells = level === 0 ? rhythmsFor(0)[0] : cadenceRhythm(bpm);
    else {
      const model = phrasePos === 1 ? m - 1 : phrasePos === 0 && m >= 4 ? m - 4 : -1;
      const mb = bars.get(model);
      if (full && mb?.full && Math.abs(mb.level - level) <= 1) {
        cells = mb.cells;
        modelOf.set(m, model);
      } else {
        const list = rhythmsFor(level);
        cells = list[(phrasePos === 2 ? 1 : 0) % list.length]; // contrast in the 3rd bar
      }
    }
    bars.set(m, { cells, level, full });
  }

  // Lay the rhythms out as notes, clipped to the drawn range.
  const notes: Note[] = [];
  for (const [m, { cells }] of bars) {
    let x = m * bpm;
    for (const c of cells) {
      for (const [o, d] of CELLS[c]) {
        const [a, b] = [Math.max(x + o, from), Math.min(x + o + d, to, (m + 1) * bpm)];
        if (b - a <= EPS) continue;
        const rel = a - m * bpm;
        const onBeat = isInt(a);
        const strong =
          onBeat && (rel < EPS || (bpm % 2 === 0 && bpm >= 4 && Math.abs(rel - bpm / 2) < EPS));
        notes.push({
          start: a,
          dur: b - a,
          bar: m,
          t: target(a),
          pcs: chordPcs(chordOfBar(m)),
          strong,
          onBeat,
          needsChord: strong || (onBeat && b - a >= 1 - EPS),
          final: false,
          other: otherAt(a),
        });
      }
      x += cellBeats(c);
    }
  }
  notes.sort((p, q) => p.start - q.start);
  notes[0].needsChord = true;
  notes[notes.length - 1].needsChord = true;
  if (endsScore) notes[notes.length - 1].final = true;

  // 3) Pitch: costs for one note, a pair and a triple, then dynamic programming.
  const unary = (i: number, d: number) => {
    const n = notes[i];
    if (n.final) return degree(d) === 0 ? Math.abs(d - n.t) : INF;
    if (n.needsChord && !n.pcs.has(pc(d))) return INF;
    let c = Math.abs(d - n.t) * (n.strong ? 1 : 0.7);
    if (n.other !== null && DISSONANT.has(mod(midiOf(d) - n.other, 12))) c += n.onBeat ? 3 : 1;
    return c;
  };
  const pair = (i: number, a: number, b: number) => {
    const [x, y] = [notes[i - 1], notes[i]];
    const size = Math.abs(b - a);
    let c = INTERVAL_COST[Math.min(size, INTERVAL_COST.length - 1)];
    // Non-chord tones are approached and left by step.
    if ((!x.pcs.has(pc(a)) || !y.pcs.has(pc(b))) && size !== 1) c += 6;
    // Fast notes move by step; 8ths by step or a 3rd.
    if (x.dur <= 0.25 + EPS && y.dur <= 0.25 + EPS && size > 1) c += 8;
    else if (x.dur <= 0.5 + EPS && y.dur <= 0.5 + EPS && size > 2) c += 1;
    // Follow the drawing's direction.
    const dt = y.t - x.t;
    if (dt !== 0 && Math.sign(b - a) !== Math.sign(dt)) c += 1.2;
    // No parallel 5ths/octaves against the other part.
    if (x.other !== null && y.other !== null && x.other !== y.other && a !== b) {
      const [i0, i1] = [mod(midiOf(a) - x.other, 12), mod(midiOf(b) - y.other, 12)];
      if (i0 === i1 && (i1 === 0 || i1 === 7)) c += 2;
    }
    return c;
  };
  const triple = (a: number, b: number, c: number) => {
    const leap = b - a;
    if (Math.abs(leap) < 3) return 0;
    const next = c - b;
    // A leap is recovered by a step (or small skip) the other way.
    if (Math.sign(next) === -Math.sign(leap) && Math.abs(next) <= 2) return 0;
    return Math.abs(next) >= 3 && Math.sign(next) === Math.sign(leap) ? 2.5 : 1.2;
  };
  const pathCost = (ds: number[]) => {
    let c = 0;
    ds.forEach((d, i) => {
      c += unary(i, d);
      if (i >= 1) c += pair(i, ds[i - 1], d);
      if (i >= 2) c += triple(ds[i - 2], ds[i - 1], d);
    });
    return c;
  };

  const N = notes.length;
  const K = OFFSETS.length;
  const cand = notes.map((n) => OFFSETS.map((o) => n.t + o));
  const U = notes.map((_, i) => cand[i].map((d) => unary(i, d)));
  let degs: number[];
  if (N === 1) {
    const j = U[0].indexOf(Math.min(...U[0]));
    degs = [cand[0][j]];
  } else {
    // State: (candidate of note i-1, candidate of note i).
    let cost = Array.from({ length: K }, (_, a) =>
      Array.from({ length: K }, (_, b) => U[0][a] + U[1][b] + pair(1, cand[0][a], cand[1][b])),
    );
    const back: number[][][] = [];
    for (let i = 2; i < N; i++) {
      const next = Array.from({ length: K }, () => Array<number>(K).fill(INF));
      const bk = Array.from({ length: K }, () => Array<number>(K).fill(0));
      for (let b = 0; b < K; b++)
        for (let c = 0; c < K; c++) {
          if (U[i][c] === INF) continue;
          const local = U[i][c] + pair(i, cand[i - 1][b], cand[i][c]);
          for (let a = 0; a < K; a++) {
            const v = cost[a][b] + local + triple(cand[i - 2][a], cand[i - 1][b], cand[i][c]);
            if (v < next[b][c]) [next[b][c], bk[b][c]] = [v, a];
          }
        }
      cost = next;
      back.push(bk);
    }
    let [bestA, bestB, best] = [0, 0, INF];
    for (let a = 0; a < K; a++)
      for (let b = 0; b < K; b++) if (cost[a][b] < best) [best, bestA, bestB] = [cost[a][b], a, b];
    const js = [bestA, bestB];
    for (let i = N - 1; i >= 2; i--) js.unshift(back[i - 2][js[0]][js[1]]);
    degs = js.map((j, i) => cand[i][j]);
  }

  // 4) Motifs: a bar with a repeated rhythm takes its model bar's melody, transposed, if it fits.
  for (const [m, model] of modelOf) {
    const here = notes.flatMap((n, i) => (n.bar === m ? [i] : []));
    const there = notes.flatMap((n, i) => (n.bar === model ? [i] : []));
    if (here.length !== there.length) continue;
    const base = pathCost(degs);
    let best: number[] | null = null;
    let bestCost = base + MOTIF_SLACK;
    for (let shift = -4; shift <= 4; shift++) {
      const trial = [...degs];
      here.forEach((i, k) => (trial[i] = degs[there[k]] + shift));
      const c = pathCost(trial);
      if (c <= bestCost) [best, bestCost] = [trial, c];
    }
    if (best) degs = best;
  }

  // 5) Merge repeated pitches into longer notes.
  const merged: { start: number; dur: number; d: number }[] = [];
  notes.forEach((n, i) => {
    const last = merged[merged.length - 1];
    if (last && last.d === degs[i]) last.dur += n.dur;
    else merged.push({ start: n.start, dur: n.dur, d: degs[i] });
  });
  return merged.map((n) => ({
    id: id(),
    start: n.start,
    duration: n.dur,
    pitches: [fromDiatonic(n.d, key)],
  }));
}
