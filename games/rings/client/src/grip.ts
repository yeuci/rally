/** What a finger on the table means, engine-free. Lengths are in ring radii. */

export interface Spot {
  x: number;
  y: number;
}

/** Half as thick again as a ring's bar: a finger this close is on it. */
const ON_BAR = 0.16;
/** A finger outside every ring still takes the nearest one, up to here. */
const REACH = 1.35;
/** Nearer to the middle than this a small slip is a big angle: a finger there does not turn the ring. */
const DEAD = 0.4;

/**
 * The ring under a finger: the one whose bar it is on, else the one whose middle is nearest. (Linked rings reach into
 * each other: a piece of a ring's bar lies nearer to its neighbour's middle than to its own.)
 */
export function ringAt(middles: readonly (Spot | null)[], p: Spot): number | null {
  let bar: number | null = null,
    near: number | null = null;
  let off = ON_BAR,
    d = REACH;
  middles.forEach((m, i) => {
    if (!m) return;
    const r = Math.hypot(m.x - p.x, m.y - p.y);
    if (Math.abs(r - 1) < off) {
      off = Math.abs(r - 1);
      bar = i;
    }
    if (r < d) {
      d = r;
      near = i;
    }
  });
  return bar ?? near;
}

/** Notches a finger goes round a ring's middle (0, 0) from `a` to `b`, y up; 0 when it passes by the middle. */
export function notches(a: Spot, b: Spot): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len2)) : 0;
  if (Math.hypot(a.x + dx * t, a.y + dy * t) < DEAD) return 0;
  const turn = ((Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x)) / Math.PI) * 6;
  return ((turn + 18) % 12) - 6;
}
