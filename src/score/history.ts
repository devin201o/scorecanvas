import type { Score } from './types';

/** Snapshot undo/redo. */
export class History {
  private past: Score[] = [];
  private future: Score[] = [];

  /** Call before mutating: records the current state. */
  push(current: Score) {
    this.past.push(structuredClone(current));
    this.future = [];
  }

  undo(current: Score): Score | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(structuredClone(current));
    return prev;
  }

  redo(current: Score): Score | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(structuredClone(current));
    return next;
  }
}
