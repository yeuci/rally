import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_IDS, MOST, PART_IDS, type Part, YOU, partAt, rng, sockets } from '../src/rules.ts';
import {
  type Fair,
  type FriendMonsters,
  LIVES,
  OLD_ME,
  ROUNDS,
  type Run,
  SPARES,
  addStitch,
  battle,
  buy,
  carryOut,
  loose,
  loot,
  newRun,
  nextRound,
  over,
  plausible,
  pointsOf,
  reroll,
  seenBefore,
  sew,
  stow,
  takeLoot,
  takeStitch,
  think,
  worth,
} from '../src/run.ts';
import { lanes, lesson, preview, remark, scales, trial } from '../src/advice.ts';
import { build } from './helpers.ts';

const start = (seed = 1, more: Partial<Parameters<typeof newRun>[0]> = {}) =>
  newRun({ seed, id: 'r', body: 'tub', ...more });
const friend = (name: string, rounds: number[]): FriendMonsters => ({
  name,
  tag: `t${name}`,
  rounds: Object.fromEntries(rounds.map((n) => [n, build('chair', ['chicken', 'legs'], ['goose', 'top', 3])])),
});
/** Play a run through as somebody with sense would. */
function play(run: Run, each: (run: Run) => void = () => {}) {
  const r = rng(run.seed);
  for (;;) {
    for (let i = 0; i < 14; i++) {
      const m = think(run, 2);
      if (!m) break;
      carryOut(run, m);
      each(run);
    }
    const f = battle(run);
    if (over(run)) return;
    const l = loot(run, f);
    if (l.length) takeLoot(run, l[Math.floor(r() * l.length)]!);
    nextRound(run);
    each(run);
  }
}

