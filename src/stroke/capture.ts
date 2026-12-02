import type { StrokePoint } from './convert';

export type CaptureHandlers = {
  onMove: (points: StrokePoint[]) => void;
  /** `alt`: Alt was held at any point during the stroke. */
  onEnd: (points: StrokePoint[], alt: boolean) => void;
};

/** Pointer events on `el` -> stroke points in el's coordinate space. */
export function captureStrokes(el: HTMLElement, h: CaptureHandlers) {
  let points: StrokePoint[] | null = null;
  let alt = false;
  const add = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const coalesced = e.getCoalescedEvents?.() ?? [];
    for (const ce of coalesced.length ? coalesced : [e])
      points!.push({ x: ce.clientX - r.left, y: ce.clientY - r.top, t: ce.timeStamp });
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    points = [];
    alt = e.altKey;
    add(e);
    h.onMove(points);
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!points) return;
    alt ||= e.altKey;
    add(e);
    h.onMove(points);
  });
  const end = (e: PointerEvent) => {
    if (!points) return;
    const done = points;
    points = null;
    h.onEnd(done, alt || e.altKey);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
