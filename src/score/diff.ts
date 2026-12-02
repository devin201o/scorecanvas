import type { NoteEvent } from './types';

export type EventDiff = {
  added: NoteEvent[];
  removed: NoteEvent[];
  modified: { before: NoteEvent; after: NoteEvent }[];
};

const same = (a: NoteEvent, b: NoteEvent) => JSON.stringify(a) === JSON.stringify(b);

/** Diff two event lists by id. Rests are ignored: they are derived from gaps. */
export function diffEvents(before: NoteEvent[], after: NoteEvent[]): EventDiff {
  const notes = (es: NoteEvent[]) =>
    new Map(es.filter((e) => e.pitches.length).map((e) => [e.id, e]));
  const b = notes(before);
  const a = notes(after);
  return {
    added: [...a.values()].filter((e) => !b.has(e.id)),
    removed: [...b.values()].filter((e) => !a.has(e.id)),
    modified: [...a.values()]
      .filter((e) => b.has(e.id) && !same(b.get(e.id)!, e))
      .map((e) => ({ before: b.get(e.id)!, after: e })),
  };
}
