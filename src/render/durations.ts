/** Split a span (beats, relative to its measure) into standard, beat-aligned note values. */

export type Piece = { start: number; beats: number; code: string; dots: number };

const NOTE_VALUES: [number, string, number][] = [
  [4, 'w', 0],
  [3, 'h', 1],
  [2, 'h', 0],
  [1.5, 'q', 1],
  [1, 'q', 0],
  [0.75, '8', 1],
  [0.5, '8', 0],
  [0.25, '16', 0],
];

const EPS = 1e-6;
const isInt = (v: number) => Math.abs(v - Math.round(v)) < EPS;

/** Where a value may start inside a measure of `bpm` beats. */
function fits(p: number, d: number, bpm: number, rest: boolean): boolean {
  if (p + d > bpm + EPS) return false;
  if (d === 4) return p < EPS && bpm === 4;
  if (rest && (d === 3 || d === 1.5 || d === 0.75)) return false; // no dotted rests
  if (d === 3) return p < EPS;
  if (d === 2) return isInt(p / 2);
  if (d >= 1) return isInt(p);
  if (d === 0.75) return isInt(p);
  // Sub-beat values sit on their own grid and never cross a beat.
  return isInt(p / d) && Math.floor(p + EPS) === Math.floor(p + d - EPS);
}

/** Greedy largest-first: a quarter on a beat stays a quarter, never 8th+16th+16th. */
export function splitDuration(start: number, beats: number, bpm: number, rest = false): Piece[] {
  const out: Piece[] = [];
  let p = start;
  let left = beats;
  while (left > EPS) {
    const v = NOTE_VALUES.find(([d]) => d <= left + EPS && fits(p, d, bpm, rest)) ?? NOTE_VALUES[7];
    out.push({ start: p, beats: v[0], code: v[1], dots: v[2] });
    p += v[0];
    left -= v[0];
  }
  return out;
}
