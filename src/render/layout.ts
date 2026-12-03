import { beatsPerMeasure, totalBeats } from '../score/model';
import type { Score } from '../score/types';

/**
 * Fixed, proportional layout shared by stroke mapping and rendering.
 * We position VexFlow notes to match this, not the other way round.
 * Measures wrap onto rows (systems) of all parts when they do not fit the width.
 */
export type Layout = {
  width: number;
  height: number;
  beatW: number;
  beatsPerMeasure: number;
  totalBeats: number;
  /** row: system index; x: bar start, noteX: where beat 0 of the measure sits, end: barline. */
  measures: { row: number; x: number; noteX: number; end: number }[];
  /** Per row: its vertical band [top, bottom) and, per part, the VexFlow stave y and bottom line y. */
  rows: { top: number; bottom: number; staves: { y: number; bottomLineY: number }[] }[];
  spacing: number;
};

export const SPACING = 10; // VexFlow default line spacing
const LEFT = 30;
const PREFIX = 100; // clef + key (up to 7 accidentals) + time on bar 1; clef + key on later rows
const PAD = 14; // left pad inside other bars
const TAIL = 14; // right pad before each barline
const STAVE_GAP = 150;
const TOP = 30;
const ROW_GAP = 10;

export function computeLayout(score: Score, maxWidth = Infinity, beatW = 56): Layout {
  const bpm = beatsPerMeasure(score);
  const barW = bpm * beatW + TAIL;
  // Every row starts with clef + key, so all rows fit the same number of bars.
  // Spread the bars evenly over the rows needed (8 bars that fit 6 per row -> 4 + 4).
  const fit = Math.max(1, Math.floor((maxWidth - 2 * LEFT - PREFIX - barW) / (PAD + barW)) + 1);
  const perRow = Math.ceil(score.measures / Math.ceil(score.measures / fit));
  const measures: Layout['measures'] = [];
  let row = 0;
  let x = LEFT;
  let widest = 0;
  for (let m = 0; m < score.measures; m++) {
    if (m > 0 && m % perRow === 0) {
      row++;
      x = LEFT;
    }
    const noteX = x + (x === LEFT ? PREFIX : PAD);
    const end = noteX + barW;
    measures.push({ row, x, noteX, end });
    x = end;
    widest = Math.max(widest, x);
  }
  // VexFlow puts the top staff line 4 spaces below stave.y.
  const rowH = score.parts.length * STAVE_GAP + ROW_GAP;
  const rows = Array.from({ length: row + 1 }, (_, r) => ({
    top: r * rowH,
    bottom: (r + 1) * rowH,
    staves: score.parts.map((_, i) => {
      const y = r * rowH + TOP + i * STAVE_GAP;
      return { y, bottomLineY: y + 8 * SPACING };
    }),
  }));
  return {
    width: widest + LEFT,
    height: (row + 1) * rowH,
    beatW,
    beatsPerMeasure: bpm,
    totalBeats: totalBeats(score),
    measures,
    rows,
    spacing: SPACING,
  };
}

const measureOf = (l: Layout, beat: number) =>
  Math.max(0, Math.min(Math.floor(beat / l.beatsPerMeasure), l.measures.length - 1));

/** The row a beat is drawn on. */
export const beatToRow = (l: Layout, beat: number) => l.measures[measureOf(l, beat)].row;

export function beatToX(l: Layout, beat: number): number {
  const m = measureOf(l, beat);
  return l.measures[m].noteX + (beat - m * l.beatsPerMeasure) * l.beatW;
}

/** The row whose band contains y (clamped to the first/last row). */
export function rowAtY(l: Layout, y: number): number {
  const r = l.rows.findIndex((row) => y < row.bottom);
  return r < 0 ? l.rows.length - 1 : r;
}

/**
 * Inverse of beatToX within one row; x in bar gaps maps to the nearest edge.
 * Unclamped before the first bar and after the last bar of the score; clamped to the row otherwise.
 */
export function xToBeat(l: Layout, x: number, row = 0): number {
  const ms = l.measures.map((meas, m) => ({ ...meas, m })).filter((meas) => meas.row === row);
  for (let i = 0; i < ms.length; i++) {
    const { noteX, end, m } = ms[i];
    const isLast = i === ms.length - 1;
    if (x < end || isLast) {
      const scoreEnd = m === l.measures.length - 1;
      const local = Math.min((x - noteX) / l.beatW, scoreEnd ? Infinity : l.beatsPerMeasure);
      return m * l.beatsPerMeasure + (m === 0 ? local : Math.max(0, local));
    }
  }
  return 0;
}

/** Staff position in half-spaces above the bottom line (0 = bottom line, E4 in treble). */
export const yToStaffPos = (l: Layout, part: number, y: number, row = 0) =>
  (l.rows[row].staves[part].bottomLineY - y) / (l.spacing / 2);

export const staffPosToY = (l: Layout, part: number, pos: number, row = 0) =>
  l.rows[row].staves[part].bottomLineY - (pos * l.spacing) / 2;
