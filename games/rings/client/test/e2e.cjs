/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Unlink through the dev harness (fake Rally host) in a real browser.
//
//   pnpm --filter @rally/game-rings test:e2e
//
// Starts the Vite dev server (:5204, harness plugin on) unless it is already running, drives Chromium with Playwright
// and asserts: boot → today's puzzle; a finger that turns a ring a notch, its neighbours the other way; the go that
// survives a reload, pause and "Start over" with its moves; the solved puzzle on the friends' board and in the save, once
// a day; the shortest way shown; a practice level; the next day's puzzle and the days in a row; exitRequested → save →
// exit("host"); and ?nohost plays standalone. Every page runs the dev-only ?lowfx=1 mode: CI renders WebGL in software.
// Env: RINGS_URL, E2E_SCREENSHOT=<png path> (default <tmp>/rings.png).
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const RINGS_URL = process.env.RINGS_URL || 'http://localhost:5204/';
const SCREENSHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'rings.png');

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
const game = (page, expr) => page.evaluate(`window.__rings.${expr}`);
const local = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);
const text = (page, selector) => page.textContent(selector);
/** The HUD is written once a frame: wait for `want`. */
const shows = (page, selector, want) =>
  page.waitForFunction(([s, w]) => document.querySelector(s).textContent === w, [selector, want]);

/** Drag around ring `i` by one notch, as a finger would. */
async function drag(page, i, dir) {
  const c = await game(page, `at(${i})`);
  const p = (deg) => [
    c.x + Math.cos((deg * Math.PI) / 180) * c.r * 0.6,
    c.y - Math.sin((deg * Math.PI) / 180) * c.r * 0.6,
  ];
  await page.mouse.move(...p(20));
  await page.mouse.down();
  for (const d of [8, 16, 24, 30]) await page.mouse.move(...p(20 + d * dir));
  await page.mouse.up();
}
/** Tap ring `i`, then turn it with the arrow. */
async function press(page, i, dir) {
  const c = await game(page, `at(${i})`);
  await page.mouse.click(c.x, c.y);
  await page.waitForFunction((r) => window.__rings.chosen === r, i);
  await page.click(dir > 0 ? '#left' : '#right');
}

