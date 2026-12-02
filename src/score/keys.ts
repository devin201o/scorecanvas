import type { Pitch, Step } from './types';

export const STEPS: Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SEMIS = [0, 2, 4, 5, 7, 9, 11];

/** Major keys by number of sharps (+) / flats (-). */
export const KEY_FIFTHS: Record<string, number> = {
  Cb: -7,
  Gb: -6,
  Db: -5,
  Ab: -4,
  Eb: -3,
  Bb: -2,
  F: -1,
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  'F#': 6,
  'C#': 7,
};
export const KEYS = Object.keys(KEY_FIFTHS).sort((a, b) => KEY_FIFTHS[a] - KEY_FIFTHS[b]);

const SHARP_ORDER: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

/** The alteration a key signature applies to a letter. */
export function keyAlter(key: string, step: Step): -1 | 0 | 1 {
  const f = KEY_FIFTHS[key] ?? 0;
  if (f > 0) return SHARP_ORDER.slice(0, f).includes(step) ? 1 : 0;
  if (f < 0) return [...SHARP_ORDER].reverse().slice(0, -f).includes(step) ? -1 : 0;
  return 0;
}

/** Diatonic index: octave * 7 + letter index (C4 = 28). */
export const diatonic = (p: Pitch) => p.octave * 7 + STEPS.indexOf(p.step);

export function fromDiatonic(d: number, key: string): Pitch {
  const step = STEPS[((d % 7) + 7) % 7];
  return { step, alter: keyAlter(key, step), octave: Math.floor(d / 7) };
}

export const midi = (p: Pitch) => 12 * (p.octave + 1) + SEMIS[STEPS.indexOf(p.step)] + p.alter;

/** Spell a MIDI number, preferring the key's own scale tones, then sharps (or flats in flat keys). */
export function fromMidi(m: number, key: string): Pitch {
  const flatKey = (KEY_FIFTHS[key] ?? 0) < 0;
  let alt: Pitch | null = null;
  const oct = Math.floor(m / 12) - 1;
  for (let d = (oct - 1) * 7; d < (oct + 2) * 7; d++) {
    const inKey = fromDiatonic(d, key);
    if (midi(inKey) === m) return inKey;
    for (const alter of [0, flatKey ? -1 : 1] as const) {
      const p = { ...inKey, alter };
      if (midi(p) === m && (!alt || alter === 0)) alt = p;
    }
  }
  return alt!;
}

export const samePitches = (a: Pitch[], b: Pitch[]) =>
  a.length === b.length && a.every((p, i) => midi(p) === midi(b[i]));

export const pitchName = (p: Pitch) =>
  `${p.step}${p.alter === 1 ? '#' : p.alter === -1 ? 'b' : ''}${p.octave}`;
