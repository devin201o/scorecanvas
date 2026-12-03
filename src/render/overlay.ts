type Pt = { x: number; y: number };
const FADE_MS = 300;

/** Canvas layer over the score: the live stroke, fading converted strokes and the playhead. */
export class Overlay {
  live: Pt[] | null = null;
  /** Playhead: x, spanning y0..y1 (one row of staves); null when stopped. */
  playhead: { x: number; y0: number; y1: number } | null = null;
  private fades: { points: Pt[]; t0: number }[] = [];
  private ctx: CanvasRenderingContext2D;
  private dirty = true;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const loop = () => {
      if (this.dirty || this.fades.length) this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  resize(w: number, h: number) {
    const dpr = devicePixelRatio || 1;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
  }

  fadeOut(points: Pt[]) {
    this.fades.push({ points, t0: performance.now() });
  }

  private path(points: Pt[]) {
    const c = this.ctx;
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
  }

  private draw() {
    this.dirty = false;
    const c = this.ctx;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.lineCap = c.lineJoin = 'round';
    c.lineWidth = 1;

    const now = performance.now();
    this.fades = this.fades.filter((f) => now - f.t0 < FADE_MS);
    c.setLineDash([3, 3]);
    for (const f of this.fades) {
      c.strokeStyle = `rgba(255,255,255,${0.64 * (1 - (now - f.t0) / FADE_MS)})`;
      this.path(f.points);
    }
    if (this.live) {
      c.strokeStyle = '#fff';
      this.path(this.live);
    }
    c.setLineDash([]);

    if (this.playhead) {
      const { x, y0, y1 } = this.playhead;
      c.strokeStyle = '#fff';
      c.beginPath();
      c.moveTo(Math.round(x) + 0.5, y0);
      c.lineTo(Math.round(x) + 0.5, y1);
      c.stroke();
    }
  }
}
