import { type Action, dirOf } from '@rally/game-scarf-server';

export type Steer = Extract<Action, { kind: 'steer' }>;

/**
 * One finger anywhere: the way it has moved from where it went down is the way to go. Pure; CSS px and ms in, what to
 * do out.
 */

/** Closer than this to where it went down, it means nothing. */
export const SLACK = 9;
/** Further than this the finger pulls the middle along, so that turning round never takes a long way back. */
export const LEASH = 52;
/** At most so often, unless they start or stop. */
const MIN_MS = 50;

export class Stick {
  /** Where it went down (or was pulled to), and where it is. */
  x0 = 0;
  y0 = 0;
  x = 0;
  y = 0;
  held = false;

  down(x: number, y: number) {
    this.held = true;
    this.x0 = this.x = x;
    this.y0 = this.y = y;
  }
  move(x: number, y: number) {
    this.x = x;
    this.y = y;
    const [dx, dy] = [x - this.x0, y - this.y0];
    const l = Math.hypot(dx, dy);
    if (l <= LEASH) return;
    this.x0 = x - (dx / l) * LEASH;
    this.y0 = y - (dy / l) * LEASH;
  }
  up() {
    this.held = false;
  }
  /** The way it points, or null. */
  get dir(): number | null {
    if (!this.held || Math.hypot(this.x - this.x0, this.y - this.y0) < SLACK) return null;
    return dirOf(this.x - this.x0, this.y - this.y0);
  }
}

/** What is worth telling the server: a new way, now and then; starting and stopping, at once. */
export class Steering {
  private dir = 0;
  private go = false;
  private at = -Infinity;

  offer(dir: number | null, now: number): Steer | null {
    const go = dir !== null;
    const to = dir ?? this.dir;
    if (go === this.go && (to === this.dir || now - this.at < MIN_MS)) return null;
    return { kind: 'steer', dir: to, go };
  }
  /** It was sent. */
  sent(action: Steer, now: number) {
    this.dir = action.dir;
    this.go = action.go;
    this.at = now;
  }
  /** A new match, or the connection is back: whatever the finger does has to be said again. */
  reset() {
    this.go = false;
    this.at = -Infinity;
  }
}
