/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Crowd Surge through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-surge test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5200) unless they are
// already running, and asserts: quick play fills up with bots and Alice and Bob land in one room; a drag steers a crowd
// on both pages; a gate is taken once and by one crowd; the ring, the fight, the places and the guest result line; the
// next match; exitRequested leaves at once; a private room with its code and Start button.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: SURGE_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.SURGE_URL || 'http://localhost:5200/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'surge');
/** Small portrait pages: few pixels to render in software. */
const VIEW = { width: 330, height: 640 };
const JOIN_TIMEOUT_MS = 60_000;

const started = [];

async function isUp(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

async function ensureServer(name, url, filter, env = {}) {
  if (await isUp(url)) {
    console.log(`· ${name} already running at ${url}`);
    return;
  }
  console.log(`· starting ${name} (pnpm --filter ${filter} dev)`);
  const child = spawn('pnpm', ['--filter', filter, 'dev'], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  started.push({ name, child });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${name} exited early:\n${output}`);
    if (await isUp(url)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${name} did not come up at ${url} within 90 s:\n${output}`);
}

function stopServers() {
  for (const { name, child } of started.reverse()) {
    try {
      process.kill(-child.pid, 'SIGTERM');
      console.log(`· stopped ${name}`);
    } catch {
      /* already gone */
    }
  }
}

const t0 = Date.now();
let lap = t0;
function timed(line) {
  const now = Date.now();
  console.log(`${line}  [${((now - lap) / 1000).toFixed(1)} s]`);
  lap = now;
}
const passed = (msg) => timed(`✓ ${msg}`);

const probe = (page, expr) => page.evaluate(`window.__surge && window.__surge.${expr}`);
const dev = (page, cmd) => page.evaluate((c) => window.__surge.dev(c), cmd);
const player = (page, name) => page.evaluate((n) => window.__surge.player(n), name);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__surge && window.__surge.joined, null, { timeout: JOIN_TIMEOUT_MS });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the track, the join) and went away once the game reported progress 1, after ready() (the hold contract).
 */
