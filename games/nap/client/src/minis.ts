import { LINE_RADIUS, PALETTE, SLEEPER_RADIUS, type Board, type Stage, type Vec2 } from '@rally/game-nap-server';

/** Units shown on a small board, around its sleeper. */
const W = 8.4;
export const MINI = { width: 96, height: 118 };

/** Everyone else's board, small and flat: enough to see whose sleeper is in trouble. */
export function drawMini(canvas: HTMLCanvasElement, stage: Stage, board: Board | null, slot: number): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const { width: w, height: h } = canvas;
  const k = w / W;
  const s = stage.sleeper;
  const cx = Math.max(-5 + W / 2, Math.min(5 - W / 2, s.x)),
    cy = s.y + 2.2;
  const X = (x: number) => (x - cx) * k + w / 2,
    Y = (y: number) => h / 2 - (y - cy) * k;
  const awake = board !== null && !board.asleep;
  g.fillStyle = awake ? '#f6c1b4' : '#c4e8f1';
  g.fillRect(0, 0, w, h);
  for (const b of stage.boxes) {
    g.fillStyle = '#c08a5f';
    g.fillRect(X(b.x0), Y(b.y1), (b.x1 - b.x0) * k, (b.y1 - b.y0) * k);
    g.fillStyle = '#74b963';
    g.fillRect(X(b.x0), Y(b.y1), (b.x1 - b.x0) * k, Math.max(2, 0.18 * k));
  }
  const disc = (x: number, y: number, r: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(X(x), Y(y), r * k, 0, 7);
    g.fill();
  };
  disc(s.x, s.y, SLEEPER_RADIUS, '#b9774a');
  disc(s.x, s.y + 0.5, 0.42, '#5a7be0');
  disc(s.x, s.y - 0.12, 0.34, '#eac59c');
  if (awake) for (const d of [-0.27, 0.27]) disc(s.x + d, s.y + 0.16, 0.17, '#ffffff');
  if (!board) return;
  g.strokeStyle = PALETTE[slot % PALETTE.length]!;
  g.lineWidth = Math.max(2.5, LINE_RADIUS * 2.6 * k);
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  board.world.forEach((p: Vec2, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
  g.stroke();
  for (const n of board.nuts) if (board.steps >= n.from && n.y > -3) disc(n.x, n.y, 0.3, '#8a5a30');
  for (const b of board.bees) if (board.steps >= b.from) disc(b.x, b.y, 0.2, '#e39a00');
}
