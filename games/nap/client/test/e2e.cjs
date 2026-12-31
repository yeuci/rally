/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Do Not Disturb through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-nap test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5203) unless they are
// already running, and asserts: quick play fills up with bots and Alice and Bob land in one room; a finger draws a line,
// Bob sees that she drew but not what; both done, the swarm comes; her cub sleeps on and his wakes, in the same step on
// both pages; the places and the guest result line; the next match; exitRequested leaves at once; a private room.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: NAP_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.NAP_URL || 'http://localhost:5203/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'nap');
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

const probe = (page, expr) => page.evaluate(`window.__nap && window.__nap.${expr}`);
const player = (page, name) => page.evaluate((n) => window.__nap.player(n), name);
const dev = (page, cmd) => page.evaluate((c) => window.__nap.dev(c), cmd);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__nap && window.__nap.joined, null, { timeout: JOIN_TIMEOUT_MS });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the paper, the join) and went away once the game reported progress 1, after ready() (the hold contract).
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
  assert.ok(serverVersion >= 9 && rooms.includes('nap'), `game server v${serverVersion} has no nap room`);
  await ensureServer('nap dev server', GAME_URL, '@rally/game-nap', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/nap`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public nap rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play fills Alice's room with bots; they go, Bob joins, and the two of them get a match.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__nap.names().length === 4, null, { timeout: 10_000 });
    // The Meadow, one round of it, and time enough for a slow machine.
    const rules = { rounds: 1, stage: 0, drawTime: 120, scoreTime: 2, overTime: 0.5, swarmTime: 5 };
    await dev(alice, { cmd: 'rules', rules });
    await dev(alice, { cmd: 'bots', n: 0 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__nap.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade nap via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await bob.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    // End the round the bots were in: the next match is the short one.
    const first = await probe(alice, 'match');
    // Once in each phase of that match, and not in its last one. It names the match: on a slow machine the last one
    // arrives when the next round has begun, and must not end that.
    const hurry = setInterval(() => {
      const push = (m) => {
        const k = window.__nap;
        const at = `${k.round} ${k.phase}`;
        if (k.match !== m || k.phase === 'over' || at === window.__hurried) return;
        window.__hurried = at;
        k.dev({ cmd: 'timer', secs: 0.05, match: m });
      };
      void alice.evaluate(push, first).catch(() => {});
    }, 100);
    try {
      for (const page of [alice, bob]) {
        await page.waitForFunction((m) => window.__nap.match > m && window.__nap.phase === 'draw', first, {
          timeout: 60_000,
        });
      }
    } finally {
      clearInterval(hurry);
    }
    await dev(alice, { cmd: 'timer', secs: 120 });
    await dev(alice, { cmd: 'rules', rules: { overTime: 6 } });
    passed('Alice and Bob matchmade into one room (the bots made way); a round of their own');

    // 2. Alice draws an arch over the cub. Bob learns that she drew, not what.
    const match = await probe(alice, 'match');
    // The paper has to be in its place from the first frame of the round. (Its state is known a moment before that.)
    const { path, corner } = await alice.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
      const { hint } = window.__nap.stage;
      return { path: hint.map(([x, y]) => window.__nap.at(x, y)), corner: window.__nap.at(-4, 0) };
    });
    await alice.mouse.move(path[0].x, path[0].y);
    await alice.mouse.down();
    for (const p of path.slice(1)) await alice.mouse.move(p.x, p.y, { steps: 3 });
    await alice.mouse.up();
    assert.ok((await alice.evaluate(() => window.__nap.line.length)) > 20, 'a line on the paper');
    assert.deepEqual(await probe(alice, 'at(-4, 0)'), corner, 'the paper stayed where it was');
    const left = await probe(alice, 'ink');
    assert.ok(left > 0.4 && left < 0.55, `ink left: ${left}`);
    await bob.waitForFunction(() => window.__nap.player('guest-Alice').drawn, null, { timeout: 5_000 });
    assert.equal((await player(bob, 'guest-Alice')).line, '', 'a secret until the swarm');
    await alice.screenshot({ path: `${SHOT}-draw.png` });
    // Bob draws a stroke in the sky: no help at all.
    const sky = await bob.evaluate(() => [window.__nap.at(3, 8), window.__nap.at(4, 8.6)]);
    await bob.mouse.move(sky[0].x, sky[0].y);
    await bob.mouse.down();
    await bob.mouse.move(sky[1].x, sky[1].y, { steps: 5 });
    await bob.mouse.up();
    await bob.waitForFunction(() => window.__nap.player('guest-Bob').drawn, null, { timeout: 5_000 });
    passed('a finger draws a line; the other page only learns that it is there');

    // 3. Both done: the swarm. Every page plays both boards itself and gets what the server got.
    await alice.click('#done');
    await alice.waitForFunction(() => window.__nap.player('guest-Alice').ready, null, { timeout: 5_000 });
    assert.equal(await probe(alice, 'phase'), 'draw', 'waiting for Bob');
    await bob.click('#done');
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__nap.phase === 'swarm', null, { timeout: 5_000 });
    }
    await bob.waitForFunction(() => window.__nap.woke('guest-Bob') > 0, null, { timeout: 10_000 });
    await alice.screenshot({ path: `${SHOT}-swarm.png` });
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__nap.phase === 'over', null, { timeout: 15_000 });
      const got = await page.evaluate(() =>
        ['guest-Alice', 'guest-Bob'].map((n) => [window.__nap.woke(n), window.__nap.player(n).woke]),
      );
      assert.deepEqual(got[0], [-1, -1], 'Alice slept through it');
      assert.ok(got[1][0] > 0 && got[1][0] === got[1][1], `Bob woke in the same step: ${got[1]}`);
    }
    passed("Alice's cub slept, Bob's woke up, in the same step on both pages and the server");

    // 4. The places and the guest result line; then the next match.
    for (const [page, title] of [
      [alice, 'You win!'],
      [bob, 'guest-Alice wins'],
    ]) {
      await page.waitForFunction((t) => document.getElementById('banner-title').textContent === t, title, {
        timeout: 5_000,
      });
      await page.waitForFunction(() => window.__nap.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__nap.match > m && window.__nap.phase === 'draw', match, {
      timeout: 15_000,
    });
    assert.equal(await alice.evaluate(() => window.__nap.line.length), 0, 'a clean sheet');
    passed('places and the result line on both pages; the next match follows');

    // 5. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__nap.names().includes('guest-Alice'), null, { timeout: 10_000 });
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
    assert.deepEqual(await host.evaluate(() => window.__nap.names()), ['guest-Friend', 'guest-Host']);
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__nap.phase === 'draw', null, { timeout: 10_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS nap e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
    console.error('\nFAIL nap e2e:', err);
    stopServers();
    process.exit(1);
  });
