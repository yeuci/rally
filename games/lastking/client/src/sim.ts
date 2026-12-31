/**
 * Last King's rules: a shared contraption of chambers full of lava, water, gold and boulders over a row of kings. On
 * your turn you pull one pin; whatever it held pours down, splits over the walls below and piles up on the gates above
 * the kings. A gate that holds too much gives way onto its king. Last king alive wins.
 *
 * Engine-free and deterministic: the contraption is a grid of cells and everything in it moves by whole cells on a
 * fixed 60 Hz tick with integer arithmetic only, so every phone gets the same flow (no floating-point physics), and a
 * bot can try a pin by copying a few arrays.
 */

export const TICK = 1 / 60;
/** Ticks run per frame at most: a stall slows the game instead of jumping. */
const MAX_STEPS = 8;

// --- the grid --------------------------------------------------------------------------------------
/** Chamber pitch: 11 cells inside plus one wall. */
export const PITCH = 12;
/** Height of a king's vault, a gate's chamber and an upper chamber, in cells. */
export const VAULT_H = 13;
export const GATE_H = 12;
export const ROW_H = 10;
/** Rows of chambers above the gates. Even rows are shifted half a chamber, so what falls out of one splits in two. */
export const ROWS = 4;
/** y of the gates' floor. */
export const GATE_Y = VAULT_H;
const FIRST_ROW_Y = GATE_Y + 1 + GATE_H;
/** y of upper row `r`'s floor. */
export const rowY = (r: number) => FIRST_ROW_Y + r * (ROW_H + 1);
export const GRID_H = rowY(ROWS);
export const gridWidth = (players: number) => players * PITCH + 1;

/** What a cell holds. */
export const EMPTY = 0,
  WALL = 1,
  LAVA = 2,
  WATER = 3,
  GOLD = 4,
  STONE = 5,
  BOULDER = 6,
  KING = 7;

export type Content = 'lava' | 'water' | 'gold' | 'boulder' | 'empty';
const CELL_OF = { lava: LAVA, water: WATER, gold: GOLD } as const;

/** A gate gives way when its chamber holds this many cells. */
export const GATE_CAPACITY = 58;
/** Lava cells that must touch a king to finish them: a stray drop only singes. */
export const BURNS = 3;
/** Cells of loose stuff in a full (11 wide) chamber; the half chambers at the edges hold half. */
const FILL = 38;
/** A boulder is 5 × 5 with the corners cut off. */
export const BOULDER_SIZE = 5;
const inBoulder = (dx: number, dy: number) => !((dx === 0 || dx === 4) && (dy === 0 || dy === 4));

/** Sideways steps a liquid takes without dropping before it rests (it wakes when a pin goes). */
const MAX_RUN = 16;
/** The board has settled after this long without anything falling. */
const SETTLE_TICKS = 24;
/** ... or after this long whatever happens. */
const MAX_FLOW_TICKS = 60 * 9;

const TURN_SECONDS = 12;
const BOT_PAUSE = 0.7;
const ROUND_PAUSE = 1.6;

export type BotLevel = 'easy' | 'normal' | 'hard';
export interface Seat {
  name: string;
  kind: 'human' | 'bot';
  level?: BotLevel;
}

export interface King extends Seat {
  index: number;
  alive: boolean;
  /** A helmet takes the first boulder. */
  helmet: boolean;
  /** Lava cells that have touched them. */
  burns: number;
  gold: number;
  place: number | null;
  /** The tick they went (ties at the end go to whoever lasted longer). */
  outAt: number;
}

export interface Pin {
  id: number;
  row: number;
  /** Floor cells x0 … x1 (inclusive) at height y. */
  x0: number;
  x1: number;
  y: number;
  content: Content;
  pulled: boolean;
}

export type Phase = 'aim' | 'flow' | 'round' | 'over';

