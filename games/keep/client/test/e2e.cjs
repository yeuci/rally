/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Hold the Keep through the dev harness: two players in two Chrome contexts, one room, a real game
// server with dev rules.
//
//   pnpm --filter @rally/game-keep test:e2e
//
// Starts the Colyseus game server on :2570 with RALLY_DEV_RULES=1 and the Vite dev server (:5202) unless they are
// already running, and asserts: Alice starts alone at once and Bob joins her night; a drag walks her on both pages; coins
// from the shared purse build a tower both see; it shoots, a coin drops and is picked up; dawn, the list and the guest
// result line; the next night; exitRequested leaves at once; a private room with its code, started by one player.
// Every page runs ?lowfx=1 at a small viewport: several pages render WebGL in software at once.
// Env: KEEP_URL, COLYSEUS_URL (default http://localhost:2570), E2E_SCREENSHOT=<png path prefix>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const GAME_URL = (process.env.KEEP_URL || 'http://localhost:5202/').replace(/\/?$/, '/');
const COLYSEUS_URL = (process.env.COLYSEUS_URL || 'http://localhost:2570').replace(/\/+$/, '');
const COLYSEUS_PORT = new URL(COLYSEUS_URL).port || '80';
const SHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'keep');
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

const probe = (page, expr) => page.evaluate(`window.__keep && window.__keep.${expr}`);
const dev = (page, cmd) => page.evaluate((c) => window.__keep.dev(c), cmd);

async function waitJoined(page, who) {
  try {
    await page.waitForFunction(() => window.__keep && window.__keep.joined, null, { timeout: JOIN_TIMEOUT_MS });
  } catch (err) {
    throw new Error(`${who}: not joined within ${JOIN_TIMEOUT_MS / 1000} s (page boot, matchmaking and join)`, {
      cause: err,
    });
  }
  assert.equal(await probe(page, 'lowfx'), true, `${who}: ?lowfx=1 in effect`);
  await assertBootScreen(page, who);
}

