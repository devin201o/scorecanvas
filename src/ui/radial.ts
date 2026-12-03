/**
 * Radial (pie) menu, opened with a right-press.
 * Pick by flicking (hold the right button, move to a slice, release) or by clicking
 * (right-click, then left-click a slice). Slices with children open a sub-ring in place.
 *
 * The ring is built once per ring shown (so CSS transitions run); hovering only toggles classes.
 * Look and motion live in style.css (#radial).
 */

export type RadialItem = {
  label: string;
  /** Secondary text under the label, e.g. the current value. */
  hint?: string;
  /** Marks the current setting. */
  active?: boolean;
  run?: () => void;
  children?: () => RadialItem[];
};

const TAU = Math.PI * 2;
const DEAD = 34; // centre radius: no slice
const INNER = DEAD + 8; // slices start here
const GAP = 3; // px between slices (constant width, not angle)
const CLOSE_MS = 90; // matches the closing animation in style.css
const NS = 'http://www.w3.org/2000/svg';

/** Slice under (dx, dy) from the centre: 0 at the top, clockwise; -1 inside the dead zone. */
export function wedgeAt(dx: number, dy: number, n: number, dead = DEAD): number {
  if (Math.hypot(dx, dy) < dead) return -1;
  const a = (((Math.atan2(dx, -dy) % TAU) + TAU) % TAU) as number;
  const w = TAU / n;
  return Math.floor((a + w / 2) / w) % n;
}

