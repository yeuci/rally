import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { YOU } from '../src/rules.ts';
import { battle, carryOut, newRun, think } from '../src/run.ts';
import {
  type FriendSave,
  type Met,
  finish,
  hang,
  isOpen,
  newsFor,
  parseProgress,
  readFriends,
  share,
  tagOf,
} from '../src/saved.ts';
import { build } from './helpers.ts';

const [ANN, BEN, CAT] = ['user-ann', 'user-ben', 'user-cat'];
const save = (userId: string, username: string, data: unknown): FriendSave => ({
  userId,
  username,
  data: JSON.parse(JSON.stringify(data)),
});
const monster = (...parts: Parameters<typeof build> extends [unknown, ...infer P] ? P : never) => ({
  ...build('tub', ...parts),
  name: 'Bubbles',
});

describe('progress', () => {
  test('nothing, or nonsense, is a fresh start', () => {
    for (const raw of [null, undefined, 3, 'x', [], {}, { v: 2, runs: 9 }]) {
      const p = parseProgress(raw);
      assert.deepEqual([p.runs, p.run, p.wall], [0, null, []]);
    }
    const p = parseProgress({ v: 1, runs: -3, wins: 2.5, best: ['x', 4], fair: 2, wall: [{ id: 'cow', by: 'x' }, 5] });
    assert.deepEqual([p.runs, p.wins, p.best, p.fair, p.wall], [0, 0, [0, 4, 0], 0, []]);
  });
  test('a run survives being saved; a broken one is dropped', () => {
    const run = newRun({ seed: 3, id: 'abc', body: 'chair' });
    for (let i = 0; i < 4; i++) carryOut(run, think(run, 2)!);
    const p = parseProgress(JSON.parse(JSON.stringify({ ...parseProgress(null), run })));
    assert.deepEqual(p.run, JSON.parse(JSON.stringify(run)));
    for (const broken of [
      { ...run, parts: [{ id: 'cow', slot: 'top', stitches: 2, level: 1 }] },
      { ...run, parts: [{ id: 'goose', slot: 'topL', stitches: 2, level: 1 }] },
      { ...run, foes: [] },
      { ...run, round: 9 },
      { ...run, next: null },
      { ...run, thread: -1 },
    ])
      assert.equal(parseProgress({ ...p, run: broken }).run, null);
  });
  test('five wins open the next fair; the best of everything stays', () => {
    const p = parseProgress(null);
    const run = newRun({ seed: 1, id: 'a', body: 'tub' });
    battle(run);
    assert.ok(!isOpen(1, p.best));
    assert.equal(finish(p, { ...run, wins: 4 }, 90), null);
    assert.equal(finish(p, { ...run, wins: 5 }, 150), 1);
    assert.equal(finish(p, { ...run, wins: 7 }, 120), null, 'it was open already');
    assert.equal(finish(p, { ...run, wins: 5, fair: 1 }, 300), 2);
    assert.deepEqual([p.runs, p.best, p.points, p.run], [4, [7, 5, 0], 300, null]);
    assert.ok(p.mine[1]);
  });
  test('the wall holds sixty, and remembers every kind', () => {
    const p = parseProgress(null);
    hang(p, { id: 'pig', by: 'ann' });
    for (let i = 0; i < 70; i++) hang(p, { id: 'goose', by: `f${i}` });
    assert.deepEqual([p.wall.length, p.wall.at(-1)!.by, p.kinds], [60, 'f69', ['pig', 'goose']]);
  });
});