/**
 * The host's loading screen (the harness draws the shell's) followed the game's labels (the keep, the join) and went away once the game reported progress 1, after ready() (the hold contract).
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
  assert.ok(serverVersion >= 8 && rooms.includes('keep'), `game server v${serverVersion} has no keep room`);
  await ensureServer('keep dev server', GAME_URL, '@rally/game-keep', { VITE_NO_HMR: '1' });

  // Seats of an earlier run's tabs are held for the 60 s reconnection grace; quick play would join that room.
  const deadline = Date.now() + 75_000;
  for (;;) {
    const listing = await (await fetch(`${COLYSEUS_URL}/rooms/keep`)).json();
    if (listing.rooms.length === 0) break;
    if (Date.now() > deadline) throw new Error(`public keep rooms still open: ${JSON.stringify(listing.rooms)}`);
    console.log(`· waiting for ${listing.rooms.length} leftover public room(s) to close…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  timed('· servers ready, no leftover rooms');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    // 1. Quick play: Alice's night starts at once, and Bob joins the same one.
    const alice = await open(browser, 'name=Alice', errors);
    await alice.waitForFunction(() => window.__keep.phase === 'calm', null, { timeout: 10_000 });
    await dev(alice, { cmd: 'rules', rules: { firstCalm: 600, calmTime: 600, overTime: 6 } });
    // The calm that is on already, too: Bob may take longer to load than it lasts.
    await dev(alice, { cmd: 'calm', secs: 600 });
    const bob = await open(browser, 'name=Bob', errors);
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => window.__keep.names().join() === 'guest-Alice,guest-Bob', null, {
        timeout: 10_000,
      });
    }
    assert.equal(await probe(alice, 'roomId'), await probe(bob, 'roomId'), 'one room');
    const panel = await alice.textContent('#rally-dev-harness >> [data-role="log"]');
    assert.ok(panel.includes(`matchmade keep via ${COLYSEUS_URL} (quick, as "Alice")`), panel);
    // The harness panel covers part of a small page: keep it out of the finger's way.
    const hide = await alice.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    passed('Alice started alone, Bob matchmade into her night');

    // 2. A drag walks Alice, on her page (predicted) and on Bob's.
    await dev(alice, { cmd: 'place', x: 0, y: 0 });
    await alice.mouse.move(120, 450);
    await alice.mouse.down();
    await alice.mouse.move(215, 450, { steps: 4 });
    for (const [page, who] of [
      [alice, 'Alice'],
      [bob, 'Bob'],
    ]) {
      await page
        .waitForFunction(() => window.__keep.player('guest-Alice').x > 3, null, { timeout: 8_000 })
        .catch(() => assert.fail(`${who} does not see Alice walk`));
    }
    await alice.mouse.up();
    assert.ok((await probe(alice, 'own')).x > 2.5, 'drawn where she walked');
    passed('a drag walks Alice, on both pages');

    // 3. Standing on a pad pays from the purse they share, and the tower is there for both.
    // The page lets go of the stick with its next frame: until then she would walk off the pad again.
    await alice.evaluate(async () => {
      const x = () => window.__keep.player('guest-Alice').x;
      for (let was = NaN, still = 0; still < 3; was = x()) {
        await new Promise((r) => setTimeout(r, 100));
        still = x() === was ? still + 1 : 0;
      }
    });
    const tower = await alice.evaluate(() => window.__keep.pads.find((p) => p.kind === 'archer'));
    await dev(alice, { cmd: 'set', coins: 40 });
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: tower.x, y: tower.y });
    for (const page of [alice, bob]) {
      await page.waitForFunction((id) => window.__keep.pads[id].level === 1, tower.id, { timeout: 8_000 });
    }
    await dev(alice, { cmd: 'place', name: 'guest-Alice', x: 9, y: -8 });
    await dev(alice, { cmd: 'place', name: 'guest-Bob', x: 9, y: -6 });
    await bob.waitForFunction(() => (window.__keep.fx.built ?? 0) > 0, null, { timeout: 5_000 });
    assert.ok((await probe(bob, 'coins')) < 40, 'paid from the shared purse');
    passed('coins from the shared purse built a tower, on both pages');

    // 4. The tower shoots by itself; what falls drops a coin; Bob picks it up for both of them.
    await dev(alice, { cmd: 'spawn', kind: 0, lane: 0, s: 14 });
    // (It may come and fall between two looks of a slow page: the coin tells.)
    await bob.waitForFunction(() => window.__keep.enemies === 0 && window.__keep.drops === 1, null, {
      timeout: 15_000,
    });
    await bob.waitForFunction(() => (window.__keep.fx.shot ?? 0) > 0 && window.__keep.fx.kill === 1, null, {
      timeout: 5_000,
    });
    await alice.screenshot({ path: `${SHOT}-tower.png` });
    const purse = await probe(alice, 'coins');
    for (let y = 8; y > -4 && (await probe(alice, 'drops')) > 0; y -= 2) {
      await dev(alice, { cmd: 'place', name: 'guest-Bob', x: -7, y });
      await bob.waitForTimeout(200);
    }
    await alice.waitForFunction((n) => window.__keep.drops === 0 && window.__keep.coins > n, purse, { timeout: 5_000 });
    passed('the tower shot an enemy; Bob picked up its coin for both');

    // 5. The last wave beaten is dawn: the list and the guest result line on both pages, then the next night.
    await dev(alice, { cmd: 'rules', rules: { waves: 1 } });
    // The first wave comes in half a second and is swept away as it does.
    await dev(alice, { cmd: 'calm', secs: 0.5 });
    await alice.waitForFunction(() => window.__keep.phase === 'wave', null, { timeout: 5_000 });
    await dev(alice, { cmd: 'clear' });
    // Now: on a slow machine the next one may have begun by the time the results are looked at.
    const match = await probe(alice, 'match');
    for (const page of [alice, bob]) {
      await page.waitForFunction(() => document.getElementById('banner-title').textContent === 'Dawn!', null, {
        timeout: 20_000,
      });
      await page.waitForFunction(() => window.__keep.resultLine?.kind === 'guest', null, { timeout: 5_000 });
      assert.equal(await page.locator('[data-role="places"] li').count(), 2);
    }
    await alice.screenshot({ path: `${SHOT}-over.png` });
    await alice.waitForFunction((m) => window.__keep.match > m && window.__keep.phase === 'calm', match, {
      timeout: 15_000,
    });
    assert.ok(await alice.evaluate(() => window.__keep.pads.every((p) => p.level === 0)), 'a bare field again');
    passed('dawn: both listed, the result line on both pages; the next night follows');

    // 6. exitRequested from the harness panel leaves the room at once.
    await hide.evaluate((el) => el.remove());
    await alice.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await alice.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    await bob.waitForFunction(() => !window.__keep.names().includes('guest-Alice'), null, { timeout: 10_000 });
    await alice.context().close();
    await bob.context().close();
    passed('exitRequested → leave: Bob sees her go');

    // 7. A private room: a code, a friend, and Start, which one player may press alone.
    const host = await open(browser, 'name=Host&private', errors);
    await host.waitForSelector('#start:not([hidden])', { timeout: 10_000 });
    assert.equal(await host.isDisabled('#start'), false, 'one is enough');
    const code = await probe(host, 'code');
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.equal(await host.textContent('[data-role="code"]'), code);
    const friend = await open(browser, `name=Friend&code=${code}`, errors);
    assert.equal(await probe(friend, 'roomId'), await probe(host, 'roomId'));
    assert.equal(await probe(host, 'phase'), 'waiting');
    await host.addStyleTag({ content: '#rally-dev-harness { display: none !important; }' });
    await host.click('#start');
    await friend.waitForFunction(() => window.__keep.phase === 'calm', null, { timeout: 10_000 });
    passed('private room: joined by code, started by the host');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log(`\nPASS keep e2e (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
    console.error('\nFAIL keep e2e:', err);
    stopServers();
    process.exit(1);
  });
