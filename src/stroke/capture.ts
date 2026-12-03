import type { StrokePoint } from './convert';

/** alt: held at any point during the stroke. shift: held when the stroke began (selection). */
export type StrokeMods = { alt: boolean; shift: boolean };

export type CaptureHandlers = {
  onMove: (points: StrokePoint[], mods: StrokeMods) => void;
  onEnd: (points: StrokePoint[], mods: StrokeMods) => void;
  /** A plain press on empty page space outside `el` (not on a control). */
  onOutsideClick?: () => void;
};

/** Page areas whose presses belong to their own controls, never to strokes. */
const CONTROLS = 'button, input, select, textarea, #topbar, #selmenu, #help';

/**
 * Pointer events on `el` -> stroke points in el's coordinate space.
 * A Shift press anywhere else on the page also starts a stroke (a selection rectangle may begin
 * in the margins); a plain press there reports onOutsideClick.
 */
export function captureStrokes(el: HTMLElement, h: CaptureHandlers) {
  let points: StrokePoint[] | null = null;
  let alt = false;
  let shift = false;
  const add = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const coalesced = e.getCoalescedEvents?.() ?? [];
    for (const ce of coalesced.length ? coalesced : [e])
      points!.push({ x: ce.clientX - r.left, y: ce.clientY - r.top, t: ce.timeStamp });
  };

  const begin = (e: PointerEvent) => {
    points = [];
    alt = e.altKey;
    shift = e.shiftKey;
    add(e);
    h.onMove(points, { alt, shift });
    // Capture on el, so moves and the release arrive here even outside it.
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Not an active pointer (synthetic events): moves still reach el while over it.
    }
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0) begin(e);
  });
  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Element;
    if (e.button !== 0 || el.contains(target) || target.closest?.(CONTROLS)) return;
    if (e.shiftKey) {
      e.preventDefault();
      begin(e);
    } else h.onOutsideClick?.();
  });
  el.addEventListener('pointermove', (e) => {
    if (!points) return;
    alt ||= e.altKey;
    add(e);
    h.onMove(points, { alt, shift });
  });
  const end = (e: PointerEvent) => {
    if (!points) return;
    const done = points;
    points = null;
    h.onEnd(done, { alt: alt || e.altKey, shift });
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
