import { HERO_RANGE, type PadKind } from './constants.ts';
import { FIELD_X, SPAWN, moveHero } from './field.ts';
import type { Hero, KeepMatch, Pad } from './match.ts';

/** What a sensible player buys first (higher = sooner), by kind and the level it would reach. */
const WORTH: Record<Exclude<PadKind, 'keep'>, readonly [number, number, number]> = {
  archer: [10, 5, 3],
  mine: [9, 6, 3.5],
  wall: [7, 3, 1.5],
  cannon: [8, 4.5, 3],
  frost: [6, 3.2, 2],
  armoury: [7.5, 5, 4],
};

/**
 * Plays heroes with the same stick a person has. The room never uses it (co-op needs no filling up): it is for balance
 * tests and the store art.
 */
export class BotDriver {
  private readonly match: KeepMatch;
  /** 0–1: how close it keeps to the enemies and how readily it leaves them for coins. */
  readonly nerve: number;
  constructor(match: KeepMatch, nerve = 0.6) {
    this.match = match;
    this.nerve = nerve;
  }

  think(): void {
    const claimed = new Set<number>();
    for (const p of this.match.heroes.values()) this.match.setInput(p.id, this.decide(p, claimed));
  }

  private want(p: Hero, claimed: Set<number>): Pad | null {
    const m = this.match;
    let best: Pad | null = null;
    let score = 0;
    for (const pad of m.pads) {
      const offer = m.offer(pad);
      if (!offer || claimed.has(pad.id)) continue;
      const due = offer.cost - pad.paid;
      if (m.coins < due * (pad.paid > 0 ? 0.3 : 1)) continue;
      const worth =
        pad.kind === 'keep'
          ? m.keep < 130
            ? 12
            : m.keep < 220
              ? 4
              : 0
          : offer.what === 'repair'
            ? 8
            : WORTH[pad.kind][pad.level]!;
      const s = worth - Math.hypot(pad.x - p.x, pad.y - p.y) * 0.12;
      if (s > score) {
        score = s;
        best = pad;
      }
    }
    return best;
  }

  private decide(p: Hero, claimed: Set<number>): { x: number; y: number } {
    const m = this.match;
    let near: { x: number; y: number; d: number } | null = null;
    let front: { x: number; y: number; left: number } | null = null;
    for (const e of m.enemies.values()) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (!near || d < near.d) near = { x: e.x, y: e.y, d };
      const left = e.y + 12;
      if (!front || left < front.left) front = { x: e.x, y: e.y, left };
    }
    const danger = 1.9 + (1 - this.nerve) * 1.4 + (1 - p.hp / 100) * 2;
    if (near && near.d < danger) return this.go(p, p.x + (p.x - near.x) * 3, p.y + (p.y - near.y) * 3 - 0.6);
    const pad = this.want(p, claimed);
    if (pad) {
      claimed.add(pad.id);
      return this.go(p, pad.x, pad.y);
    }
    let coin: { id: number; x: number; y: number } | null = null;
    let best = 7 + this.nerve * 12;
    for (const c of m.drops.values()) {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d >= best || claimed.has(-c.id)) continue;
      if (near && Math.hypot(c.x - near.x, c.y - near.y) < danger - 0.4) continue;
      best = d;
      coin = c;
    }
    if (coin) {
      claimed.add(-coin.id);
      return this.go(p, coin.x, coin.y);
    }
    if (front) return this.go(p, front.x * 0.8, front.y - HERO_RANGE * 0.85);
    return this.go(p, SPAWN.x + (p.slot - 1.5) * 2, 1);
  }

  /** Straight there, sideways round whatever stands in the way. */
  private go(p: Hero, x: number, y: number): { x: number; y: number } {
    const dx = x - p.x,
      dy = y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.3) return { x: 0, y: 0 };
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
      const a = Math.atan2(dy, dx) + turn;
      const probe = { x: p.x, y: p.y, vx: Math.cos(a) * 5, vy: Math.sin(a) * 5 };
      const stick = { x: Math.cos(a), y: -Math.sin(a) };
      for (let i = 0; i < 6; i++) moveHero(probe, stick, 1 / 30);
      const moved = Math.hypot(probe.x - p.x, probe.y - p.y);
      if (moved > 0.8 || d < 0.9 || Math.abs(p.x) > FIELD_X - 0.6) {
        const s = Math.min(1, d / 0.6);
        return { x: stick.x * s, y: stick.y * s };
      }
    }
    return { x: 0, y: 1 };
  }
}
