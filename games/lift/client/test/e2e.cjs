/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Room for One More through the dev harness (fake Rally host) in a real browser.
//
//   pnpm --filter @rally/game-lift test:e2e
//
// Starts the Vite dev server (:5205, harness plugin on) unless it is already running, drives Chromium with Playwright
// and asserts: boot → ready() with the seat setup; a two-person pass-and-play match where "You" tap the big bear, who
// runs in, pause/resume freeze/continue the turn timer, Player 2 taps the ninja, and stopping at a floor lets both out,
// once; a seeded match that ends with "You win!", the places, the kilos on the leaderboard and the unlocked achievement
// (leaderboard.submit, achievement.unlock('first_win') and save.put reached the harness); then a match with a bot on
// the Broken Dial (locked until 2 stars; unlocked here through the dev probe: 10 s turns); exitRequested → save → exit("host"); and ?nohost plays standalone.
// Every page runs the dev-only ?lowfx=1 mode (≤ 15 fps, DPR 1, no MSAA or shadows): CI renders WebGL in software.
// Env: LIFT_URL, E2E_SCREENSHOT=<png path> (default <tmp>/lift.png).
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const LIFT_URL = process.env.LIFT_URL || 'http://localhost:5205/';
const SCREENSHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'lift.png');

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
const lift = (page, expr) => page.evaluate(`window.__lift.${expr}`);
const local = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

/** The passengers in the cabin, in the order they got in. */
const inside = (page) => page.evaluate(() => window.__lift.sim.inside.map((r) => r.kind));

/** Wait until seat `seat` may choose. */
const myTurn = (page, seat) =>
  page.waitForFunction(
    (k) => window.__lift.sim.current === k && window.__lift.sim.humanChoosing && window.__lift.sim.turnLeft > 0.5,
    seat,
    { timeout: 30_000 },
  );

/** Tap a waiting passenger where a player would. */
async function tap(page, kind) {
  // They run in first; the picture may lag a frame or two behind the rules.
  await page.waitForFunction((k) => window.__lift.where(k) !== null, kind, { timeout: 10_000 });
  const at = await page.evaluate((k) => window.__lift.where(k), kind);
  await page.mouse.click(at.x, at.y);
}

