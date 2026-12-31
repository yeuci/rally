import { Board, decodeLine, type NapStateView, type Stage } from '@rally/game-nap-server';

/**
 * The swarm, replayed here: one deterministic `Board` for every player, from the lines and the seed the server sent.
 * Someone who comes in halfway catches up in one frame (a board costs about a millisecond).
 */
export class Boards {
  private key = '';
  private readonly map = new Map<string, Board>();
  /** How far between two steps the drawing is, 0–1. */
  frac = 0;

  /** Bring every board to `step` (fractional). */
  update(st: NapStateView, stage: Stage, step: number): void {
    const key = `${st.match}:${st.round}`;
    if (key !== this.key) {
      this.key = key;
      this.map.clear();
    }
    st.players.forEach((p, id) => {
      if (p.playing && !this.map.has(id)) this.map.set(id, new Board(stage, decodeLine(p.line), st.seed));
    });
    const to = Math.max(0, Math.min(st.swarmSteps, Math.floor(step)));
    this.frac = to < st.swarmSteps ? Math.max(0, Math.min(1, step - to)) : 0;
    for (const [id, b] of this.map) {
      if (!st.players.get(id)) this.map.delete(id);
      // Boards go on after the sleeper woke: bees keep flying. The server stopped looking, so nothing depends on it.
      while (b.steps < to) b.step();
    }
  }
  clear(): void {
    this.key = '';
    this.map.clear();
  }
  get(id: string): Board | undefined {
    return this.map.get(id);
  }
}
