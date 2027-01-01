/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Loose Thread through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-scarf test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5210) unless they are
// already running, and asserts: quick play fills up with bots and Alice and Bob land in one room; a finger that is
// dragged runs at once on her page, the Dash button sprints, and both pages have her in the same place; he catches the
// end of her scarf and it unravels into his, until the thread snaps; the places and the guest result line; the next
// match; exitRequested leaves at once; a private room.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: SCARF_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.SCARF_URL || 'http://localhost:5210/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'scarf');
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

const probe = (page, expr) => page.evaluate(`window.__scarf && window.__scarf.${expr}`);
const player = (page, name) => page.evaluate((n) => window.__scarf.player(n), name);
const dev = (page, cmd) => page.evaluate((c) => window.__scarf.dev(c), cmd);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__scarf && window.__scarf.joined, null, { timeout: JOIN_TIMEOUT_MS });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the lanterns, the join) and went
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
  assert.match(log, /loading: Lighting the lanterns/, `${who}: labelled model stage`);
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
  assert.ok(serverVersion >= 13 && rooms.includes('scarf'), `game server v${serverVersion} has no scarf room`);
  await ensureServer('scarf dev server', GAME_URL, '@rally/game-scarf', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/scarf`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public scarf rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play fills Alice's room with bots; they go, Bob joins, and the two of them get a match.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__scarf.names().length === 5, null, { timeout: 10_000 });
    // Wool we know, and time enough for a slow machine.
    const rules = { seed: 5, readyTime: 1, playTime: 300, overTime: 0.5 };
    await dev(alice, { cmd: 'rules', rules });
    await dev(alice, { cmd: 'bots', n: 0 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__scarf.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade scarf via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await bob.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    // End the match the bots were in: the next one has their rules.
    const first = await probe(alice, 'match');
    // Once in each phase of that match. It names the match: on a slow machine the last one arrives when the next has
    // begun, and must not end that.
    const hurry = setInterval(() => {
      const push = (m) => {
        const k = window.__scarf;
        const at = k.phase;
        if (k.match !== m || k.phase === 'over' || at === window.__hurried) return;
        window.__hurried = at;
        k.dev({ cmd: 'timer', secs: 0.05, match: m });
      };
      void alice.evaluate(push, first).catch(() => {});
    }, 100);
    try {
      for (const page of [alice, bob]) {
        await page.waitForFunction((m) => window.__scarf.match > m && window.__scarf.phase === 'play', first, {
          timeout: 60_000,
        });
      }
    } finally {
      clearInterval(hurry);
    }
    await dev(alice, { cmd: 'timer', secs: 300 });
    await dev(alice, { cmd: 'rules', rules: { overTime: 6 } });
    passed('Alice and Bob matchmade into one room (the bots made way); a match of their own');

    // 2. Alice drags: she runs at once on her own page, and in the end both pages have her in the same place.
    const match = await probe(alice, 'match');
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: 6, z: 11 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: -6.5, z: 8 });
    await alice.waitForFunction(() => window.__scarf.canPlay && Math.abs(window.__scarf.runner.z - 8) < 0.01, null, {
      timeout: 20_000,
    });
    await alice.mouse.move(120, 420);
    await alice.mouse.down();
    assert.equal(await probe(alice, 'stick'), null, 'a finger that rests goes nowhere');
    await alice.mouse.move(160, 420, { steps: 2 });
    assert.equal(await probe(alice, 'stick'), 0, 'to the right');
    // It happens in the next frame of the rules, which the next picture shows.
    const soon = (what) =>
      alice.evaluate(
        (key) =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done(window.__scarf.runner[key]))),
          ),
        what,
      );
    assert.equal(await soon('go'), true, 'off within two frames, whatever the server says');
    // The other thumb, while the first still steers.
    // Pressed and looked at in one go: it is over before a slow machine gets round to a second question. We ask
    // for the wait for the next, which lasts four seconds.
    const wind = await alice.evaluate(
      () =>
        new Promise((done) => {
          document.getElementById('dash').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7 }));
          requestAnimationFrame(() => requestAnimationFrame(() => done(window.__scarf.wind)));
        }),
    );
    assert.ok(wind < 1, 'a sprint just as fast');
    assert.equal(await alice.evaluate(() => document.getElementById('dash').classList.contains('wait')), true);
    await bob.waitForFunction(
      () => {
        const p = window.__scarf.player('guest-Alice');
        return p.x > -5 && p.dashAt > 0;
      },
      null,
      { timeout: 10_000 },
    );
    await alice.screenshot({ path: `${SHOT}-run.png` });
    await alice.mouse.up();
    assert.equal(await soon('go'), false);
    for (const page of [alice, bob])
      await page.waitForFunction(
        () => {
          const p = window.__scarf.player('guest-Alice');
          return !p.go && p.seq >= 3;
        },
        null,
        { timeout: 10_000 },
      );
    await alice.waitForTimeout(1200);
    const [here, there] = [await player(alice, 'guest-Alice'), await player(bob, 'guest-Alice')];
    assert.deepEqual([here.x, here.z], [there.x, there.z], 'the same place on both');
    const own = await probe(alice, 'runner');
    assert.deepEqual([own.x, own.z], [here.x, here.z], 'and where her page had her all along');
    passed('a drag runs and Dash sprints at once on her page; the same place on both');

    // 3. Bob gets hold of the end of her scarf.
    await dev(bob, { cmd: 'length', name: 'guest-Alice', metres: 12 });
    await dev(bob, { cmd: 'place', name: 'guest-Alice', x: -7, z: 8 });
    await alice.waitForFunction(() => window.__scarf.runner.length > 11.5, null, { timeout: 10_000 });
    // It lies straight behind her, down to z = −4.
    await dev(bob, { cmd: 'place', name: 'guest-Bob', x: -7, z: -4.3 });
    for (const [page, title] of [
      [alice, 'Your scarf!'],
      [bob, 'Got it!'],
    ])
      await page.waitForFunction((x) => document.getElementById('banner-title').textContent === x, title, {
        timeout: 10_000,
      });
    await bob.screenshot({ path: `${SHOT}-got-it.png` });
    // He stands there, and it runs away from him: the thread gets too long and snaps.
    for (const page of [alice, bob])
      await page.waitForFunction(() => window.__scarf.fx.snap >= 1, null, { timeout: 10_000 });
    const [hers, his] = [(await player(bob, 'guest-Alice')).length, (await player(alice, 'guest-Bob')).length];
    assert.ok(hers < 11 && his > 6 && (await player(bob, 'guest-Alice')).thief === '', `${hers} m and ${his} m`);
    await dev(bob, { cmd: 'length', name: 'guest-Bob', metres: 14.5 });
    await bob.waitForFunction(() => window.__scarf.player('guest-Bob').length > 14, null, { timeout: 10_000 });
    passed(`he unravels her scarf into his, until the thread snaps (${hers.toFixed(1)} m and ${his.toFixed(1)} m)`);

    // 4. Time is up: the places and the guest result line; then the next match.
    await dev(bob, { cmd: 'timer', secs: 0.05 });
    for (const [page, title] of [
      [alice, 'guest-Bob wins'],
      [bob, 'You win!'],
    ]) {
      await page.waitForFunction((t) => document.getElementById('banner-title').textContent === t, title, {
        timeout: 10_000,
      });
      await page.waitForFunction(() => window.__scarf.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
      assert.match(await page.textContent('[data-role="places"] li'), /14\.5 m/);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__scarf.match > m && window.__scarf.phase === 'play', match, {
      timeout: 15_000,
    });
    assert.ok((await player(alice, 'guest-Bob')).length < 8, 'as short as everybody again');
    passed('places and the result line on both pages; the next match follows');

    // 5. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__scarf.names().includes('guest-Alice'), null, { timeout: 10_000 });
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
    assert.deepEqual(await host.evaluate(() => window.__scarf.names()), ['guest-Friend', 'guest-Host']);
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__scarf.phase === 'play', null, { timeout: 15_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS scarf e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
    console.error('\nFAIL scarf e2e:', err);
    stopServers();
    process.exit(1);
  });