async function main() {
  await ensureServer('lift dev server', LIFT_URL, '@rally/game-lift');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.goto(`${LIFT_URL}?lowfx=1`);
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('rally-harness:')) localStorage.removeItem(k);
    });
    await page.reload();

    // 1. Boot through the fake host: the seat setup, You + three bots by default.
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    assert.equal(await lift(page, 'lowfx'), true, '?lowfx=1 in effect');
    await page.waitForSelector('#setup:not([hidden])');
    assert.deepEqual(await lift(page, 'seats'), ['human', 'normal', 'easy', 'normal']);
    let log = await panelLog(page);
    assert.match(log, /ready\(\) after \d+ ms/);
    assert.match(log, /← save\.get ok/);
    assert.match(log, /boards carried, blind, 6 achievement\(s\)/);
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
    assert.deepEqual(await lift(page, 'seats'), ['human', 'human']);
    assert.match(await page.textContent('#seats'), /Player 2\s*Pass & play/);
    await page.click('#start');
    await myTurn(page, 0);
    assert.equal(await page.textContent('#turn-name'), 'Your turn');
    assert.equal(await page.locator('#tags .tag:not([hidden])').count(), 5, 'five passengers with a name tag');
    assert.equal(await page.isDisabled('#stop'), true, 'nobody to let out yet');
    console.log('✓ pass-and-play for two; "Your turn" with five passengers waiting');

    // 3. Tap the big bear: they run in, the lift weighs more, and Player 2 is up.
    await tap(page, 'bear');
    assert.equal(await lift(page, 'phase'), 'board');
    await myTurn(page, 1);
    assert.deepEqual(await inside(page), ['bear']);
    assert.ok((await page.evaluate(() => window.__lift.sim.dial)) > 0.2, 'the dial went up');
    assert.equal(await page.textContent('#turn-name'), "Player 2's turn");
    console.log("✓ tapped the big bear → inside; Player 2's turn");

    // 4. Pause / resume from the harness panel freeze and continue the turn timer.
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="pause"]');
    await page.waitForSelector('#paused:not([hidden])');
    const t0 = await page.evaluate(() => window.__lift.sim.turnLeft);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.__lift.sim.turnLeft), t0, 'turn timer frozen while paused');
    await page.click('#rally-dev-harness >> button[data-action="resume"]');
    await page.waitForSelector('#paused', { state: 'hidden' });
    await page.waitForFunction((t) => window.__lift.sim.turnLeft < t - 0.1, t0, { timeout: 5_000 });
    console.log(`✓ pause freezes the turn timer (${t0.toFixed(2)} s left), resume continues`);
    await togglePanel();

    // 5. Player 2 sends the ninja; You stop at a floor and both get out. Only once per lift.
    await tap(page, 'ninja');
    await myTurn(page, 0);
    assert.deepEqual(await inside(page), ['bear', 'ninja']);
    await panel('none'); // even collapsed it lies over this button
    await page.click('#stop:not([disabled])', { timeout: 10_000 });
    await panel('');
    await myTurn(page, 1);
    assert.deepEqual(await inside(page), []);
    assert.equal(await page.evaluate(() => window.__lift.sim.players[0].canStop), false);
    console.log('✓ stop at a floor: the last two get out, once per lift');

    // 6. A seeded match: You send the lightest, Player 2 the heaviest, until the cable snaps under Player 2.
    await page.evaluate(() => {
      const k = window.__lift;
      const order = ['ninja', 'kid', 'chef', 'knight', 'bear'];
      k.start(['human', 'human'], 7);
      for (let i = 0; i < 9000 && !k.sim.finished; i++) {
        if (k.sim.humanChoosing) {
          const hand = order.filter((x) => k.sim.currentPlayer.hand.includes(x));
          k.sim.send(k.sim.current === 0 ? hand[0] : hand[hand.length - 1]);
        }
        k.skip(1 / 30);
      }
    });
    assert.equal(await page.evaluate(() => window.__lift.sim.winner), 0);
    await page.waitForSelector('#over:not([hidden])', { timeout: 10_000 });
    assert.equal(await page.textContent('#over-title'), 'You win!');
    assert.match(await page.textContent('#over-places'), /1\s*You\s*\d+ kg\s*2\s*Player 2/);
    assert.match(await page.textContent('#over-stats'), /^You squeezed in \d+ kg · new best!$/);
    await page.waitForFunction(
      () => /#\d+ global/.test(document.querySelector('#over-board')?.textContent ?? ''),
      null,
      { timeout: 10_000 },
    );
    assert.match(await page.textContent('#over-unlocked'), /Going Up/);
    console.log(`✓ the cable snaps under Player 2 → "You win!", "${await page.textContent('#over-board')}"`);

    // 7. Harness side: leaderboard.submit / achievement.unlock / save.put went through the bridge.
    const entries = await local(page, 'rally-harness:board:lift:carried');
    const mine = entries.find((e) => e.userId === 'dev-user');
    assert.ok(mine && mine.score >= 20, `board entry ${JSON.stringify(mine)}`);
    const achievements = await local(page, 'rally-harness:ach:lift:dev-user');
    assert.ok(achievements.includes('first_win'), `achievements ${JSON.stringify(achievements)}`);
    log = await panelLog(page);
    assert.match(log, /← leaderboard\.submit ok/);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rally-harness:save:lift:progress') || 'null')?.data?.played === 1,
      null,
      { timeout: 10_000 },
    );
    const saved = await local(page, 'rally-harness:save:lift:progress');
    assert.deepEqual(saved.data, {
      seats: ['human', 'human'],
      mode: 'classic',
      bests: { classic: mine.score, blind: 0 },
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

    // 8. Change players: You + a bot on the Broken Dial (unlocked by hand: the short match made no stars).
    await page.click('#change');
    await page.waitForSelector('#setup:not([hidden])');
    await page.click('[data-seat="1"]'); // pass & play → easy bot
    assert.deepEqual(await lift(page, 'seats'), ['human', 'easy']);
    assert.ok((await lift(page, 'stars')) < 2, 'no two stars yet');
    await page.click('#modes [data-mode="blind"]');
    assert.equal(await page.textContent('#modes [data-mode="blind"] small'), 'Earn 2 ★ to unlock');
    assert.equal(await lift(page, 'mode'), 'classic');
    await page.evaluate(() => window.__lift.setBests({ classic: 500 }));
    await page.click('#modes [data-mode="blind"]');
    assert.equal(await lift(page, 'mode'), 'blind');
    await page.click('#start');
    await myTurn(page, 0);
    assert.ok((await page.evaluate(() => window.__lift.sim.turnLeft)) <= 10, 'a Broken Dial turn is 10 s');
    await tap(page, 'chef');
    await page.waitForFunction(() => window.__lift.sim.current === 1, null, { timeout: 30_000 });
    // The bot answers with a passenger of its own (or stops at a floor), and it is your turn again.
    await myTurn(page, 0);
    assert.equal(await page.evaluate(() => window.__lift.sim.turns), 2);
    const playing = SCREENSHOT.replace(/\.png$/, '-playing.png');
    await panel('none');
    await page.screenshot({ path: playing });
    await panel('');
    console.log(
      `✓ You vs a bot on the Broken Dial (10 s turns): it took its turn; screenshots ${SCREENSHOT}, ${playing}`,
    );

    // 9. exitRequested → the game saves and calls exit("host").
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await page.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    assert.match(await page.textContent('#rally-dev-harness >> [data-role="exit-overlay"]'), /game exited \(host\)/);
    console.log('✓ exitRequested → exit() → overlay');

    // 10. Standalone (?nohost): boots without the bridge and starts a match.
    const standalone = await context.newPage();
    standalone.on('pageerror', (e) => errors.push(e.message));
    await standalone.goto(`${LIFT_URL}?nohost&lowfx=1`);
    assert.equal(await standalone.evaluate(() => typeof window.__rally), 'undefined');
    await standalone.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    await standalone.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));
    await standalone.click('#start');
    await standalone.waitForSelector('#controls:not([hidden])');
    console.log('✓ ?nohost → standalone match starts');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log('\nPASS lift e2e');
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
    console.error('\nFAIL lift e2e:', err);
    stopServers();
    process.exit(1);
  });
