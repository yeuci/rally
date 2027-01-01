/** A run: seven fights, and the bench between them. Pure and plain data, so it can be saved half way. */
import {
  BODIES,
  type BodyId,
  type Build,
  type Fight,
  MOST,
  PART_IDS,
  PARTS,
  type Part,
  type PartId,
  YOU,
  fight,
  isLegs,
  partAt,
  partDef,
  rng,
  sockets,
  weigh,
} from './rules.ts';
import { FIRST_THREAD, RIVAL_NAMES, chance, income, rivalAgainst } from './rivals.ts';

export const ROUNDS = 7;
export const LIVES = 3;
/** Places on the lower shelf, and in the shop above it. */
export const SPARES = 4;
export const OFFERS = 3;

export type Fair = 0 | 1 | 2;
export const FAIRS = [
  {
    name: 'Village Fair',
    line: 'The regulars bring what they have.',
    thrift: [0.62, 0.72, 0.78, 0.84, 0.9, 0.95, 1],
    ideas: 1,
  },
  {
    name: 'County Show',
    line: 'They have more thread, and watch your last fight.',
    thrift: [0.8, 0.9, 0.98, 1.04, 1.1, 1.14, 1.2],
    ideas: 2,
  },
  {
    name: 'Grand Final',
    line: 'The best there is, sewn to beat what you sewed last.',
    thrift: [0.95, 1.05, 1.12, 1.18, 1.24, 1.3, 1.36],
    ideas: 5,
  },
] as const;
/** So many wins in one run open the next fair. */
export const TO_MOVE_UP = 5;

/** What a monster may be called. The first ones are older than the rest: only add at the end (they are saved by number). */
export const MONSTER_NAMES: Readonly<Record<BodyId, readonly string[]>> = {
  tub: ['Tubby', 'Sir Splashalot', 'Bubbles', 'Taps McGee', 'Baron von Bath', 'Rub-a-Dub', 'Soapy Joe', 'The Plughole'],
  chair: [
    ...['Sir Sits-a-lot', 'Cushion Crusher', 'Lady Lounge', 'The Recliner', 'Count Cushion', 'Sofa So Good'],
    ...['Big Stuffy', 'Armed and Comfy'],
  ],
  pumpkin: [
    ...['Gourdon', 'Pumpzilla', 'Squash Buckler', 'The Gourdfather', 'Pulp Friction', 'Seedy Steve'],
    ...['Patchy McPatch', 'Jack O’Lumpkin'],
  ],
};

/** Somebody to fight. Friends' monsters are copied in when the run begins, so it can go on without a connection. */
export type Foe =
  | { kind: 'rival'; name: string }
  | { kind: 'friend'; name: string; tag: string; build: Build }
  | { kind: 'mine'; build: Build };
/** A friend's monsters by round, as they saved them. */
export interface FriendMonsters {
  name: string;
  tag: string;
  rounds: Partial<Record<number, Build>>;
}

export interface Offer {
  id: PartId;
  cost: number;
  sold?: boolean;
}
export interface LogEntry {
  round: number;
  won: boolean;
  foe: string;
  why: string;
}
/** What was torn off somebody and copied. */
export interface Trophy {
  id: PartId;
  by: string;
  tag?: string;
}
export type Loose = Omit<Part, 'slot'> & { slot?: string };
export interface Run {
  /** When it began: also its name in what is shared. */
  id: string;
  seed: number;
  fair: Fair;
  /** Somebody's very first: the first one they meet has hardly anything on. */
  first?: boolean;
  body: BodyId;
  /** Number in MONSTER_NAMES. */
  called: number;
  round: number;
  wins: number;
  losses: number;
  thread: number;
  parts: Part[];
  spares: Loose[];
  shop: Offer[];
  rolls: number;
  foes: Foe[];
  next: Build;
  trophies: Trophy[];
  log: LogEntry[];
  /** What went to each fight. */
  saved: Partial<Record<number, Build>>;
  /** Fights won without losing a single part. */
  untouched: number;
}

const copy = <T>(x: T): T => structuredClone(x);
const shuffled = <T>(list: readonly T[], r: () => number): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};
export const loose = (id: PartId): Loose => ({ id, stitches: 2, level: 1 });

/** Friends' monsters wait in these rounds if there are any, and the regulars in the rest. The first fight is a gentle one. */
const FRIENDLY = [2, 3, 5, 7];
/** So often at most, when there are few of them. */
const OFTEN = 2;
/** One's own monster of last time. */
const OWN = 4;

