/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Thin Ice through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-ice test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5209) unless they are
// already running, and asserts: quick play fills up with bots and Alice and Bob land in one room; a finger that is
// dragged walks at once on her page, and both pages have her in the same place; a cut from shore to shore breaks off
// the piece she is on, both pages lose the same ice, she goes under and he gets the fish; the places and the guest
// result line; the next match; exitRequested leaves at once; a private room.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: ICE_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.ICE_URL || 'http://localhost:5209/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'ice');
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

const probe = (page, expr) => page.evaluate(`window.__ice && window.__ice.${expr}`);
const player = (page, name) => page.evaluate((n) => window.__ice.player(n), name);
const dev = (page, cmd) => page.evaluate((c) => window.__ice.dev(c), cmd);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__ice && window.__ice.joined, null, { timeout: JOIN_TIMEOUT_MS });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the sea, the join) and went
 * away once the game reported progress 1, after ready() (the hold contract).
 */
async function assertBootScreen(page, who) {
  await page.waitForSelector('#rally-dev-harness >> [data-role="loading-overlay"]', {
    state: 'detached',
    timeout: 20_000,
  });
  await page.waitForSelector('#loading', { state: 'hidden', timeout: 5_000 });
  const log = await page.textContent('#rally-dev-harness >> [data-role="log"]');
  assert.match(log, /the loading screen stays up until progress 1/, `${who}: held after ready()`);
  assert.match(log, /loading: Freezing the sea/, `${who}: labelled model stage`);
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
  assert.ok(serverVersion >= 12 && rooms.includes('ice'), `game server v${serverVersion} has no ice room`);
  await ensureServer('ice dev server', GAME_URL, '@rally/game-ice', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/ice`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public ice rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play fills Alice's room with bots; they go, Bob joins, and the two of them get a match.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__ice.names().length === 4, null, { timeout: 10_000 });
    // One fish, ice we know, and time enough for a slow machine.
    const rules = { fish: 1, seed: 5, readyTime: 1, playTime: 300, scoreTime: 2, overTime: 0.5 };
    await dev(alice, { cmd: 'rules', rules });
    await dev(alice, { cmd: 'bots', n: 0 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__ice.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade ice via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await bob.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    // End the round the bots were in: the next match is the short one.
    const first = await probe(alice, 'match');
    // Once in each phase of that match, and not in its last one. It names the match: on a slow machine the last one
    // arrives when the next round has begun, and must not end that.
    const hurry = setInterval(() => {
      const push = (m) => {
        const k = window.__ice;
        const at = `${k.round} ${k.phase}`;
        if (k.match !== m || k.phase === 'over' || at === window.__hurried) return;
        window.__hurried = at;
        k.dev({ cmd: 'timer', secs: 0.05, match: m });
      };
      void alice.evaluate(push, first).catch(() => {});
    }, 100);
    try {
      for (const page of [alice, bob]) {
        await page.waitForFunction((m) => window.__ice.match > m && window.__ice.phase === 'play', first, {
          timeout: 60_000,
        });
      }
    } finally {
      clearInterval(hurry);
    }
    await dev(alice, { cmd: 'timer', secs: 300 });
    await dev(alice, { cmd: 'rules', rules: { overTime: 6 } });
    passed('Alice and Bob matchmade into one room (the bots made way); ice of their own');

    // 2. Alice drags: she walks at once on her own page, and in the end both pages have her in the same place.
    const match = await probe(alice, 'match');
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: -1, z: 1 });
    await alice.waitForFunction(() => window.__ice.canPlay && Math.abs(window.__ice.walker.z - 1) < 0.01, null, {
      timeout: 20_000,
    });
    await alice.mouse.move(160, 420);
    await alice.mouse.down();
    assert.equal(await probe(alice, 'stick'), null, 'a finger that rests goes nowhere');
    await alice.mouse.move(200, 420, { steps: 2 });
    assert.equal(await probe(alice, 'stick'), 0, 'to the right');
    // It happens in the next frame of the rules, which the next picture shows.
    const soon = () =>
      alice.evaluate(
        () =>
          new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(window.__ice.walker.go)))),
      );
    assert.equal(await soon(), true, 'off within two frames, whatever the server says');
    await bob.waitForFunction(() => window.__ice.player('guest-Alice').x > 0, null, { timeout: 10_000 });
    await alice.screenshot({ path: `${SHOT}-saw.png` });
    await alice.mouse.up();
    assert.equal(await soon(), false);
    for (const page of [alice, bob])
      await page.waitForFunction(
        () => {
          const p = window.__ice.player('guest-Alice');
          return !p.go && p.seq >= 2;
        },
        null,
        { timeout: 10_000 },
      );
    // It is slippery: she glides on a little.
    await alice.waitForTimeout(1500);
    const [here, there] = [await player(alice, 'guest-Alice'), await player(bob, 'guest-Alice')];
    assert.deepEqual([here.x, here.z], [there.x, there.z], 'the same place on both');
    const own = await probe(alice, 'walker');
    assert.deepEqual([own.x, own.z], [here.x, here.z], 'and where her page had her all along');
    passed('a drag walks at once on her page; the same place on both');

    // 3. Bob saws her off.
    const before = await probe(alice, 'ice');
    await dev(bob, { cmd: 'place', name: 'guest-Bob', x: 0, z: 0 });
    await dev(bob, { cmd: 'place', name: 'guest-Alice', x: 0, z: 6 });
    await dev(bob, { cmd: 'saw', name: 'guest-Bob', from: [-7, 4], to: [7, 4] });
    for (const [page, title] of [
      [alice, 'guest-Bob stays dry'],
      [bob, 'Your fish!'],
    ]) {
      await page.waitForFunction((x) => document.getElementById('banner-title').textContent === x, title, {
        timeout: 10_000,
      });
    }
    const [iceA, iceB] = [await probe(alice, 'ice'), await probe(bob, 'ice')];
    assert.ok(iceA.floes > before.floes && iceA.mass < before.mass, 'a piece is gone');
    if (iceA.bites === iceB.bites) assert.deepEqual(iceA, iceB, 'the same on both');
    await bob.screenshot({ path: `${SHOT}-fish.png` });
    const wet = await player(bob, 'guest-Alice');
    assert.deepEqual([wet.mode, wet.dips, (await player(alice, 'guest-Bob')).dunks], [2, 1, 1]);
    assert.ok((await probe(alice, 'fx')).splash >= 1);
    passed('a cut from shore to shore: she goes under, and he gets the fish');

    // 4. The places and the guest result line; then the next match.
    for (const [page, title] of [
      [alice, 'guest-Bob wins'],
      [bob, 'You win!'],
    ]) {
      await page.waitForFunction((t) => document.getElementById('banner-title').textContent === t, title, {
        timeout: 10_000,
      });
      await page.waitForFunction(() => window.__ice.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__ice.match > m && window.__ice.phase === 'play', match, {
      timeout: 15_000,
    });
    assert.equal((await player(alice, 'guest-Bob')).fish, 0, 'a clean slate');
    passed('places and the result line on both pages; the next match follows');

    // 5. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__ice.names().includes('guest-Alice'), null, { timeout: 10_000 });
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
    assert.deepEqual(await host.evaluate(() => window.__ice.names()), ['guest-Friend', 'guest-Host']);
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__ice.phase === 'play', null, { timeout: 15_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS ice e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
    console.error('\nFAIL ice e2e:', err);
    stopServers();
    process.exit(1);
  });
