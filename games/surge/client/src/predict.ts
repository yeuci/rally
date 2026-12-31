import { DT, moveCrowd, type Mover, type Phase, type Vec2 } from '@rally/game-surge-server';

/**
 * Client-side prediction of your own crowd: the server's own `moveCrowd` replayed from the latest authoritative state
 * over one round trip with the sticks we sent, so it answers your finger at once. What others do to it (shoving on the
 * track, gates, fights) arrives with the next snapshot; the difference is blended out rather than jumped. Everyone
 * else is interpolated in the past (`SnapshotBuffer`).
 */
export const shouldPredict = (phase: Phase) => phase === 'race' || phase === 'ready' || phase === 'fight';

/** Corrections larger than this (units) are snapped (a new match), smaller ones blended with this time constant. */
const SNAP_DISTANCE = 5;
const BLEND_MS = 130;
/** Never replay more than this (a stalled tab or a huge RTT would otherwise run away). */
const MAX_REPLAY_MS = 400;
const STEP_MS = DT * 1000;

export class Predictor {
  rttMs = 0;
  private readonly sticks: { t: number; stick: Vec2 }[] = [];
  private base: { m: Mover; ring: number; t: number } | null = null;
  private offset = { x: 0, y: 0 };
  private offsetAt = 0;

  /** The stick we just sent, at local time `t` (ms). */
  recordStick(t: number, stick: Vec2): void {
    this.sticks.push({ t, stick: { x: stick.x, y: stick.y } });
    // Keep ~2 s of history, but always the entry in effect at the start of that window.
    while (this.sticks.length > 2 && this.sticks[1]!.t < t - 2000) this.sticks.shift();
  }

  stickAt(t: number): Vec2 {
    let s: Vec2 = { x: 0, y: 0 };
    for (const e of this.sticks) {
      if (e.t > t) break;
      s = e.stick;
    }
    return s;
  }

  reset(): void {
    this.base = null;
    this.offset = { x: 0, y: 0 };
  }

  /**
   * An authoritative snapshot of our crowd. `t` is when data of that server tick is expected to arrive on the local
   * clock (free of patch batching and jitter); `now` is when it did. What is drawn stays continuous at `now`.
   */
  rebase(m: Mover, ring: number, t: number, now = t): void {
    const before = this.sample(now);
    this.base = { m: { ...m }, ring, t };
    this.offsetAt = now;
    this.offset = { x: 0, y: 0 };
    if (!before) return;
    const after = this.predict(now);
    const dx = before.x - after.x,
      dy = before.y - after.y;
    if (Math.hypot(dx, dy) <= SNAP_DISTANCE) this.offset = { x: dx, y: dy };
  }

  /** How far past the last snapshot our crowd is drawn, ms; null before any. */
  aheadMs(now: number): number | null {
    return this.base && Math.min(MAX_REPLAY_MS, Math.max(0, now - this.base.t + this.rttMs));
  }

  /** Where to draw our crowd now, or null before any snapshot. */
  sample(now: number): { x: number; y: number } | null {
    if (!this.base) return null;
    const p = this.predict(now);
    const k = Math.exp(-Math.max(0, now - this.offsetAt) / BLEND_MS);
    return { x: p.x + this.offset.x * k, y: p.y + this.offset.y * k };
  }

  private predict(now: number): Mover {
    const { m, ring } = this.base!;
    const body: Mover = { ...m };
    const total = this.aheadMs(now)!;
    // The local time whose stick the server applies first.
    const start = now - total;
    for (let done = 0; done < total;) {
      const h = Math.min(STEP_MS, total - done);
      moveCrowd(body, this.stickAt(start + done), h / 1000, ring);
      done += h;
    }
    return body;
  }
}
