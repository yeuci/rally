import { HALF_WIDTH, HEIGHT, LINE_RADIUS, MAX_INK, MIN_POINTS, SLEEPER_RADIUS, SPACING } from './constants.ts';
import type { Vec2 } from './common.ts';
import type { Stage } from './stages.ts';

/**
 * Lines: points `SPACING` apart. The page runs the finger through a `Pen`, so what you see is what counts; the server
 * checks what arrives with `checkLine` against the same `isFree`.
 */
const GAP = LINE_RADIUS + 0.02;

/** Whether a line may pass here: not through the scenery, the sleeper or off the paper. `slack` forgives rounding. */
export function isFree(stage: Stage, x: number, y: number, slack = 0): boolean {
  const g = GAP - slack;
  if (x < -HALF_WIDTH + g || x > HALF_WIDTH - g || y < g || y > HEIGHT - g) return false;
  for (const b of stage.boxes) if (x > b.x0 - g && x < b.x1 + g && y > b.y0 - g && y < b.y1 + g) return false;
  const dx = x - stage.sleeper.x,
    dy = y - stage.sleeper.y;
  const r = SLEEPER_RADIUS + g + 0.04;
  return dx * dx + dy * dy > r * r;
}

/** The nearest place to `p` a line may be, for a finger inside a wall: the pen slides along it. */
export function nearestFree(stage: Stage, p: Vec2): Vec2 {
  const g = GAP + 0.005;
  let x = Math.max(-HALF_WIDTH + g, Math.min(HALF_WIDTH - g, p.x)),
    y = Math.max(g, Math.min(HEIGHT - g, p.y));
  for (let i = 0; i < 3 && !isFree(stage, x, y); i++) {
    for (const b of stage.boxes) {
      const l = x - (b.x0 - g),
        r = b.x1 + g - x,
        d = y - (b.y0 - g),
        u = b.y1 + g - y;
      if (l <= 0 || r <= 0 || d <= 0 || u <= 0) continue;
      const m = Math.min(l, r, d, u);
      if (m === u) y = b.y1 + g;
      else if (m === d) y = b.y0 - g;
      else if (m === l) x = b.x0 - g;
      else x = b.x1 + g;
    }
    const dx = x - stage.sleeper.x,
      dy = y - stage.sleeper.y;
    const q = Math.sqrt(dx * dx + dy * dy),
      r = SLEEPER_RADIUS + g + 0.045;
    if (q < r) {
      x = stage.sleeper.x + (q > 0.001 ? dx / q : 0) * r;
      y = stage.sleeper.y + (q > 0.001 ? dy / q : 1) * r;
    }
  }
  return { x, y };
}

const cm = (v: number) => Math.round(v * 100) / 100;

/** Draws a line from finger positions: evenly spaced, around obstacles, until the ink is used up. */
export class Pen {
  readonly points: Vec2[] = [];
  private readonly stage: Stage;
  private readonly max: number;

  constructor(stage: Stage, ink: number) {
    this.stage = stage;
    this.max = Math.floor(Math.min(ink, MAX_INK) / SPACING + 1e-9) + 1;
  }
  get empty() {
    return this.points.length >= this.max;
  }
  /** Ink used so far. */
  get used() {
    return Math.max(0, this.points.length - 1) * SPACING;
  }
  to(finger: Vec2): void {
    const goal = nearestFree(this.stage, finger);
    if (this.points.length === 0) {
      const p = { x: cm(goal.x), y: cm(goal.y) };
      if (isFree(this.stage, p.x, p.y)) this.points.push(p);
      return;
    }
    while (!this.empty) {
      const last = this.points[this.points.length - 1]!;
      const dx = goal.x - last.x,
        dy = goal.y - last.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < SPACING) return;
      let p = { x: cm(last.x + (dx / d) * SPACING), y: cm(last.y + (dy / d) * SPACING) };
      if (!isFree(this.stage, p.x, p.y)) {
        // Round a corner or along a surface: a step that gets no further than half as far is stuck.
        const q = nearestFree(this.stage, p);
        p = { x: cm(q.x), y: cm(q.y) };
        const mx = p.x - last.x,
          my = p.y - last.y;
        const m = Math.sqrt(mx * mx + my * my);
        if (!isFree(this.stage, p.x, p.y) || m < SPACING * 0.5 || m > SPACING * 1.2) return;
        const ex = goal.x - p.x,
          ey = goal.y - p.y;
        if (ex * ex + ey * ey >= d * d) return;
      }
      this.points.push(p);
    }
  }
}

/** `x,y;x,y…` in hundredths: how lines travel. */
export const encodeLine = (points: readonly Vec2[]) =>
  points.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`).join(';');
export function decodeLine(s: string): Vec2[] {
  if (!s) return [];
  return s.split(';').map((p) => {
    const [x, y] = p.split(',');
    return { x: Number(x) / 100, y: Number(y) / 100 };
  });
}

/**
 * A line from outside: null when it is not one at all; otherwise the part of it that is allowed (cut at the first
 * point in a wall, a jump, or where the ink ends). Fewer than `MIN_POINTS` points left is no line: an empty array.
 */
export function checkLine(raw: unknown, stage: Stage, ink: number): Vec2[] | null {
  if (typeof raw !== 'string' || raw.length > 2400 || !/^(-?\d{1,4},-?\d{1,4}(;|$))*$/.test(raw)) return null;
  const points = decodeLine(raw);
  const max = Math.floor(Math.min(ink, MAX_INK) / SPACING + 1e-9) + 1;
  const ok: Vec2[] = [];
  let length = 0;
  for (const p of points) {
    if (ok.length >= max || !isFree(stage, p.x, p.y, 0.012)) break;
    const last = ok[ok.length - 1];
    if (last) {
      const dx = p.x - last.x,
        dy = p.y - last.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > SPACING * 1.25 || d < SPACING * 0.4) break;
      length += d;
      // Ink is counted in points. The pen's own steps are a little uneven round corners, never by this much in all.
      if (length > ok.length * SPACING + 0.6) break;
    }
    ok.push(p);
  }
  return ok.length < MIN_POINTS ? [] : ok;
}
