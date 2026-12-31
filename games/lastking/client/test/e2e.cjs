/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Last King through the dev harness (fake Rally host) in a real browser.
//
//   pnpm --filter @rally/game-lastking test:e2e
//
// Starts the Vite dev server (:5199, harness plugin on) unless it is already running, drives Chromium with Playwright
// and asserts: boot → ready() with the seats; pass and play for two, where a tap chooses a chamber and the button (or a
// second tap) pulls its pin; pause / resume freeze and continue the turn timer; a match played out to a winner, whose
// gold reaches the leaderboard and the save; a hard bot that takes its own turn; exitRequested → save → exit("host");
// and ?nohost plays standalone. Every page runs the dev-only ?lowfx=1 mode: CI renders WebGL in software.
// Env: LASTKING_URL, E2E_SCREENSHOT=<png path> (default <tmp>/lastking.png).
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const LASTKING_URL = process.env.LASTKING_URL || 'http://localhost:5199/';
const SCREENSHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'lastking.png');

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
const king = (page, expr) => page.evaluate(`window.__lastking.${expr}`);
const local = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);
const pulled = (page) => page.evaluate(() => window.__lastking.sim.pins.filter((p) => p.pulled).length);

async function main() {
  await ensureServer('Last King dev server', LASTKING_URL, '@rally/game-lastking');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`${LASTKING_URL}?lowfx=1`);

    // 1. Boot through the fake host: the seats, You + three bots by default.
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    assert.equal(await king(page, 'lowfx'), true, '?lowfx=1 in effect');
    await page.waitForSelector('#setup:not([hidden])');
    assert.deepEqual(await king(page, 'seats'), ['human', 'normal', 'normal', 'easy']);
    let log = await panelLog(page);
    assert.match(log, /ready\(\) after \d+ ms/);
    assert.match(log, /← save\.get ok/);
    assert.match(log, /← menu\.define ok/);
    console.log('✓ boot: ui.loading → save.get → ready() → menu.define; the seats with You + 3 bots');

    // 2. Pass and play for two. At phone width the harness panel covers the cards: collapse it while playing.
    const togglePanel = () => page.click('#rally-dev-harness >> [data-role="head"]');
    await togglePanel();
    await page.click('[data-seat="1"]'); // normal → hard
    await page.click('[data-seat="1"]'); // hard → pass & play
    await page.click('[data-remove="3"]');
    await page.click('[data-remove="2"]');
    assert.deepEqual(await king(page, 'seats'), ['human', 'human']);
    await page.click('#start');
    await page.waitForSelector('#controls:not([hidden])');
    assert.match(await page.textContent('#turn-name'), /Your turn|Player 2's turn/);
    assert.equal(await page.isDisabled('#pull'), true, 'nothing chosen yet');
    console.log('✓ pass and play for two; the first king is up');

    // 3. A tap chooses a chamber, the button pulls its pin, the contents pour and the other king is up.
    const first = await king(page, 'sim.current');
    const target = await page.evaluate(() => window.__lastking.sim.pins.find((p) => p.content === 'gold').id);
    const at = await king(page, `where(${target})`);
    await page.mouse.click(at.x, at.y);
    assert.equal(await king(page, 'chosen'), target);
    assert.equal(await page.isDisabled('#pull'), false);
    await page.click('#pull');
    assert.equal(await pulled(page), 1);
    await page.waitForFunction((k) => window.__lastking.phase === 'aim' && window.__lastking.sim.current !== k, first, {
      timeout: 30_000,
    });
    // Tapping the chosen chamber again pulls too.
    const next = await page.evaluate(() => window.__lastking.sim.pins.find((p) => !p.pulled).id);
    const at2 = await king(page, `where(${next})`);
    await page.mouse.click(at2.x, at2.y);
    await page.mouse.click(at2.x, at2.y);
    assert.equal(await pulled(page), 2);
    await page.waitForFunction(() => window.__lastking.phase === 'aim', null, { timeout: 30_000 });
    console.log('✓ tap → choose → pull (button and second tap); it pours and the turn passes');

    // 4. Pause / resume from the harness panel freeze and continue the turn timer.
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="pause"]');
    await page.waitForSelector('#paused:not([hidden])');
    const t0 = await king(page, 'sim.turnLeft');
    await page.waitForTimeout(500);
    assert.equal(await king(page, 'sim.turnLeft'), t0, 'turn timer frozen while paused');
    await page.click('#rally-dev-harness >> button[data-action="resume"]');
    await page.waitForSelector('#paused', { state: 'hidden' });
    await page.waitForFunction((t) => window.__lastking.sim.turnLeft < t - 0.1, t0, { timeout: 5_000 });
    await togglePanel();
    console.log(`✓ pause freezes the turn timer (${t0.toFixed(2)} s left), resume continues`);

    await page.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));

    // 5. Play it out (the timer pulls for both): one winner, everyone placed, the results reach the host.
    await king(page, 'skip(900)');
    await page.waitForSelector('#over:not([hidden])', { timeout: 20_000 });
    const winner = await king(page, 'sim.winner');
    assert.equal(await page.textContent('#over-title'), winner === 0 ? 'You win!' : 'Player 2 wins');
    assert.equal(await page.locator('#over-places li').count(), 2);
    await page.waitForFunction(() => /Best haul \d+/.test(document.querySelector('#over-board').textContent), null, {
      timeout: 10_000,
    });
    const gold = await king(page, 'sim.players[0].gold');
    const entries = await local(page, 'rally-harness:board:lastking:gold');
    assert.equal(entries.find((e) => e.userId === 'dev-user')?.score, gold, 'the haul is on the board');
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rally-harness:save:lastking:progress') || 'null')?.data?.played === 1,
      null,
      { timeout: 10_000 },
    );
    const saved = await local(page, 'rally-harness:save:lastking:progress');
    assert.deepEqual(saved.data, {
      best: gold,
      played: 1,
      wins: winner === 0 ? 1 : 0,
      seats: ['human', 'human'],
      version: 1,
    });
    await page.screenshot({ path: SCREENSHOT });
    console.log(
      `✓ "${await page.textContent('#over-title')}", ${gold} gold on the board, save ${JSON.stringify(saved.data)}`,
    );

    // 6. Against a hard bot: it thinks, pulls a pin and hands the turn back.
    await page.click('#change');
    await page.waitForSelector('#setup:not([hidden])');
    await page.click('[data-seat="1"]'); // easy
    await page.click('[data-seat="1"]'); // normal
    await page.click('[data-seat="1"]'); // hard
    assert.deepEqual(await king(page, 'seats'), ['human', 'hard']);
    await page.click('#start');
    if ((await king(page, 'sim.current')) === 0) {
      const id = await page.evaluate(() => window.__lastking.sim.pins.find((p) => p.content === 'water').id);
      const p = await king(page, `where(${id})`);
      await page.mouse.click(p.x, p.y);
      await page.click('#pull');
    }
    const before = await pulled(page);
    await page.waitForFunction(
      (n) => window.__lastking.sim.pins.filter((p) => p.pulled).length > n - 1 && window.__lastking.sim.humanAiming,
      before + 1,
      {
        timeout: 30_000,
      },
    );
    console.log('✓ you against a hard bot: it chose and pulled its own pin');

    // 7. exitRequested → the game saves and calls exit("host").
    await page.evaluate(() => (document.getElementById('rally-dev-harness').style.display = ''));
    await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await page.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    assert.match(await page.textContent('#rally-dev-harness >> [data-role="exit-overlay"]'), /game exited \(host\)/);
    log = await panelLog(page);
    assert.match(log, /← leaderboard\.submit ok/);
    console.log('✓ exitRequested → exit() → overlay');

    // 8. Standalone (?nohost): boots without the bridge and starts a match.
    const standalone = await context.newPage();
    standalone.on('pageerror', (e) => errors.push(e.message));
    await standalone.goto(`${LASTKING_URL}?nohost&lowfx=1`);
    assert.equal(await standalone.evaluate(() => typeof window.__rally), 'undefined');
    await standalone.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    await standalone.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));
    await standalone.click('#start');
    await standalone.waitForFunction(() => window.__lastking.phase !== 'setup');
    console.log('✓ ?nohost → standalone match starts');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log('\nPASS lastking e2e');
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
    console.error('\nFAIL lastking e2e:', err);
    stopServers();
    process.exit(1);
  });
