import { id } from './model';
import type { NoteEvent } from './types';

const EPS = 1e-6;
const isNote = (e: NoteEvent) => e.pitches.length > 0;

/**
 * Canonical form of a part's events: notes sorted, overlaps clipped (later note wins),
 * notes split at barlines with ties, every gap filled with rests (also split at barlines).
 */
export function normalize(events: NoteEvent[], total: number, bpm: number): NoteEvent[] {
  const notes = events
    .filter((e) => isNote(e) && e.duration > EPS && e.start < total - EPS)
    .map((e) => ({ ...e }))
    .sort((a, b) => a.start - b.start);

  // Clip overlaps and the score end.
  const clipped: NoteEvent[] = [];
  for (const n of notes) {
    const prev = clipped[clipped.length - 1];
    if (prev && prev.start + prev.duration > n.start + EPS) {
      prev.duration = n.start - prev.start;
      prev.tieToNext = false;
      if (prev.duration <= EPS) clipped.pop();
    }
    n.duration = Math.min(n.duration, total - n.start);
    clipped.push(n);
  }

  const out: NoteEvent[] = [];
  const pushSplit = (e: NoteEvent) => {
    let { start, duration } = e;
    let first = true;
    while (duration > EPS) {
      const barEnd = (Math.floor(start / bpm + EPS) + 1) * bpm;
      const len = Math.min(duration, barEnd - start);
      const last = duration - len <= EPS;
      out.push({
        ...e,
        id: first ? e.id : id(isNote(e) ? 'e' : 'r'),
        start,
        duration: len,
        ...(isNote(e) ? { tieToNext: last ? !!e.tieToNext : true } : {}),
      });
      start += len;
      duration -= len;
      first = false;
    }
  };

  let cursor = 0;
  for (const n of clipped) {
    if (n.start > cursor + EPS)
      pushSplit({ id: id('r'), start: cursor, duration: n.start - cursor, pitches: [] });
    pushSplit(n);
    cursor = n.start + n.duration;
  }
  if (total > cursor + EPS)
    pushSplit({ id: id('r'), start: cursor, duration: total - cursor, pitches: [] });
  return out;
}

/**
 * Replace the content of [from, to) with `inserted`; everything outside stays.
 * Notes straddling the edges are trimmed (the right remainder keeps playing from `to`).
 */
export function replaceRange(
  events: NoteEvent[],
  from: number,
  to: number,
  inserted: NoteEvent[],
  total: number,
  bpm: number,
): NoteEvent[] {
  const kept: NoteEvent[] = [];
  for (const e of events.filter(isNote)) {
    const end = e.start + e.duration;
    if (end <= from + EPS || e.start >= to - EPS) {
      kept.push(e);
      continue;
    }
    if (e.start < from - EPS) kept.push({ ...e, duration: from - e.start, tieToNext: false });
    if (end > to + EPS) kept.push({ ...e, id: id(), start: to, duration: end - to });
  }
  return normalize([...kept, ...inserted], total, bpm);
}
