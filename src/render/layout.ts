import { beatsPerMeasure, totalBeats } from '../score/model';
import type { Score } from '../score/types';

/**
 * Fixed, proportional layout shared by stroke mapping and rendering.
 * We position VexFlow notes to match this, not the other way round.
 */
export type Layout = {
  width: number;
  height: number;
  beatW: number;
  beatsPerMeasure: number;
  totalBeats: number;
  /** x: bar start, noteX: where beat 0 of the measure sits, end: barline. */
  measures: { x: number; noteX: number; end: number }[];
  /** Per part: VexFlow stave y and the y of the bottom staff line. */
  staves: { y: number; bottomLineY: number }[];
  spacing: number;
};

export const SPACING = 10; // VexFlow default line spacing
const LEFT = 30;
const PREFIX = 100; // clef + key (up to 7 accidentals) + time on bar 1
const PAD = 14; // left pad inside other bars
const TAIL = 14; // right pad before each barline
const STAVE_GAP = 150;
const TOP = 30;

export function computeLayout(score: Score, beatW = 56): Layout {
  const bpm = beatsPerMeasure(score);
  const measures: Layout['measures'] = [];
  let x = LEFT;
  for (let m = 0; m < score.measures; m++) {
    const noteX = x + (m === 0 ? PREFIX : PAD);
    const end = noteX + bpm * beatW + TAIL;
    measures.push({ x, noteX, end });
    x = end;
  }
  // VexFlow puts the top staff line 4 spaces below stave.y.
  const staves = score.parts.map((_, i) => {
    const y = TOP + i * STAVE_GAP;
    return { y, bottomLineY: y + 8 * SPACING };
  });
  return {
    width: x + LEFT,
    height: TOP + score.parts.length * STAVE_GAP,
    beatW,
    beatsPerMeasure: bpm,
    totalBeats: totalBeats(score),
    measures,
    staves,
    spacing: SPACING,
  };
}

export function beatToX(l: Layout, beat: number): number {
  const m = Math.min(Math.floor(beat / l.beatsPerMeasure), l.measures.length - 1);
  return l.measures[m].noteX + (beat - m * l.beatsPerMeasure) * l.beatW;
}

/** Inverse of beatToX; x in bar gaps maps to the nearest edge. Unclamped beyond the score. */
export function xToBeat(l: Layout, x: number): number {
  for (let m = 0; m < l.measures.length; m++) {
    const { noteX, end } = l.measures[m];
    const isLast = m === l.measures.length - 1;
    if (x < end || isLast) {
      const local = Math.min((x - noteX) / l.beatW, isLast ? Infinity : l.beatsPerMeasure);
      return m * l.beatsPerMeasure + (m === 0 ? local : Math.max(0, local));
    }
  }
  return 0;
}

/** Staff position in half-spaces above the bottom line (0 = bottom line, E4 in treble). */
export const yToStaffPos = (l: Layout, part: number, y: number) =>
  (l.staves[part].bottomLineY - y) / (l.spacing / 2);

export const staffPosToY = (l: Layout, part: number, pos: number) =>
  l.staves[part].bottomLineY - (pos * l.spacing) / 2;

