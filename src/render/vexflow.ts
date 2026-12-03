import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow';
import type { Pitch, Score } from '../score/types';
import { splitDuration } from './durations';
import { type Layout, beatToX } from './layout';
import { SELECT_COLOR } from './overlay';

const vfKey = (p: Pitch) =>
  `${p.step.toLowerCase()}${p.alter === 1 ? '#' : p.alter === -1 ? 'b' : ''}/${p.octave}`;

const HEAD_INSET = 4; // notehead sits slightly right of its beat line

/** Score -> SVG. Derived entirely from the model; notes are pinned to the shared layout. */
export function renderScore(
  el: HTMLDivElement,
  score: Score,
  l: Layout,
  active: number,
  selected: Set<string> = new Set(),
) {
  el.innerHTML = '';
  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(l.width, l.height);
  const ctx = renderer.getContext();
  ctx.setFillStyle('#fff').setStrokeStyle('#fff');

  /** Per row: the first stave of each part, for the brace. */
  const rowStaves: Stave[][] = l.rows.map(() => []);
  score.parts.forEach((part, pi) => {
    const group = ctx.openGroup() as SVGGElement;
    group.setAttribute('class', `part ${pi === active ? 'active' : 'inactive'}`);
    const chain: { note: StaveNote; tie: boolean; row: number }[] = [];

    l.measures.forEach((meas, m) => {
      const stave = new Stave(meas.x, l.rows[meas.row].staves[pi].y, meas.end - meas.x);
      const rowStart = m === 0 || l.measures[m - 1].row !== meas.row;
      if (rowStart) stave.addClef('treble').addKeySignature(score.key);
      if (m === 0) stave.addTimeSignature(`${score.timeSig[0]}/${score.timeSig[1]}`);
      stave.setContext(ctx).draw();
      if (rowStart) rowStaves[meas.row].push(stave);
      if (!part.visible) return;

      const m0 = m * l.beatsPerMeasure;
      const notes: StaveNote[] = [];
      const targets: number[] = [];
      for (const ev of part.events.filter(
        (e) => e.start >= m0 - 1e-6 && e.start < m0 + l.beatsPerMeasure - 1e-6,
      )) {
        const rest = ev.pitches.length === 0;
        const pieces = splitDuration(ev.start - m0, ev.duration, l.beatsPerMeasure, rest);
        pieces.forEach((pc, i) => {
          const note = new StaveNote({
            keys: rest ? ['b/4'] : ev.pitches.map(vfKey),
            duration: pc.code,
            dots: pc.dots,
            type: rest ? 'r' : undefined,
            autoStem: true,
          });
          if (pc.dots) Dot.buildAndAttach([note], { all: true });
          if (pi === active && selected.has(ev.id))
            note.setStyle({ fillStyle: SELECT_COLOR, strokeStyle: SELECT_COLOR });
          notes.push(note);
          targets.push(beatToX(l, m0 + pc.start) + HEAD_INSET);
          const tie = !rest && (i < pieces.length - 1 || !!ev.tieToNext);
          chain.push({ note, tie, row: meas.row });
        });
      }
      if (!notes.length) return;

      const voice = new Voice({ numBeats: score.timeSig[0], beatValue: score.timeSig[1] })
        .setMode(Voice.Mode.SOFT)
        .addTickables(notes);
      Accidental.applyAccidentals([voice], score.key);
      const beams = Beam.generateBeams(notes, { groups: [new Fraction(1, 4)] });
      new Formatter().joinVoices([voice]).format([voice], meas.end - meas.noteX);
      notes.forEach((n) => n.setStave(stave));
      // Pin each note to its beat position from our layout (not VexFlow's spacing).
      notes.forEach((n, i) => {
        const tc = n.getTickContext();
        tc.setX(tc.getX() + targets[i] - n.getAbsoluteX());
      });
      voice.draw(ctx, stave);
      beams.forEach((b) => b.setContext(ctx).draw());
    });

    chain.forEach(({ note, tie, row }, i) => {
      const next = chain[i + 1];
      if (!tie || !next) return;
      const idx = note.getKeys().map((_, k) => k);
      const draw = (firstNote: StaveNote | null, lastNote: StaveNote | null) =>
        new StaveTie({ firstNote, lastNote, firstIndexes: idx, lastIndexes: idx })
          .setContext(ctx)
          .draw();
      // Across a line break: half a tie out to the row end, half in from the next row start.
      if (next.row === row) draw(note, next.note);
      else {
        draw(note, null);
        draw(null, next.note);
      }
    });
    ctx.closeGroup();
  });

  for (const staves of rowStaves) {
    if (staves.length < 2) continue;
    const [top, bottom] = [staves[0], staves[staves.length - 1]];
    new StaveConnector(top, bottom).setType('brace').setContext(ctx).draw();
    new StaveConnector(top, bottom).setType('singleLeft').setContext(ctx).draw();
  }
}
