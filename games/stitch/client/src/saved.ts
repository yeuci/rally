/** What is kept between visits, and what friends get to see of it. */
import { BODY_IDS, type BodyId, type Build, MOST, PARTS, type Part, type PartId, YOU } from './rules.ts';
import { isRival } from './rivals.ts';
import {
  FAIRS,
  type Fair,
  type FriendMonsters,
  MONSTER_NAMES,
  ROUNDS,
  type Run,
  TO_MOVE_UP,
  type Trophy,
  calledOf,
  nameOf,
  plausible,
} from './run.ts';

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const whole = (x: unknown, lo: number, hi: number): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const count = (x: unknown) => (whole(x, 0, 1e9) ? x : 0);
const isPart = (x: unknown): x is PartId => typeof x === 'string' && Object.hasOwn(PARTS, x);

// --- one's own progress ---

export interface Progress {
  v: 1;
  runs: number;
  /** Fights won, ever. */
  wins: number;
  /** Most wins in a run, by fair. */
  best: [number, number, number];
  points: number;
  fair: Fair;
  /** Limbs torn off and copied, the newest last. */
  wall: Trophy[];
  /** Every kind of limb that ever hung there. */
  kinds: PartId[];
  /** What one's own monsters met lately, for friends to read. */
  met: Met[];
  /** What friends' monsters did to one's own that has been told already. */
  told: string[];
  /** The run that is going on; null between runs. */
  run: Run | null;
  /** What went to the fights of the last run. */
  mine: Partial<Record<number, Build>>;
}
export const WALL = 60;

const emptyProgress = (): Progress => ({
  ...{ v: 1, runs: 0, wins: 0, best: [0, 0, 0], points: 0, fair: 0 },
  ...{ wall: [], kinds: [], met: [], told: [], run: null, mine: {} },
});
/** One's own save: only its outline is checked, for it is one's own. A run that no longer fits is dropped. */
export function parseProgress(raw: unknown): Progress {
  const p = emptyProgress();
  if (!isObject(raw) || raw.v !== 1) return p;
  p.runs = count(raw.runs);
  p.wins = count(raw.wins);
  p.points = count(raw.points);
  if (Array.isArray(raw.best)) p.best = [0, 1, 2].map((i) => count((raw.best as unknown[])[i])) as Progress['best'];
  if (whole(raw.fair, 0, 2)) p.fair = raw.fair as Fair;
  if (Array.isArray(raw.wall))
    p.wall = raw.wall.filter((t): t is Trophy => isObject(t) && isPart(t.id) && typeof t.by === 'string').slice(-WALL);
  if (Array.isArray(raw.kinds)) p.kinds = [...new Set(raw.kinds.filter(isPart))];
  if (Array.isArray(raw.told)) p.told = raw.told.filter((t): t is string => typeof t === 'string').slice(-120);
  if (Array.isArray(raw.met)) p.met = raw.met.filter(isMet).slice(-MET);
  if (isObject(raw.mine)) {
    for (let n = 1; n <= ROUNDS; n++) {
      const b = ownBuild(raw.mine[n]);
      if (b) p.mine[n] = b;
    }
  }
  p.run = ownRun(raw.run);
  if (!isOpen(p.fair, p.best)) p.fair = 0;
  return p;
}
const isLoose = (x: unknown) => isObject(x) && isPart(x.id) && whole(x.stitches, 2, MOST) && whole(x.level, 1, 3);
function ownBuild(x: unknown): Build | null {
  if (!isObject(x) || !BODY_IDS.includes(x.body as BodyId) || !Array.isArray(x.parts)) return null;
  if (typeof x.name !== 'string' || !x.parts.every((p) => isLoose(p) && typeof p.slot === 'string')) return null;
  const build = x as unknown as Build;
  return plausible(build, ROUNDS) ? build : null;
}
function ownRun(x: unknown): Run | null {
  if (!isObject(x) || typeof x.id !== 'string' || !whole(x.round, 1, ROUNDS) || !whole(x.fair, 0, 2)) return null;
  const lists = [x.parts, x.spares, x.shop, x.foes, x.trophies, x.log];
  if (!lists.every(Array.isArray) || !isObject(x.saved) || typeof x.seed !== 'number') return null;
  if (!ownBuild({ ...x, name: '' }) || !ownBuild(x.next) || !(x.spares as unknown[]).every(isLoose)) return null;
  if (!(x.shop as unknown[]).every((o) => isObject(o) && isPart(o.id)) || (x.foes as unknown[]).length !== ROUNDS)
    return null;
  if (!whole(x.thread, 0, 999) || !whole(x.wins, 0, ROUNDS) || !whole(x.losses, 0, 2)) return null;
  return x as unknown as Run;
}

