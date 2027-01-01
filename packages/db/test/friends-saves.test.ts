// 20270101000100_friends_saves.sql: save slots named `friends-…` are readable by accepted friends, and by nobody else.
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { asAnon, asAnonymousUser, asUser, createTestDb, insertGame, signUp, signUpAnonymously } from './harness.ts';

interface Row {
  user_id: string;
  username: string;
  data: unknown;
}

describe('friends_saves', () => {
  let db: PGlite;
  let ann: string;
  let ben: string;
  let cat: string;

  const put = (uid: string, slot: string, data: unknown, game = 'stitch') =>
    asUser(db, uid, () => db.query(`select public.save_put($1, $2, $3::jsonb)`, [game, slot, JSON.stringify(data)]));
  const read = (uid: string, slot = 'friends-monster', limit: number | null = null, game = 'stitch') =>
    asUser(
      db,
      uid,
      async () =>
        (
          await db.query<Row>(`select user_id, username, data from public.friends_saves($1, $2, $3)`, [
            game,
            slot,
            limit,
          ])
        ).rows,
    );
  const befriend = (a: string, b: string, status = 'accepted') =>
    db.query(
      `insert into public.friendships (user_id, friend_id, status, accepted_at)
         values ($1, $2, $3::friendship_status, case when $3 = 'accepted' then now() end)`,
      [a, b, status],
    );

  before(async () => {
    db = await createTestDb();
    await insertGame(db, 'stitch');
    await insertGame(db, 'other');
    const user = (username: string) => signUp(db, { username, birth_date: '2000-01-01' });
    ann = await user('ann');
    ben = await user('ben');
    cat = await user('cat');
  });
  after(() => db.close());
  beforeEach(async () => {
    await db.exec(`delete from public.friendships; delete from public.blocks; delete from public.game_saves;
                   delete from public.rate_limits; update public.profiles set privacy = '{}'::jsonb;`);
  });

  test('friends read it in both directions; strangers, pending requests and the writer do not', async () => {
    await put(ben, 'friends-monster', { body: 'tub' });
    assert.deepEqual(await read(ann), [], 'strangers');
    await befriend(ann, ben, 'pending');
    assert.deepEqual(await read(ann), [], 'a request is not a friendship');
    await db.exec(`delete from public.friendships`);
    await befriend(ann, ben);
    assert.deepEqual(await read(ann), [{ user_id: ben, username: 'ben', data: { body: 'tub' } }]);
    await put(ann, 'friends-monster', { body: 'chair' });
    assert.deepEqual(await read(ben), [{ user_id: ann, username: 'ann', data: { body: 'chair' } }]);
    assert.deepEqual(
      (await read(ann)).map((r) => r.username),
      ['ben'],
      'never my own',
    );
    assert.deepEqual(await read(cat), []);
  });

  test('only slots named friends-…, and only of that game and slot', async () => {
    await befriend(ann, ben);
    await put(ben, 'main', { secret: 1 });
    await put(ben, 'friends-monster', { n: 1 }, 'other');
    await put(ben, 'friends-second', { n: 2 });
    for (const slot of ['main', 'friends', 'friendsXmonster', 'Friends-monster', '%', ''])
      await assert.rejects(read(ann, slot), /INVALID: only slots that start with friends-/, slot);
    assert.deepEqual(await read(ann), []);
    assert.deepEqual(
      (await read(ann, 'friends-second')).map((r) => r.data),
      [{ n: 2 }],
    );
    // The table itself stays owner-only.
    await asUser(db, ann, async () => {
      assert.equal((await db.query(`select 1 from public.game_saves where user_id = $1`, [ben])).rows.length, 0);
    });
  });

  test('a block either way or private games hide it', async () => {
    await befriend(ann, ben);
    await put(ben, 'friends-monster', { n: 1 });
    for (const [a, b] of [
      [ann, ben],
      [ben, ann],
    ]) {
      await db.query(`insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`, [a, b]);
      assert.deepEqual(await read(ann), []);
      await db.exec(`delete from public.blocks`);
    }
    const privacy = (games: string) =>
      db.query(`update public.profiles set privacy = $2::jsonb where id = $1`, [ben, JSON.stringify({ games })]);
    await privacy('private');
    assert.deepEqual(await read(ann), []);
    await privacy('friends');
    assert.equal((await read(ann)).length, 1);
  });

  test('newest first, and the limit is clamped', async () => {
    await befriend(ann, ben);
    await befriend(cat, ann);
    await put(ben, 'friends-monster', { n: 1 });
    await put(cat, 'friends-monster', { n: 2 });
    await db.query(`update public.game_saves set updated_at = now() - interval '1 day' where user_id = $1`, [cat]);
    assert.deepEqual(
      (await read(ann)).map((r) => r.username),
      ['ben', 'cat'],
    );
    assert.equal((await read(ann, 'friends-monster', 1)).length, 1);
    assert.equal((await read(ann, 'friends-monster', 0)).length, 1);
    assert.equal((await read(ann, 'friends-monster', 100000)).length, 2);
  });

  test('a shared slot holds less than 8 KB; a private one as much as before', async () => {
    const big = { blob: 'a'.repeat(9000) };
    await assert.rejects(put(ann, 'friends-monster', big), /game_saves_friends_size/);
    await put(ann, 'main', big);
    await put(ann, 'friends-monster', { blob: 'a'.repeat(8000) });
  });

  test('a deleted account takes its slot along', async () => {
    const dan = await signUp(db, { username: 'dan', birth_date: '2000-01-01' });
    await befriend(ann, dan);
    await put(dan, 'friends-monster', { n: 1 });
    assert.equal((await read(ann)).length, 1);
    await db.query(`delete from auth.users where id = $1`, [dan]);
    assert.deepEqual(await read(ann), []);
  });

  test('not for signed-out or anonymous callers', async () => {
    const call = `select * from public.friends_saves('stitch', 'friends-monster')`;
    await asAnon(db, async () => {
      await assert.rejects(db.query(call), /permission denied/);
    });
    const ghost = await signUpAnonymously(db, { username: 'ghost', birth_date: '2000-01-01' });
    await asAnonymousUser(db, ghost, async () => {
      await assert.rejects(db.query(call), /ANONYMOUS_FORBIDDEN/);
    });
  });
});