async function assertBootScreen(page, who) {
  await page.waitForSelector('#rally-dev-harness >> [data-role="loading-overlay"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await page.waitForSelector('#loading', { state: 'hidden', timeout: 5_000 });
  const log = await page.textContent('#rally-dev-harness >> [data-role="log"]');
  assert.match(log, /the loading screen stays up until progress 1/, `${who}: held after ready()`);
  assert.match(log, /loading: Joining the match/, `${who}: labelled join stage`);
  assert.match(log, /playable \d+ ms after ready\(\): loading screen hidden/, `${who}: revealed at progress 1`);
}

async function open(browser, query, errors, { waitForJoin = true, viewport = VIEW, hasTouch = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${query}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${query}: ${m.text()}`);
  });
  await page.goto(`${GAME_URL}?${query}&lowfx=1&colyseus=${encodeURIComponent(COLYSEUS_URL)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  if (waitForJoin) await waitJoined(page, `?${query}`);
  return page;
}

async function main() {
  await ensureServer('game server (dev rules)', `${COLYSEUS_URL}/healthz`, '@rally/game-server', {
    PORT: COLYSEUS_PORT,
    RALLY_DEV_RULES: '1',
  });
  const { serverVersion, rooms } = await (await fetch(`${COLYSEUS_URL}/versions`)).json();
  assert.ok(serverVersion >= 6 && rooms.includes('surge'), `game server v${serverVersion} has no surge room`);
  await ensureServer('surge dev server', GAME_URL, '@rally/game-surge', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/surge`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public surge rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play fills Alice's room with bots; they go, Bob joins, and the two of them get a match.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__surge.names().length === 5, null, { timeout: 10_000 });
    assert.equal(
      await alice.evaluate(() => window.__surge.names().filter((n) => window.__surge.player(n).bot).length),
      4,
      'quick play filled the room with four bots',
    );
    await dev(alice, { cmd: 'rules', rules: { countdownTime: 1.5, readyTime: 0.5, overTime: 6 } });
    await dev(alice, { cmd: 'bots', n: 0 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__surge.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade surge via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    for (const page of [alice, bob]) {
      await page.waitForFunction(
        () => window.__surge.phase === 'race' && window.__surge.player('guest-Bob')?.status === 1,
        null,
        { timeout: 30_000 },
      );
    }
    passed('Alice and Bob matchmade into one room (the bots made way); a two-player race started');

    // 2. A drag steers Alice's crowd, on her page (predicted) and on Bob's.
    await dev(alice, { cmd: 'place', x: 0 });
    await alice.mouse.move(120, 450);
    await alice.mouse.down();
    await alice.mouse.move(215, 450, { steps: 4 });
    for (const [page, who] of [
      [alice, 'Alice'],
      [bob, 'Bob'],
    ]) {
      await page
        .waitForFunction(() => window.__surge.player('guest-Alice').x > 3, null, { timeout: 8_000 })
        .catch(() => assert.fail(`${who} does not see Alice steer`));
    }
    await alice.mouse.up();
    assert.ok((await probe(alice, 'own')).x > 2.5, 'drawn where she steered');
    passed("a drag steers Alice's crowd, on both pages");

    // 3. A gate works once: Alice takes it, both pages see it go, and Bob gets nothing from it.
    const ahead = await alice.evaluate(() => {
      const k = window.__surge;
      const front = Math.max(k.player('guest-Alice').y, k.player('guest-Bob').y);
      return k.gates.find((g) => g.y > front + 25 && g.op === 'add');
    });
    const middle = (ahead.x0 + ahead.x1) / 2;
    const before = (await player(alice, 'guest-Alice')).n;
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: middle, y: ahead.y - 1.5, n: before });
    for (const page of [alice, bob]) {
      await page.waitForFunction((id) => window.__surge.taken[id] !== '.', ahead.id, { timeout: 8_000 });
    }
    const slot = (await player(bob, 'guest-Alice')).slot;
    assert.equal((await probe(bob, 'taken'))[ahead.id], String(slot), 'taken by Alice');
    assert.equal((await player(bob, 'guest-Alice')).n, before + ahead.v, `+${ahead.v}`);
    await alice.waitForFunction(() => (window.__surge.fx.gate ?? 0) > 0, null, { timeout: 5_000 });
    passed(`one gate (+${ahead.v}), one owner: Alice has it, on both pages`);
    await alice.screenshot({ path: `${SHOT}-race.png` });

    // 4. Both into the ring; the fight; the bigger crowd wins; places and the guest result line on both pages.
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 0.6, y: 203.6, n: 90 });
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: -0.6, y: 203.6, n: 25 });
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__surge.phase === 'fight', null, { timeout: 15_000 });
    }
    // Now: on a slow machine the next one may have begun by the time the results are looked at.
    const match = await probe(alice, 'match');
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: 0, y: 215 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 0.2, y: 215 });
    for (const [page, title] of [
      [alice, 'You win!'],
      [bob, 'guest-Alice wins'],
    ]) {
      await page.waitForFunction((t) => document.getElementById('banner-title').textContent === t, title, {
        timeout: 15_000,
      });
      await page.waitForFunction(() => window.__surge.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__surge.match > m, match, { timeout: 15_000 });
    passed('the ring: the bigger crowd won; places and the result line on both pages; the next match follows');

    // 5. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__surge.names().includes('guest-Alice'), null, { timeout: 10_000 });
    await alice.context().close();
    await bob.context().close();
    passed('exitRequested → leave: Bob sees her go');

    // 6. A private room: a code, a Start button that needs two, and no bots.
    const host = await open(browser, 'name=Host&private', errors);
    await host.waitForSelector('#start:not([hidden])', { timeout: 10_000 });
    assert.equal(await host.isDisabled('#start'), true, 'not alone');
    const code = await probe(host, 'code');
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.equal(await host.textContent('[data-role="code"]'), code);
    const friend = await open(browser, `name=Friend&code=${code}`, errors);
    assert.equal(await probe(friend, 'roomId'), await probe(host, 'roomId'));
    await host.waitForFunction(() => !document.getElementById('start').disabled, null, { timeout: 10_000 });
    assert.deepEqual(await host.evaluate(() => window.__surge.names()), ['guest-Friend', 'guest-Host']);
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__surge.phase !== 'waiting', null, { timeout: 10_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS surge e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    stopServers();
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nFAIL surge e2e:', err);
    stopServers();
    process.exit(1);
  });