/** A fair opens with enough wins at the one before. */
export const isOpen = (fair: Fair, best: readonly number[]) => fair === 0 || (best[fair - 1] ?? 0) >= TO_MOVE_UP;

/** A run is over: what stays of it. Returns the fair that opened, if one did. */
export function finish(p: Progress, run: Run, points: number): Fair | null {
  const before = FAIRS.map((_, i) => isOpen(i as Fair, p.best));
  p.runs++;
  p.best[run.fair] = Math.max(p.best[run.fair], run.wins);
  p.points = Math.max(p.points, points);
  p.mine = run.saved;
  p.run = null;
  const opened = FAIRS.findIndex((_, i) => !before[i] && isOpen(i as Fair, p.best));
  return opened < 0 ? null : (opened as Fair);
}
export function hang(p: Progress, t: Trophy) {
  p.wall = [...p.wall, t].slice(-WALL);
  if (!p.kinds.includes(t.id)) p.kinds.push(t.id);
}

// --- what friends see ---

/** The save slot friends can read (rally.save.friends). */
export const SHARED_SLOT = 'friends-monsters';

/** Whose something is, without saying it: only who knows the id can tell. */
export function tagOf(userId: string): string {
  let h = 0x811c9dc5;
  for (const c of `stitch:${userId}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  // Spread it: ids that differ in the last letter only should not look alike.
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0).toString(36);
}

/** What one's monster did when it met a friend's. */
export interface Met {
  id: string;
  /** Tag of the friend. */
  to: string;
  round: number;
  /** The friend's monster won. */
  lost: boolean;
  /** The limb that was copied from it. */
  took: PartId | null;
  /** The friend's monster. */
  body: BodyId;
  called: number;
}
const isMet = (x: unknown): x is Met => isObject(x) && !!readMet(packMet(x as unknown as Met));
type PackedPart = [id: string, slot: string, stitches: number, level: number, tag?: string];
interface PackedBuild {
  b: string;
  n: number;
  p: PackedPart[];
}
type PackedMet = [id: string, to: string, round: number, lost: 0 | 1, took: string | 0, body: string, called: number];
export interface Shared {
  v: 1;
  r: Partial<Record<number, PackedBuild>>;
  m: PackedMet[];
}
export const MET = 12;
const TAG = /^[0-9a-z]{1,8}$/;
/** Regulars go by name, people by tag. */
const tagFor = (p: Part, me: string) =>
  p.by === YOU ? me : p.by && isRival(p.by) ? p.by : p.tag && TAG.test(p.tag) ? p.tag : undefined;

/** Everything friends get: no names of anybody, and nothing one could write into. `me` is one's own tag. */
export function share(rounds: Partial<Record<number, Build>>, met: readonly Met[], me: string): Shared {
  const r: Shared['r'] = {};
  for (const [n, b] of Object.entries(rounds)) {
    if (!b) continue;
    const parts = b.parts.map((p): PackedPart => {
      const tag = tagFor(p, me);
      const plain: PackedPart = [p.id, p.slot, p.stitches, p.level];
      return tag ? [p.id, p.slot, p.stitches, p.level, tag] : plain;
    });
    r[Number(n)] = { b: b.body, n: calledOf(b), p: parts };
  }
  const m = met.slice(-MET).map(packMet);
  return { v: 1, r, m };
}

const packMet = (x: Met): PackedMet => [x.id, x.to, x.round, x.lost ? 1 : 0, x.took ?? 0, x.body, x.called];

export interface FriendSave {
  userId: string;
  username: string;
  data: unknown;
}
export interface FriendNews extends FriendMonsters {
  met: Met[];
}
/** What a friend's phone wrote: anything at all may be in there, so only what makes sense is taken. */
export function readFriend(save: FriendSave, me: string, names: ReadonlyMap<string, string>): FriendNews | null {
  const { data, username } = save;
  if (!isObject(data) || data.v !== 1) return null;
  const tag = tagOf(save.userId);
  const rounds: FriendMonsters['rounds'] = {};
  if (isObject(data.r)) {
    for (let n = 1; n <= ROUNDS; n++) {
      const b = readBuild(data.r[n], username, tag, me, names);
      if (b && plausible(b, n)) rounds[n] = b;
    }
  }
  const met = (Array.isArray(data.m) ? data.m.slice(-MET) : []).flatMap((x) => readMet(x) ?? []);
  return { name: username, tag, rounds, met };
}
const isCalled = (body: BodyId, x: unknown): x is number => whole(x, 0, MONSTER_NAMES[body].length - 1);
function readBuild(
  x: unknown,
  owner: string,
  ownerTag: string,
  me: string,
  names: ReadonlyMap<string, string>,
): Build | null {
  if (!isObject(x) || !BODY_IDS.includes(x.b as BodyId) || !Array.isArray(x.p)) return null;
  const body = x.b as BodyId;
  if (!isCalled(body, x.n) || x.p.length < 1 || x.p.length > 16) return null;
  const parts: Part[] = [];
  for (const p of x.p as unknown[]) {
    if (!Array.isArray(p)) return null;
    const [id, slot, stitches, level, tag] = p as unknown[];
    if (!isPart(id) || typeof slot !== 'string' || slot.length > 16) return null;
    if (!whole(stitches, 2, MOST) || !whole(level, 1, 3)) return null;
    const part: Part = { id, slot, stitches, level };
    if (typeof tag === 'string' && tag !== ownerTag) {
      if (tag === me) [part.by, part.tag] = [YOU, tag];
      else if (isRival(tag)) part.by = tag;
      // Somebody both know. Of anybody else it only says that it is not theirs.
      else if (names.has(tag)) [part.by, part.tag] = [names.get(tag)!, tag];
    }
    parts.push(part);
  }
  return { owner, name: nameOf(body, x.n), body, parts };
}
function readMet(x: unknown): Met | null {
  if (!Array.isArray(x)) return null;
  const [id, to, round, lost, took, body, called] = x as unknown[];
  if (typeof id !== 'string' || !/^[0-9a-z-]{1,24}$/.test(id) || typeof to !== 'string' || !TAG.test(to)) return null;
  if (!whole(round, 1, ROUNDS) || !BODY_IDS.includes(body as BodyId) || !isCalled(body as BodyId, called)) return null;
  return { id, to, round, lost: lost === 1, took: isPart(took) ? took : null, body: body as BodyId, called };
}

/** All friends' monsters, read and checked. */
export function readFriends(saves: readonly FriendSave[], userId: string): FriendNews[] {
  const names = new Map(saves.map((s) => [tagOf(s.userId), s.username]));
  const me = tagOf(userId);
  return saves.flatMap((s) => readFriend(s, me, names) ?? []);
}
/** What friends' monsters did to one's own since last time. */
export const newsFor = (friends: readonly FriendNews[], userId: string, told: readonly string[]) => {
  const me = tagOf(userId);
  return friends.flatMap((f) =>
    f.met
      .filter((m) => m.to === me && !told.includes(`${f.tag}-${m.id}`))
      .map((m) => ({ friend: f.name, tag: f.tag, met: m })),
  );
};
