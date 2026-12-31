import {
  COSTS,
  HERO_RADIUS,
  HERO_SPEED,
  KEEP_HP,
  KEEP_REPAIR,
  MAX_LEVEL,
  REPAIR_BELOW,
  WALL_REPAIR,
  type PadKind,
} from './constants.ts';
import type { Vec2 } from './common.ts';

/** Half the field's width and length. +y is where the enemies come from. */
export const FIELD_X = 11;
export const FIELD_Y = 17;
export const KEEP = { x: 0, y: -12.6, hw: 2.7, hh: 1.7 } as const;
/** Where heroes come in. */
export const SPAWN: Vec2 = { x: 0, y: -9.6 };

// --- lanes ---------------------------------------------------------------------------------------------------
/** Enemies walk on rails: a lane, how far along it, and a step to the side. */
export const LANES: readonly (readonly Vec2[])[] = [
  [
    { x: -7, y: 19 },
    { x: -7, y: 3 },
    { x: -5.6, y: -3 },
    { x: -1.6, y: -10.6 },
  ],
  [
    { x: 0, y: 19 },
    { x: 0, y: -10.6 },
  ],
  [
    { x: 7, y: 19 },
    { x: 7, y: 3 },
    { x: 5.6, y: -3 },
    { x: 1.6, y: -10.6 },
  ],
];
const SEGMENTS = LANES.map((lane) =>
  lane.slice(1).map((b, i) => {
    const a = lane[i]!;
    return { a, dx: b.x - a.x, dy: b.y - a.y, len: Math.hypot(b.x - a.x, b.y - a.y) };
  }),
);
export const LANE_LENGTH = SEGMENTS.map((segs) => segs.reduce((n, s) => n + s.len, 0));

/** The place `s` along a lane, `off` to the side of it (server and client), and the way it leads. */
export function laneAt(lane: number, s: number, off: number, out: { x: number; y: number; dir: number }) {
  const segs = SEGMENTS[lane]!;
  let i = 0;
  while (i < segs.length - 1 && s > segs[i]!.len) s -= segs[i++]!.len;
  const g = segs[i]!;
  const t = s / g.len;
  const ux = g.dx / g.len,
    uy = g.dy / g.len;
  // Narrowing towards the gate, so nobody walks round it.
  const left = segs.slice(i + 1).reduce((n, q) => n + q.len, g.len - s);
  const o = off * Math.min(1, 0.35 + left / 12);
  out.x = g.a.x + g.dx * t - uy * o;
  out.y = g.a.y + g.dy * t + ux * o;
  out.dir = Math.atan2(uy, ux);
  return out;
}

// --- pads ------------------------------------------------------------------------------------------------------
export interface PadSpot {
  id: number;
  kind: PadKind;
  /** Where you stand, and where the thing goes up. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  /** The first wave it is offered in. */
  from: number;
  /** Walls: their lane, and how far along it they stand. */
  lane: number;
  at: number;
}
const spot = (kind: PadKind, sx: number, sy: number, from: number, dx = 0, dy = -1.9) => ({
  kind,
  sx,
  sy,
  x: sx + dx,
  y: sy + dy,
  from,
  lane: -1,
  at: 0,
});
/** Lanes 0 and 2 run straight down to y = 3, lane 1 all the way: a wall at `y` stands `19 − y` along. */
const wall = (lane: number, y: number, from: number) => ({
  ...spot('wall', [-7, 0, 7][lane]!, y, from),
  lane,
  at: 19 - y,
});
export const PADS: readonly PadSpot[] = [
  spot('archer', -3.5, 2.5, 1),
  spot('archer', 3.5, 2.5, 1),
  wall(1, 7.5, 1),
  spot('mine', -7.6, -11.6, 1, 0, 2),
  spot('cannon', -2.7, -3.6, 2),
  wall(0, 6, 2),
  wall(2, 6, 3),
  spot('frost', 2.7, -3.6, 3),
  spot('armoury', 7.6, -11.6, 3, 0, 2),
  spot('archer', -9.4, 0, 4),
  spot('archer', 9.4, 0, 4),
  { ...spot('keep', 0, -12.6, 1), x: 4.6, y: -13.4 },
].map((p, id) => ({ id, ...p }));

export interface Offer {
  what: 'build' | 'upgrade' | 'repair';
  cost: number;
}
/** What a pad sells now (server and client), or null: not offered yet, nothing left to buy, nothing to repair. */
export function offerFor(
  p: Pick<PadSpot, 'kind' | 'from'>,
  /** Walls: the share of their strength left. */
  now: { level: number; strength: number },
  wave: number,
  keep: number,
): Offer | null {
  if (p.from > wave) return null;
  if (p.kind === 'keep') return keep < KEEP_HP ? { what: 'repair', cost: KEEP_REPAIR } : null;
  if (p.kind === 'wall' && now.level > 0 && now.strength < REPAIR_BELOW) {
    return { what: 'repair', cost: WALL_REPAIR * now.level };
  }
  if (now.level >= MAX_LEVEL) return null;
  return { what: now.level ? 'upgrade' : 'build', cost: COSTS[p.kind][now.level]! };
}

// --- walking ------------------------------------------------------------------------------------------------------
const SOLID_R = 0.8;
const ROUND = PADS.filter((p) => p.kind === 'archer' || p.kind === 'cannon' || p.kind === 'frost');
const SQUARE = [
  KEEP,
  ...PADS.filter((p) => p.kind === 'mine' || p.kind === 'armoury').map((p) => ({ x: p.sx, y: p.sy, hw: 1.3, hh: 1 })),
];

export interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
}
const RESPONSE = 14;

/**
 * One step of a hero: the stick sets where they are heading; the keep, the two houses and the tower foundations (built
 * or not) are solid. The server's step and the client's prediction of your own hero are this same function.
 */
export function moveHero(m: Mover, stick: Vec2, dt: number): void {
  const k = 1 - Math.exp(-RESPONSE * dt);
  m.vx += (stick.x * HERO_SPEED - m.vx) * k;
  m.vy += (-stick.y * HERO_SPEED - m.vy) * k;
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  for (const p of ROUND) {
    const dx = m.x - p.sx,
      dy = m.y - p.sy;
    const d = Math.hypot(dx, dy);
    const r = SOLID_R + HERO_RADIUS;
    if (d >= r) continue;
    m.x = p.sx + (d > 1e-6 ? dx / d : 1) * r;
    m.y = p.sy + (d > 1e-6 ? dy / d : 0) * r;
  }
  for (const b of SQUARE) {
    const ox = b.hw + HERO_RADIUS - Math.abs(m.x - b.x),
      oy = b.hh + HERO_RADIUS - Math.abs(m.y - b.y);
    if (ox <= 0 || oy <= 0) continue;
    if (ox < oy) m.x += m.x < b.x ? -ox : ox;
    else m.y += m.y < b.y ? -oy : oy;
  }
  m.x = Math.max(-FIELD_X + HERO_RADIUS, Math.min(FIELD_X - HERO_RADIUS, m.x));
  m.y = Math.max(-FIELD_Y + HERO_RADIUS, Math.min(FIELD_Y - HERO_RADIUS, m.y));
}
