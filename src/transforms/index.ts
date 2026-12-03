import { diatonic, fromDiatonic, keyAlter } from '../score/keys';
import type { NoteEvent } from '../score/types';

export type TransformContext = { key: string };

/** A rule-based (or later LLM-backed) operation on a selection of events. */
export type ScoreTransform = (events: NoteEvent[], ctx: TransformContext) => NoteEvent[];

/** Move every pitch by `steps` scale degrees, keeping any chromatic deviation from the key. */
export function transposeDiatonic(events: NoteEvent[], steps: number, key = 'C'): NoteEvent[] {
  return events.map((e) => ({
    ...e,
    pitches: e.pitches.map((p) => {
      const q = fromDiatonic(diatonic(p) + steps, key);
      const deviation = p.alter - keyAlter(key, p.step);
      return { ...q, alter: Math.max(-1, Math.min(1, q.alter + deviation)) as -1 | 0 | 1 };
    }),
  }));
}

export const transposeUp: ScoreTransform = (events, ctx) => transposeDiatonic(events, 1, ctx.key);

export { streamline } from './streamline';
