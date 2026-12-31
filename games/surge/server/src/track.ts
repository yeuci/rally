import {
  FIRST_ROW,
  MAX_COUNT,
  ORB_COUNT,
  ORB_EVERY,
  RING_MIN_RADIUS,
  RING_RADIUS,
  RING_Y,
  ROWS,
  ROW_GAP,
  TRACK_HALF,
} from './constants.ts';
import { mulberry32 } from './common.ts';

export type GateOp = 'add' | 'mul' | 'sub' | 'div';

export interface Gate {
  /** Index over the whole track (`row × panels + column`): its place in the `taken` string. */
  id: number;
  row: number;
  col: number;
  y: number;
  x0: number;
  x1: number;
  op: GateOp;
  v: number;
}

/** A blade sliding from side to side. */
export interface Saw {
  y: number;
  x: number;
  amp: number;
  /** Seconds per swing and its phase. */
  period: number;
  phase: number;
  r: number;
}

export interface Track {
  panels: number;
  gates: Gate[];
  saws: Saw[];
}

/** Gates per row: fewer than there are crowds from three up, so somebody always misses out. */
export const panelsFor = (players: number): number => (players <= 2 ? 2 : players <= 4 ? 3 : 4);

export function applyGate(n: number, g: Pick<Gate, 'op' | 'v'>): number {
  const next = g.op === 'add' ? n + g.v : g.op === 'mul' ? n * g.v : g.op === 'sub' ? n - g.v : Math.ceil(n / g.v);
  return Math.max(1, Math.min(MAX_COUNT, next));
}
export const isGood = (g: Pick<Gate, 'op'>) => g.op === 'add' || g.op === 'mul';
export const gateLabel = (g: Pick<Gate, 'op' | 'v'>) =>
  `${g.op === 'add' ? '+' : g.op === 'mul' ? '×' : g.op === 'sub' ? '−' : '÷'}${g.v}`;

/** The whole track from the match's seed: the server and every client build the same one. */
export function buildTrack(seed: number, panels: number): Track {
  const rng = mulberry32(seed);
  const gates: Gate[] = [];
  const saws: Saw[] = [];
  const w = (TRACK_HALF * 2) / panels;
  for (let row = 0; row < ROWS; row++) {
    const y = FIRST_ROW + row * ROW_GAP;
    // At most one red gate a row and never in the first two; at least one good one always.
    const red = row >= 2 && rng() < 0.45 ? Math.floor(rng() * panels) : -1;
    // With two crowds nobody misses out, so fewer multipliers keep them from hitting the cap.
    const star = rng() < (panels <= 2 ? 0.3 : 0.55) ? Math.floor(rng() * panels) : -1;
    for (let col = 0; col < panels; col++) {
      let op: GateOp = 'add';
      let v = 4 + Math.round(row * 2.2 + rng() * (6 + row));
      if (col === red) {
        op = rng() < 0.6 ? 'sub' : 'div';
        v = op === 'div' ? 2 : 5 + row * 2;
      } else if (col === star) {
        op = 'mul';
        v = row >= 3 && rng() < 0.2 ? 3 : 2;
      }
      gates.push({
        id: row * panels + col,
        row,
        col,
        y,
        x0: -TRACK_HALF + col * w,
        x1: -TRACK_HALF + (col + 1) * w,
        op,
        v,
      });
    }
    if (row >= 1 && row < ROWS && rng() < 0.6) {
      const amp = 1.5 + rng() * 3;
      saws.push({
        y: y + ROW_GAP / 2,
        x: (rng() * 2 - 1) * (TRACK_HALF - 1 - amp),
        amp,
        period: 2.6 + rng() * 1.8,
        phase: rng() * Math.PI * 2,
        r: 1.15,
      });
    }
  }
  return { panels, gates, saws };
}

/** Where a saw is `t` seconds into the race. */
export const sawX = (s: Saw, t: number) => s.x + Math.sin((t / s.period) * Math.PI * 2 + s.phase) * s.amp;

export interface Orb {
  id: number;
  /** Seconds into the fight. */
  at: number;
  x: number;
  y: number;
  v: number;
}

/** The bonus pads of the fight, from the match's seed. */
export function buildOrbs(seed: number): Orb[] {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  return Array.from({ length: ORB_COUNT }, (_, id) => {
    const at = 1 + id * ORB_EVERY;
    // Inside where the ring will still be a few seconds later.
    const r = Math.sqrt(rng()) * Math.max(RING_MIN_RADIUS * 0.6, RING_RADIUS * 0.82 - id * 0.75);
    const a = rng() * Math.PI * 2;
    return { id, at, x: Math.cos(a) * r, y: RING_Y + Math.sin(a) * r, v: 8 + id * 2 };
  });
}
