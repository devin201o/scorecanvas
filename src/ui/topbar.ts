import { KEYS } from '../score/keys';
import type { RegionOp } from '../transforms/region';
import type { Score } from '../score/types';

export const GRIDS = [0.25, 0.5, 1];
export const BARS = [4, 8, 12, 16];
export const GRID_LABEL: Record<number, string> = { 0.25: '1/16', 0.5: '1/8', 1: '1/4' };

export type UiState = {
  score: Score;
  grid: number;
  streamline: boolean;
  active: number;
  playing: boolean;
};

export type TopbarActions = {
  cycleGrid: () => void;
  cycleBars: () => void;
  toggleStreamline: () => void;
  setKey: (k: string) => void;
  setTempo: (bpm: number) => void;
  togglePlay: () => void;
  setActive: (i: number) => void;
  toggleVisible: (i: number) => void;
  toggleHelp: () => void;
};

const opt = (on: boolean) => (on ? 'on' : '');

/** Thin bar of text readouts. Re-rendered from state on every change. */
export function renderTopbar(el: HTMLElement, s: UiState, a: TopbarActions) {
  el.innerHTML = `
    <span class="brand">Score Canvas</span>
    <span class="group"><span class="label">pen</span>
      <button data-pen class="${opt(s.streamline)}">${s.streamline ? 'streamline' : 'raw'} <kbd>S</kbd></button></span>
    <span class="group"><span class="label">grid</span>
      <button data-grid>${GRID_LABEL[s.grid]} <kbd>G</kbd></button></span>
    <span class="group"><span class="label">bars</span>
      <button data-bars>${s.score.measures} <kbd>B</kbd></button></span>
    <span class="group"><span class="label">key</span>
      <select data-key>${KEYS.map((k) => `<option ${k === s.score.key ? 'selected' : ''}>${k}</option>`).join('')}</select></span>
    <span class="group"><span class="label">tempo</span>
      <input data-tempo type="number" min="30" max="300" value="${s.score.tempo}" /></span>
    <span class="group"><button data-play class="${opt(s.playing)}">${s.playing ? '■ stop' : '▶ play'} <kbd>␣</kbd></button></span>
    <span class="group layers">${s.score.parts
      .map(
        (p, i) => `<span class="layer ${opt(i === s.active)}">
          <button data-active="${i}" class="${opt(i === s.active)}">${i + 1} ${p.name}</button>
          <button data-visible="${i}" class="meta ${p.visible ? '' : 'off'}">${p.visible ? 'shown' : 'hidden'}</button>
        </span>`,
      )
      .join('')}</span>
    <button data-help class="help-btn">?</button>`;

  el.onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset;
    if ('grid' in d) a.cycleGrid();
    else if ('bars' in d) a.cycleBars();
    else if ('pen' in d) a.toggleStreamline();
    else if ('play' in d) a.togglePlay();
    else if (d.active) a.setActive(+d.active);
    else if (d.visible) a.toggleVisible(+d.visible);
    else if ('help' in d) a.toggleHelp();
    b.blur(); // keep Space for playback, not button activation
  };
  el.querySelector<HTMLSelectElement>('[data-key]')!.onchange = (e) =>
    a.setKey((e.target as HTMLSelectElement).value);
  el.querySelector<HTMLInputElement>('[data-tempo]')!.onchange = (e) => {
    const v = +(e.target as HTMLInputElement).value;
    if (v >= 30 && v <= 300) a.setTempo(v);
  };
}

export const HELP = [
  ['1 / 2', 'active part'],
  ['S', 'streamline pen (musical cleanup)'],
  ['G', 'grid step'],
  ['B', 'number of bars'],
  ['Alt + draw', 'chromatic snapping'],
  ['Shift + drag', 'select notes (rectangle)'],
  ['right-click', 'radial menu: pen, grid, bars, key, play'],
  ['Space', 'play / stop'],
  ['⌘Z / ⇧⌘Z', 'undo / redo'],
  ['?', 'this overlay'],
  ['—', ''],
  ['line', 'melody'],
  ['vertical', 'chord (3rds)'],
  ['click', 'single note'],
  ['scribble', 'erase'],
  ['—', ''],
  ['↑ / ↓', 'selection: scale step'],
  ['⇧↑ / ⇧↓', 'selection: octave'],
  ['R / I', 'selection: reverse / invert'],
  ['Enter', 'selection: streamline'],
  ['D', 'selection: duplicate after'],
  ['Del', 'selection: delete'],
  ['Esc', 'clear selection'],
];

const SELECTION_OPS: [RegionOp, string, string][] = [
  ['up', '↑', 'step up'],
  ['down', '↓', 'step down'],
  ['octaveUp', '⇧↑', 'octave up'],
  ['octaveDown', '⇧↓', 'octave down'],
  ['reverse', 'R', 'reverse'],
  ['invert', 'I', 'invert'],
  ['streamline', '⏎', 'streamline'],
  ['duplicate', 'D', 'duplicate'],
  ['delete', '⌫', 'delete'],
];

/** Floating actions for the selection, placed just above its first box (or hidden). */
export function renderSelectionMenu(
  el: HTMLElement,
  at: { x0: number; y0: number } | null,
  apply: (op: RegionOp) => void,
  clear: () => void,
) {
  el.hidden = !at;
  if (!at) return;
  el.style.top = `${Math.max(0, at.y0 - 36)}px`;
  el.innerHTML =
    SELECTION_OPS.map(
      ([op, k, label]) =>
        `<button data-op="${op}" title="${label}">${label} <kbd>${k}</kbd></button>`,
    ).join('') + `<button data-clear title="clear selection">✕ <kbd>Esc</kbd></button>`;
  // Keep the menu inside the score: shift it left when the selection is near the right edge.
  const room = (el.parentElement?.clientWidth ?? Infinity) - el.offsetWidth;
  el.style.left = `${Math.max(0, Math.min(at.x0, room))}px`;
  el.onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    b.blur();
    if (b.dataset.op) apply(b.dataset.op as RegionOp);
    else if ('clear' in b.dataset) clear();
  };
}

export function renderHelp(el: HTMLElement) {
  el.innerHTML = `<dl>${HELP.map(([k, v]) => (k === '—' ? '<hr />' : `<dt>${k}</dt><dd>${v}</dd>`)).join('')}</dl>`;
}
