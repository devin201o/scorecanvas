import './style.css';
import { Player } from './audio/player';
import { History } from './score/history';
import { beatsPerMeasure, emptyScore, totalBeats } from './score/model';
import { normalize, replaceRange } from './score/ops';
import { beatToRow, beatToX, computeLayout } from './render/layout';
import { Overlay } from './render/overlay';
import { renderScore } from './render/vexflow';
import { captureStrokes } from './stroke/capture';
import { strokeToEdit } from './stroke/convert';
import { marqueeToRange, rangeBoxes } from './stroke/select';
import { type RegionOp, applyRegion, selectNotes } from './transforms/region';
import { streamline } from './transforms/streamline';
import { KEYS } from './score/keys';
import { type RadialItem, RadialMenu } from './ui/radial';
import {
  BARS,
  GRID_LABEL,
  GRIDS,
  renderHelp,
  renderSelectionMenu,
  renderTopbar,
  type UiState,
} from './ui/topbar';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const scoreEl = $<HTMLDivElement>('#score');
const canvas = $<HTMLCanvasElement>('#overlay');
const topbar = $('#topbar');
const help = $('#help');
const selMenu = $('#selmenu');
const radial = new RadialMenu($('#radial'));

const state: UiState = {
  score: emptyScore(),
  grid: 0.5,
  streamline: false,
  active: 0,
  playing: false,
};
const history = new History();
/** Selected note ids in the active part (Shift + drag); null when nothing is selected. */
let selection: Set<string> | null = null;
const STAGE_MARGIN = 24; // #stage margin in style.css
/** Bars wrap onto new rows to fit the window; the stage shrinks to the score and is centred. */
const fitLayout = () =>
  computeLayout(state.score, document.documentElement.clientWidth - 2 * STAGE_MARGIN);
let layout = fitLayout();
const overlay = new Overlay(canvas);
const player = new Player();
renderHelp(help);

/** Rebuild the layout when the bar count or the available width changes. */
function relayout() {
  layout = fitLayout();
  overlay.resize(layout.width, layout.height);
}
relayout();
window.addEventListener('resize', () => {
  const next = fitLayout();
  if (next.rows.length === layout.rows.length && next.width === layout.width) return;
  relayout();
  render();
});

/** Record an undo snapshot, mutate the score, re-render. */
function commit(mutate: () => void) {
  history.push(state.score);
  mutate();
  render();
}

function render() {
  const { score, active } = state;
  if (layout.measures.length !== score.measures) relayout();
  // Drop ids that no longer exist (undo, bar count changes, overwritten notes).
  const notes = score.parts[active].events.filter((e) => e.pitches.length);
  const picked = notes.filter((e) => selection?.has(e.id));
  selection = picked.length ? new Set(picked.map((e) => e.id)) : null;
  renderScore(scoreEl, score, layout, active, selection ?? undefined);
  overlay.selection = picked.length
    ? rangeBoxes(
        layout,
        active,
        Math.min(...picked.map((e) => e.start)),
        Math.max(...picked.map((e) => e.start + e.duration)),
      )
    : [];
  overlay.invalidate();
  renderTopbar(topbar, state, actions);
  renderSelectionMenu(
    selMenu,
    overlay.selection[0] ?? null,
    actions.applyOp,
    actions.clearSelection,
  );
}

function setSelection(ids: Set<string> | null) {
  selection = ids?.size ? ids : null;
  render();
}

const actions = {
  applyOp(op: RegionOp) {
    if (!selection) return;
    const ids = selection;
    const s = state.score;
    const part = s.parts[state.active];
    commit(() => {
      const r = applyRegion(op, part.events, ids, {
        key: s.key,
        beatsPerMeasure: beatsPerMeasure(s),
        totalBeats: totalBeats(s),
        other: s.parts[1 - state.active].events,
        grid: state.grid,
      });
      part.events = r.events;
      selection = r.selected;
    });
  },
  clearSelection() {
    setSelection(null);
  },
  setStreamline(on: boolean) {
    state.streamline = on;
    render();
  },
  toggleStreamline() {
    actions.setStreamline(!state.streamline);
  },
  setGrid(g: number) {
    state.grid = g;
    render();
  },
  cycleGrid() {
    actions.setGrid(GRIDS[(GRIDS.indexOf(state.grid) + 1) % GRIDS.length]);
  },
  setBars(n: number) {
    const s = state.score;
    if (n === s.measures) return;
    if (player.playing) player.stop();
    commit(() => {
      s.measures = n;
      for (const p of s.parts) p.events = normalize(p.events, totalBeats(s), beatsPerMeasure(s));
    });
  },
  cycleBars() {
    actions.setBars(BARS[(BARS.indexOf(state.score.measures) + 1) % BARS.length]);
  },
  setKey(k: string) {
    commit(() => (state.score.key = k));
  },
  setTempo(bpm: number) {
    commit(() => (state.score.tempo = bpm));
  },
  togglePlay() {
    if (player.playing) player.stop();
    else {
      void player.play(state.score).then(() => {
        state.playing = true;
        render();
        tickPlayhead();
      });
    }
  },
  setActive(i: number) {
    state.active = i;
    selection = null;
    render();
  },
  toggleVisible(i: number) {
    commit(() => (state.score.parts[i].visible = !state.score.parts[i].visible));
  },
  toggleHelp() {
    help.hidden = !help.hidden;
  },
};

player.onStop = () => {
  state.playing = false;
  overlay.playhead = null;
  overlay.invalidate();
  render();
};

