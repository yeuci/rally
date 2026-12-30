/**
 * The puzzle, engine-free. Rings hang on a square grid, each linked with the rings beside, above and below it, and
 * each has one gap. Turning a ring by a notch turns the rings it is linked with by a notch the other way, like gears.
 *
 * Two linked rings cross in two places. A link is open while a gap of either ring sits on one of them; a ring whose
 * links are all open slips off, and no longer turns anything.
 */

/** A turn has 12 notches of 30°, counterclockwise from the right. The crossings all fall on notches. */
export const NOTCHES = 12;

export interface Ring {
  /** Its place on the grid, y up. */
  x: number;
  y: number;
  /** Where the gap is, 0–11. */
  gap: number;
}
export interface Link {
  a: number;
  b: number;
  /** The notch `b` lies in, seen from `a`: 0 = right of it, 3 = above it. The crossings are one notch either side. */
  dir: 0 | 3;
}

export const mod = (v: number) => ((v % NOTCHES) + NOTCHES) % NOTCHES;
const facing = (gap: number, dir: number) => {
  const d = mod(gap - dir);
  return d === 1 || d === NOTCHES - 1;
};

export function linksOf(rings: readonly Ring[]): Link[] {
  const links: Link[] = [];
  rings.forEach((p, a) =>
    rings.forEach((q, b) => {
      if (q.x === p.x + 1 && q.y === p.y) links.push({ a, b, dir: 0 });
      if (q.x === p.x && q.y === p.y + 1) links.push({ a, b, dir: 3 });
    }),
  );
  return links;
}

/** Rings that slip off together, wave by wave. */
export type Release = number[][];

export class Puzzle {
  readonly start: readonly Ring[];
  readonly links: readonly Link[];
  /** Links of each ring. */
  readonly byRing: readonly (readonly Link[])[];
  gaps: number[];
  on: boolean[];
  moves = 0;

  constructor(rings: readonly Ring[]) {
    this.start = rings.map((r) => ({ ...r }));
    this.links = linksOf(rings);
    this.byRing = rings.map((_, i) => this.links.filter((l) => l.a === i || l.b === i));
    this.gaps = rings.map((r) => r.gap);
    this.on = rings.map(() => true);
  }

  get solved(): boolean {
    return !this.on.includes(true);
  }
  get left(): number {
    return this.on.filter(Boolean).length;
  }
  isOpen(l: Link): boolean {
    return facing(this.gaps[l.a]!, l.dir) || facing(this.gaps[l.b]!, l.dir + 6);
  }
  /** The rings linked with this one now. */
  neighbours(i: number): number[] {
    return this.byRing[i]!.map((l) => (l.a === i ? l.b : l.a)).filter((j) => this.on[j]);
  }
  private isFree(i: number): boolean {
    return this.byRing[i]!.every((l) => !this.on[l.a] || !this.on[l.b] || this.isOpen(l));
  }
  /** One move: ring `i` a notch counterclockwise (`dir` 1) or clockwise (−1). Null when it is gone already. */
  turn(i: number, dir: 1 | -1): Release | null {
    if (!this.on[i]) return null;
    this.moves++;
    for (const j of this.neighbours(i)) this.gaps[j] = mod(this.gaps[j]! - dir);
    this.gaps[i] = mod(this.gaps[i]! + dir);
    return this.settle();
  }
  /** Let go of everything that is free; that may free others. */
  settle(): Release {
    const waves: Release = [];
    for (;;) {
      const free = this.on.flatMap((on, i) => (on && this.isFree(i) ? [i] : []));
      if (!free.length) return waves;
      for (const i of free) this.on[i] = false;
      waves.push(free);
    }
  }
  /** Where every ring stands, as text: the gap in base 12, or `.` for a ring that is off. */
  get state(): string {
    return this.gaps.map((g, i) => (this.on[i] ? g.toString(NOTCHES) : '.')).join('');
  }
  /** Back to a `state`; false (and nothing changes) when it does not fit this puzzle. */
  restore(state: string, moves: number): boolean {
    if (state.length !== this.gaps.length || !/^[0-9ab.]+$/.test(state) || !/[^.]/.test(state)) return false;
    [...state].forEach((c, i) => {
      this.on[i] = c !== '.';
      if (c !== '.') this.gaps[i] = parseInt(c, NOTCHES);
    });
    this.moves = moves;
    return true;
  }
  /** Everything back where it was; the moves made stay made. */
  reset(): void {
    this.gaps = this.start.map((r) => r.gap);
    this.on = this.start.map(() => true);
  }
}

export interface Move {
  ring: number;
  dir: 1 | -1;
}

/** A puzzle as text: `xyg` for each ring (the gap in base 12), a colon, then a shortest solution as `0+3-…`. */
export function encode(rings: readonly Ring[], moves: readonly Move[]): string {
  const ring = (r: Ring) => `${r.x}${r.y}${r.gap.toString(NOTCHES)}`;
  return `${rings.map(ring).join('')}:${moves.map((m) => `${m.ring}${m.dir > 0 ? '+' : '-'}`).join('')}`;
}
export function decode(text: string): { rings: Ring[]; solution: Move[] } {
  const [a = '', b = ''] = text.split(':');
  return {
    rings: (a.match(/.../g) ?? []).map((t) => ({ x: Number(t[0]), y: Number(t[1]), gap: parseInt(t[2]!, NOTCHES) })),
    solution: (b.match(/../g) ?? []).map((t) => ({ ring: Number(t[0]), dir: t[1] === '+' ? 1 : -1 })),
  };
}

/** The fewest moves that solve it, or null when it takes more than `limit`. Breadth first. */
export function solve(rings: readonly Ring[], limit = 14): { moves: Move[]; seen: number } | null {
  const p = new Puzzle(rings);
  const n = rings.length;
  const key = () => {
    let k = 0;
    for (let i = 0; i < n; i++) k = k * (NOTCHES + 1) + (p.on[i] ? p.gaps[i]! + 1 : 0);
    return k;
  };
  const load = (k: number) => {
    for (let i = n - 1; i >= 0; i--) {
      const d = k % (NOTCHES + 1);
      k = Math.floor(k / (NOTCHES + 1));
      p.on[i] = d > 0;
      p.gaps[i] = d > 0 ? d - 1 : 0;
    }
  };
  p.settle();
  if (p.solved) return { moves: [], seen: 1 };
  const from = new Map<number, number>([[key(), -1]]);
  let edge = [key()];
  for (let depth = 1; depth <= limit; depth++) {
    const next: number[] = [];
    for (const at of edge) {
      for (let m = 0; m < n * 2; m++) {
        load(at);
        const ring = m >> 1;
        if (!p.on[ring]) continue;
        p.turn(ring, m & 1 ? -1 : 1);
        const k = key();
        if (from.has(k)) continue;
        // The state before, and the move that led here.
        from.set(k, at * 32 + m);
        if (p.solved) {
          const moves: Move[] = [];
          for (let s = k; from.get(s)! >= 0;) {
            const e = from.get(s)!;
            moves.unshift({ ring: (e % 32) >> 1, dir: e % 2 ? -1 : 1 });
            s = Math.floor(e / 32);
          }
          return { moves, seen: from.size };
        }
        next.push(k);
      }
    }
    edge = next;
  }
  return null;
}
