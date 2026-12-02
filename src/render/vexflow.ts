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

const vfKey = (p: Pitch) =>
  `${p.step.toLowerCase()}${p.alter === 1 ? '#' : p.alter === -1 ? 'b' : ''}/${p.octave}`;

const HEAD_INSET = 4; // notehead sits slightly right of its beat line

/** Score -> SVG. Derived entirely from the model; notes are pinned to the shared layout. */
export function renderScore(el: HTMLDivElement, score: Score, l: Layout, active: number) {
  el.innerHTML = '';
  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(l.width, l.height);
  const ctx = renderer.getContext();
  ctx.setFillStyle('#fff').setStrokeStyle('#fff');

  const firstStaves: Stave[] = [];
  score.parts.forEach((part, pi) => {
    const group = ctx.openGroup() as SVGGElement;
    group.setAttribute('class', `part ${pi === active ? 'active' : 'inactive'}`);
    const chain: { note: StaveNote; tie: boolean }[] = [];

    l.measures.forEach((meas, m) => {
      const stave = new Stave(meas.x, l.staves[pi].y, meas.end - meas.x);
      if (m === 0)
        stave
          .addClef('treble')
          .addKeySignature(score.key)
          .addTimeSignature(`${score.timeSig[0]}/${score.timeSig[1]}`);
      stave.setContext(ctx).draw();
      if (m === 0) firstStaves.push(stave);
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
          notes.push(note);
          targets.push(beatToX(l, m0 + pc.start) + HEAD_INSET);
          if (!rest) chain.push({ note, tie: i < pieces.length - 1 || !!ev.tieToNext });
          else chain.push({ note, tie: false });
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

    chain.forEach(({ note, tie }, i) => {
      const next = chain[i + 1]?.note;
      if (!tie || !next) return;
      const idx = note.getKeys().map((_, k) => k);
      new StaveTie({ firstNote: note, lastNote: next, firstIndexes: idx, lastIndexes: idx })
        .setContext(ctx)
        .draw();
    });
    ctx.closeGroup();
  });

  if (firstStaves.length > 1) {
    const [top, bottom] = [firstStaves[0], firstStaves[firstStaves.length - 1]];
    new StaveConnector(top, bottom).setType('brace').setContext(ctx).draw();
    new StaveConnector(top, bottom).setType('singleLeft').setContext(ctx).draw();
  }
}
