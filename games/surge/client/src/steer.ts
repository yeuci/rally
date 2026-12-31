import type { Vec2 } from '@rally/game-surge-server';

/**
 * On the track the crowd goes where your finger drags it, like a slider: the drag moves a target sideways from where
 * the crowd was when the finger went down, and the stick sent to the server chases that target.
 */
export class Steer {
  private pressId = -1;
  private anchor = 0;

  /** A new race: a finger still down is taken up afresh. */
  reset(): void {
    this.pressId = -1;
  }

  /** `x`: where our crowd is drawn; `unitsPerPx`: track units a CSS px of drag is worth. */
  stick(drag: { id: number; dx: number }, x: number, unitsPerPx: number, half: number): Vec2 {
    if (drag.id !== this.pressId) {
      this.pressId = drag.id;
      // Usually dx is still 0. A finger that was already down (from the ring, say) starts from where it is.
      this.anchor = x - drag.dx * unitsPerPx;
    }
    let target = this.anchor + drag.dx * unitsPerPx;
    // Dragging past the edge moves the anchor along, so turning back answers at once.
    if (Math.abs(target) > half) {
      const over = target - Math.sign(target) * half;
      this.anchor -= over;
      target -= over;
    }
    const v = (target - x) * 1.6;
    return { x: Math.abs(v) < 0.08 ? 0 : Math.max(-1, Math.min(1, v)), y: 0 };
  }
}