export interface RunOptions {
  seed: number;
  id: string;
  body: BodyId;
  fair?: Fair;
  first?: boolean;
  friends?: readonly FriendMonsters[];
  /** What went to the fights of the last run. */
  mine?: Partial<Record<number, Build>> | null;
}
export function newRun({ seed, id, body, fair = 0, first = false, friends = [], mine = null }: RunOptions): Run {
  const r = rng(seed * 101 + 7);
  const order = shuffled(RIVAL_NAMES, r);
  const met = shuffled(friends, r);
  const foes: Foe[] = [];
  let [rival, friend] = [0, 0];
  for (let round = 1; round <= ROUNDS; round++) {
    const own = round === OWN && mine?.[round];
    // The next friend who got that far, everybody once before anybody twice.
    const turn = FRIENDLY.includes(round) ? [...met.slice(friend % (met.length || 1)), ...met] : [];
    const times = (f: FriendMonsters) => foes.filter((x) => x.kind === 'friend' && x.tag === f.tag).length;
    const known = turn.find((f) => f.rounds[round] && times(f) < OFTEN);
    if (own) foes.push({ kind: 'mine', build: copy(own) });
    else if (known) {
      friend = met.indexOf(known) + 1;
      foes.push({ kind: 'friend', name: known.name, tag: known.tag, build: copy(known.rounds[round]!) });
    } else foes.push({ kind: 'rival', name: order[rival++ % order.length]! });
  }
  const run: Run = {
    ...{
      id,
      seed,
      fair,
      first,
      body,
      round: 1,
      wins: 0,
      losses: 0,
      thread: FIRST_THREAD,
      rolls: 0,
      foes,
      untouched: 0,
    },
    called: Math.floor(r() * MONSTER_NAMES[body].length),
    parts: [],
    spares: [loose('chicken'), loose('goose'), loose('pan')],
    shop: [],
    trophies: [],
    log: [],
    saved: {},
    next: { owner: '', name: '', body, parts: [] },
  };
  stock(run);
  meet(run);
  return run;
}
export const nameOf = (body: BodyId, called: number) => MONSTER_NAMES[body][called] ?? MONSTER_NAMES[body][0]!;
/** The number of its name, as it is shared. */
export const calledOf = (b: Pick<Build, 'body' | 'name'>) => Math.max(0, MONSTER_NAMES[b.body].indexOf(b.name));
export const buildOf = (run: Pick<Run, 'body' | 'called' | 'parts'>): Build => ({
  owner: YOU,
  name: nameOf(run.body, run.called),
  body: run.body,
  parts: run.parts,
});
/** One's own monster of last time, as an owner. */
export const OLD_ME = 'You, last time';

/** Legs and one thing more. */
const GENTLE = 0.5;
function meet(run: Run) {
  const foe = run.foes[run.round - 1]!;
  const { thrift, ideas } = FAIRS[run.fair];
  if (foe.kind === 'mine') run.next = { ...copy(foe.build), owner: OLD_ME };
  else if (foe.kind === 'friend') run.next = { ...copy(foe.build), owner: foe.name };
  else {
    const last = run.saved[run.round - 1] ?? null;
    const means = run.first && run.round === 1 ? GENTLE : thrift[run.round - 1]!;
    run.next = rivalAgainst(foe.name, run.round, run.seed, means, last, ideas);
  }
}
function stock(run: Run) {
  const r = rng(run.seed * 977 + run.round * 53 + run.rolls * 7 + 3);
  const own = [...run.parts, ...run.spares].map((p) => p.id);
  const out: Offer[] = [];
  while (out.length < OFFERS) {
    const id =
      r() < 0.25 && own.length ? own[Math.floor(r() * own.length)]! : PART_IDS[Math.floor(r() * PART_IDS.length)]!;
    const { cost } = PARTS[id];
    if (run.round === 1 && (cost > 3 || isLegs(id) || id === 'balloons')) continue;
    if (isLegs(id) && r() < 0.35) continue;
    if (!out.some((o) => o.id === id)) out.push({ id, cost });
  }
  run.shop = out;
}

