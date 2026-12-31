import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DEFAULT_SEATS,
  MODES,
  isUnlocked,
  newlyUnlocked,
  parseProgress,
  starText,
  starsFor,
  totalStars,
} from '../src/progress.ts';

const manifest = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8')) as {
  leaderboards: { id: string }[];
};

test('stars: 0–3 per match by the weight squeezed in; each mode counts its best match', () => {
  assert.equal(starsFor('classic', 0), 0);
  assert.equal(starsFor('classic', 200), 1);
  assert.equal(starsFor('classic', 799), 2);
  assert.equal(starsFor('blind', 800), 3);
  assert.equal(totalStars({ classic: 450, blind: 200 }), 3);
  assert.equal(starText(2), '★★☆');
  for (const m of MODES) assert.ok(m.stars[0] > 0 && m.stars[0] < m.stars[1] && m.stars[1] < m.stars[2]);
});

test('Broken Dial unlocks at 2 stars; Classic is always open', () => {
  const none = { classic: 0, blind: 0 };
  assert.ok(isUnlocked('classic', none));
  assert.ok(!isUnlocked('blind', { classic: 449, blind: 0 }));
  assert.deepEqual(
    newlyUnlocked(none, { classic: 450, blind: 0 }).map((m) => m.id),
    ['blind'],
  );
  assert.deepEqual(newlyUnlocked({ classic: 450, blind: 0 }, { classic: 900, blind: 0 }), []);
});

test('every mode has its own leaderboard in the manifest', () => {
  assert.deepEqual(
    MODES.map((m) => m.board),
    manifest.leaderboards.map((b) => b.id),
  );
});

test('a save slot is read safely: nothing, nonsense and the real thing', () => {
  const fresh = parseProgress(null);
  assert.deepEqual(fresh.seats, DEFAULT_SEATS);
  assert.equal(fresh.mode, 'classic');
  const odd = parseProgress({ bests: { classic: -4, blind: 'x' }, mode: 'nope', seats: ['hard', 'hard', 'zzz'] });
  assert.deepEqual(odd.bests, { classic: 0, blind: 0 });
  assert.deepEqual(odd.seats, ['human', 'hard', 'normal'], 'seat 0 is the phone; unknown levels become normal');
  assert.deepEqual(parseProgress({ seats: ['human'] }).seats, DEFAULT_SEATS);
  const good = { ...fresh, bests: { classic: 640, blind: 120 }, played: 3, wins: 1, mode: 'blind' as const };
  assert.deepEqual(parseProgress(JSON.parse(JSON.stringify(good))), good);
});