describe('sharing', () => {
  const met: Met = { id: 'r1-2', to: tagOf(ANN), round: 2, lost: false, took: 'goose', body: 'chair', called: 1 };
  const own = monster(['chicken', 'legs', 3], ['goose', 'topL', 4, 2, 'cat'], ['pan', 'topR', 2, 1, 'Pickle']);
  own.parts[1]!.tag = tagOf(CAT);

  test('there and back: a friend sees the monster, and whose limbs it has if they know them', () => {
    const data = share({ 1: own, 3: own }, [met], tagOf(BEN));
    const [ben] = readFriends([save(BEN, 'ben', data), save(CAT, 'cat', share({}, [], tagOf(CAT)))], ANN);
    assert.deepEqual(Object.keys(ben!.rounds), ['1', '3']);
    const b = ben!.rounds[1]!;
    assert.deepEqual([b.owner, b.name, b.body], ['ben', 'Bubbles', 'tub']);
    assert.deepEqual(
      b.parts.map((p) => p.by),
      [undefined, 'cat', 'Pickle'],
    );
    // Ann does not know Cat: then it is only not Ben's own.
    const [alone] = readFriends([save(BEN, 'ben', data)], ANN);
    assert.equal(alone!.rounds[1]!.parts[1]!.by, undefined);
    // Cat sees her own goose on it.
    const [mine] = readFriends([save(BEN, 'ben', data)], CAT);
    assert.equal(mine!.rounds[1]!.parts[1]!.by, YOU);
  });
  test('no names go out', () => {
    const text = JSON.stringify(share({ 1: own }, [met], tagOf(BEN)));
    for (const word of ['cat', 'ben', 'Bubbles', 'user-']) assert.ok(!text.includes(word), word);
  });
  test('a run’s worth of it is well below the 8 KB a shared slot holds', () => {
    const big = monster(
      ...(
        ['legs', 'topL', 'topL+', 'topL++', 'topR', 'topR+', 'left', 'left+', 'right', 'right+', 'tail'] as const
      ).map((slot): [Parameters<typeof build>[1][0], string, number, number] => [
        slot === 'legs' ? 'chicken' : 'accordion',
        slot,
        5,
        3,
      ]),
    );
    for (const p of big.parts) p.tag = 'abcdefg';
    for (const p of big.parts) p.by = 'somebody';
    const all = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, big]));
    const text = JSON.stringify(share(all, Array(12).fill(met), tagOf(BEN)));
    assert.ok(text.length < 5000, `${text.length}`);
  });
  test('news: what was done to mine, once', () => {
    const friends = readFriends([save(BEN, 'ben', share({}, [met], tagOf(BEN)))], ANN);
    const news = newsFor(friends, ANN, []);
    assert.deepEqual(
      news.map((n) => [n.friend, n.met.took, n.met.lost]),
      [['ben', 'goose', false]],
    );
    assert.deepEqual(newsFor(friends, CAT, []), []);
    assert.deepEqual(newsFor(friends, ANN, [`${news[0]!.tag}-${news[0]!.met.id}`]), []);
  });
  test('whatever a phone may send, only what makes sense gets through', () => {
    const good = share({ 2: own }, [met], tagOf(BEN));
    const part = (p: unknown) => ({ ...good, r: { 2: { ...good.r[2], p: [['chicken', 'legs', 2, 1], p] } } });
    const nonsense: unknown[] = [
      ...[null, 1, 'x', [], {}, { v: 1 }, { v: 1, r: [], m: 'x' }, { v: 9, r: good.r }],
      ...[
        { ...good, r: { 2: null } },
        { ...good, r: { 2: { b: 'boat', n: 0, p: [] } } },
        { ...good, r: { 2: { b: 'tub', n: 99, p: good.r[2]!.p } } },
        { ...good, r: { 2: { b: 'tub', n: 0, p: [] } } },
        { ...good, r: { 9: good.r[2] } },
      ],
      ...[
        part('goose'),
        part(['cow', 'topL', 2, 1]),
        part(['__proto__', 'topL', 2, 1]),
        part(['goose', 'nose', 2, 1]),
        part(['goose', '<b>', 2, 1]),
        part(['goose', 'legs', 2, 1]),
        part(['goose', 'topL', 99, 1]),
        part(['goose', 'topL', 2, 1.5]),
        part(['goose', 'topL', '2', 1]),
        // More than anybody could have bought by then.
        { ...good, r: { 1: { b: 'tub', n: 0, p: ['topL', 'topR', 'left', 'right'].map((s) => ['bell', s, 5, 3]) } } },
      ],
    ];
    for (const data of nonsense) {
      const [f] = readFriends([save(BEN, 'ben', data ?? null)], ANN);
      assert.deepEqual(Object.keys(f?.rounds ?? {}), [], JSON.stringify(data));
    }
    const odd = { ...good, m: [[], ['<img>', tagOf(ANN), 1, 0, 0, 'tub', 0], ['a', 'b', 99, 0, 0, 'tub', 0], 'x'] };
    assert.deepEqual(readFriends([save(BEN, 'ben', odd)], ANN)[0]!.met, []);
    // A tag that is no tag is dropped, the part stays.
    const [f] = readFriends([save(BEN, 'ben', part(['goose', 'topL', 2, 1, '<script>']))], ANN);
    assert.equal(f!.rounds[2]!.parts[1]!.by, undefined);
  });
  test('tags differ for ids that hardly do, and say nothing about the id', () => {
    const tags = new Set(Array.from({ length: 5000 }, (_, i) => tagOf(`user-${i}`)));
    assert.equal(tags.size, 5000);
    for (const t of tags) assert.match(t, /^[0-9a-z]{1,7}$/);
  });
});