export type SimEvent =
  | { type: 'turn'; player: number }
  | { type: 'pull'; player: number; pin: number }
  | { type: 'gate'; king: number }
  | { type: 'hiss' }
  | { type: 'gold'; king: number; amount: number }
  | { type: 'singe'; king: number }
  | { type: 'helmet'; king: number }
  | { type: 'out'; king: number; by: 'lava' | 'boulder' }
  | { type: 'finale' }
  | { type: 'round'; round: number }
  | { type: 'win'; player: number };

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What happened inside the board during one step, for the match (and the scene) to react to. */
export interface BoardHit {
  king: number;
  what: 'lava' | 'boulder' | 'gold';
}

/**
 * The contraption: cells, particles and boulders. `clone()` is cheap (typed arrays), which is what lets bots try pins.
 */
export class Board {
  readonly w: number;
  readonly h = GRID_H;
  readonly players: number;
  cell: Uint8Array;
  /** Particle id per cell (0 = none), so the scene can follow a drop from cell to cell. */
  id: Uint16Array;
  /** Per cell: a liquid's sideways steps since it last dropped, with its direction in bit 7. */
  private run: Uint8Array;
  private moved: Uint8Array;
  boulders: { id: number; x: number; y: number; dir: number }[] = [];
  gateOpen: boolean[];
  /** Kings' shafts whose king is gone: they drain away whatever falls in. */
  dead: boolean[];
  tick = 0;
  /** Ticks since something last fell. */
  still = 0;
  /** Lava and water that met in the last step (sound). */
  hissed = 0;
  readonly hits: BoardHit[] = [];

  constructor(players: number) {
    this.players = players;
    this.w = gridWidth(players);
    const n = this.w * this.h;
    this.cell = new Uint8Array(n);
    this.id = new Uint16Array(n);
    this.run = new Uint8Array(n);
    this.moved = new Uint8Array(n);
    this.gateOpen = new Array<boolean>(players).fill(false);
    this.dead = new Array<boolean>(players).fill(false);
  }

  clone(): Board {
    const b = new Board(this.players);
    b.cell.set(this.cell);
    b.id.set(this.id);
    b.run.set(this.run);
    b.boulders = this.boulders.map((o) => ({ ...o }));
    b.gateOpen = [...this.gateOpen];
    b.dead = [...this.dead];
    b.tick = this.tick;
    b.still = this.still;
    return b;
  }

  at(x: number, y: number): number {
    return x < 0 || x >= this.w || y < 0 ? WALL : y >= this.h ? EMPTY : this.cell[y * this.w + x]!;
  }

  set(x: number, y: number, kind: number, id = 0) {
    const i = y * this.w + x;
    this.cell[i] = kind;
    this.id[i] = id;
    this.run[i] = 0;
  }

  /** Wake every resting liquid (a pin went, a gate gave way). */
  wake() {
    this.still = 0;
    for (let i = 0; i < this.run.length; i++) this.run[i]! &= 128;
  }

  openGate(k: number) {
    this.gateOpen[k] = true;
    for (let x = k * PITCH + 1; x < (k + 1) * PITCH; x++) this.set(x, GATE_Y, EMPTY);
    this.wake();
  }

  closeGate(k: number) {
    this.gateOpen[k] = false;
    for (let x = k * PITCH + 1; x < (k + 1) * PITCH; x++) this.set(x, GATE_Y, WALL);
  }

  /** Take away what lies loose in king `k`'s vault. */
  sweep(k: number) {
    for (let y = 0; y < GATE_Y; y++) {
      for (let x = k * PITCH + 1; x < (k + 1) * PITCH; x++) {
        const c = this.cell[y * this.w + x]!;
        if (c === LAVA || c === WATER || c === GOLD || c === STONE) this.set(x, y, EMPTY);
      }
    }
  }

  /** Cells of anything resting in king `k`'s gate chamber, by kind. */
  gateLoad(k: number): { lava: number; water: number; gold: number; boulder: number; total: number } {
    const out = { lava: 0, water: 0, gold: 0, boulder: 0, total: 0 };
    for (let y = GATE_Y + 1; y <= GATE_Y + GATE_H; y++) {
      for (let x = k * PITCH + 1; x < (k + 1) * PITCH; x++) {
        const c = this.cell[y * this.w + x]!;
        if (c < LAVA) continue;
        out.total++;
        if (c === LAVA) out.lava++;
        else if (c === WATER) out.water++;
        else if (c === GOLD) out.gold++;
        else if (c === BOULDER) out.boulder++;
      }
    }
    return out;
  }