describe('a run', () => {
  test('thread never goes below nothing, parts only sit where there is a socket, and it ends', () => {
    for (let s = 1; s <= 9; s++) {
      const run = start(s, { body: BODY_IDS[s % 3]!, fair: (s % 3) as Fair });
      play(run, (r) => {
        assert.ok(r.thread >= 0 && r.spares.length <= SPARES);
        const ok = sockets(r);
        assert.ok(r.parts.every((p) => ok.includes(p.slot)));
        assert.equal(new Set(r.parts.map((p) => p.slot)).size, r.parts.length);
        assert.ok(r.spares.every((p) => p.slot === undefined));
      });
      assert.ok(run.losses === LIVES || run.round === ROUNDS);
      assert.equal(run.log.length, run.wins + run.losses);
      assert.equal(Object.keys(run.saved).length, run.round);
    }
  });

  test('it is plain data: saved and loaded in the middle it goes on the same', () => {
    const a = start(5);
    for (let i = 0; i < 5; i++) carryOut(a, think(a, 2)!);
    const b = JSON.parse(JSON.stringify(a)) as Run;
    for (const r of [a, b]) {
      const f = battle(r);
      const l = loot(r, f);
      if (l[0]) takeLoot(r, l[0]);
      nextRound(r);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  });

  test('left in the middle of a fight, the same one is shown again and nothing counts twice', () => {
    const run = start(3);
    assert.equal(seenBefore(run), null);
    carryOut(run, think(run, 2)!);
    const f = battle(run);
    const [wins, losses] = [run.wins, run.losses];
    const again = seenBefore(JSON.parse(JSON.stringify(run)) as Run)!;
    assert.equal(again.won, f.won);
    assert.deepEqual(again.events, f.events);
    assert.deepEqual([run.wins, run.losses], [wins, losses]);
    nextRound(run);
    assert.equal(seenBefore(run), null);
  });

  test('the first one can be beaten with what one is given, more so in somebody’s very first run', () => {
    const wins = (first: boolean) => {
      let won = 0;
      for (let s = 1; s <= 200; s++) {
        const run = start(s, { body: BODY_IDS[s % 3]!, first });
        const S = sockets(run);
        const side = S.includes('right') ? 'right' : 'nose';
        run.parts = build(run.body, ['chicken', 'legs'], ['goose', S[0]!, 3], ['pan', side, 4]).parts;
        won += battle(run).won ? 1 : 0;
      }
      return won;
    };
    const [always, gentle] = [wins(false), wins(true)];
    assert.ok(always > 100 && gentle > 160, `${always} and ${gentle} of 200`);
  });

  test('friends wait in some rounds, nobody more than twice, never in the first; one’s own in the fourth', () => {
    const own = build('pumpkin', ['donkey', 'legs']);
    const run = start(4, { friends: [friend('ann', [1, 2, 3, 4, 5, 6, 7])], mine: { 4: own } });
    const kinds = run.foes.map((f) => f.kind);
    assert.equal(kinds[0], 'rival');
    assert.equal(kinds[3], 'mine');
    assert.equal(kinds.filter((k) => k === 'friend').length, 2);
    const many = start(4, { friends: ['a', 'b', 'c', 'd', 'e'].map((n) => friend(n, [1, 2, 3, 4, 5, 6, 7])) });
    const names = many.foes.flatMap((f) => (f.kind === 'friend' ? [f.name] : []));
    assert.equal(new Set(names).size, 4, 'everybody once before anybody twice');
    // Somebody who never got further than the second fight is only met there.
    const early = start(4, { friends: [friend('ann', [1, 2])] });
    assert.deepEqual(
      early.foes.flatMap((f, i) => (f.kind === 'friend' ? [i + 1] : [])),
      [2],
    );
    run.round = 3;
    nextRound(run);
    assert.equal(run.next.owner, OLD_ME);
  });

  test('a limb keeps the name of whoever sewed it first', () => {
    const run = start(1, { friends: [friend('ann', [2])] });
    run.round = 1;
    nextRound(run);
    assert.equal(run.next.owner, 'ann');
    run.next.parts[1]!.by = 'ben';
    run.next.parts[1]!.tag = 'tben';
    const f = { winner: 0, torn: [[], run.next.parts] } as unknown as Parameters<typeof loot>[1];
    const l = loot(run, f);
    assert.deepEqual(
      l.map((p) => [p.id, p.by, p.tag]),
      [
        ['goose', 'ben', 'tben'],
        ['chicken', 'ann', 'tann'],
      ],
    );
    takeLoot(run, l[0]!);
    assert.deepEqual(run.trophies, [{ id: 'goose', by: 'ben', tag: 'tben' }]);
    assert.equal(run.spares.at(-1)!.by, 'ben');
    // One's own limb, won back: on the shelf, but not on the wall.
    takeLoot(run, { ...loose('pan'), by: YOU });
    assert.equal(run.trophies.length, 1);
  });

  test('points: later fights and bigger fairs count more, hearts only after the seventh', () => {
    const run = start();
    run.log = [1, 2, 3].map((round) => ({ round, won: round !== 2, foe: '', why: '' }));
    run.losses = 1;
    assert.equal(pointsOf(run), 40);
    run.log = [1, 2, 3, 4, 5, 6, 7].map((round) => ({ round, won: true, foe: '', why: '' }));
    run.losses = 0;
    assert.equal(pointsOf(run), 340);
    assert.equal(pointsOf({ ...run, fair: 2 }), 1020);
  });
});

describe('the bench', () => {
  const ready = () => {
    const run = start();
    run.parts = build('tub', ['chicken', 'legs'], ['goose', 'topL'], ['accordion', 'left'], ['pan', 'left+']).parts;
    run.spares = [loose('goose'), loose('dog')];
    return run;
  };
  test('two of a kind become one bigger one, up to size 3', () => {
    const run = ready();
    const { grown } = sew(run, run.spares[0]!, 'topL');
    assert.equal(grown!.level, 2);
    assert.equal(sew(run, loose('goose'), 'topL').grown!.level, 3);
    const more = sew(run, loose('goose'), 'topL');
    assert.equal(more.grown, undefined);
    assert.equal(more.off[0]!.level, 3, 'a fourth one takes its place instead');
  });
  test('moving: two parts change places; new ones push the old one off', () => {
    const run = ready();
    sew(run, partAt(run, 'topL')!, 'legs');
    assert.deepEqual([partAt(run, 'legs')!.id, partAt(run, 'topL')!.id], ['goose', 'chicken']);
    const { off } = sew(run, run.spares[1]!, 'topL');
    assert.deepEqual([off.length, off[0]!.id, off[0]!.slot], [1, 'chicken', undefined]);
  });
  test('without the accordion, what hung on it comes loose, also when it moves', () => {
    const run = ready();
    const { off } = sew(run, run.spares[1]!, 'left');
    assert.deepEqual(off.map((p) => p.id).sort(), ['accordion', 'pan']);
    const other = ready();
    assert.deepEqual(
      sew(other, partAt(other, 'left')!, 'right').off.map((p) => p.id),
      ['pan'],
    );
    // And never onto its own end.
    const own = ready();
    sew(own, partAt(own, 'left')!, 'left+');
    assert.ok(own.parts.every((p) => sockets(own).includes(p.slot)));
  });
  test('buying, stitching, unravelling and new offers cost what they say', () => {
    const run = ready();
    run.thread = 5;
    const { cost } = run.shop[0]!;
    assert.ok(buy(run, 0));
    assert.equal(run.thread, 5 - cost);
    assert.equal(buy(run, 0), null, 'sold');
    run.thread = 4;
    const goose = partAt(run, 'topL') as Part;
    while (addStitch(run, goose));
    assert.deepEqual([goose.stitches, run.thread], [MOST, 1]);
    assert.equal(worth(goose), 1 + 3);
    assert.ok(takeStitch(run, goose));
    assert.equal(run.thread, 2);
    assert.ok(reroll(run) && reroll(run));
    assert.ok(!reroll(run));
    assert.equal(run.shop.length, 3);
  });
  test('a full shelf unravels what comes next', () => {
    const run = ready();
    run.spares = PART_IDS.slice(0, SPARES).map(loose);
    run.thread = 0;
    assert.equal(stow(run, loose('bell')), 'unravelled');
    assert.equal(run.thread, 2);
  });
  test('only what could have been sewn by then is plausible', () => {
    assert.ok(plausible(build('tub', ['chicken', 'legs'], ['goose', 'topL', 5]), 1));
    assert.ok(!plausible(build('tub', ['chicken', 'legs', 5, 3], ['bell', 'topL', 5, 3], ['bell', 'topR', 5, 3]), 1));
    assert.ok(!plausible(build('tub', ['goose', 'nose']), 7), 'a bathtub has no nose');
    assert.ok(!plausible(build('tub', ['goose', 'left+']), 7), 'on the end of nothing');
    assert.ok(!plausible(build('tub', ['goose', 'left'], ['pan', 'left']), 7), 'two on one socket');
    for (let s = 1; s <= 6; s++) {
      const run = start(s, { body: BODY_IDS[s % 3]! });
      play(run);
      for (const [n, b] of Object.entries(run.saved)) assert.ok(plausible(b!, Number(n)), `run ${s}, fight ${n}`);
    }
  });
});

describe('advice', () => {
  test('the first steps go from legs to the fight', () => {
    const run = start();
    assert.deepEqual(lesson(run).drag, { id: 'chicken', to: 'legs' });
    sew(run, run.spares.shift()!, 'legs');
    assert.deepEqual(lesson(run).drag, { id: 'goose', to: 'topL' });
    sew(run, run.spares.shift()!, 'topL');
    assert.match(lesson(run).text, /card above/);
    sew(run, run.spares.shift()!, 'left');
    assert.match(lesson(run).text, /thread left/);
    run.thread = 0;
    assert.ok(lesson(run).ready);
  });
  test('a preview changes nothing and says where it would strike', () => {
    const run = start();
    run.parts = build('tub', ['chicken', 'legs']).parts;
    run.next = build('tub', ['donkey', 'legs'], ['cactus', 'topL'], ['goose', 'topR']);
    const before = JSON.stringify(run);
    const goose = run.spares[1]!;
    assert.equal(preview(run, goose, 'topL'), 'Strikes high: at their cactus first.');
    assert.equal(preview(run, goose, 'left'), 'Strikes in the middle, where nothing is in the way.');
    assert.match(preview(run, goose, 'legs'), /not legs/);
    assert.match(preview(run, loose('chicken'), 'legs'), /bigger one/);
    assert.equal(trial(run, goose, 'topL').parts.length, 2);
    assert.equal(JSON.stringify(run), before);
  });
  test('the card names whoever is hit first, first', () => {
    const l = lanes(build('tub', ['accordion', 'topL'], ['goose', 'topR'], ['pan', 'topL+'], ['chicken', 'legs']));
    assert.deepEqual(
      l[0]!.parts.map((p) => p.slot),
      ['topL+', 'topL', 'topR'],
    );
    assert.equal(l[1]!.parts.length, 0);
  });
  test('weight', () => {
    const run = start();
    assert.match(remark(run, 0), /No legs/);
    run.parts = build('tub', ['chicken', 'legs'], ['bell', 'topL'], ['clock', 'topR']).parts;
    assert.equal(remark(run, 0), '18 too heavy: it will keep falling over.');
    assert.deepEqual(scales(run), { text: 'Weight 60 of 42', full: 1, over: true });
  });
});
