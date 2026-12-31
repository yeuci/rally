import { RING_Y, STEER_SPEED, TRACK_HALF, TRACK_LENGTH } from './constants.ts';
import { clamp, clampStick, mulberry32, type Vec2 } from './common.ts';
import type { Crowd, SurgeMatch } from './match.ts';
import { crowdRadius, runSpeed } from './move.ts';
import { applyGate, sawX } from './track.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi', 'Pretzel', 'Gizmo'] as const;

interface Mind {
  /** 0–1: how often it takes the best gate rather than any good one, and how well it dodges. */
  skill: number;
  row: number;
  targetX: number;
  thinkIn: number;
  wander: number;
}

/** Steers the bots of a match with the same stick a player has. Seeded, so a match with bots replays. */
export class BotDriver {
  frozen = false;
  private readonly minds = new Map<string, Mind>();
  private readonly match: SurgeMatch;
  private readonly rng: () => number;

  constructor(match: SurgeMatch, seed = 1) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(dt: number): void {
    for (const id of [...this.minds.keys()]) if (!this.match.crowds.has(id)) this.minds.delete(id);
    for (const c of this.match.crowds.values()) {
      if (!c.bot) continue;
      let m = this.minds.get(c.id);
      if (!m) {
        m = { skill: 0.45 + this.rng() * 0.45, row: -1, targetX: 0, thinkIn: 0, wander: this.rng() * 6.28 };
        this.minds.set(c.id, m);
      }
      m.thinkIn -= dt;
      const stick = this.frozen ? { x: 0, y: 0 } : c.y < TRACK_LENGTH ? this.race(c, m) : this.ring(c, m, dt);
      this.match.setInput(c.id, clampStick(stick.x, stick.y) ?? { x: 0, y: 0 });
    }
  }

  private race(c: Crowd, m: Mind): Vec2 {
    const { track, taken } = this.match;
    const next = track.gates.find((g) => g.y > c.y);
    if (!next) m.targetX = 0;
    else if (next.row !== m.row || m.thinkIn <= 0) {
      const fresh = next.row !== m.row;
      m.row = next.row;
      m.thinkIn = 0.35 + this.rng() * 0.3;
      const time = (next.y - c.y) / runSpeed(c.n);
      let best = -Infinity;
      for (const g of track.gates) {
        if (g.row !== next.row) continue;
        const x = clamp(c.x, g.x0 + 0.5, g.x1 - 0.5);
        let gain = taken[g.id]! >= 0 ? 0 : applyGate(c.n, g) - c.n;
        // Somebody ahead of us in that lane will have taken it.
        for (const o of this.match.alive()) {
          if (o !== c && o.y > c.y + 0.3 && o.y < g.y && o.x > g.x0 && o.x < g.x1) gain *= gain > 0 ? 0.35 : 0.6;
        }
        if (Math.abs(x - c.x) > time * STEER_SPEED * 0.9) gain -= Math.abs(gain) + 5;
        gain -= Math.abs(x - c.x) * 0.25;
        gain += (this.rng() - 0.5) * (1 - m.skill) * (12 + c.n * 0.5);
        if (!fresh && Math.abs(m.targetX - x) < 0.6) gain += 2;
        if (gain > best) {
          best = gain;
          m.targetX = x;
        }
      }
    }
    let tx = m.targetX;
    const r = crowdRadius(c.n);
    for (const s of track.saws) {
      const dy = s.y - c.y;
      if (dy < -r || dy > 5 + m.skill * 3) continue;
      const at = sawX(s, this.match.clock + Math.max(0, dy) / runSpeed(c.n));
      const room = r + s.r + 0.3;
      if (Math.abs(tx - at) < room) {
        const side = at > 0 ? -1 : 1;
        tx = clamp(at + side * room, -TRACK_HALF + 1, TRACK_HALF - 1);
      }
    }
    return { x: clamp((tx - c.x) * 0.9, -1, 1), y: 0 };
  }

  private ring(c: Crowd, m: Mind, dt: number): Vec2 {
    const { match } = this;
    m.wander += dt * 0.9;
    const v = { x: 0, y: 0 };
    const pull = (x: number, y: number, w: number) => {
      const d = Math.hypot(x - c.x, y - c.y) || 1;
      v.x += ((x - c.x) / d) * w;
      v.y += ((y - c.y) / d) * w;
    };
    if (match.phase !== 'fight') {
      pull(Math.cos(m.wander + c.slot) * 7, RING_Y + Math.sin(m.wander + c.slot) * 7, 0.8);
      return { x: v.x, y: -v.y };
    }
    const r = crowdRadius(c.n);
    for (const o of match.alive()) {
      if (o === c) continue;
      const gap = Math.hypot(o.x - c.x, o.y - c.y) - r - crowdRadius(o.n);
      if (o.n > c.n * 1.12) {
        if (gap < 4) pull(o.x, o.y, -(1.6 - gap * 0.3) * (0.5 + m.skill));
      } else pull(o.x, o.y, (o.n < c.n * 0.85 ? 1.1 : 0.35) / (1 + Math.max(0, gap) * 0.35));
    }
    for (const o of match.orbs) {
      if (!(match.orbMask & (1 << o.id))) continue;
      pull(o.x, o.y, (0.9 * m.skill) / (1 + Math.hypot(o.x - c.x, o.y - c.y) * 0.2));
    }
    // Off the wall, and never quite still.
    const off = Math.hypot(c.x, c.y - RING_Y);
    if (off > match.ringR - r - 1) pull(0, RING_Y, 0.8);
    v.x += Math.cos(m.wander * 1.7) * 0.15;
    v.y += Math.sin(m.wander * 1.7) * 0.15;
    const len = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / len, y: -v.y / len };
  }
}
