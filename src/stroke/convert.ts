/**
 * Pure, rule-based stroke -> notation conversion. No DOM, no VexFlow.
 * Returns an edit (time range + replacement events) that the caller applies with replaceRange.
 */
import { fromDiatonic, fromMidi, midi } from '../score/keys';
import { id } from '../score/model';
import type { NoteEvent, Pitch } from '../score/types';
import { type Layout, rowAtY, xToBeat, yToStaffPos } from '../render/layout';

export type StrokePoint = { x: number; y: number; t: number };

export type ConvertContext = {
  layout: Layout;
  /** Active part index: picks which staff's lines y is measured against. */
  part: number;
  key: string;
  /** Grid step in beats: 0.25 (16th), 0.5 (8th), 1 (quarter). */
  grid: number;
  /** Alt held: snap to semitones instead of the key's scale. */
  chromatic: boolean;
};

export type StrokeEdit = {
  kind: 'notes' | 'chord' | 'single' | 'erase';
  from: number;
  to: number;
  events: NoteEvent[];
};

const E4 = 30; // diatonic index of the treble clef's bottom line
const CLICK_PX = 6;
const SCRIBBLE_REVERSALS = 4;
const CORNER_DEG = 60;

const natural = (d: number) => midi(fromDiatonic(d, 'C'));

/** `row`: the system (line of staves) y is measured in. */
export function pitchAtY(ctx: ConvertContext, y: number, row = 0): Pitch {
  const pos = yToStaffPos(ctx.layout, ctx.part, y, row);
  if (!ctx.chromatic) return fromDiatonic(E4 + Math.round(pos), ctx.key);
  // Interpolate between neighbouring letters, then round to a semitone.
  const lo = Math.floor(pos);
  const a = natural(E4 + lo);
  return fromMidi(Math.round(a + (pos - lo) * (natural(E4 + lo + 1) - a)), ctx.key);
}

/** Indices of confirmed local extrema (zig-zag with hysteresis `th`). */
function extremaIndices(vs: number[], th: number): number[] {
  const out: number[] = [];
  let dir = 0;
  let cand = 0;
  for (let i = 1; i < vs.length; i++) {
    if (dir === 0) {
      if (Math.abs(vs[i] - vs[0]) > th) {
        dir = Math.sign(vs[i] - vs[0]);
        cand = i;
      }
    } else if ((vs[i] - vs[cand]) * dir > 0) {
      cand = i;
    } else if ((vs[cand] - vs[i]) * dir > th) {
      out.push(cand);
      dir = -dir;
      cand = i;
    }
  }
  return out;
}

/** Indices where the path turns by more than CORNER_DEG (one per corner). */
function cornerIndices(pts: StrokePoint[], reach: number): number[] {
  const out: number[] = [];
  let best = -1;
  let bestAngle = 0;
  for (let i = 0; i < pts.length; i++) {
    let j = i;
    while (j > 0 && Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < reach) j--;
    let k = i;
    while (k < pts.length - 1 && Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y) < reach) k++;
    let angle = 0;
    if (j !== i && k !== i) {
      const a1 = Math.atan2(pts[i].y - pts[j].y, pts[i].x - pts[j].x);
      const a2 = Math.atan2(pts[k].y - pts[i].y, pts[k].x - pts[i].x);
      angle = Math.abs(((((a2 - a1) * 180) / Math.PI + 540) % 360) - 180);
    }
    if (angle > CORNER_DEG) {
      if (angle > bestAngle) [best, bestAngle] = [i, angle];
    } else if (best >= 0) {
      out.push(best);
      best = -1;
      bestAngle = 0;
    }
  }
  if (best >= 0) out.push(best);
  return out;
}

const mean = (vs: number[]) => vs.reduce((a, b) => a + b, 0) / vs.length;

