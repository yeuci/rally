import { Yarn } from '@rally/game-scarf-server';

/**
 * A scarf as this page sees it: dragged along behind its owner as they are shown, by the rules' own chain (yarn.ts). Two
 * pages that saw the same run have nearly the same scarf, but it is the server's end that can be caught: it tells where
 * that was a few times a second, and ours drifts over there.
 */

/** How fast a wrong end is put right, per second, and from where on it is not worth it (metres). */
const SETTLE = 7;
const CLOSE = 0.06;

export class Tail {
  readonly yarn = new Yarn();
  /** Metres as shown: what the server says comes in steps. */
  length = 0;
  private told = -1;
  /** Where our end was, by frame. */
  private readonly was: { frame: number; x: number; z: number }[] = [];
  /** How far it still has to go. */
  private readonly off = { x: 0, z: 0 };

  lay(x: number, z: number, dx: number, dz: number, length: number) {
    this.length = length;
    this.yarn.lay(x, z, dx, dz, length);
    this.was.length = 0;
    this.off.x = this.off.z = 0;
  }

  /** The neck is there in `frame`. */
  pull(frame: number, x: number, z: number, length: number, dt: number) {
    const { off, yarn, was } = this;
    this.length += (length - this.length) * Math.min(1, dt * 12);
    const k = 1 - Math.exp(-SETTLE * dt);
    if (Math.hypot(off.x, off.z) > CLOSE * 0.5) {
      const { at } = yarn;
      const n = at.length / 2;
      const [mx, mz] = [off.x * k, off.z * k];
      // The nearer the end, the more of it: near the neck ours is right.
      for (let i = 1; i < n; i++) {
        const w = (i / (n - 1)) ** 1.6;
        at[i * 2]! += mx * w;
        at[i * 2 + 1]! += mz * w;
      }
      off.x -= mx;
      off.z -= mz;
    }
    yarn.pull(x, z, this.length);
    was.push({ frame, ...yarn.end });
    while (was.length > 2 && frame - was[0]!.frame > 90) was.shift();
  }

  /** The server had the end there in `frame`. */
  correct(frame: number, x: number, z: number) {
    if (frame <= this.told) return;
    this.told = frame;
    let best: { frame: number; x: number; z: number } | null = null;
    for (const w of this.was)
      if (Math.abs(w.frame - frame) < 4 && (!best || Math.abs(w.frame - frame) < Math.abs(best.frame - frame)))
        best = w;
    if (!best) return;
    const [dx, dz] = [x - best.x, z - best.z];
    const far = Math.hypot(dx, dz);
    this.off.x = far < CLOSE ? 0 : dx;
    this.off.z = far < CLOSE ? 0 : dz;
  }
}
