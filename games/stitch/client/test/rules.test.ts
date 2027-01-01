import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BODY_IDS,
  type Build,
  MOTHS,
  PART_IDS,
  type Part,
  fight,
  heightOf,
  neighbours,
  sockets,
  strengthOf,
  temper,
  weigh,
} from '../src/rules.ts';
import { RIVAL_NAMES, rivalBuild } from '../src/rivals.ts';
import { type Short, build } from './helpers.ts';

const regular = (i: number, seed: number) => rivalBuild(RIVAL_NAMES[i % 5]!, 1 + (seed % 7), seed);
/** How often the first one wins, 0 … 1. */
const share = (a: Build, b: Build, n: number) => {
  let w = 0;
  for (let s = 0; s < n; s++) w += fight(a, b, s, { quiet: true }).winner === 0 ? 1 : 0;
  return w / n;
};

describe('a fight', () => {
  test('the same seed gives the same fight, another one a different one', () => {
    for (let s = 0; s < 100; s++) {
      const [a, b] = [regular(s, s), regular(s + 3, s)];
      assert.deepEqual(fight(a, b, s), fight(a, b, s));
    }
    const [a, b] = [regular(0, 5), regular(1, 5)];
    assert.notDeepEqual(fight(a, b, 1).events, fight(a, b, 2).events);
  });

  test('every one ends by itself, nothing that has come off acts again, and time only goes on', () => {
    for (let s = 0; s < 1500; s++) {
      const f = fight(regular(s, s), regular(s * 3 + 1, s), s);
      assert.ok(f.time < 45, `${f.time}`);
      const gone = [new Set<string>(), new Set<string>()] as const;
      let last = 0;
      for (const e of f.events) {
        assert.ok(e.t >= last);
        last = e.t;
        if (e.k === 'tear') e.all.forEach((x) => gone[e.side].add(x));
        else if (e.k === 'strike' || e.k === 'splash' || e.k === 'chime' || e.k === 'mend' || e.k === 'crow')
          assert.ok(!gone[e.side].has(e.slot), `${e.k} ${e.slot} in fight ${s}`);
      }
      const end = f.events.at(-1)!;
      assert.ok(end.k === 'end' && end.winner === f.winner);
      assert.ok(f.report[0].length >= 1 && f.report[1].length >= 1);
      assert.deepEqual(
        f.torn.map((t) => t.length),
        gone.map((g) => g.size),
      );
    }
  });

  test('what hangs on an accordion goes with it', () => {
    // Tea gets at both, and the accordion is sewn on badly.
    const a = build('tub', ['chicken', 'legs', 5], ['teapot', 'topL', 5, 3], ['teapot', 'topR', 5, 3]);
    const b = build('tub', ['donkey', 'legs', 5], ['accordion', 'right', 2], ['cactus', 'right+', 5, 3]);
    let seen = 0;
    for (let s = 0; s < 40; s++) {
      for (const e of fight(a, b, s).events) {
        if (e.k !== 'tear' || e.side !== 1 || e.slot !== 'right' || !e.all.includes('right+')) continue;
        seen++;
        assert.deepEqual(e.all, ['right', 'right+']);
      }
    }
    assert.ok(seen > 0);
  });

  test('too much weight falls over, and balloons help', () => {
    const foe = build('chair', ['chicken', 'legs', 5], ['cactus', 'top', 5]);
    const heavy = build('tub', ['chicken', 'legs', 5], ['bell', 'topL', 5], ['clock', 'topR', 5]);
    const light = { ...heavy, parts: [...heavy.parts, ...build('tub', ['balloons', 'tail', 5]).parts] };
    let [a, b] = [0, 0];
    for (let s = 0; s < 50; s++) {
      a += fight(heavy, foe, s).falls[0];
      b += fight(light, foe, s).falls[0];
    }
    assert.ok(a > 60 && b < a / 2, `${a} falls, ${b} with balloons`);
    const why = fight(heavy, foe, 1).report[0].find((r) => r.kind === 'topple');
    assert.match(why!.text, /too heavy for your legs/);
  });

  test('looking first pays: strike where they are open, guard where they strike', () => {
    const foe = build('tub', ['chicken', 'legs', 3], ['goose', 'right', 4], ['pan', 'left', 4]);
    const legs: Short = ['chicken', 'legs', 3];
    const good = build('tub', legs, ['goose', 'topL', 4], ['pan', 'topR', 4], ['umbrella', 'right', 2]);
    const bad = build('tub', legs, ['goose', 'left', 4], ['pan', 'right', 4], ['umbrella', 'topL', 2]);
    const [g, b] = [share(good, foe, 300), share(bad, foe, 300)];
    assert.ok(g > b + 0.15, `well placed ${g}, badly placed ${b}`);
  });

  test('stitches and size matter', () => {
    const of = (n: number, level = 1) =>
      build('chair', ['chicken', 'legs', n], ['goose', 'top', n, level], ['pan', 'right', n, level]);
    assert.ok(share(of(4), of(2), 300) > 0.7);
    assert.ok(share(of(3, 2), of(3, 1), 300) > 0.7);
  });

  test('a clock makes its neighbours strike more often', () => {
    const foe = build('tub', ['donkey', 'legs', 5], ['cactus', 'topL', 5]);
    const rate = (beside: Part['id']) => {
      let n = 0;
      for (let s = 0; s < 40; s++) {
        const f = fight(build('chair', ['donkey', 'legs', 5], ['bell', 'top', 5], [beside, 'left', 5]), foe, s);
        n += f.events.filter((e) => e.k === 'strike' && e.side === 0 && e.slot === 'top').length / f.time;
      }
      return n;
    };
    assert.ok(rate('clock') > rate('cactus') * 1.1);
  });

  test('whoever sees their own limb on the other one strikes faster', () => {
    const a = { ...build('chair', ['chicken', 'legs', 3], ['goose', 'top', 3]), owner: 'ann' };
    const other = build('tub', ['chicken', 'legs', 3], ['goose', 'topL', 5, 1, 'ann']);
    const plain = build('tub', ['chicken', 'legs', 3], ['goose', 'topL', 5]);
    assert.ok(fight(a, other, 1).events.some((e) => e.k === 'grudge' && e.side === 0));
    assert.ok(!fight(a, plain, 1).events.some((e) => e.k === 'grudge'));
    const pecks = (b: Build) => {
      let n = 0;
      for (let s = 0; s < 60; s++) {
        const f = fight(a, b, s);
        n += f.events.filter((e) => e.k === 'strike' && e.side === 0 && e.slot === 'top' && e.t < 9).length;
      }
      return n;
    };
    assert.ok(pecks(other) > pecks(plain) * 1.05, `${pecks(other)} pecks against ${pecks(plain)}`);
  });

  test('when nobody can win the moths come', () => {
    const wall = build('tub', ['chicken', 'legs', 5], ['cactus', 'topL', 5], ['umbrella', 'left', 5]);
    const f = fight(wall, wall, 3);
    assert.ok(f.time >= MOTHS && f.events.some((e) => e.k === 'moths'));
  });

  test('a monster without any legs at all can still fight', () => {
    const f = fight(build('pumpkin', ['plunger', 'top', 5]), build('tub', ['chicken', 'legs']), 1);
    assert.ok(f.events.some((e) => e.k === 'strike' && e.side === 0));
  });
});

