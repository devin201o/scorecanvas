import './style.css';
import { Player } from './audio/player';
import { History } from './score/history';
import { beatsPerMeasure, emptyScore, id, totalBeats } from './score/model';
import { replaceRange } from './score/ops';
import { beatToX, computeLayout } from './render/layout';
import { Overlay } from './render/overlay';
import { renderScore } from './render/vexflow';
import { captureStrokes } from './stroke/capture';
import { strokeToEdit } from './stroke/convert';
import { GRIDS, renderHelp, renderTopbar, type Tool, type UiState } from './ui/topbar';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const scoreEl = $<HTMLDivElement>('#score');
const canvas = $<HTMLCanvasElement>('#overlay');
const topbar = $('#topbar');
const help = $('#help');

const state: UiState = { score: emptyScore(), tool: 'note', grid: 0.5, active: 0, playing: false };
const history = new History();
const layout = computeLayout(state.score);
const overlay = new Overlay(canvas);
const player = new Player();
overlay.resize(layout.width, layout.height);
overlay.playheadH = layout.height;
renderHelp(help);

/** Record an undo snapshot, mutate the score, re-render. */
function commit(mutate: () => void) {
  history.push(state.score);
  mutate();
  render();
}

function render() {
  const { score, active } = state;
  renderScore(scoreEl, score, layout, active);
  overlay.ink = score.parts.map((p, i) => ({
    strokes: p.visible && p.inkVisible ? p.ink : [],
    alpha: i === active ? 0.64 : 0.22,
  }));
  overlay.invalidate();
  renderTopbar(topbar, state, actions);
}

const actions = {
  setTool(t: Tool) {
    state.tool = t;
    render();
  },
  cycleGrid() {
    state.grid = GRIDS[(GRIDS.indexOf(state.grid) + 1) % GRIDS.length];
    render();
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
    render();
  },
  toggleVisible(i: number) {
    commit(() => (state.score.parts[i].visible = !state.score.parts[i].visible));
  },
  toggleInk(i: number) {
    commit(() => (state.score.parts[i].inkVisible = !state.score.parts[i].inkVisible));
  },
  toggleHelp() {
    help.hidden = !help.hidden;
  },
};

player.onStop = () => {
  state.playing = false;
  overlay.playheadX = null;
  overlay.invalidate();
  render();
};

function tickPlayhead() {
  if (!player.playing) return;
  overlay.playheadX = beatToX(layout, Math.min(Math.max(0, player.beat), layout.totalBeats - 1e-6));
  if (player.beat >= layout.totalBeats) overlay.playheadX = layout.measures.at(-1)!.end;
  overlay.invalidate();
  requestAnimationFrame(tickPlayhead);
}

captureStrokes(canvas, {
  onMove(points) {
    overlay.live = { points, dashed: state.tool === 'note' };
    overlay.invalidate();
  },
  onEnd(points, alt) {
    overlay.live = null;
    overlay.invalidate();
    const part = state.score.parts[state.active];
    if (state.tool === 'ink') {
      if (points.length > 1)
        commit(() => part.ink.push({ id: id('i'), points: points.map(({ x, y }) => ({ x, y })) }));
      return;
    }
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

function undoRedo(redo: boolean) {
  const next = redo ? history.redo(state.score) : history.undo(state.score);
  if (!next) return;
  state.score = next;
  render();
}

window.addEventListener('keydown', (e) => {
  if ((e.target as Element).matches?.('input, select, textarea')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoRedo(e.shiftKey);
    return;
  }
  if (mod || e.altKey) return;
  switch (e.key) {
    case 'n':
    case 'N':
      return actions.setTool('note');
    case 'i':
    case 'I':
      return actions.setTool('ink');
    case '1':
    case '2':
      return actions.setActive(+e.key - 1);
    case 'g':
    case 'G':
      return actions.cycleGrid();
    case 'h':
    case 'H':
      return actions.toggleInk(state.active);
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
