export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Pitch = { step: Step; alter: -1 | 0 | 1; octave: number };

/** start/duration in beats (quarter notes). Empty pitches = rest. */
export type NoteEvent = {
  id: string;
  start: number;
  duration: number;
  pitches: Pitch[];
  tieToNext?: boolean;
};

export type InkStroke = { id: string; points: { x: number; y: number }[] };

export type Part = {
  id: string;
  name: string;
  events: NoteEvent[];
  ink: InkStroke[];
  /** Whole layer (notes + ink) visible. */
  visible: boolean;
  inkVisible: boolean;
};

export type Score = {
  key: string;
  timeSig: [number, number];
  measures: number;
  tempo: number;
  parts: Part[];
};
