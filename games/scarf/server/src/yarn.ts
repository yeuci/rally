import { around } from './square.ts';

/** From one stitch that is followed to the next, in metres. */
export const STITCH = 0.3;

/**
 * A scarf on the ground: a row of points, each dragged along by the one before it, round whatever stands in the way.
 * Nothing of where it came from matters for long, so a page that only knows who ran where has the same one, near enough;
 * the server's decides who catches which end.
 */
export class Yarn {
  /** x, z by turns, from the neck to the end. */
  readonly at: number[] = [];

  /** Lay it out straight, from the neck that way. */
  lay(x: number, z: number, dx: number, dz: number, length: number) {
    this.at.length = 0;
    const n = this.count(length);
    for (let i = 0; i < n; i++) this.at.push(...around(x + dx * i * STITCH, z + dz * i * STITCH, 0.08));
  }
  private count(length: number) {
    return Math.max(2, Math.ceil(length / STITCH) + 1);
  }

  /** The neck is there now, and the scarf this long. */
  pull(x: number, z: number, length: number) {
    const { at } = this;
    const n = this.count(length);
    if (!at.length) this.lay(x, z, 0, 0, length);
    at.length = Math.min(at.length, n * 2);
    // What is new lies where the end was, until it is pulled straight.
    while (at.length < n * 2) at.push(at[at.length - 2]!, at[at.length - 1]!);
    at[0] = x;
    at[1] = z;
    for (let i = 2; i < at.length; i += 2) {
      const [px, pz] = [at[i - 2]!, at[i - 1]!];
      const [dx, dz] = [at[i]! - px, at[i + 1]! - pz];
      // The last stitch is only as long as there is wool for.
      const most = i === at.length - 2 ? length - (n - 2) * STITCH : STITCH;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d <= most) continue;
      const [qx, qz] = around(px + (dx / d) * most, pz + (dz / d) * most, 0.08);
      at[i] = qx;
      at[i + 1] = qz;
    }
  }
  get end(): { x: number; z: number } {
    const { at } = this;
    return { x: at[at.length - 2] ?? 0, z: at[at.length - 1] ?? 0 };
  }
}
