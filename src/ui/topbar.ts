import { KEYS } from '../score/keys';
import type { Score } from '../score/types';

export type Tool = 'note' | 'ink';
export const GRIDS = [0.25, 0.5, 1];
export const GRID_LABEL: Record<number, string> = { 0.25: '1/16', 0.5: '1/8', 1: '1/4' };

export type UiState = {
  score: Score;
  tool: Tool;
  grid: number;
  active: number;
  playing: boolean;
};

export type TopbarActions = {
  setTool: (t: Tool) => void;
  cycleGrid: () => void;
  setKey: (k: string) => void;
  setTempo: (bpm: number) => void;
  togglePlay: () => void;
  setActive: (i: number) => void;
  toggleVisible: (i: number) => void;
  toggleInk: (i: number) => void;
  toggleHelp: () => void;
};

const opt = (on: boolean) => (on ? 'on' : '');

/** Thin bar of text readouts. Re-rendered from state on every change. */
export function renderTopbar(el: HTMLElement, s: UiState, a: TopbarActions) {
  el.innerHTML = `
    <span class="brand">Score Canvas</span>
    <span class="group"><span class="label">tool</span>
      <button data-tool="note" class="${opt(s.tool === 'note')}">Note <kbd>N</kbd></button>
      <button data-tool="ink" class="${opt(s.tool === 'ink')}">Ink <kbd>I</kbd></button></span>
    <span class="group"><span class="label">grid</span>
      <button data-grid>${GRID_LABEL[s.grid]} <kbd>G</kbd></button></span>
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
          <button data-ink="${i}" class="meta ${p.inkVisible ? '' : 'off'}">ink ${p.inkVisible ? 'on' : 'off'}</button>
        </span>`,
      )
      .join('')}</span>
    <button data-help class="help-btn">?</button>`;

  el.onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.tool) a.setTool(d.tool as Tool);
    else if ('grid' in d) a.cycleGrid();
    else if ('play' in d) a.togglePlay();
    else if (d.active) a.setActive(+d.active);
    else if (d.visible) a.toggleVisible(+d.visible);
    else if (d.ink) a.toggleInk(+d.ink);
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
  ['N', 'note pen'],
  ['I', 'ink pen'],
  ['1 / 2', 'active part'],
  ['G', 'grid step'],
  ['Alt + draw', 'chromatic snapping'],
  ['H', 'hide/show ink of active part'],
  ['Space', 'play / stop'],
  ['⌘Z / ⇧⌘Z', 'undo / redo'],
  ['?', 'this overlay'],
  ['—', ''],
  ['line', 'melody'],
  ['vertical', 'chord (3rds)'],
  ['click', 'single note'],
  ['scribble', 'erase'],
];

export function renderHelp(el: HTMLElement) {
  el.innerHTML = `<dl>${HELP.map(([k, v]) => (k === '—' ? '<hr />' : `<dt>${k}</dt><dd>${v}</dd>`)).join('')}</dl>`;
}
