import { DT, moveHero, type Command, type Mover, type Phase } from '@rally/game-outnumber-server';

/**
 * Client-side prediction of your own player: the server's own `moveHero` replayed from the latest authoritative state
 * over one round trip with the commands we sent, so it answers your finger (and the dash button) at once. What others
 * do to it arrives with the next snapshot; the difference is blended out rather than jumped. Everyone else is
 * interpolated in the past (`SnapshotBuffer`).
 */
export const shouldPredict = (phase: Phase) => phase === 'play' || phase === 'waiting';

/** Corrections larger than this (units) are snapped (a new match, a respawn), smaller ones blended with this time constant. */
const SNAP_DISTANCE = 5;
const BLEND_MS = 130;
/** Never replay more than this (a stalled tab or a huge RTT would otherwise run away). */
const MAX_REPLAY_MS = 400;
const STEP_MS = DT * 1000;

export class Predictor {
  rttMs = 0;
  private readonly commands: { t: number; cmd: Command }[] = [];
  private base: { m: Mover; t: number } | null = null;
  private offset = { x: 0, y: 0 };
  private offsetAt = 0;

  /** The command we just sent, at local time `t` (ms). */
  record(t: number, cmd: Command): void {
    this.commands.push({ t, cmd: { ...cmd } });
    // Keep ~2 s of history, but always the entry in effect at the start of that window.
    while (this.commands.length > 2 && this.commands[1]!.t < t - 2000) this.commands.shift();
  }

  private commandAt(t: number): Command {
    let c: Command = { x: 0, y: 0, d: this.base?.m.d ?? 0 };
    for (const e of this.commands) {
      if (e.t > t) break;
      c = e.cmd;
    }
    return c;
  }

  reset(): void {
    this.base = null;
    this.offset = { x: 0, y: 0 };
  }

  /**
   * An authoritative snapshot of our player. `t` is when data of that server tick is expected to arrive on the local
   * clock (free of patch batching and jitter); `now` is when it did. What is drawn stays continuous at `now`.
   */
  rebase(m: Mover, t: number, now = t): void {
    const before = this.sample(now);
    this.base = { m: { ...m }, t };
    this.offsetAt = now;
    this.offset = { x: 0, y: 0 };
    if (!before) return;
    const after = this.predict(now);
    const dx = before.x - after.x,
      dy = before.y - after.y;
    if (Math.hypot(dx, dy) <= SNAP_DISTANCE) this.offset = { x: dx, y: dy };
  }

  /** Where to draw our player now, or null before any snapshot. */
  sample(now: number): { x: number; y: number; dir: number; dash: number; cd: number } | null {
    if (!this.base) return null;
    const p = this.predict(now);
    const k = Math.exp(-Math.max(0, now - this.offsetAt) / BLEND_MS);
    return { x: p.x + this.offset.x * k, y: p.y + this.offset.y * k, dir: p.dir, dash: p.dash, cd: p.cd };
  }

  private predict(now: number): Mover {
    const { m, t } = this.base!;
    const body: Mover = { ...m };
    const total = Math.min(MAX_REPLAY_MS, Math.max(0, now - t + this.rttMs));
    // The local time whose command the server applies first.
    const start = now - total;
    for (let done = 0; done < total;) {
      const h = Math.min(STEP_MS, total - done);
      moveHero(body, this.commandAt(start + done), h / 1000);
      done += h;
    }
    return body;
  }
}