/** Would `part` on `slot` make the one there bigger? */
export const grows = (run: Pick<Run, 'parts'>, part: Loose, slot: string): boolean => {
  const q = partAt(run, slot);
  return !!q && q !== part && q.id === part.id && q.level + part.level <= 3;
};
export interface Sewn {
  /** The two became this one. */
  grown?: Part;
  /** What had to make room, or lost its socket: no longer on the monster. */
  off: Loose[];
}
/** Put `part` on `slot`. What was there changes places with it, comes off, or the two become one bigger one. */
export function sew(run: Pick<Run, 'body' | 'parts'>, part: Loose, slot: string): Sewn {
  const q = partAt(run, slot);
  if (q && grows(run, part, slot)) {
    q.level += part.level;
    q.stitches = Math.max(q.stitches, part.stitches);
    if (!q.by && part.by) [q.by, q.tag] = [part.by, part.tag];
    run.parts = run.parts.filter((p) => p !== part);
    return { grown: q, off: tidy(run) };
  }
  const from = run.parts.includes(part as Part) ? part.slot : undefined;
  const off: Loose[] = [];
  if (q && q !== part) {
    // Not onto something that hangs on the very thing that moves.
    if (from && !from.startsWith(slot) && !slot.startsWith(from)) q.slot = from;
    else {
      run.parts = run.parts.filter((p) => p !== q);
      off.push(bare(q));
    }
  }
  part.slot = slot;
  if (!run.parts.includes(part as Part)) run.parts.push(part as Part);
  return { off: [...off, ...tidy(run)] };
}
function bare(p: Loose): Loose {
  delete p.slot;
  return p;
}
/** Take off what has lost its socket (the accordion went away), or sits where it cannot. */
export function tidy(run: Pick<Run, 'body' | 'parts'>): Loose[] {
  const out: Loose[] = [];
  for (;;) {
    const ok = sockets(run);
    const lost = run.parts.filter((p) => !ok.includes(p.slot));
    if (!lost.length) return out;
    run.parts = run.parts.filter((p) => !lost.includes(p));
    out.push(...lost.map(bare));
  }
}
export function unsew(run: Run, part: Part): Loose[] {
  run.parts = run.parts.filter((p) => p !== part);
  bare(part);
  return tidy(run);
}
export function addStitch(run: Run, part: Loose): boolean {
  if (run.thread < 1 || part.stitches >= MOST) return false;
  run.thread--;
  part.stitches++;
  return true;
}
export function takeStitch(run: Run, part: Loose): boolean {
  if (part.stitches <= 2) return false;
  run.thread++;
  part.stitches--;
  return true;
}
/** What unravelling it gives back. */
export const worth = (p: Loose) =>
  Math.max(1, Math.floor((PARTS[p.id].cost * p.level) / 2)) + Math.max(0, p.stitches - 2);
export function buy(run: Run, i: number): Loose | null {
  const o = run.shop[i];
  if (!o || o.sold || run.thread < o.cost) return null;
  run.thread -= o.cost;
  o.sold = true;
  return loose(o.id);
}
export function reroll(run: Run): boolean {
  if (run.thread < 1) return false;
  run.thread--;
  run.rolls++;
  stock(run);
  return true;
}
/** Onto the lower shelf, or unravelled when that is full; says which. */
export function stow(run: Run, part: Loose): 'kept' | 'unravelled' {
  if (run.spares.length < SPARES) {
    run.spares.push(bare(part));
    return 'kept';
  }
  run.thread += worth(part);
  return 'unravelled';
}

const fightSeed = (run: Run) => run.seed * 31 + run.round * 7;
/** The next fight. It counts at once: nobody can look at it and turn back. */
export function battle(run: Run): Fight & { won: boolean } {
  const build = copy(buildOf(run));
  run.saved[run.round] = build;
  const f = fight(build, run.next, fightSeed(run));
  const won = f.winner === 0;
  if (won) run.wins++;
  else run.losses++;
  if (won && !f.torn[0].length) run.untouched++;
  run.log.push({ round: run.round, won, foe: run.next.owner, why: f.report[0][0]?.text ?? '' });
  return { ...f, won };
}
/** The fight of this round once more, for somebody who left in the middle of it. */
export function seenBefore(run: Run): (Fight & { won: boolean }) | null {
  const mine = run.saved[run.round];
  if (run.log.length < run.round || !mine) return null;
  const f = fight(mine, run.next, fightSeed(run));
  return { ...f, won: f.winner === 0 };
}
/** What may be copied after a win: what came off them, one of each. */
export function loot(run: Run, f: Fight): Loose[] {
  if (f.winner !== 0) return [];
  const foe = run.foes[run.round - 1]!;
  const owner = foe.kind === 'mine' ? YOU : foe.name;
  const tag = foe.kind === 'friend' ? foe.tag : undefined;
  return f.torn[1]
    .filter((p, i, l) => l.findIndex((q) => q.id === p.id) === i)
    .map((p): Loose => {
      const theirs = p.by && p.by !== YOU;
      return { ...loose(p.id), by: theirs ? p.by! : owner, tag: theirs ? p.tag : tag };
    })
    .sort((a, b) => Number(isLegs(a.id)) - Number(isLegs(b.id)) || PARTS[b.id].cost - PARTS[a.id].cost);
}
/** Copy one of them: onto the wall, and onto the shelf. */
export function takeLoot(run: Run, part: Loose) {
  if (part.by && part.by !== YOU) run.trophies.push({ id: part.id, by: part.by, tag: part.tag });
  if (!over(run)) stow(run, { ...part });
}
export const over = (run: Run) => run.losses >= LIVES || run.round >= ROUNDS;
export function nextRound(run: Run) {
  const won = run.log.at(-1)?.won;
  run.round++;
  run.rolls = 0;
  run.thread += income(run.round) + (won ? 0 : 2);
  stock(run);
  meet(run);
}
/** The later the fight and the bigger the fair the more it counts, and hearts left after the seventh. */
export function pointsOf(run: Run): number {
  const won = run.log.reduce((s, l) => s + (l.won ? l.round * 10 : 0), 0);
  const hearts = run.log.length >= ROUNDS ? (LIVES - run.losses) * 20 : 0;
  return (won + hearts) * (run.fair + 1);
}

