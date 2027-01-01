import { CELL, FALL, FRAME_HZ, HIGHEST, SLOPE, START_DEPTH, STORM_FALL } from './constants.ts';
import { DIR, type Ground, NOWHERE, TURN, chance } from './street.ts';

/**
 * How deep the snow lies, a byte to a cell. None of it is ever lost: what leaves one cell lies on another (but for salt).
 * All of it is whole numbers, so the same things done to it give the same snow on every phone.
 */
export class Snow {
  readonly ground: Ground;
  readonly h: Uint8Array;

  constructor(ground: Ground, h?: Uint8Array) {
    this.ground = ground;
    this.h = h ?? new Uint8Array(ground.side * ground.side);
  }

  /** As it lies in the morning: everywhere, a little uneven. */
  lay(seed: number) {
    const { ground, h } = this;
    for (const n of ground.cells) h[n] = START_DEPTH - 3 + Math.floor(chance(seed, n, 1) * 7);
  }
  copyFrom(from: Snow) {
    this.h.set(from.h);
  }

  /** What lies in cell `n`, all of it. */
  take(n: number): number {
    const a = this.h[n]!;
    this.h[n] = 0;
    return a;
  }
  /**
   * `amount` comes down at a place, and what does not fit there further on that way. `to` hears of every cell that gets
   * some.
   */
  pour(x: number, z: number, amount: number, dx: number, dz: number, to?: (n: number, a: number) => void) {
    const { ground } = this;
    for (let k = 0; k < 14 && amount > 0; k++) {
      const n = ground.cell(...ground.onto(x + dx * k * CELL, z + dz * k * CELL));
      if (n >= 0) amount = this.fill(n, amount, to);
    }
    // No room that way: round about, as near as there is some.
    for (let r = 1; r < ground.side && amount > 0; r++)
      for (let i = 0; i < 16 && amount > 0; i++) {
        const d = DIR[((i * 5 + r) & 15) * (TURN / 16)]!;
        const n = ground.cell(...ground.onto(x + d[0] * r * CELL, z + d[1] * r * CELL));
        if (n >= 0) amount = this.fill(n, amount, to);
      }
  }
  private fill(n: number, amount: number, to?: (n: number, a: number) => void): number {
    const a = Math.min(amount, HIGHEST - this.h[n]!);
    if (a <= 0) return amount;
    this.h[n]! += a;
    to?.(n, a);
    return amount - a;
  }

  /** What falls from the sky in `frame`, harder in the storm. */
  fall(seed: number, frame: number, storm: boolean) {
    const { cells } = this.ground;
    const due = ((storm ? STORM_FALL : FALL) * cells.length) / FRAME_HZ;
    const flakes = Math.floor(due) + (chance(seed, frame, 7) < due % 1 ? 1 : 0);
    for (let i = 0; i < flakes; i++) {
      const n = cells[Math.floor(chance(seed, frame, 8, i) * cells.length)]!;
      if (this.h[n]! < HIGHEST) this.h[n]!++;
    }
  }

  /** What is too steep slides. A quarter of all pairs of neighbours each frame, so that no way is favoured. */
  slide(frame: number) {
    const { ground, h } = this;
    const { side, owner } = ground;
    const along = frame & 1 ? side : 1;
    const odd = (frame >> 1) & 1;
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        if (((along === 1 ? i : j) & 1) !== odd) continue;
        const a = j * side + i;
        const b = a + along;
        if ((along === 1 ? i : j) + 1 >= side) continue;
        const d = h[a]! - h[b]!;
        if (d <= SLOPE && d >= -SLOPE) continue;
        if (owner[a] === NOWHERE || owner[b] === NOWHERE) continue;
        const by = d > 0 ? (d - SLOPE + 1) >> 1 : -((-d - SLOPE + 1) >> 1);
        h[a] = h[a]! - by;
        h[b] = h[b]! + by;
      }
  }

  /** All of it, garden by garden. */
  sums(): number[] {
    const { ground, h } = this;
    const out = ground.size.map(() => 0);
    for (const n of ground.cells) {
      const g = ground.owner[n]!;
      if (g < out.length) out[g]! += h[n]!;
    }
    return out;
  }
  get total(): number {
    let t = 0;
    for (const v of this.h) t += v;
    return t;
  }
}

// --- on the wire ------------------------------------------------------------------------------------------------------
/**
 * Which cells of `now` are not as in `was`: how many equal ones come first (a byte, 255 = 255 and go on), then how deep
 * it is. Two bytes a cell.
 */
export function packChanges(was: Uint8Array, now: Uint8Array): Uint8Array {
  const out: number[] = [];
  let same = 0;
  for (let n = 0; n < now.length; n++) {
    if (was[n] === now[n]) {
      same++;
      continue;
    }
    for (; same >= 255; same -= 255) out.push(255);
    out.push(same, now[n]!);
    same = 0;
  }
  return Uint8Array.from(out);
}
/** False if it does not fit. */
export function applyChanges(h: Uint8Array, bytes: Uint8Array): boolean {
  let n = 0;
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] === 255) {
      n += 255;
      i++;
      continue;
    }
    n += bytes[i]!;
    if (n >= h.length || i + 1 >= bytes.length) return false;
    h[n++] = bytes[i + 1]!;
    i += 2;
  }
  return true;
}
