import * as Tone from 'tone';
import { pitchName, samePitches } from '../score/keys';
import { beatsPerMeasure, totalBeats } from '../score/model';
import type { NoteEvent, Score } from '../score/types';

const VOICES = ['triangle', 'sine'] as const;

/** Join tied events into single sounding notes. */
function sounding(events: NoteEvent[]): NoteEvent[] {
  const out: NoteEvent[] = [];
  let prevTied = false;
  for (const e of events) {
    if (!e.pitches.length) {
      prevTied = false;
      continue;
    }
    const last = out[out.length - 1];
    if (
      prevTied &&
      last &&
      samePitches(last.pitches, e.pitches) &&
      Math.abs(last.start + last.duration - e.start) < 1e-6
    )
      last.duration += e.duration;
    else out.push({ ...e });
    prevTied = !!e.tieToNext;
  }
  return out;
}

/** Accent by position in the bar: downbeat, mid-bar, other beats, off-beats. */
function velocity(start: number, bpm: number): number {
  const rel = start - Math.floor(start / bpm + 1e-6) * bpm;
  if (rel < 1e-6) return 1;
  const onBeat = Math.abs(rel - Math.round(rel)) < 1e-6;
  if (onBeat && bpm % 2 === 0 && Math.abs(rel - bpm / 2) < 1e-6) return 0.85;
  return onBeat ? 0.72 : 0.6;
}

/** One synth per part; plays the whole score from the start. */
export class Player {
  private synths: Tone.PolySynth[] = [];
  private transport = Tone.getTransport();
  private tempo = 100;
  playing = false;
  onStop: () => void = () => {};

  async play(score: Score) {
    await Tone.start();
    this.stop();
    this.tempo = score.tempo;
    const spb = 60 / score.tempo;
    const bpm = beatsPerMeasure(score);
    score.parts.forEach((part, i) => {
      this.synths[i] ??= new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: VOICES[i % VOICES.length] },
        envelope: { attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.3 },
        volume: -12,
      }).toDestination();
      if (!part.visible) return;
      for (const e of sounding(part.events)) {
        this.transport.schedule((time) => {
          this.synths[i].triggerAttackRelease(
            e.pitches.map(pitchName),
            e.duration * spb * 0.95,
            time,
            velocity(e.start, bpm),
          );
        }, e.start * spb);
      }
    });
    this.transport.schedule(
      () => Tone.getDraw().schedule(() => this.stop(), Tone.now()),
      totalBeats(score) * spb,
    );
    this.transport.start('+0.05');
    this.playing = true;
  }

  stop() {
    const was = this.playing;
    this.transport.stop();
    this.transport.cancel();
    this.synths.forEach((s) => s.releaseAll());
    this.playing = false;
    if (was) this.onStop();
  }

  /** Current position in beats. */
  get beat() {
    return this.transport.seconds * (this.tempo / 60);
  }
}