// --- somebody who plays by themself, for tests, the demo and hints ---

export type Move =
  { do: 'reroll' } | { do: 'stitch'; slot: string } | { do: 'sew'; slot: string; spare?: number; offer?: number };
/** One sensible thing to do at the bench, found by trying it out against what waits; null when ready. */
export function think(run: Run, tries = 6): Move | null {
  const against = (b: Pick<Run, 'body' | 'parts'>) =>
    chance({ owner: YOU, name: '', body: b.body, parts: b.parts }, run.next, tries);
  const base = run.parts.length ? against(run) : -1;
  const trial = (f: (t: Pick<Run, 'body' | 'parts'>) => void) => {
    const t = copy({ body: run.body, parts: run.parts });
    f(t);
    return weigh(t).over > 12 ? -1 : against(t);
  };
  const acts: { move: Move; gain: number }[] = [];
  const list = [
    ...run.spares.map((p, spare) => ({ p, cost: 0, from: { spare } })),
    ...run.shop.flatMap((o, offer) =>
      o.sold || o.cost > run.thread ? [] : [{ p: loose(o.id), cost: o.cost, from: { offer } }],
    ),
  ];
  for (const { p, cost, from } of list) {
    for (const slot of sockets(run)) {
      const q = partAt(run, slot);
      if ((slot === 'legs') !== isLegs(p.id) || (q?.id === p.id && q.level + p.level > 3)) continue;
      const gain = trial((t) => sew(t, copy(p), slot)) - base - cost * 0.012 + (q ? 0 : 0.08);
      acts.push({ move: { do: 'sew', slot, ...from }, gain });
    }
  }
  for (const p of run.parts) {
    if (run.thread < 1 || p.stitches >= MOST) continue;
    const gain = trial((t) => partAt(t, p.slot)!.stitches++) - base + 0.004;
    acts.push({ move: { do: 'stitch', slot: p.slot }, gain });
  }
  acts.sort((a, b) => b.gain - a.gain);
  if (!partAt(run, 'legs')) {
    const legs = acts.find((a) => a.move.do === 'sew' && a.move.slot === 'legs');
    if (legs) return legs.move;
  }
  if (acts[0] && acts[0].gain > 0.003) return acts[0].move;
  return run.thread > 3 && run.rolls < 2 ? { do: 'reroll' } : null;
}
export function carryOut(run: Run, m: Move): boolean {
  if (m.do === 'reroll') return reroll(run);
  if (m.do === 'stitch') return addStitch(run, partAt(run, m.slot)!);
  const part = m.offer !== undefined ? buy(run, m.offer) : run.spares.splice(m.spare!, 1)[0];
  if (!part) return false;
  for (const p of sew(run, part, m.slot).off) stow(run, p);
  return true;
}

/** Could that have been sewn by round `n`? A little more than anybody could have had. */
export function plausible(build: Build, round: number): boolean {
  const ok = sockets(build);
  const slots = new Set(build.parts.map((p) => p.slot));
  if (slots.size !== build.parts.length || build.parts.some((p) => !ok.includes(p.slot))) return false;
  let most = 9 + FIRST_THREAD + 4 + (round - 1) * 4;
  for (let r = 2; r <= round; r++) most += income(r);
  const spent = build.parts.reduce((s, p) => s + partDef(p.id).cost * p.level + p.stitches - 2, 0);
  return spent <= most;
}
export { BODIES };