function tickPlayhead() {
  if (!player.playing) return;
  const beat = Math.min(Math.max(0, player.beat), layout.totalBeats - 1e-6);
  const row = layout.rows[beatToRow(layout, beat)];
  const x = player.beat >= layout.totalBeats ? layout.measures.at(-1)!.end : beatToX(layout, beat);
  if (overlay.playhead?.y0 !== row.top) {
    // New row: scroll it into view if it is off screen.
    const r = canvas.getBoundingClientRect();
    if (r.top + row.top < 0 || r.top + row.bottom > innerHeight)
      scrollBy({ top: r.top + row.top - 24, behavior: 'smooth' });
  }
  overlay.playhead = { x, y0: row.top, y1: row.bottom };
  overlay.invalidate();
  requestAnimationFrame(tickPlayhead);
}

const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
});

captureStrokes(canvas, {
  onOutsideClick() {
    if (selection) actions.clearSelection();
  },
  onMove(points, { shift }) {
    if (shift) overlay.marquee = boxOf(points[0], points[points.length - 1]);
    else overlay.live = points;
    overlay.invalidate();
  },
  onEnd(points, { alt, shift }) {
    overlay.live = null;
    overlay.marquee = null;
    overlay.invalidate();
    // Shift + drag: select the notes in the rectangle (a Shift + click clears the selection).
    if (shift) {
      const [a, b] = [points[0], points[points.length - 1]];
      if (Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4) return setSelection(null);
      const m = marqueeToRange(layout, state.active, a, b);
      const events = state.score.parts[state.active].events;
      return setSelection(selectNotes(events, m.from, m.to, m.lo, m.hi));
    }
    selection = null; // drawing replaces notes; start fresh
    const part = state.score.parts[state.active];
    const edit = strokeToEdit(points, {
      layout,
      part: state.active,
      key: state.score.key,
      grid: state.grid,
      chromatic: alt,
    });
    overlay.fadeOut(points);
    if (!edit) return;
    const s = state.score;
    if (state.streamline && edit.kind === 'notes')
      edit.events = streamline(edit.events, {
        key: s.key,
        beatsPerMeasure: beatsPerMeasure(s),
        totalBeats: totalBeats(s),
        other: s.parts[1 - state.active].events,
        subdivide: state.grid < 1,
        sixteenths: state.grid < 0.5,
      });
    commit(() => {
      part.events = replaceRange(
        part.events,
        edit.from,
        edit.to,
        edit.events,
        totalBeats(s),
        beatsPerMeasure(s),
      );
    });
  },
});

/** The radial menu's rings, built from the current state each time it opens. */
function radialItems(): RadialItem[] {
  const s = state.score;
  return [
    {
      label: 'raw',
      hint: 'pen',
      active: !state.streamline,
      run: () => actions.setStreamline(false),
    },
    {
      label: 'streamline',
      hint: 'pen',
      active: state.streamline,
      run: () => actions.setStreamline(true),
    },
    {
      label: 'grid',
      hint: GRID_LABEL[state.grid],
      children: () =>
        GRIDS.map((g) => ({
          label: GRID_LABEL[g],
          active: g === state.grid,
          run: () => actions.setGrid(g),
        })),
    },
    {
      label: 'bars',
      hint: String(s.measures),
      children: () =>
        BARS.map((n) => ({
          label: String(n),
          active: n === s.measures,
          run: () => actions.setBars(n),
        })),
    },
    {
      label: 'key',
      hint: s.key,
      children: () =>
        KEYS.map((k) => ({ label: k, active: k === s.key, run: () => actions.setKey(k) })),
    },
    {
      label: player.playing ? 'stop' : 'play',
      hint: `${s.tempo} bpm`,
      run: () => actions.togglePlay(),
    },
  ];
}

const isTextField = (t: EventTarget | null) =>
  !!(t as Element | null)?.closest?.('input, select, textarea');
// Right-click opens the radial menu instead of the browser's context menu (kept in text fields).
window.addEventListener('contextmenu', (e) => {
  if (!isTextField(e.target)) e.preventDefault();
});
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 2 || isTextField(e.target)) return;
  e.preventDefault();
  radial.open(e.clientX, e.clientY, radialItems);
});

function undoRedo(redo: boolean) {
  const next = redo ? history.redo(state.score) : history.undo(state.score);
  if (!next) return;
  state.score = next;
  render();
}

window.addEventListener('keydown', (e) => {
  if ((e.target as Element).matches?.('input, select, textarea')) return;
  if (radial.isOpen) {
    if (e.key === 'Escape') radial.close();
    return;
  }
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoRedo(e.shiftKey);
    return;
  }
  if (mod || e.altKey) return;
  if (selection) {
    const op = (
      {
        ArrowUp: e.shiftKey ? 'octaveUp' : 'up',
        ArrowDown: e.shiftKey ? 'octaveDown' : 'down',
        r: 'reverse',
        R: 'reverse',
        i: 'invert',
        I: 'invert',
        Enter: 'streamline',
        d: 'duplicate',
        D: 'duplicate',
        Delete: 'delete',
        Backspace: 'delete',
      } as Record<string, RegionOp>
    )[e.key];
    if (op) {
      e.preventDefault();
      return actions.applyOp(op);
    }
    if (e.key === 'Escape') {
      help.hidden = true;
      return actions.clearSelection();
    }
  }
  switch (e.key) {
    case '1':
    case '2':
      return actions.setActive(+e.key - 1);
    case 's':
    case 'S':
      return actions.toggleStreamline();
    case 'g':
    case 'G':
      return actions.cycleGrid();
    case 'b':
    case 'B':
      return actions.cycleBars();
    case '?':
      return actions.toggleHelp();
    case 'Escape':
      help.hidden = true;
      return;
    case ' ':
      e.preventDefault();
      return actions.togglePlay();
  }
});

render();
// VexFlow's music fonts load asynchronously; redraw once they are in.
void document.fonts.ready.then(render);