export function strokeToEdit(points: StrokePoint[], ctx: ConvertContext): StrokeEdit | null {
  if (!points.length) return null;
  const { layout: l, grid: g } = ctx;
  const total = l.totalBeats;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  // A stroke belongs to the row (system) it starts in; x and y are read against that row.
  const row = rowAtY(l, ys[0]);
  const clampBeat = (b: number) => Math.max(0, Math.min(total - 1e-6, b));
  const beats = xs.map((x) => clampBeat(xToBeat(l, x, row)));
  const snapDown = (b: number) => Math.floor(b / g + 1e-6) * g;
  const note = (start: number, duration: number, pitches: Pitch[]): NoteEvent => ({
    id: id(),
    start,
    duration,
    pitches,
  });

  // Gesture: click -> single note.
  if (maxX - minX < CLICK_PX && maxY - minY < CLICK_PX) {
    const start = snapDown(clampBeat(xToBeat(l, (minX + maxX) / 2, row)));
    return {
      kind: 'single',
      from: start,
      to: start + g,
      events: [note(start, g, [pitchAtY(ctx, (minY + maxY) / 2, row)])],
    };
  }

  const from = snapDown(Math.min(...beats));
  const to = Math.min(total, Math.max(from + g, Math.ceil(Math.max(...beats) / g - 1e-6) * g));

  // Gesture: scribble -> erase.
  if (
    extremaIndices(xs, 4).length >= SCRIBBLE_REVERSALS &&
    maxX - minX < 3 * l.beatW &&
    maxY - minY < 6 * l.spacing
  ) {
    return { kind: 'erase', from, to, events: [] };
  }

  // Gesture: narrow vertical stroke -> chord in stacked 3rds.
  if (maxX - minX < g * l.beatW && maxY - minY >= 1.5 * l.spacing) {
    const start = snapDown(clampBeat(xToBeat(l, (minX + maxX) / 2, row)));
    const lo = E4 + Math.round(yToStaffPos(l, ctx.part, maxY, row));
    const hi = E4 + Math.round(yToStaffPos(l, ctx.part, minY, row));
    const pitches: Pitch[] = [];
    for (let d = lo; d <= hi; d += 2) pitches.push(fromDiatonic(d, ctx.key));
    return { kind: 'chord', from: start, to: start + g, events: [note(start, g, pitches)] };
  }

  // Melodic line. 1) resample at grid steps: mean y of the points in each step.
  const n = Math.round((to - from) / g);
  const stepYs: number[] = [];
  for (let k = 0; k < n; k++) {
    const s = from + k * g;
    const inStep = ys.filter((_, i) => beats[i] >= s - 1e-6 && beats[i] < s + g - 1e-6);
    if (inStep.length) stepYs.push(mean(inStep));
    else {
      // No samples (fast stroke): nearest point in time.
      let best = 0;
      beats.forEach((b, i) => {
        if (Math.abs(b - s - g / 2) < Math.abs(beats[best] - s - g / 2)) best = i;
      });
      stepYs.push(ys[best]);
    }
  }

  // 2) keypoints (peaks, troughs, corners) override the step they snap to.
  const keyIdx = [...new Set([...extremaIndices(ys, l.spacing / 2), ...cornerIndices(points, 8)])];
  const override = new Map<number, number>(); // step -> y
  for (const i of keyIdx) {
    const k = Math.max(0, Math.min(n - 1, Math.round((beats[i] - from) / g)));
    const prev = override.get(k);
    // Collision: keep the point that deviates most from the step's mean.
    if (prev === undefined || Math.abs(ys[i] - stepYs[k]) > Math.abs(prev - stepYs[k]))
      override.set(k, ys[i]);
  }
  const stepPitches = stepYs.map((y, k) => pitchAtY(ctx, override.get(k) ?? y, row));

  // 3) merge equal consecutive pitches.
  const events: NoteEvent[] = [];
  stepPitches.forEach((p, k) => {
    const last = events[events.length - 1];
    if (last && midi(last.pitches[0]) === midi(p)) last.duration += g;
    else events.push(note(from + k * g, g, [p]));
  });
  return { kind: 'notes', from, to, events };
}