describe('a build', () => {
  test('sockets: one more at the end of each accordion, except on its legs', () => {
    assert.ok(!sockets(build('tub', ['accordion', 'legs'])).includes('legs+'));
    const b = build('tub', ['accordion', 'left'], ['accordion', 'left+']);
    assert.ok(sockets(b).includes('left+') && sockets(b).includes('left++'));
    assert.equal(heightOf('tub', 'left++'), 'middle');
    assert.deepEqual(neighbours('tub', 'left+'), ['left']);
  });
  test('neighbours go both ways on every body', () => {
    for (const body of BODY_IDS)
      for (const s of sockets({ body, parts: [] }))
        for (const n of neighbours(body, s).filter((x) => !x.endsWith('+')))
          assert.ok(neighbours(body, n).includes(s), `${body} ${s} ${n}`);
  });
  test('weight, seams and tempers', () => {
    assert.deepEqual(weigh(build('tub')), { weight: 16, carry: 0, speed: 0.3, over: 0 });
    assert.equal(weigh(build('tub', ['goose', 'legs'])).carry, 26);
    assert.equal(weigh(build('tub', ['chicken', 'legs', 2, 3])).carry, 59);
    assert.equal(
      strengthOf('chair', build('chair', ['goose', 'top', 4]).parts[0]!) -
        strengthOf('tub', build('tub', ['goose', 'topL', 2]).parts[0]!),
      12,
    );
    const t = temper(build('tub', ['goose', 'topL'], ['dog', 'topR'], ['bell', 'left'], ['clock', 'right']));
    assert.deepEqual(t.map((x) => x.kind).sort(), ['chime', 'fright', 'quarrel']);
  });
  test('rivals spend what they have and always stand on something', () => {
    for (let s = 0; s < 400; s++) {
      const b = regular(s, s);
      assert.equal(new Set(b.parts.map((p) => p.slot)).size, b.parts.length);
      assert.ok(b.parts.some((p) => p.slot === 'legs'));
      assert.ok(b.parts.every((p) => PART_IDS.includes(p.id) && sockets(b).includes(p.slot)));
    }
  });
});