const xy = (cx: number, cy: number, r: number, a: number): [number, number] => [
  cx + r * Math.sin(a),
  cy - r * Math.cos(a),
];
const pt = (p: [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** Annular sector centred on angle `mid`, `w` wide, with a constant pixel gap on each side. */
function sector(cx: number, cy: number, r0: number, r1: number, mid: number, w: number) {
  const [g0, g1] = [GAP / 2 / r0, GAP / 2 / r1];
  const [o0, o1] = [mid - w / 2 + g1, mid + w / 2 - g1];
  const [i0, i1] = [mid - w / 2 + g0, mid + w / 2 - g0];
  const large = o1 - o0 > Math.PI ? 1 : 0;
  return (
    `M ${pt(xy(cx, cy, r1, o0))} A ${r1} ${r1} 0 ${large} 1 ${pt(xy(cx, cy, r1, o1))} ` +
    `L ${pt(xy(cx, cy, r0, i1))} A ${r0} ${r0} 0 ${large} 0 ${pt(xy(cx, cy, r0, i0))} Z`
  );
}

/** Open arc (stroke only) at radius r, centred on `mid`, `w` wide. */
function arc(cx: number, cy: number, r: number, mid: number, w: number) {
  const [a0, a1] = [mid - w / 2, mid + w / 2];
  return `M ${pt(xy(cx, cy, r, a0))} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(xy(cx, cy, r, a1))}`;
}

export class RadialMenu {
  isOpen = false;
  private root: () => RadialItem[] = () => [];
  private items: RadialItem[] = [];
  private stack: RadialItem[][] = [];
  private cx = 0;
  private cy = 0;
  private r = 120;
  private hover = -1;
  private closeTimer = 0;
  private slices: SVGGElement[] = [];
  private centreText: SVGTextElement | null = null;
  private pointer: SVGPathElement | null = null;

  /** `el`: a full-window layer, shown while the menu is open, that takes every pointer event. */
  constructor(private el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.isOpen && this.move(e));
    window.addEventListener('pointerup', (e) => this.isOpen && this.up(e));
  }

  open(x: number, y: number, items: () => RadialItem[]) {
    clearTimeout(this.closeTimer);
    this.root = items;
    this.stack = [];
    this.cx = x;
    this.cy = y;
    this.isOpen = true;
    this.el.hidden = false;
    this.el.classList.remove('closing');
    this.show(items(), true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.add('closing');
    clearTimeout(this.closeTimer);
    this.closeTimer = window.setTimeout(() => {
      this.el.hidden = true;
      this.el.classList.remove('closing');
      this.el.replaceChildren();
    }, CLOSE_MS);
  }

  /** Up one ring, or close at the top. */
  back() {
    const prev = this.stack.pop();
    if (prev) this.show(prev);
    else this.close();
  }

  /** `opening`: play the open animation (only when the menu appears, not for a sub-ring). */
  private show(items: RadialItem[], opening = false) {
    this.items = items;
    this.r = items.length > 8 ? 158 : 124;
    // Keep the whole ring on screen.
    const m = this.r + 10;
    this.cx = Math.min(Math.max(this.cx, m), innerWidth - m);
    this.cy = Math.min(Math.max(this.cy, m), innerHeight - m);
    this.hover = -1;
    this.build(opening);
  }

  private indexAt(e: PointerEvent) {
    const [dx, dy] = [e.clientX - this.cx, e.clientY - this.cy];
    if (Math.hypot(dx, dy) > this.r + 48) return -1;
    return wedgeAt(dx, dy, this.items.length);
  }

  private pick(i: number) {
    const item = this.items[i];
    if (!item) return;
    if (item.children) {
      this.stack.push(this.items);
      this.show(item.children());
    } else {
      this.close();
      item.run?.();
    }
  }

  private move(e: PointerEvent) {
    const [dx, dy] = [e.clientX - this.cx, e.clientY - this.cy];
    // The pointer arc on the inner ring follows the cursor's direction.
    if (this.pointer) {
      const far = Math.hypot(dx, dy) >= DEAD;
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      this.pointer.style.transform = `rotate(${deg}deg)`;
      this.pointer.classList.toggle('shown', far);
    }
    const h = this.indexAt(e);
    if (h === this.hover) return;
    this.slices[this.hover]?.classList.remove('hover');
    this.hover = h;
    this.slices[h]?.classList.add('hover');
    if (this.centreText) this.centreText.textContent = this.centreLabel();
  }

  private centreLabel() {
    const item = this.items[this.hover];
    if (item) return item.label;
    return this.stack.length ? '‹ back' : '';
  }

  /** Releasing the right button over a slice picks it (flick); in the centre, the menu stays. */
  private up(e: PointerEvent) {
    if (e.button === 2 && this.hover >= 0) this.pick(this.hover);
  }

  private down(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation(); // never a stroke, a selection or an outside click
    if (e.button === 2) return this.open(e.clientX, e.clientY, this.root);
    if (e.button !== 0) return;
    const [dx, dy] = [e.clientX - this.cx, e.clientY - this.cy];
    if (Math.hypot(dx, dy) < DEAD) return this.back();
    const i = this.indexAt(e);
    if (i >= 0) this.pick(i);
    else this.close();
  }

  private build(opening: boolean) {
    const { cx, cy, r, items } = this;
    const n = items.length;
    const w = TAU / n;
    const el = <K extends keyof SVGElementTagNameMap>(
      tag: K,
      attrs: Record<string, string | number>,
      parent: Element,
      text?: string,
    ) => {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      if (text !== undefined) node.textContent = text;
      parent.appendChild(node);
      return node;
    };

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(innerWidth));
    svg.setAttribute('height', String(innerHeight));
    if (!opening) svg.classList.add('still');
    const origin = `${cx}px ${cy}px`;
    const ring = el('g', { class: 'ring' }, svg);
    ring.style.transformOrigin = origin;

    // Backplate: one soft disc behind the slices (shadow and frosted fill).
    el('circle', { cx, cy, r: r + 6, class: 'plate' }, ring);

    this.slices = items.map((item, i) => {
      const mid = i * w;
      const g = el('g', { class: `slice${item.active ? ' on' : ''}` }, ring);
      g.style.transformOrigin = origin;
      g.style.setProperty('--i', String(i));
      // Hover pushes the slice outward along its own direction.
      const [ux, uy] = [Math.sin(mid), -Math.cos(mid)];
      g.style.setProperty('--dx', `${(ux * 6).toFixed(1)}px`);
      g.style.setProperty('--dy', `${(uy * 6).toFixed(1)}px`);
      el('path', { d: sector(cx, cy, INNER, r, mid, w), class: 'wedge' }, g);
      if (item.active) el('path', { d: arc(cx, cy, r - 3, mid, w * 0.5), class: 'mark' }, g);
      const [lx, ly] = xy(cx, cy, (INNER + r) / 2 + 2, mid);
      const label = item.label + (item.children ? ' ›' : '');
      el('text', { x: lx, y: item.hint ? ly - 7 : ly, class: 'label' }, g, label);
      if (item.hint) el('text', { x: lx, y: ly + 9, class: 'hint' }, g, item.hint);
      return g;
    });

    // Centre: hovered item's name (or "back"), plus the pointer arc that tracks the cursor.
    el('circle', { cx, cy, r: DEAD, class: 'centre' }, ring);
    this.pointer = el('path', { d: arc(cx, cy, DEAD + 3, 0, 0.7), class: 'pointer' }, ring);
    this.pointer.style.transformOrigin = origin;
    this.centreText = el(
      'text',
      { x: cx, y: cy, class: 'centre-label' },
      ring,
      this.stack.length ? '‹ back' : '',
    );
    this.el.replaceChildren(svg);
  }
}
