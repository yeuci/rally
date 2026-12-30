import { ARENA_HALF } from './constants.ts';
import { isFree, sees } from './arena.ts';
import { mulberry32 } from './common.ts';
import type { OutnumberMatch, Player } from './match.ts';
import { radiusOf } from './move.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi', 'Pretzel', 'Gizmo'] as const;

interface Mind {
  /** 0–1: how far ahead it looks, how well it judges, how fast it reacts. */
  skill: number;
  thinkIn: number;
  heading: number;
  dashes: number;
}
const DIRS = 16;

/** Plays the bots with the same stick and dash a person has. Seeded, so a match with bots replays. */
export class BotDriver {
  frozen = false;
  private readonly minds = new Map<string, Mind>();
  private readonly match: OutnumberMatch;
  private readonly rng: () => number;

  constructor(match: OutnumberMatch, seed = 1) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(dt: number): void {
    for (const id of [...this.minds.keys()]) if (!this.match.players.has(id)) this.minds.delete(id);
    for (const p of this.match.players.values()) {
      if (!p.bot) continue;
      let m = this.minds.get(p.id);
      if (!m) this.minds.set(p.id, (m = { skill: 0.35 + this.rng() * 0.5, thinkIn: 0, heading: 0, dashes: 0 }));
      if (this.frozen || p.status !== 'up') {
        this.match.setInput(p.id, { x: 0, y: 0, d: m.dashes });
        continue;
      }
      m.thinkIn -= dt;
      if (m.thinkIn > 0) continue;
      m.thinkIn = 0.12 + (1 - m.skill) * 0.25 * this.rng();
      this.decide(p, m);
      this.match.setInput(p.id, { x: Math.cos(m.heading), y: -Math.sin(m.heading), d: m.dashes });
    }
  }

  /** Score sixteen headings by what lies that way: food pulls, danger pushes, walls block. */
  private decide(p: Player, m: Mind) {
    const { match } = this;
    const r = radiusOf(p.n);
    const things: { dx: number; dy: number; d: number; w: number }[] = [];
    let flee = false;
    let strike = false;
    // The sharper ones already think flipped a moment before it happens.
    const flipped = match.flip > 0.3 || (match.flip === 0 && match.flipIn < m.skill * 1.5);
    const sight = 9 + m.skill * 7;
    const look = (x: number, y: number, n: number, player: boolean) => {
      const dx = x - p.x,
        dy = y - p.y;
      const d = Math.max(0.3, Math.hypot(dx, dy));
      if (d > sight || (d > 4 && !sees(p.x, p.y, x, y))) return;
      if (n === p.n) return;
      if (player && flipped ? n < p.n : n > p.n) {
        if (d > 7) return;
        things.push({ dx: dx / d, dy: dy / d, d, w: -14 / (d * d * 0.35 + 0.5) });
        if (player && d < 3.2) flee = true;
      } else {
        const worth = player ? Math.floor(n / 2) + 3 : n;
        things.push({ dx: dx / d, dy: dy / d, d, w: (worth * (player ? 1.1 : 1) + 1.5) / (d + 1.5) });
        if (player && d < 3.6 && worth > 4) strike = true;
      }
    };
    for (const o of match.players.values()) {
      if (o !== p && o.status === 'up' && o.protect <= 0) look(o.x, o.y, o.n, true);
    }
    for (const s of match.strays.values()) if (s.n < p.n || s.kind > 0) look(s.x, s.y, s.n, false);

    let best = -Infinity;
    let heading = m.heading;
    for (let i = 0; i < DIRS; i++) {
      const a = (i / DIRS) * Math.PI * 2;
      const cx = Math.cos(a),
        cy = Math.sin(a);
      let score = 0;
      for (const t of things) {
        const along = t.dx * cx + t.dy * cy;
        score += t.w * (t.w > 0 ? Math.max(0, along) ** 3 : along);
      }
      // Walls ahead, near and further on.
      if (!isFree(p.x + cx * 0.8, p.y + cy * 0.8, r * 0.9)) score -= 6;
      else if (!isFree(p.x + cx * 2.2, p.y + cy * 2.2, r * 0.8)) score -= 1.2;
      // Keep going roughly the same way, drift to the middle when there is nothing about.
      score += Math.cos(a - m.heading) * 0.35;
      score -= ((p.x * cx + p.y * cy) / ARENA_HALF) * 0.25;
      score += (this.rng() - 0.5) * (1 - m.skill) * 1.2;
      if (score > best) {
        best = score;
        heading = a;
      }
    }
    m.heading = heading;
    if (p.cd <= 0 && (flee || strike) && this.rng() < 0.15 + m.skill * 0.35) m.dashes = (m.dashes + 1) % 256;
  }
}
