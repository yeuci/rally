/**
 * Writes client/src/puzzles.ts: two years of daily puzzles and the practice levels, each with a shortest solution.
 *
 *   node --experimental-strip-types games/rings/scripts/make-puzzles.ts
 *
 * The same seeds give the same file. Changing it changes the puzzle of the day for everyone: only between releases,
 * and never the days already played.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOTCHES, Puzzle, type Ring, encode, solve } from '../client/src/rings.ts';

const WEEKS = 104;
const PRACTICE = 60;
/** Monday to Sunday: rings, and the fewest moves it takes. */
const WEEK: readonly { rings: number; par: number }[] = [
  { rings: 4, par: 4 },
  { rings: 5, par: 5 },
  { rings: 5, par: 6 },
  { rings: 6, par: 6 },
  { rings: 6, par: 7 },
  { rings: 7, par: 7 },
  { rings: 7, par: 8 },
];
const LEVELS: readonly { rings: number; par: number }[] = [{ rings: 2, par: 2 }, { rings: 3, par: 3 }, ...WEEK];

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Rings grown from one cell, at most 3 wide and 4 high (a phone held upright). */
function candidate(n: number, rnd: () => number): Ring[] {
  const cells: [number, number][] = [[0, 0]];
  while (cells.length < n) {
    const [x, y] = cells[Math.floor(rnd() * cells.length)]!;
    const [dx, dy] = STEPS[Math.floor(rnd() * 4)]!;
    const next: [number, number] = [x + dx, y + dy];
    if (cells.some((c) => c[0] === next[0] && c[1] === next[1])) continue;
    const xs = [...cells, next].map((c) => c[0]);
    const ys = [...cells, next].map((c) => c[1]);
    if (Math.max(...xs) - Math.min(...xs) > 2 || Math.max(...ys) - Math.min(...ys) > 3) continue;
    cells.push(next);
  }
  const x0 = Math.min(...cells.map((c) => c[0]));
  const y0 = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => ({ x: x - x0, y: y - y0, gap: Math.floor(rnd() * NOTCHES) }));
}

const seen = new Set<string>();
function make(want: { rings: number; par: number }, seed: number): string {
  const rnd = mulberry32(seed);
  for (;;) {
    const rings = candidate(want.rings, rnd);
    // Nothing may fall off before the first move.
    if (new Puzzle(rings).settle().length) continue;
    const found = solve(rings, want.par);
    if (found?.moves.length !== want.par) continue;
    const text = encode(rings, found.moves);
    const shape = text.split(':')[0]!;
    if (seen.has(shape)) continue;
    seen.add(shape);
    return text;
  }
}

const daily = Array.from({ length: WEEKS * 7 }, (_, i) => make(WEEK[i % 7]!, 0x5eed + i * 7919));
const practice = Array.from({ length: PRACTICE }, (_, i) =>
  make(LEVELS[Math.floor((i / PRACTICE) * LEVELS.length)]!, 0xace + i * 104729),
);
const list = (name: string, about: string, items: string[]) =>
  `/** ${about} */\nexport const ${name}: readonly string[] = [\n${items.map((s) => `  '${s}',\n`).join('')}];\n`;
writeFileSync(
  fileURLToPath(new URL('../client/src/puzzles.ts', import.meta.url)),
  `// Written by scripts/make-puzzles.ts: do not edit. The format is \`decode\` in rings.ts.\n\n` +
    list('DAILY', `${WEEKS} weeks, each from an easy Monday to a hard Sunday.`, daily) +
    `\n` +
    list('PRACTICE', 'Practice levels, easy to hard.', practice),
);
console.log(`${daily.length} daily puzzles, ${practice.length} practice levels`);
