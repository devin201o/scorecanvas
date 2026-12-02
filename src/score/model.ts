import type { Score } from './types';

let counter = 0;
export const id = (prefix = 'e') => `${prefix}${++counter}`;

export type ScoreSettings = Pick<Score, 'key' | 'timeSig' | 'measures' | 'tempo'>;

export const DEFAULT_SETTINGS: ScoreSettings = {
  key: 'C',
  timeSig: [4, 4],
  measures: 4,
  tempo: 100,
};

/** Beats (quarter notes) per measure. */
export const beatsPerMeasure = (s: Pick<Score, 'timeSig'>) => (s.timeSig[0] * 4) / s.timeSig[1];
export const totalBeats = (s: Pick<Score, 'timeSig' | 'measures'>) =>
  beatsPerMeasure(s) * s.measures;

export function emptyScore(settings: ScoreSettings = DEFAULT_SETTINGS): Score {
  const bpm = beatsPerMeasure(settings);
  const parts = [1, 2].map((n) => ({
    id: `p${n}`,
    name: `Part ${n}`,
    events: Array.from({ length: settings.measures }, (_, m) => ({
      id: id('r'),
      start: m * bpm,
      duration: bpm,
      pitches: [],
    })),
    ink: [],
    visible: true,
    inkVisible: true,
  }));
  return { ...settings, parts };
}
