/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Nothing to Declare through the dev harness (fake Rally host) in a real browser.
//
//   pnpm --filter @rally/game-declare test:e2e
//
// Starts the Vite dev server (:5206, harness plugin on) unless it is already running, drives Chromium with Playwright
// and asserts: boot → ready() with the seat setup; a two-person pass-and-play match where the phone goes round, "You"
// drag a thing across the case and turn it with a tap, pause/resume freeze/continue the clock, and a tap on the monitor
// finds what Player 2 hid; a seeded match that ends with "You win!", the places, the points on the leaderboard and the
// unlocked achievement (leaderboard.submit, achievement.unlock('first_win') and save.put reached the harness); then a
// match with a bot on the Old Machine (locked until 2 stars; unlocked here through the dev probe: 20 s to pack);
// exitRequested → save → exit("host"); and ?nohost plays standalone.
// Every page runs the dev-only ?lowfx=1 mode (≤ 15 fps, DPR 1, no MSAA or shadows): CI renders WebGL in software.
// Env: DECLARE_URL, E2E_SCREENSHOT=<png path> (default <tmp>/declare.png).
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const DECLARE_URL = process.env.DECLARE_URL || 'http://localhost:5206/';
const SCREENSHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'declare.png');

const started = [];

async function isUp(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

async function ensureServer(name, url, filter) {
  if (await isUp(url)) {
    console.log(`· ${name} already running at ${url}`);
    return;
  }
  console.log(`· starting ${name} (pnpm --filter ${filter} dev)`);
  const child = spawn('pnpm', ['--filter', filter, 'dev'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  started.push({ name, child });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${name} exited early:\n${output}`);
    if (await isUp(url)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${name} did not come up at ${url} within 60 s:\n${output}`);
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

const panelLog = (page) => page.textContent('#rally-dev-harness >> [data-role="log"]');
const probe = (page, expr) => page.evaluate(`window.__declare.${expr}`);
const local = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

const phase = (page, wanted) =>
  page.waitForFunction((w) => window.__declare.phase === w && !window.__declare.busy, wanted, { timeout: 30_000 });

/** Wait until seat `seat` may look into a bag. */
const myLook = (page, seat) =>
  page.waitForFunction((k) => window.__declare.sim.humanLooking && window.__declare.sim.current === k, seat, {
    timeout: 30_000,
  });

/** Things drop and settle from picture to picture: so many of them, however long a slow machine takes to draw them. */
const pictures = (page, n) =>
  page.evaluate(
    (k) =>
      new Promise((done) => {
        const next = () => (k-- > 0 ? requestAnimationFrame(next) : done());
        next();
      }),
    n,
  );
/** CSS px of a place in the case, as it is on the screen. */
const where = (page, x, y) => page.evaluate(([a, b]) => window.__declare.where(a, b), [x, y]);
/** The thing touched last lies on top. */
const top = (page) => page.evaluate(() => ({ ...window.__declare.sim.bag.at(-1) }));
const contraband = (page) => page.evaluate(() => ({ ...window.__declare.sim.contraband() }));

async function main() {
  await ensureServer('declare dev server', DECLARE_URL, '@rally/game-declare');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.goto(`${DECLARE_URL}?lowfx=1`);
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('rally-harness:')) localStorage.removeItem(k);
    });
    await page.reload();

    // 1. Boot through the fake host: the seat setup, You + three bots by default.
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    assert.equal(await probe(page, 'lowfx'), true, '?lowfx=1 in effect');
    await page.waitForSelector('#setup:not([hidden])');
    assert.deepEqual(await probe(page, 'seats'), ['human', 'normal', 'easy', 'normal']);
    let log = await panelLog(page);
    assert.match(log, /ready\(\) after \d+ ms/);
    assert.match(log, /← save\.get ok/);
    assert.match(log, /boards points, old, 6 achievement\(s\)/);
    console.log('✓ boot: ui.loading → save.get → ready(); seat setup with You + 3 bots');

    // 2. Set up pass-and-play for two: seat 2 becomes a person (normal → hard → pass & play), the others go.
    // At phone width the expanded harness panel covers the cards and controls: collapse it while playing.
    const panel = (display) =>
      page.evaluate((d) => (document.getElementById('rally-dev-harness').style.display = d), display);
    const togglePanel = () => page.click('#rally-dev-harness >> [data-role="head"]');
    await togglePanel();
    await page.click('[data-seat="1"]');
    await page.click('[data-seat="1"]');
    await page.click('[data-remove="3"]');
    await page.click('[data-remove="2"]');
    assert.deepEqual(await probe(page, 'seats'), ['human', 'human']);
    assert.match(await page.textContent('#seats'), /Player 2\s*Pass & play/);
    await page.click('#start');
    await phase(page, 'pass');
    await page.waitForSelector('#pass:not([hidden])');
    await page.waitForFunction((n) => document.querySelector('#pass-name').textContent === n, 'Player 1');
    assert.match(await page.textContent('#pass-text'), /^Take the phone and hide the .+ in your suitcase\./);
    const deals = await page.evaluate(() => window.__declare.sim.bags.map((bag) => bag.map((p) => p.name).sort()));
    assert.deepEqual(deals[0], deals[1], 'both get the same things');
    await panel('none');
    await page.click('#pass-ready');
    await phase(page, 'pack');
    await page.waitForFunction(() => window.__declare.view === 'table');
    await page.waitForSelector('#panel:not([hidden])');
    assert.match(await page.textContent('#panel-title'), /^Hide the /);
    console.log(`✓ pass-and-play for two; Player 1 takes the phone: "${await page.textContent('#panel-title')}"`);

    // 3. Drag a thing across the case; a tap turns it.
    await pictures(page, 50); // the things drop in
    // Every match is dealt anew, and things may lie on top of each other: one whose middle is free.
    const c = await page.evaluate(() => {
      const k = window.__declare;
      const free = k.sim.bag.find((p) => {
        const at = k.where(p.x, p.y);
        return k.under(at.x, at.y) === p.id;
      });
      return free ? { ...free } : null;
    });
    assert.ok(c, 'something lies on top');
    const from = await where(page, c.x, c.y);
    const to = await where(page, c.x > 0 ? -0.8 : 0.8, 0);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 3 });
    await page.mouse.up();
    const moved = await top(page);
    assert.equal(moved.id, c.id, 'picked up what the finger was on');
    assert.ok(Math.abs(moved.x - c.x) > 0.5, `moved from ${c.x.toFixed(2)} to ${moved.x.toFixed(2)}`);
    await pictures(page, 40); // it settles
    // On a pile it lies higher, and so further up the screen than its place in the case says: aim at where it is.
    const on = await page.evaluate(({ id, x, y }) => {
      const k = window.__declare;
      const at = k.where(x, y);
      for (let d = 0; d <= 40; d += 4)
        for (const [dx, dy] of [
          [0, -d],
          [0, d],
          [-d, 0],
          [d, 0],
        ])
          if (k.under(at.x + dx, at.y + dy) === id) return { x: at.x + dx, y: at.y + dy };
      return null;
    }, moved);
    assert.ok(on, 'the moved thing can be tapped');
    await page.mouse.click(on.x, on.y);
    const turned = await top(page);
    assert.equal(turned.id, c.id, 'tapped the thing that was moved');
    assert.ok(Math.abs(Math.abs(turned.angle - moved.angle) - Math.PI / 4) < 0.01, 'a tap turns it by 45°');
    console.log('✓ drag moves a thing, a tap turns it');

    // 4. Pause / resume from the harness panel freeze and continue the clock.
    await panel('');
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="pause"]');
    await page.waitForSelector('#paused:not([hidden])');
    const t0 = await page.evaluate(() => window.__declare.sim.timeLeft);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.__declare.sim.timeLeft), t0, 'clock frozen while paused');
    await page.click('#rally-dev-harness >> button[data-action="resume"]');
    await page.waitForSelector('#paused', { state: 'hidden' });
    await page.waitForFunction((t) => window.__declare.sim.timeLeft < t - 0.1, t0, { timeout: 5_000 });
    console.log(`✓ pause freezes the clock (${t0.toFixed(2)} s left), resume continues`);
    await togglePanel();
    await panel('none');

    // 5. Both zip up; in the hall You find what Player 2 hid. (Bags go in any order: Player 2's look comes to nothing.)
    await page.click('#zip');
    await phase(page, 'pass');
    await page.waitForSelector('#pass:not([hidden])');
    await page.waitForFunction((n) => document.querySelector('#pass-name').textContent === n, 'Player 2');
    await page.click('#pass-ready');
    await phase(page, 'pack');
    await page.click('#zip');
    await page.waitForFunction(() => window.__declare.sim.humanLooking, null, { timeout: 30_000 });
    if ((await page.evaluate(() => window.__declare.sim.current)) === 1) {
      await page.evaluate(() => window.__declare.sim.tap(2.2, 1.5));
    }
    await myLook(page, 0);
    await page.waitForTimeout(500);
    assert.match(await page.textContent('#panel-title'), /^Find the /);
    const hidden = await contraband(page);
    const pin = await where(page, hidden.x, hidden.y);
    await page.mouse.click(pin.x, pin.y);
    await phase(page, 'reveal');
    await page.waitForSelector('.pin.hit b');
    assert.equal(await page.evaluate(() => window.__declare.sim.players[0].finds), 1);
    console.log('✓ a tap on the monitor finds what Player 2 hid');

    // 6. A seeded match: You find everything, Player 2 nothing.
    await page.evaluate(() => {
      const k = window.__declare;
      k.start(['human', 'human'], 7);
      for (let i = 0; i < 9000 && !k.sim.finished; i++) {
        if (k.sim.phase === 'pass') k.sim.ready();
        if (k.sim.humanPacking) k.sim.zip();
        if (k.sim.humanLooking) {
          const c = k.sim.contraband();
          if (k.sim.current === 0) k.sim.tap(c.x, c.y);
          else k.sim.tap(2.2, 1.5);
        }
        k.skip(1 / 30);
      }
    });
    assert.equal(await page.evaluate(() => window.__declare.sim.winner), 0);
    await page.waitForSelector('#over:not([hidden])', { timeout: 10_000 });
    assert.equal(await page.textContent('#over-title'), 'You win!');
    assert.match(await page.textContent('#over-places'), /1\s*You\s*\d+ points?\s*2\s*Player 2/);
    assert.match(await page.textContent('#over-stats'), /^\d+ found, \d+ fooled · new best!$/);
    await page.waitForFunction(
      () => /#\d+ global/.test(document.querySelector('#over-board')?.textContent ?? ''),
      null,
      { timeout: 10_000 },
    );
    assert.match(await page.textContent('#over-unlocked'), /Bon Voyage/);
    console.log(`✓ every bag found → "You win!", "${await page.textContent('#over-board')}"`);

    // 7. Harness side: leaderboard.submit / achievement.unlock / save.put went through the bridge.
    const entries = await local(page, 'rally-harness:board:declare:points');
    const mine = entries.find((e) => e.userId === 'dev-user');
    assert.ok(mine && mine.score >= 2, `board entry ${JSON.stringify(mine)}`);
    const achievements = await local(page, 'rally-harness:ach:declare:dev-user');
    assert.ok(achievements.includes('first_win'), `achievements ${JSON.stringify(achievements)}`);
    log = await panelLog(page);
    assert.match(log, /← leaderboard\.submit ok/);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rally-harness:save:declare:progress') || 'null')?.data?.played === 1,
      null,
      { timeout: 10_000 },
    );
    const saved = await local(page, 'rally-harness:save:declare:progress');
    assert.deepEqual(saved.data, {
      seats: ['human', 'human'],
      mode: 'classic',
      bests: { classic: mine.score, old: 0 },
      played: 1,
      wins: 1,
      version: 1,
    });
    console.log(
      `✓ harness: board ${mine.username}=${mine.score}, achievements [${achievements.join(', ')}], save ${JSON.stringify(saved.data)}`,
    );
    await panel('none');
    await page.screenshot({ path: SCREENSHOT });
    await panel('');

    // 8. Change players: You + a bot on the Old Machine (the bests are set by hand).
    await page.click('#change');
    await page.waitForSelector('#setup:not([hidden])');
    await page.click('[data-seat="1"]'); // pass & play → easy bot
    assert.deepEqual(await probe(page, 'seats'), ['human', 'easy']);
    await page.evaluate(() => window.__declare.setBests({ classic: 0 }));
    await page.click('#modes [data-mode="old"]');
    assert.equal(await page.textContent('#modes [data-mode="old"] small'), 'Earn 2 ★ to unlock');
    assert.equal(await probe(page, 'mode'), 'classic');
    await page.evaluate(() => window.__declare.setBests({ classic: 7 }));
    await page.click('#modes [data-mode="old"]');
    assert.equal(await probe(page, 'mode'), 'old');
    await panel('none');
    await page.click('#start');
    // Alone against bots nobody passes the phone.
    await phase(page, 'pack');
    assert.ok((await page.evaluate(() => window.__declare.sim.timeLeft)) <= 20, 'the Old Machine gives 20 s to pack');
    await page.waitForTimeout(900);
    const packing = SCREENSHOT.replace(/\.png$/, '-packing.png');
    await page.screenshot({ path: packing });
    await page.click('#zip');
    await myLook(page, 0);
    await page.waitForTimeout(500);
    const playing = SCREENSHOT.replace(/\.png$/, '-playing.png');
    await page.screenshot({ path: playing });
    await panel('');
    console.log(`✓ You vs a bot on the Old Machine; screenshots ${SCREENSHOT}, ${packing}, ${playing}`);

    // 9. exitRequested → the game saves and calls exit("host").
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await page.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    assert.match(await page.textContent('#rally-dev-harness >> [data-role="exit-overlay"]'), /game exited \(host\)/);
    console.log('✓ exitRequested → exit() → overlay');

    // 10. Standalone (?nohost): boots without the bridge and starts a match.
    const standalone = await context.newPage();
    standalone.on('pageerror', (e) => errors.push(e.message));
    await standalone.goto(`${DECLARE_URL}?nohost&lowfx=1`);
    assert.equal(await standalone.evaluate(() => typeof window.__rally), 'undefined');
    await standalone.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    await standalone.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));
    await standalone.click('#start');
    await standalone.waitForSelector('#controls:not([hidden])');
    console.log('✓ ?nohost → standalone match starts');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log('\nPASS declare e2e');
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
    console.error('\nFAIL declare e2e:', err);
    stopServers();
    process.exit(1);
  });