  /** One tick. Returns the boulders and drops that reached a king through {@link hits}. */
  step() {
    this.tick++;
    this.still++;
    this.hits.length = 0;
    this.hissed = 0;
    this.moved.fill(0);
    this.stepBoulders();
    const { w, h, cell } = this;
    const flip = this.tick & 1;
    for (let y = 0; y < h; y++) {
      for (let k = 0; k < w; k++) {
        const x = flip ? k : w - 1 - k;
        const i = y * w + x;
        const c = cell[i]!;
        if (c < LAVA || c > STONE || this.moved[i]) continue;
        if (c === LAVA) {
          if (this.quench(x, y)) continue;
          // Lava is thick: it moves every other tick.
          if (flip) continue;
        }
        this.stepCell(x, y, i, c);
      }
    }
    this.stepVaults();
  }

  /** Lava next to water: the lava turns to stone and the water boils away. */
  private quench(x: number, y: number): boolean {
    for (const [dx, dy] of NEIGHBOURS) {
      if (this.at(x + dx, y + dy) !== WATER) continue;
      const i = y * this.w + x;
      this.cell[i] = STONE;
      this.moved[i] = 1;
      this.set(x + dx, y + dy, EMPTY);
      this.hissed++;
      this.still = 0;
      return true;
    }
    return false;
  }

  private swap(i: number, j: number) {
    const { cell, id, run, moved } = this;
    const c = cell[j]!,
      d = id[j]!,
      r = run[j]!;
    cell[j] = cell[i]!;
    id[j] = id[i]!;
    run[j] = run[i]!;
    cell[i] = c;
    id[i] = d;
    run[i] = r;
    moved[j] = 1;
    if (c !== EMPTY) moved[i] = 1;
  }

  private stepCell(x: number, y: number, i: number, c: number) {
    const { w, cell, run } = this;
    if (y === 0) return;
    const heavy = c === GOLD || c === STONE;
    const free = (cx: number, cy: number) => {
      if (cx < 0 || cx >= w) return false;
      const k = cell[cy * w + cx]!;
      return k === EMPTY || (heavy && (k === WATER || k === LAVA));
    };
    if (free(x, y - 1)) {
      this.fall(i, i - w);
      return;
    }
    // Slide down a slope; which side first alternates, so piles stay even.
    const side = ((x + this.tick) & 1) === 0 ? 1 : -1;
    for (const s of [side, -side]) {
      if (free(x + s, y - 1) && free(x + s, y)) {
        this.fall(i, i - w + s);
        return;
      }
    }
    if (heavy) return;
    // Liquids run sideways until they find a drop, or give up.
    const steps = run[i]! & 127;
    if (steps >= MAX_RUN) return;
    let dir = run[i]! & 128 ? 1 : -1;
    if (steps === 0) dir = side;
    if (this.at(x + dir, y) !== EMPTY) dir = -dir;
    if (this.at(x + dir, y) !== EMPTY) {
      run[i] = (dir > 0 ? 128 : 0) | (steps + 1);
      return;
    }
    run[i] = (dir > 0 ? 128 : 0) | (steps + 1);
    this.swap(i, i + dir);
  }

  private fall(i: number, j: number) {
    this.run[i]! &= 128;
    this.swap(i, j);
    this.still = 0;
  }

  // --- boulders ---
  /** Whether a boulder could sit at (bx, by): nothing solid there (loose stuff gets pushed aside). */
  private fits(o: { x: number; y: number }, bx: number, by: number): boolean {
    for (let dy = 0; dy < BOULDER_SIZE; dy++) {
      for (let dx = 0; dx < BOULDER_SIZE; dx++) {
        if (!inBoulder(dx, dy)) continue;
        const x = bx + dx,
          y = by + dy;
        const c = this.at(x, y);
        if (c === WALL || c === KING) return false;
        if (c === BOULDER) {
          const ox = x - o.x,
            oy = y - o.y;
          const own = ox >= 0 && ox < BOULDER_SIZE && oy >= 0 && oy < BOULDER_SIZE && inBoulder(ox, oy);
          if (!own) return false;
        }
      }
    }
    return true;
  }