async function main() {
  await ensureServer('Unlink dev server', RINGS_URL, '@rally/game-rings');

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
    await page.goto(`${RINGS_URL}?lowfx=1`);

    const booted = () => page.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    const panel = (on) =>
      page.evaluate((v) => (document.getElementById('rally-dev-harness').style.display = v ? '' : 'none'), on);

    // 1. Boot through the fake host: the menu with today's puzzle.
    await booted();
    assert.equal(await game(page, 'lowfx'), true, '?lowfx=1 in effect');
    await page.waitForSelector('#menu:not([hidden])');
    await shows(page, '#play-label', "Play today's puzzle");
    let log = await panelLog(page);
    assert.match(log, /ready\(\) after \d+ ms/);
    assert.match(log, /← save\.get ok/);
    assert.match(log, /← menu\.define ok/);
    await panel(false);
    await page.click('#play');
    const no = await game(page, 'number');
    await page.waitForFunction((n) => document.querySelector('#what-sub').textContent.startsWith(`No. ${n} · 0:0`), no);
    console.log(`✓ boot: ui.loading → save.get → ready() → menu.define; puzzle no. ${no} on the table`);

    // 2. A finger turns a ring one notch, and the rings it is linked with the other way.
    const way = await game(page, 'solution');
    const par = way.length;
    const first = way[0];
    // Away from the solution, so that nothing slips off.
    const linked = await game(page, `puzzle.neighbours(${first.ring})`);
    const gaps = await game(page, 'puzzle.gaps');
    await drag(page, first.ring, -first.dir);
    const after = await game(page, 'puzzle.gaps');
    const turned = after.map((g, i) => (g - gaps[i] + 12) % 12);
    turned.forEach((d, i) => {
      const want = i === first.ring ? -first.dir : linked.includes(i) ? first.dir : 0;
      assert.equal(d, (want + 12) % 12, `ring ${i}`);
    });
    await shows(page, '#moves', '1');
    await shows(page, '#par', `${par} are enough`);
    console.log(`✓ a drag turns ring ${first.ring} a notch, ring(s) ${linked.join(', ')} the other way`);

    // 3. It is one go: a reload goes on where it was, pause stops the clock, "Start over" keeps the moves.
    const state = await game(page, 'puzzle.state');
    await page.waitForFunction(
      (st) => JSON.parse(localStorage.getItem('rally-harness:save:rings:progress') || 'null')?.data?.state === st,
      state,
      { timeout: 10_000 },
    );
    await page.reload();
    await booted();
    await page.waitForSelector('#menu:not([hidden])');
    await shows(page, '#play-label', 'Go on');
    await panel(false);
    await page.click('#play');
    assert.equal(await game(page, 'puzzle.state'), state);
    assert.equal(await game(page, 'puzzle.moves'), 1);
    await panel(true);
    const togglePanel = () => page.click('#rally-dev-harness >> [data-role="head"]');
    await page.click('#rally-dev-harness >> button[data-action="pause"]');
    await page.waitForSelector('#paused:not([hidden])');
    const t0 = await game(page, 'seconds');
    await page.waitForTimeout(400);
    assert.equal(await game(page, 'seconds'), t0, 'the clock stands still while paused');
    await page.click('#rally-dev-harness >> button[data-action="resume"]');
    await page.waitForSelector('#paused', { state: 'hidden' });
    await page.waitForFunction((t) => window.__rings.seconds > t + 0.1, t0);
    await panel(false);
    await page.click('#restart');
    assert.deepEqual(await game(page, 'puzzle.gaps'), gaps);
    assert.equal(await game(page, 'puzzle.moves'), 1);
    console.log('✓ a reload, a pause and "Start over" keep the go and its move');

    // 4. Solved with taps and arrows: one move more than the best way.
    await page.screenshot({ path: SCREENSHOT.replace(/\.png$/, '-play.png') });
    for (const m of way) await press(page, m.ring, m.dir);
    assert.equal(await game(page, 'puzzle.solved'), true);
    await page.waitForSelector('#done:not([hidden])');
    assert.equal(await text(page, '#done-title'), 'Solved!');
    assert.match(await text(page, '#done-sub'), new RegExp(`^${par + 1} moves, 1 over the best`));
    const points = Number(await text(page, '#done-points'));
    assert.ok(points > 920 && points <= 960, `960 less the clock: ${points}`);
    await page.waitForSelector('#places .me');
    const mine = async () =>
      (await local(page, 'rally-harness:board:rings:daily')).find((e) => e.userId === 'dev-user');
    assert.equal((await mine()).score, points, 'on the board');
    const friends = await page.locator('#places li').count();
    await page.click('#tab-global');
    await page.waitForFunction(() => document.querySelector('#tab-global').getAttribute('aria-pressed') === 'true');
    await page.waitForSelector('#places .me');
    assert.ok(friends >= 2, 'friends to compare with');
    await page.screenshot({ path: SCREENSHOT });
    console.log(`✓ solved in ${par + 1}, ${points} points on the board of friends and of everyone`);

    // 5. The shortest way, played on the table, and back to the results.
    await page.click('#solution');
    await page.waitForFunction(() => window.__rings.mode === 'solution' && window.__rings.puzzle.solved, null, {
      timeout: 20_000,
    });
    assert.equal(await game(page, 'puzzle.moves'), par);
    await page.click('#leave');
    await page.waitForSelector('#done:not([hidden])');
    assert.equal(Number(await text(page, '#done-points')), points);
    console.log(`✓ the shortest way shown in ${par}, and back`);

    // 6. Practice: the first level by dragging, in the fewest moves; the daily result stays as it was.
    await page.click('#again');
    await shows(page, '#what', 'Level 1');
    for (const m of await game(page, 'solution')) await drag(page, m.ring, m.dir);
    await page.waitForSelector('#done:not([hidden])');
    assert.equal(await text(page, '#done-title'), 'Perfect!');
    assert.equal(await page.isVisible('#board'), false, 'practice has no board');
    await page.click('#again');
    await shows(page, '#what', 'Level 2');
    await page.click('#leave');
    await shows(page, '#play-label', 'See the results');
    await page.click('#play');
    assert.equal(Number(await text(page, '#done-points')), points);
    console.log('✓ practice level 1 by dragging, then level 2; no second go at the daily puzzle');

    // 7. Tomorrow there is another one, and two days in a row.
    await page.click('#again');
    await page.click('#leave');
    await game(page, 'travel(1)');
    await shows(page, '#play-label', "Play today's puzzle");
    await page.click('#play');
    assert.equal(await game(page, 'number'), no + 1);
    for (const m of await game(page, 'solution')) await press(page, m.ring, m.dir);
    await page.waitForSelector('#done:not([hidden])');
    assert.equal(await text(page, '#done-title'), 'Perfect!');
    await page.waitForFunction(() => window.__rings.save.unsent === false);
    const best = Number(await text(page, '#done-points'));
    assert.equal((await mine()).score, best);
    // Yesterday's save had nothing left to send either, nor has today's before it is solved.
    await page.waitForFunction((day) => {
      const { data } = JSON.parse(localStorage.getItem('rally-harness:save:rings:progress'));
      return data.day === day && data.points !== null && data.unsent === false;
    }, no + 1);
    const saved = (await local(page, 'rally-harness:save:rings:progress')).data;
    assert.deepEqual([saved.day, saved.points, saved.solved, saved.streak], [no + 1, best, 2, 2]);
    assert.deepEqual(saved.practice, [2]);
    console.log(`✓ the next day: no. ${no + 1}, perfect, ${best} points, 2 days in a row`);

    // The results stay open overnight: they lead to the new puzzle.
    await game(page, 'travel(1)');
    await shows(page, '#next', "Today's puzzle is ready");
    await shows(page, '#again', 'Play it');
    await page.click('#again');
    await page.waitForFunction((n) => window.__rings.mode === 'daily' && window.__rings.number === n, no + 2);
    console.log('✓ results left open overnight lead to the next puzzle');

    // 8. exitRequested → the game saves and calls exit("host").
    await panel(true);
    if (!(await page.isVisible('#rally-dev-harness >> button[data-action="exitRequested"]'))) await togglePanel();
    await page.click('#rally-dev-harness >> button[data-action="exitRequested"]');
    await page.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 10_000 });
    assert.match(await page.textContent('#rally-dev-harness >> [data-role="exit-overlay"]'), /game exited \(host\)/);
    log = await panelLog(page);
    assert.match(log, /← leaderboard\.submit ok/);
    console.log('✓ exitRequested → exit() → overlay');

    // 9. Standalone (?nohost): boots without the bridge and plays.
    const standalone = await context.newPage();
    standalone.on('pageerror', (e) => errors.push(e.message));
    await standalone.goto(`${RINGS_URL}?nohost&lowfx=1`);
    assert.equal(await standalone.evaluate(() => typeof window.__rally), 'undefined');
    await standalone.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
    await standalone.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));
    await standalone.click('#play');
    await standalone.waitForFunction(() => window.__rings.mode === 'daily');
    console.log("✓ ?nohost → today's puzzle standalone");

    // 10. A save that does not load is no second go: today's puzzle waits until it does.
    const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const flaky = await other.newPage();
    flaky.setDefaultTimeout(10_000);
    flaky.on('pageerror', (e) => errors.push(e.message));
    const open = async () => {
      await flaky.goto(`${RINGS_URL}?lowfx=1`);
      await flaky.waitForSelector('#loading', { state: 'hidden', timeout: 60_000 });
      await flaky.evaluate(() => (document.getElementById('rally-dev-harness').style.display = 'none'));
    };
    const SAVE = 'rally-harness:save:rings:progress';
    await open();
    await flaky.click('#play');
    const turn = (await game(flaky, 'solution'))[0];
    await press(flaky, turn.ring, -turn.dir);
    const went = await game(flaky, 'puzzle.state');
    await flaky.waitForFunction(
      ([k, st]) => JSON.parse(localStorage.getItem(k) || 'null')?.data?.state === st,
      [SAVE, went],
    );
    // The fake host takes storage that throws for an empty one, so the entry itself has to fail: it answers INTERNAL.
    await flaky.addInitScript((k) => {
      const { getItem } = Storage.prototype;
      const { parse } = JSON;
      const away = {
        get version() {
          throw new Error('the save is away');
        },
      };
      Storage.prototype.getItem = function (key) {
        return key === k && !window.__saveBack ? '"away"' : getItem.call(this, key);
      };
      JSON.parse = (text, ...rest) => (text === '"away"' ? away : parse(text, ...rest));
    }, SAVE);
    await open();
    await shows(flaky, '#play-label', 'Try again');
    await flaky.click('#play');
    await shows(flaky, '#play-label', 'Try again');
    assert.equal(await game(flaky, 'mode'), 'menu');
    await flaky.evaluate(() => (window.__saveBack = true));
    await flaky.click('#play');
    await shows(flaky, '#play-label', 'Go on');
    await flaky.click('#play');
    assert.deepEqual([await game(flaky, 'puzzle.state'), await game(flaky, 'puzzle.moves')], [went, 1]);
    await other.close();
    console.log('✓ a save that did not load: no new go, and the old one is there once it does');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log('\nPASS rings e2e');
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
    console.error('\nFAIL rings e2e:', err);
    stopServers();
    process.exit(1);
  });
