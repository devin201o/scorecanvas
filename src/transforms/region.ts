/**
 * Operations on a selected region of one part. Pure: events in, events out.
 * A selection is a set of note ids; the result says which notes are selected afterwards.
 */
import { diatonic, fromDiatonic } from '../score/keys';
import { id } from '../score/model';
import { normalize, replaceRange } from '../score/ops';
import type { NoteEvent } from '../score/types';
import { streamline } from './streamline';
import { transposeDiatonic } from './index';

export type RegionOp =
  | 'up'
  | 'down'
  | 'octaveUp'
  | 'octaveDown'
  | 'reverse'
  | 'invert'
  | 'streamline'
  | 'duplicate'
  | 'delete';

export type RegionContext = {
  key: string;
  beatsPerMeasure: number;
  totalBeats: number;
  /** The other part's events (for streamline). */
  other: NoteEvent[];
  grid: number;
};

export type RegionResult = { events: NoteEvent[]; selected: Set<string> };

const EPS = 1e-6;
const isNote = (e: NoteEvent) => e.pitches.length > 0;

/** Ids of notes whose start lies in [from, to) and (optionally) with a pitch in [lo, hi] (diatonic). */
export function selectNotes(
  events: NoteEvent[],
  from: number,
  to: number,
  lo = -Infinity,
  hi = Infinity,
): Set<string> {
  const hit = (e: NoteEvent) =>
    isNote(e) &&
    e.start >= from - EPS &&
    e.start < to - EPS &&
    e.pitches.some((p) => diatonic(p) >= lo && diatonic(p) <= hi);
  // A note tied across a barline is one note: select all of its pieces if any is hit.
  const out = new Set<string>();
  let chain: NoteEvent[] = [];
  for (const e of events) {
    chain.push(e);
    if (isNote(e) && e.tieToNext) continue;
    if (chain.some(hit)) chain.filter(isNote).forEach((c) => out.add(c.id));
    chain = [];
  }
  return out;
}

/** Join tied pieces (split at barlines) back into single notes, so they move as one. */
function joinTies(notes: NoteEvent[]): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last?.tieToNext && Math.abs(last.start + last.duration - n.start) < EPS)
      out[out.length - 1] = {
        ...last,
        duration: last.duration + n.duration,
        tieToNext: n.tieToNext,
      };
    else out.push({ ...n });
  }
  return out.map((n) => ({ ...n, tieToNext: false }));
}

/** Extend a set of ids with the tied continuations normalize() split off. */
function withTies(events: NoteEvent[], ids: Set<string>): Set<string> {
  const out = new Set(ids);
  events.forEach((e, i) => {
    if (out.has(e.id) && e.tieToNext && events[i + 1]) out.add(events[i + 1].id);
  });
  return out;
}

export function applyRegion(
  op: RegionOp,
  events: NoteEvent[],
  selected: Set<string>,
  ctx: RegionContext,
): RegionResult {
  const sel = joinTies(events.filter((e) => isNote(e) && selected.has(e.id)));
  if (!sel.length) return { events, selected: new Set() };
  const { key, beatsPerMeasure: bpm, totalBeats: total } = ctx;
  const from = Math.min(...sel.map((e) => e.start));
  const to = Math.max(...sel.map((e) => e.start + e.duration));
  const rest = events.filter((e) => isNote(e) && !selected.has(e.id));
  const finish = (inserted: NoteEvent[], base = rest): RegionResult => {
    const out = normalize([...base, ...inserted], total, bpm);
    return { events: out, selected: withTies(out, new Set(inserted.map((e) => e.id))) };
  };

  switch (op) {
    case 'up':
    case 'down':
    case 'octaveUp':
    case 'octaveDown': {
      const steps = { up: 1, down: -1, octaveUp: 7, octaveDown: -7 }[op];
      return finish(transposeDiatonic(sel, steps, key));
    }
    case 'invert': {
      // Mirror around the first note's (lowest) pitch, in scale steps.
      const pivot = Math.min(...sel[0].pitches.map(diatonic));
      return finish(
        sel.map((e) => ({
          ...e,
          pitches: e.pitches.map((p) => fromDiatonic(2 * pivot - diatonic(p), key)),
        })),
      );
    }
    case 'reverse':
      return finish(sel.map((e) => ({ ...e, start: from + to - (e.start + e.duration) })));
    case 'delete':
      return { events: normalize(rest, total, bpm), selected: new Set() };
    case 'duplicate': {
      // Copy right after the selection; the copy becomes the selection, so repeating continues.
      const len = to - from;
      if (to >= total - EPS) return { events, selected };
      const copies = sel.map((e) => ({ ...e, id: id(), start: e.start + len }));
      const out = replaceRange(events, to, Math.min(total, to + len), copies, total, bpm);
      return { events: out, selected: withTies(out, new Set(copies.map((e) => e.id))) };
    }
    case 'streamline': {
      const melody = streamline(sel, {
        key,
        beatsPerMeasure: bpm,
        totalBeats: total,
        other: ctx.other,
        subdivide: ctx.grid < 1,
        sixteenths: ctx.grid < 0.5,
      });
      const out = replaceRange(events, from, to, melody, total, bpm);
      return { events: out, selected: withTies(out, new Set(melody.map((e) => e.id))) };
    }
  }
}