  private moveBoulder(o: { id: number; x: number; y: number }, bx: number, by: number) {
    // Lift the boulder out, take what is in its way, and put that into the cells it leaves.
    const freed: number[] = [];
    for (let dy = 0; dy < BOULDER_SIZE; dy++)
      for (let dx = 0; dx < BOULDER_SIZE; dx++)
        if (inBoulder(dx, dy)) {
          const i = (o.y + dy) * this.w + o.x + dx;
          this.cell[i] = EMPTY;
          this.id[i] = 0;
          freed.push(i);
        }
    const pushed: { kind: number; id: number }[] = [];
    const taken = new Set<number>();
    for (let dy = 0; dy < BOULDER_SIZE; dy++)
      for (let dx = 0; dx < BOULDER_SIZE; dx++)
        if (inBoulder(dx, dy)) {
          const i = (by + dy) * this.w + bx + dx;
          if (this.cell[i] !== EMPTY) pushed.push({ kind: this.cell[i]!, id: this.id[i]! });
          this.cell[i] = BOULDER;
          this.id[i] = o.id;
          this.run[i] = 0;
          taken.add(i);
        }
    // Topmost freed cells first: what was under the boulder ends up on it.
    for (let k = freed.length - 1; k >= 0 && pushed.length; k--) {
      const i = freed[k]!;
      if (taken.has(i)) continue;
      const p = pushed.pop()!;
      this.cell[i] = p.kind;
      this.id[i] = p.id;
      this.run[i] = 0;
      this.moved[i] = 1;
    }
    o.x = bx;
    o.y = by;
    this.still = 0;
  }

  private stepBoulders() {
    for (const o of [...this.boulders].sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (o.y > 0 && this.fits(o, o.x, o.y - 1)) {
        this.moveBoulder(o, o.x, o.y - 1);
        continue;
      }
      if (o.y === 0) continue;
      // Resting on something: roll off it when it only holds one side (or the very middle: then `dir` decides).
      let left = false,
        right = false,
        middle = false;
      for (let dx = 0; dx < BOULDER_SIZE; dx++) {
        const row = dx === 0 || dx === 4 ? 1 : 0;
        const c = this.at(o.x + dx, o.y + row - 1);
        if (c !== WALL && c !== KING && c !== BOULDER) continue;
        if (c === BOULDER && this.id[(o.y + row - 1) * this.w + o.x + dx] === o.id) continue;
        if (dx < 2) left = true;
        else if (dx > 2) right = true;
        else middle = true;
        // A king breaks the fall.
        if (c === KING) {
          this.smash(o);
          left = right = true;
          break;
        }
      }
      if (left && right) continue;
      const dir = left ? 1 : right ? -1 : middle ? o.dir : 0;
      if (dir && this.fits(o, o.x + dir, o.y)) this.moveBoulder(o, o.x + dir, o.y);
    }
  }

  /** A boulder lands on a king and breaks up. */
  private smash(o: { id: number; x: number; y: number }) {
    const king = Math.min(this.players - 1, Math.floor((o.x + 2) / PITCH));
    this.hits.push({ king, what: 'boulder' });
    for (let dy = 0; dy < BOULDER_SIZE; dy++)
      for (let dx = 0; dx < BOULDER_SIZE; dx++) if (inBoulder(dx, dy)) this.set(o.x + dx, o.y + dy, EMPTY);
    this.boulders = this.boulders.filter((b) => b !== o);
    this.still = 0;
  }

