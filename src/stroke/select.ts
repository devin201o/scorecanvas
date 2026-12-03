/**
 * Marquee (rectangle) selection: two corner points -> a time range and, within one row, a pitch range.
 * Pure: no DOM.
 */
import { type Layout, beatToRow, beatToX, rowAtY, xToBeat, yToStaffPos } from '../render/layout';

const E4 = 30; // diatonic index of the treble clef's bottom line

export type Marquee = {
  from: number;
  to: number;
  /** Diatonic pitch range; ±Infinity when the rectangle spans rows (time range only). */
  lo: number;
  hi: number;
};

type Pt = { x: number; y: number };

export function marqueeToRange(l: Layout, part: number, a: Pt, b: Pt): Marquee {
  const [ra, rb] = [rowAtY(l, a.y), rowAtY(l, b.y)];
  const clamp = (v: number) => Math.max(0, Math.min(l.totalBeats, v));
  if (ra === rb) {
    // Same row: the rectangle's x span is time, its y span is pitch (half a step of slack).
    const [b0, b1] = [a.x, b.x].map((x) => clamp(xToBeat(l, x, ra))).sort((p, q) => p - q);
    const [p0, p1] = [a.y, b.y].map((y) => E4 + yToStaffPos(l, part, y, ra)).sort((p, q) => p - q);
    return { from: b0, to: b1, lo: Math.ceil(p0 - 0.5), hi: Math.floor(p1 + 0.5) };
  }
  // Across rows: from the upper corner's beat to the lower corner's beat, all pitches.
  const [top, bottom] = ra < rb ? [a, b] : [b, a];
  return {
    from: clamp(xToBeat(l, top.x, Math.min(ra, rb))),
    to: clamp(xToBeat(l, bottom.x, Math.max(ra, rb))),
    lo: -Infinity,
    hi: Infinity,
  };
}

/** Boxes (one per row) around a beat range on one part's staff, for drawing the selection. */
export function rangeBoxes(l: Layout, part: number, from: number, to: number) {
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const pad = 6;
  for (let r = beatToRow(l, from); r <= beatToRow(l, Math.max(from, to - 1e-6)); r++) {
    const ms = l.measures.filter((m) => m.row === r);
    const rowFrom = l.measures.indexOf(ms[0]) * l.beatsPerMeasure;
    const rowTo = (l.measures.indexOf(ms[ms.length - 1]) + 1) * l.beatsPerMeasure;
    const [a, b] = [Math.max(from, rowFrom), Math.min(to, rowTo)];
    if (b <= a) continue;
    const staff = l.rows[r].staves[part];
    boxes.push({
      x0: beatToX(l, a) - pad,
      x1: b >= rowTo - 1e-6 ? ms[ms.length - 1].end : beatToX(l, b) + pad,
      y0: staff.y + 2 * l.spacing,
      y1: staff.bottomLineY + 4 * l.spacing,
    });
  }
  return boxes;
}
