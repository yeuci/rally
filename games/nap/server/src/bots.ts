import { mulberry32 } from './common.ts';
import { Pen, encodeLine } from './line.ts';
import type { NapMatch } from './match.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi', 'Pretzel', 'Dumpling'];

/**
 * Bots draw the stage's own line with an unsteady hand: shifted, squeezed or stretched, wobbling, and sometimes put
 * down too early. They take their time like anyone else.
 */
export class BotDriver {
  private readonly match: NapMatch;
  private readonly rng: () => number;
  private readonly plans = new Map<string, { round: string; at: number }>();
  /** Dev and tests: bots draw nothing and are never ready. */
  frozen = false;

  constructor(match: NapMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    if (this.frozen || m.phase !== 'draw') return;
    const round = `${m.match}:${m.round}`;
    for (const p of m.players.values()) {
      if (!p.bot || !p.playing || p.ready) continue;
      let plan = this.plans.get(p.id);
      if (plan?.round !== round) {
        plan = { round, at: m.rules.drawTime * (0.75 - this.rng() * 0.45) };
        this.plans.set(p.id, plan);
      }
      if (m.timer > plan.at) continue;
      m.draw(p.id, m.round, encodeLine(this.scribble()));
      if (p.line.length) m.setReady(p.id, m.round, true);
      else plan.at = m.timer - 0.5;
    }
    for (const id of this.plans.keys()) if (!m.players.has(id)) this.plans.delete(id);
  }

  private scribble() {
    const { stage, ink } = this.match;
    const r = () => this.rng() - 0.5;
    const pen = new Pen(stage, ink);
    const { x, y } = stage.sleeper;
    // Mostly close to the line that works; now and then well off.
    const off = this.rng() < 0.45 ? 2.2 : 0.8;
    const wide = 1 + r() * 0.3 * off,
      high = 1 + r() * 0.24 * off;
    const dx = r() * 0.5 * off,
      dy = r() * 0.2 * off;
    const stop = this.rng() < 0.2 ? 0.7 + this.rng() * 0.2 : 1;
    const hint = this.rng() < 0.5 ? stage.hint : [...stage.hint].reverse();
    const n = Math.max(2, Math.round(hint.length * stop));
    for (const [hx, hy] of hint.slice(0, n)) {
      pen.to({ x: x + (hx - x) * wide + dx + r() * 0.12 * off, y: y + (hy - y) * high + dy + r() * 0.12 * off });
    }
    return pen.points;
  }
}