  // --- the kings' vaults ---
  private stepVaults() {
    const { w, cell } = this;
    for (let k = 0; k < this.players; k++) {
      const x0 = k * PITCH + 1;
      for (let y = 0; y < GATE_Y; y++) {
        for (let x = x0; x < x0 + PITCH - 1; x++) {
          const i = y * w + x;
          const c = cell[i]!;
          if (c === EMPTY || c === KING || c === WALL) continue;
          if (this.dead[k]) {
            // An empty throne: everything drains away at the bottom.
            if (y === 0 && c !== BOULDER) {
              this.set(x, y, EMPTY);
              this.still = 0;
            }
            continue;
          }
          if (c === LAVA && this.touchesKing(x, y)) {
            this.hits.push({ king: k, what: 'lava' });
            this.set(x, y, EMPTY);
            this.still = 0;
          } else if (c === GOLD && (y === 0 || this.touchesKing(x, y) || this.at(x, y - 1) === GOLD)) {
            this.hits.push({ king: k, what: 'gold' });
            this.set(x, y, EMPTY);
            this.still = 0;
          } else if (y === 0 && (c === STONE || (c === WATER && (this.tick & 3) === 0))) {
            this.set(x, y, EMPTY);
            this.still = 0;
          }
        }
      }
      if (this.dead[k]) {
        for (const o of this.boulders.filter((b) => b.y === 0 && b.x >= x0 && b.x < x0 + PITCH)) {
          for (let dy = 0; dy < BOULDER_SIZE; dy++)
            for (let dx = 0; dx < BOULDER_SIZE; dx++) if (inBoulder(dx, dy)) this.set(o.x + dx, o.y + dy, EMPTY);
          this.boulders = this.boulders.filter((b) => b !== o);
        }
      }
    }
  }

  private touchesKing(x: number, y: number): boolean {
    for (const [dx, dy] of NEIGHBOURS) if (this.at(x + dx, y + dy) === KING) return true;
    return false;
  }

  /** Stand a king in vault `k` (3 wide, 6 tall), or take them away. */
  placeKing(k: number, on: boolean) {
    for (let y = 0; y < 6; y++) for (let x = k * PITCH + 5; x <= k * PITCH + 7; x++) this.set(x, y, on ? KING : EMPTY);
  }
}

const NEIGHBOURS = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;

/** What a round's chambers hold: more lava every round. */
function deal(rng: () => number, count: number, round: number): Content[] {
  const lava = Math.min(0.62, 0.36 + round * 0.06);
  const out: Content[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + rng()) / count;
    out.push(t < lava ? 'lava' : t < lava + 0.2 ? 'water' : t < lava + 0.31 ? 'boulder' : 'gold');
  }
  // Fisher–Yates.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A fresh contraption over `kings` (the living ones). */
export function buildBoard(players: number, alive: readonly boolean[], rng: () => number, round: number) {
  const board = new Board(players);
  const { w } = board;
  // Outer walls, and the walls between vaults and gate chambers.
  for (let y = 0; y < GRID_H; y++) {
    board.set(0, y, WALL);
    board.set(w - 1, y, WALL);
  }
  for (let k = 0; k < players; k++) {
    for (let y = 0; y <= GATE_Y + GATE_H; y++) board.set((k + 1) * PITCH, y, WALL);
    board.closeGate(k);
    if (alive[k]) board.placeKing(k, true);
    else {
      board.dead[k] = true;
      board.openGate(k);
    }
  }
  const pins: Pin[] = [];
  for (let r = 0; r < ROWS; r++) {
    const y = rowY(r);
    // Even rows are shifted half a chamber: a half chamber at each edge.
    const walls: number[] = [0];
    if (r % 2 === 0) for (let k = 0; k < players; k++) walls.push(k * PITCH + PITCH / 2);
    else for (let k = 1; k < players; k++) walls.push(k * PITCH);
    walls.push(w - 1);
    for (let c = 0; c + 1 < walls.length; c++) {
      const x0 = walls[c]! + 1;
      const x1 = walls[c + 1]! - 1;
      if (c > 0) for (let dy = 0; dy <= ROW_H; dy++) board.set(walls[c]!, y + dy, WALL);
      for (let x = x0; x <= x1; x++) board.set(x, y, WALL);
      pins.push({ id: pins.length, row: r, x0, x1, y, content: 'empty', pulled: false });
    }
  }
  const contents = deal(rng, pins.length, round);
  let nextId = 1;
  pins.forEach((p, i) => {
    p.content = contents[i]!;
    const width = p.x1 - p.x0 + 1;
    if (p.content === 'boulder') {
      const x = p.x0 + Math.floor((width - BOULDER_SIZE) / 2);
      const o = { id: 60000 + board.boulders.length, x, y: p.y + 1, dir: rng() < 0.5 ? -1 : 1 };
      board.boulders.push(o);
      for (let dy = 0; dy < BOULDER_SIZE; dy++)
        for (let dx = 0; dx < BOULDER_SIZE; dx++) if (inBoulder(dx, dy)) board.set(x + dx, o.y + dy, BOULDER, o.id);
      return;
    }
    if (p.content === 'empty') return;
    let left = Math.round((FILL * width) / (PITCH - 1));
    for (let dy = 1; left > 0; dy++) {
      for (let x = p.x0; x <= p.x1 && left > 0; x++, left--) board.set(x, p.y + dy, CELL_OF[p.content], nextId++);
    }
  });
  return { board, pins };
}

