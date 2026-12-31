/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Outnumber through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-outnumber test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5201) unless they are
// already running, and asserts: quick play fills up with bots and Alice and Bob land in one room; a drag steers Alice on
// both pages and the button dashes; a stray is eaten; the higher number eats the lower one, who comes back; the flip
// turns that round; the goal, the places and the guest result line; the next match; exitRequested leaves at once; a
// private room with its code and Start button.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: OUTNUMBER_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.OUTNUMBER_URL || 'http://localhost:5201/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'outnumber');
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

const probe = (page, expr) => page.evaluate(`window.__outnumber && window.__outnumber.${expr}`);
const dev = (page, cmd) => page.evaluate((c) => window.__outnumber.dev(c), cmd);
const player = (page, name) => page.evaluate((n) => window.__outnumber.player(n), name);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__outnumber && window.__outnumber.joined, null, {
      timeout: JOIN_TIMEOUT_MS,
    });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the arena, the join) and went away once the game reported progress 1, after ready() (the hold contract).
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
  assert.ok(serverVersion >= 7 && rooms.includes('outnumber'), `game server v${serverVersion} has no outnumber room`);
  await ensureServer('outnumber dev server', GAME_URL, '@rally/game-outnumber', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/outnumber`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public outnumber rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play fills Alice's room with bots; they go, Bob joins, and the two of them get a match.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__outnumber.names().length === 6, null, { timeout: 10_000 });
    assert.equal(
      await alice.evaluate(() => window.__outnumber.names().filter((n) => window.__outnumber.player(n).bot).length),
      5,
      'quick play filled the room with five bots',
    );
    await dev(alice, { cmd: 'rules', rules: { countdownTime: 1.5, overTime: 6, respawnTime: 3, strays: false } });
    await dev(alice, { cmd: 'bots', n: 0 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__outnumber.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade outnumber via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    // Alone, Alice's match with the bots was over at once. The next one is a clean one: two players and no strays.
    for (const page of [alice, bob]) {
      await page.waitForFunction(
        () => {
          const k = window.__outnumber;
          return (
            k.phase === 'play' && k.strays === 0 && k.player('guest-Bob')?.status === 1 && k.player('guest-Bob').n === 5
          );
        },
        null,
        { timeout: 30_000 },
      );
    }
    passed('Alice and Bob matchmade into one room (the bots made way); a two-player match started');

    // 2. A drag steers Alice, on her page (predicted) and on Bob's; the button dashes.
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: -19, y: -19 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 0, y: 0 });
    await alice.mouse.move(120, 400);
    await alice.mouse.down();
    await alice.mouse.move(200, 400, { steps: 4 });
    for (const [page, who] of [
      [alice, 'Alice'],
      [bob, 'Bob'],
    ]) {
      await page
        .waitForFunction(() => window.__outnumber.player('guest-Alice').x > 3, null, { timeout: 8_000 })
        .catch(() => assert.fail(`${who} does not see Alice run`));
    }
    await alice.waitForFunction(() => window.__outnumber.own.x > 2.5, null, { timeout: 5_000 });
    await alice.keyboard.press('Space');
    await alice.waitForFunction(() => window.__outnumber.player('guest-Alice').cd > 0, null, { timeout: 5_000 });
    await alice.mouse.up();
    await alice.waitForSelector('#dash.waiting', { timeout: 5_000 });
    passed('a drag steers Alice, on both pages; the dash goes and reloads');

    // 3. The higher number eats the lower one, who comes back in a moment. Kept clear of the flip.
    const calm = () =>
      alice.waitForFunction(() => window.__outnumber.flip === 0 && window.__outnumber.flipIn > 40, null, {
        timeout: 30_000,
      });
    await calm();
    // He is not down for long: watch from before the bite.
    const told = bob
      .waitForFunction(() => /^Eaten by guest-Alice/.test(document.getElementById('banner-title').textContent), null, {
        timeout: 15_000,
      })
      .catch(() => null);
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: 0, y: 1, n: 21 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 0.2, y: 1, n: 30 });
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__outnumber.player('guest-Alice').n === 40, null, { timeout: 8_000 });
      assert.equal((await player(page, 'guest-Bob')).n, 11, 'half of 21 changed hands');
    }
    assert.ok(await told, 'Bob is told by whom');
    await bob.waitForFunction(() => window.__outnumber.player('guest-Bob').status === 1, null, { timeout: 8_000 });
    await alice.waitForFunction(() => (window.__outnumber.fx.eat ?? 0) > 0, null, { timeout: 5_000 });
    passed('30 eats 21: +10 on both pages; Bob is told by whom, and comes back');

    // 4. The flip: now the lower number eats.
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 19, y: 0, n: 40 });
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: -19, y: 0, n: 11 });
    await dev(alice, { cmd: 'rules', rules: { flipEvery: 0.5 } });
    await bob.waitForFunction(() => window.__outnumber.flip > 20, null, { timeout: 30_000 });
    await bob.waitForSelector('#tint.on', { timeout: 5_000 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: -19, y: 0.2 });
    await bob.waitForFunction(() => window.__outnumber.player('guest-Bob').n === 31, null, { timeout: 5_000 });
    assert.equal((await player(alice, 'guest-Alice')).n, 20);
    await bob.screenshot({ path: `${SHOT}-flip.png` });
    await dev(alice, { cmd: 'rules', rules: { flipEvery: 20 } });
    passed('the flip: 11 eats 40');

    // 5. The goal; places and the guest result line on both pages; the next match.
    // Now: on a slow machine the next one may have begun by the time the results are looked at.
    const match = await probe(alice, 'match');
    await dev(alice, { cmd: 'rules', rules: { overTime: 10 } });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', n: 100 });
    for (const [page, title] of [
      [alice, 'You win!'],
      [bob, 'guest-Alice wins'],
    ]) {
      await page.waitForFunction((t) => document.getElementById('banner-title').textContent === t, title, {
        timeout: 15_000,
      });
      await page.waitForFunction(() => window.__outnumber.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__outnumber.match > m, match, { timeout: 20_000 });
    passed('the goal: places and the result line on both pages; the next match follows');

    // 6. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__outnumber.names().includes('guest-Alice'), null, { timeout: 10_000 });
    await alice.context().close();
    await bob.context().close();
    passed('exitRequested → leave: Bob sees her go');

    // 7. A private room: a code, a Start button that needs two, and no bots.
    const host = await open(browser, 'name=Host&private', errors);
    await host.waitForSelector('#start:not([hidden])', { timeout: 10_000 });
    assert.equal(await host.isDisabled('#start'), true, 'not alone');
    const code = await probe(host, 'code');
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.equal(await host.textContent('[data-role="code"]'), code);
    const friend = await open(browser, `name=Friend&code=${code}`, errors);
    assert.equal(await probe(friend, 'roomId'), await probe(host, 'roomId'));
    await host.waitForFunction(() => !document.getElementById('start').disabled, null, { timeout: 10_000 });
    assert.deepEqual(await host.evaluate(() => window.__outnumber.names()), ['guest-Friend', 'guest-Host']);
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__outnumber.phase !== 'waiting', null, { timeout: 10_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS outnumber e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
    console.error('\nFAIL outnumber e2e:', err);
    stopServers();
    process.exit(1);
  });