function removePin(board: Board, pin: Pin) {
  for (let x = pin.x0; x <= pin.x1; x++) board.set(x, pin.y, EMPTY);
  board.wake();
}

/** Open every gate that holds too much. Returns the kings under them. */
function strainGates(board: Board): number[] {
  const out: number[] = [];
  for (let k = 0; k < board.players; k++) {
    if (!board.gateOpen[k] && board.gateLoad(k).total >= GATE_CAPACITY) {
      board.openGate(k);
      out.push(k);
    }
  }
  return out;
}

const BOT_TRIES: Record<BotLevel, number> = { easy: 3, normal: 8, hard: 99 };
/** How far off a bot's judgement can be. */
const BOT_NOISE: Record<BotLevel, number> = { easy: 60, normal: 18, hard: 3 };

export class KingSim {
  readonly players: King[];
  board!: Board;
  pins: Pin[] = [];
  phase: Phase = 'aim';
  current = 0;
  round = 1;
  winner: number | null = null;
  turnLeft = TURN_SECONDS;
  /** Pins pulled in the whole match. */
  pulls = 0;
  /** Kings whose gate gave way with lava in it and who lived (water saved them). */
  readonly soaked = new Set<number>();
  /** Kings who took a boulder on the helmet. */
  readonly dented = new Set<number>();
  finale = false;

  private readonly rng: () => number;
  private readonly botRng: () => number;
  private acc = 0;
  private ticks = 0;
  private flowTicks = 0;
  private pause = 0;
  private lavaOver = new Set<number>();
  private plan: { tries: Pin[]; best: Pin | null; score: number; wait: number } | null = null;
  private events: SimEvent[] = [];

  readonly seed: number;

  constructor(seats: Seat[], seed: number) {
    this.seed = seed;
    if (seats.length < 2 || seats.length > 6) throw new Error(`2–6 kings, got ${seats.length}`);
    this.rng = mulberry32(seed);
    this.botRng = mulberry32(seed ^ 0x5bd1e995);
    this.players = seats.map((s, index) => ({
      ...s,
      index,
      alive: true,
      helmet: true,
      burns: 0,
      gold: 0,
      place: null,
      outAt: Infinity,
    }));
    this.current = Math.floor(this.rng() * seats.length);
    this.build();
    this.startTurn(this.current);
  }

  get alive(): King[] {
    return this.players.filter((p) => p.alive);
  }
  get finished(): boolean {
    return this.phase === 'over';
  }
  get humanAiming(): boolean {
    return this.phase === 'aim' && this.players[this.current]!.kind === 'human';
  }
  get turnSeconds(): number {
    return TURN_SECONDS;
  }
  /** How close king `k`'s gate is to giving way, 0 … 1. */
  strain(k: number): number {
    return this.board.gateOpen[k] ? 0 : Math.min(1, this.board.gateLoad(k).total / GATE_CAPACITY);
  }

  private build() {
    const built = buildBoard(
      this.players.length,
      this.players.map((p) => p.alive),
      this.rng,
      this.round,
    );
    // Particle clocks carry on across rounds.
    built.board.tick = this.board?.tick ?? 0;
    this.board = built.board;
    this.pins = built.pins;
    this.finale = false;
  }

  /** The unpulled pin whose chamber covers cell (x, y), if any (where a tap landed). */
  pinAt(x: number, y: number): Pin | null {
    return (
      this.pins.find((p) => !p.pulled && x >= p.x0 - 0.5 && x < p.x1 + 1.5 && y >= p.y && y < p.y + ROW_H + 1) ?? null
    );
  }

  /** Pull a pin on a human's turn. */
  pull(id: number): boolean {
    if (!this.humanAiming) return false;
    return this.pullPin(id);
  }

  private pullPin(id: number): boolean {
    const pin = this.pins[id];
    if (!pin || pin.pulled || this.phase !== 'aim') return false;
    pin.pulled = true;
    this.pulls++;
    removePin(this.board, pin);
    this.events.push({ type: 'pull', player: this.current, pin: id });
    this.phase = 'flow';
    this.flowTicks = 0;
    this.plan = null;
    return true;
  }

  private startTurn(player: number) {
    this.current = player;
    this.phase = 'aim';
    this.turnLeft = TURN_SECONDS;
    this.plan = null;
    this.events.push({ type: 'turn', player });
  }

  /** Advance by `dt` seconds of game time; returns what happened. */
  advance(dt: number): SimEvent[] {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= TICK - 1e-9 && steps < MAX_STEPS && !this.finished) {
      this.acc -= TICK;
      steps++;
      this.step();
    }
    if (steps === MAX_STEPS) this.acc = 0;
    const out = this.events;
    this.events = [];
    return out;
  }

  private step() {
    this.ticks++;
    if (this.phase === 'aim') this.stepAim();
    else if (this.phase === 'flow') this.stepFlow();
    else if (this.phase === 'round') {
      this.pause -= TICK;
      if (this.pause <= 0) {
        this.round++;
        this.build();
        this.events.push({ type: 'round', round: this.round });
        this.startTurn(this.nextAlive());
      }
    }
  }

  private stepAim() {
    this.turnLeft -= TICK;
    const p = this.players[this.current]!;
    if (p.kind === 'bot') {
      this.stepBot(p);
      return;
    }
    if (this.turnLeft <= 0) {
      const left = this.pins.filter((x) => !x.pulled);
      this.pullPin(left[Math.floor(this.rng() * left.length)]!.id);
    }
  }

  private stepFlow() {
    this.flowTicks++;
    this.board.step();
    if (this.board.hissed && this.ticks % 6 === 0) this.events.push({ type: 'hiss' });
    for (const k of strainGates(this.board)) {
      if (this.board.gateLoad(k).lava > 0) this.lavaOver.add(k);
      this.events.push({ type: 'gate', king: k });
    }
    const gold = new Map<number, number>();
    for (const h of this.board.hits) {
      const king = this.players[h.king]!;
      if (!king.alive) continue;
      if (h.what === 'gold') {
        king.gold++;
        gold.set(h.king, (gold.get(h.king) ?? 0) + 1);
      } else if (h.what === 'lava') {
        king.burns++;
        if (king.burns >= BURNS) this.kill(king, 'lava');
        else this.events.push({ type: 'singe', king: h.king });
      } else if (king.helmet) {
        king.helmet = false;
        this.dented.add(h.king);
        this.events.push({ type: 'helmet', king: h.king });
      } else this.kill(king, 'boulder');
    }
    for (const [king, amount] of gold) this.events.push({ type: 'gold', king, amount });
    if (this.board.still >= SETTLE_TICKS || this.flowTicks >= MAX_FLOW_TICKS) this.settle();
  }

  private kill(king: King, by: 'lava' | 'boulder') {
    king.alive = false;
    king.outAt = this.ticks;
    this.board.placeKing(king.index, false);
    this.board.dead[king.index] = true;
    // The empty shaft stays open for the rest of the round.
    if (!this.board.gateOpen[king.index]) this.board.openGate(king.index);
    this.events.push({ type: 'out', king: king.index, by });
  }

  private settle() {
    for (const k of this.lavaOver) if (this.players[k]!.alive) this.soaked.add(k);
    this.lavaOver.clear();
    for (const p of this.players) {
      if (!p.alive) continue;
      // Singes heal between turns; the vault is swept and the gate goes back in.
      p.burns = 0;
      this.board.sweep(p.index);
      if (this.board.gateOpen[p.index]) this.board.closeGate(p.index);
    }
    const alive = this.alive;
    if (alive.length <= 1) {
      this.finish();
      return;
    }
    if (this.pins.some((p) => !p.pulled)) {
      this.startTurn(this.nextAlive());
      return;
    }
    if (!this.finale) {
      // No pins left: every gate gives way at once.
      this.finale = true;
      this.events.push({ type: 'finale' });
      for (const p of alive) {
        if (this.board.gateLoad(p.index).lava > 0) this.lavaOver.add(p.index);
        this.board.openGate(p.index);
      }
      this.flowTicks = 0;
      return;
    }
    this.phase = 'round';
    this.pause = ROUND_PAUSE;
  }

  private nextAlive(): number {
    for (let i = 1; i <= this.players.length; i++) {
      const k = (this.current + i) % this.players.length;
      if (this.players[k]!.alive) return k;
    }
    return this.current;
  }

  private finish() {
    // Whoever is left wins; if the last ones went together, whoever lasted longest, then the richest, then the seat.
    const order = [...this.players].sort(
      (a, b) => Number(b.alive) - Number(a.alive) || b.outAt - a.outAt || b.gold - a.gold || a.index - b.index,
    );
    order.forEach((p, i) => (p.place = i + 1));
    this.winner = order[0]!.index;
    this.phase = 'over';
    this.events.push({ type: 'win', player: this.winner });
  }

  // --- bots ---
  /** Try one pin per tick on a copy of the board, then pull the best after a short think. */
  private stepBot(p: King) {
    const level = p.level ?? 'normal';
    if (!this.plan) {
      const left = this.pins.filter((x) => !x.pulled);
      for (let i = left.length - 1; i > 0; i--) {
        const j = Math.floor(this.botRng() * (i + 1));
        [left[i], left[j]] = [left[j]!, left[i]!];
      }
      this.plan = { tries: left.slice(0, BOT_TRIES[level]), best: null, score: -Infinity, wait: BOT_PAUSE };
    }
    const plan = this.plan;
    plan.wait -= TICK;
    const pin = plan.tries.pop();
    if (pin) {
      const score = this.judge(p.index, pin) + (this.botRng() - 0.5) * 2 * BOT_NOISE[level];
      if (score > plan.score) {
        plan.score = score;
        plan.best = pin;
      }
      return;
    }
    if (plan.wait <= 0) this.pullPin(plan.best!.id);
  }

  /** How good pulling `pin` looks for king `me`: play it out on a copy. */
  judge(me: number, pin: Pin): number {
    const b = this.board.clone();
    removePin(b, pin);
    b.still = 0;
    const burns = this.players.map((p) => p.burns);
    const crushed = this.players.map(() => 0);
    let gold = 0;
    for (let t = 0; t < 420 && b.still < SETTLE_TICKS; t++) {
      b.step();
      strainGates(b);
      for (const h of b.hits) {
        if (h.what === 'lava') burns[h.king]!++;
        else if (h.what === 'boulder') crushed[h.king]!++;
        else if (h.king === me) gold++;
      }
    }
    let score = gold * 0.6;
    for (const k of this.players) {
      if (!k.alive) continue;
      const dead = burns[k.index]! >= BURNS || crushed[k.index]! > (k.helmet ? 1 : 0);
      const load = b.gateLoad(k.index);
      // What is waiting over their head: lava their water will not put out, worse the closer the gate is to going.
      const danger =
        Math.max(-8, load.lava - load.water) * (0.4 + load.total / GATE_CAPACITY) + (k.helmet ? 0 : load.boulder * 0.8);
      const worth = (dead ? 200 : crushed[k.index]! * 25) + danger;
      score += k.index === me ? -worth * 1.6 : worth / Math.max(1, this.alive.length - 1);
    }
    return score;
  }
}
